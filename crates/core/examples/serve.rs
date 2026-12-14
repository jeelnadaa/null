//! The core without a window, for development: `cargo run --example serve`. Prints the port and the key.
use null_core::{Core, paths::Paths};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt().with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into())).init();
    let Some(core) = Core::open(Paths::find()).await? else {
        println!("null is already running on this folder.");
        std::process::exit(3);
    };
    let port = core.start(std::env::var("PORT").ok().and_then(|p| p.parse().ok())).await?;
    println!("ready port={port} home={}", core.paths.home.display());
    tokio::signal::ctrl_c().await?;
    core.close().await;
    Ok(())
}
