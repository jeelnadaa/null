//! ComfyUI without its window: pictures, video, sound effects and 3D.
use super::{Outcome, Task, Trouble, install, is_memory, launch, tail};
use crate::{
    Core,
    assets::Made,
    jobs::Reporter,
    registry::{Stage, WORKFLOWS, Workflow},
    util,
};
use anyhow::{Context, anyhow};
use futures_util::{StreamExt, stream::SplitStream};
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tokio::{net::TcpStream, process::Child};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, tungstenite::Message};

type Socket = SplitStream<WebSocketStream<MaybeTlsStream<TcpStream>>>;

pub struct Comfy {
    child: Child,
    port: u16,
    http: reqwest::Client,
    data: PathBuf,
}

const NULL_NODES: &str = include_str!("../../../../engines/comfy/null_nodes.py");

impl Comfy {
    pub async fn start(core: &Core, r: &Reporter) -> Result<Self, Trouble> {
        let (root, data) = (core.paths.engines().join("comfy"), core.paths.engines().join("comfy-data"));
        for d in ["input", "output", "temp", "user", "custom_nodes"] {
            std::fs::create_dir_all(data.join(d))?;
        }
        // null's own nodes, kept in step with this version of null
        std::fs::write(root.join("custom_nodes").join("null_nodes.py"), NULL_NODES)?;
        let models = data.join("models.yaml");
        std::fs::write(&models, model_paths(&core.paths.models()))?;
        let port = util::free_port().await?;
        let mut c = util::command(install::python(&root));
        c.current_dir(&root).arg("main.py").args(["--listen", "127.0.0.1", "--port", &port.to_string()]);
        c.args([
            "--disable-auto-launch",
            "--offline",
            "--disable-partner-nodes",
            "--fast-disk",
            "--preview-method",
            "latent2rgb",
            "--database-url",
            "sqlite:///:memory:",
        ]);
        for (flag, dir) in [("--input-directory", "input"), ("--output-directory", "output"), ("--temp-directory", "temp"), ("--user-directory", "user")] {
            c.arg(flag).arg(data.join(dir));
        }
        c.arg("--extra-model-paths-config").arg(models);
        if core.backend() == "cpu" {
            c.arg("--cpu");
        }
        c.env("PYTHONUTF8", "1").env("PYTHONUNBUFFERED", "1").env("HF_HUB_OFFLINE", "1");
        let child = launch(core, "comfy", &mut c, false)?;
        let mut me = Self { child, port, http: core.http.clone(), data };
        let began = Instant::now();
        loop {
            let up = me.http.get(me.url("system_stats")).timeout(Duration::from_secs(2)).send().await;
            if up.is_ok_and(|x| x.status().is_success()) {
                return Ok(me);
            }
            if !me.alive() {
                return Err(anyhow!("The image engine did not start. {}", tail(core, "comfy")).into());
            }
            if began.elapsed() > Duration::from_secs(240) {
                me.stop().await;
                return Err(anyhow!("The image engine took too long to start.").into());
            }
            if r.stopped() {
                me.stop().await;
                return Err(Trouble::Stopped);
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    }

    fn url(&self, path: &str) -> String {
        format!("http://127.0.0.1:{}/{path}", self.port)
    }
    pub fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }
    pub async fn stop(&mut self) {
        util::stop_tree(&mut self.child).await;
    }
    /// Gives memory back without ending the program.
    pub async fn free(&self) {
        let _ = self.http.post(self.url("free")).json(&json!({"unload_models": true, "free_memory": true})).timeout(Duration::from_secs(10)).send().await;
        tokio::time::sleep(Duration::from_millis(600)).await; // it frees between two jobs, not at once
    }

    pub async fn run(&mut self, core: &Core, task: &Task, r: &Reporter) -> Result<Outcome, Trouble> {
        let name = task.workflow.as_deref().ok_or_else(|| anyhow!("this job has no workflow"))?;
        let w = WORKFLOWS.get(name).ok_or_else(|| anyhow!("unknown workflow {name}"))?;
        let mut params = task.params.clone();
        params.insert("job".into(), json!(task.job.id));
        let mut brought = None;
        if let Some((asset, path)) = &task.source {
            let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("bin");
            let file = format!("{}.{ext}", task.job.id);
            let to = self.data.join("input").join(&file);
            std::fs::copy(path, &to).with_context(|| format!("could not read {}", asset.name))?;
            params.insert(
                match asset.kind.as_str() {
                    "video" => "video",
                    "audio" => "audio",
                    _ => "image",
                }
                .into(),
                json!(file),
            );
            brought = Some(to);
        }
        let result = self.execute(core, w, &params, r).await;
        if let Some(f) = brought {
            let _ = std::fs::remove_file(f);
        }
        result
    }

    async fn execute(&mut self, core: &Core, w: &'static Workflow, params: &crate::types::Params, r: &Reporter) -> Result<Outcome, Trouble> {
        let client = util::id("c");
        let (socket, _) =
            tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{}/ws?clientId={client}", self.port)).await.map_err(|e| anyhow!("lost the image engine: {e}"))?;
        let (_keep, mut socket) = socket.split();
        let res = self.http.post(self.url("prompt")).json(&json!({"prompt": w.fill(params), "client_id": client})).send().await?;
        let status = res.status();
        let body: Value = res.json().await?;
        if !status.is_success() {
            let why = refusal(&body); // the whole answer would put the prompt into the log
            tracing::error!("workflow {} refused: {why}", w.id);
            return Err(Trouble::Input(why));
        }
        let id = body["prompt_id"].as_str().unwrap_or_default().to_string();
        self.follow(core, w, &id, &mut socket, r).await?;
        r.phase("save", 0.0, 0.0);
        // the engine says it is done a moment before it writes the result down, so wait for it
        let mut past = Value::Null;
        for _ in 0..80 {
            past = self.http.get(self.url(&format!("history/{id}"))).send().await?.json().await?;
            if past[&id]["outputs"].get(&w.output.node).is_some() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        let outputs = &past[&id]["outputs"];
        let Some((file, mut meta)) = output_of(&outputs[&w.output.node]) else {
            let had: Vec<String> = outputs.as_object().map(|o| o.iter().map(|(k, v)| format!("{k}: {v}")).collect()).unwrap_or_default();
            tracing::error!("workflow {} saved nothing at node {}; it reported {}", w.id, w.output.node, had.join("; ").chars().take(1500).collect::<String>());
            return Err(anyhow!("the image engine saved nothing").into());
        };
        // a picture made on the way, such as the changed picture a 3D model is rebuilt from
        if let Some((pic, _)) = output_of(&past[&id]["outputs"]["picture"]) {
            if !meta.is_object() {
                meta = json!({});
            }
            meta["picture"] = json!(self.data.join("output").join(pic));
        }
        Ok(Outcome::File(Made { path: self.data.join("output").join(file), kind: w.output.kind.clone(), meta, text: None }))
    }

    /// Listens until the job ends. Every event is the engine's own, so the bars show real work.
    async fn follow(&mut self, core: &Core, w: &Workflow, id: &str, socket: &mut Socket, r: &Reporter) -> Result<(), Trouble> {
        let stage_of = |node: &str| stage_of(w, node);
        let mut asked: Option<Instant> = None;
        loop {
            let next = tokio::select! {
                m = tokio::time::timeout(Duration::from_secs(2), socket.next()) => m,
                _ = r.cancel.cancelled(), if asked.is_none() => {
                    asked = Some(Instant::now());
                    let _ = self.http.post(self.url("interrupt")).send().await;
                    continue;
                }
            };
            // it stops between two steps; a step that will not end is ended for it
            if asked.is_some_and(|t| t.elapsed() > Duration::from_secs(15)) {
                self.stop().await;
                return Err(Trouble::Stopped);
            }
            let message = match next {
                Err(_) if self.alive() => continue,
                Err(_) | Ok(None) | Ok(Some(Err(_))) => {
                    let why = tail(core, "comfy");
                    return Err(if is_memory(&why) { Trouble::Memory } else { anyhow!("The image engine stopped. {why}").into() });
                }
                Ok(Some(Ok(m))) => m,
            };
            let text = match message {
                Message::Binary(b) => {
                    if let Some((mime, picture)) = preview(&b) {
                        r.picture(mime, picture);
                    }
                    continue;
                }
                Message::Text(t) => t,
                _ => continue,
            };
            let Ok(e) = serde_json::from_str::<Value>(&text) else { continue };
            let d = &e["data"];
            if d["prompt_id"].as_str().is_some_and(|p| p != id) {
                continue;
            }
            match e["type"].as_str().unwrap_or_default() {
                "executing" if d["node"].is_null() && d["prompt_id"].is_string() => return if asked.is_some() { Err(Trouble::Stopped) } else { Ok(()) },
                "executing" => {
                    if let Some(node) = d["node"].as_str()
                        && let Some(s) = stage_of(node)
                    {
                        r.phase(&s.id, 0.0, 0.0);
                        // a sampler loads its model's weights before its first step, so until then that is what it does
                        let sampler = w.graph[node]["class_type"].as_str().is_some_and(|c| c.contains("Sampler"));
                        r.note(sampler.then_some("Loading the model"));
                    }
                }
                "progress" => {
                    r.note(None);
                    if let Some(s) = d["node"].as_str().and_then(stage_of).filter(|s| s.unit.is_some()) {
                        r.phase(&s.id, d["value"].as_f64().unwrap_or(0.0), d["max"].as_f64().unwrap_or(0.0));
                    }
                }
                "execution_interrupted" => return Err(Trouble::Stopped),
                "execution_success" => return Ok(()),
                "execution_error" => {
                    let why = format!("{} {}", d["exception_type"].as_str().unwrap_or(""), d["exception_message"].as_str().unwrap_or(""));
                    tracing::error!("engine error in {}: {why}", d["node_type"]);
                    return Err(if is_memory(&why) { Trouble::Memory } else { Trouble::Input(why.trim().chars().take(300).collect()) });
                }
                _ => {}
            }
        }
    }
}

/// Which visible stage a node belongs to. The engine may load a part long before it is used, for example the decoder
/// before the first step, so loading never counts as the stage that the part is for.
fn stage_of<'a>(w: &'a Workflow, node: &str) -> Option<&'a Stage> {
    if w.graph[node]["class_type"].as_str().is_some_and(|c| c.contains("Loader") || c.starts_with("Load")) {
        return w.stages.iter().find(|s| s.id == "load");
    }
    w.stages.iter().find(|s| s.nodes.iter().any(|n| n == node))
}

