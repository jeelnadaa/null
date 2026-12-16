//! The API on 127.0.0.1. The window uses it, and so can your other projects, each with its own key.
use crate::{
    Core,
    agents::{self, Agent, RULES, Rule},
    capabilities::Engine,
    dictation,
    downloads::Options,
    jobs::Refusal,
    mcp,
    paths::Paths,
    pipelines::{self, Pipeline},
    registry::REGISTRY,
    tools::{self, TOOLS},
    types::{Ask, Job, Project, Thread},
    util,
};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Multipart, Path, Query, Request, State},
    http::{HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{
        IntoResponse, Response,
        sse::{Event as Sse, KeepAlive, Sse as Stream},
    },
    routing::{delete, get, post, put},
};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::{collections::HashMap, convert::Infallible, path::PathBuf, sync::Arc, time::Duration};
use tokio::io::AsyncWriteExt;
use tokio::sync::broadcast::error::RecvError;

type App = State<Arc<Core>>;
/// Pages that are null's own window.
const OWN: &[&str] = &["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"];

pub struct Oops(StatusCode, Value);
impl IntoResponse for Oops {
    fn into_response(self) -> Response {
        (self.0, Json(self.1)).into_response()
    }
}
fn oops(code: StatusCode, text: impl Into<String>) -> Oops {
    Oops(code, json!({"error": text.into()}))
}
impl From<anyhow::Error> for Oops {
    fn from(e: anyhow::Error) -> Self {
        oops(StatusCode::BAD_REQUEST, format!("{e:#}"))
    }
}
impl From<Refusal> for Oops {
    fn from(r: Refusal) -> Self {
        let text = r.to_string();
        match r {
            Refusal::Missing { model, bytes, engine, engine_bytes, .. } => Oops(
                StatusCode::CONFLICT,
                json!({"error": text, "code": "model_required", "model": model.id, "name": model.name, "bytes": bytes, "engine": engine.map(Engine::id), "engineBytes": engine_bytes}),
            ),
            Refusal::Bad(s) => oops(StatusCode::BAD_REQUEST, s),
            Refusal::Broken(e) => {
                tracing::error!("{e:#}");
                oops(StatusCode::INTERNAL_SERVER_ERROR, format!("{e:#}"))
            }
        }
    }
}
type Done<T = Json<Value>> = Result<T, Oops>;
fn ok() -> Done {
    Ok(Json(json!({"ok": true})))
}

pub fn router(core: Arc<Core>) -> Router {
    // only the window may use these
    let own = Router::new()
        .route("/v1/state", get(state))
        .route("/v1/events", get(events))
        .route("/v1/send", post(send))
        .route("/v1/jobs/{id}/retry", post(retry))
        .route("/v1/jobs/{id}/first", post(first))
        .route("/v1/projects", post(save_project))
        .route("/v1/projects/{id}", delete(drop_project))
        .route("/v1/threads", post(new_thread))
        .route("/v1/threads/{id}", put(rename_thread).delete(drop_thread))
        .route("/v1/threads/{id}/messages", get(messages))
        .route("/v1/assets/{id}", put(change_asset))
        .route("/v1/assets/{id}/restore", post(restore))
        .route("/v1/assets/{id}/view", post(model_view))
        .route("/v1/masks", post(new_mask))
        .route("/v1/assets/{id}/export", post(export))
        .route("/v1/bin", get(bin).delete(empty_bin))
        .route("/v1/models/{id}/{action}", post(model))
        .route("/v1/downloads", put(download_options))
        .route("/v1/engines/{id}/install", post(install))
        .route("/v1/runs", get(runs))
        .route("/v1/agents", get(list_agents).post(connect))
        .route("/v1/agents/{id}", put(change_agent).delete(drop_agent))
        .route("/v1/agents/{id}/key", post(new_key))
        .route("/v1/approvals/{id}", post(answer))
        .route("/v1/pipelines", get(list_pipelines).post(save_pipeline))
        .route("/v1/pipelines/{id}", delete(drop_pipeline))
        .route("/v1/pipelines/{id}/run", post(run_pipeline))
        .route("/v1/pipeline-runs/{id}/{action}", post(steer_pipeline))
        .route("/v1/dictation", get(dictation_state).put(dictation_save))
        .route("/v1/dictation/history", delete(dictation_forget))
        .route("/v1/dictation/{action}", post(dictate))
        .route("/v1/settings/{key}", get(setting).put(set_setting))
        .route("/v1/home", put(choose_home))
        .route("/v1/log", post(window_log))
        .route("/v1/understand", post(understand_words))
        .layer(middleware::from_fn(only_owner));
    // and these are for everyone with a key
    let shared = Router::new()
        .route("/v1/capabilities", get(|State(c): App| async move { Json(tools::capabilities(&c)) }))
        .route("/v1/models", get(|State(c): App| async move { Json(json!({"models": REGISTRY.models, "downloads": c.downloads.view(), "engines": c.installer.all()})) }))
        .route("/v1/system", get(|State(c): App| async move { Json(c.system().await) }))
        .route("/v1/jobs", get(jobs).post(new_job))
        .route("/v1/jobs/{id}", get(job).delete(stop_job))
        .route("/v1/jobs/{id}/events", get(job_events))
        .route("/v1/jobs/{id}/preview", get(picture))
        .route("/v1/assets", get(library).post(upload))
        .route("/v1/assets/{id}", get(asset).delete(drop_asset))
        .route("/v1/assets/{id}/file", get(file))
        .route("/v1/assets/{id}/thumb", get(thumb))
        .route("/v1/stats", get(stats))
        .route("/v1/tools/{name}", post(use_tool));
    let mcp = Router::new().route_service("/mcp", mcp::service(core.clone())).layer(middleware::from_fn(only_agents));
    own.merge(shared).merge(mcp).layer(DefaultBodyLimit::max(2_000_000_000)).layer(middleware::from_fn_with_state(core.clone(), door)).with_state(core)
}

