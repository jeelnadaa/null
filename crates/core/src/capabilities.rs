//! What null can do, and how a wish becomes settings for a model.
use crate::types::{Params, Phase};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::LazyLock;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    Comfy,
    Voice,
    Llama,
}
impl Engine {
    pub const ALL: [Engine; 3] = [Engine::Comfy, Engine::Voice, Engine::Llama];
    pub fn id(self) -> &'static str {
        match self {
            Engine::Comfy => "comfy",
            Engine::Voice => "voice",
            Engine::Llama => "llama",
        }
    }
}

/// One model that can do the job, and how to ask it.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Way {
    pub model: String,
    pub engine: Engine,
    pub workflow: Option<String>,
    /// settings for draft, quality and maximum
    pub settings: Params,
    pub phases: Vec<Phase>,
    #[serde(default)]
    pub maximum_phases: Vec<Phase>,
}
impl Way {
    pub fn phases(&self, quality: &str) -> Vec<Phase> {
        let set = if quality == "maximum" && !self.maximum_phases.is_empty() { &self.maximum_phases } else { &self.phases };
        set.clone()
    }
    pub fn settings(&self, quality: &str) -> Params {
        self.settings.get(quality).and_then(Value::as_object).cloned().unwrap_or_default()
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capability {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub hint: String,
    pub does: String,
    /// the kind of file it starts from
    pub needs: Option<String>,
    pub vram_mb: u64,
    /// best first
    pub ways: Vec<Way>,
}

pub static CAPABILITIES: LazyLock<Vec<Capability>> =
    LazyLock::new(|| serde_json::from_str(include_str!("../../../registry/capabilities.json")).expect("capabilities.json is valid"));

pub fn capability(id: &str) -> Option<&'static Capability> {
    CAPABILITIES.iter().find(|c| c.id == id)
}

/// Width and height from the words people use. Sides are multiples of 16, which every image model accepts.
pub fn shape(prompt: &str, pixels: u64) -> (u64, u64) {
    let p = prompt.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| p.contains(w));
    let ratio = if has(&["16:9", "widescreen", "wallpaper", "banner"]) {
        16.0 / 9.0
    } else if has(&["9:16", "phone wallpaper", "vertical", "story format"]) {
        9.0 / 16.0
    } else if has(&["3:2", "landscape format", "wide shot", "wide format"]) {
        1.5
    } else if has(&["2:3", "portrait format", "poster", "book cover"]) {
        2.0 / 3.0
    } else {
        1.0
    };
    let side = |v: f64| ((v / 16.0).round() as u64 * 16).max(256);
    let w = (pixels as f64 * ratio).sqrt();
    (side(w), side(w / ratio))
}

/// A length in seconds, if the words name one: "30 seconds", "2 min".
pub fn length(prompt: &str) -> Option<u64> {
    let p = prompt.to_lowercase().replace(['-', ','], " ");
    let words: Vec<&str> = p.split_whitespace().collect();
    let count = |w: &str| w.parse::<u64>().ok().filter(|n| *n > 0);
    words.windows(2).find_map(|w| {
        let n = count(w[0])?;
        if w[1].starts_with("sec") || w[1] == "s" {
            Some(n)
        } else if w[1].starts_with("min") {
            Some(n * 60)
        } else {
            None
        }
    })
}

/// Settings for one job: the quality level first, then whatever was asked for explicitly.
pub fn settle(cap: &Capability, way: &Way, quality: &str, prompt: &str, seed: u64, asked: &Params) -> Params {
    let mut p = way.settings(quality);
    if let Some(px) = p.remove("pixels").and_then(|v| v.as_u64()) {
        let (w, h) = shape(prompt, px);
        p.insert("width".into(), json!(w));
        p.insert("height".into(), json!(h));
    }
    if (cap.id == "audio.music" || cap.id == "audio.effects")
        && let Some(s) = length(prompt)
    {
        p.insert("seconds".into(), json!(s.clamp(1, if cap.id == "audio.music" { 180 } else { 30 })));
    }
    let mut prompt = prompt;
    if cap.id == "audio.music"
        && let Some(at) = prompt.to_lowercase().find("lyrics:").filter(|at| prompt.is_char_boundary(*at))
    {
        p.insert("lyrics".into(), json!(prompt[at + 7..].trim()));
        prompt = prompt[..at].trim();
    }
    if cap.kind != "language" {
        p.insert("prompt".into(), json!(prompt));
    }
    p.insert("seed".into(), json!(seed));
    for (k, v) in asked.iter().filter(|(k, _)| !k.starts_with('_')) {
        p.insert(k.clone(), v.clone());
    }
    p
}

