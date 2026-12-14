//! Connections from other programs: agents over MCP, and your own projects over the API.
//! Each has its own key, project, rules, folders and limits. "Ask" means that you decide, and silence means no.
use crate::{Core, types::Run, util};
use anyhow::{Result, anyhow};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap},
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tokio::sync::oneshot;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Rule {
    Allow,
    Ask,
    Never,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Agent {
    pub id: String,
    pub name: String,
    pub project: String,
    /// only the hash is kept, so the key is shown once
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key_hash: Option<String>,
    pub rules: BTreeMap<String, Rule>,
    pub folders: Vec<PathBuf>,
    /// websites that may use this key from a browser
    #[serde(default)]
    pub origins: Vec<String>,
    pub jobs: u32,
    pub minutes: u32,
    pub gb: u32,
    pub created_at: i64,
    #[serde(default)]
    pub seen_at: Option<i64>,
    #[serde(default)]
    pub off: bool,
}

/// What an agent may be allowed to do, with the rule it starts with.
pub const RULES: &[(&str, Rule)] = &[
    ("list_capabilities", Rule::Allow),
    ("create", Rule::Allow),
    ("jobs", Rule::Allow),
    ("pipelines", Rule::Allow),
    ("library", Rule::Allow),
    ("stats", Rule::Allow),
    ("import_asset", Rule::Ask),
    ("export_asset", Rule::Ask),
    ("delete_asset", Rule::Ask),
    ("request_model", Rule::Ask),
];

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Approval {
    pub id: String,
    pub agent: String,
    pub agent_id: String,
    pub tool: String,
    pub summary: String,
    pub detail: String,
    pub at: i64,
}
/// Questions that wait for an answer.
#[derive(Default)]
pub struct Desk(Mutex<HashMap<String, (Approval, oneshot::Sender<bool>)>>);

impl Desk {
    pub fn open(&self) -> Vec<Approval> {
        let mut all: Vec<Approval> = self.lock().values().map(|v| v.0.clone()).collect();
        all.sort_by_key(|a| a.at);
        all
    }
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, (Approval, oneshot::Sender<bool>)>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

pub fn hash(key: &str) -> String {
    Sha256::digest(key.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}
/// A name that is safe in commands and addresses.
pub fn tidy(name: &str) -> String {
    let s: String = name.trim().to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let s = s.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-");
    s.chars().take(40).collect()
}

/// The real place of a path, with links and `..` resolved, even if the last part does not exist yet.
pub fn settle(p: &Path) -> Result<PathBuf> {
    if !p.is_absolute() {
        return Err(anyhow!("Use a full path, such as {}.", if cfg!(windows) { "D:\\Projects\\game\\assets" } else { "/home/me/game/assets" }));
    }
    p.canonicalize().map_err(|_| anyhow!("{} does not exist.", p.display()))
}
/// Paths as people write them, without the prefix Windows adds.
pub fn plain(p: &Path) -> String {
    let s = p.to_string_lossy();
    let s = s.trim_start_matches(r"\\?\");
    if cfg!(windows) { s.replace('/', r"\") } else { s.to_string() }
}

impl Core {
    pub fn agents(&self) -> Result<Vec<Agent>> {
        self.db.list("agents")
    }
    /// Makes a connection. `key` is for programs that connect over HTTP.
    pub fn connect(&self, name: &str, project: Option<&str>, key: Option<&str>) -> Result<Agent> {
        let id = tidy(name);
        if id.is_empty() {
            return Err(anyhow!("Give the agent a name with letters or numbers."));
        }
        if let Some(mut a) = self.db.get::<Agent>("agents", &id)? {
            if let Some(k) = key {
                a.key_hash = Some(hash(k));
                self.save_agent(&a)?;
            }
            return Ok(a);
        }
        let a = Agent {
            name: if name.trim() == id { nice(&id) } else { name.trim().chars().take(40).collect() },
            project: project.map(String::from).or_else(|| self.db.kv("project")?.as_str().map(String::from)).unwrap_or_else(|| "first".into()),
            key_hash: key.map(hash),
            rules: RULES.iter().map(|(k, r)| (k.to_string(), *r)).collect(),
            folders: vec![],
            origins: vec![],
            jobs: 2,
            minutes: 120,
            gb: 10,
            created_at: util::now(),
            seen_at: None,
            off: false,
            id,
        };
        self.save_agent(&a)?;
        self.note(&a, "Connected for the first time", "ok");
        Ok(a)
    }
    pub fn save_agent(&self, a: &Agent) -> Result<()> {
        self.db.put("agents", &a.id, a.created_at, a)?;
        self.emit("agent", self.show_agent(a));
        Ok(())
    }
    /// An agent as the window sees it: no key, and what it used today.
    pub fn show_agent(&self, a: &Agent) -> Value {
        let mut v = json!(a);
        let o = v.as_object_mut().expect("an object");
        o.remove("keyHash");
        o.insert("hasKey".into(), json!(a.key_hash.is_some()));
        o.insert("usedMinutes".into(), json!(self.minutes_today(a)));
        v
    }
    pub fn agent_by_key(&self, key: &str) -> Option<Agent> {
        let h = hash(key);
        self.agents().ok()?.into_iter().find(|a| a.key_hash.as_deref() == Some(&h))
    }
    pub fn forget_agent(&self, id: &str) -> Result<()> {
        self.db.delete("agents", id)?;
        self.emit("agent_gone", json!({"id": id}));
        Ok(())
    }

    /// One line in what the agent did.
    pub fn note(&self, a: &Agent, text: &str, state: &str) {
        let line = json!({"at": util::now(), "agent": a.name, "agentId": a.id, "text": text, "state": state});
        let saved = self.db.with(|c| c.execute("INSERT INTO agent_log(at, agent, data) VALUES(?1, ?2, ?3)", params![util::now(), a.id, line.to_string()]));
        if let Err(e) = saved {
            tracing::error!("could not write the agent log: {e:#}");
        }
        self.emit("agent_log", line);
    }
    pub fn agent_log(&self) -> Result<Vec<Value>> {
        self.db.query("SELECT data FROM agent_log ORDER BY n DESC LIMIT 300", [])
    }

    fn minutes_today(&self, a: &Agent) -> f64 {
        let since = util::now() - 24 * 3600 * 1000;
        let runs: Vec<Run> = self.db.query("SELECT data FROM runs WHERE at > ?1", [since]).unwrap_or_default();
        runs.iter().filter(|r| r.source == a.name).map(|r| r.total / 60.0).sum()
    }
    /// Checks the limits before a new job.
    pub fn within_limits(&self, a: &Agent) -> Result<(), String> {
        let open = self.jobs.all().iter().filter(|j| j.agent_id.as_deref() == Some(&a.id) && !j.state.ended()).count();
        if open >= a.jobs as usize {
            return Err(format!("This agent may have {} jobs at once. Wait for one to finish, with wait_for_job.", a.jobs));
        }
        if self.minutes_today(a) >= f64::from(a.minutes) {
            return Err(format!("This agent has used its {} minutes of GPU time for today.", a.minutes));
        }
        let held: u64 = self.library().unwrap_or_default().iter().filter(|x| x.agent.as_deref() == Some(&a.name)).map(|x| x.bytes).sum();
        if held > u64::from(a.gb) * 1_000_000_000 {
            return Err(format!("This agent has filled its {} GB of space. Delete something first.", a.gb));
        }
        Ok(())
    }

    /// Asks the person. Nobody answers: the answer is no.
    pub async fn ask_person(&self, a: &Agent, tool: &str, summary: String, detail: String) -> bool {
        let (send, answer) = oneshot::channel();
        let q = Approval { id: util::id("ask"), agent: a.name.clone(), agent_id: a.id.clone(), tool: tool.into(), summary: summary.clone(), detail, at: util::now() };
        let id = q.id.clone();
        self.emit("approval", json!(q));
        self.desk.lock().insert(id.clone(), (q, send));
        self.note(a, &format!("Asked: {summary}"), "wait");
        let yes = matches!(tokio::time::timeout(Duration::from_secs(240), answer).await, Ok(Ok(true)));
        self.desk.lock().remove(&id);
        self.emit("answered", json!({"id": id, "yes": yes}));
        self.note(a, &format!("{}: {summary}", if yes { "You allowed it" } else { "Not allowed" }), if yes { "ok" } else { "no" });
        yes
    }
    pub fn answer(&self, id: &str, yes: bool) -> bool {
        let Some((_, send)) = self.desk.lock().remove(id) else { return false };
        send.send(yes).is_ok()
    }
}

/// claude-code becomes Claude Code.
fn nice(id: &str) -> String {
    id.split('-')
        .map(|w| w.chars().next().map(|c| c.to_uppercase().collect::<String>()).unwrap_or_default() + &w.chars().skip(1).collect::<String>())
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names_become_safe() {
        assert_eq!(tidy("  Claude Code! "), "claude-code");
        assert_eq!(tidy("../../x"), "x");
        assert_eq!(tidy("™"), "");
        assert_eq!(nice("claude-code"), "Claude Code");
    }
    #[test]
    fn paths_must_be_full_and_real() {
        assert!(settle(Path::new("assets")).is_err());
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir(d.path().join("in")).unwrap();
        assert_eq!(settle(&d.path().join("in/..")).unwrap(), d.path().canonicalize().unwrap());
        assert!(settle(&d.path().join("missing")).is_err());
    }
}