// ---------------------------------------------------------------------- who is asking
/// The window itself. Everyone else is an `Agent`.
#[derive(Clone)]
struct Owner;

/// Lets in the window and programs with a key. Random websites cannot reach null, even from your own browser.
async fn door(State(core): App, mut req: Request, next: Next) -> Response {
    match judge(&core, &mut req) {
        Ok(origin) => share(next.run(req).await, origin),
        Err(no) => *no,
    }
}
/// Notes who is asking on the request and returns its origin, or the refusal.
fn judge(core: &Core, req: &mut Request) -> Result<Option<String>, Box<Response>> {
    let no = |r: Response| Err(Box::new(r));
    let get = |h: header::HeaderName| req.headers().get(h).and_then(|v| v.to_str().ok()).map(String::from);
    // a website can point its own name at 127.0.0.1, but then the name gives it away
    let host = get(header::HOST).unwrap_or_default();
    let name = host.rsplit_once(':').map(|h| h.0).unwrap_or(&host);
    if !["127.0.0.1", "localhost"].contains(&name) {
        return no(oops(StatusCode::FORBIDDEN, "Use 127.0.0.1.").into_response());
    }
    let origin = get(header::ORIGIN);
    let dev = cfg!(debug_assertions) && origin.as_deref().is_some_and(|o| ["http://localhost:5180", "http://127.0.0.1:5180"].contains(&o));
    let own = dev || origin.as_deref().is_some_and(|o| OWN.contains(&o));
    if req.method() == Method::OPTIONS {
        // the question a browser asks first carries no key, so only the origin can be judged
        let known = own || core.agents().unwrap_or_default().iter().any(|a| origin.as_ref().is_some_and(|o| a.origins.contains(o)));
        return no(if known { share(StatusCode::NO_CONTENT.into_response(), origin) } else { StatusCode::FORBIDDEN.into_response() });
    }
    // pictures and players cannot send headers, so reading files also accepts the key in the address
    let key = get(header::AUTHORIZATION).and_then(|v| v.strip_prefix("Bearer ").map(String::from)).or_else(|| {
        let q = req.uri().query().filter(|_| req.method() == Method::GET)?;
        q.split('&').find_map(|p| p.strip_prefix("key=")).map(String::from)
    });
    let Some(key) = key else {
        return no(share(oops(StatusCode::UNAUTHORIZED, "A key is needed. Make one in null, under Agents.").into_response(), origin.filter(|_| own)));
    };
    let agent = if same(&key, &core.key) {
        if origin.is_some() && !own {
            return no(StatusCode::FORBIDDEN.into_response());
        }
        match req.headers().get("x-null-agent").and_then(|v| v.to_str().ok()) {
            Some(name) => match core.connect(name, None, None) {
                Ok(a) => Some(a),
                Err(e) => return no(Oops::from(e).into_response()),
            },
            None => None,
        }
    } else {
        match core.agent_by_key(&key) {
            Some(a) if origin.as_ref().is_none_or(|o| a.origins.contains(o)) => Some(a),
            _ => return no(oops(StatusCode::UNAUTHORIZED, "That key is not known. Make a new one in null, under Agents.").into_response()),
        }
    };
    match agent {
        Some(a) if a.off => return no(oops(StatusCode::FORBIDDEN, "This connection is switched off in null.").into_response()),
        Some(mut a) => {
            let now = util::now();
            if a.seen_at.is_none_or(|t| now - t > 30_000) {
                a.seen_at = Some(now);
                let _ = core.save_agent(&a);
            }
            req.extensions_mut().insert(a);
        }
        None => {
            req.extensions_mut().insert(Owner);
        }
    }
    Ok(origin)
}
/// Compares without telling, through its speed, how much was right.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |d, (x, y)| d | (x ^ y)) == 0
}
fn share(mut r: Response, origin: Option<String>) -> Response {
    // pictures are first shown plainly and later woven, which asks again with an origin: the two answers must not share a place in the cache
    r.headers_mut().insert(header::VARY, HeaderValue::from_static("origin"));
    if let Some(o) = origin.and_then(|o| HeaderValue::from_str(&o).ok()) {
        let h = r.headers_mut();
        h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, o);
        h.insert(header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("authorization, content-type"));
        h.insert(header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("GET, POST, PUT, DELETE"));
        h.insert(header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("600"));
    }
    r
}
async fn only_owner(req: Request, next: Next) -> Response {
    if req.extensions().get::<Owner>().is_none() {
        return oops(StatusCode::FORBIDDEN, "Only the null window can do this.").into_response();
    }
    next.run(req).await
}
async fn only_agents(req: Request, next: Next) -> Response {
    if req.extensions().get::<Agent>().is_none() {
        return oops(StatusCode::FORBIDDEN, "Connect with an agent's key.").into_response();
    }
    next.run(req).await
}
type Who = Option<axum::Extension<Agent>>;
/// The plain API follows the same rules as the tools. Questions are only asked by the tools, so "ask" means no here.
fn may(who: &Who, rule: &str) -> Result<(), Oops> {
    match who {
        Some(a) if a.rules.get(rule) != Some(&Rule::Allow) => {
            Err(oops(StatusCode::FORBIDDEN, format!("{} may not do this. Change its rules in null, under Agents.", a.name)))
        }
        _ => Ok(()),
    }
}

