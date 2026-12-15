// No console window on Windows. `null mcp` still works, because agents talk to it through pipes.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod dictate;
mod update;

use null_core::{Core, paths::Paths, types::JobState};
use serde_json::{Value, json};
use std::{sync::Arc, time::Duration};
use tauri::{
    AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

type Lab<'a> = State<'a, Arc<Core>>;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("mcp") => talk_to_agent(&args[1..]),
        Some("--version" | "-V") => println!("null {}", env!("CARGO_PKG_VERSION")),
        _ => open(args.iter().any(|a| a == "--hidden")),
    }
}

/// `null mcp --agent <name>`: a bridge between an agent and the running app. It is not a second null.
fn talk_to_agent(args: &[String]) {
    let name = args.iter().position(|a| a == "--agent").and_then(|i| args.get(i + 1)).cloned().unwrap_or_default();
    let launch = || {
        let mut c = std::process::Command::new(std::env::current_exe()?);
        c.arg("--hidden").stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0000_0008 | 0x0000_0200); // detached, so it outlives the agent
        c.spawn()?;
        Ok(())
    };
    if let Err(e) = tauri::async_runtime::block_on(null_core::mcp::stdio(&name, launch)) {
        eprintln!("{e:#}");
        std::process::exit(1);
    }
}

/// Writes what happens to a log file, which is the first thing to look at when something goes wrong.
fn keep_log(paths: &Paths) {
    let _ = std::fs::create_dir_all(paths.logs());
    let file = paths.logs().join("null.log");
    if std::fs::metadata(&file).is_ok_and(|m| m.len() > 5_000_000) {
        let _ = std::fs::rename(&file, file.with_extension("old.log"));
    }
    if let Ok(f) = std::fs::OpenOptions::new().create(true).append(true).open(file) {
        let filter = tracing_subscriber::EnvFilter::new("info,null_core=info");
        tracing_subscriber::fmt().with_env_filter(filter).with_ansi(false).with_writer(std::sync::Mutex::new(f)).init();
    }
    std::panic::set_hook(Box::new(|p| tracing::error!("{p}")));
}