/// Live pictures arrive as binary messages: an event number, then either an image format or a block of notes, then the image.
fn preview(b: &[u8]) -> Option<(&'static str, Vec<u8>)> {
    let number = |at: usize| b.get(at..at + 4).map(|x| u32::from_be_bytes(x.try_into().unwrap()) as usize);
    let start = match number(0)? {
        1 => 8,
        4 => 8 + number(4)?,
        _ => return None,
    };
    let picture = b.get(start..)?;
    let mime = if picture.starts_with(&[0xff, 0xd8]) {
        "image/jpeg"
    } else if picture.starts_with(b"\x89PNG") {
        "image/png"
    } else if picture.starts_with(b"RIFF") {
        "image/webp"
    } else {
        return None;
    };
    Some((mime, picture.to_vec()))
}

/// The first saved file. Each save node names its list differently: images, audio, 3d.
fn output_of(out: &Value) -> Option<(PathBuf, Value)> {
    let files = out.as_object()?.values().filter_map(Value::as_array).flatten();
    let f = files.filter(|f| f["type"] == "output").find(|f| f["filename"].is_string())?;
    let path = Path::new(f["subfolder"].as_str().unwrap_or("")).join(f["filename"].as_str()?);
    Some((path, f["metadata"].clone()))
}

fn refusal(body: &Value) -> String {
    let nodes = body["node_errors"].as_object().into_iter().flat_map(|o| o.values());
    let first = nodes.filter_map(|n| n["errors"].get(0)).map(|e| format!("{}: {}", e["message"].as_str().unwrap_or(""), e["details"].as_str().unwrap_or(""))).next();
    first.or_else(|| body["error"]["message"].as_str().map(String::from)).unwrap_or_else(|| "The image engine refused these settings.".into())
}