// ---------------------------------------------------------------------- everything at once
async fn state(State(c): App) -> Done {
    let threads: Vec<Thread> = c.db.list("threads")?;
    let projects: Vec<Project> = c.db.list("projects")?;
    let messages: Vec<Value> = c.db.query("SELECT data FROM (SELECT data, at FROM messages ORDER BY at DESC LIMIT 4000) ORDER BY at", [])?;
    let agents: Vec<Value> = c.agents()?.iter().map(|a| c.show_agent(a)).collect();
    Ok(Json(json!({
        "projects": projects, "project": c.db.kv("project"), "threads": threads, "messages": messages, "assets": c.library()?, "jobs": c.jobs.all(),
        "downloads": c.downloads.view(), "engines": c.installer.all(), "agents": agents, "approvals": c.desk.open(), "agentLog": c.agent_log()?,
        "pipelines": c.saved_pipelines()?, "pipelineRuns": c.pipelines.all(), "dictation": c.dictation_settings(), "dictationNeeds": c.dictation_needs(), "said": c.dictations()?,
        "system": c.system().await, "look": c.db.kv("setting.look"), "update": c.db.kv("setting.update"),
    })))
}

/// One stream for everything, so the window never has to ask again.
async fn events(State(c): App) -> Response {
    let interest = c.gpu_interest();
    let mut rx = c.listen();
    let stream = async_stream(move |send| async move {
        let _interest = interest; // the card is watched only while a window looks
        loop {
            let e = match rx.recv().await {
                Ok(e) => Sse::default().event(e.kind).data(e.data.to_string()),
                // too slow to keep up: the window loads everything again
                Err(RecvError::Lagged(_)) => Sse::default().event("reload").data("null"),
                Err(RecvError::Closed) => return,
            };
            if send.send(e).await.is_err() {
                return;
            }
        }
    });
    stream.into_response()
}
fn async_stream<F, Fut>(f: F) -> impl IntoResponse
where
    F: FnOnce(tokio::sync::mpsc::Sender<Sse>) -> Fut,
    Fut: Future<Output = ()> + Send + 'static,
{
    let (send, rx) = tokio::sync::mpsc::channel(256);
    tokio::spawn(f(send));
    let s = futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|e| (Ok::<_, Infallible>(e), rx)) });
    Stream::new(s).keep_alive(KeepAlive::new().interval(Duration::from_secs(15)))
}

