//! Installs engines the first time they are needed. Every version is pinned, and every download is checked.
//! Nothing is installed system-wide: deleting the engines folder removes all of it.
use crate::{Core, capabilities::Engine, system, util};
use anyhow::{Context, Result, anyhow, bail};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
    time::{Duration, Instant},
};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

#[derive(Deserialize)]
struct Fetch {
    url: String,
    size: u64,
    sha256: Option<String>,
    /// folder inside the engine
    #[serde(default)]
    to: String,
}
#[derive(Deserialize)]
struct Recipe {
    version: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    does: String,
    #[serde(default)]
    licence: String,
    #[serde(default)]
    source: String,
    /// ready-made programs, per system
    #[serde(default)]
    files: HashMap<String, Vec<Fetch>>,
    python: Option<String>,
    /// roughly what the Python parts take on disk
    #[serde(default)]
    bytes: u64,
    #[serde(default)]
    archives: Vec<Fetch>,
    #[serde(default)]
    torch: Vec<String>,
    #[serde(default)]
    requirements: Vec<String>,
    #[serde(default)]
    cuda: Vec<String>,
    /// packages whose own pins are older than ours, installed without their dependencies
    #[serde(default, rename = "withoutDeps")]
    without_deps: Vec<String>,
}
impl Recipe {
    /// Ready-made programs for this system, preferring the build for its graphics card.
    fn files_for(&self, backend: &str) -> Option<&Vec<Fetch>> {
        let name = system_name();
        self.files.get(&format!("{name}-{backend}")).or_else(|| self.files.get(&name))
    }
}
static RECIPES: LazyLock<HashMap<String, Recipe>> =
    LazyLock::new(|| serde_json::from_str(include_str!("../../../../registry/engines.json")).expect("engines.json is valid"));

#[derive(Clone, Debug, Serialize)]
pub struct Status {
    pub id: &'static str,
    pub name: &'static str,
    pub does: &'static str,
    pub licence: &'static str,
    pub source: &'static str,
    pub version: &'static str,
    /// none, installing, ready, old or failed
    pub state: &'static str,
    /// what is happening now
    pub label: String,
    pub frac: f64,
    /// bytes to fetch, roughly
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub struct Installer {
    state: Mutex<HashMap<Engine, Status>>,
    root: PathBuf,
    one: tokio::sync::Mutex<()>,
}

pub fn python(root: &Path) -> PathBuf {
    root.join(if cfg!(windows) { ".venv/Scripts/python.exe" } else { ".venv/bin/python" })
}
pub fn llama_server(root: &Path) -> Option<PathBuf> {
    find(root, if cfg!(windows) { "llama-server.exe" } else { "llama-server" }, 3)
}
/// ffmpeg from the system, or the one that came with an engine.
pub fn ffmpeg(engines: &Path) -> Option<PathBuf> {
    static FOUND: Mutex<Option<PathBuf>> = Mutex::new(None);
    let mut found = FOUND.lock().unwrap_or_else(|e| e.into_inner());
    if found.as_ref().is_none_or(|p| !p.exists()) {
        let name = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
        let path = std::env::var_os("PATH").unwrap_or_default();
        *found = std::env::split_paths(&path).map(|d| d.join(name)).find(|p| p.is_file()).or_else(|| bundled_ffmpeg(engines));
    }
    found.clone()
}
fn bundled_ffmpeg(engines: &Path) -> Option<PathBuf> {
    for e in ["comfy", "voice"] {
        let venv = engines.join(e).join(".venv");
        let libraries = if cfg!(windows) {
            Some(venv.join("Lib/site-packages"))
        } else {
            std::fs::read_dir(venv.join("lib")).ok().and_then(|mut d| d.next()?.ok()).map(|d| d.path().join("site-packages"))
        };
        let files = libraries.and_then(|l| std::fs::read_dir(l.join("imageio_ffmpeg/binaries")).ok()).into_iter().flatten().flatten();
        if let Some(f) = files.map(|f| f.path()).find(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("ffmpeg"))) {
            return Some(f);
        }
    }
    None
}
fn find(root: &Path, name: &str, depth: u8) -> Option<PathBuf> {
    let here = root.join(name);
    if here.is_file() {
        return Some(here);
    }
    let folders = std::fs::read_dir(root).ok()?.flatten().map(|e| e.path()).filter(|p| depth > 0 && p.is_dir());
    folders.filter_map(|p| find(&p, name, depth - 1)).next()
}
fn system_name() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}

