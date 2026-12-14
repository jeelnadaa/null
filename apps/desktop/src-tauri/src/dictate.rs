//! Hold a key in any app, speak, let go: the words are typed where the cursor is.
use null_core::Core;
use serde_json::json;
use std::{
    str::FromStr,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Manager, Runtime, State, WebviewUrl, WebviewWindowBuilder, plugin::TauriPlugin};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

/// The first one that no other app has taken is used, until you choose your own.
const USUAL: [&str; 5] = ["Ctrl+Alt+Space", "Ctrl+Shift+Space", "Ctrl+Alt+D", "Ctrl+Alt+N", "F9"];

fn chosen(core: &Core) -> Option<String> {
    core.db.kv("setting.dictationKey").and_then(|v| v.as_str().map(String::from))
}
/// The key that works now.
static ACTIVE: Mutex<String> = Mutex::new(String::new());

pub fn shortcut<R: Runtime>() -> TauriPlugin<R> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _, e| {
            let Some(core) = app.try_state::<Arc<Core>>().map(|c| c.inner().clone()) else { return };
            match e.state() {
                ShortcutState::Pressed => {
                    if core.ear.listening() {
                        return; // the key repeats while it is held
                    }
                    let ready = core.dictation_needs().is_empty();
                    let front = app.get_webview_window("main").is_some_and(|w| w.is_focused().unwrap_or(false));
                    if front || !ready {
                        if !ready {
                            core.emit(
                                "toast",
                                json!({"title": "Dictation needs its speech model first", "body": "Open Dictation in null to download it.", "tone": "bad"}),
                            );
                        } else {
                            listen(core, None);
                        }
                        return;
                    }
                    overlay(app);
                    listen(core, Some(foreground().unwrap_or_else(|| "Other app".into())));
                }
                ShortcutState::Released => {
                    core.ear.finish();
                }
            }
        })
        .build()
}

/// The shortcut arrives on the main thread, but listening needs the async runtime.
fn listen(core: Arc<Core>, into: Option<String>) {
    tauri::async_runtime::spawn(async move {
        if let Err(e) = core.dictate(into) {
            tracing::warn!("{e:#}");
        }
    });
}

/// Registers the key and gives the core its way to type.
pub fn begin(app: &AppHandle) {
    let core = app.state::<Arc<Core>>().inner().clone();
    let wanted: Vec<String> = chosen(&core).map(|k| vec![k]).unwrap_or_else(|| USUAL.iter().map(|k| k.to_string()).collect());
    if !wanted.iter().any(|k| register(app, k).is_ok()) {
        tracing::warn!("every dictation key is taken by another app");
        core.emit("toast", json!({"title": "The dictation key is taken by another app", "body": "Choose another one under Dictation.", "tone": "bad"}));
    }
    let _ = core.ear.typist.set(Box::new(type_out));
    // hide the small window when a sentence is done
    let (app, mut events) = (app.clone(), core.listen());
    tauri::async_runtime::spawn(async move {
        loop {
            match events.recv().await {
                Ok(e) if e.kind == "dictation" && ["done", "failed", "cancelled"].iter().any(|s| e.data["state"] == *s) => {
                    tokio::time::sleep(Duration::from_millis(if e.data["state"] == "failed" { 2500 } else { 700 })).await;
                    if !core.ear.listening()
                        && let Some(w) = app.get_webview_window("ear")
                    {
                        let _ = w.hide();
                    }
                }
                Ok(_) | Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {}
                Err(_) => return,
            }
        }
    });
}

fn register(app: &AppHandle, key: &str) -> Result<(), String> {
    let s = Shortcut::from_str(key).map_err(|e| e.to_string())?;
    let g = app.global_shortcut();
    let _ = g.unregister_all();
    g.register(s).map_err(|e| e.to_string())?;
    *ACTIVE.lock().unwrap_or_else(|e| e.into_inner()) = key.into();
    Ok(())
}

