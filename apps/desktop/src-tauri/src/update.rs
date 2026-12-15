//! Updates from GitHub releases. Each one is checked against our signing key before it runs.
//! It downloads in the background and is installed at the next start, so it never interrupts work.
use null_core::Core;
use serde::Serialize;
use serde_json::json;
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Clone, Default, Serialize)]
pub struct Found {
    version: String,
    notes: String,
}
#[derive(Clone, Serialize)]
pub struct Look {
    found: Option<Found>,
    /// idle, checking, none, loading, ready or failed
    phase: &'static str,
    done: u64,
    total: u64,
    error: String,
    auto: bool,
}
impl Default for Look {
    fn default() -> Self {
        Self { found: None, phase: "idle", done: 0, total: 0, error: String::new(), auto: true }
    }
}
#[derive(Default)]
pub struct Updater {
    look: Mutex<Look>,
    ready: Mutex<Option<(Update, Vec<u8>)>>,
    one: tokio::sync::Mutex<()>,
}

fn change(app: &AppHandle, f: impl FnOnce(&mut Look)) {
    let u = app.state::<Updater>();
    let look = {
        let mut l = u.look.lock().unwrap_or_else(|e| e.into_inner());
        f(&mut l);
        l.clone()
    };
    let _ = app.emit("update", look);
}
fn auto(app: &AppHandle) -> bool {
    app.state::<Arc<Core>>().db.kv("setting.update.auto").and_then(|v| v.as_bool()).unwrap_or(true)
}
/// Where a finished download waits for the next start.
fn shelf(app: &AppHandle, version: &str) -> std::path::PathBuf {
    app.state::<Arc<Core>>().paths.cache().join("updates").join(format!("{version}.update"))
}

/// Development builds have no key, so they never update themselves.
fn possible(app: &AppHandle) -> bool {
    let key = app.config().plugins.0.get("updater").and_then(|u| u["pubkey"].as_str()).unwrap_or_default();
    !key.is_empty() && (!cfg!(debug_assertions) || std::env::var_os("NULL_TEST_UPDATES").is_some())
}

pub fn begin(app: &AppHandle) {
    let app = app.clone();
    change(&app, |l| l.auto = auto(&app));
    if !possible(&app) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        // right after starting or waking up the network is often not ready yet, so a miss is tried again soon
        let (mut first, mut misses) = (true, 0u32);
        loop {
            let answered = check(&app, first, false).await;
            first = false;
            misses = if answered { 0 } else { misses + 1 };
            let wait = match misses {
                0 => 6 * 3600,
                1 => 60,
                2 => 5 * 60,
                _ => 15 * 60,
            };
            tokio::time::sleep(Duration::from_secs(wait)).await;
        }
    });
}

/// Asks GitHub for a newer version. At the start, one that was already downloaded is installed right away. Returns false when GitHub could not be reached, so the caller can try again soon.
async fn check(app: &AppHandle, first: bool, asked: bool) -> bool {
    let u = app.state::<Updater>();
    let Ok(_turn) = u.one.try_lock() else { return true };
    if u.ready.lock().unwrap_or_else(|e| e.into_inner()).is_some() {
        return true;
    }
    change(app, |l| (l.phase, l.error) = ("checking", String::new()));
    let found = match app.updater() {
        Ok(x) => x.check().await,
        Err(e) => Err(e),
    };
    let update = match found {
        Ok(Some(x)) => x,
        Ok(None) => {
            let _ = std::fs::remove_dir_all(app.state::<Arc<Core>>().paths.cache().join("updates"));
            change(app, |l| (l.phase, l.found) = (if asked { "none" } else { "idle" }, None));
            return true;
        }
        Err(e) => {
            tracing::info!("no update check: {e}");
            let why = "The update could not be looked up. Check your connection and try again.";
            change(app, |l| (l.phase, l.error) = if asked { ("failed", why.into()) } else { ("idle", String::new()) });
            return false;
        }
    };
    let info = Found { version: update.version.clone(), notes: update.body.clone().unwrap_or_default() };
    tracing::info!("null {} is available", info.version);
    change(app, |l| (l.found, l.phase) = (Some(info), "idle"));
    let waiting = shelf(app, &update.version);
    if first
        && auto(app)
        && let Ok(bytes) = std::fs::read(&waiting)
    {
        // tried once only: if it does not work, null must still start
        let _ = std::fs::remove_file(&waiting);
        tracing::info!("installing the update that was downloaded before");
        install(app, &update, bytes).await;
        return true;
    }
    if auto(app) {
        fetch(app, update).await;
    }
    true
}

