//! Model downloads: only what is asked for, resumable, checked, and shared files stored once.
use crate::{
    Core,
    db::Db,
    registry::{File, Model, REGISTRY},
    system, util,
};
use anyhow::{Result, anyhow, bail};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha1::Sha1;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio_util::sync::CancellationToken;

/// Space that is always left free on the drive.
const RESERVE: u64 = 20_000_000_000;
const TRIES: u32 = 6;
const QUIET: Duration = Duration::from_secs(30);

#[derive(Clone, Debug, Default, Serialize)]
pub struct FileState {
    /// none, queued, downloading, paused, checking, ready or failed
    #[serde(rename = "s")]
    pub state: &'static str,
    /// bytes on disk
    #[serde(rename = "d")]
    pub done: u64,
    /// bytes checked
    #[serde(rename = "c")]
    pub checked: u64,
    #[serde(rename = "e", skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// lab, or hf for the Hugging Face cache
    #[serde(rename = "w", skip_serializing_if = "Option::is_none")]
    pub place: Option<&'static str>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Options {
    pub parallel: usize,
    /// megabytes per second, 0 for no limit
    #[serde(rename = "limitMBps")]
    pub limit: f64,
}

struct State {
    files: BTreeMap<String, FileState>,
    /// models asked for, in order
    wanted: Vec<String>,
    /// files whose checksum matched, with their size
    verified: HashMap<String, u64>,
    active: HashMap<String, CancellationToken>,
    options: Options,
    received: u64,
    samples: Vec<(Instant, u64)>,
}

impl State {
    fn ready(&self, m: &Model) -> bool {
        m.files.iter().all(|f| self.files[f].state == "ready")
    }
    /// Bytes still to fetch for these models, counting shared files once.
    fn left<'a>(&self, ids: impl Iterator<Item = &'a String>) -> u64 {
        let mut seen = HashSet::new();
        ids.filter_map(|id| REGISTRY.model(id))
            .flat_map(|m| &m.files)
            .filter(|f| seen.insert(*f) && self.files[*f].state != "ready")
            .map(|f| REGISTRY.files[f].size.saturating_sub(self.files[f].done))
            .sum()
    }
    fn file(&mut self, dest: &str) -> &mut FileState {
        self.files.get_mut(dest).expect("known file")
    }
}

pub struct Downloads {
    state: Mutex<State>,
    root: PathBuf,
}

/// An error that trying again will not fix.
#[derive(Debug)]
struct Final(String);
impl std::fmt::Display for Final {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for Final {}
fn last(s: &str) -> anyhow::Error {
    Final(s.into()).into()
}

fn hf_cache() -> PathBuf {
    let var = |k| std::env::var_os(k).map(PathBuf::from);
    var("HF_HUB_CACHE").or_else(|| var("HF_HOME").map(|h| h.join("hub"))).unwrap_or_else(|| dirs::home_dir().unwrap_or_default().join(".cache/huggingface/hub"))
}
/// The token the Hugging Face tools already keep on this computer. null never stores or shows it.
fn hf_token() -> Option<String> {
    let saved = || std::fs::read_to_string(dirs::home_dir()?.join(".cache/huggingface/token")).ok();
    std::env::var("HF_TOKEN").ok().or_else(saved).map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}
fn size(p: &Path) -> Option<u64> {
    std::fs::metadata(p).ok().filter(|m| m.is_file()).map(|m| m.len())
}
fn part(p: &Path) -> PathBuf {
    let mut s = p.as_os_str().to_owned();
    s.push(".part");
    s.into()
}
/// A complete copy in the Hugging Face cache, so nothing is downloaded twice.
fn in_hf(f: &File) -> Option<PathBuf> {
    let base = hf_cache().join(format!("models--{}", f.repo.as_ref()?.replace('/', "--")));
    let blob = f.sha256.as_ref().map(|h| base.join("blobs").join(h)).filter(|b| size(b) == Some(f.size));
    blob.or_else(|| std::fs::read_dir(base.join("snapshots")).ok()?.flatten().map(|r| r.path().join(&f.path)).find(|p| size(p) == Some(f.size)))
}
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|x| format!("{x:02x}")).collect()
}