#[tauri::command]
pub fn dictation_key() -> String {
    ACTIVE.lock().unwrap_or_else(|e| e.into_inner()).clone()
}
/// Changes the key. If another app already has it, the old one stays.
#[tauri::command]
pub fn set_dictation_key(app: AppHandle, core: State<Arc<Core>>, key: String) -> Result<String, String> {
    let before = dictation_key();
    if let Err(e) = register(&app, &key) {
        let _ = register(&app, &before);
        return Err(format!("{key} cannot be used. Another app may have it. ({e})"));
    }
    core.db.set_kv("setting.dictationKey", &json!(key)).map_err(|e| e.to_string())?;
    Ok(key)
}

/// A small bar at the bottom of the screen. It never takes the keyboard away from the app you are in.
fn overlay<R: Runtime>(app: &AppHandle<R>) {
    let (w, h) = (460.0, 92.0);
    let place = |win: &tauri::WebviewWindow<R>| {
        if let Ok(Some(m)) = win.primary_monitor() {
            let (s, p, k) = (m.size(), m.position(), m.scale_factor());
            let x = f64::from(p.x) + (f64::from(s.width) - w * k) / 2.0;
            let y = f64::from(p.y) + f64::from(s.height) - (h + 76.0) * k;
            let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
        }
    };
    if let Some(win) = app.get_webview_window("ear") {
        place(&win);
        let _ = win.show();
        return;
    }
    let made = WebviewWindowBuilder::new(app, "ear", WebviewUrl::App("index.html#/ear".into()))
        .title("null is listening")
        .inner_size(w, h)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .shadow(true)
        .visible(false);
    #[cfg(windows)]
    let made =
        made.additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --force_low_power_gpu --autoplay-policy=no-user-gesture-required");
    match made.build() {
        Ok(win) => {
            place(&win);
            let _ = win.show();
        }
        Err(e) => tracing::warn!("no dictation window: {e}"),
    }
}

/// Puts the text in through the clipboard, because that is quick and works for every language. The old clipboard comes back.
fn type_out(text: &str) -> anyhow::Result<()> {
    use enigo::{Direction, Enigo, Key, Keyboard, Settings};
    let mut board = arboard::Clipboard::new()?;
    let before = board.get_text().ok();
    board.set_text(text)?;
    let mut keys = Enigo::new(&Settings::default())?;
    // the fingers may still be on the dictation key
    for k in [Key::Control, Key::Alt, Key::Shift, Key::Meta] {
        let _ = keys.key(k, Direction::Release);
    }
    std::thread::sleep(Duration::from_millis(60));
    let hold = if cfg!(target_os = "macos") { Key::Meta } else { Key::Control };
    keys.key(hold, Direction::Press)?;
    #[cfg(windows)]
    let pressed = keys.key(Key::V, Direction::Click);
    #[cfg(not(windows))]
    let pressed = keys.key(Key::Unicode('v'), Direction::Click);
    keys.key(hold, Direction::Release)?;
    pressed?;
    if let Some(old) = before {
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(600)); // slow apps read the clipboard late
            let _ = arboard::Clipboard::new().and_then(|mut b| b.set_text(old));
        });
    }
    Ok(())
}

/// The program that has the keyboard, for its own writing style.
#[cfg(windows)]
fn foreground() -> Option<String> {
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW},
        UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
    };
    unsafe {
        let (mut pid, mut buf, mut len) = (0u32, [0u16; 1024], 1024u32);
        GetWindowThreadProcessId(GetForegroundWindow(), &mut pid);
        let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if p.is_null() {
            return None;
        }
        let ok = QueryFullProcessImageNameW(p, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(p);
        (ok != 0).then(|| String::from_utf16_lossy(&buf[..len as usize])).and_then(|s| s.rsplit('\\').next().map(|n| n.trim_end_matches(".exe").to_string()))
    }
}
#[cfg(not(windows))]
fn foreground() -> Option<String> {
    None
}
