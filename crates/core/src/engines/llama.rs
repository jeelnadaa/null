//! llama.cpp: answers, writing and looking at pictures. Also cleans up dictated text.
use super::{Outcome, Task, Trouble, install, is_memory, launch, tail};
use crate::{Core, jobs::Reporter, registry::REGISTRY, util};
use anyhow::{Result, anyhow};
use base64::{Engine as _, prelude::BASE64_STANDARD};
use futures_util::StreamExt;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use tokio::process::Child;

const REVISE: &str = "You change texts. Apply only the change that is asked for. Keep every other word, line break and punctuation mark exactly as it is. Reply with the whole changed text and nothing else.";

/// What the language model knows about the app it lives in, so it can say which model to use, and never claims that it cannot make pictures.
fn about_null(core: &Core) -> String {
    let tags = crate::capabilities::speech_tags();
    let list = |k: &str| tags[k].as_array().into_iter().flatten().filter_map(|t| t[0].as_str()).collect::<Vec<_>>().join(" ");
    format!(
        "You are the writing helper inside null, a desktop studio that makes pictures, video, sound, speech, music and 3D models on this computer's own graphics card. Answer plainly and briefly, in short paragraphs, without markdown tables.\n\
         You only write text yourself. When someone asks for a picture, a video, a sound, a song or a 3D model, do not say that you cannot: tell them to type the request into the prompt box, or choose the task above it, and null will make it. If it helps, suggest the words to use.\n\
         What null can do, and which model to choose:{}\n\
         For speech with sounds and moods, Chatterbox Turbo understands these tags in the text. Sounds: {}. Ways of speaking: {}. Example: \"Well [sigh] I suppose we try again [chuckle].\" Qwen3-TTS instead takes a line that says how to speak, such as \"slowly and warmly\".\n\
         Every task has Draft, Quality and Maximum. Draft is quickest. Results that exist can be changed with the Edit, Change a video, Change a sound, Change a 3D model and Change a text tasks, which keep everything that is not asked to change.",
        crate::capabilities::guide(|m| core.downloads.ready(m)),
        list("sounds"),
        list("styles")
    )
}

pub struct Llama {
    child: Child,
    port: u16,
    model: String,
}

impl Llama {
    pub async fn start(core: &Core, model: &str, r: &Reporter) -> Result<Self, Trouble> {
        tokio::select! {
            l = Self::open(core, model, 8192, true) => Ok(l?),
            _ = r.cancel.cancelled() => Err(Trouble::Stopped), // dropping the attempt ends the program
        }
    }