impl Downloads {
    pub fn new(root: PathBuf, db: &Db) -> Self {
        fn read<T: serde::de::DeserializeOwned>(db: &Db, k: &str) -> Option<T> {
            serde_json::from_value(db.kv(k)?).ok()
        }
        let mut verified: HashMap<String, u64> = read(db, "downloads.verified").unwrap_or_default();
        // keep what the standalone model manager already checked
        let old = std::fs::read_to_string(root.with_file_name("model-manager.json")).ok();
        let old: Option<Value> = old.and_then(|s| serde_json::from_str(&s).ok());
        if let Some(Value::Object(o)) = old.as_ref().and_then(|o| o.get("verified")) {
            for (k, v) in o {
                // older entries are objects that hold a size, newer ones are the size itself
                if let Some(n) = v.as_u64().or_else(|| v.get("size")?.as_u64()) {
                    verified.entry(k.clone()).or_insert(n);
                }
            }
        }
        let mut wanted: Vec<String> = read(db, "downloads.wanted").unwrap_or_default();
        wanted.retain(|id| REGISTRY.model(id).is_some());
        let d = Self {
            root,
            state: Mutex::new(State {
                files: REGISTRY.files.keys().map(|k| (k.clone(), FileState { state: "none", ..Default::default() })).collect(),
                wanted,
                verified,
                active: HashMap::new(),
                options: read(db, "downloads.options").unwrap_or(Options { parallel: 2, limit: 0.0 }),
                received: 0,
                samples: vec![],
            }),
        };
        d.scan();
        d
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn path(&self, dest: &str) -> PathBuf {
        self.root.join(dest)
    }
    /// Where a file really is, whether null or Hugging Face keeps it.
    pub fn locate(&self, dest: &str) -> Option<PathBuf> {
        let f = REGISTRY.files.get(dest)?;
        Some(self.path(dest)).filter(|p| size(p) == Some(f.size)).or_else(|| in_hf(f))
    }
    /// The folder of a model kept in Hugging Face layout, found through one of its files.
    pub fn folder(&self, repo: &str, file: &str) -> Option<PathBuf> {
        let p = self.locate(&format!("hf/{}/{file}", repo.replace('/', "--")))?;
        p.ancestors().nth(file.split('/').count()).map(Path::to_path_buf)
    }
    pub fn ready(&self, model: &str) -> bool {
        REGISTRY.model(model).is_some_and(|m| self.lock().ready(m))
    }
    pub fn missing(&self, model: &str) -> u64 {
        self.lock().left(std::iter::once(&model.to_string()))
    }

    /// Compares what is recorded with what is on disk.
    pub fn scan(&self) {
        let mut s = self.lock();
        for (dest, f) in &REGISTRY.files {
            if s.active.contains_key(dest) {
                continue;
            }
            let own = size(&self.path(dest)) == Some(f.size);
            let checked = s.verified.get(dest) == Some(&f.size);
            let failed = s.files[dest].state == "failed";
            *s.file(dest) = if own && checked {
                FileState { state: "ready", done: f.size, place: Some("lab"), ..Default::default() }
            } else if !own && in_hf(f).is_some() {
                FileState { state: "ready", done: f.size, place: Some("hf"), ..Default::default() }
            } else if failed {
                continue;
            } else {
                let done = if own { f.size } else { size(&part(&self.path(dest))).unwrap_or(0) };
                FileState { state: if done > 0 { "paused" } else { "none" }, done, ..Default::default() }
            };
        }
    }

    pub fn view(&self) -> Value {
        let mut s = self.lock();
        let bps = if s.active.is_empty() {
            s.samples.clear();
            0.0
        } else {
            let (now, got) = (Instant::now(), s.received);
            s.samples.push((now, got));
            s.samples.retain(|x| now - x.0 < Duration::from_secs(6));
            let (t, b) = s.samples[0];
            let dt = (now - t).as_secs_f64();
            if dt < 0.4 { 0.0 } else { (got - b) as f64 / dt }
        };
        json!({
            "files": s.files.iter().filter(|(_, f)| f.state != "none").collect::<BTreeMap<_, _>>(),
            "queue": s.wanted,
            "bps": bps,
            "left": s.left(s.wanted.iter()),
            "options": s.options,
            "signedIn": hf_token().is_some(),
            "root": self.root,
        })
    }
    pub fn busy(&self) -> bool {
        !self.lock().active.is_empty()
    }

    fn save(&self, core: &Core) {
        let s = self.lock();
        for (k, v) in [("verified", json!(s.verified)), ("wanted", json!(s.wanted)), ("options", json!(s.options))] {
            if let Err(e) = core.db.set_kv(&format!("downloads.{k}"), &v) {
                tracing::error!("could not save downloads: {e}");
            }
        }
    }

    /// Asks for models. Refuses when they would fill the drive.
    pub fn want(&self, core: &Arc<Core>, ids: &[String]) -> Result<()> {
        if let Some(id) = ids.iter().find(|id| REGISTRY.model(id).is_none()) {
            bail!("There is no model called {id}.");
        }
        let need = {
            let s = self.lock();
            s.left(s.wanted.iter().chain(ids))
        };
        let free = system::disk(&self.root).0.saturating_sub(RESERVE);
        if need > free {
            bail!("Not enough space. This needs {}, and {} is available after keeping 20 GB free.", util::gb(need), util::gb(free));
        }
        {
            let mut s = self.lock();
            for id in ids {
                if !s.wanted.contains(id) {
                    s.wanted.push(id.clone());
                }
                for f in &REGISTRY.model(id).unwrap().files {
                    let e = s.file(f);
                    if e.state == "failed" {
                        (e.state, e.error) = ("queued", None);
                    }
                }
            }
        }
        self.save(core);
        self.pump(core);
        Ok(())
    }

    /// Pauses some models, or all of them. What is on disk stays.
    pub fn pause(&self, core: &Arc<Core>, ids: Option<&[String]>) {
        {
            let mut s = self.lock();
            s.wanted.retain(|w| ids.is_some_and(|x| !x.contains(w)));
            let keep: HashSet<&String> = s.wanted.iter().filter_map(|id| REGISTRY.model(id)).flat_map(|m| &m.files).collect();
            s.active.iter().filter(|(d, _)| !keep.contains(d)).for_each(|(_, c)| c.cancel());
        }
        self.save(core);
        self.pump(core);
    }

    /// Moves one model to the front.
    pub fn first(&self, core: &Arc<Core>, id: &str) {
        {
            let mut s = self.lock();
            let Some(at) = s.wanted.iter().position(|w| w == id) else { return };
            let id = s.wanted.remove(at);
            let mine = &REGISTRY.model(&id).unwrap().files;
            s.wanted.insert(0, id);
            s.active.iter().filter(|(d, _)| !mine.contains(d)).for_each(|(_, c)| c.cancel());
        }
        self.save(core);
    }

    pub fn set_options(&self, core: &Arc<Core>, o: Options) {
        self.lock().options = Options { parallel: o.parallel.clamp(1, 4), limit: o.limit.clamp(0.0, 1000.0) };
        self.save(core);
        self.pump(core);
    }

    /// Files of this model that another downloaded or waiting model still needs, and which ones.
    pub fn kept(&self, id: &str) -> BTreeMap<String, Vec<String>> {
        let s = self.lock();
        let Some(m) = REGISTRY.model(id) else { return Default::default() };
        let users = |f: &String| -> Vec<String> {
            let uses = |o: &&Model| o.id != id && o.files.contains(f) && (s.wanted.contains(&o.id) || s.ready(o));
            REGISTRY.models.iter().filter(uses).map(|o| format!("{} {}", o.name, o.variant)).collect()
        };
        m.files.iter().map(|f| (f.clone(), users(f))).filter(|(_, u)| !u.is_empty()).collect()
    }

    /// Deletes a model's own files. Files that other models use, and the Hugging Face cache, are left alone.
    pub async fn remove(&self, core: &Arc<Core>, id: &str) -> Result<()> {
        let m = REGISTRY.model(id).ok_or_else(|| anyhow!("There is no model called {id}."))?;
        self.lock().wanted.retain(|w| w != id);
        let kept = self.kept(id);
        for dest in m.files.iter().filter(|f| !kept.contains_key(*f)) {
            let running = self.lock().active.get(dest).cloned();
            if let Some(c) = running {
                c.cancel();
                for _ in 0..400 {
                    if !self.lock().active.contains_key(dest) {
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(25)).await;
                }
            }
            let p = self.path(dest);
            for f in [p.clone(), part(&p)] {
                match std::fs::remove_file(&f) {
                    Err(e) if e.kind() != std::io::ErrorKind::NotFound => bail!("Could not delete {}: {e}. An engine may be using it.", f.display()),
                    _ => {}
                }
            }
            // tidy up folders that became empty; a folder with files in it refuses to go
            for d in p.ancestors().skip(1).take_while(|d| *d != self.root) {
                if std::fs::remove_dir(d).is_err() {
                    break;
                }
            }
            let mut s = self.lock();
            s.verified.remove(dest);
            *s.file(dest) = FileState { state: "none", ..Default::default() };
        }
        self.scan();
        self.save(core);
        self.pump(core);
        Ok(())
    }

    /// Starts the next files, in the order the models were asked for.
    pub fn pump(&self, core: &Arc<Core>) {
        let mut go = vec![];
        let mut finished = vec![];
        {
            let mut guard = self.lock();
            let s = &mut *guard;
            let (done, rest): (Vec<_>, Vec<_>) = std::mem::take(&mut s.wanted).into_iter().partition(|id| s.ready(REGISTRY.model(id).unwrap()));
            s.wanted = rest;
            finished.extend(done);
            let order: Vec<String> = s.wanted.iter().flat_map(|id| REGISTRY.model(id).unwrap().files.clone()).collect();
            for d in &order {
                if s.active.len() >= s.options.parallel {
                    break;
                }
                if s.active.contains_key(d) || ["ready", "failed"].contains(&s.files[d].state) {
                    continue;
                }
                let stop = CancellationToken::new();
                s.active.insert(d.clone(), stop.clone());
                go.push((d.clone(), stop));
            }
            for (d, f) in s.files.iter_mut() {
                if !s.active.contains_key(d) && !["ready", "failed"].contains(&f.state) {
                    f.state = if order.contains(d) {
                        "queued"
                    } else if f.done > 0 {
                        "paused"
                    } else {
                        "none"
                    };
                }
            }
        }
        for (dest, stop) in go {
            let core = core.clone();
            tokio::spawn(async move { core.downloads.run(&core, dest, stop).await });
        }
        for id in finished {
            core.emit("ready", json!({ "model": id, "name": REGISTRY.model(&id).unwrap().name }));
            core.wake();
        }
        core.emit("downloads", self.view());
    }

    fn set(&self, dest: &str, f: impl FnOnce(&mut FileState)) {
        f(self.lock().file(dest));
    }

    async fn run(&self, core: &Arc<Core>, dest: String, stop: CancellationToken) {
        self.set(&dest, |f| *f = FileState { state: "downloading", done: f.done, ..Default::default() });
        let info = &REGISTRY.files[&dest];
        let path = self.path(&dest);
        let result = self.complete(core, &dest, info, &path, &stop).await;
        let on_disk = size(&part(&path)).unwrap_or(0);
        {
            let mut s = self.lock();
            s.active.remove(&dest);
            match result {
                Ok(()) => {
                    s.verified.insert(dest.clone(), info.size);
                    *s.file(&dest) = FileState { state: "ready", done: info.size, place: Some("lab"), ..Default::default() };
                }
                Err(_) if stop.is_cancelled() => *s.file(&dest) = FileState { state: if on_disk > 0 { "paused" } else { "none" }, done: on_disk, ..Default::default() },
                Err(e) => {
                    tracing::warn!("download of {dest} failed: {e:#}");
                    *s.file(&dest) = FileState { state: "failed", done: on_disk, error: Some(e.to_string()), ..Default::default() };
                    // a model that cannot be completed must not hold up the others
                    s.wanted.retain(|id| !REGISTRY.model(id).unwrap().files.contains(&dest));
                }
            }
        }
        self.save(core);
        self.pump(core);
    }

    async fn complete(&self, core: &Core, dest: &str, info: &File, path: &Path, stop: &CancellationToken) -> Result<()> {
        if size(path) == Some(info.size) {
            return self.check(dest, info, path, stop).await; // whole, but never checked
        }
        let mut n = 1;
        while let Err(e) = self.fetch(core, dest, info, path, stop).await {
            if stop.is_cancelled() || e.is::<Final>() || n >= TRIES {
                return Err(e);
            }
            self.set(dest, |f| f.error = Some(format!("{e}. Trying again ({n} of {})", TRIES - 1)));
            tokio::select! {
                _ = stop.cancelled() => return Err(e),
                _ = tokio::time::sleep(Duration::from_secs(2u64.pow(n).min(30))) => {}
            }
            self.set(dest, |f| f.error = None);
            n += 1;
        }
        self.check(dest, info, &part(path), stop).await?;
        Ok(std::fs::rename(part(path), path)?)
    }

    async fn fetch(&self, core: &Core, dest: &str, info: &File, path: &Path, stop: &CancellationToken) -> Result<()> {
        let to = part(path);
        std::fs::create_dir_all(to.parent().unwrap())?;
        let mut have = size(&to).unwrap_or(0);
        if have > info.size {
            std::fs::remove_file(&to)?;
            have = 0;
        }
        self.set(dest, |f| f.done = have);
        if have == info.size {
            return Ok(());
        }
        let mut req = core.http.get(&info.url);
        if have > 0 {
            req = req.header("Range", format!("bytes={have}-"));
        }
        // the token goes to Hugging Face only: the client drops it when redirected to another host
        if let Some(t) = hf_token().filter(|_| info.url.starts_with("https://huggingface.co/")) {
            req = req.bearer_auth(t);
        }
        let res = tokio::select! {
            _ = stop.cancelled() => bail!("Paused"),
            r = tokio::time::timeout(QUIET, req.send()) => r.map_err(|_| anyhow!("The server did not answer"))?
                .map_err(|e| if e.is_connect() { anyhow!("No connection to the server") } else { anyhow!(e.without_url()) })?,
        };
        match res.status().as_u16() {
            200 | 206 => {}
            401 | 403 => return Err(last("Accept this model's terms on its page, then sign in with the Hugging Face tools")),
            404 => return Err(last("The file is no longer at its source")),
            s => bail!("The server answered {s}"),
        }
        if have > 0 && res.status() != 206 {
            have = 0; // the server does not support resuming
        }
        let file = tokio::fs::OpenOptions::new().create(true).write(true).append(have > 0).truncate(have == 0).open(&to).await?;
        let mut out = tokio::io::BufWriter::with_capacity(1 << 20, file);
        let mut body = res.bytes_stream();
        let (start, mut mine) = (Instant::now(), 0u64);
        let end = loop {
            let chunk = tokio::select! {
                _ = stop.cancelled() => break Err(anyhow!("Paused")),
                c = tokio::time::timeout(QUIET, body.next()) => match c {
                    Err(_) => break Err(anyhow!("The connection stopped sending data")),
                    Ok(None) => break Ok(()),
                    Ok(Some(Err(_))) => break Err(anyhow!("The connection was lost")),
                    Ok(Some(Ok(b))) => b,
                },
            };
            let n = chunk.len() as u64;
            if have + n > info.size {
                break Err(anyhow!("The server sent more data than expected"));
            }
            if let Err(e) = out.write_all(&chunk).await {
                break Err(last(&format!("Could not write to the drive: {e}")));
            }
            have += n;
            mine += n;
            let share = {
                let mut s = self.lock();
                s.received += n;
                s.file(dest).done = have;
                s.options.limit * 1e6 / s.active.len().max(1) as f64
            };
            if share > 0.0 {
                let ahead = mine as f64 / share - start.elapsed().as_secs_f64();
                if ahead > 0.02 {
                    tokio::time::sleep(Duration::from_secs_f64(ahead.min(1.0))).await;
                }
            }
        };
        out.flush().await?;
        end?;
        if have != info.size {
            bail!("The connection closed early");
        }
        Ok(())
    }

    /// Compares the file with its published checksum, and discards it when they differ.
    async fn check(&self, dest: &str, info: &File, path: &Path, stop: &CancellationToken) -> Result<()> {
        self.set(dest, |f| (f.state, f.checked) = ("checking", 0));
        let (want, strong) = match (&info.sha256, &info.git_sha1) {
            (Some(h), _) => (h, true),
            (_, Some(h)) => (h, false),
            _ => return Ok(()),
        };
        let (mut strong_hash, mut git_hash) = (Sha256::new(), Sha1::new());
        git_hash.update(format!("blob {}\0", info.size));
        let mut file = tokio::fs::File::open(path).await?;
        let mut buf = vec![0u8; 4 << 20];
        loop {
            if stop.is_cancelled() {
                bail!("Paused");
            }
            let n = file.read(&mut buf).await?;
            if n == 0 {
                break;
            }
            if strong {
                strong_hash.update(&buf[..n])
            } else {
                git_hash.update(&buf[..n])
            }
            self.set(dest, |f| f.checked += n as u64);
        }
        drop(file);
        let got = if strong { hex(&strong_hash.finalize()) } else { hex(&git_hash.finalize()) };
        if &got != want {
            let _ = std::fs::remove_file(path);
            return Err(last("The file did not match its published checksum, so it was discarded"));
        }
        Ok(())
    }
}