// ---------------------------------------------------------------------- jobs
#[derive(Deserialize)]
struct Sent {
    thread: String,
    #[serde(flatten)]
    ask: Ask,
}
async fn send(State(c): App, Json(s): Json<Sent>) -> Done {
    Ok(Json(json!(c.send(&s.thread, s.ask)?)))
}
fn visible(c: &Core, who: &Who, id: &str) -> Done<Job> {
    let j = c.jobs.get(id).or_else(|| c.db.get("jobs", id).ok().flatten());
    j.filter(|j| who.as_ref().is_none_or(|a| j.agent_id.as_deref() == Some(&a.id))).ok_or_else(|| oops(StatusCode::NOT_FOUND, "There is no such job."))
}
async fn new_job(State(c): App, who: Who, Json(mut ask): Json<Ask>) -> Done {
    may(&who, "create")?;
    let agent = match who {
        Some(a) => {
            c.within_limits(&a).map_err(|e| oops(StatusCode::TOO_MANY_REQUESTS, e))?;
            if let Some(s) = &ask.source {
                seen(&c, &Some(a.clone()), s)?;
            }
            (ask.project, ask.fetch, ask.message_id) = (Some(a.project.clone()), false, None);
            c.note(&a, &format!("Started {}", ask.capability), "ok");
            Some((a.id.clone(), a.name.clone()))
        }
        None => None,
    };
    Ok(Json(json!(c.enqueue(ask, agent)?)))
}
async fn jobs(State(c): App, who: Who) -> Json<Value> {
    let mine: Vec<Job> = c.jobs.all().into_iter().filter(|j| who.as_ref().is_none_or(|a| j.agent_id.as_deref() == Some(&a.id))).collect();
    Json(json!({"jobs": mine}))
}
async fn job(State(c): App, who: Who, Path(id): Path<String>) -> Done {
    let j = visible(&c, &who, &id)?;
    Ok(Json(if who.is_some() { tools::show_job(&c, &j) } else { json!(j) }))
}
async fn stop_job(State(c): App, who: Who, Path(id): Path<String>) -> Done {
    visible(&c, &who, &id)?;
    Ok(Json(json!({"ok": c.cancel(&id)})))
}
#[derive(Deserialize, Default)]
struct Again {
    quality: Option<String>,
    #[serde(default)]
    fetch: bool,
}
async fn retry(State(c): App, Path(id): Path<String>, Json(a): Json<Again>) -> Done {
    Ok(Json(json!(c.retry(&id, a.quality, a.fetch)?)))
}
async fn first(State(c): App, Path(id): Path<String>) -> Done {
    c.move_up(&id);
    ok()
}
/// Live progress of one job, until it ends.
async fn job_events(State(c): App, who: Who, Path(id): Path<String>) -> Done<Response> {
    let mut rx = c.listen();
    let now = visible(&c, &who, &id)?;
    let stream = async_stream(move |send| async move {
        let mut j = now;
        loop {
            let name = if j.state.ended() { "ended" } else { "progress" };
            let data = tools::show_job(&c, &j).to_string();
            if send.send(Sse::default().event(name).data(data)).await.is_err() || j.state.ended() {
                return;
            }
            loop {
                match rx.recv().await {
                    Ok(e) if ["job", "progress"].contains(&e.kind) && e.data["id"] == json!(id) => break,
                    Ok(_) => {}
                    Err(RecvError::Lagged(_)) => break,
                    Err(RecvError::Closed) => return,
                }
            }
            match c.jobs.get(&id) {
                Some(x) => j = x,
                None => return,
            }
        }
    });
    Ok(stream.into_response())
}
async fn picture(State(c): App, who: Who, Path(id): Path<String>) -> Done<Response> {
    visible(&c, &who, &id)?;
    let (mime, bytes) = c.jobs.picture(&id).ok_or_else(|| oops(StatusCode::NOT_FOUND, "There is no live picture yet."))?;
    Ok(([(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "no-store")], bytes).into_response())
}