/// Refuses settings that would crash an engine or never finish.
pub fn check(p: &Params) -> Result<(), String> {
    let limits: [(&str, f64, f64); 8] = [
        ("width", 256.0, 2048.0),
        ("height", 256.0, 2048.0),
        ("steps", 1.0, 60.0),
        ("frames", 5.0, 121.0),
        ("seconds", 1.0, 180.0),
        ("triangles", 1000.0, 1_000_000.0),
        ("texture", 256.0, 4096.0),
        ("times", 2.0, 4.0),
    ];
    for (k, low, high) in limits {
        if let Some(v) = p.get(k) {
            let n = v.as_f64().ok_or_else(|| format!("{k} must be a number."))?;
            if n < low || n > high {
                return Err(format!("{k} must be between {low} and {high}."));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::registry::{REGISTRY, WORKFLOWS};

    #[test]
    fn every_way_leads_to_a_model_and_a_workflow() {
        for c in CAPABILITIES.iter() {
            assert!(!c.ways.is_empty());
            for w in &c.ways {
                assert!(REGISTRY.model(&w.model).is_some(), "{} names {}", c.id, w.model);
                assert_eq!(w.workflow.is_some(), w.engine == Engine::Comfy);
                for q in ["draft", "quality", "maximum"] {
                    let name = w.settings(q).get("_workflow").and_then(|v| v.as_str().map(String::from)).or(w.workflow.clone());
                    if let Some(f) = name.map(|n| WORKFLOWS.get(&n).unwrap_or_else(|| panic!("no workflow {n}"))) {
                        for p in w.phases(q) {
                            assert!(f.stages.iter().any(|s| s.id == p.id), "{} has no stage {}", f.id, p.id);
                        }
                        for k in w.settings(q).keys().filter(|k| !k.starts_with('_') && *k != "pixels") {
                            assert!(f.params.contains_key(k), "{} has no setting {k}", f.id);
                        }
                    }
                    check(&settle(c, w, q, "a chair", 1, &Params::new())).unwrap();
                }
            }
        }
    }
    #[test]
    fn words_choose_the_shape() {
        assert_eq!(shape("a chair", 1 << 20), (1024, 1024));
        let (w, h) = shape("harbour, 16:9", 1 << 20);
        assert!(w > h && w % 16 == 0 && h % 16 == 0 && (w * h) as f64 / f64::from(1 << 20) < 1.05);
    }
    #[test]
    fn music_takes_its_length_and_lyrics_from_the_words() {
        assert_eq!((length("a 30-second loop"), length("rain, 2 minutes"), length("5 birds sing")), (Some(30), Some(120), None));
        let c = capability("audio.music").unwrap();
        let p = settle(c, &c.ways[0], "quality", "slow waltz, 20 seconds\nLyrics: Round we go", 1, &Params::new());
        assert_eq!((p["seconds"].as_u64(), p["lyrics"].as_str(), p["prompt"].as_str()), (Some(20), Some("Round we go"), Some("slow waltz, 20 seconds")));
    }
    #[test]
    fn asked_settings_win_but_stay_sane() {
        let c = capability("image.generate").unwrap();
        let asked = json!({"width": 512, "_workflow": "x"}).as_object().unwrap().clone();
        let p = settle(c, &c.ways[0], "quality", "", 7, &asked);
        assert_eq!((p["width"].as_u64(), p["seed"].as_u64(), p.get("_workflow")), (Some(512), Some(7), None));
        assert!(check(json!({"steps": 5000}).as_object().unwrap()).is_err());
        assert!(check(json!({"steps": "many"}).as_object().unwrap()).is_err());
    }
}
