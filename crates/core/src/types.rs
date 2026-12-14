//! The shapes that travel between the core, the window and other projects. The window's `types.ts` mirrors them.
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub type Params = Map<String, Value>;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Phase {
    pub id: String,
    pub label: String,
    /// how long it usually takes on this computer
    pub ms: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub steps: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    /// exact, estimated or staged
    pub bar: String,
    /// shares of each pass, for phases that count to the end more than once
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub passes: Vec<f64>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum JobState {
    #[default]
    Queued,
    Running,
    Done,
    Failed,
    Cancelled,
}
impl JobState {
    pub fn ended(self) -> bool {
        !matches!(self, Self::Queued | Self::Running)
    }
    pub fn name(self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::Running => "running",
            Self::Done => "done",
            Self::Failed => "failed",
            Self::Cancelled => "cancelled",
        }
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Job {
    pub id: String,
    pub capability: String,
    pub kind: String,
    pub title: String,
    pub prompt: String,
    pub model: String,
    pub model_id: String,
    pub project: String,
    /// the name of the agent or program that asked, if it was not you
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent_id: Option<String>,
    pub quality: String,
    pub seed: u64,
    pub state: JobState,
    pub phases: Vec<Phase>,
    pub phase: usize,
    pub step: f64,
    pub phase_frac: f64,
    pub overall: f64,
    pub created_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<i64>,
    pub eta_ms: i64,
    pub vram_mb: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message_id: Option<String>,
    /// written text, for language and transcription
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// more than text: segments with times, for example
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<Value>,
    /// what is happening, when the phase name does not say it
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// what must be downloaded or installed first
    #[serde(skip_serializing_if = "Option::is_none")]
    pub waiting: Option<String>,
    /// counts up with every live picture
    pub preview: u32,
    pub params: Params,
}

/// What to make. The window, other projects and agents all ask in this shape.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Ask {
    pub capability: String,
    pub prompt: String,
    pub quality: Option<String>,
    pub source: Option<String>,
    pub project: Option<String>,
    pub title: Option<String>,
    pub model: Option<String>,
    pub seed: Option<u64>,
    pub params: Params,
    pub message_id: Option<String>,
    /// only use models whose licence allows commercial work
    pub commercial: Option<bool>,
    /// the person agreed to download what is missing; the job then starts by itself
    pub fetch: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Asset {
    pub id: String,
    pub kind: String,
    pub name: String,
    /// content hash and extension: the file's name in the asset folder
    pub file: String,
    pub mime: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumb: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seconds: Option<f64>,
    pub prompt: String,
    pub model: String,
    pub seed: u64,
    pub ms: i64,
    pub project: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent: Option<String>,
    pub created_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub how: Option<String>,
    pub licence: String,
    pub favourite: bool,
    pub tags: Vec<String>,
    pub bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub peaks: Option<Vec<f32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deleted_at: Option<i64>,
    /// everything needed to make it again
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recipe: Option<Value>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub commercial: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Thread {
    pub id: String,
    pub title: String,
    pub project: String,
    pub at: i64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Message {
    pub id: String,
    pub thread: String,
    pub who: String,
    pub text: String,
    pub at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attach: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub job_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_id: Option<String>,
}

/// One measured job. Never holds prompts or file names.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Run {
    pub at: i64,
    pub job: String,
    pub kind: String,
    pub capability: String,
    pub model: String,
    pub project: String,
    pub source: String,
    pub quality: String,
    pub size: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cause: Option<String>,
    /// seconds
    pub total: f64,
    pub wait: f64,
    pub load: f64,
    pub work: f64,
    pub save: f64,
    /// gigabytes, at the highest point
    pub vram: f64,
    pub ram: f64,
    pub wh: f64,
    pub from: String,
    /// milliseconds per phase, which later jobs use as their estimate
    pub phases: Vec<(String, i64)>,
    pub result: Option<String>,
}