// ---------------------------------------------------------------------- library
fn seen(c: &Core, who: &Who, id: &str) -> Done<crate::types::Asset> {
    let a = c.asset(id)?.filter(|a| who.as_ref().is_none_or(|w| a.project == w.project && a.deleted_at.is_none()));
    a.ok_or_else(|| oops(StatusCode::NOT_FOUND, "There is no such item in the library."))
}
async fn library(State(c): App, who: Who) -> Done {
    may(&who, "library")?;
    let all: Vec<Value> = c
        .library()?
        .iter()
        .filter(|a| who.as_ref().is_none_or(|w| a.project == w.project))
        .map(|a| if who.is_some() { tools::show_asset(&c, a) } else { json!(a) })
        .collect();
    Ok(Json(json!({"assets": all})))
}
async fn asset(State(c): App, who: Who, Path(id): Path<String>) -> Done {
    may(&who, "library")?;
    Ok(Json(tools::show_asset(&c, &seen(&c, &who, &id)?)))
}
/// Sends files in parts when asked, so that long videos start at once.
async fn serve(path: PathBuf, mime: &str, req: Request) -> Response {
    let Ok(res) = tower::ServiceExt::oneshot(tower_http::services::ServeFile::new(path), req).await;
    let mut res = res.map(axum::body::Body::new);
    if let Ok(v) = HeaderValue::from_str(mime) {
        res.headers_mut().insert(header::CONTENT_TYPE, v);
    }
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("private, max-age=31536000, immutable"));
    res.headers_mut().insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    res
}
async fn file(State(c): App, who: Who, Path(id): Path<String>, req: Request) -> Done<Response> {
    may(&who, "library")?;
    let a = seen(&c, &who, &id)?;
    Ok(serve(c.asset_path(&a), &a.mime, req).await)
}
async fn thumb(State(c): App, who: Who, Path(id): Path<String>, req: Request) -> Done<Response> {
    may(&who, "library")?;
    let a = seen(&c, &who, &id)?;
    let t = a.thumb.ok_or_else(|| oops(StatusCode::NOT_FOUND, "This item has no small picture."))?;
    let mime = if t.ends_with("png") { "image/png" } else { "image/jpeg" };
    Ok(serve(c.paths.thumbs().join(t), mime, req).await)
}
/// Brings in files from the window or from a project. The window may also send `project`.
async fn upload(State(c): App, who: Who, mut form: Multipart) -> Done {
    may(&who, "import_asset")?;
    let mut project = who.as_ref().map(|a| a.project.clone()).or_else(|| c.db.kv("project")?.as_str().map(String::from)).unwrap_or_else(|| "first".into());
    let mut made = vec![];
    let broken = |e: axum::extract::multipart::MultipartError| oops(StatusCode::BAD_REQUEST, e.body_text());
    while let Some(mut part) = form.next_field().await.map_err(broken)? {
        if part.name() == Some("project") && who.is_none() {
            project = part.text().await.map_err(broken)?;
            continue;
        }
        let name = part.file_name().unwrap_or("file").to_string();
        let Some((ext, ..)) = crate::assets::type_of(&name) else {
            return Err(oops(StatusCode::UNSUPPORTED_MEDIA_TYPE, format!("null cannot work with {name}. It takes pictures, videos, sound and GLB models.")));
        };
        let to = c.paths.work().join(format!("{}.{ext}", util::id("up")));
        let mut out = tokio::fs::File::create(&to).await.map_err(anyhow::Error::from)?;
        while let Some(chunk) = part.chunk().await.map_err(broken)? {
            out.write_all(&chunk).await.map_err(anyhow::Error::from)?;
        }
        out.flush().await.map_err(anyhow::Error::from)?;
        drop(out);
        made.push(c.import_copy(to, &name, &project, who.as_ref().map(|a| a.name.clone())).await?);
    }
    Ok(Json(json!({"assets": made})))
}
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n";
/// A painted area for an edit, as a PNG: white is where to change. Kept two days.
async fn new_mask(State(c): App, body: axum::body::Bytes) -> Done {
    if !body.starts_with(PNG) || body.len() > 40_000_000 {
        return Err(oops(StatusCode::BAD_REQUEST, "A painted area is a PNG picture."));
    }
    image::load_from_memory(&body).map_err(|_| oops(StatusCode::BAD_REQUEST, "The painted area could not be read."))?;
    let dir = c.paths.work().join("masks");
    std::fs::create_dir_all(&dir).map_err(anyhow::Error::from)?;
    let old = std::time::SystemTime::now() - Duration::from_secs(2 * 86_400);
    for f in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
        if f.metadata().and_then(|m| m.modified()).is_ok_and(|m| m < old) {
            let _ = std::fs::remove_file(f.path());
        }
    }
    let id = util::id("m");
    std::fs::write(c.mask_path(&id), &body).map_err(anyhow::Error::from)?;
    Ok(Json(json!({"id": id})))
}
/// A picture of a 3D model that was brought in, taken by the window, so the model can be changed through it.
async fn model_view(State(c): App, Path(id): Path<String>, body: axum::body::Bytes) -> Done {
    let model = seen(&c, &None, &id)?;
    if model.kind != "3d" {
        return Err(oops(StatusCode::BAD_REQUEST, "Only a 3D model has views."));
    }
    if !body.starts_with(PNG) || body.len() > 40_000_000 {
        return Err(oops(StatusCode::BAD_REQUEST, "A view is a PNG picture."));
    }
    let to = c.paths.work().join(format!("{}.png", util::id("view")));
    std::fs::write(&to, &body).map_err(anyhow::Error::from)?;
    let mut a = c.import_copy(to, &format!("{}, view.png", model.name), &model.project, None).await?;
    (a.from, a.how, a.name) = (Some(model.id.clone()), Some("View of the model".into()), format!("{}, view", model.name));
    a.tags.push("view".into());
    c.save_asset(&a)?;
    Ok(Json(json!(a)))
}
#[derive(Deserialize)]
struct AssetChange {
    favourite: Option<bool>,
    name: Option<String>,
    project: Option<String>,
    tags: Option<Vec<String>>,
}
async fn change_asset(State(c): App, Path(id): Path<String>, Json(x): Json<AssetChange>) -> Done {
    let mut a = seen(&c, &None, &id)?;
    a.favourite = x.favourite.unwrap_or(a.favourite);
    if let Some(n) = x.name.map(|n| n.trim().chars().take(120).collect::<String>()).filter(|n| !n.is_empty()) {
        a.name = n;
    }
    if let Some(p) = x.project.filter(|p| c.project(p).is_some()) {
        a.project = p;
    }
    a.tags = x.tags.unwrap_or(a.tags);
    c.save_asset(&a)?;
    Ok(Json(json!(a)))
}
async fn drop_asset(State(c): App, who: Who, Path(id): Path<String>) -> Done {
    may(&who, "delete_asset")?;
    seen(&c, &who, &id)?;
    c.remove_asset(&id)?;
    ok()
}
async fn restore(State(c): App, Path(id): Path<String>) -> Done {
    c.restore_asset(&id)?;
    ok()
}
#[derive(Deserialize)]
struct Folder {
    folder: String,
}
async fn export(State(c): App, Path(id): Path<String>, Json(f): Json<Folder>) -> Done {
    let to = c.export(&id, &agents::settle(std::path::Path::new(&f.folder))?)?;
    Ok(Json(json!({"path": agents::plain(&to)})))
}
async fn bin(State(c): App) -> Done {
    Ok(Json(json!({"assets": c.bin()?})))
}
async fn empty_bin(State(c): App) -> Done {
    Ok(Json(json!({"deleted": c.empty_bin(true)?})))
}

