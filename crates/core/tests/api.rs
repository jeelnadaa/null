//! The running core, from the outside: who may come in, what they may see, and what survives a restart.
use null_core::{
    Core,
    paths::Paths,
    types::{Job, JobState, Run},
};
use serde_json::{Value, json};
use std::sync::Arc;

struct Lab {
    core: Arc<Core>,
    url: String,
    http: reqwest::Client,
    _dir: tempfile::TempDir,
}
async fn lab() -> Lab {
    let dir = tempfile::tempdir().unwrap();
    // personal notes must not touch the real ones
    unsafe { std::env::set_var("NULL_PERSONAL", std::env::temp_dir().join("null-tests")) };
    let core = Core::open(Paths::at(dir.path())).await.unwrap().unwrap();
    let port = core.start(Some(0)).await.unwrap();
    Lab { url: format!("http://127.0.0.1:{port}"), core, http: reqwest::Client::new(), _dir: dir }
}
impl Lab {
    async fn own(&self, method: &str, path: &str, body: Value) -> (u16, Value) {
        self.ask(method, path, &self.core.key, body, &[]).await
    }
    async fn ask(&self, method: &str, path: &str, key: &str, body: Value, headers: &[(&str, &str)]) -> (u16, Value) {
        let mut r = self.http.request(method.parse().unwrap(), format!("{}{path}", self.url)).bearer_auth(key);
        for (k, v) in headers {
            r = r.header(*k, *v);
        }
        if method != "GET" {
            r = r.json(&body);
        }
        let r = r.send().await.unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }
    /// A picture in the library, made the way the window brings one in.
    async fn picture(&self, name: &str) -> Value {
        let mut png = std::io::Cursor::new(vec![]);
        let shade = name.len() as u8 * 9;
        image::RgbaImage::from_pixel(80, 60, image::Rgba([shade, 90, 140, 200])).write_to(&mut png, image::ImageFormat::Png).unwrap();
        let form = reqwest::multipart::Form::new().part("file", reqwest::multipart::Part::bytes(png.into_inner()).file_name(name.to_string()));
        let r = self.http.post(format!("{}/v1/assets", self.url)).bearer_auth(&self.core.key).multipart(form).send().await.unwrap();
        assert_eq!(r.status(), 200);
        r.json::<Value>().await.unwrap()["assets"][0].clone()
    }
}

#[tokio::test]
async fn only_known_callers_come_in() {
    let l = lab().await;
    let get = |h: Vec<(&'static str, String)>| {
        let mut r = l.http.get(format!("{}/v1/state", l.url));
        for (k, v) in h {
            r = r.header(k, v);
        }
        async move { r.send().await.unwrap().status().as_u16() }
    };
    let key = format!("Bearer {}", l.core.key);
    assert_eq!(get(vec![]).await, 401, "no key");
    assert_eq!(get(vec![("authorization", "Bearer wrong".into())]).await, 401, "wrong key");
    assert_eq!(get(vec![("authorization", key.clone())]).await, 200);
    assert_eq!(get(vec![("authorization", key.clone()), ("origin", "https://evil.example".into())]).await, 403, "a website, even with the key");
    assert_eq!(get(vec![("authorization", key.clone()), ("host", "evil.example".into())]).await, 403, "a website that points its name here");
    assert_eq!(get(vec![("authorization", key), ("origin", "http://tauri.localhost".into())]).await, 200, "the window");
}

