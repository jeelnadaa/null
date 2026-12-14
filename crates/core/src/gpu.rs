//! Finds the graphics card, reads its live state, and says in plain words whether null can use it.
use crate::util;
use serde::Serialize;

#[derive(Clone, Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Gpu {
    /// nvidia, amd, intel, apple or other
    pub vendor: String,
    pub name: String,
    pub vram_mb: u64,
    pub used_mb: u64,
    pub driver: String,
    pub temp: Option<u32>,
    pub power: Option<f32>,
    pub power_limit: Option<f32>,
    pub load: Option<u32>,
    /// the card is slowing itself down because it is hot
    pub hot: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct Check {
    pub id: &'static str,
    pub ok: bool,
    pub title: String,
    pub detail: String,
    pub fix: Vec<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Verdict {
    /// ready, limited or none
    pub level: &'static str,
    pub title: String,
    pub detail: String,
    pub checks: Vec<Check>,
    /// which PyTorch build to install: cuda, rocm, mps or cpu
    pub backend: &'static str,
}

/// CUDA 13.0 builds need this driver branch or newer.
const DRIVER: u32 = 580;

/// Asks nvidia-smi for one line per card.
pub const QUERY: [&str; 2] = [
    "--query-gpu=name,memory.total,memory.used,driver_version,temperature.gpu,power.draw,enforced.power.limit,utilization.gpu,clocks_event_reasons.sw_thermal_slowdown,clocks_event_reasons.hw_thermal_slowdown",
    "--format=csv,noheader,nounits",
];

pub async fn nvidia() -> Vec<Gpu> {
    util::output("nvidia-smi", &QUERY).await.map(|s| s.lines().filter_map(read).collect()).unwrap_or_default()
}

pub fn read(line: &str) -> Option<Gpu> {
    let f: Vec<&str> = line.split(',').map(str::trim).collect();
    (f.len() >= 10).then(|| Gpu {
        vendor: "nvidia".into(),
        name: f[0].replace("NVIDIA GeForce ", "").replace("NVIDIA ", "").replace(" GPU", ""),
        vram_mb: f[1].parse().unwrap_or(0),
        used_mb: f[2].parse().unwrap_or(0),
        driver: f[3].into(),
        temp: f[4].parse().ok(),
        power: f[5].parse().ok(),
        power_limit: f[6].parse().ok(),
        load: f[7].parse().ok(),
        hot: f[8] == "Active" || f[9] == "Active",
    })
}

fn vendor_of(name: &str) -> &'static str {
    let n = name.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| n.contains(w));
    if has(&["nvidia", "geforce"]) {
        "nvidia"
    } else if has(&["amd", "radeon"]) {
        "amd"
    } else if has(&["intel"]) {
        "intel"
    } else if has(&["apple"]) {
        "apple"
    } else {
        "other"
    }
}

/// Card names as the operating system lists them, with memory where it is known.
async fn system_names() -> Vec<(String, u64)> {
    let lines = |s: Option<String>| s.unwrap_or_default().lines().map(|l| (l.trim().to_string(), 0)).collect::<Vec<_>>();
    if cfg!(windows) {
        let script = "Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }";
        lines(util::output("powershell", &["-NoProfile", "-Command", script]).await)
    } else if cfg!(target_os = "macos") {
        let chip = util::output("sysctl", &["-n", "machdep.cpu.brand_string"]).await.unwrap_or_default().trim().to_string();
        let mem = util::output("sysctl", &["-n", "hw.memsize"]).await.and_then(|s| s.trim().parse::<u64>().ok()).unwrap_or(0) >> 20;
        // macOS lets the graphics cores use about three quarters of memory
        if chip.starts_with("Apple") { vec![(chip, mem * 3 / 4)] } else { vec![] }
    } else {
        let script = "lspci 2>/dev/null | grep -iE 'vga|3d|display' | sed 's/^[^:]*:[^:]*: //'";
        lines(util::output("sh", &["-c", script]).await)
    }
}

/// Every card in the computer, including the ones null cannot use. Slower, so it runs once.
pub async fn all() -> Vec<Gpu> {
    let mut found = nvidia().await;
    let answered = !found.is_empty();
    for (name, vram_mb) in system_names().await {
        let vendor = vendor_of(&name);
        let pretend = ["Basic", "Remote", "Virtual"].iter().any(|w| name.contains(w));
        if name.is_empty() || pretend || (vendor == "nvidia" && answered) {
            continue;
        }
        found.push(Gpu { vendor: vendor.into(), name, vram_mb, ..Default::default() });
    }
    found
}