fn model_paths(models: &Path) -> String {
    let folders = [
        "checkpoints",
        "diffusion_models",
        "text_encoders",
        "vae",
        "clip_vision",
        "loras",
        "controlnet",
        "upscale_models",
        "latent_upscale_models",
        "audio_encoders",
        "background_removal",
        "frame_interpolation",
        "model_patches",
        "geometry_estimation",
    ];
    let mut s = format!("null:\n  base_path: '{}'\n  is_default: true\n", models.join("comfy").display().to_string().replace('\'', "''"));
    for f in folders {
        s += &format!("  {f}: {f}\n");
    }
    // the names that the GGUF loader looks under
    s + "  unet_gguf: diffusion_models\n  clip_gguf: text_encoders\n"
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_both_kinds_of_live_picture() {
        let jpg = [0xff, 0xd8, 1, 2];
        let old = [&[0, 0, 0, 1, 0, 0, 0, 1][..], &jpg].concat();
        let new = [&[0, 0, 0, 4, 0, 0, 0, 2][..], b"{}", &jpg].concat();
        for b in [old, new] {
            assert_eq!(preview(&b), Some(("image/jpeg", jpg.to_vec())));
        }
        assert_eq!(preview(&[0, 0]), None);
        assert_eq!(preview(&[0, 0, 0, 4, 255, 255, 255, 255]), None);
    }
    #[test]
    fn loading_a_part_early_is_still_loading() {
        for w in WORKFLOWS.values() {
            for (id, node) in w.graph.as_object().unwrap() {
                let class = node["class_type"].as_str().unwrap();
                if class.contains("Loader") {
                    assert_eq!(stage_of(w, id).map(|s| s.id.as_str()), Some("load"), "{} {id}", w.id);
                }
            }
        }
        assert_eq!(stage_of(&WORKFLOWS["image.generate@z-image-turbo"], "sample").unwrap().id, "generate");
    }
    #[test]
    fn finds_the_saved_file() {
        let out = json!({"3d": [{"filename": "a.glb", "subfolder": "x", "type": "output"}], "camera_info": [null]});
        assert_eq!(output_of(&out).unwrap().0, Path::new("x").join("a.glb"));
        assert!(output_of(&json!({"images": [{"filename": "t.png", "type": "temp"}]})).is_none());
    }
}
