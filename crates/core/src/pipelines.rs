//! Chains of steps. Each step starts from what an earlier one made, and may stop to ask for approval.
use crate::{
    Core,
    capabilities::capability,
    types::{Ask, Job, JobState},
    util,
};
use anyhow::{Result, anyhow, bail};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::BTreeMap,
    path::Path,
    sync::{Arc, Mutex},
};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Step {
    pub id: u32,
    pub cap: String,
    /// stop after this step and wait for approval
    #[serde(default)]
    pub ask: bool,
    /// the words for this step; {prompt} is what the run started with, {text} the newest text an earlier step wrote.
    /// Empty means the run's own words.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub prompt: String,
    /// the model for this step; none means the best one that is ready
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    /// that model's settings for this step
    #[serde(default, skip_serializing_if = "serde_json::Map::is_empty")]
    pub params: crate::types::Params,
}

/// What starts a pipeline without a click.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Trigger {
    /// folder: each new file put in a folder; daily: once a day at a time; hourly: once an hour
    pub kind: String,
    #[serde(default)]
    pub folder: String,
    /// for daily, the local time as HH:MM
    #[serde(default)]
    pub at: String,
    /// the words the run starts with
    #[serde(default)]
    pub prompt: String,
    /// the project its results go to
    #[serde(default)]
    pub project: String,
    #[serde(default)]
    pub on: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Pipeline {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub what: String,
    /// the kind of file the run starts from, for pipelines that work on something that exists
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
    /// an example of what to type, shown in the box
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub example: String,
    pub steps: Vec<Step>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trigger: Option<Trigger>,
}
#[derive(Clone, Debug, Serialize)]
pub struct Going {
    pub id: String,
    pub pipe: String,
    pub name: String,
    /// the step that runs or waits
    pub i: usize,
    pub job: Option<String>,
    /// step id to asset id
    pub results: BTreeMap<u32, String>,
    /// step id to the text it wrote
    #[serde(default)]
    pub texts: BTreeMap<u32, String>,
    /// the file the run started from
    pub start: Option<String>,
    pub hold: bool,
    /// going, done or stopped
    pub state: &'static str,
    pub prompt: String,
    pub project: String,
    #[serde(skip)]
    steps: Vec<Step>,
    #[serde(skip)]
    agent: Option<(String, String)>,
}
#[derive(Default)]
pub struct Pipelines(Mutex<Vec<Going>>);

impl Pipelines {
    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<Going>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn all(&self) -> Vec<Going> {
        self.lock().clone()
    }
}