impl Installer {
    pub fn new(root: PathBuf, backend: &str) -> Self {
        let me = Self { root, state: Mutex::new(HashMap::new()), one: tokio::sync::Mutex::new(()) };
        for e in Engine::ALL {
            let r = &RECIPES[e.id()];
            let size = if r.python.is_some() { r.bytes / 2 } else { r.files_for(backend).map(|f| f.iter().map(|x| x.size).sum()).unwrap_or(0) };
            let state = match std::fs::read_to_string(me.root.join(e.id()).join("installed.txt")) {
                Ok(v) if v.trim() == r.version => "ready",
                Ok(_) => "old",
                Err(_) => "none",
            };
            let status = Status {
                id: e.id(),
                name: &r.name,
                does: &r.does,
                licence: &r.licence,
                source: &r.source,
                version: &r.version,
                state,
                label: String::new(),
                frac: 0.0,
                size,
                error: None,
            };
            me.lock().insert(e, status);
        }
        me
    }
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<Engine, Status>> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn all(&self) -> Vec<Status> {
        let s = self.lock();
        Engine::ALL.iter().map(|e| s[e].clone()).collect()
    }
    /// An older version keeps working until the new one is installed.
    pub fn ready(&self, e: Engine) -> bool {
        ["ready", "old"].contains(&self.lock()[&e].state)
    }
    /// Whether the installed engine is this version or newer. Versions are whole numbers or dotted numbers.
    pub fn at_least(&self, e: Engine, want: &str) -> bool {
        let have = std::fs::read_to_string(self.root.join(e.id()).join("installed.txt")).unwrap_or_default();
        let parts = |s: &str| s.trim().split('.').map(|x| x.parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
        parts(&have) >= parts(want)
    }
    pub fn size(&self, e: Engine) -> u64 {
        self.lock()[&e].size
    }
    fn set(&self, core: &Core, e: Engine, f: impl FnOnce(&mut Status)) {
        let s = {
            let mut s = self.lock();
            let x = s.get_mut(&e).unwrap();
            f(x);
            x.clone()
        };
        core.emit("engine", json!(s));
    }

    /// Installs in the background. Asking twice does no harm.
    pub fn install(&self, core: &Arc<Core>, e: Engine) {
        if ["installing", "ready"].contains(&self.lock()[&e].state) {
            return;
        }
        self.set(core, e, |s| (s.state, s.label, s.frac, s.error) = ("installing", "Waiting to start".into(), 0.0, None));
        let core = core.clone();
        tokio::spawn(async move {
            let me = &core.installer;
            let _turn = me.one.lock().await; // one at a time, so the bars stay honest
            let result = me.build(&core, e).await;
            match result {
                Ok(()) => {
                    me.set(&core, e, |s| (s.state, s.label, s.frac) = ("ready", String::new(), 1.0));
                    core.wake();
                }
                Err(x) => {
                    tracing::error!("installing {} failed: {x:#}", e.id());
                    let error = format!("{x:#}").chars().take(400).collect::<String>();
                    me.set(&core, e, |s| (s.state, s.label, s.error) = ("failed", String::new(), Some(error)));
                }
            }
        });
    }

    async fn build(&self, core: &Arc<Core>, e: Engine) -> Result<()> {
        let recipe = &RECIPES[e.id()];
        let home = self.root.join(e.id());
        std::fs::create_dir_all(&home)?;
        let need = self.size(e) * 2 + 2_000_000_000;
        let free = system::disk(&self.root).0;
        if free < need {
            bail!("Not enough space. {} needs about {}, and {} is free.", recipe.name, util::gb(need), util::gb(free));
        }
        core.lane.lock().await.stop().await; // never replace a program that is running
        let _ = std::fs::remove_file(home.join("installed.txt"));
        if recipe.python.is_some() {
            self.build_python(core, e, recipe, &home).await?
        } else {
            self.build_program(core, e, recipe, &home).await?
        }
        std::fs::write(home.join("installed.txt"), &recipe.version)?;
        Ok(())
    }

    async fn build_program(&self, core: &Arc<Core>, e: Engine, recipe: &Recipe, home: &Path) -> Result<()> {
        let files = recipe.files_for(core.backend()).ok_or_else(|| anyhow!("{} is not available for this system ({}).", recipe.name, system_name()))?;
        let total: u64 = files.iter().map(|f| f.size).sum();
        let (fresh, mut before) = (self.root.join(format!("{}.new", e.id())), 0);
        let _ = std::fs::remove_dir_all(&fresh);
        std::fs::create_dir_all(&fresh)?;
        for f in files {
            let archive =
                self.fetch(core, f, |done| self.set(core, e, |s| (s.label, s.frac) = ("Downloading".into(), (before + done) as f64 / total as f64 * 0.95))).await?;
            self.set(core, e, |s| s.label = "Unpacking".into());
            unpack(&archive, &fresh, false).await?;
            let _ = std::fs::remove_file(archive);
            before += f.size;
        }
        std::fs::remove_dir_all(home)?;
        Ok(std::fs::rename(fresh, home)?)
    }

    async fn build_python(&self, core: &Arc<Core>, e: Engine, r: &Recipe, home: &Path) -> Result<()> {
        let step = |label: &str, frac: f64| self.set(core, e, |s| (s.label, s.frac) = (label.into(), frac));
        step("Getting the installer", 0.0);
        let uv = self.uv(core).await?;
        for a in &r.archives {
            step("Downloading the engine", 0.01);
            let file = self.fetch(core, a, |done| step("Downloading the engine", 0.01 + 0.03 * (done as f64 / a.size as f64).min(1.0))).await?;
            let to = home.join(&a.to);
            std::fs::create_dir_all(&to)?;
            unpack(&file, &to, true).await?;
            let _ = std::fs::remove_file(file);
        }
        step("Preparing Python", 0.05);
        let version = r.python.as_deref().unwrap_or("3.12");
        self.run_uv(core, &uv, home, &["venv", "--clear", "--python", version, "--python-preference", "only-managed", ".venv"]).await?;
        // the installer does not report bytes, so the drive does: that makes this bar an estimate
        let begin = system::disk(&self.root).0;
        let watch = async {
            loop {
                tokio::time::sleep(Duration::from_secs(1)).await;
                let used = begin.saturating_sub(system::disk(&self.root).0) as f64 / r.bytes.max(1) as f64;
                self.set(core, e, |s| s.frac = s.frac.max(0.07 + 0.9 * used.min(0.97)));
            }
        };
        let work = async {
            step("Installing the GPU libraries", 0.07);
            let index = torch_index(core.backend());
            let mut args = vec!["pip", "install", "--python", ".venv"];
            args.extend(r.torch.iter().map(String::as_str));
            if let Some(i) = index {
                args.extend(["--index-url", i]);
            }
            self.run_uv(core, &uv, home, &args).await?;
            let so_far = self.lock()[&e].frac; // read it first: `step` takes the same lock
            step("Installing the engine's libraries", so_far);
            // compiling now makes the first start quick
            let mut args = vec!["pip", "install", "--compile-bytecode", "--python", ".venv"];
            args.extend(r.requirements.iter().map(String::as_str));
            if core.backend() == "cuda" {
                args.extend(r.cuda.iter().map(String::as_str));
            }
            self.run_uv(core, &uv, home, &args).await?;
            if r.without_deps.is_empty() {
                return Ok(());
            }
            let mut args = vec!["pip", "install", "--compile-bytecode", "--no-deps", "--python", ".venv"];
            args.extend(r.without_deps.iter().map(String::as_str));
            self.run_uv(core, &uv, home, &args).await
        };
        tokio::select! { x = work => x?, () = watch => {} }
        step("Checking", 0.98);
        let test = "import torch; print(torch.__version__, torch.cuda.is_available())";
        let out = util::command(python(home)).args(["-c", test]).output().await?;
        let said = String::from_utf8_lossy(&out.stdout);
        if !out.status.success() {
            bail!("The installed engine does not start: {}", String::from_utf8_lossy(&out.stderr).lines().last().unwrap_or(""));
        }
        if core.backend() == "cuda" && !said.contains("True") {
            bail!("The engine cannot see the graphics card. Update the NVIDIA driver, restart the computer and try again.");
        }
        tracing::info!("{} installed: {}", e.id(), said.trim());
        Ok(())
    }

    /// uv installs Python and its libraries. It lives in the engines folder, like everything else.
    async fn uv(&self, core: &Core) -> Result<PathBuf> {
        let r = &RECIPES["uv"];
        let (dir, name) = (self.root.join("uv").join(&r.version), if cfg!(windows) { "uv.exe" } else { "uv" });
        if let Some(p) = find(&dir, name, 2) {
            return Ok(p);
        }
        let f = r.files.get(&system_name()).and_then(|f| f.first()).ok_or_else(|| anyhow!("Engines cannot be installed on this system ({}).", system_name()))?;
        let archive = self.fetch(core, f, |_| {}).await?;
        std::fs::create_dir_all(&dir)?;
        unpack(&archive, &dir, false).await?;
        let _ = std::fs::remove_file(archive);
        find(&dir, name, 2).ok_or_else(|| anyhow!("The installer could not be unpacked"))
    }

    async fn run_uv(&self, core: &Core, uv: &Path, home: &Path, args: &[&str]) -> Result<()> {
        let mut c = util::command(uv);
        c.args(args).current_dir(home).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::piped());
        c.env("UV_CACHE_DIR", core.paths.cache().join("uv"))
            .env("UV_PYTHON_INSTALL_DIR", self.root.join("python"))
            .env("UV_NO_PROGRESS", "1")
            .env("UV_HTTP_TIMEOUT", "120")
            .env("UV_NO_CONFIG", "1")
            .env_remove("VIRTUAL_ENV");
        let mut child = c.spawn()?;
        core.children.adopt(&child);
        let mut lines = BufReader::new(child.stderr.take().unwrap()).lines();
        let mut said: Vec<String> = vec![];
        while let Ok(Some(l)) = lines.next_line().await {
            tracing::info!(target: "install", "{l}");
            said.push(l);
        }
        if !child.wait().await?.success() {
            let from = said.iter().position(|l| l.contains("error") || l.contains('×')).unwrap_or(said.len().saturating_sub(3));
            bail!("{}", said[from..].iter().take(4).map(|s| s.trim()).collect::<Vec<_>>().join(" "));
        }
        Ok(())
    }