#[tokio::test]
async fn an_agent_is_kept_to_its_project_and_rules() {
    let l = lab().await;
    let (_, p) = l.own("POST", "/v1/projects", json!({"id": "", "name": "Game", "commercial": true})).await;
    let (_, made) = l.own("POST", "/v1/agents", json!({"name": "Robot", "project": p["id"], "key": true})).await;
    let key = made["key"].as_str().unwrap().to_string();
    assert!(made["agent"].get("keyHash").is_none(), "the hash stays inside");
    let mine = l.picture("mine.png").await; // in the first project, which is not the agent's
    let id = mine["id"].as_str().unwrap();

    for (m, path) in [
        ("GET", "/v1/state"),
        ("GET", "/v1/events"),
        ("GET", "/v1/agents"),
        ("GET", "/v1/runs"),
        ("PUT", "/v1/settings/look"),
        ("GET", "/v1/dictation"),
        ("POST", "/v1/models/kokoro/download"),
        ("POST", "/v1/models/kokoro/delete"),
        ("POST", "/v1/approvals/x"),
        ("PUT", "/v1/agents/robot"),
        ("DELETE", "/v1/bin"),
    ] {
        assert_eq!(l.ask(m, path, &key, json!({}), &[]).await.0, 403, "{m} {path}");
    }
    for path in [format!("/v1/assets/{id}"), format!("/v1/assets/{id}/file"), format!("/v1/assets/{id}/thumb")] {
        assert_eq!(l.ask("GET", &path, &key, Value::Null, &[]).await.0, 404, "{path}");
    }
    assert_eq!(l.ask("GET", "/v1/assets", &key, Value::Null, &[]).await.1["assets"], json!([]));
    assert_eq!(l.ask("DELETE", &format!("/v1/assets/{id}"), &key, json!({}), &[]).await.0, 403, "deleting starts as a question");
    let (code, v) = l.ask("POST", "/v1/tools/get_asset", &key, json!({"id": id}), &[]).await;
    assert_eq!(code, 422, "{v}");
    // nothing is downloaded, so the agent is told what is missing and nothing starts
    let (code, v) = l.ask("POST", "/v1/jobs", &key, json!({"capability": "image.generate", "prompt": "a chair", "fetch": true}), &[]).await;
    if code == 409 {
        assert_eq!(v["code"], "model_required");
    } else {
        panic!("{code} {v}");
    }
    assert!(!l.core.downloads.busy(), "an agent cannot start a download");
    // a rule set to never
    l.own("PUT", "/v1/agents/robot", json!({"rules": {"library": "never", "request_model": "allow"}})).await;
    assert_eq!(l.ask("GET", "/v1/assets", &key, Value::Null, &[]).await.0, 403);
    assert_eq!(l.own("GET", "/v1/agents", Value::Null).await.1["agents"][0]["rules"]["request_model"], "ask", "downloads always stay a question");
    // switched off, then forgotten
    l.own("PUT", "/v1/agents/robot", json!({"off": true})).await;
    assert_eq!(l.ask("GET", "/v1/capabilities", &key, Value::Null, &[]).await.0, 403);
    l.own("DELETE", "/v1/agents/robot", json!({})).await;
    assert_eq!(l.ask("GET", "/v1/capabilities", &key, Value::Null, &[]).await.0, 401);
}

