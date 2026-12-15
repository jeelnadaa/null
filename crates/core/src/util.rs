//! Small shared helpers.
use std::{
    ffi::OsStr,
    time::{SystemTime, UNIX_EPOCH},
};

pub fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}
pub fn id(prefix: &str) -> String {
    format!("{prefix}-{:x}{:04x}", now(), rand::random::<u16>())
}

/// A child process that never flashes a console window on Windows and dies with us.
pub fn command(program: impl AsRef<OsStr>) -> tokio::process::Command {
    let mut c = tokio::process::Command::new(program);
    c.kill_on_drop(true).stdin(std::process::Stdio::null());
    #[cfg(windows)]
    c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    #[cfg(target_os = "linux")]
    unsafe {
        c.pre_exec(|| {
            libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL);
            Ok(())
        });
    }
    c
}

/// Runs a short command and returns what it printed, or nothing if it failed or took too long.
pub async fn output(program: &str, args: &[&str]) -> Option<String> {
    let run = command(program).args(args).output();
    let o = tokio::time::timeout(std::time::Duration::from_secs(8), run).await.ok()?.ok()?;
    o.status.success().then(|| String::from_utf8_lossy(&o.stdout).into_owned())
}

pub async fn free_port() -> std::io::Result<u16> {
    Ok(tokio::net::TcpListener::bind("127.0.0.1:0").await?.local_addr()?.port())
}

pub fn gb(n: u64) -> String {
    format!("{:.1} GB", n as f64 / 1e9)
}
/// A size in the unit that reads best: 520 KB, 12 MB, 3.4 GB.
pub fn size(n: u64) -> String {
    match n {
        0..1_000_000 => format!("{} KB", n.div_ceil(1000).max(1)),
        1_000_000..1_000_000_000 => format!("{:.0} MB", n as f64 / 1e6),
        _ => gb(n),
    }
}

/// Stops a process and everything it started. Python engines start helpers of their own.
pub async fn stop_tree(child: &mut tokio::process::Child) {
    #[cfg(windows)]
    if let Some(pid) = child.id() {
        let _ = command("taskkill").args(["/PID", &pid.to_string(), "/T", "/F"]).output().await;
    }
    let _ = child.kill().await;
}
