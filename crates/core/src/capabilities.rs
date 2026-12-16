//! What null can do, and how a wish becomes settings for a model. The data is in registry/capabilities.json,
//! which tools/registry/capabilities.py writes. The window and the language model read the same file.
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

/// One setting that a person may change.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Param {
    pub id: String,
    pub label: String,
    /// choice, number, text, toggle, seed, mask (a painted area) or recording (a sound from the library)
    pub kind: String,
    /// for a choice: value, label, does, and `needs`, a model to download first when it is chosen
    #[serde(default)]
    pub options: Vec<Value>,
    #[serde(default)]
    pub default: Value,
    #[serde(default)]
    pub min: Option<f64>,
    #[serde(default)]
    pub max: Option<f64>,
    #[serde(default)]
    pub step: Option<f64>,
    #[serde(default)]
    pub unit: String,
    /// what it does, in a sentence for people and agents
    #[serde(default)]
    pub help: String,
}

/// One model that can do the job, and how to ask it.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Way {
    pub model: String,
    pub engine: Engine,
    /// when to choose this model, in a sentence
    pub does: String,
    pub workflow: Option<String>,
    /// settings for draft, quality and maximum
    pub settings: Params,
    #[serde(default)]
    pub params: Vec<Param>,
    pub phases: Vec<Phase>,
    #[serde(default)]
    pub maximum_phases: Vec<Phase>,
    /// the quick choice in Draft quality
    #[serde(default)]
    pub draft: bool,
    /// other models the job needs
    #[serde(default)]
    pub also: Vec<String>,
    /// the engine must be at least this version
    #[serde(default)]
    pub engine_version: Option<String>,
    /// settings it cannot do without, such as a recording to take a voice from
    #[serde(default)]
    pub required: Vec<String>,
}
impl Way {
    pub fn phases(&self, quality: &str) -> Vec<Phase> {
        let set = if quality == "maximum" && !self.maximum_phases.is_empty() { &self.maximum_phases } else { &self.phases };
        set.clone()
    }
    pub fn settings(&self, quality: &str) -> Params {
        self.settings.get(quality).and_then(Value::as_object).cloned().unwrap_or_default()
    }
    pub fn models(&self) -> impl Iterator<Item = &str> {
        std::iter::once(self.model.as_str()).chain(self.also.iter().map(String::as_str))
    }
    /// Models that the chosen settings need as well, such as a voice that is its own download.
    pub fn chosen_models(&self, settings: &Params) -> Vec<String> {
        self.params
            .iter()
            .filter(|p| p.kind == "choice")
            .filter_map(|p| {
                let v = settings.get(&p.id).unwrap_or(&p.default);
                let v = v.as_str().map(String::from).unwrap_or_else(|| v.to_string());
                p.options.iter().find(|o| o["value"] == json!(v))?["needs"].as_str().map(String::from)
            })
            .collect()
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
    /// the kind of thing it starts from: image, video, audio, 3d or text
    pub needs: Option<String>,
    pub vram_mb: u64,
    /// changes something that exists, and keeps the rest
    #[serde(default)]
    pub revises: bool,
    /// best first
    pub ways: Vec<Way>,
}

#[derive(Deserialize)]
struct File {
    tags: Value,
    capabilities: Vec<Capability>,
}
static FILE: LazyLock<File> = LazyLock::new(|| serde_json::from_str(include_str!("../../../registry/capabilities.json")).expect("capabilities.json is valid"));
pub static CAPABILITIES: LazyLock<&'static [Capability]> = LazyLock::new(|| &FILE.capabilities);
/// The sounds and moods that Chatterbox understands in text, such as [laugh].
pub fn speech_tags() -> &'static Value {
    &FILE.tags
}

pub fn capability(id: &str) -> Option<&'static Capability> {
    CAPABILITIES.iter().find(|c| c.id == id)
}

