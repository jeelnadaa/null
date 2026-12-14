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
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Pipeline {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub what: String,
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

fn examples() -> Vec<Pipeline> {
    let p = |id: &str, name: &str, what: &str, steps: &[(&str, bool)]| Pipeline {
        id: id.into(),
        name: name.into(),
        what: what.into(),
        steps: steps.iter().enumerate().map(|(i, (cap, ask))| Step { id: i as u32 + 1, cap: cap.to_string(), ask: *ask }).collect(),
    };
    vec![
        p("asset", "Idea to 3D asset", "Words become a picture, then a model", &[("image.generate", true), ("image.cutout", false), ("3d.create", false)]),
        p("clip", "Picture to finished clip", "A still becomes smooth video", &[("image.generate", true), ("video.animate", false), ("video.interpolate", false)]),
        p("story", "Illustrated narration", "A picture, a voice and a sound", &[("image.generate", true), ("audio.speak", false), ("audio.effects", false)]),
    ]
}

/// Every step must have something to work on.
pub fn check(steps: &[Step]) -> Result<()> {
    if steps.is_empty() || steps.len() > 12 {
        bail!("A pipeline has between 1 and 12 steps.");
    }
    for (i, s) in steps.iter().enumerate() {
        let c = capability(&s.cap).ok_or_else(|| anyhow!("null cannot do “{}”.", s.cap))?;
        if let Some(n) = &c.needs
            && !steps[..i].iter().any(|x| capability(&x.cap).is_some_and(|c| c.kind == *n))
        {
            bail!("“{}” has nothing to work on. Add a step before it that makes a {n}.", c.label);
        }
        if c.id == "language.chat" || c.id == "audio.transcribe" {
            bail!("“{}” gives text, so it cannot be a step yet.", c.label);
        }
    }
    Ok(())
}

impl Core {
    pub fn saved_pipelines(&self) -> Result<Vec<Pipeline>> {
        if self.db.kv("pipelines.seeded").is_none() {
            for (n, p) in examples().iter().enumerate() {
                self.db.put("pipelines", &p.id, 100 - n as i64, p)?;
            }
            self.db.set_kv("pipelines.seeded", &json!(true))?;
        }
        self.db.list("pipelines")
    }
    pub fn save_pipeline(&self, p: &Pipeline) -> Result<()> {
        self.db.put("pipelines", &p.id, util::now(), p)?;
        self.emit("pipeline", json!(p));
        Ok(())
    }

    pub fn run_pipeline(self: &Arc<Self>, id: &str, prompt: &str, project: &str, agent: Option<(String, String)>) -> Result<Going> {
        let p = self.saved_pipelines()?.into_iter().find(|p| p.id == id).ok_or_else(|| anyhow!("There is no pipeline {id}."))?;
        check(&p.steps)?;
        let g = Going {
            id: util::id("run"),
            pipe: p.id,
            name: p.name,
            i: 0,
            job: None,
            results: BTreeMap::new(),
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
        let source = c
            .needs
            .as_ref()
            .and_then(|n| g.steps[..g.i].iter().rev().filter(|x| capability(&x.cap).is_some_and(|c| c.kind == *n)).find_map(|x| g.results.get(&x.id).cloned()));
        let ask = Ask {
            capability: s.cap.clone(),
            prompt: g.prompt.clone(),
            source,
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
        let (JobState::Done, Some(made)) = (job.state, &job.result) else {
            self.update(&g.id, |g| g.state = "stopped");
            return;
        };
        let (last, hold) = (g.i + 1 >= g.steps.len(), g.steps[g.i].ask);
        self.update(&g.id, |g| {
            g.results.insert(g.steps[g.i].id, made.clone());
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
            check(&p.steps).unwrap();
        }
        let s = |cap: &str| Step { id: 1, cap: cap.into(), ask: false };
        assert!(check(&[s("3d.create"), s("image.generate")]).is_err());
        assert!(check(&[]).is_err() && check(&[s("nothing")]).is_err());
    }
}