    async fn fetch(&self, core: &Core, f: &Fetch, mut progress: impl FnMut(u64)) -> Result<PathBuf> {
        let dir = core.paths.cache().join("engines");
        std::fs::create_dir_all(&dir)?;
        let to = dir.join(f.url.rsplit('/').next().unwrap_or("file"));
        let mut last = anyhow!("no connection");
        for attempt in 0..4u64 {
            if attempt > 0 {
                tokio::time::sleep(Duration::from_secs(attempt * 3)).await;
            }
            match get(core, f, &to, &mut progress).await {
                Ok(()) => return Ok(to),
                Err(e) => last = e,
            }
        }
        Err(last).with_context(|| format!("Could not download {}", to.file_name().unwrap().to_string_lossy()))
    }
}

async fn get(core: &Core, f: &Fetch, to: &Path, progress: &mut impl FnMut(u64)) -> Result<()> {
    let res = core.http.get(&f.url).send().await.map_err(|e| e.without_url())?.error_for_status().map_err(|e| e.without_url())?;
    let (mut body, mut out) = (res.bytes_stream(), tokio::fs::File::create(to).await?);
    let (mut hash, mut done, mut told) = (Sha256::new(), 0u64, Instant::now());
    while let Some(chunk) = tokio::time::timeout(Duration::from_secs(45), body.next()).await.context("the connection stopped sending data")? {
        let chunk = chunk.map_err(|e| e.without_url())?;
        hash.update(&chunk);
        out.write_all(&chunk).await?;
        done += chunk.len() as u64;
        if told.elapsed() > Duration::from_millis(250) {
            progress(done);
            told = Instant::now();
        }
    }
    out.flush().await?;
    let got: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if f.sha256.as_ref().is_some_and(|want| *want != got) {
        let _ = std::fs::remove_file(to);
        bail!("the file did not match its published checksum");
    }
    Ok(())
}

