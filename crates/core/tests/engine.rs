//! Downloads the smallest engine, checks it, unpacks it and starts it. Slow and needs a connection, so it only runs when asked:
//! cargo test -p null-core --test engine -- --ignored
use null_core::{Core, capabilities::Engine, engines::install, paths::Paths};
use std::time::Duration;

#[tokio::test]
#[ignore = "downloads about 40 MB"]
async fn the_language_engine_installs_and_starts() {
    let dir = tempfile::tempdir().unwrap();
    // set before anything else runs in this test program
    unsafe {
        std::env::set_var("NULL_PERSONAL", dir.path().join("personal"));
        std::env::set_var("NULL_BACKEND", "cpu");
    }
    let core = Core::open(Paths::at(dir.path().join("home"))).await.unwrap().unwrap();
    let mut events = core.listen();
    core.installer.install(&core, Engine::Llama);
    let (mut bars, limit) = (vec![], tokio::time::Instant::now() + Duration::from_secs(600));
    loop {
        let e = tokio::time::timeout_at(limit, events.recv()).await.expect("in time").unwrap();
        if e.kind != "engine" {
            continue;
        }
        bars.push(e.data["frac"].as_f64().unwrap());
        match e.data["state"].as_str() {
            Some("ready") => break,
            Some("failed") => panic!("{}", e.data["error"]),
            _ => {}
        }
    }
    assert!(bars.windows(2).all(|w| w[1] >= w[0]), "the bar went back: {bars:?}");
    let program = install::llama_server(&core.paths.engines().join("llama")).expect("the program is there");
    let out = std::process::Command::new(&program).arg("--version").output().unwrap();
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    assert!(core.installer.ready(Engine::Llama));
}