fn open(hidden: bool) {
    let app = tauri::Builder::default()
        // first, so that a second start ends before it touches anything and shows the running window instead
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !args.iter().any(|a| a == "--hidden") {
                show(app);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(dictate::shortcut())
        .invoke_handler(tauri::generate_handler![
            connection,
            choose_folder,
            show_file,
            open_folder,
            open_link,
            program,
            background,
            dictate::dictation_key,
            dictate::set_dictation_key,
            update::update_state,
            update::update_check,
            update::update_auto,
            update::update_get,
            update::update_now,
        ])
        .setup(move |app| {
            let paths = Paths::find();
            keep_log(&paths);
            tracing::info!("null {} starts in {}", env!("CARGO_PKG_VERSION"), paths.home.display());
            match tauri::async_runtime::block_on(async {
                let core = Core::open(paths.clone()).await?;
                if let Some(c) = &core {
                    c.start(None).await?;
                }
                anyhow::Ok(core)
            }) {
                Ok(Some(core)) => {
                    app.manage(core);
                    app.manage(update::Updater::default());
                }
                // another kind of null, such as one started from the source code, has this folder
                Ok(None) => {
                    return stop(app.handle(), "null is already running", &format!("Another null uses the folder {}. Close that one first.", paths.home.display()));
                }
                Err(e) => return stop(app.handle(), "null cannot start", &format!("{e:#}")),
            }
            window(app.handle(), !hidden)?;
            tray(app.handle())?;
            dictate::begin(app.handle());
            update::begin(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!());
    let app = match app {
        Ok(a) => a,
        Err(e) => {
            tracing::error!("{e}");
            eprintln!("null could not open: {e}");
            std::process::exit(1);
        }
    };
    app.run(|app, event| match event {
        tauri::RunEvent::Exit => {
            if let Some(core) = app.try_state::<Arc<Core>>() {
                // the timer must be made inside the runtime, or closing ends in a crash
                let _ = tauri::async_runtime::block_on(async { tokio::time::timeout(Duration::from_secs(12), core.close()).await });
            }
        }
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => show(app),
        _ => {}
    });
}

fn stop(app: &AppHandle, title: &str, why: &str) -> Result<(), Box<dyn std::error::Error>> {
    tracing::error!("{title}: {why}");
    app.dialog().message(why).title(title).kind(MessageDialogKind::Error).buttons(MessageDialogButtons::Ok).blocking_show();
    std::process::exit(1);
}

fn window(app: &AppHandle, visible: bool) -> tauri::Result<()> {
    let w = WebviewWindowBuilder::new(app, "main", WebviewUrl::default()).title("null").inner_size(1360.0, 860.0).min_inner_size(980.0, 620.0).visible(false).center();
    // the window is drawn by the weaker graphics chip where there are two, so the strong one is free for models
    #[cfg(windows)]
    let w = w.additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --force_low_power_gpu --autoplay-policy=no-user-gesture-required");
    // files dropped on the window go to the page, which knows what to do with them
    let w = w.disable_drag_drop_handler().background_color(tauri::window::Color(232, 234, 234, 255)).build()?;
    if visible {
        let _ = w.show();
        let _ = w.set_focus();
    }
    let handle = app.clone();
    w.on_window_event(move |e| {
        if let WindowEvent::CloseRequested { api, .. } = e {
            // work and dictation go on without the window
            if stays(&handle) {
                api.prevent_close();
                if let Some(w) = handle.get_webview_window("main") {
                    let _ = w.hide();
                }
            } else {
                handle.exit(0);
            }
        }
    });
    Ok(())
}

pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Whether closing the window leaves null running in the tray.
fn stays(app: &AppHandle) -> bool {
    let core = app.state::<Arc<Core>>();
    let wanted = core.db.kv("setting.background").and_then(|v| v.as_bool()).unwrap_or(true);
    wanted || core.downloads.busy() || core.jobs.all().iter().any(|j| matches!(j.state, JobState::Running | JobState::Queued) && j.waiting.is_none())
}

fn tray(app: &AppHandle) -> tauri::Result<()> {
    let (open, quit) = (MenuItem::with_id(app, "open", "Open null", true, None::<&str>)?, MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?);
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut t = TrayIconBuilder::with_id("null").tooltip("null").menu(&menu).show_menu_on_left_click(false);
    if let Some(i) = app.default_window_icon() {
        t = t.icon(i.clone());
    }
    let made = t
        .on_menu_event(|app, e| match e.id().as_ref() {
            "quit" => app.exit(0),
            _ => show(app),
        })
        .on_tray_icon_event(|t, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show(t.app_handle());
            }
        })
        .build(app);
    if let Err(e) = made {
        tracing::warn!("no tray icon: {e}"); // some Linux desktops have none
    }
    Ok(())
}

// ---------------------------------------------------------------------- what only a desktop app can do
/// How the page reaches the core. The key is new at every start and never leaves this computer.
#[tauri::command]
fn connection(core: Lab) -> Value {
    json!({"port": core.port(), "key": core.key})
}
#[tauri::command]
async fn choose_folder(app: AppHandle, title: String) -> Option<String> {
    let (send, answer) = tokio::sync::oneshot::channel();
    app.dialog().file().set_title(title).pick_folder(move |f| {
        let _ = send.send(f);
    });
    answer.await.ok().flatten().and_then(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned())
}
#[tauri::command]
fn show_file(app: AppHandle, path: String) -> Result<(), String> {
    app.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}
#[tauri::command]
fn open_folder(app: AppHandle, core: Lab, name: String) -> Result<(), String> {
    let p = core.folder(&name).ok_or("unknown folder")?;
    app.opener().open_path(p.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}
#[tauri::command]
fn open_link(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only web pages can be opened.".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}
/// The command an agent must run. On Linux an AppImage moves at every start, so its own file counts.
#[tauri::command]
fn program() -> String {
    std::env::var("APPIMAGE").ok().or_else(|| Some(std::env::current_exe().ok()?.to_string_lossy().into_owned())).unwrap_or_else(|| "null".into())
}
/// Reads or changes whether null stays in the tray when its window is closed.
#[tauri::command]
fn background(core: Lab, on: Option<bool>) -> bool {
    if let Some(on) = on {
        let _ = core.db.set_kv("setting.background", &json!(on));
    }
    core.db.kv("setting.background").and_then(|v| v.as_bool()).unwrap_or(true)
}
