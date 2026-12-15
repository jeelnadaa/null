//! The queue and the graphics lane: one heavy job at a time, saved before it starts, with bars that show real work.
use crate::{
    Core,
    capabilities::{self, Capability, Engine, Way},
    engines::{Outcome, Task, Trouble},
    gpu::Gpu,
    registry::{Model, REGISTRY},
    system,
    types::{Ask, Asset, Job, JobState, Message, Phase, Project, Run, Thread},
    util,
};
use anyhow::{Result, anyhow};
use rusqlite::params;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use tokio_util::sync::CancellationToken;

/// Memory is given back after this much rest.
const IDLE: Duration = Duration::from_secs(600);
/// Jobs for the model that is already loaded may go first, but never hold others up longer than this.
const PATIENCE: i64 = 180_000;

/// Why a job was not accepted.
#[derive(Debug)]
pub enum Refusal {
    Bad(String),
    /// something must be downloaded first
    Missing {
        model: &'static Model,
        bytes: u64,
        engine: Option<Engine>,
        engine_bytes: u64,
    },
    Broken(anyhow::Error),
}
impl From<anyhow::Error> for Refusal {
    fn from(e: anyhow::Error) -> Self {
        Self::Broken(e)
    }
}
impl std::fmt::Display for Refusal {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self {
            Self::Bad(s) => f.write_str(s),
            Self::Missing { model, bytes, engine_bytes, .. } => write!(f, "{} is needed first. It is a {} download.", model.name, util::gb(bytes + engine_bytes)),
            Self::Broken(e) => write!(f, "{e:#}"),
        }
    }
}
fn bad<T>(s: impl Into<String>) -> Result<T, Refusal> {
    Err(Refusal::Bad(s.into()))
}

#[derive(Default)]
struct State {
    /// waiting and running jobs, in order, and the most recent finished ones
    list: Vec<Job>,
    running: Option<(String, CancellationToken)>,
    /// moved to the front by hand
    pinned: HashSet<String>,
}
#[derive(Default)]
pub struct Jobs {
    state: Mutex<State>,
    pictures: Mutex<HashMap<String, (&'static str, Vec<u8>)>>,
}

impl Jobs {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn all(&self) -> Vec<Job> {
        self.lock().list.clone()
    }
    pub fn get(&self, id: &str) -> Option<Job> {
        self.lock().list.iter().find(|j| j.id == id).cloned()
    }
    /// The newest live picture of a job.
    pub fn picture(&self, id: &str) -> Option<(&'static str, Vec<u8>)> {
        self.pictures.lock().unwrap_or_else(|e| e.into_inner()).get(id).cloned()
    }
    pub fn busy(&self) -> bool {
        self.lock().running.is_some()
    }
}

impl Core {
    // ------------------------------------------------------------------ changing jobs
    pub fn store_job(&self, j: &Job) -> Result<()> {
        let data = serde_json::to_string(j)?;
        self.db.with(|c| {
            c.execute(
                "INSERT INTO jobs(id, at, state, data) VALUES(?1, ?2, ?3, ?4) ON CONFLICT(id) DO UPDATE SET state = ?3, data = ?4",
                params![j.id, j.created_at, j.state.name(), data],
            )
        })?;
        Ok(())
    }
    /// Changes a job, saves it, and tells everyone.
    fn change(&self, id: &str, f: impl FnOnce(&mut Job)) -> Option<Job> {
        let j = {
            let mut s = self.jobs.lock();
            let j = s.list.iter_mut().find(|j| j.id == id)?;
            f(j);
            j.clone()
        };
        if let Err(e) = self.store_job(&j) {
            tracing::error!("could not save {id}: {e:#}");
        }
        self.emit("job", json!(j));
        Some(j)
    }

    /// After a restart: waiting jobs still wait, and a job that was cut off says so.
    pub fn recover(&self) -> Result<()> {
        let mut list: Vec<Job> = self.db.query("SELECT data FROM jobs WHERE state IN ('queued', 'running') ORDER BY at", [])?;
        for j in list.iter_mut().filter(|j| j.state == JobState::Running) {
            (j.state, j.ended_at, j.vram_mb) = (JobState::Failed, Some(util::now()), 0);
            (j.error, j.fix) = (Some("null closed while this was running.".into()), Some("Nothing else was lost. You can start it again.".into()));
            self.store_job(j)?;
        }
        let mut done: Vec<Job> = self.db.query("SELECT data FROM jobs WHERE state NOT IN ('queued', 'running') ORDER BY at DESC LIMIT 300", [])?;
        let known: HashSet<String> = list.iter().map(|j| j.id.clone()).collect();
        done.retain(|j| !known.contains(&j.id));
        done.reverse();
        done.extend(list);
        self.jobs.lock().list = done;
        Ok(())
    }

    pub fn project(&self, id: &str) -> Option<Project> {
        self.db.get("projects", id).ok().flatten()
    }

    /// Whether everything a way needs is here: its models, and an engine that is new enough.
    pub fn way_ready(&self, w: &Way) -> bool {
        w.models().all(|m| self.downloads.ready(m)) && self.installer.ready(w.engine) && w.engine_version.as_deref().is_none_or(|v| self.installer.at_least(w.engine, v))
    }

