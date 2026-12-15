//! Models and workflows are data. They are built into the app, so it works before anything is downloaded.
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    collections::{BTreeMap, HashMap},
    sync::LazyLock,
};

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct File {
    pub url: String,
    pub size: u64,
    pub sha256: Option<String>,
    #[serde(rename = "gitSha1")]
    pub git_sha1: Option<String>,
    pub repo: Option<String>,
    pub path: String,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    pub id: String,
    pub name: String,
    pub variant: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub tier: String,
    pub fit: String,
    pub licence: String,
    pub licence_name: String,
    pub does: String,
    pub note: Option<String>,
    pub gated: Option<String>,
    pub source: String,
    pub files: Vec<String>,
    pub size: u64,
    /// a part of another model, such as one voice, that is downloaded when it is chosen and not listed alone
    #[serde(default)]
    pub hidden: bool,
}
#[derive(Deserialize)]
pub struct Registry {
    pub files: BTreeMap<String, File>,
    pub models: Vec<Model>,
}
impl Registry {
    pub fn model(&self, id: &str) -> Option<&Model> {
        self.models.iter().find(|m| m.id == id)
    }
}
pub static REGISTRY: LazyLock<Registry> = LazyLock::new(|| serde_json::from_str(include_str!("../../../registry/models.json")).expect("models.json is valid"));

#[derive(Debug, Clone, Deserialize)]
pub struct Stage {
    pub id: String,
    pub label: String,
    pub unit: Option<String>,
    pub nodes: Vec<String>,
}
#[derive(Debug, Clone, Deserialize)]
pub struct Output {
    pub node: String,
    pub kind: String,
}
#[derive(Debug, Clone, Deserialize)]
pub struct Workflow {
    pub id: String,
    pub model: String,
    pub params: Map<String, Value>,
    pub stages: Vec<Stage>,
    pub output: Output,
    pub graph: Value,
}

macro_rules! workflows { ($($f:literal),* $(,)?) => { [$(include_str!(concat!("../../../registry/workflows/", $f, ".json"))),*] } }
pub static WORKFLOWS: LazyLock<HashMap<String, Workflow>> = LazyLock::new(|| {
    workflows![
        "3d.create@trellis-2",
        "3d.create@trellis-2.maximum",
        "3d.revise@trellis-2",
        "audio.effects@stable-audio-3-sfx",
        "audio.music@ace-step-1.5",
        "audio.revise@ace-step-1.5",
        "audio.revise@ace-step-1.5.part",
        "audio.revise@stable-audio-3-sfx",
        "audio.revise@stable-audio-3-sfx.part",
        "image.cutout@birefnet-v2",
        "image.edit@flux-2-klein-4b",
        "image.edit@flux-3-klein",
        "image.generate@flux-3-klein",
        "image.generate@z-image-turbo",
        "image.upscale@real-esrgan",
        "video.animate@wan-2.2-5b",
        "video.generate@wan-2.2-5b",
        "video.interpolate@rife",
        "video.revise@wan-2.2-5b",
    ]
    .iter()
    .map(|s| {
        let w: Workflow = serde_json::from_str(s).expect("workflow is valid");
        (w.id.clone(), w)
    })
    .collect()
});

impl Workflow {
    /// Replaces "$name" with the given parameters. Types are kept, so a number stays a number.
    pub fn fill(&self, given: &Map<String, Value>) -> Value {
        fn go(v: &Value, p: &Map<String, Value>, d: &Map<String, Value>) -> Value {
            match v {
                Value::String(s) if s.starts_with('$') => p.get(&s[1..]).or_else(|| d.get(&s[1..])).cloned().unwrap_or(Value::Null),
                Value::Array(a) => Value::Array(a.iter().map(|x| go(x, p, d)).collect()),
                Value::Object(o) => Value::Object(o.iter().map(|(k, x)| (k.clone(), go(x, p, d))).collect()),
                _ => v.clone(),
            }
        }
        go(&self.graph, given, &self.params)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_workflow_uses_known_models_files_and_nodes() {
        for w in WORKFLOWS.values() {
            let m = REGISTRY.model(&w.model).unwrap_or_else(|| panic!("{} names an unknown model", w.id));
            let g = w.graph.as_object().unwrap();
            for s in &w.stages {
                for n in &s.nodes {
                    assert!(g.contains_key(n), "{}: stage {} has no node {n}", w.id, s.id);
                }
            }
            assert!(g.contains_key(&w.output.node));
            let text = w.graph.to_string();
            for f in m.files.iter().filter(|f| f.contains("diffusion_models/") || f.contains("checkpoints/")) {
                assert!(text.contains(f.rsplit('/').next().unwrap()), "{} does not use {f}", w.id);
            }
            let filled = w.fill(&serde_json::from_value(serde_json::json!({"prompt": "a", "job": "j", "image": "i.png", "video": "v.mp4"})).unwrap());
            assert!(!filled.to_string().contains("\"$"), "{} leaves a parameter unfilled", w.id);
        }
    }
    #[test]
    fn every_workflow_file_is_built_in() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../registry/workflows");
        let files: Vec<String> = std::fs::read_dir(dir).unwrap().flatten().filter_map(|f| f.file_name().to_str()?.strip_suffix(".json").map(String::from)).collect();
        for f in &files {
            assert!(WORKFLOWS.contains_key(f), "{f} is in registry/workflows but not in the list above");
        }
        assert_eq!(files.len(), WORKFLOWS.len());
    }
    #[test]
    fn every_chosen_extra_is_a_known_model() {
        for c in crate::capabilities::CAPABILITIES.iter() {
            for w in &c.ways {
                for p in &w.params {
                    for o in &p.options {
                        if let Some(m) = o["needs"].as_str() {
                            assert!(REGISTRY.model(m).is_some_and(|m| m.hidden), "{} {} needs unknown model {m}", c.id, w.model);
                        }
                    }
                }
            }
        }
    }
    #[test]
    fn registry_files_are_complete() {
        for m in &REGISTRY.models {
            for f in &m.files {
                assert!(REGISTRY.files.contains_key(f), "{} needs {f}", m.id);
            }
        }
    }
}