/// What the computer has besides its graphics card.
#[derive(Clone, Copy, Debug, Default)]
pub struct Rest {
    pub ram_mb: u64,
    pub page_mb: u64,
    pub disk_free: u64,
    pub battery: bool,
}

pub fn judge(gpus: &[Gpu], rest: Rest) -> Verdict {
    // a card without memory was seen by the system, but its driver does not answer
    let usable = |g: &&Gpu| g.vram_mb > 0 && ["nvidia", "apple"].contains(&g.vendor.as_str()) || (g.vendor == "amd" && cfg!(target_os = "linux"));
    let best = gpus.iter().filter(usable).max_by_key(|g| g.vram_mb);
    let gb = |mb: u64| format!("{:.0} GB", mb as f64 / 1024.0);
    let mut checks: Vec<Check> = vec![];
    let mut add = |id, ok, title: String, detail: String, fix: &[&str]| {
        let fix = if ok { vec![] } else { fix.iter().map(|s| s.to_string()).collect() };
        checks.push(Check { id, ok, title, detail, fix });
    };

    if let Some(g) = best {
        let memory = if g.vram_mb > 0 { format!("{} of graphics memory", gb(g.vram_mb)) } else { "Memory size is not reported".into() };
        add("card", true, g.name.clone(), memory, &[]);
        if g.vendor == "nvidia" {
            let major: u32 = g.driver.split('.').next().and_then(|s| s.parse().ok()).unwrap_or(0);
            let ok = major >= DRIVER;
            add(
                "driver",
                ok,
                format!("Driver {} is {}", g.driver, if ok { "new enough" } else { "too old" }),
                format!("The engines need version {DRIVER} or newer."),
                &["Get the newest driver from nvidia.com/drivers, or with the NVIDIA app.", "Restart the computer, then check again."],
            );
        }
        let ok = g.vram_mb >= 5800 || (g.vram_mb == 0 && g.vendor == "amd");
        add(
            "memory",
            ok,
            if ok { "Enough graphics memory" } else { "Little graphics memory" }.into(),
            if ok { "Large models load in parts, so they fit." } else { "Video and 3D will probably not fit." }.into(),
            &["Choose the models marked small in the Models screen."],
        );
        if g.hot {
            let (t, p, l) = (g.temp.unwrap_or(0), g.power.unwrap_or(0.0), g.power_limit.unwrap_or(0.0));
            add(
                "heat",
                false,
                "The card is slowing itself down".into(),
                format!("It is at {t} °C and using {p:.0} of {l:.0} W, so jobs take longer."),
                &[
                    "Raise the back of the laptop, or use a stand with a fan.",
                    "Choose the performance or maximum fan mode in the maker's app.",
                    "Clean dust from the vents if this happens often.",
                ],
            );
        }
        if rest.battery {
            add(
                "power",
                false,
                "Running on battery".into(),
                "Laptops give the graphics card much less power on battery.".into(),
                &["Plug in the charger for full speed."],
            );
        }
    } else if gpus.iter().any(|g| g.vendor == "nvidia") {
        add(
            "card",
            false,
            "Your NVIDIA card is not answering".into(),
            "The computer sees the card, but its driver does not respond.".into(),
            &[
                "Install the newest driver from nvidia.com/drivers, then restart the computer.",
                "On a laptop, plug in the charger and choose the hybrid or performance graphics mode in the maker's app.",
                "On Linux, check that nvidia-smi works in a terminal.",
            ],
        );
    } else {
        let seen = gpus.first().map(|g| format!("null found {}, which its engines cannot use on this system.", g.name));
        add(
            "card",
            false,
            "No usable graphics card".into(),
            seen.unwrap_or_else(|| "No graphics card was found.".into()),
            &[
                "null needs an NVIDIA card with 6 GB or more, or a Mac with Apple silicon. On Linux, recent AMD cards also work.",
                "For an external card, connect it before you start the computer, then open null again.",
                "Without one, speech, dictation and small language models still run on the processor.",
            ],
        );
    }

    // installed memory reads slightly low, because the firmware keeps some
    let roomy = rest.ram_mb >= 31_000;
    let ok = rest.ram_mb >= 15_000;
    let ram = if roomy {
        "Enough for every model."
    } else if ok {
        "Enough. With 32 GB, large models would load faster."
    } else {
        "Large models will be very slow with less than 16 GB."
    };
    add("ram", ok, format!("{} of memory", gb(rest.ram_mb + 400)), ram.into(), &["Close other apps while large jobs run."]);
    if cfg!(windows) && !roomy {
        let ok = rest.page_mb >= 16_000;
        add(
            "page",
            ok,
            if ok { "Page file is large enough" } else { "Small page file" }.into(),
            format!("It is {} now. Large models need room to spill over.", gb(rest.page_mb)),
            &[
                "Open Start and search for “View advanced system settings”.",
                "Choose Performance, Settings, Advanced, then Change under Virtual memory.",
                "Turn off automatic management, pick your fastest drive, set both sizes to 32768 MB, and restart.",
            ],
        );
    }
    add(
        "disk",
        rest.disk_free > 60_000_000_000,
        format!("{} free for models", util::gb(rest.disk_free)),
        "A useful first set takes about 50 GB.".into(),
        &["Choose a folder on a larger drive in Settings."],
    );

    let failed = |id: &str| checks.iter().any(|c| c.id == id && !c.ok);
    let (level, title, detail) = if failed("card") {
        ("none", checks[0].title.clone(), "You can still use speech, dictation and small language models.")
    } else if failed("driver") {
        ("limited", "Your graphics driver needs an update".into(), "Update it first. The engines will not start without it.")
    } else if failed("memory") {
        ("limited", "Ready for small models".into(), "Your card works, but it has little memory.")
    } else {
        ("ready", format!("{} is ready", checks[0].title), "null will use it for everything heavy.")
    };
    let backend = match best.map(|g| g.vendor.as_str()) {
        Some("nvidia") => "cuda",
        Some("apple") => "mps",
        Some("amd") => "rocm",
        _ => "cpu",
    };
    Verdict { level, title, detail: detail.into(), checks, backend }
}

