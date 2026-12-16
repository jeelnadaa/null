//! The speech worker: a Python program that reads one JSON line per request and answers the same way.
use super::{Outcome, Task, Trouble, install, launch, tail};
use crate::{Core, assets::Made, jobs::Reporter, util};
use anyhow::{Result, anyhow};
use serde_json::{Value, json};
use std::{process::Stdio, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdin, ChildStdout},
};

const SCRIPT: &str = include_str!("../../../../engines/voice/worker.py");

pub struct Worker {
    child: Child,
    input: ChildStdin,
    output: Lines<BufReader<ChildStdout>>,
}

impl Worker {
    pub async fn start(core: &Core) -> Result<Self> {
        let root = core.paths.engines().join("voice");
        let script = root.join("worker.py");
        std::fs::write(&script, SCRIPT)?;
        let mut c = util::command(install::python(&root));
        c.arg(script).current_dir(&root).env("PYTHONUTF8", "1").env("HF_HUB_OFFLINE", "1");
        c.stdin(Stdio::piped()).stdout(Stdio::piped());
        let mut child = launch(core, "voice", &mut c, true)?;
        let (input, output) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
        let mut me = Self { child, input, output: BufReader::new(output).lines() };
        match tokio::time::timeout(Duration::from_secs(60), me.read()).await {
            Ok(Ok(v)) if v["ready"] == true => Ok(me),
            _ => Err(anyhow!("The voice engine did not start. {}", tail(core, "voice"))),
        }
    }
    pub fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }
    pub async fn send(&mut self, v: &Value) -> Result<()> {
        self.input.write_all(format!("{v}\n").as_bytes()).await?;
        Ok(self.input.flush().await?)
    }
    pub async fn read(&mut self) -> Result<Value> {
        let line = self.output.next_line().await?.ok_or_else(|| anyhow!("the voice engine ended"))?;
        Ok(serde_json::from_str(&line)?)
    }

    pub async fn run(&mut self, core: &Core, task: &Task, r: &Reporter) -> Result<Outcome, Trouble> {
        let job = &task.job;
        let speaks = job.capability != "audio.transcribe";
        let out = core.paths.work().join(format!("{}.wav", job.id));
        let mut ask = request(core, task)?;
        ask["id"] = json!(job.id);
        ask["out"] = json!(out);
        self.send(&ask).await?;
        let mut stopping = false;
        loop {
            let m = tokio::select! {
                m = self.read() => match m {
                    Ok(m) => m,
                    Err(_) => return Err(anyhow!("The voice engine stopped. {}", tail(core, "voice")).into()),
                },
                _ = r.cancel.cancelled(), if !stopping => {
                    stopping = true;
                    self.send(&json!({"op": "stop", "id": job.id})).await?;
                    continue;
                }
                // it checks between words; loading a model cannot be interrupted, so end the program
                _ = tokio::time::sleep(Duration::from_secs(10)), if stopping => {
                    util::stop_tree(&mut self.child).await;
                    return Err(Trouble::Stopped);
                }
            };
            if m["id"] != json!(job.id) {
                continue;
            }
            if let Some(done) = m.get("done") {
                if speaks {
                    return Ok(Outcome::File(Made { path: out, kind: "audio".into(), meta: done.clone(), text: Some(job.prompt.clone()) }));
                }
                return Ok(Outcome::Text { text: done["text"].as_str().unwrap_or_default().into(), output: Some(done.clone()) });
            }
            if let Some(e) = m["error"].as_str() {
                return Err(match m["kind"].as_str() {
                    Some("stopped") => Trouble::Stopped,
                    Some("memory") => Trouble::Memory,
                    _ => Trouble::Input(e.into()),
                });
            }
            if let Some(p) = m["phase"].as_str() {
                r.phase(p, m["step"].as_f64().unwrap_or(0.0), m["steps"].as_f64().unwrap_or(0.0));
            }
        }
    }
}

/// Turns a job into the worker's own words.
fn request(core: &Core, task: &Task) -> Result<Value> {
    let (job, p) = (&task.job, &task.params);
    let get = |k: &str| p.get(k).cloned().unwrap_or(Value::Null);
    let folder = |repo: &str, file: &str| core.downloads.folder(repo, file).ok_or_else(|| anyhow!("{} is not downloaded", job.model));
    let mut ask = match job.model_id.as_str() {
        "qwen3-tts-custom" => {
            json!({"engine": "qwen3-tts", "folder": folder("Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice", "config.json")?, "voice": get("voice"), "language": get("language"), "style": get("style")})
        }
        "qwen3-tts-base" => {
            json!({"engine": "qwen3-tts", "mode": "clone", "folder": folder("Qwen/Qwen3-TTS-12Hz-1.7B-Base", "config.json")?, "language": get("language"), "sample": get("sample"), "sample_text": get("sample_text"), "seed": job.seed})
        }
        "qwen3-tts-design" => {
            json!({"engine": "qwen3-tts", "mode": "design", "folder": folder("Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign", "config.json")?, "language": get("language"), "design": get("design"), "seed": job.seed})
        }
        "kokoro" => {
            // each voice is its own file, and the copies may be in different folders
            let voice = p.get("voice").and_then(Value::as_str).unwrap_or("af_heart");
            let pack =
                core.downloads.locate(&format!("hf/hexgrad--Kokoro-82M/voices/{voice}.pt")).ok_or_else(|| anyhow!("the Kokoro voice {voice} is not downloaded"))?;
            json!({"engine": "kokoro", "folder": folder("hexgrad/Kokoro-82M", "kokoro-v1_0.pth")?, "voice": voice, "pack": pack, "speed": get("speed")})
        }
        "chatterbox-turbo" => {
            // where each of its files is, because some may be in the Hugging Face cache
            let m = crate::registry::REGISTRY.model("chatterbox-turbo").ok_or_else(|| anyhow!("unknown model"))?;
            let files: serde_json::Map<String, Value> =
                m.files.iter().filter_map(|f| Some((f.rsplit('/').next()?.to_string(), json!(core.downloads.locate(f)?)))).collect();
            json!({"engine": "chatterbox", "folder": folder("ResembleAI/chatterbox-turbo", "tokenizer_config.json")?, "files": files, "temperature": get("temperature"), "seed": job.seed, "sample": get("sample")})
        }
        "whisper-large-v3" => {
            let (_, audio) = task.source.as_ref().ok_or_else(|| anyhow!("there is no recording to listen to"))?;
            return Ok(
                json!({"op": "transcribe", "engine": "whisper", "folder": folder("Systran/faster-whisper-large-v3", "model.bin")?, "audio": audio, "language": get("language"), "task": get("task"), "words": true}),
            );
        }
        other => return Err(anyhow!("the voice engine does not know {other}")),
    };
    ask["text"] = json!(job.prompt);
    ask["op"] = json!("speak");
    // changing speech: only the sentences that changed are spoken again
    if job.capability == "audio.revise" {
        let (_, audio) = task.source.as_ref().ok_or_else(|| anyhow!("there is no recording to change"))?;
        (ask["op"], ask["audio"], ask["parts"]) = (json!("respeak"), json!(audio), get("parts"));
    }
    Ok(ask)
}
