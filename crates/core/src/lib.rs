//! The engine room of null. The window, other projects and agents all talk to the same core over the same API.
pub mod agents;
pub mod api;
pub mod assets;
pub mod capabilities;
pub mod children;
pub mod db;
pub mod dictation;
pub mod downloads;
pub mod engines;
pub mod gpu;
pub mod instance;
pub mod jobs;
pub mod mcp;
pub mod media;
pub mod paths;
pub mod pipelines;
pub mod registry;
pub mod system;
pub mod tools;
pub mod types;
pub mod understand;
pub mod util;

use anyhow::{Context, Result};
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    sync::{Notify, broadcast, watch},
};

/// Something happened. Every open window and every connected project hears it.
#[derive(Clone, Debug, serde::Serialize)]
pub struct Event {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub data: Value,
}

pub struct Core {
    pub paths: paths::Paths,
    pub db: db::Db,
    pub http: reqwest::Client,
    pub children: children::Children,
    pub downloads: downloads::Downloads,
    pub installer: engines::install::Installer,
    pub jobs: jobs::Jobs,
    pub lane: tokio::sync::Mutex<engines::Lane>,
    pub desk: agents::Desk,
    pub ear: dictation::Ear,
    pub pipelines: pipelines::Pipelines,
    /// the small model that tells what a request asks for
    pub understanding: tokio::sync::Mutex<understand::Understanding>,
    /// the live state of the card null works on
    pub gpu: watch::Sender<gpu::Gpu>,
    pub gpus: Mutex<Vec<gpu::Gpu>>,
    pub key: String,
    events: broadcast::Sender<Event>,
    wake: Notify,
    ended: Notify,
    watchers: AtomicUsize,
    watch_gpu: Notify,
    backend: String,
    port: OnceLock<u16>,
    instance: instance::Instance,
}

/// While someone holds this, the graphics card is read once a second. Otherwise it may sleep, which saves the battery.
pub struct Interest(Arc<Core>);
impl Drop for Interest {
    fn drop(&mut self) {
        self.0.watchers.fetch_sub(1, Ordering::Relaxed);
    }
}

impl Core {
    /// Opens the data folder. `None` means that null already runs on it.
    pub async fn open(paths: paths::Paths) -> Result<Option<Arc<Self>>> {
        let Some(instance) = instance::Instance::claim(&paths.home).with_context(|| format!("The folder {} cannot be used", paths.home.display()))? else {
            return Ok(None);
        };
        paths.create()?;
        let db = db::Db::open(&paths.db())?;
        if let Err(e) = db.backup(&paths.backups(), &format!("{}.db", util::now() / 86_400_000)) {
            tracing::warn!("no backup today: {e:#}");
        }
        for left in std::fs::read_dir(paths.work()).into_iter().flatten().flatten() {
            let _ = std::fs::remove_file(left.path()); // half-finished files from last time
        }
        let gpus = gpu::nvidia().await;
        // NULL_BACKEND=cpu leaves the graphics card alone, for tests and for cards that misbehave
        let backend = match std::env::var("NULL_BACKEND").as_deref() {
            Ok("cpu") => "cpu",
            _ if !gpus.is_empty() => "cuda",
            _ if cfg!(all(target_os = "macos", target_arch = "aarch64")) => "mps",
            _ if cfg!(target_os = "linux") && std::path::Path::new("/dev/kfd").exists() => "rocm",
            _ => "cpu",
        };
        let first = gpus.first().cloned().unwrap_or_default();
        let http = reqwest::Client::builder().user_agent(concat!("null/", env!("CARGO_PKG_VERSION"))).connect_timeout(Duration::from_secs(20)).build()?;
        let core = Arc::new(Self {
            downloads: downloads::Downloads::new(paths.models(), &db),
            installer: engines::install::Installer::new(paths.engines(), backend),
            jobs: Default::default(),
            lane: Default::default(),
            desk: Default::default(),
            ear: Default::default(),
            pipelines: Default::default(),
            understanding: Default::default(),
            gpu: watch::channel(first).0,
            gpus: Mutex::new(gpus),
            key: (0..4).map(|_| format!("{:016x}", rand::random::<u64>())).collect(),
            events: broadcast::channel(4096).0,
            wake: Notify::new(),
            ended: Notify::new(),
            watchers: AtomicUsize::new(0),
            watch_gpu: Notify::new(),
            backend: backend.into(),
            port: OnceLock::new(),
            children: Default::default(),
            http,
            db,
            paths,
            instance,
        });
        if core.db.list::<types::Project>("projects")?.is_empty() {
            let p = types::Project { id: "first".into(), name: "My first project".into(), commercial: false };
            core.db.put("projects", &p.id, util::now(), &p)?;
            core.db.set_kv("project", &json!(p.id))?;
        }
        core.recover()?;
        core.empty_bin(false)?;
        Ok(Some(core))
    }