/// Charging state, where the system reports one. Desktops count as plugged in.
pub async fn on_battery() -> bool {
    let (program, args, sign): (_, &[&str], _) = if cfg!(windows) {
        ("powershell", &["-NoProfile", "-Command", "(Get-CimInstance Win32_Battery).BatteryStatus"], "1")
    } else if cfg!(target_os = "macos") {
        ("sh", &["-c", "pmset -g batt | grep -c 'Battery Power'"], "1")
    } else {
        ("sh", &["-c", "cat /sys/class/power_supply/A*/online 2>/dev/null | head -1"], "0")
    };
    util::output(program, args).await.is_some_and(|s| s.trim() == sign)
}

#[cfg(test)]
mod tests {
    use super::*;
    const PC: Rest = Rest { ram_mb: 16_000, page_mb: 6_400, disk_free: 200_000_000_000, battery: false };

    #[test]
    fn reads_a_hot_laptop_card() {
        let g = read("NVIDIA GeForce RTX 3070 Ti Laptop GPU, 8192, 282, 617.14, 87, 53.31, 140.00, 98, Active, Not Active").unwrap();
        assert_eq!((g.name.as_str(), g.vram_mb, g.temp, g.hot), ("RTX 3070 Ti Laptop", 8192, Some(87), true));
        let v = judge(&[g], PC);
        assert_eq!((v.level, v.backend), ("ready", "cuda"));
        assert!(v.checks.iter().any(|c| c.id == "heat" && !c.fix.is_empty()));
    }
    #[test]
    fn an_old_driver_limits() {
        let old = Gpu { vendor: "nvidia".into(), name: "GTX 1080".into(), vram_mb: 8192, driver: "470.10".into(), ..Default::default() };
        let v = judge(&[old], PC);
        assert_eq!(v.level, "limited");
        assert!(v.checks.iter().any(|c| c.id == "driver" && !c.ok && !c.fix.is_empty()));
    }
    #[test]
    fn a_silent_or_missing_card_is_explained() {
        let silent = Gpu { vendor: "nvidia".into(), name: "NVIDIA GeForce RTX 4060".into(), ..Default::default() };
        for gpus in [vec![], vec![silent]] {
            let v = judge(&gpus, PC);
            assert_eq!((v.level, v.backend), ("none", "cpu"));
            assert!(!v.checks[0].fix.is_empty());
        }
    }
    #[test]
    fn apple_silicon_works() {
        let m3 = Gpu { vendor: "apple".into(), name: "Apple M3".into(), vram_mb: 18_000, ..Default::default() };
        assert_eq!(judge(&[m3], Rest { ram_mb: 24_000, ..PC }).backend, "mps");
    }
}