#[tokio::test]
async fn silence_and_no_mean_no_and_yes_means_this_once() {
    let l = lab().await;
    l.core.connect("robot", None, None).unwrap();
    let a = l.picture("chair.png").await;
    let out = tempfile::tempdir().unwrap();
    let body = json!({"ids": [a["id"]], "folder": out.path()});
    for yes in [false, true] {
        let ask = l.ask("POST", "/v1/tools/export_asset", &l.core.key, body.clone(), &[("x-null-agent", "robot")]);
        let reply = async {
            loop {
                if let Some(q) = l.core.desk.open().pop() {
                    assert!(q.detail.contains("chair"), "the question says what will happen: {}", q.detail);
                    break l.own("POST", &format!("/v1/approvals/{}", q.id), json!({"yes": yes})).await.0;
                }
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
        };
        let ((code, v), answered) = tokio::join!(ask, reply);
        assert_eq!((code, answered), (if yes { 200 } else { 422 }, 200), "{v}");
        assert_eq!(std::fs::read_dir(out.path()).unwrap().count(), usize::from(yes));
    }
    assert!(l.core.desk.open().is_empty());
}

#[tokio::test]
async fn files_are_stored_once_served_in_parts_and_leave_through_the_bin() {
    let l = lab().await;
    let (a, b) = (l.picture("one.png").await, l.picture("two.png").await);
    assert_eq!(a["file"], b["file"], "same content, one file");
    assert_eq!((a["width"].as_u64(), a["height"].as_u64()), (Some(80), Some(60)));
    let (ida, idb) = (a["id"].as_str().unwrap(), b["id"].as_str().unwrap());
    let part = l.http.get(format!("{}/v1/assets/{ida}/file?key={}", l.url, l.core.key)).header("range", "bytes=0-7").send().await.unwrap();
    assert_eq!((part.status().as_u16(), part.headers()["content-type"].to_str().unwrap()), (206, "image/png"));
    assert_eq!(&part.bytes().await.unwrap()[1..4], b"PNG");
    // a picture shown plainly must not be reused where pixels are read, which needs the permission header
    for origin in [None, Some("http://tauri.localhost")] {
        let mut r = l.http.get(format!("{}/v1/assets/{ida}/thumb?key={}", l.url, l.core.key));
        if let Some(o) = origin {
            r = r.header("origin", o);
        }
        let r = r.send().await.unwrap();
        assert_eq!(r.headers()["vary"], "origin");
        assert_eq!(r.headers().get("access-control-allow-origin").map(|v| v.to_str().unwrap()), origin);
    }
    l.own("DELETE", &format!("/v1/assets/{ida}"), json!({})).await;
    assert_eq!(l.own("GET", "/v1/bin", Value::Null).await.1["assets"].as_array().unwrap().len(), 1);
    assert_eq!(l.own("DELETE", "/v1/bin", json!({})).await.1["deleted"], 1);
    assert_eq!(l.ask("GET", &format!("/v1/assets/{idb}/file"), &l.core.key, Value::Null, &[]).await.0, 200, "the other item still needs the file");
    let bad = reqwest::multipart::Form::new().part("file", reqwest::multipart::Part::bytes(&b"MZ..."[..]).file_name("tool.exe"));
    assert_eq!(l.http.post(format!("{}/v1/assets", l.url)).bearer_auth(&l.core.key).multipart(bad).send().await.unwrap().status(), 415);
    let fake = reqwest::multipart::Form::new().part("file", reqwest::multipart::Part::bytes(&b"not a picture"[..]).file_name("x.png"));
    assert_eq!(l.http.post(format!("{}/v1/assets", l.url)).bearer_auth(&l.core.key).multipart(fake).send().await.unwrap().status(), 400);
}

#[tokio::test]
async fn a_failed_question_leaves_no_trace_and_a_restart_keeps_the_rest() {
    let l = lab().await;
    let (_, t) = l.own("POST", "/v1/threads", json!({"project": "first"})).await;
    let (code, v) = l.own("POST", "/v1/send", json!({"thread": t["id"], "capability": "image.generate", "prompt": "a chair"})).await;
    assert_eq!((code, v["code"].as_str()), (409, Some("model_required")), "{v}");
    assert_eq!(l.own("GET", &format!("/v1/threads/{}/messages", t["id"].as_str().unwrap()), Value::Null).await.1["messages"], json!([]));
    assert!(
        l.own("POST", "/v1/send", json!({"thread": t["id"], "capability": "image.cutout", "prompt": ""})).await.1["error"].as_str().unwrap().contains("needs a picture")
    );
    // one job was running and one was waiting when the power went out
    for (id, state) in [("j-run", JobState::Running), ("j-wait", JobState::Queued)] {
        l.core
            .store_job(&Job { id: id.into(), capability: "image.generate".into(), model_id: "z-image-turbo".into(), state, created_at: 5, ..Default::default() })
            .unwrap();
    }
    l.core.recover().unwrap();
    let jobs = l.own("GET", "/v1/jobs", Value::Null).await.1["jobs"].clone();
    let state = |id: &str| jobs.as_array().unwrap().iter().find(|j| j["id"] == id).unwrap()["state"].clone();
    assert_eq!((state("j-run"), state("j-wait")), (json!("failed"), json!("queued")));
    assert!(Core::open(Paths::at(&l.core.paths.home)).await.unwrap().is_none(), "a second null on the same folder");
}

#[tokio::test]
async fn statistics_hold_no_words() {
    let l = lab().await;
    let r = serde_json::to_string(&Run::default()).unwrap();
    for secret in ["prompt", "title", "name", "text\""] {
        assert!(!r.contains(secret), "{secret} in {r}");
    }
    assert_eq!(l.own("GET", "/v1/runs?since=0", Value::Null).await.1["runs"], json!([]));
}

#[tokio::test]
async fn a_voice_that_needs_a_recording_or_a_description_is_only_chosen_with_one() {
    let l = lab().await;
    let speak = |model: Option<&str>, params: Value| json!({"capability": "audio.speak", "prompt": "Hello there.", "model": model, "params": params});
    let (code, v) = l.own("POST", "/v1/jobs", speak(Some("qwen3-tts-base"), json!({}))).await;
    assert_eq!(code, 400, "{v}");
    assert!(v["error"].as_str().unwrap().contains("Choose a recording"), "{v}");
    let (code, v) = l.own("POST", "/v1/jobs", speak(Some("qwen3-tts-design"), json!({"design": "  "}))).await;
    assert!(code == 400 && v["error"].as_str().unwrap().contains("Describe the voice"), "{v}");
    // with a description it is accepted, and only the model is missing
    let (code, v) = l.own("POST", "/v1/jobs", speak(Some("qwen3-tts-design"), json!({"design": "a calm older woman"}))).await;
    assert_eq!((code, v["code"].as_str()), (409, Some("model_required")), "{v}");
    assert!(v.to_string().contains("qwen3-tts-design"), "{v}");
    // left to choose, null never picks a voice that needs what was not given
    let (code, v) = l.own("POST", "/v1/jobs", speak(None, json!({}))).await;
    assert_eq!(code, 409, "{v}");
    assert!(!v.to_string().contains("qwen3-tts-base") && !v.to_string().contains("qwen3-tts-design"), "{v}");
    // and given a description, picks the voice that uses it
    let (code, v) = l.own("POST", "/v1/jobs", speak(None, json!({"design": "a cheerful child"}))).await;
    assert!(code == 409 && v.to_string().contains("qwen3-tts-design"), "{v}");
}

#[tokio::test]
async fn an_agent_paints_areas_sees_settings_and_versions_and_only_the_person_lends_a_voice() {
    let l = lab().await;
    l.core.connect("robot", None, None).unwrap();
    let lab_ = &l;
    let tool = |name: &str, body: Value| {
        let path = format!("/v1/tools/{name}");
        async move { lab_.ask("POST", &path, &lab_.core.key, body, &[("x-null-agent", "robot")]).await }
    };
    // every model's real settings, with the ones it cannot do without
    let (_, caps) = tool("list_capabilities", json!({})).await;
    let speak = caps["data"]["capabilities"].as_array().unwrap().iter().find(|c| c["id"] == "audio.speak").unwrap();
    let base = speak["models"].as_array().unwrap().iter().find(|m| m["model"] == "qwen3-tts-base").unwrap();
    let sample = base["settings"].as_array().unwrap().iter().find(|s| s["id"] == "sample").unwrap();
    assert_eq!((sample["kind"].as_str(), sample["required"].as_bool()), (Some("recording"), Some(true)), "{sample}");
    assert!(sample["how"].as_str().unwrap().contains("asked"));
    // an area to change, as boxes
    let (code, m) = tool("add_mask", json!({"areas": [{"x": 0.1, "y": 0.2, "width": 0.3, "height": 0.3}]})).await;
    assert_eq!(code, 200, "{m}");
    let painted = image::open(l.core.mask_path(m["data"]["mask"].as_str().unwrap())).unwrap().to_luma8();
    assert_eq!((painted.get_pixel(300, 400)[0], painted.get_pixel(900, 900)[0]), (255, 0));
    assert_eq!(tool("add_mask", json!({"areas": []})).await.0, 422);
    // versions: a picture made from another one
    let (first, second) = (l.picture("first.png").await, l.picture("second.png").await);
    let mut b = l.core.asset(second["id"].as_str().unwrap()).unwrap().unwrap();
    (b.from, b.how) = (Some(first["id"].as_str().unwrap().into()), Some("Edited".into()));
    l.core.save_asset(&b).unwrap();
    let (_, seen) = tool("get_asset", json!({"id": b.id})).await;
    assert_eq!(seen["data"]["versions"]["madeFrom"][0]["id"], first["id"], "{seen}");
    let (_, seen) = tool("get_asset", json!({"id": first["id"]})).await;
    assert_eq!(seen["data"]["versions"]["madeFromThis"][0]["id"], json!(b.id), "{seen}");
    // a voice from a recording: the agent's own word counts for nothing, the person is asked
    let wav = {
        let (rate, n) = (16_000u32, 16_000u32 * 7);
        let mut w = b"RIFF".to_vec();
        w.extend((36 + n * 2).to_le_bytes());
        w.extend(b"WAVEfmt ");
        w.extend(16u32.to_le_bytes());
        w.extend(1u16.to_le_bytes());
        w.extend(1u16.to_le_bytes());
        w.extend(rate.to_le_bytes());
        w.extend((rate * 2).to_le_bytes());
        w.extend(2u16.to_le_bytes());
        w.extend(16u16.to_le_bytes());
        w.extend(b"data");
        w.extend((n * 2).to_le_bytes());
        w.extend((0..n).flat_map(|i| (((i as f32 / 20.0).sin() * 8000.0) as i16).to_le_bytes()));
        w
    };
    let form = reqwest::multipart::Form::new().part("file", reqwest::multipart::Part::bytes(wav).file_name("voice.wav"));
    let r: Value = l.http.post(format!("{}/v1/assets", l.url)).bearer_auth(&l.core.key).multipart(form).send().await.unwrap().json().await.unwrap();
    let voice = r["assets"][0]["id"].clone();
    assert!(voice.is_string(), "the recording came in: {r}");
    let body = json!({"capability": "audio.speak", "prompt": "Hello.", "model": "chatterbox-turbo", "params": {"sample": voice, "consent": true}});
    for yes in [false, true] {
        let reply = async {
            for _ in 0..500 {
                if let Some(q) = l.core.desk.open().pop() {
                    assert!(q.summary.contains("voice of") && q.detail.contains("owner agreed"), "{} / {}", q.summary, q.detail);
                    return l.own("POST", &format!("/v1/approvals/{}", q.id), json!({"yes": yes})).await.0;
                }
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
            0
        };
        let ((code, v), answered) = tokio::join!(tool("create", body.clone()), reply);
        assert_eq!(answered, 200, "the person was asked: {v}");
        let said = v.to_string();
        if yes {
            assert!(!said.contains("did not allow") && !said.contains("may use"), "after a yes, consent is given: {said}");
        } else {
            assert_eq!(code, 422, "{said}");
            assert!(said.contains("did not allow"), "{said}");
        }
    }
    // without a capability and without the small model, the agent is told to name one
    let (code, v) = tool("create", json!({"prompt": "birds in a forest"})).await;
    assert!(code == 422 && v.to_string().contains("Name the capability"), "{v}");
}