    /// Serves the API and starts the background work. Returns the port.
    pub async fn start(self: &Arc<Self>, port: Option<u16>) -> Result<u16> {
        // a port that agents have saved should stay the same from day to day
        let wanted = port.or_else(|| self.db.kv("port").and_then(|v| v.as_u64()).map(|p| p as u16)).unwrap_or(5190);
        let listener = match tokio::net::TcpListener::bind(("127.0.0.1", wanted)).await {
            Ok(l) => l,
            Err(_) => tokio::net::TcpListener::bind(("127.0.0.1", 0)).await?,
        };
        let port = listener.local_addr()?.port();
        let _ = self.port.set(port);
        self.instance.announce(port, &self.key)?;
        let app = api::router(self.clone());
        tokio::spawn(async move {
            if let Err(e) = axum::serve(listener, app).await {
                tracing::error!("the API stopped: {e}");
            }
        });
        tokio::spawn(self.clone().work());
        tokio::spawn(self.clone().watch_card());
        tokio::spawn(self.clone().watch_triggers());
        tokio::spawn(self.clone().rest_understanding());
        let core = self.clone();
        tokio::spawn(async move {
            let all = gpu::all().await;
            *core.gpus.lock().unwrap_or_else(|e| e.into_inner()) = all;
            core.emit("system", core.system().await);
        });
        let core = self.clone();
        tokio::spawn(async move {
            loop {
                if core.downloads.busy() {
                    core.emit("downloads", core.downloads.view());
                }
                tokio::time::sleep(Duration::from_millis(400)).await;
            }
        });
        self.downloads.pump(self); // carry on with what was being downloaded
        Ok(port)
    }

    /// Ends engines and saves. Queued jobs wait for next time.
    pub async fn close(&self) {
        self.ear.stop().await;
        if let Some(j) = self.jobs.all().iter().find(|j| j.state == types::JobState::Running) {
            self.cancel(&j.id);
            self.wait_for(&j.id, Duration::from_secs(5)).await;
        }
        if let Ok(mut lane) = tokio::time::timeout(Duration::from_secs(3), self.lane.lock()).await {
            lane.stop().await;
        }
        self.stop_understanding().await;
    }

    pub fn port(&self) -> u16 {
        self.port.get().copied().unwrap_or(0)
    }
    pub fn backend(&self) -> &str {
        &self.backend
    }
    pub fn emit(&self, kind: &'static str, data: Value) {
        let _ = self.events.send(Event { kind, data }); // nobody listening is fine
    }
    pub fn listen(&self) -> broadcast::Receiver<Event> {
        self.events.subscribe()
    }
    /// Something changed that may let a waiting job start.
    pub fn wake(&self) {
        self.wake.notify_one();
    }

    pub fn gpu_interest(self: &Arc<Self>) -> Interest {
        self.watchers.fetch_add(1, Ordering::Relaxed);
        self.watch_gpu.notify_one();
        Interest(self.clone())
    }
    async fn watch_card(self: Arc<Self>) {
        if self.backend != "cuda" {
            return;
        }
        loop {
            if self.watchers.load(Ordering::Relaxed) == 0 {
                self.watch_gpu.notified().await;
                continue;
            }
            let mut c = util::command("nvidia-smi");
            c.args(gpu::QUERY).args(["-lms", "1000"]).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null());
            if let Ok(mut child) = c.spawn() {
                self.children.adopt(&child);
                let mut lines = BufReader::new(child.stdout.take().expect("piped")).lines();
                while let Ok(Ok(Some(l))) = tokio::time::timeout(Duration::from_secs(10), lines.next_line()).await {
                    if let Some(g) = gpu::read(&l) {
                        self.gpu.send_replace(g.clone());
                        self.emit("gpu", json!(g));
                        let m = system::memory();
                        self.emit("ram", json!({"usedMb": m.total_mb.saturating_sub(m.free_mb), "totalMb": m.total_mb}));
                    }
                    if self.watchers.load(Ordering::Relaxed) == 0 {
                        break;
                    }
                }
                let _ = child.kill().await;
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    }

    /// The whole computer, and whether null can use it.
    pub async fn system(&self) -> Value {
        let live = if self.backend == "cuda" { gpu::nvidia().await.into_iter().next() } else { None };
        let mut gpus = self.gpus.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if let Some(g) = live {
            self.gpu.send_replace(g.clone());
            match gpus.iter_mut().find(|x| x.vendor == "nvidia") {
                Some(x) => *x = g,
                None => gpus.push(g),
            }
        }
        let rest = system::rest(&self.paths.home).await;
        let (free, total) = system::disk(&self.paths.home);
        json!({
            "gpus": gpus, "verdict": gpu::judge(&gpus, rest), "memory": system::memory(), "backend": self.backend,
            "disk": {"free": free, "total": total}, "home": self.paths.home, "version": env!("CARGO_PKG_VERSION"), "port": self.port(),
            "os": std::env::consts::OS, "battery": rest.battery,
        })
    }

    /// A folder the window may open for the person.
    pub fn folder(&self, name: &str) -> Option<PathBuf> {
        Some(match name {
            "home" => self.paths.home.clone(),
            "models" => self.paths.models(),
            "library" => self.paths.assets(),
            "logs" => self.paths.logs(),
            _ => return None,
        })
    }
}
