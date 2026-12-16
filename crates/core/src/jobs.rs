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
        /// how many other models are needed too
        more: usize,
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
            Self::Missing { model, bytes, engine_bytes, more, .. } => {
                let name = format!("{} {}", model.name, model.variant);
                let name = name.trim();
                if bytes + engine_bytes == 0 {
                    // everything is on this computer, and only needs its quick check
                    return write!(f, "{name} is needed first. Its files are here and are checked in a moment.");
                }
                match more {
                    0 => write!(f, "{name} is needed first. It is a {} download.", util::size(bytes + engine_bytes)),
                    1 => write!(f, "{name} and one more are needed first. Together they are a {} download.", util::size(bytes + engine_bytes)),
                    n => write!(f, "{name} and {n} more are needed first. Together they are a {} download.", util::size(bytes + engine_bytes)),
                }
            }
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

    /// Checks the files that settings point at: a painted area must exist, and a voice taken from a recording needs
    /// a long enough recording and the person's word that they may use it.
    fn check_files(&self, cap: &Capability, model: &str, s: &crate::types::Params, source: Option<&Asset>) -> Result<(), Refusal> {
        let way = cap.ways.iter().find(|w| w.model == model);
        for need in way.map(|w| w.required.as_slice()).unwrap_or_default() {
            if !given(s, need) {
                return bad(match need.as_str() {
                    "sample" => "Choose a recording from the library for the voice to speak in.".to_string(),
                    "design" => "Describe the voice: who is speaking, and how they sound.".to_string(),
                    other => format!("{model} needs “{other}”."),
                });
            }
        }
        if let Some(id) = s.get("mask").and_then(Value::as_str)
            && !self.mask_path(id).is_file()
        {
            return bad("The painted area is gone. Paint it again.");
        }
        if let Some(id) = s.get("sample").and_then(Value::as_str) {
            let a = self.asset(id).ok().flatten().filter(|a| a.kind == "audio" && a.deleted_at.is_none());
            let Some(a) = a else { return bad("Choose a recording from the library for the voice.") };
            if a.seconds.unwrap_or(0.0) < 6.0 {
                return bad(format!("“{}” is too short to take a voice from. Use at least 6 seconds of one person speaking.", a.name));
            }
            if s.get("consent").and_then(Value::as_bool) != Some(true) {
                return bad("A voice from a recording needs your word that you may use it: tick “I may use this voice”.");
            }
        }
        if cap.id == "video.revise"
            && let Some(v) = source
            && v.seconds.unwrap_or(0.0) > MAX_VIDEO_SECONDS
        {
            return bad(format!("Clips of up to a minute can be changed, and this one is {:.0} seconds. Trim it first.", v.seconds.unwrap_or(0.0)));
        }
        if cap.id == "audio.revise"
            && let (Some(start), Some(end)) = (s.get("start").and_then(Value::as_f64), s.get("end").and_then(Value::as_f64))
            && end > 0.0
        {
            let length = source.and_then(|a| a.seconds).unwrap_or(f64::MAX);
            if end <= start + 0.5 {
                return bad("The part to change must end at least half a second after it starts.");
            }
            if start >= length {
                return bad(format!("The recording is only {length:.1} seconds long."));
            }
        }
        Ok(())
    }
    /// The newest view the window took of a 3D model, if any.
    pub fn view_of(&self, model: &str) -> Option<Asset> {
        let all: Vec<Asset> = self.db.query("SELECT data FROM assets WHERE deleted IS NULL ORDER BY at DESC", []).ok()?;
        all.into_iter().find(|a| a.kind == "image" && a.from.as_deref() == Some(model) && a.tags.iter().any(|t| t == "view"))
    }
    pub fn mask_path(&self, id: &str) -> PathBuf {
        self.paths.work().join("masks").join(format!("{}.png", id.replace(|c: char| !c.is_ascii_alphanumeric() && c != '-', "")))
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
        // a way that needs a setting, such as a recording for its voice, only when that setting is given;
        // and when a recording or a described voice is given, a way that uses it
        let uses = |w: &Way, k: &str| !given(&ask.params, k) || w.params.iter().any(|p| p.id == k);
        let mut ways: Vec<&Way> = cap.ways.iter().filter(allowed).filter(|w| w.required.iter().all(|k| given(&ask.params, k))).collect();
        if ways.iter().any(|w| uses(w, "sample") && uses(w, "design")) {
            ways.retain(|w| uses(w, "sample") && uses(w, "design"));
        }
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
        self.check_files(cap, &way.model, &settings, source.as_ref())?;

        let needed = needs(way, &settings);
        let missing: Vec<&str> = needed.iter().map(String::as_str).filter(|m| !self.downloads.ready(m)).collect();
        let old = way.engine_version.as_deref().is_some_and(|v| self.installer.ready(way.engine) && !self.installer.at_least(way.engine, v));
        let engine = Some(way.engine).filter(|e| !self.installer.ready(*e) || old);
        if !missing.is_empty() || engine.is_some() {
            let bytes: u64 = missing.iter().map(|m| self.downloads.missing(m)).sum();
            if !ask.fetch {
                let first = missing.first().and_then(|m| REGISTRY.model(m)).unwrap_or(model);
                return Err(Refusal::Missing {
                    model: first,
                    bytes,
                    engine,
                    engine_bytes: engine.map(|e| self.installer.size(e)).unwrap_or(0),
                    more: missing.len().saturating_sub(1),
                });
            }
            let ids: Vec<String> = missing.iter().map(|m| m.to_string()).collect();
            self.downloads.want(self, &ids).map_err(|e| Refusal::Bad(e.to_string()))?;
            if let Some(e) = engine {
                self.installer.install(self, e);
            }
        }
        let mut phases = self.expect(cap, way, &quality, &prompt);
        // words that are given are not written
        if settings.get("lyrics").and_then(Value::as_str).is_some_and(|l| !l.trim().is_empty()) {
            phases.retain(|p| p.id != "lyrics");
        }
        if cap.id == "video.revise"
            && let Some(s) = &source
        {
            phases = in_pieces(&phases, s.seconds.unwrap_or(2.0));
        }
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
            let waiting = needs(way, &j.params).into_iter().find(|m| !self.downloads.ready(m)).map(|m| format!("model:{m}")).or(engine);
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
                // a voice from a recording: a clean copy that every voice model reads
                if let Some(id) = task.params.get("sample").and_then(Value::as_str).map(String::from) {
                    let a = self.asset(&id)?.ok_or_else(|| Trouble::Input("The recording for the voice was deleted.".into()))?;
                    let to = self.paths.work().join(format!("{}-voice.wav", job.id));
                    crate::media::voice_sample(&self.ffmpeg()?, &self.asset_path(&a), &to, 20.0)
                        .await
                        .map_err(|e| Trouble::Input(format!("“{}” could not be read: {e}", a.name)))?;
                    task.params.insert("sample".into(), json!(to));
                    // what is said in it, when null knows: a voice is copied more closely with its words
                    if let Some(words) = a.text.as_deref().map(str::trim).filter(|t| !t.is_empty() && a.seconds.unwrap_or(f64::MAX) <= 20.0) {
                        task.params.insert("sample_text".into(), json!(words));
                    }
                }
                // a small painted area: only the part around it is edited, so the model draws it at full size
                if job.capability == "image.edit"
                    && let (Some(id), Some((a, original))) = (task.params.get("mask").and_then(Value::as_str), task.source.clone())
                {
                    let (mask, crop) = (self.mask_path(id), self.paths.work().join(format!("{}-crop.png", job.id)));
                    let (from, to) = (original.clone(), crop.clone());
                    if tokio::task::spawn_blocking(move || crate::assets::crop_for_edit(&from, &mask, &to)).await.map_err(|e| anyhow!(e))?? {
                        task.source = Some((a, crop));
                    }
                }
                if job.capability == "video.revise" {
                    self.change_clip(&mut lane, engine, &task, &reporter).await
                } else {
                    lane.run(&self, engine, &task, &reporter).await
                }
            };
            tokio::select! {
                r = work => r,
                () = reporter.keep_time() => unreachable!("the clock never stops first"),
            }
        };
        let _ = std::fs::remove_file(self.paths.work().join(format!("{}-crop.png", job.id)));
        let result = match result {
            Ok(o) => self.finish(&job, o, started).await.map_err(Trouble::from),
            Err(e) => Err(e),
        };
        self.conclude(&job, result, reporter, started);
    }

    fn ffmpeg(&self) -> Result<PathBuf> {
        crate::engines::install::ffmpeg(&self.paths.engines()).ok_or_else(|| anyhow!("ffmpeg is missing. Install the picture engine from Models, which brings it."))
    }

    /// Changes a clip five seconds at a time, at 24 frames a second, then joins the parts, fading each into the next
    /// where they overlap, and puts the sound back.
    async fn change_clip(&self, lane: &mut crate::engines::Lane, engine: Engine, task: &Task, r: &Reporter) -> Result<Outcome, Trouble> {
        let (asset, path) = task.source.clone().ok_or_else(|| Trouble::Input("There is no clip to change.".into()))?;
        let ffmpeg = self.ffmpeg()?;
        let work = self.paths.work().join(&task.job.id);
        std::fs::create_dir_all(&work)?;
        let result = async {
            r.phase("read", 0.0, 0.0);
            let even = work.join("clip.mp4");
            crate::media::even_clip(&ffmpeg, &path, &even).await.map_err(|e| Trouble::Input(format!("“{}” could not be read: {e}", asset.name)))?;
            let plan = pieces(asset.seconds.unwrap_or(2.0));
            let many = plan.len() > 1;
            let mut made = vec![];
            let mut meta = Value::Null;
            for (i, (start, frames, shared)) in plan.iter().enumerate() {
                if r.stopped() {
                    return Err(Trouble::Stopped);
                }
                r.set_piece(if many { i + 1 } else { 0 });
                let mut part = Task { job: task.job.clone(), params: task.params.clone(), workflow: task.workflow.clone(), source: Some((asset.clone(), even.clone())) };
                // the model takes 4n+1 frames
                part.params.insert("start".into(), json!(start));
                let frames = (frames.max(&9) - 1) / 4 * 4 + 1;
                part.params.insert("frames".into(), json!(frames));
                let Outcome::File(m) = lane.run(self, engine, &part, r).await? else { return Err(anyhow!("the video engine gave no clip").into()) };
                if meta.is_null() {
                    meta = m.meta.clone();
                }
                let keep = work.join(format!("part-{i}.mp4"));
                std::fs::copy(&m.path, &keep)?;
                let _ = std::fs::remove_file(&m.path);
                made.push((keep, frames, *shared));
            }
            r.set_piece(0);
            r.phase(if many { "join" } else { "save" }, 0.0, 0.0);
            let sound = crate::media::has_audio(&ffmpeg, &path).await.then_some(path.as_path());
            let out = self.paths.work().join(format!("{}.mp4", task.job.id));
            crate::media::join_parts(&ffmpeg, &made, sound, &out).await?;
            Ok(Outcome::File(crate::assets::Made { path: out, kind: "video".into(), meta, text: None }))
        }
        .await;
        let _ = std::fs::remove_dir_all(&work);
        result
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
                    let made_from = a.from.as_ref().and_then(|f| self.asset(f).ok().flatten()).filter(|p| p.kind == "image");
                    // a model brought in from elsewhere: the view of it that the window took
                    a = made_from.or_else(|| self.view_of(&a.id)).ok_or_else(|| {
                        Trouble::Input("This model has no picture to change it through. Press Change on it in the null window, which takes a picture of it first.".into())
                    })?;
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
        // only a part of a recording: the same workflow with that part marked
        let mut workflow = workflow;
        if cap.id == "audio.revise"
            && part_of(&params).is_some()
            && let Some(w) = &workflow
        {
            let part = format!("{w}.part");
            workflow = Some(if crate::registry::WORKFLOWS.contains_key(part.as_str()) { part } else { return Err(anyhow!("{w} cannot change a part").into()) });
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
        let mut made = match o {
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
        let mut tags: Vec<String> = if job.capability == "image.cutout" { vec!["cut-out".into()] } else { vec![] };
        let painted = job.params.get("mask").and_then(Value::as_str).map(|m| self.mask_path(m));
        if job.capability == "image.edit"
            && let (Some(mask), Some(s)) = (&painted, &source)
        {
            // what was painted changes, and nothing else
            let (original, edited, mask) = (self.asset_path(s), made.path.clone(), mask.clone());
            tokio::task::spawn_blocking(move || crate::assets::keep_outside(&original, &edited, &mask)).await??;
            how = "Edited where you painted".into();
        } else if job.capability == "image.edit"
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
        if job.capability == "audio.revise"
            && let (Some((start, end)), Some(s)) = (part_of(&job.params), &source)
        {
            made.path = crate::media::keep_rest_of_sound(&self.ffmpeg()?, &self.asset_path(s), &made.path, start, end).await?;
            how = format!("Changed from {} to {}", clock(start), clock(end));
        }
        let _ = std::fs::remove_file(self.paths.work().join(format!("{}-voice.wav", job.id)));
        let voiced = source.as_ref().is_some_and(|s| s.tags.iter().any(|t| t == "voice from a recording")) && engine_of(job) == Some(Engine::Voice);
        if job.params.get("sample").is_some() || voiced {
            tags.push("voice from a recording".into());
        }
        if job.kind == "audio" && ["audio.speak", "audio.revise"].contains(&job.capability.as_str()) && engine_of(job) == Some(Engine::Voice) {
            tags.push("made voice".into()); // speech that no person spoke, so it is never taken for a real recording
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
            tags,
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

/// The longest clip that can be changed: a minute, in about fourteen pieces of five seconds.
const MAX_VIDEO_SECONDS: f64 = 61.0;
/// Frames in one piece of a clip that is changed: the most the video model takes at once.
const PIECE: usize = 121;
/// Frames that neighbouring pieces share. Pieces are made separately, so where they meet they fade into each other over these.
const OVERLAP: usize = 16;

/// Which frames each piece of a clip covers, at 24 frames a second: (first frame, frames, frames it shares with the piece before).
/// Each piece starts a little before the one before it ended. The last is only as long as what is left, in the 4n+1 frames the
/// model takes and at least twice the overlap, and is moved back to end with the clip.
pub fn pieces(seconds: f64) -> Vec<(usize, usize, usize)> {
    let total = ((seconds * 24.0).round() as usize).max(9);
    if total <= PIECE {
        return vec![(0, total, 0)];
    }
    let mut out = vec![(0, PIECE, 0)];
    let mut end = PIECE;
    while end < total {
        let left = total - (end - OVERLAP);
        if left <= PIECE {
            let n = ((left.max(2 * OVERLAP + 1) - 1).div_ceil(4) * 4 + 1).min(PIECE);
            out.push((total - n, n, end - (total - n)));
            break;
        }
        out.push((end - OVERLAP, PIECE, OVERLAP));
        end += PIECE - OVERLAP;
    }
    out
}

/// The phases of a clip that is changed in pieces: each piece is woven and finished in turn, then they are joined.
fn in_pieces(phases: &[Phase], seconds: f64) -> Vec<Phase> {
    let n = pieces(seconds).len();
    if n == 1 {
        return phases.to_vec();
    }
    let mut out: Vec<Phase> = phases.iter().filter(|p| ["load", "read"].contains(&p.id.as_str())).cloned().collect();
    for i in 1..=n {
        for p in phases.iter().filter(|p| ["generate", "decode"].contains(&p.id.as_str())) {
            out.push(Phase { id: format!("{}~{i}", p.id), label: format!("{}, part {i} of {n}", p.label), ..p.clone() });
        }
    }
    out.push(Phase { id: "join".into(), label: "Joining the parts and the sound".into(), ms: 4000, ..phases.last().cloned().unwrap_or_default() });
    out
}

/// Writes words for songs.
const WRITER: &str = "qwen3.5-4b";
const LYRICIST: &str = "Write song lyrics for the description you are given. Use short lines that can be sung, in the language of the description. Mark the parts with [verse], [chorus] and [bridge] on their own lines. Two verses and a chorus are enough. Reply with the lyrics only.";

/// The part of a recording to change, if only a part is: (start, end) in seconds.
fn part_of(p: &crate::types::Params) -> Option<(f64, f64)> {
    let (s, e) = (p.get("start").and_then(Value::as_f64).unwrap_or(0.0), p.get("end").and_then(Value::as_f64).unwrap_or(0.0));
    (e > s + 0.4).then_some((s, e))
}

/// Every model a job needs: the way's own, and any that a chosen setting adds, such as a voice.
fn needs(way: &Way, settings: &crate::types::Params) -> Vec<String> {
    way.models().map(String::from).chain(way.chosen_models(settings)).collect()
}

/// Whether a setting was given: not missing, not empty.
fn given(p: &crate::types::Params, k: &str) -> bool {
    p.get(k).is_some_and(|v| v.as_str().map_or(!v.is_null(), |t| !t.trim().is_empty()))
}

/// Seconds as minutes and seconds, such as 1:05.
fn clock(s: f64) -> String {
    let s = s.round() as i64;
    format!("{}:{:02}", s / 60, s % 60)
}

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
            for k in ["voice", "language", "style", "speed", "temperature", "sample", "design"] {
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
    /// the part of a long clip being made, from 1; its phases are named like generate~2
    piece: std::sync::atomic::AtomicUsize,
}

impl Reporter {
    fn new(core: Arc<Core>, job: &Job, cancel: CancellationToken) -> Self {
        let now = Instant::now();
        let live =
            Live { phase: 0, step: 0.0, steps: 0.0, pass: 0, frac: 0.0, since: now, times: vec![], told: now, picture: 0, gpu: Gpu::default(), seen: Seen::default() };
        Self { core, id: job.id.clone(), phases: job.phases.clone(), cancel, live: Mutex::new(live), piece: 0.into() }
    }
    fn lock(&self) -> MutexGuard<'_, Live> {
        self.live.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn stopped(&self) -> bool {
        self.cancel.is_cancelled()
    }

    /// The engine reached a phase, or a step within it. No steps means that only time can tell.
    pub fn phase(&self, id: &str, step: f64, steps: f64) {
        let piece = self.piece.load(std::sync::atomic::Ordering::Relaxed);
        let own = format!("{id}~{piece}");
        let id = if piece > 0 && self.phases.iter().any(|p| p.id == own) {
            own.as_str()
        } else if piece > 0 && id == "save" {
            // a part is saved and joined later: its saving belongs to finishing it
            return self.phase("decode", 1.0, 0.0);
        } else {
            id
        };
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
    /// Which part of a long clip is being made now.
    pub fn set_piece(&self, n: usize) {
        self.piece.store(n, std::sync::atomic::Ordering::Relaxed);
    }
    /// A short line under the bar about what is happening inside a phase, or none.
    pub fn note(&self, text: Option<&str>) {
        let changed = {
            let mut s = self.core.jobs.lock();
            let Some(j) = s.list.iter_mut().find(|j| j.id == self.id) else { return };
            let new = text.map(String::from);
            let changed = j.note != new;
            j.note = new;
            changed
        };
        if changed {
            let mut l = self.lock();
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
    fn sizes_read_in_a_fitting_unit() {
        assert_eq!(
            (util::size(523_420), util::size(12_400_000), util::size(3_400_000_000), util::size(1)),
            ("524 KB".into(), "12 MB".into(), "3.4 GB".into(), "1 KB".into())
        );
    }
    #[test]
    fn long_clips_are_cut_into_parts_that_cover_every_frame_once() {
        assert_eq!(pieces(2.0), vec![(0, 48, 0)]);
        assert_eq!(pieces(121.0 / 24.0), vec![(0, 121, 0)]);
        assert_eq!(pieces(9.0), vec![(0, 121, 0), (103, 113, 18)]);
        assert_eq!(pieces(10.0), vec![(0, 121, 0), (105, 121, 16), (207, 33, 19)]);
        assert_eq!(pieces(60.0).len(), 14);
        for s in [5.1, 5.5, 7.3, 9.0, 10.0, 24.9, 33.3, 60.0, 61.0] {
            let p = pieces(s);
            let total = (s * 24.0).round() as usize;
            // joined with their shared frames blended, the pieces are exactly as long as the clip
            let kept: usize = p.iter().map(|(_, n, shared)| n - shared).sum();
            assert_eq!(kept, total, "{s} s");
            assert!(p.iter().all(|(start, n, _)| *n <= PIECE && (n - 1) % 4 == 0 && start + n <= total), "{s} s: {p:?}");
            // each piece begins where it shares frames with the one before, and every join has frames to fade over
            let mut at = 0;
            for (k, (start, n, shared)) in p.iter().enumerate() {
                assert_eq!(start + shared, at, "{s} s: {p:?}");
                assert!(k == 0 || (*shared >= OVERLAP && shared < n), "{s} s: {p:?}");
                at = start + n;
            }
        }
        let phases = vec![
            Phase { id: "load".into(), ms: 1, ..Default::default() },
            Phase { id: "read".into(), ms: 1, ..Default::default() },
            Phase { id: "generate".into(), ms: 1, ..Default::default() },
            Phase { id: "decode".into(), ms: 1, ..Default::default() },
            Phase { id: "save".into(), ms: 1, ..Default::default() },
        ];
        let ids: Vec<String> = in_pieces(&phases, 9.0).into_iter().map(|p| p.id).collect();
        assert_eq!(ids, ["load", "read", "generate~1", "decode~1", "generate~2", "decode~2", "join"]);
        assert_eq!(in_pieces(&phases, 3.0).len(), 5, "a short clip keeps its phases");
    }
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