/// Every system null runs on has a `tar` that reads what we download. Windows' own also reads zip files.
async fn unpack(archive: &Path, to: &Path, strip: bool) -> Result<()> {
    let tar = std::env::var_os("SystemRoot").map(|w| PathBuf::from(w).join("System32/tar.exe")).filter(|p| p.exists()).unwrap_or_else(|| "tar".into());
    let mut c = util::command(tar);
    c.arg("-xf").arg(archive).arg("-C").arg(to);
    if strip {
        c.arg("--strip-components=1");
    }
    let out = c.output().await?;
    if !out.status.success() {
        bail!("Could not unpack {}: {}", archive.display(), String::from_utf8_lossy(&out.stderr).lines().next().unwrap_or(""));
    }
    Ok(())
}

fn torch_index(backend: &str) -> Option<&'static str> {
    match backend {
        "cuda" => Some("https://download.pytorch.org/whl/cu130"),
        "rocm" => Some("https://download.pytorch.org/whl/rocm7.14"),
        _ if cfg!(target_os = "macos") => None, // the ordinary builds already use Apple's graphics cores
        _ => Some("https://download.pytorch.org/whl/cpu"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recipes_cover_this_system_and_are_pinned() {
        for (id, r) in RECIPES.iter() {
            for f in r.files.values().flatten() {
                assert!(f.sha256.as_ref().is_some_and(|h| h.len() == 64) && f.url.starts_with("https://github.com/"), "{id}: {}", f.url);
            }
            for a in &r.archives {
                assert!(a.url.contains("/archive/") && a.url.len() > 80, "{} must name a commit", a.url);
            }
        }
        for id in ["uv", "llama"] {
            assert!(RECIPES[id].files.contains_key(&system_name()), "{id} has nothing for {}", system_name());
        }
    }
    #[test]
    fn a_marker_tells_new_from_old() {
        let d = tempfile::tempdir().unwrap();
        for (e, v) in [("comfy", RECIPES["comfy"].version.as_str()), ("llama", "b1")] {
            std::fs::create_dir_all(d.path().join(e)).unwrap();
            std::fs::write(d.path().join(e).join("installed.txt"), v).unwrap();
        }
        let i = Installer::new(d.path().into(), "cpu");
        let state = |e| i.lock()[&e].state;
        assert_eq!((state(Engine::Comfy), state(Engine::Llama), state(Engine::Voice)), ("ready", "old", "none"));
        assert!(i.ready(Engine::Llama) && !i.ready(Engine::Voice));
    }
}