// ---------------------------------------------------------------------- models and engines
async fn model(State(c): App, Path((id, action)): Path<(String, String)>) -> Done {
    let m = REGISTRY.model(&id).ok_or_else(|| oops(StatusCode::NOT_FOUND, "There is no such model."))?;
    let ids = [m.id.clone()];
    match action.as_str() {
        "download" => {
            c.downloads.want(&c, &ids)?;
            // what the model runs on comes with it
            for e in crate::capabilities::CAPABILITIES.iter().flat_map(|c| &c.ways).filter(|w| w.model == id).map(|w| w.engine).chain(match id.as_str() {
                "nemotron-streaming" => Some(Engine::Voice),
                "herald-cleanup" => Some(Engine::Llama),
                _ => None,
            }) {
                c.installer.install(&c, e);
            }
        }
        "pause" => c.downloads.pause(&c, Some(&ids)),
        "first" => c.downloads.first(&c, &id),
        "kept" => return Ok(Json(json!({"kept": c.downloads.kept(&id)}))),
        "delete" => {
            if c.jobs.all().iter().any(|j| j.state == crate::types::JobState::Running && j.model_id == id) {
                return Err(oops(StatusCode::CONFLICT, "A job is using this model. Wait for it, or cancel it first."));
            }
            c.lane.lock().await.stop().await; // an engine may still hold the file open
            c.downloads.remove(&c, &id).await?;
        }
        _ => return Err(oops(StatusCode::NOT_FOUND, "Unknown action.")),
    }
    ok()
}
async fn download_options(State(c): App, Json(o): Json<Options>) -> Done {
    c.downloads.set_options(&c, o);
    ok()
}
async fn install(State(c): App, Path(id): Path<String>) -> Done {
    let e = Engine::ALL.into_iter().find(|e| e.id() == id).ok_or_else(|| oops(StatusCode::NOT_FOUND, "There is no such engine."))?;
    c.installer.install(&c, e);
    ok()
}

// ---------------------------------------------------------------------- numbers
impl Core {
    /// Measurements since a moment, oldest first, with whether the result was kept.
    pub fn runs(&self, since: i64) -> anyhow::Result<Vec<Value>> {
        let held: std::collections::HashSet<String> = self.library()?.into_iter().map(|a| a.id).collect();
        let mut all: Vec<Value> = self.db.query("SELECT data FROM runs WHERE at >= ?1 ORDER BY at", [since])?;
        for r in &mut all {
            // text results have nothing to keep
            r["kept"] = json!(r["status"] == "done" && r["result"].as_str().is_none_or(|id| held.contains(id)));
        }
        Ok(all)
    }
}
#[derive(Deserialize, Default)]
struct Since {
    #[serde(default)]
    since: i64,
}
async fn runs(State(c): App, Query(q): Query<Since>) -> Done {
    Ok(Json(json!({"runs": c.runs(q.since)?})))
}
async fn stats(State(c): App, who: Who, Query(q): Query<Since>) -> Done {
    may(&who, "stats")?;
    let all = c.runs(q.since)?;
    Ok(Json(json!({"capabilities": tools::summary(all.iter().filter(|r| who.as_ref().is_none_or(|a| r["project"] == a.project)))})))
}

// ---------------------------------------------------------------------- projects and conversations
async fn save_project(State(c): App, Json(mut p): Json<Project>) -> Done {
    p.name = p.name.trim().chars().take(60).collect();
    if p.name.is_empty() {
        return Err(oops(StatusCode::BAD_REQUEST, "Give the project a name."));
    }
    if p.id.is_empty() {
        p.id = util::id("p");
    }
    c.db.put("projects", &p.id, util::now(), &p)?;
    c.emit("project", json!(p));
    Ok(Json(json!(p)))
}
async fn drop_project(State(c): App, Path(id): Path<String>) -> Done {
    let all: Vec<Project> = c.db.list("projects")?;
    if all.len() < 2 {
        return Err(oops(StatusCode::CONFLICT, "Keep at least one project."));
    }
    if c.library()?.iter().any(|a| a.project == id) || c.jobs.all().iter().any(|j| j.project == id && !j.state.ended()) {
        return Err(oops(StatusCode::CONFLICT, "This project still has files or jobs. Move or delete them first."));
    }
    for t in c.db.list::<Thread>("threads")?.iter().filter(|t| t.project == id) {
        c.db.delete("threads", &t.id)?;
        c.db.with(|x| x.execute("DELETE FROM messages WHERE thread = ?1", [&t.id]))?;
    }
    c.db.delete("projects", &id)?;
    c.emit("project_gone", json!({"id": id}));
    ok()
}
async fn new_thread(State(c): App, Json(v): Json<Thread>) -> Done {
    if c.project(&v.project).is_none() {
        return Err(oops(StatusCode::BAD_REQUEST, "That project does not exist."));
    }
    let t = Thread { id: util::id("t"), title: "New conversation".into(), project: v.project, at: util::now() };
    c.db.put("threads", &t.id, t.at, &t)?;
    c.emit("thread", json!(t));
    Ok(Json(json!(t)))
}
async fn rename_thread(State(c): App, Path(id): Path<String>, Json(v): Json<Thread>) -> Done {
    let mut t = c.db.get::<Thread>("threads", &id)?.ok_or_else(|| oops(StatusCode::NOT_FOUND, "There is no such conversation."))?;
    t.title = Some(v.title.trim().chars().take(80).collect::<String>()).filter(|s| !s.is_empty()).unwrap_or(t.title);
    c.db.put("threads", &id, t.at, &t)?;
    c.emit("thread", json!(t));
    ok()
}
/// Deletes the conversation. What it made stays in the library.
async fn drop_thread(State(c): App, Path(id): Path<String>) -> Done {
    c.db.with(|x| x.execute("DELETE FROM messages WHERE thread = ?1", [&id]))?;
    c.db.delete("threads", &id)?;
    c.emit("thread_gone", json!({"id": id}));
    ok()
}
async fn messages(State(c): App, Path(id): Path<String>) -> Done {
    let m: Vec<Value> = c.db.query("SELECT data FROM messages WHERE thread = ?1 ORDER BY at", [id])?;
    Ok(Json(json!({"messages": m})))
}