/// The pipelines every library starts with. Each is a common job done in the usual order.
fn examples() -> Vec<Pipeline> {
    let p = |id: &str, name: &str, what: &str, from: Option<&str>, example: &str, steps: &[(&str, bool, &str)]| Pipeline {
        id: id.into(),
        name: name.into(),
        what: what.into(),
        from: from.map(String::from),
        example: example.into(),
        steps: steps
            .iter()
            .enumerate()
            .map(|(i, (cap, ask, words))| Step { id: i as u32 + 1, cap: cap.to_string(), ask: *ask, prompt: words.to_string(), model: None, params: Default::default() })
            .collect(),
        trigger: None,
    };
    vec![
        p(
            "asset",
            "Idea to 3D asset",
            "Words become a picture, then a 3D model",
            None,
            "A worn leather armchair",
            &[
                ("image.generate", true, "{prompt}, a single object, whole object in view, plain light grey background, soft even light"),
                ("image.cutout", false, ""),
                ("3d.create", false, ""),
            ],
        ),
        p(
            "product",
            "Product shot",
            "A clean picture of one thing, cut out and enlarged",
            None,
            "A ceramic coffee mug, matte sage green",
            &[("image.generate", true, "{prompt}, product photo, studio light, plain white background"), ("image.cutout", false, ""), ("image.upscale", false, "")],
        ),
        p(
            "clip",
            "Picture to smooth clip",
            "A still becomes a short, smooth video",
            None,
            "A lighthouse in a storm at dusk",
            &[("image.generate", true, ""), ("video.animate", false, "{prompt}, gentle natural motion, steady camera"), ("video.interpolate", false, "")],
        ),
        p(
            "story",
            "Narrated scene",
            "A written narration, read aloud, with a picture and background sound",
            None,
            "An old fisherman mending nets at dawn",
            &[
                ("language.chat", false, "Write a narration of about 60 words, to be read aloud, for this scene: {prompt}. Reply with the narration only."),
                ("image.generate", true, "{prompt}, cinematic, detailed"),
                ("audio.speak", false, "{text}"),
                ("audio.effects", false, "Quiet background sound of {prompt}"),
            ],
        ),
        p(
            "song",
            "Song with cover art",
            "A sung song, then a square cover for it",
            None,
            "A warm acoustic song about a long train journey home",
            &[("audio.song", true, ""), ("image.generate", false, "Album cover art for a song: {prompt}. No text or letters. Square.")],
        ),
        p(
            "intro",
            "Podcast intro",
            "A spoken intro with a short jingle",
            None,
            "A weekly show about small gardens",
            &[
                ("language.chat", false, "Write a spoken podcast intro of under 50 words for: {prompt}. Friendly and plain. Reply with the words to say only."),
                ("audio.speak", false, "{text}"),
                ("audio.music", false, "A short, bright intro jingle for {prompt}"),
            ],
        ),
        p(
            "animate",
            "Bring my picture to life",
            "Your picture moves, then is made smooth",
            Some("image"),
            "The leaves move in the wind",
            &[("video.animate", false, ""), ("video.interpolate", false, "")],
        ),
        p(
            "photo3d",
            "My picture to 3D",
            "The background is removed, then a 3D model is made",
            Some("image"),
            "",
            &[("image.cutout", false, ""), ("3d.create", false, "")],
        ),
        p(
            "notes",
            "Recording to notes",
            "A recording becomes a transcript, then short notes",
            Some("audio"),
            "Key points and decisions",
            &[
                ("audio.transcribe", false, ""),
                ("language.chat", false, "Make short notes from this transcript. Focus on: {prompt}. Use plain lines, no tables.\n\n{text}"),
            ],
        ),
        p(
            "dub",
            "Read it in another voice",
            "A recording is written down, then read again by a new voice",
            Some("audio"),
            "",
            &[("audio.transcribe", false, ""), ("audio.speak", false, "{text}")],
        ),
    ]
}

/// What each step needs must come from the start or an earlier step; {text} needs an earlier step that writes.
pub fn check(steps: &[Step], from: Option<&str>) -> Result<()> {
    if steps.is_empty() || steps.len() > 12 {
        bail!("A pipeline has between 1 and 12 steps.");
    }
    for (i, s) in steps.iter().enumerate() {
        let c = capability(&s.cap).ok_or_else(|| anyhow!("null cannot do “{}”.", s.cap))?;
        let before = |k: &str| from == Some(k) || steps[..i].iter().any(|x| capability(&x.cap).is_some_and(|c| c.kind == k && !writes(&c.id)));
        if let Some(n) = c.needs.as_deref().filter(|n| *n != "text")
            && !before(n)
        {
            bail!("“{}” has nothing to work on. Start from a {n}, or add a step before it that makes one.", c.label);
        }
        if let Some(m) = &s.model
            && !c.ways.iter().any(|w| w.model == *m)
        {
            bail!("“{}” cannot be done with {m}.", c.label);
        }
        let wrote = steps[..i].iter().any(|x| writes(&x.cap));
        if (s.prompt.contains("{text}") || c.needs.as_deref() == Some("text")) && !wrote {
            bail!("“{}” uses written text, so a step before it must write some.", c.label);
        }
    }
    Ok(())
}

/// Refuses a trigger that could never fire, or that would start runs without what they need.
pub fn check_trigger(p: &Pipeline, t: &Trigger) -> Result<()> {
    match t.kind.as_str() {
        "folder" => {
            if p.from.is_none() {
                bail!("A pipeline that starts from words cannot start from a folder. Choose what it starts from first.");
            }
            let f = Path::new(&t.folder);
            if !f.is_absolute() || !f.is_dir() {
                bail!("Choose a folder that exists.");
            }
        }
        "daily" => {
            if parse_time(&t.at).is_none() {
                bail!("Choose a time of day, such as 09:30.");
            }
        }
        "hourly" => {}
        _ => bail!("null does not know that kind of start."),
    }
    if p.from.is_none() && t.prompt.trim().is_empty() {
        bail!("Write the words it starts with.");
    }
    check(&p.steps, p.from.as_deref())
}