const SHAPES: [(&str, f64); 5] = [("square", 1.0), ("portrait", 2.0 / 3.0), ("landscape", 1.5), ("wide", 16.0 / 9.0), ("tall", 9.0 / 16.0)];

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
    sides(pixels, ratio)
}
fn sides(pixels: u64, ratio: f64) -> (u64, u64) {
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

/// Settings for one job: the quality level, then what the words say, then what was chosen explicitly.
/// Only the settings the model lists are taken, so nothing else can reach an engine.
pub fn settle(cap: &Capability, way: &Way, quality: &str, prompt: &str, seed: u64, asked: &Params) -> Result<Params, String> {
    let mut p = way.settings(quality);
    p.remove("_workflow");
    for (k, v) in asked {
        let Some(param) = way.params.iter().find(|x| x.id == *k) else { continue };
        if v.is_null() || v.as_str().is_some_and(str::is_empty) {
            continue; // empty means "as usual"
        }
        p.insert(k.clone(), take(param, v)?);
    }
    let pixels = p.remove("pixels").and_then(|v| v.as_u64());
    let chosen = p.remove("shape").and_then(|s| SHAPES.iter().find(|x| s == x.0).map(|x| x.1));
    if let Some(px) = pixels {
        let (w, h) = match chosen {
            Some(ratio) => sides(px, ratio),
            None => shape(prompt, px),
        };
        p.insert("width".into(), json!(w));
        p.insert("height".into(), json!(h));
    }
    // the size of a clip is chosen by name
    if let Some(size) = p.remove("size") {
        let (w, h) = if size == "704" { (1280, 704) } else { (832, 480) };
        p.insert("width".into(), json!(w));
        p.insert("height".into(), json!(h));
    }
    let sound = ["audio.music", "audio.song", "audio.effects"].contains(&cap.id.as_str());
    if sound
        && !asked.contains_key("seconds")
        && let Some(s) = length(prompt)
    {
        p.insert("seconds".into(), json!(s.clamp(1, if cap.id == "audio.effects" { 30 } else { 180 })));
    }
    let mut prompt = prompt;
    if cap.id == "audio.song"
        && let Some(at) = prompt.to_lowercase().find("lyrics:").filter(|at| prompt.is_char_boundary(*at))
    {
        p.insert("lyrics".into(), json!(prompt[at + 7..].trim()));
        prompt = prompt[..at].trim();
    }
    if cap.id == "audio.music" {
        p.insert("lyrics".into(), json!("[Instrumental]"));
    }
    if cap.kind != "language" {
        p.insert("prompt".into(), json!(prompt));
    }
    p.insert("seed".into(), json!(seed));
    Ok(p)
}

/// One chosen value, checked against what the model accepts.
fn take(param: &Param, v: &Value) -> Result<Value, String> {
    match param.kind.as_str() {
        "choice" => {
            let s = v.as_str().map(String::from).unwrap_or_else(|| v.to_string());
            if !param.options.iter().any(|o| o["value"] == json!(s)) {
                return Err(format!("{} cannot be “{s}”.", param.label));
            }
            // numbers that are offered as choices travel as numbers
            Ok(s.parse::<f64>()
                .ok()
                .filter(|_| !["key", "voice", "language", "task", "shape", "size"].contains(&param.id.as_str()))
                .map(|n| json!(n))
                .unwrap_or(json!(s)))
        }
        "number" => {
            let n = v.as_f64().or_else(|| v.as_str()?.parse().ok()).ok_or_else(|| format!("{} must be a number.", param.label))?;
            if param.min.is_some_and(|m| n < m) || param.max.is_some_and(|m| n > m) {
                return Err(format!("{} must be between {} and {}.", param.label, param.min.unwrap_or(0.0), param.max.unwrap_or(0.0)));
            }
            Ok(if n.fract() == 0.0 { json!(n as i64) } else { json!(n) })
        }
        "seed" => v.as_u64().or_else(|| v.as_str()?.trim().parse().ok()).map(|n| json!(n)).ok_or_else(|| "The seed must be a whole number.".into()),
        "toggle" => v.as_bool().map(|b| json!(b)).ok_or_else(|| format!("{} is on or off.", param.label)),
        // the id of a painted area or of a library file; the job checks that it exists
        "mask" | "recording" => v
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'))
            .map(|s| json!(s))
            .ok_or_else(|| format!("{} is not a file null knows.", param.label)),
        _ => Ok(json!(v.as_str().unwrap_or_default().chars().take(4000).collect::<String>())),
    }
}

/// Refuses settings that would crash an engine or never finish.
pub fn check(p: &Params) -> Result<(), String> {
    let limits: [(&str, f64, f64); 8] = [
        ("width", 256.0, 2048.0),
        ("height", 256.0, 2048.0),
        ("steps", 1.0, 80.0),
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

/// What null can do, in words for the language model, so it can answer "which model should I use?" truthfully.
pub fn guide(ready: impl Fn(&str) -> bool) -> String {
    let mut s = String::new();
    for c in CAPABILITIES.iter() {
        s += &format!("\n- {} ({}): {}", c.label, c.kind, c.does);
        for w in &c.ways {
            let name = crate::registry::REGISTRY.model(&w.model).map(|m| m.name.as_str()).unwrap_or(&w.model);
            s += &format!("\n  - {name}{}: {}", if ready(&w.model) { "" } else { " (not downloaded yet)" }, w.does);
        }
    }
    s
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
                for m in w.models() {
                    assert!(REGISTRY.model(m).is_some(), "{} names {m}", c.id);
                }
                assert_eq!(w.workflow.is_some(), w.engine == Engine::Comfy, "{}", c.id);
                for q in ["draft", "quality", "maximum"] {
                    let name = w.settings(q).get("_workflow").and_then(|v| v.as_str().map(String::from)).or(w.workflow.clone());
                    if let Some(f) = name.map(|n| WORKFLOWS.get(&n).unwrap_or_else(|| panic!("no workflow {n}"))) {
                        for p in w.phases(q) {
                            assert!(f.stages.iter().any(|s| s.id == p.id) || p.id == "lyrics", "{} has no stage {}", f.id, p.id);
                        }
                        let filled = settle(c, w, q, "a chair", 1, &Params::new()).unwrap();
                        for k in filled.keys().filter(|k| !["prompt", "seed", "keep", "change"].contains(&k.as_str())) {
                            assert!(f.params.contains_key(k), "{} has no setting {k}", f.id);
                        }
                        for p in &w.params {
                            // the core itself uses these: the painted area after the edit, and the part of a recording in its own workflow
                            if p.id == "start" || p.id == "end" {
                                let part = WORKFLOWS.get(&format!("{}.part", f.id)).unwrap_or_else(|| panic!("{} has no .part workflow", f.id));
                                assert!(part.params.contains_key(&p.id), "{} cannot take {}", part.id, p.id);
                                continue;
                            }
                            assert!(f.params.contains_key(&p.id) || ["shape", "size", "keep", "mask"].contains(&p.id.as_str()), "{} cannot take {}", f.id, p.id);
                        }
                    }
                    check(&settle(c, w, q, "a chair", 1, &Params::new()).unwrap()).unwrap();
                }
            }
        }
    }
    #[test]
    fn words_choose_the_shape_unless_a_shape_is_chosen() {
        assert_eq!(shape("a chair", 1 << 20), (1024, 1024));
        let (w, h) = shape("harbour, 16:9", 1 << 20);
        assert!(w > h && w % 16 == 0 && h % 16 == 0);
        let c = capability("image.generate").unwrap();
        let p = settle(c, &c.ways[0], "quality", "harbour, 16:9", 7, json!({"shape": "tall"}).as_object().unwrap()).unwrap();
        assert!(p["height"].as_u64() > p["width"].as_u64());
    }
    #[test]
    fn only_listed_settings_pass_and_they_are_checked() {
        let c = capability("image.generate").unwrap();
        let asked = json!({"steps": 6, "_workflow": "x", "filename_prefix": "../../evil", "seed": "42"}).as_object().unwrap().clone();
        let p = settle(c, &c.ways[0], "quality", "", 7, &asked).unwrap();
        assert_eq!((p["steps"].as_u64(), p.get("filename_prefix"), p["seed"].as_u64()), (Some(6), None, Some(7)), "the seed of the job wins over a text seed");
        assert!(settle(c, &c.ways[0], "quality", "", 7, json!({"steps": 500}).as_object().unwrap()).is_err());
        let speak = capability("audio.speak").unwrap();
        assert!(settle(speak, &speak.ways[0], "quality", "hi", 1, json!({"voice": "nobody"}).as_object().unwrap()).is_err());
        assert_eq!(settle(speak, &speak.ways[0], "quality", "hi", 1, json!({"voice": "serena"}).as_object().unwrap()).unwrap()["voice"], "serena");
    }
    #[test]
    fn songs_sing_and_music_does_not() {
        let song = capability("audio.song").unwrap();
        let p = settle(song, &song.ways[0], "quality", "slow waltz, 20 seconds\nLyrics: Round we go", 1, &Params::new()).unwrap();
        assert_eq!((p["seconds"].as_u64(), p["lyrics"].as_str(), p["prompt"].as_str()), (Some(20), Some("Round we go"), Some("slow waltz, 20 seconds")));
        let music = capability("audio.music").unwrap();
        assert_eq!(settle(music, &music.ways[0], "quality", "calm", 1, &Params::new()).unwrap()["lyrics"], "[Instrumental]");
        assert_eq!((length("a 30-second loop"), length("rain, 2 minutes"), length("5 birds sing")), (Some(30), Some(120), None));
    }
    #[test]
    fn the_guide_names_every_model() {
        let g = guide(|_| true);
        assert!(g.contains("FLUX 3") && g.contains("Kokoro") && g.contains("Make a song"));
    }
}
