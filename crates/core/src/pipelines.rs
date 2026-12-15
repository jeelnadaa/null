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
    sync::{Arc, Mutex},
};

#[derive(Clone, Debug, Serialize, Deserialize)]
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
        steps: steps.iter().enumerate().map(|(i, (cap, ask, words))| Step { id: i as u32 + 1, cap: cap.to_string(), ask: *ask, prompt: words.to_string() }).collect(),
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
        let wrote = steps[..i].iter().any(|x| writes(&x.cap));
        if (s.prompt.contains("{text}") || c.needs.as_deref() == Some("text")) && !wrote {
            bail!("“{}” uses written text, so a step before it must write some.", c.label);
        }
    }
    Ok(())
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
        self.db.put("pipelines", &p.id, util::now(), p)?;
        self.emit("pipeline", json!(p));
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
        let mut params = crate::types::Params::new();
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
    fn examples_are_valid_and_broken_ones_are_refused() {
        for p in examples() {
            check(&p.steps, p.from.as_deref()).unwrap_or_else(|e| panic!("{}: {e}", p.name));
        }
        let s = |cap: &str| Step { id: 1, cap: cap.into(), ask: false, prompt: String::new() };
        assert!(check(&[s("3d.create"), s("image.generate")], None).is_err());
        assert!(check(&[s("3d.create")], Some("audio")).is_err(), "3D needs a picture, not a recording");
        assert!(check(&[s("image.cutout")], Some("image")).is_ok(), "a run can start from a picture");
        assert!(check(&[Step { prompt: "{text}".into(), ..s("audio.speak") }], None).is_err(), "nothing wrote text yet");
        assert!(check(&[], None).is_err() && check(&[s("nothing")], None).is_err());
    }
}