    /// Chooses the model: the one asked for, the one that made the source, or the best that is ready and whose licence allows the work.
    fn choose(&self, cap: &'static Capability, ask: &Ask, quality: &str, commercial: bool, source: Option<&Asset>) -> Result<&'static Way, Refusal> {
        let allowed = |w: &&Way| !commercial || w.models().all(|m| REGISTRY.model(m).is_some_and(|m| m.licence != "noncommercial"));
        if let Some(id) = &ask.model {
            let Some(w) = cap.ways.iter().find(|w| w.model == *id) else {
                return bad(format!("{id} cannot do this. Choose from: {}.", cap.ways.iter().map(|w| w.model.as_str()).collect::<Vec<_>>().join(", ")));
            };
            return if allowed(&w) { Ok(w) } else { bad("This project is commercial, and that model is for personal use only.") };
        }
        // a change is made by the model that made the original, when it can do it
        let made_by = source.and_then(|s| s.recipe.as_ref()).and_then(|r| r["model"].as_str());
        if cap.revises
            && let Some(w) = cap.ways.iter().filter(allowed).find(|w| Some(w.model.as_str()) == made_by)
        {
            return Ok(w);
        }
        let mut ways: Vec<&Way> = cap.ways.iter().filter(allowed).collect();
        if quality == "draft" {
            ways.sort_by_key(|w| !w.draft); // the quick one first
        }
        let ready = ways.iter().find(|w| self.way_ready(w)).copied();
        ready.or(ways.first().copied()).ok_or_else(|| Refusal::Bad("No model with a commercial licence can do this yet.".into()))
    }

    pub fn enqueue(self: &Arc<Self>, ask: Ask, agent: Option<(String, String)>) -> Result<Job, Refusal> {
        let Some(cap) = capabilities::capability(&ask.capability) else { return bad(format!("null cannot do “{}”.", ask.capability)) };
        let quality = ask.quality.clone().unwrap_or_else(|| "quality".into());
        if !["draft", "quality", "maximum"].contains(&quality.as_str()) {
            return bad("Quality must be draft, quality or maximum.");
        }
        let project = match &ask.project {
            Some(p) => p.clone(),
            None => self.db.kv("project").and_then(|v| v.as_str().map(String::from)).unwrap_or_else(|| "first".into()),
        };
        let Some(home) = self.project(&project) else { return bad("That project does not exist.") };
        let mut prompt = ask.prompt.trim().to_string();
        if prompt.chars().count() > 20_000 {
            return bad("That text is too long. The limit is 20,000 characters.");
        }
        let source = match &ask.source {
            Some(id) => Some(self.asset(id)?.filter(|a| a.deleted_at.is_none()).ok_or_else(|| Refusal::Bad("The file to start from is not in the library.".into()))?),
            None => None,
        };
        if cap.needs.as_deref() == Some("text") && ask.params.get("text").and_then(Value::as_str).is_none_or(|s| s.trim().is_empty()) {
            return bad("Choose the text to change.");
        }
        if let Some(needs) = cap.needs.as_ref().filter(|n| *n != "text")
            && source.as_ref().is_none_or(|a| a.kind != *needs)
        {
            return bad(format!(
                "“{}” needs {}.",
                cap.label,
                match needs.as_str() {
                    "image" => "a picture",
                    "video" => "a video",
                    "3d" => "a 3D model",
                    _ => "a recording",
                }
            ));
        }
        if prompt.is_empty() {
            if cap.id == "language.chat" && source.is_some() {
                prompt = "Describe this picture.".into();
            } else if cap.needs.is_none() {
                return bad("Describe what to make.");
            }
        }
        let way = self.choose(cap, &ask, &quality, ask.commercial.unwrap_or(false) || home.commercial, source.as_ref())?;
        let model = REGISTRY.model(&way.model).ok_or_else(|| anyhow!("unknown model {}", way.model))?;
        let from_seed = ask.params.get("seed").and_then(|v| v.as_u64().or_else(|| v.as_str()?.trim().parse().ok()));
        // a 3D model is rebuilt the way it was first built
        let old_seed = source.as_ref().filter(|_| cap.id == "3d.revise").and_then(|s| s.recipe.as_ref()?["params"]["seed"].as_u64());
        let seed = ask.seed.or(from_seed).or(old_seed).unwrap_or_else(|| rand::random_range(10_000..100_000));
        let mut settings = capabilities::settle(cap, way, &quality, &prompt, seed, &ask.params).map_err(Refusal::Bad)?;
        if let Some(text) = ask.params.get("text").filter(|_| cap.needs.as_deref() == Some("text")) {
            settings.insert("text".into(), text.clone());
        }
        capabilities::check(&settings).map_err(Refusal::Bad)?;

        let missing: Vec<&str> = way.models().filter(|m| !self.downloads.ready(m)).collect();
        let old = way.engine_version.as_deref().is_some_and(|v| self.installer.ready(way.engine) && !self.installer.at_least(way.engine, v));
        let engine = Some(way.engine).filter(|e| !self.installer.ready(*e) || old);
        if !missing.is_empty() || engine.is_some() {
            let bytes: u64 = missing.iter().map(|m| self.downloads.missing(m)).sum();
            if !ask.fetch {
                let first = missing.first().and_then(|m| REGISTRY.model(m)).unwrap_or(model);
                return Err(Refusal::Missing { model: first, bytes, engine, engine_bytes: engine.map(|e| self.installer.size(e)).unwrap_or(0) });
            }
            let ids: Vec<String> = missing.iter().map(|m| m.to_string()).collect();
            self.downloads.want(self, &ids).map_err(|e| Refusal::Bad(e.to_string()))?;
            if let Some(e) = engine {
                self.installer.install(self, e);
            }
        }
        let phases = self.expect(cap, way, &quality, &prompt);
        let from = source.as_ref().map(|s| s.name.clone());
        let title = ask.title.or_else(|| Some(prompt.lines().next().unwrap_or_default().chars().take(120).collect::<String>()).filter(|s| !s.is_empty()));
        let job = Job {
            id: util::id("j"),
            capability: cap.id.clone(),
            kind: cap.kind.clone(),
            title: title.unwrap_or_else(|| from.map(|f| format!("{}: {f}", cap.label)).unwrap_or_else(|| cap.label.clone())),
            prompt,
            model: format!("{} {}", model.name, model.variant).trim().into(),
            model_id: model.id.clone(),
            project,
            agent: agent.as_ref().map(|a| a.1.clone()),
            agent_id: agent.map(|a| a.0),
            quality,
            seed,
            eta_ms: phases.iter().map(|p| p.ms).sum(),
            phases,
            created_at: util::now(),
            source: ask.source,
            message_id: ask.message_id,
            params: settings,
            ..Default::default()
        };
        self.store_job(&job)?; // on disk before anything starts
        {
            let mut s = self.jobs.lock();
            s.list.push(job.clone());
            let finished = s.list.iter().filter(|j| j.state.ended()).count();
            if finished > 300 {
                let mut drop = finished - 300;
                s.list.retain(|j| {
                    !(j.state.ended() && drop > 0 && {
                        drop -= 1;
                        true
                    })
                });
            }
        }
        self.mark_waiting();
        self.emit("job", json!(self.jobs.get(&job.id)));
        self.wake();
        Ok(self.jobs.get(&job.id).unwrap_or(job))
    }

    /// Phases with the time they take on this computer, learned from earlier jobs.
    fn expect(&self, cap: &Capability, way: &Way, quality: &str, prompt: &str) -> Vec<Phase> {
        let mut phases = way.phases(quality);
        let sql = "SELECT data FROM runs WHERE capability = ?1 AND model = ?2 AND quality = ?3 AND status = 'done' ORDER BY at DESC LIMIT 5";
        let past: Vec<Run> = self.db.query(sql, params![cap.id, way.model, quality]).unwrap_or_default();
        for p in &mut phases {
            // a model that was already in memory says nothing about loading
            let mut times: Vec<i64> = past.iter().flat_map(|r| &r.phases).filter(|(id, ms)| *id == p.id && (p.id != "load" || *ms > 1500)).map(|x| x.1).collect();
            if !times.is_empty() {
                times.sort_unstable();
                p.ms = times[times.len() / 2].max(50); // the middle one, so one slow day does not count
            }
            // speaking takes as long as the text is
            if cap.id == "audio.speak" && p.id == "generate" {
                p.ms = (prompt.chars().count() as i64 * if way.model == "kokoro" { 8 } else { 210 }).max(800);
            }
        }
        phases
    }

    pub fn cancel(&self, id: &str) -> bool {
        let running = {
            let s = self.jobs.lock();
            s.running.as_ref().filter(|r| r.0 == id).map(|r| r.1.clone())
        };
        if let Some(stop) = running {
            stop.cancel();
            return true;
        }
        let was = self.jobs.get(id).is_some_and(|j| j.state == JobState::Queued);
        if was {
            self.change(id, |j| (j.state, j.ended_at, j.waiting) = (JobState::Cancelled, Some(util::now()), None));
            self.ended.notify_waiters();
        }
        was
    }

    /// Runs a job again, with a lighter quality when asked.
    pub fn retry(self: &Arc<Self>, id: &str, quality: Option<String>, fetch: bool) -> Result<Job, Refusal> {
        let old = match self.jobs.get(id) {
            Some(j) => j,
            None => self.db.get::<Job>("jobs", id)?.ok_or_else(|| Refusal::Bad("That job no longer exists.".into()))?,
        };
        if !old.state.ended() {
            return Ok(old);
        }
        let same = quality.as_ref().is_none_or(|q| *q == old.quality);
        let ask = Ask {
            capability: old.capability,
            prompt: old.prompt,
            quality: quality.or(Some(old.quality)),
            source: old.source,
            project: Some(old.project),
            title: Some(old.title),
            model: Some(old.model_id),
            seed: Some(old.seed),
            params: if same { old.params } else { Default::default() },
            message_id: old.message_id.clone(),
            commercial: None,
            fetch,
        };
        let job = self.enqueue(ask, old.agent_id.zip(old.agent))?;
        if let Some(m) = &old.message_id {
            self.change_message(m, |m| m.job_id = Some(job.id.clone()))?;
        }
        Ok(job)
    }

    pub fn move_up(&self, id: &str) {
        {
            let mut s = self.jobs.lock();
            let (Some(at), Some(first)) =
                (s.list.iter().position(|j| j.id == id && j.state == JobState::Queued), s.list.iter().position(|j| j.state == JobState::Queued))
            else {
                return;
            };
            let j = s.list.remove(at);
            s.list.insert(first, j);
            s.pinned.insert(id.into());
        }
        self.emit("order", json!(self.jobs.all().iter().filter(|j| j.state == JobState::Queued).map(|j| j.id.clone()).collect::<Vec<_>>()));
    }

    /// Notes which waiting jobs still need a download, so the window can say so.
    fn mark_waiting(&self) {
        let queued: Vec<Job> = self.jobs.lock().list.iter().filter(|j| j.state == JobState::Queued).cloned().collect();
        for j in queued {
            let Some(way) = way_of(&j) else { continue };
            let old = way.engine_version.as_deref().is_some_and(|v| !self.installer.at_least(way.engine, v));
            let engine = Some(way.engine).filter(|e| !self.installer.ready(*e) || old).map(|e| format!("engine:{}", e.id()));
            let waiting = way.models().find(|m| !self.downloads.ready(m)).map(|m| format!("model:{m}")).or(engine);
            if waiting != j.waiting {
                self.change(&j.id, |j| j.waiting = waiting);
            }
        }
    }

    fn next(&self, warm: Option<&str>) -> Option<Job> {
        self.mark_waiting();
        let s = self.jobs.lock();
        let ready: Vec<&Job> = s.list.iter().filter(|j| j.state == JobState::Queued && j.waiting.is_none()).collect();
        // your own jobs go before those of agents
        let own = ready.iter().any(|j| j.agent.is_none());
        let line: Vec<&&Job> = ready.iter().filter(|j| !own || j.agent.is_none()).collect();
        let first = line.first()?;
        let patient = util::now() - first.created_at < PATIENCE && !s.pinned.contains(&first.id);
        let same = line.iter().find(|j| patient && Some(j.model_id.as_str()) == warm);
        Some((**same.unwrap_or(first)).clone())
    }

    // ------------------------------------------------------------------ the lane
    pub async fn work(self: Arc<Self>) {
        let mut rest = Instant::now();
        loop {
            let warm = self.lane.lock().await.warm.clone();
            if let Some(job) = self.next(warm.as_ref().map(|w| w.1.as_str())) {
                self.clone().perform(job, warm.map(|w| w.1)).await;
                rest = Instant::now();
                continue;
            }
            tokio::select! {
                _ = self.wake.notified() => {}
                _ = tokio::time::sleep(Duration::from_secs(20)) => if rest.elapsed() > IDLE {
                    let mut lane = self.lane.lock().await;
                    if lane.warm.is_some() {
                        lane.rest().await;
                        self.emit("rest", Value::Null);
                    }
                },
            }
        }
    }

    async fn perform(self: Arc<Self>, job: Job, warm: Option<String>) {
        let stop = CancellationToken::new();
        self.jobs.lock().running = Some((job.id.clone(), stop.clone()));
        let started = util::now();
        let job = self
            .change(&job.id, |j| {
                (j.state, j.started_at, j.phase, j.step, j.phase_frac, j.overall) = (JobState::Running, Some(started), 0, 0.0, 0.0, 0.0);
                if warm.as_deref() == Some(&j.model_id)
                    && let Some(p) = j.phases.iter_mut().find(|p| p.id == "load")
                {
                    p.ms = p.ms.min(400);
                }
                j.eta_ms = j.phases.iter().map(|p| p.ms).sum();
            })
            .unwrap_or(job);
        let reporter = Reporter::new(self.clone(), &job, stop);
        let result = {
            let mut lane = self.lane.lock().await;
            let work = async {
                let mut task = self.prepare(&job)?;
                let engine = engine_of(&job).ok_or_else(|| anyhow!("no engine can do this"))?;
                if job.capability == "audio.song" && task.params.get("lyrics").and_then(Value::as_str).is_none_or(|s| s.trim().is_empty()) {
                    reporter.phase("lyrics", 0.0, 0.0);
                    let words = lane.ask(&self, WRITER, LYRICIST, &job.prompt, 700).await?;
                    task.params.insert("lyrics".into(), json!(words.trim()));
                    self.change(&job.id, |j| {
                        j.params.insert("lyrics".into(), json!(words.trim()));
                    });
                }
                lane.run(&self, engine, &task, &reporter).await
            };
            tokio::select! {
                r = work => r,
                () = reporter.keep_time() => unreachable!("the clock never stops first"),
            }
        };
        let result = match result {
            Ok(o) => self.finish(&job, o, started).await.map_err(Trouble::from),
            Err(e) => Err(e),
        };
        self.conclude(&job, result, reporter, started);
    }

    fn prepare(&self, job: &Job) -> Result<Task, Trouble> {
        let cap = capabilities::capability(&job.capability).ok_or_else(|| anyhow!("unknown capability"))?;
        let way = cap.ways.iter().find(|w| w.model == job.model_id).ok_or_else(|| anyhow!("unknown model"))?;
        let special = way.settings(&job.quality).get("_workflow").and_then(Value::as_str).map(String::from);
        let workflow = special.or(way.workflow.clone());
        let mut params = job.params.clone();
        if cap.id == "language.chat" {
            params.entry("messages").or_insert_with(|| self.conversation(job));
        }
        let source = match &job.source {
            Some(id) => {
                let mut a = self.asset(id)?.ok_or_else(|| Trouble::Input("The file to start from was deleted.".into()))?;
                // a 3D model is changed through the picture it was made from
                if cap.id == "3d.revise" {
                    a = a
                        .from
                        .as_ref()
                        .and_then(|f| self.asset(f).ok().flatten())
                        .filter(|p| p.kind == "image")
                        .ok_or_else(|| Trouble::Input("This model was not made from a picture in the library, so it cannot be changed this way.".into()))?;
                }
                let p = self.asset_path(&a);
                if !p.exists() {
                    return Err(Trouble::Input(format!("The file of “{}” is missing from the library folder.", a.name)));
                }
                Some((a, p))
            }
            None => None,
        };
        if let Some((a, _)) = &source {
            fit_to(cap, &mut params, a);
        }
        Ok(Task { job: job.clone(), params, workflow, source })
    }

    /// What was said before in this conversation, so answers can follow on.
    fn conversation(&self, job: &Job) -> Value {
        let Some(m) = job.message_id.as_ref().and_then(|id| self.message(id)) else { return json!([]) };
        let sql = "SELECT data FROM messages WHERE thread = ?1 AND at < ?2 ORDER BY at DESC LIMIT 13";
        let mut past: Vec<Message> = self.db.query(sql, params![m.thread, m.at]).unwrap_or_default();
        past.reverse();
        past.pop(); // the question itself is sent separately
        let turns = past
            .iter()
            .filter(|m| !m.text.is_empty())
            .map(|m| json!({"role": if m.who == "you" { "user" } else { "assistant" }, "content": m.text.chars().take(4000).collect::<String>()}));
        let mut out: Vec<Value> = vec![];
        for t in turns {
            match out.last_mut().filter(|l| l["role"] == t["role"]) {
                // some models insist on strict turns
                Some(l) => l["content"] = json!(format!("{}\n{}", l["content"].as_str().unwrap_or(""), t["content"].as_str().unwrap_or(""))),
                None => out.push(t),
            }
        }
        if out.first().is_some_and(|f| f["role"] == "assistant") {
            out.remove(0);
        }
        if out.last().is_some_and(|l| l["role"] == "user") {
            out.pop();
        }
        json!(out)
    }

    async fn finish(&self, job: &Job, o: Outcome, started: i64) -> Result<Done> {
        let made = match o {
            Outcome::Text { text, output } => return Ok(Done { text: Some(text), output, ..Default::default() }),
            Outcome::File(m) => m,
        };
        let source = job.source.as_ref().and_then(|id| self.asset(id).ok().flatten());
        let model = REGISTRY.model(&job.model_id);
        let (how, after) = match job.capability.as_str() {
            "image.edit" => ("Edited", "edited"),
            "image.upscale" => ("Upscaled", "larger"),
            "image.cutout" => ("Cut out", "cut out"),
            "video.animate" => ("Animated", "moving"),
            "video.interpolate" => ("Smoothed", "smooth"),
            "video.revise" | "audio.revise" => ("Changed", "changed"),
            "3d.create" => ("Made 3D", "model"),
            "3d.revise" => ("Changed", "changed"),
            _ => ("", ""),
        };
        let mut how = how.to_string();
        if job.capability == "image.edit"
            && job.params.get("keep").and_then(Value::as_bool).unwrap_or(true)
            && let Some(s) = &source
        {
            let (original, edited) = (self.asset_path(s), made.path.clone());
            match tokio::task::spawn_blocking(move || crate::assets::keep_rest(&original, &edited)).await? {
                Ok(share) if share < 1.0 => how = format!("Edited, {:.0}% changed", (share * 100.0).max(1.0)),
                Ok(_) => {}
                Err(e) => tracing::warn!("the rest of the picture was not kept: {e:#}"),
            }
        }
        let name = match &source {
            Some(s) if !after.is_empty() => format!("{}, {after}", s.name),
            _ => short(&job.title),
        };
        // a changed 3D model: the changed picture is kept too, so the next change starts from it
        let mut from = job.source.clone();
        let mut thumb = source.as_ref().filter(|_| job.kind == "3d").and_then(|s| s.thumb.clone());
        if let Some(pic) = made.meta.get("picture").and_then(Value::as_str).map(PathBuf::from).filter(|p| p.exists()) {
            let made_pic = crate::assets::Made { path: pic, kind: "image".into(), meta: Value::Null, text: None };
            let info = Asset {
                name: format!("{name}, picture"),
                prompt: job.prompt.clone(),
                model: REGISTRY.model("flux-3-klein").map(|m| m.name.clone()).unwrap_or_default(),
                seed: job.seed,
                project: job.project.clone(),
                agent: job.agent.clone(),
                from: job.source.clone(),
                how: Some("Changed picture".into()),
                licence: strictest(
                    REGISTRY.model("flux-3-klein").map(|m| m.licence.as_str()).unwrap_or("open"),
                    source.as_ref().map(|s| s.licence.as_str()).unwrap_or("open"),
                )
                .into(),
                ..Default::default()
            };
            match self.keep(made_pic, info).await {
                Ok(p) => {
                    (from, thumb) = (Some(p.id.clone()), p.thumb.clone());
                }
                Err(e) => tracing::warn!("the changed picture was not kept: {e:#}"),
            }
        }
        let info = Asset {
            name,
            prompt: job.prompt.clone(),
            model: model.map(|m| m.name.clone()).unwrap_or_default(),
            seed: job.seed,
            ms: util::now() - started,
            project: job.project.clone(),
            agent: job.agent.clone(),
            from,
            thumb,
            how: Some(how).filter(|s| !s.is_empty()),
            // a result is only as free as the least free thing it was made from
            licence: strictest(model.map(|m| m.licence.as_str()).unwrap_or("open"), source.as_ref().map(|s| s.licence.as_str()).unwrap_or("open")).into(),
            tags: if job.capability == "image.cutout" { vec!["cut-out".into()] } else { vec![] },
            recipe: Some(
                json!({"capability": job.capability, "model": job.model_id, "quality": job.quality, "params": job.params, "parts": made.meta.get("parts"), "null": env!("CARGO_PKG_VERSION")}),
            ),
            ..Default::default()
        };
        Ok(Done { asset: Some(self.keep(made, info).await?), ..Default::default() })
    }

    /// Writes down how it ended: the job, its message, its measurements, and who is told.
    fn conclude(self: &Arc<Self>, job: &Job, result: Result<Done, Trouble>, r: Reporter, started: i64) {
        let phases = r.times();
        let (mut cause, mut done) = (None, Done::default());
        let state = match result {
            Ok(d) => {
                done = d;
                JobState::Done
            }
            Err(Trouble::Stopped) => JobState::Cancelled,
            Err(e) => {
                let (c, error, fix) = explain(&e, job);
                cause = Some((c, error, fix));
                JobState::Failed
            }
        };
        let now = util::now();
        self.jobs.lock().running = None;
        self.jobs.pictures.lock().unwrap_or_else(|e| e.into_inner()).remove(&job.id);
        let ended = self.change(&job.id, |j| {
            (j.state, j.ended_at, j.eta_ms, j.vram_mb, j.note) = (state, Some(now), 0, 0, None);
            if state == JobState::Done {
                j.overall = 1.0;
            }
            (j.result, j.output) = (done.asset.as_ref().map(|a| a.id.clone()), done.output.clone());
            if done.text.is_some() {
                j.text = done.text.clone();
            }
            (j.error, j.fix) = cause.clone().map(|c| (Some(c.1), Some(c.2))).unwrap_or_default();
        });
        if let Some(m) = &job.message_id
            && let Err(e) = self.change_message(m, |m| {
                m.asset_id = done.asset.as_ref().map(|a| a.id.clone());
                if let Some(t) = &done.text {
                    m.text = t.clone();
                }
            })
        {
            tracing::error!("could not save the answer: {e:#}");
        }
        let seen = r.seen();
        let of = |id: &str| phases.iter().filter(|p| p.0 == id).map(|p| p.1).sum::<i64>() as f64 / 1000.0;
        let (total, load, save) = ((now - started) as f64 / 1000.0, of("load"), of("save"));
        let run = Run {
            at: job.created_at,
            job: job.id.clone(),
            kind: job.kind.clone(),
            capability: job.capability.clone(),
            model: job.model_id.clone(),
            project: job.project.clone(),
            source: job.agent.clone().unwrap_or_else(|| "App".into()),
            quality: job.quality.clone(),
            size: size_label(job, done.asset.as_ref()),
            status: state.name().into(),
            cause: cause.map(|c| c.0.into()),
            wait: (started - job.created_at).max(0) as f64 / 1000.0,
            work: (total - load - save).max(0.0),
            total,
            load,
            save,
            vram: seen.vram as f64 / 1024.0,
            ram: seen.ram as f64 / 1024.0,
            wh: seen.wh,
            from: job.source.as_ref().and_then(|id| self.asset(id).ok().flatten()).map(|a| a.kind).unwrap_or_else(|| "text".into()),
            phases,
            result: done.asset.as_ref().map(|a| a.id.clone()),
        };
        let data = serde_json::to_string(&run).unwrap_or_default();
        let saved = self.db.with(|c| {
            c.execute(
                "INSERT OR REPLACE INTO runs VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![run.job, run.at, run.capability, run.model, run.quality, run.status, data],
            )
        });
        if let Err(e) = saved {
            tracing::error!("could not save measurements: {e:#}");
        }
        self.emit("run", json!(run));
        self.ended.notify_waiters();
        if let Some(j) = ended {
            self.after(&j);
        }
    }

    /// Waits until a job ends or the time is up, and returns it as it is then.
    pub async fn wait_for(&self, id: &str, limit: Duration) -> Option<Job> {
        let until = tokio::time::Instant::now() + limit;
        loop {
            let ended = self.ended.notified();
            let j = self.jobs.get(id)?;
            if j.state.ended() || tokio::time::timeout_at(until, ended).await.is_err() {
                return self.jobs.get(id);
            }
        }
    }

    // ------------------------------------------------------------------ conversations
    pub fn message(&self, id: &str) -> Option<Message> {
        self.db.query("SELECT data FROM messages WHERE id = ?1", [id]).ok()?.pop()
    }
    pub fn save_message(&self, m: &Message) -> Result<()> {
        let data = serde_json::to_string(m)?;
        self.db.with(|c| c.execute("INSERT INTO messages VALUES(?1, ?2, ?3, ?4) ON CONFLICT(id) DO UPDATE SET data = ?4", params![m.id, m.at, m.thread, data]))?;
        self.emit("message", json!(m));
        Ok(())
    }
    fn change_message(&self, id: &str, f: impl FnOnce(&mut Message)) -> Result<()> {
        if let Some(mut m) = self.message(id) {
            f(&mut m);
            self.save_message(&m)?;
        }
        Ok(())
    }
    /// A question in a conversation: two messages and one job.
    pub fn send(self: &Arc<Self>, thread: &str, mut ask: Ask) -> Result<Job, Refusal> {
        let Some(mut t) = self.db.get::<Thread>("threads", thread)? else { return bad("That conversation no longer exists.") };
        let (now, label) = (util::now(), capabilities::capability(&ask.capability).map(|c| c.label.clone()).unwrap_or_default());
        let said = if ask.prompt.trim().is_empty() { label } else { ask.prompt.trim().into() };
        let q = Message { id: util::id("m"), thread: thread.into(), who: "you".into(), text: said.clone(), at: now, attach: ask.source.clone(), ..Default::default() };
        let mut a = Message { id: util::id("m"), thread: thread.into(), who: "lab".into(), at: now + 1, ..Default::default() };
        (ask.project, ask.message_id) = (Some(t.project.clone()), Some(a.id.clone()));
        self.save_message(&q)?;
        self.save_message(&a)?;
        let job = match self.enqueue(ask, None) {
            Ok(j) => j,
            Err(e) => {
                for id in [&q.id, &a.id] {
                    self.db.with(|c| c.execute("DELETE FROM messages WHERE id = ?1", [id]))?;
                    self.emit("unsaid", json!({"id": id}));
                }
                return Err(e);
            }
        };
        // the job may have ended already, so only add to what is there now
        a = self.message(&a.id).unwrap_or(a);
        a.job_id = Some(job.id.clone());
        self.save_message(&a)?;
        if t.title == "New conversation" {
            t.title = short(&said);
        }
        t.at = now;
        self.db.put("threads", &t.id, t.at, &t)?;
        self.emit("thread", json!(t));
        Ok(job)
    }
}

#[derive(Default)]
struct Done {
    asset: Option<Asset>,
    text: Option<String>,
    output: Option<Value>,
}

/// Writes words for songs.
const WRITER: &str = "qwen3.5-4b";
const LYRICIST: &str = "Write song lyrics for the description you are given. Use short lines that can be sung, in the language of the description. Mark the parts with [verse], [chorus] and [bridge] on their own lines. Two verses and a chorus are enough. Reply with the lyrics only.";

fn way_of(j: &Job) -> Option<&'static Way> {
    capabilities::capability(&j.capability)?.ways.iter().find(|w| w.model == j.model_id)
}

/// Settings that follow from the file a job starts from: its length, its shape, its words.
fn fit_to(cap: &Capability, p: &mut crate::types::Params, a: &Asset) {
    let recipe = a.recipe.clone().unwrap_or(Value::Null);
    let old = &recipe["params"];
    match cap.id.as_str() {
        "video.revise" => {
            // the model takes 4n+1 frames, and the clip keeps its shape
            let frames = ((a.seconds.unwrap_or(2.0) * 24.0) as u64).clamp(9, 121);
            p.insert("frames".into(), json!((frames - 1) / 4 * 4 + 1));
            if a.height > a.width {
                let (w, h) = (p["width"].clone(), p["height"].clone());
                p.insert("width".into(), h);
                p.insert("height".into(), w);
            }
        }
        "audio.revise" => {
            p.insert("seconds".into(), json!(a.seconds.unwrap_or(10.0).clamp(1.0, 180.0)));
            // the change is described on top of what it was
            let then = old["prompt"].as_str().unwrap_or(&a.prompt);
            let now = p.get("prompt").and_then(Value::as_str).unwrap_or_default().to_string();
            p.insert("prompt".into(), json!(if then.is_empty() { now } else { format!("{then}, {now}") }));
            if p.get("lyrics").and_then(Value::as_str).is_none_or(str::is_empty) {
                p.insert("lyrics".into(), old.get("lyrics").cloned().unwrap_or(json!("[Instrumental]")));
            }
            // speech: the worker needs the old sentences and voice
            for k in ["voice", "language", "style", "speed", "temperature", "sample"] {
                if let Some(v) = old.get(k).filter(|_| !p.contains_key(k)) {
                    p.insert(k.into(), v.clone());
                }
            }
            p.insert("parts".into(), recipe["parts"].clone());
            p.insert("before".into(), json!(a.text.clone().unwrap_or_default()));
        }
        "video.interpolate" => {
            let times = p.get("times").and_then(Value::as_u64).unwrap_or(2);
            p.insert("fps".into(), json!(24 * times));
        }
        "3d.revise" => {
            for k in ["triangles", "texture"] {
                if let Some(v) = old.get(k) {
                    p.entry(k).or_insert(v.clone());
                }
            }
        }
        _ => {}
    }
}

fn engine_of(j: &Job) -> Option<Engine> {
    capabilities::capability(&j.capability)?.ways.iter().find(|w| w.model == j.model_id).map(|w| w.engine)
}
fn strictest<'a>(a: &'a str, b: &'a str) -> &'a str {
    let rank = |l: &str| ["open", "conditional", "region", "noncommercial"].iter().position(|x| *x == l).unwrap_or(3);
    if rank(a) >= rank(b) { a } else { b }
}
/// The start of a text, cut between words.
fn short(s: &str) -> String {
    let line = s.lines().next().unwrap_or_default().trim().trim_end_matches(['.', ',']);
    let mut out = String::new();
    for w in line.split_whitespace() {
        if out.chars().count() + w.chars().count() > 44 && !out.is_empty() {
            break;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(w);
    }
    let out: String = out.trim_end_matches([',', ';', ':']).chars().take(60).collect();
    if out.is_empty() { "Untitled".into() } else { out }
}
fn size_label(job: &Job, a: Option<&Asset>) -> String {
    let n = |k: &str| job.params.get(k).and_then(Value::as_u64);
    match job.kind.as_str() {
        "image" => {
            a.and_then(|a| a.width.max(a.height)).map(|s| s.to_string()).or_else(|| n("width").max(n("height")).map(|s| s.to_string())).unwrap_or_else(|| "Other".into())
        }
        "video" => a.and_then(|a| a.width.min(a.height)).map(|s| format!("{s}p")).or_else(|| n("height").map(|h| format!("{h}p"))).unwrap_or_else(|| "Other".into()),
        "3d" => format!("{}", n("texture").unwrap_or(2048)),
        _ => if a.and_then(|a| a.seconds).unwrap_or(0.0) > 30.0 || job.prompt.len() > 400 { "Long" } else { "Short" }.into(),
    }
}

/// What went wrong and what helps, in plain words.
fn explain(e: &Trouble, job: &Job) -> (&'static str, String, String) {
    match e {
        Trouble::Memory => (
            "Out of memory",
            "The graphics card ran out of memory.".into(),
            if job.quality == "draft" {
                "Close games and browsers that use the graphics card, then try again."
            } else {
                "Try Draft quality, or close games and browsers that use the graphics card."
            }
            .into(),
        ),
        Trouble::Engine(s) => ("Engine stopped", s.clone(), "It starts fresh for the next job, so trying again often works. The details are in the logs folder.".into()),
        Trouble::Input(s) => ("Refused", s.clone(), "Change the words or the file, then try again.".into()),
        Trouble::Stopped => ("Stopped", String::new(), String::new()),
    }
}

// ---------------------------------------------------------------------- progress
#[derive(Clone, Copy, Default)]
struct Seen {
    vram: u64,
    ram: u64,
    wh: f64,
}
struct Live {
    phase: usize,
    step: f64,
    steps: f64,
    /// finished passes of a phase that counts to the end more than once
    pass: usize,
    frac: f64,
    since: Instant,
    times: Vec<(String, i64)>,
    told: Instant,
    picture: u32,
    gpu: Gpu,
    seen: Seen,
}
/// Turns engine events into one honest bar. It only moves forward.
pub struct Reporter {
    core: Arc<Core>,
    id: String,
    phases: Vec<Phase>,
    pub cancel: CancellationToken,
    live: Mutex<Live>,
}

impl Reporter {
    fn new(core: Arc<Core>, job: &Job, cancel: CancellationToken) -> Self {
        let now = Instant::now();
        let live =
            Live { phase: 0, step: 0.0, steps: 0.0, pass: 0, frac: 0.0, since: now, times: vec![], told: now, picture: 0, gpu: Gpu::default(), seen: Seen::default() };
        Self { core, id: job.id.clone(), phases: job.phases.clone(), cancel, live: Mutex::new(live) }
    }
    fn lock(&self) -> MutexGuard<'_, Live> {
        self.live.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn stopped(&self) -> bool {
        self.cancel.is_cancelled()
    }

    /// The engine reached a phase, or a step within it. No steps means that only time can tell.
    pub fn phase(&self, id: &str, step: f64, steps: f64) {
        let Some(at) = self.phases.iter().position(|p| p.id == id) else { return };
        let mut l = self.lock();
        if at < l.phase {
            return; // loading another part half-way is still part of the later phase
        }
        let moved = at > l.phase;
        if moved {
            let ms = l.since.elapsed().as_millis() as i64;
            let name = self.phases[l.phase].id.clone();
            l.times.push((name, ms));
            (l.phase, l.step, l.steps, l.pass, l.frac, l.since) = (at, 0.0, 0.0, 0, 0.0, Instant::now());
        }
        if steps > 0.0 {
            if step < l.step {
                l.pass += 1;
            }
            (l.step, l.steps) = (step, steps);
            let within = (step / steps).clamp(0.0, 1.0);
            let w = &self.phases[at].passes;
            let frac = if w.is_empty() { within } else { w[..l.pass.min(w.len() - 1)].iter().sum::<f64>() + w[l.pass.min(w.len() - 1)] * within };
            l.frac = l.frac.max(frac);
        } else if step > 0.0 {
            l.step = step; // words written so far: the length is not known ahead
        }
        if moved || l.told.elapsed() > Duration::from_millis(90) {
            self.tell(&mut l);
        }
    }
    /// Starting a program is not loading a model, so it is named and measured apart.
    pub fn starting(&self, on: bool) {
        let mut l = self.lock();
        if !on {
            let ms = l.since.elapsed().as_millis() as i64;
            l.times.push(("start".into(), ms));
            l.since = Instant::now();
        }
        if let Some(j) = self.core.jobs.lock().list.iter_mut().find(|j| j.id == self.id) {
            j.note = on.then(|| "Starting the engine".into());
        }
        self.tell(&mut l);
    }
    /// Text as it is written.
    pub fn write(&self, part: &str) {
        self.core.emit("text", json!({"job": self.id, "text": part}));
    }
    /// A live picture of what is being made.
    pub fn picture(&self, mime: &'static str, bytes: Vec<u8>) {
        self.core.jobs.pictures.lock().unwrap_or_else(|e| e.into_inner()).insert(self.id.clone(), (mime, bytes));
        let mut l = self.lock();
        l.picture += 1;
        self.tell(&mut l);
    }

    fn tell(&self, l: &mut Live) {
        l.told = Instant::now();
        let p = &self.phases[l.phase];
        let spent = l.since.elapsed().as_millis() as f64;
        if l.steps <= 0.0 {
            // slows down as it nears the end, so it never claims to be finished
            l.frac = l.frac.max((1.0 - (-1.7 * spent / p.ms.max(1) as f64).exp()).min(0.97));
        }
        let total = self.phases.iter().map(|p| p.ms).sum::<i64>().max(1) as f64;
        let before = self.phases[..l.phase].iter().map(|p| p.ms).sum::<i64>() as f64;
        let after = self.phases[l.phase + 1..].iter().map(|p| p.ms).sum::<i64>() as f64;
        // once part of it is done, its own speed is the better guide
        let left = if l.steps > 0.0 && l.frac > 0.12 { spent / l.frac * (1.0 - l.frac) } else { (p.ms as f64 - spent).max(p.ms as f64 * (1.0 - l.frac) * 0.3) };
        let (phase, step, steps, frac, picture, vram) = (l.phase, l.step, l.steps, l.frac, l.picture, l.gpu.used_mb);
        let overall = ((before + frac * p.ms as f64) / total).min(0.999);
        let told = {
            let mut s = self.core.jobs.lock();
            let Some(j) = s.list.iter_mut().find(|j| j.id == self.id) else { return };
            (j.phase, j.step, j.phase_frac, j.overall, j.eta_ms, j.vram_mb, j.preview) =
                (phase, step, frac, j.overall.max(overall), (left + after) as i64, vram, picture);
            j.phases[phase].steps = (steps > 0.0).then_some(steps);
            json!({"id": j.id, "phase": phase, "step": step, "steps": steps, "phaseFrac": frac, "overall": j.overall, "etaMs": j.eta_ms, "vramMb": vram, "preview": picture, "note": j.note})
        };
        self.core.emit("progress", told);
    }

    /// Moves bars that only time can move, and watches memory and energy. Runs until the job ends.
    async fn keep_time(&self) {
        let mut watch = self.core.gpu.subscribe();
        let _interest = self.core.gpu_interest();
        let mut tick = tokio::time::interval(Duration::from_millis(250));
        let mut last = Instant::now();
        loop {
            tokio::select! {
                _ = tick.tick() => {
                    let mut l = self.lock();
                    if l.told.elapsed() > Duration::from_millis(220) {
                        self.tell(&mut l);
                    }
                }
                Ok(()) = watch.changed() => {
                    let g = watch.borrow_and_update().clone();
                    let m = system::memory();
                    let mut l = self.lock();
                    l.seen.vram = l.seen.vram.max(g.used_mb);
                    l.seen.ram = l.seen.ram.max(m.total_mb.saturating_sub(m.free_mb));
                    l.seen.wh += g.power.unwrap_or(0.0) as f64 * last.elapsed().as_secs_f64() / 3600.0;
                    last = Instant::now();
                    l.gpu = g;
                }
            }
        }
    }
    fn times(&self) -> Vec<(String, i64)> {
        let l = self.lock();
        let mut t = l.times.clone();
        t.push((self.phases[l.phase].id.clone(), l.since.elapsed().as_millis() as i64));
        t
    }
    fn seen(&self) -> Seen {
        self.lock().seen
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names_are_cut_between_words() {
        assert_eq!(short("A small reading room seen from above, morning light, dust in the air"), "A small reading room seen from above, morning");
        assert_eq!(short("  \n"), "Untitled");
        assert!(short(&"x".repeat(400)).len() <= 60);
    }
    #[test]
    fn a_result_keeps_the_strictest_licence() {
        assert_eq!(strictest("open", "noncommercial"), "noncommercial");
        assert_eq!(strictest("conditional", "open"), "conditional");
    }
}