    /// Starts a server for one model. Small models can stay on the processor.
    pub async fn open(core: &Core, model: &str, context: u32, gpu: bool) -> Result<Self> {
        let m = REGISTRY.model(model).ok_or_else(|| anyhow!("unknown model {model}"))?;
        let file = |eye: bool| m.files.iter().filter(|f| f.ends_with(".gguf")).find(|f| f.contains("mmproj") == eye).and_then(|f| core.downloads.locate(f));
        let weights = file(false).ok_or_else(|| anyhow!("{} is not downloaded", m.name))?;
        let port = util::free_port().await?;
        let mut c = util::command(install::llama_server(&core.paths.engines().join("llama")).ok_or_else(|| anyhow!("the language engine is not installed"))?);
        c.args(["--host", "127.0.0.1", "--port", &port.to_string(), "-c", &context.to_string(), "-np", "1", "--jinja", "--no-webui"]).arg("-m").arg(weights);
        c.args(["-ngl", if gpu { "99" } else { "0" }]);
        if let Some(eye) = file(true) {
            c.arg("--mmproj").arg(eye);
        }
        let child = launch(core, "llama", &mut c, false)?;
        let mut me = Self { child, port, model: model.into() };
        let began = Instant::now();
        loop {
            let up = core.http.get(me.url("health")).timeout(Duration::from_secs(2)).send().await;
            if up.is_ok_and(|x| x.status().is_success()) {
                return Ok(me);
            }
            if !me.alive() || began.elapsed() > Duration::from_secs(180) {
                let why = tail(core, "llama");
                me.stop().await;
                return Err(anyhow!("The language engine did not start. {why}"));
            }
            tokio::time::sleep(Duration::from_millis(120)).await;
        }
    }
    fn url(&self, path: &str) -> String {
        format!("http://127.0.0.1:{}/{path}", self.port)
    }
    pub fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }
    pub fn serves(&mut self, model: &str) -> bool {
        self.model == model && self.alive()
    }
    pub async fn stop(&mut self) {
        util::stop_tree(&mut self.child).await;
    }

    pub async fn run(&mut self, core: &Core, task: &Task, r: &Reporter) -> Result<Outcome, Trouble> {
        let mut turns = task.params.get("messages").and_then(Value::as_array).cloned().unwrap_or_default();
        let revising = task.job.capability == "language.revise";
        let system = if revising { REVISE.to_string() } else { task.params.get("system").and_then(Value::as_str).map(String::from).unwrap_or_else(|| about_null(core)) };
        turns.insert(0, json!({"role": "system", "content": system}));
        let asked = if revising {
            format!("Change: {}\n\nText:\n{}", task.job.prompt, task.params.get("text").and_then(Value::as_str).unwrap_or_default())
        } else {
            task.job.prompt.clone()
        };
        let mut content = vec![json!({"type": "text", "text": asked})];
        if let Some((a, path)) = task.source.as_ref().filter(|s| s.0.kind == "image") {
            // a picture larger than this only costs time
            let small = crate::assets::shrink(path, 1024).map_err(|e| Trouble::Input(format!("{} could not be read: {e}", a.name)))?;
            content.insert(0, json!({"type": "image_url", "image_url": {"url": format!("data:image/jpeg;base64,{}", BASE64_STANDARD.encode(small))}}));
        }
        turns.push(json!({"role": "user", "content": content}));
        r.phase("read", 0.0, 0.0);
        let limit = task.params.get("maxTokens").and_then(Value::as_u64).unwrap_or(match task.job.quality.as_str() {
            "draft" => 400,
            "maximum" => 3000,
            _ => 1200,
        });
        let think = task.params.get("think").and_then(Value::as_bool).unwrap_or(false);
        let body = json!({"messages": turns, "stream": true, "max_tokens": limit, "temperature": task.params.get("temperature").and_then(Value::as_f64).unwrap_or(if revising { 0.2 } else { 0.7 }), "top_p": 0.9, "seed": task.job.seed, "chat_template_kwargs": {"enable_thinking": think}});
        let res = tokio::select! {
            x = core.http.post(self.url("v1/chat/completions")).json(&body).send() => x?,
            _ = r.cancel.cancelled() => return Err(Trouble::Stopped),
        };
        if !res.status().is_success() {
            let why = res.text().await.unwrap_or_default();
            return Err(if is_memory(&why) { Trouble::Memory } else { Trouble::Input(why.chars().take(300).collect()) });
        }
        let (mut stream, mut pending, mut text, mut words) = (res.bytes_stream(), Vec::new(), String::new(), 0.0);
        loop {
            let part = tokio::select! {
                p = stream.next() => p,
                _ = r.cancel.cancelled() => return Err(Trouble::Stopped), // closing the connection stops the writing
            };
            let Some(part) = part else { break };
            pending.extend_from_slice(&part.map_err(|_| anyhow!("The language engine stopped. {}", tail(core, "llama")))?);
            while let Some(end) = pending.iter().position(|b| *b == b'\n') {
                let line: Vec<u8> = pending.drain(..=end).collect();
                let line = String::from_utf8_lossy(&line);
                let Some(v) = line.trim().strip_prefix("data: ").and_then(|s| serde_json::from_str::<Value>(s).ok()) else { continue };
                if let Some(t) = v["choices"][0]["delta"]["content"].as_str().filter(|t| !t.is_empty()) {
                    text += t;
                    words += t.matches(' ').count() as f64;
                    r.phase("generate", words, 0.0);
                    r.write(t);
                }
            }
        }
        Ok(Outcome::Text { text: text.trim().into(), output: None })
    }

    /// One short answer, with no waiting jobs involved.
    pub async fn ask(&self, core: &Core, system: &str, text: &str) -> Result<String> {
        self.ask_for(core, system, text, 60 + text.len() as u32 / 2, 0.0).await
    }
    /// One of some choices, held to them by the engine's grammar, so the answer is always one of them.
    pub async fn pick(&self, core: &Core, system: &str, text: &str, choices: &[String]) -> Result<String> {
        let schema = json!({"type": "string", "enum": choices});
        let body = json!({"messages": [{"role": "system", "content": system}, {"role": "user", "content": text}], "temperature": 0.0, "max_tokens": 32,
            "chat_template_kwargs": {"enable_thinking": false}, "response_format": {"type": "json_schema", "json_schema": {"name": "choice", "schema": schema}}});
        let v: Value = core.http.post(self.url("v1/chat/completions")).json(&body).timeout(Duration::from_secs(30)).send().await?.error_for_status()?.json().await?;
        let said = v["choices"][0]["message"]["content"].as_str().unwrap_or_default().trim().to_string();
        Ok(serde_json::from_str::<String>(&said).unwrap_or(said))
    }
    /// One answer of at most `max` tokens.
    pub async fn ask_for(&self, core: &Core, system: &str, text: &str, max: u32, temperature: f32) -> Result<String> {
        let body = json!({"messages": [{"role": "system", "content": system}, {"role": "user", "content": text}], "temperature": temperature, "max_tokens": max, "chat_template_kwargs": {"enable_thinking": false}});
        let v: Value = core.http.post(self.url("v1/chat/completions")).json(&body).timeout(Duration::from_secs(20)).send().await?.error_for_status()?.json().await?;
        Ok(v["choices"][0]["message"]["content"].as_str().unwrap_or_default().trim().to_string())
    }
}