async fn fetch(app: &AppHandle, update: Update) {
    change(app, |l| (l.phase, l.done, l.total) = ("loading", 0, 0));
    let (a, mut done, mut told) = (app.clone(), 0u64, std::time::Instant::now());
    // `download` checks the signature before it returns
    let got = update
        .download(
            move |n, total| {
                done += n as u64;
                if told.elapsed() > Duration::from_millis(200) {
                    told = std::time::Instant::now();
                    change(&a, |l| (l.done, l.total) = (done, total.unwrap_or(0)));
                }
            },
            || {},
        )
        .await;
    match got {
        Ok(bytes) => {
            let to = shelf(app, &update.version);
            let _ = to.parent().map(std::fs::create_dir_all);
            if let Err(e) = std::fs::write(&to, &bytes) {
                tracing::warn!("the update could not be kept for later: {e}");
            }
            *app.state::<Updater>().ready.lock().unwrap_or_else(|e| e.into_inner()) = Some((update, bytes));
            change(app, |l| l.phase = "ready");
        }
        Err(e) => {
            tracing::warn!("the update did not download: {e}");
            change(app, |l| (l.phase, l.error) = ("failed", format!("The update did not download. ({e})")));
        }
    }
}

async fn install(app: &AppHandle, update: &Update, bytes: Vec<u8>) {
    // give the graphics card back and save everything first
    let core = app.state::<Arc<Core>>().inner().clone();
    core.close().await;
    let _ = std::fs::remove_dir_all(core.paths.cache().join("updates"));
    match update.install(bytes) {
        Ok(()) => app.restart(), // on Windows the installer has already taken over
        Err(e) => {
            tracing::error!("the update could not be installed: {e}");
            change(app, |l| (l.phase, l.error) = ("failed", format!("The update could not be installed. ({e})")));
        }
    }
}

#[tauri::command]
pub fn update_state(u: State<Updater>) -> Look {
    u.look.lock().unwrap_or_else(|e| e.into_inner()).clone()
}
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<(), String> {
    if !possible(&app) {
        change(&app, |l| (l.phase, l.error) = ("failed", "This build does not update itself.".into()));
        return Ok(());
    }
    check(&app, false, true).await;
    Ok(())
}
#[tauri::command]
pub fn update_auto(app: AppHandle, core: State<Arc<Core>>, on: bool) -> Result<(), String> {
    core.db.set_kv("setting.update.auto", &json!(on)).map_err(|e| e.to_string())?;
    change(&app, |l| l.auto = on);
    Ok(())
}
/// Downloads a version that was found while automatic updates were off.
#[tauri::command]
pub async fn update_get(app: AppHandle) -> Result<(), String> {
    let found = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    if let Some(u) = found {
        fetch(&app, u).await;
    }
    Ok(())
}
#[tauri::command]
pub async fn update_now(app: AppHandle, core: State<'_, Arc<Core>>) -> Result<(), String> {
    if core.jobs.busy() {
        return Err("A job is running. null updates when it is finished, or at the next start.".into());
    }
    let ready = app.state::<Updater>().ready.lock().unwrap_or_else(|e| e.into_inner()).take();
    if let Some((u, bytes)) = ready {
        install(&app, &u, bytes).await;
    }
    Ok(())
}