// ---------------------------------------------------------------------- agents
async fn list_agents(State(c): App) -> Done {
    let rules: Vec<Value> =
        RULES.iter().map(|(id, r)| json!({"id": id, "start": r, "tools": TOOLS.iter().filter(|t| t.rule == *id).map(|t| t.name).collect::<Vec<_>>()})).collect();
    Ok(Json(json!({"agents": c.agents()?.iter().map(|a| c.show_agent(a)).collect::<Vec<_>>(), "rules": rules})))
}
#[derive(Deserialize)]
struct NewAgent {
    name: String,
    project: Option<String>,
    #[serde(default)]
    key: bool,
}
fn fresh_key() -> String {
    format!("null_{}", (0..4).map(|_| format!("{:016x}", rand::random::<u64>())).collect::<String>())
}
/// Makes a connection. A key is shown once and kept only as a hash.
async fn connect(State(c): App, Json(n): Json<NewAgent>) -> Done {
    let key = n.key.then(fresh_key);
    let a = c.connect(&n.name, n.project.as_deref().filter(|p| c.project(p).is_some()), key.as_deref())?;
    Ok(Json(json!({"agent": c.show_agent(&a), "key": key})))
}
async fn new_key(State(c): App, Path(id): Path<String>) -> Done {
    let key = fresh_key();
    c.connect(&id, None, Some(&key))?;
    Ok(Json(json!({"key": key})))
}
#[derive(Deserialize)]
struct AgentChange {
    project: Option<String>,
    rules: Option<std::collections::BTreeMap<String, Rule>>,
    folders: Option<Vec<String>>,
    origins: Option<Vec<String>>,
    jobs: Option<u32>,
    minutes: Option<u32>,
    gb: Option<u32>,
    off: Option<bool>,
}
async fn change_agent(State(c): App, Path(id): Path<String>, Json(x): Json<AgentChange>) -> Done {
    let mut a = c.db.get::<Agent>("agents", &id)?.ok_or_else(|| oops(StatusCode::NOT_FOUND, "There is no such agent."))?;
    if let Some(p) = x.project.filter(|p| c.project(p).is_some()) {
        a.project = p;
    }
    for (k, r) in x.rules.into_iter().flatten().filter(|(k, _)| RULES.iter().any(|r| r.0 == k)) {
        // downloads are always your decision
        a.rules.insert(k.clone(), if k == "request_model" && r == Rule::Allow { Rule::Ask } else { r });
    }
    if let Some(f) = x.folders {
        a.folders = f.iter().map(|f| agents::settle(std::path::Path::new(f))).collect::<anyhow::Result<_>>()?;
    }
    if let Some(o) = x.origins {
        a.origins = o.into_iter().map(|o| o.trim().trim_end_matches('/').to_string()).filter(|o| o.starts_with("http://") || o.starts_with("https://")).collect();
    }
    a.jobs = x.jobs.unwrap_or(a.jobs).clamp(1, 10);
    a.minutes = x.minutes.unwrap_or(a.minutes).clamp(1, 1440);
    a.gb = x.gb.unwrap_or(a.gb).clamp(1, 1000);
    a.off = x.off.unwrap_or(a.off);
    c.save_agent(&a)?;
    Ok(Json(c.show_agent(&a)))
}
async fn drop_agent(State(c): App, Path(id): Path<String>) -> Done {
    c.forget_agent(&id)?;
    ok()
}
#[derive(Deserialize)]
struct Answer {
    yes: bool,
}
async fn answer(State(c): App, Path(id): Path<String>, Json(a): Json<Answer>) -> Done {
    if !c.answer(&id, a.yes) {
        return Err(oops(StatusCode::GONE, "The agent is no longer waiting."));
    }
    ok()
}
async fn use_tool(State(c): App, who: Who, Path(name): Path<String>, body: Option<Json<Map<String, Value>>>) -> Done {
    let a = who.ok_or_else(|| oops(StatusCode::FORBIDDEN, "Connect with an agent's key."))?;
    let args = body.map(|b| b.0).unwrap_or_default();
    let r = tools::call(&c, &a, &name, &args).await.map_err(|e| oops(StatusCode::UNPROCESSABLE_ENTITY, e))?;
    Ok(Json(json!({"data": r.data, "pictures": r.pictures})))
}