fn parse_time(s: &str) -> Option<chrono::NaiveTime> {
    chrono::NaiveTime::parse_from_str(s.trim(), "%H:%M").ok()
}
fn today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

/// Whether a schedule has come: daily once its time has passed on a day it has not run yet; hourly an hour after the last run.
pub fn due(t: &Trigger, now: chrono::NaiveDateTime, last_day: Option<&str>, last_ms: i64, now_ms: i64) -> bool {
    match t.kind.as_str() {
        "daily" => parse_time(&t.at).is_some_and(|at| now.time() >= at && last_day != Some(now.date().format("%Y-%m-%d").to_string().as_str())),
        "hourly" => now_ms - last_ms >= 3_600_000,
        _ => false,
    }
}

/// The files of one kind in a folder, with when each last changed. Not in folders inside it.
fn files_in(dir: &Path, kind: &str) -> serde_json::Map<String, serde_json::Value> {
    let mut out = serde_json::Map::new();
    for f in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = f.file_name().to_string_lossy().to_string();
        let ok = f.file_type().is_ok_and(|t| t.is_file()) && crate::assets::type_of(&name).is_some_and(|(_, k, _)| k == kind) && !name.starts_with('.');
        let at = f.metadata().and_then(|m| m.modified()).ok().and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64);
        if ok && let Some(at) = at {
            out.insert(name, json!(at));
        }
    }
    out
}

/// Steps that give text, not a file.
fn writes(cap: &str) -> bool {
    matches!(cap, "language.chat" | "language.revise" | "audio.transcribe")
}

impl Core {
    pub fn saved_pipelines(&self) -> Result<Vec<Pipeline>> {
        if self.db.kv("pipelines.seeded").is_none() {
            for (n, p) in examples().iter().enumerate() {
                self.db.put("pipelines", &p.id, 100 - n as i64, p)?;
            }
            self.db.set_kv("pipelines.seeded", &json!(2))?;
        } else if self.db.kv("pipelines.seeded") != Some(json!(2)) {
            // newer built-in pipelines are added; the person's own and their changes stay
            let have: Vec<Pipeline> = self.db.list("pipelines")?;
            for (n, p) in examples().iter().enumerate() {
                match have.iter().find(|h| h.id == p.id) {
                    None => self.db.put("pipelines", &p.id, 100 - n as i64, p)?,
                    // an untouched old example gets its better words
                    Some(h) if h.steps.iter().map(|s| &s.cap).eq(p.steps.iter().map(|s| &s.cap)) && h.steps.iter().all(|s| s.prompt.is_empty()) => {
                        self.db.put("pipelines", &p.id, 100 - n as i64, p)?
                    }
                    Some(_) => {}
                }
            }
            self.db.set_kv("pipelines.seeded", &json!(2))?;
        }
        self.db.list("pipelines")
    }
    pub fn save_pipeline(&self, p: &Pipeline) -> Result<()> {
        if let Some(t) = p.trigger.as_ref().filter(|t| t.on) {
            check_trigger(p, t)?;
            // files that are already in the folder are not new: only files added from now on start a run
            let key = format!("trigger.{}", p.id);
            let before = self.db.kv(&key).unwrap_or(json!({}));
            if t.kind == "folder" && before["folder"].as_str() != Some(t.folder.as_str()) {
                self.db.set_kv(&key, &json!({"folder": t.folder, "seen": files_in(Path::new(&t.folder), p.from.as_deref().unwrap_or("")), "last": util::now()}))?;
            } else if t.kind != "folder" && (before["kind"].as_str() != Some(t.kind.as_str()) || before["at"].as_str() != Some(t.at.as_str())) {
                // a schedule starts counting now: turning it on never starts a run at once, and a time
                // later today still runs today
                let passed = parse_time(&t.at).is_some_and(|at| chrono::Local::now().time() >= at);
                self.db.set_kv(&key, &json!({"kind": t.kind, "at": t.at, "last": util::now(), "day": if passed { today() } else { String::new() }}))?;
            }
        }
        self.db.put("pipelines", &p.id, util::now(), p)?;
        self.emit("pipeline", json!(p));
        Ok(())
    }

