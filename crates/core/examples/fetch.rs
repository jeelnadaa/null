//! Fetches one address the way the core does and prints every reason it fails. For network problems.
#[tokio::main]
async fn main() {
    let url = std::env::args().nth(1).unwrap_or_else(|| "https://github.com/jeelnadaa/null/releases/latest/download/latest.json".into());
    let c = reqwest::Client::builder().connect_timeout(std::time::Duration::from_secs(20)).build().unwrap();
    let t = std::time::Instant::now();
    match c.get(&url).send().await {
        Ok(r) => println!("{} after {:?} from {}", r.status(), t.elapsed(), r.url()),
        Err(e) => {
            let mut s: Option<&dyn std::error::Error> = Some(&e);
            while let Some(x) = s {
                println!("  {x}");
                s = x.source();
            }
            println!("after {:?}", t.elapsed());
        }
    }
}
