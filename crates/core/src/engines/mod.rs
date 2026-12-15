//! Engines are separate programs. If one crashes, null notices, explains, and starts it again for the next job.
pub mod comfy;
pub mod install;
pub mod llama;
pub mod worker;

use crate::{
    Core,
    assets::Made,
    capabilities::Engine,
    jobs::Reporter,
    types::{Asset, Job, Params},
};
use serde_json::Value;
use std::{path::PathBuf, process::Stdio};
use tokio::process::{Child, Command};

/// Why a job ended early, in words that help.
#[derive(Debug)]
pub enum Trouble {
    Stopped,
    Memory,
    /// the engine itself went away
    Engine(String),
    /// the job is at fault: bad file, bad settings
    Input(String),
}
impl From<anyhow::Error> for Trouble {
    fn from(e: anyhow::Error) -> Self {
        Trouble::Engine(format!("{e:#}"))
    }
}
impl From<std::io::Error> for Trouble {
    fn from(e: std::io::Error) -> Self {
        Trouble::Engine(e.to_string())
    }
}
impl From<reqwest::Error> for Trouble {
    fn from(e: reqwest::Error) -> Self {
        Trouble::Engine(e.without_url().to_string())
    }
}

/// What a job left behind.
pub enum Outcome {
    File(Made),
    Text { text: String, output: Option<Value> },
}

/// Everything an engine needs to know about one job.
pub struct Task {
    pub job: Job,
    pub params: Params,
    pub workflow: Option<String>,
    pub source: Option<(Asset, PathBuf)>,
}

/// The graphics card belongs to one engine at a time.
#[derive(Default)]
pub struct Lane {
    comfy: Option<comfy::Comfy>,
    voice: Option<worker::Worker>,
    llama: Option<llama::Llama>,
    /// the engine and model that are in memory now
    pub warm: Option<(Engine, String)>,
}

impl Lane {
    /// Makes room. Another engine's model is dropped before a new one loads, because both will not fit.
    async fn clear(&mut self, keep: Option<Engine>) {
        if keep != Some(Engine::Comfy)
            && let Some(c) = &self.comfy
        {
            c.free().await;
        }
        if keep != Some(Engine::Voice) {
            self.voice = None; // closing the pipe ends the worker and returns its memory
        }
        if keep != Some(Engine::Llama)
            && let Some(mut l) = self.llama.take()
        {
            l.stop().await;
        }
    }
    /// Ends every engine. Used when null closes, when an engine is updated, and after long idling.
    pub async fn stop(&mut self) {
        if let Some(mut c) = self.comfy.take() {
            c.stop().await;
        }
        self.clear(None).await;
        self.warm = None;
    }
    /// Gives the memory back but keeps the programs, so the next job starts quickly.
    pub async fn rest(&mut self) {
        self.clear(None).await;
        self.warm = None;
    }

    /// One answer from a language model, for example the words of a song. It borrows the lane like any job.
    pub async fn ask(&mut self, core: &Core, model: &str, system: &str, text: &str, max: u32) -> Result<String, Trouble> {
        if self.warm.as_ref().is_some_and(|w| w.0 != Engine::Llama) {
            self.clear(Some(Engine::Llama)).await;
        }
        if self.llama.as_mut().is_none_or(|l| !l.serves(model)) {
            if let Some(mut old) = self.llama.take() {
                old.stop().await;
            }
            self.llama = Some(llama::Llama::open(core, model, 4096, core.backend() != "cpu").await?);
        }
        self.warm = Some((Engine::Llama, model.into()));
        Ok(self.llama.as_ref().unwrap().ask_for(core, system, text, max, 0.8).await?)
    }

    pub async fn run(&mut self, core: &Core, engine: Engine, task: &Task, r: &Reporter) -> Result<Outcome, Trouble> {
        if self.warm.as_ref().is_some_and(|w| w.0 != engine) {
            self.clear(Some(engine)).await;
        }
        self.warm = Some((engine, task.job.model_id.clone()));
        let result = match engine {
            Engine::Comfy => {
                if self.comfy.as_mut().is_none_or(|c| !c.alive()) {
                    self.comfy = None;
                    r.starting(true);
                    self.comfy = Some(comfy::Comfy::start(core, r).await?);
                    r.starting(false);
                }
                self.comfy.as_mut().unwrap().run(core, task, r).await
            }
            Engine::Voice => {
                if self.voice.as_mut().is_none_or(|w| !w.alive()) {
                    r.starting(true);
                    self.voice = Some(worker::Worker::start(core).await?);
                    r.starting(false);
                }
                self.voice.as_mut().unwrap().run(core, task, r).await
            }
            Engine::Llama => {
                if self.llama.as_mut().is_none_or(|l| !l.serves(&task.job.model_id)) {
                    if let Some(mut old) = self.llama.take() {
                        old.stop().await;
                    }
                    self.llama = Some(llama::Llama::start(core, &task.job.model_id, r).await?);
                }
                self.llama.as_mut().unwrap().run(core, task, r).await
            }
        };
        match &result {
            Err(Trouble::Engine(_)) => self.stop().await, // start fresh next time
            Err(Trouble::Memory) => self.rest().await,
            _ => {}
        }
        result
    }
}

/// Starts an engine with its output going to a log file that people can read.
/// An engine that `talks` keeps its standard output for us.
fn launch(core: &Core, name: &str, command: &mut Command, talks: bool) -> std::io::Result<Child> {
    let log = core.paths.logs().join(format!("{name}.log"));
    if std::fs::metadata(&log).is_ok_and(|m| m.len() > 5_000_000) {
        let _ = std::fs::rename(&log, log.with_extension("old.log"));
    }
    let out = std::fs::OpenOptions::new().create(true).append(true).open(&log)?;
    command.stderr(Stdio::from(out.try_clone()?));
    if !talks {
        command.stdout(Stdio::from(out));
    }
    let child = command.spawn()?;
    core.children.adopt(&child);
    Ok(child)
}

/// The last lines of an engine's log, for an error message that says something.
fn tail(core: &Core, name: &str) -> String {
    let text = std::fs::read(core.paths.logs().join(format!("{name}.log"))).unwrap_or_default();
    let text = String::from_utf8_lossy(&text[text.len().saturating_sub(4000)..]).into_owned();
    let line = text.lines().rev().find(|l| l.contains("Error") || l.contains("error")).or(text.lines().last());
    line.unwrap_or("It gave no reason.").trim().chars().take(300).collect()
}

/// Models say this in many ways.
fn is_memory(text: &str) -> bool {
    let t = text.to_lowercase();
    ["out of memory", "outofmemory", "oom", "allocation on device", "failed to allocate", "unable to allocate", "not enough memory"].iter().any(|w| t.contains(w))
}