    /// Runs on its own: starts the pipelines whose trigger has come.
    pub async fn watch_triggers(self: Arc<Self>) {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(15)).await;
            if let Err(e) = self.clone().fire_triggers().await {
                tracing::warn!("pipeline triggers: {e:#}");
            }
        }
    }
    async fn fire_triggers(self: Arc<Self>) -> Result<()> {
        for p in self.saved_pipelines()? {
            let Some(t) = p.trigger.clone().filter(|t| t.on) else { continue };
            let key = format!("trigger.{}", p.id);
            let mut state = self.db.kv(&key).unwrap_or(json!({}));
            let project = if self.project(&t.project).is_some() { t.project.clone() } else { "first".into() };
            match t.kind.as_str() {
                "folder" => {
                    let kind = p.from.clone().unwrap_or_default();
                    let now = files_in(Path::new(&t.folder), &kind);
                    let seen = state["seen"].as_object().cloned().unwrap_or_default();
                    // a file is new when it was not there, and has not changed for a few seconds, so it is whole
                    let settled = util::now() - 4000;
                    let fresh: Vec<String> =
                        now.iter().filter(|(f, at)| !seen.contains_key(*f) && at.as_i64().is_some_and(|a| a < settled)).map(|(f, _)| f.clone()).take(5).collect();
                    for f in &fresh {
                        state["seen"][f] = now[f].clone();
                        self.db.set_kv(&key, &state)?;
                        let from = Path::new(&t.folder).join(f);
                        let copy = self.paths.work().join(format!("{}-{f}", util::id("in")));
                        if let Err(e) = tokio::fs::copy(&from, &copy).await {
                            tracing::warn!("could not read {}: {e}", from.display());
                            continue;
                        }
                        let a = self.import_copy(copy, f, &project, None).await?;
                        match self.run_pipeline(&p.id, &t.prompt, Some(&a.id), &project, None) {
                            Ok(_) => self.emit("toast", json!({"title": format!("{} started", p.name), "body": format!("For {f}, which was put in {}.", t.folder)})),
                            Err(e) => self.emit("toast", json!({"title": format!("{} did not start", p.name), "body": e.to_string(), "tone": "bad"})),
                        }
                    }
                    // files that were taken away may come back as new
                    if let Some(s) = state["seen"].as_object_mut() {
                        s.retain(|f, _| now.contains_key(f));
                    }
                    self.db.set_kv(&key, &state)?;
                }
                "daily" | "hourly" => {
                    let last = state["last"].as_i64().unwrap_or(0);
                    if !due(&t, chrono::Local::now().naive_local(), state["day"].as_str(), last, util::now()) {
                        continue;
                    }
                    state["last"] = json!(util::now());
                    state["day"] = json!(today());
                    (state["kind"], state["at"]) = (json!(t.kind), json!(t.at));
                    self.db.set_kv(&key, &state)?;
                    match self.run_pipeline(&p.id, &t.prompt, None, &project, None) {
                        Ok(_) => self.emit("toast", json!({"title": format!("{} started", p.name), "body": "It runs on its schedule."})),
                        Err(e) => self.emit("toast", json!({"title": format!("{} did not start", p.name), "body": e.to_string(), "tone": "bad"})),
                    }
                }
                _ => {}
            }
        }
        Ok(())
    }

    pub fn run_pipeline(self: &Arc<Self>, id: &str, prompt: &str, start: Option<&str>, project: &str, agent: Option<(String, String)>) -> Result<Going> {
        let p = self.saved_pipelines()?.into_iter().find(|p| p.id == id).ok_or_else(|| anyhow!("There is no pipeline {id}."))?;
        check(&p.steps, p.from.as_deref())?;
        let start = match (&p.from, start) {
            (Some(kind), Some(a)) => {
                let a = self.asset(a)?.ok_or_else(|| anyhow!("That file is not in the library."))?;
                if a.kind != *kind {
                    bail!("“{}” starts from a {kind}, and {} is a {}.", p.name, a.name, a.kind);
                }
                Some(a.id)
            }
            (Some(kind), None) => bail!("“{}” starts from a {kind}. Attach one first.", p.name),
            (None, _) => None,
        };
        let g = Going {
            id: util::id("run"),
            pipe: p.id,
            name: p.name,
            i: 0,
            job: None,
            results: BTreeMap::new(),
            texts: BTreeMap::new(),
            start,
            hold: false,
            state: "going",
            prompt: prompt.into(),
            project: project.into(),
            steps: p.steps,
            agent,
        };
        let run = g.id.clone();
        {
            let mut all = self.pipelines.lock();
            all.retain(|x| x.state == "going" || x.pipe != g.pipe); // keep the last result of each pipeline
            all.push(g);
        }
        self.step(&run)?;
        self.going(&run).ok_or_else(|| anyhow!("The pipeline ended at once."))
    }
    fn going(&self, run: &str) -> Option<Going> {
        self.pipelines.lock().iter().find(|g| g.id == run).cloned()
    }
    fn update(&self, run: &str, f: impl FnOnce(&mut Going)) {
        let g = {
            let mut all = self.pipelines.lock();
            let Some(g) = all.iter_mut().find(|g| g.id == run) else { return };
            f(g);
            g.clone()
        };
        self.emit("pipeline_run", json!(g));
    }

    /// Starts the step that is next.
    fn step(self: &Arc<Self>, run: &str) -> Result<()> {
        let g = self.going(run).ok_or_else(|| anyhow!("That run has ended."))?;
        let s = &g.steps[g.i];
        let c = capability(&s.cap).ok_or_else(|| anyhow!("unknown step"))?;
        // the newest earlier result of the right kind
        let source = c.needs.as_ref().filter(|n| *n != "text").and_then(|n| {
            let made = g.steps[..g.i].iter().rev().filter(|x| capability(&x.cap).is_some_and(|c| c.kind == *n)).find_map(|x| g.results.get(&x.id).cloned());
            made.or_else(|| g.start.clone().filter(|a| self.asset(a).ok().flatten().is_some_and(|a| a.kind == *n)))
        });
        let text = g.steps[..g.i].iter().rev().find_map(|x| g.texts.get(&x.id)).cloned().unwrap_or_default();
        let words = if s.prompt.trim().is_empty() { g.prompt.clone() } else { s.prompt.replace("{prompt}", &g.prompt).replace("{text}", &text) };
        let mut params = s.params.clone();
        if c.needs.as_deref() == Some("text") {
            params.insert("text".into(), json!(text));
        }
        // a step that only reads, such as writing down a recording, needs no words
        let words = if words.trim().is_empty() { c.label.clone() } else { words };
        let ask = Ask {
            capability: s.cap.clone(),
            prompt: words,
            source,
            params,
            model: s.model.clone(),
            project: Some(g.project.clone()),
            title: Some(format!("{}, {}", g.name, c.label.to_lowercase())),
            ..Default::default()
        };
        match self.enqueue(ask, g.agent.clone()) {
            Ok(j) => {
                self.update(run, |g| (g.job, g.hold) = (Some(j.id.clone()), false));
                // it may have been refused before we wrote its name down
                if let Some(ended) = self.jobs.get(&j.id).filter(|j| j.state.ended()) {
                    self.after(&ended);
                }
                Ok(())
            }
            Err(e) => {
                self.update(run, |g| g.state = "stopped");
                Err(anyhow!("{e}"))
            }
        }
    }

    /// Called after every job: moves the pipeline it belongs to.
    pub fn after(self: &Arc<Self>, job: &Job) {
        let Some(g) = self.pipelines.lock().iter().find(|g| g.state == "going" && g.job.as_deref() == Some(&job.id)).cloned() else { return };
        let written = job.text.clone().filter(|t| writes(&job.capability) && !t.trim().is_empty());
        if job.state != JobState::Done || (job.result.is_none() && written.is_none()) {
            self.update(&g.id, |g| g.state = "stopped");
            return;
        }
        let (last, hold) = (g.i + 1 >= g.steps.len(), g.steps[g.i].ask);
        self.update(&g.id, |g| {
            let id = g.steps[g.i].id;
            if let Some(made) = &job.result {
                g.results.insert(id, made.clone());
            }
            if let Some(t) = &written {
                g.texts.insert(id, t.clone());
            }
            g.job = None;
            if last {
                g.state = "done";
            } else if hold {
                g.hold = true;
            } else {
                g.i += 1;
            }
        });
        if !last
            && !hold
            && let Err(e) = self.step(&g.id)
        {
            self.emit("toast", json!({"title": format!("{} stopped", g.name), "body": e.to_string(), "tone": "bad"}));
        }
    }

    /// The answer at an approval stop: go on, or make that step again.
    pub fn continue_pipeline(self: &Arc<Self>, run: &str, again: bool) -> Result<()> {
        let g = self.going(run).filter(|g| g.hold && g.state == "going").ok_or_else(|| anyhow!("That pipeline is not waiting."))?;
        self.update(run, |x| {
            x.hold = false;
            if again {
                x.results.remove(&g.steps[g.i].id);
                x.texts.remove(&g.steps[g.i].id);
            } else {
                x.i += 1;
            }
        });
        self.step(run)
    }
    pub fn stop_pipeline(&self, run: &str) {
        if let Some(j) = self.going(run).and_then(|g| g.job) {
            self.cancel(&j);
        }
        self.update(run, |g| g.state = "stopped");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn schedules_come_once_and_folders_must_exist() {
        let at = |s: &str| chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap();
        let daily = Trigger { kind: "daily".into(), at: "09:30".into(), prompt: "x".into(), on: true, ..Default::default() };
        assert!(!due(&daily, at("2026-12-16 09:00"), Some("2026-12-15"), 0, 0), "not yet");
        assert!(due(&daily, at("2026-12-16 09:31"), Some("2026-12-15"), 0, 0), "its time has come");
        assert!(!due(&daily, at("2026-12-16 18:00"), Some("2026-12-16"), 0, 0), "once a day");
        let hourly = Trigger { kind: "hourly".into(), ..daily.clone() };
        assert!(!due(&hourly, at("2026-12-16 10:00"), None, 1_000, 1_000 + 3_599_000));
        assert!(due(&hourly, at("2026-12-16 10:00"), None, 1_000, 1_000 + 3_600_000));
        let pipes = examples();
        let notes = pipes.iter().find(|p| p.id == "notes").unwrap();
        let asset = pipes.iter().find(|p| p.id == "asset").unwrap();
        let d = tempfile::tempdir().unwrap();
        let folder = |f: &str| Trigger { kind: "folder".into(), folder: f.into(), on: true, ..Default::default() };
        assert!(check_trigger(notes, &folder(d.path().to_str().unwrap())).is_ok());
        assert!(check_trigger(notes, &folder("relative/path")).is_err());
        assert!(check_trigger(asset, &folder(d.path().to_str().unwrap())).is_err(), "words cannot come from a folder");
        assert!(check_trigger(asset, &Trigger { at: "25:00".into(), ..daily.clone() }).is_err());
        assert!(check_trigger(asset, &Trigger { prompt: " ".into(), ..daily.clone() }).is_err());
        std::fs::write(d.path().join("talk.mp3"), b"x").unwrap();
        std::fs::write(d.path().join("photo.png"), b"x").unwrap();
        std::fs::create_dir(d.path().join("inner.mp3")).unwrap();
        assert_eq!(files_in(d.path(), "audio").keys().collect::<Vec<_>>(), ["talk.mp3"]);
    }
    #[test]
    fn examples_are_valid_and_broken_ones_are_refused() {
        for p in examples() {
            check(&p.steps, p.from.as_deref()).unwrap_or_else(|e| panic!("{}: {e}", p.name));
        }
        let s = |cap: &str| Step { id: 1, cap: cap.into(), ..Default::default() };
        assert!(check(&[s("3d.create"), s("image.generate")], None).is_err());
        assert!(check(&[s("3d.create")], Some("audio")).is_err(), "3D needs a picture, not a recording");
        assert!(check(&[s("image.cutout")], Some("image")).is_ok(), "a run can start from a picture");
        assert!(check(&[Step { prompt: "{text}".into(), ..s("audio.speak") }], None).is_err(), "nothing wrote text yet");
        assert!(check(&[], None).is_err() && check(&[s("nothing")], None).is_err());
    }
}