// ---------------------------------------------------------------------- pipelines
async fn list_pipelines(State(c): App) -> Done {
    Ok(Json(json!({"pipelines": c.saved_pipelines()?, "runs": c.pipelines.all()})))
}
async fn save_pipeline(State(c): App, Json(mut p): Json<Pipeline>) -> Done {
    if p.id.trim().is_empty() || p.steps.len() > 12 {
        return Err(oops(StatusCode::BAD_REQUEST, "A pipeline has at most 12 steps."));
    }
    // a start that cannot work is saved switched off, and the window is told why
    let mut problem = None;
    if let Some(t) = p.trigger.clone().filter(|t| t.on)
        && let Err(e) = pipelines::check_trigger(&p, &t)
    {
        p.trigger = Some(pipelines::Trigger { on: false, ..t });
        problem = Some(e.to_string());
    }
    c.save_pipeline(&p)?;
    // an unfinished one may be saved; it just cannot run yet
    let problem = problem.or_else(|| pipelines::check(&p.steps, p.from.as_deref()).err().map(|e| e.to_string()));
    Ok(Json(json!({"problem": problem, "pipeline": p})))
}
async fn drop_pipeline(State(c): App, Path(id): Path<String>) -> Done {
    c.db.delete("pipelines", &id)?;
    c.emit("pipeline_gone", json!({"id": id}));
    ok()
}
#[derive(Deserialize)]
struct RunIt {
    prompt: String,
    project: String,
    #[serde(default)]
    source: Option<String>,
}
async fn run_pipeline(State(c): App, Path(id): Path<String>, Json(r): Json<RunIt>) -> Done {
    Ok(Json(json!(c.run_pipeline(&id, &r.prompt, r.source.as_deref(), &r.project, None)?)))
}
async fn steer_pipeline(State(c): App, Path((id, action)): Path<(String, String)>) -> Done {
    match action.as_str() {
        "continue" => c.continue_pipeline(&id, false)?,
        "again" => c.continue_pipeline(&id, true)?,
        "stop" => c.stop_pipeline(&id),
        _ => return Err(oops(StatusCode::NOT_FOUND, "Unknown action.")),
    }
    ok()
}

// ---------------------------------------------------------------------- dictation and settings
async fn dictation_state(State(c): App) -> Done {
    let mics = tokio::task::spawn_blocking(dictation::microphones).await.unwrap_or_default();
    Ok(Json(json!({"settings": c.dictation_settings(), "needs": c.dictation_needs(), "said": c.dictations()?, "microphones": mics})))
}
async fn dictation_save(State(c): App, Json(v): Json<Value>) -> Done {
    let s = dictation::read_settings(v).map_err(|e| oops(StatusCode::BAD_REQUEST, e))?;
    c.db.set_kv("dictation", &json!(s))?;
    c.emit("dictation_settings", json!(s));
    ok()
}
async fn dictation_forget(State(c): App, Query(q): Query<HashMap<String, String>>) -> Done {
    match q.get("id") {
        Some(id) => c.db.delete("dictations", id)?,
        None => {
            c.db.with(|x| x.execute("DELETE FROM dictations", []))?;
        }
    }
    ok()
}
async fn dictate(State(c): App, Path(action): Path<String>) -> Done {
    match action.as_str() {
        "start" => c.dictate(None)?,
        "finish" => {
            c.ear.finish();
        }
        "cancel" => {
            c.ear.cancel();
        }
        _ => return Err(oops(StatusCode::NOT_FOUND, "Unknown action.")),
    }
    ok()
}
async fn setting(State(c): App, Path(key): Path<String>) -> Json<Value> {
    Json(json!({"value": c.db.kv(&format!("setting.{key}"))}))
}
async fn set_setting(State(c): App, Path(key): Path<String>, Json(v): Json<Value>) -> Done {
    if key == "project" {
        c.db.set_kv("project", &v)?;
    } else {
        c.db.set_kv(&format!("setting.{key}"), &v)?;
    }
    ok()
}
#[derive(Deserialize)]
struct Line {
    text: String,
}
#[derive(serde::Deserialize)]
struct Words {
    text: String,
    attached: Option<String>,
}
/// Which task some words ask for, when the small model that understands them is here. The words are not kept.
async fn understand_words(State(c): App, Json(r): Json<Words>) -> Json<Value> {
    match c.understand(&r.text, r.attached.as_deref()).await {
        Ok(task) => Json(json!({"capability": task, "model": crate::understand::MODEL})),
        Err(e) => {
            tracing::warn!("the small model could not understand a request: {e:#}");
            Json(json!({"capability": null, "model": crate::understand::MODEL}))
        }
    }
}

/// What the window wants in the log: lost 3D surfaces, errors. Never content.
async fn window_log(Json(l): Json<Line>) -> Done {
    tracing::warn!(target: "window", "{}", l.text.chars().take(500).collect::<String>());
    ok()
}
async fn choose_home(Json(f): Json<Folder>) -> Done {
    let p = std::path::PathBuf::from(&f.folder);
    if !p.is_absolute() {
        return Err(oops(StatusCode::BAD_REQUEST, "Choose a full path."));
    }
    Paths::choose(&p).map_err(|e| oops(StatusCode::BAD_REQUEST, format!("That folder cannot be used: {e}")))?;
    ok()
}
