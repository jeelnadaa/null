//! Speak in any app. The microphone is read here, words appear while you talk, and nothing is kept unless you ask.
use crate::{Core, engines::llama::Llama, engines::worker::Worker, util};
use anyhow::{Result, anyhow, bail};
use base64::{Engine as _, prelude::BASE64_STANDARD};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};
use tokio::sync::mpsc;

const MODEL: &str = "nemotron-streaming";
const CLEANER: &str = "herald-cleanup";
/// A muted microphone stays below this (-60 dB) nearly all the time: one measured here passed it in 1 to 7% of its
/// sound, while starting up. A working one hears the room. It only matters when nothing at all was understood.
const SILENT: f32 = 0.001;
const RATE: f64 = 16_000.0;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// exact, clean or polished
    pub level: String,
    /// empty means that the model decides
    pub language: String,
    pub words: Vec<String>,
    /// what is said, and what is written instead
    pub snippets: Vec<(String, String)>,
    /// a level for each kind of app
    pub styles: std::collections::BTreeMap<String, String>,
    pub history: bool,
    pub microphone: Option<String>,
}
impl Default for Settings {
    fn default() -> Self {
        let styles = [("Mail", "polished"), ("Chat apps", "clean"), ("Code editor", "exact"), ("Terminal", "exact"), ("Browser", "clean")];
        Self {
            level: "clean".into(),
            language: String::new(),
            words: vec![],
            snippets: vec![],
            styles: styles.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect(),
            history: true,
            microphone: None,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Said {
    pub id: String,
    pub at: i64,
    pub text: String,
    pub raw: String,
    pub app: String,
    pub words: usize,
    pub seconds: f64,
}

enum Order {
    Finish,
    Cancel,
}
/// Puts text into the app that has the keyboard. The desktop shell provides this.
type Typist = Box<dyn Fn(&str) -> Result<()> + Send + Sync>;

#[derive(Default)]
pub struct Ear {
    orders: Mutex<Option<mpsc::UnboundedSender<Order>>>,
    worker: tokio::sync::Mutex<Option<Worker>>,
    cleaner: tokio::sync::Mutex<Option<(Llama, Instant)>>,
    pub typist: OnceLock<Typist>,
}

impl Ear {
    pub fn listening(&self) -> bool {
        self.orders.lock().unwrap_or_else(|e| e.into_inner()).is_some()
    }
    fn order(&self, o: Order) -> bool {
        self.orders.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_some_and(|s| s.send(o).is_ok())
    }
    pub fn finish(&self) -> bool {
        self.order(Order::Finish)
    }
    pub fn cancel(&self) -> bool {
        self.order(Order::Cancel)
    }
    pub async fn stop(&self) {
        self.cancel();
        if let Ok(mut w) = tokio::time::timeout(Duration::from_secs(1), self.worker.lock()).await {
            *w = None;
        }
        if let Ok(mut c) = tokio::time::timeout(Duration::from_secs(1), self.cleaner.lock()).await
            && let Some((mut l, _)) = c.take()
        {
            l.stop().await;
        }
    }
}

impl Core {
    pub fn dictation_settings(&self) -> Settings {
        self.db.kv("dictation").and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default()
    }
    pub fn dictations(&self) -> Result<Vec<Said>> {
        self.db.query("SELECT data FROM dictations ORDER BY at DESC LIMIT 500", [])
    }
    /// What must be downloaded before dictation works. Empty when it is ready.
    pub fn dictation_needs(&self) -> Vec<String> {
        let mut n = vec![];
        if !self.downloads.ready(MODEL) {
            n.push(format!("model:{MODEL}"));
        }
        if !self.installer.ready(crate::capabilities::Engine::Voice) {
            n.push("engine:voice".into());
        }
        n
    }

    /// Starts listening. `app` is the program that will receive the words; nothing means null's own prompt box.
    pub fn dictate(self: &Arc<Self>, app: Option<String>) -> Result<()> {
        if self.ear.listening() {
            return Ok(());
        }
        if !self.dictation_needs().is_empty() {
            bail!("Dictation needs its speech model first.");
        }
        let (send, orders) = mpsc::unbounded_channel();
        *self.ear.orders.lock().unwrap_or_else(|e| e.into_inner()) = Some(send);
        let core = self.clone();
        tokio::spawn(async move {
            core.emit("dictation", json!({"state": "starting"}));
            let result = core.listen_in(app, orders).await;
            *core.ear.orders.lock().unwrap_or_else(|e| e.into_inner()) = None;
            if let Err(e) = result {
                tracing::warn!("dictation: {e:#}");
                *core.ear.worker.lock().await = None; // start fresh next time
                core.emit("dictation", json!({"state": "failed", "error": e.to_string()}));
            }
        });
        Ok(())
    }

    async fn listen_in(self: &Arc<Self>, app: Option<String>, mut orders: mpsc::UnboundedReceiver<Order>) -> Result<()> {
        let s = self.dictation_settings();
        let kind = app.as_deref().map(kind_of);
        let level = kind.and_then(|k| s.styles.get(k)).unwrap_or(&s.level).clone();
        // open the microphone first, so that no word is lost while the model loads
        let Microphone { name, mut sound, _off } = Microphone::open(s.microphone.clone())?;
        self.emit("dictation", json!({"state": "listening", "level": level, "device": name}));
        if level != "exact" {
            let core = self.clone(); // it loads while you speak
            tokio::spawn(async move {
                if let Err(e) = core.prepare_cleaner().await {
                    tracing::warn!("no clean-up: {e:#}");
                }
            });
        }
        let mut guard = self.ear.worker.lock().await;
        if guard.as_mut().is_none_or(|w| !w.alive()) {
            *guard = Some(Worker::start(self).await?);
        }
        let w = guard.as_mut().unwrap();
        let file = crate::registry::REGISTRY
            .model(MODEL)
            .and_then(|m| m.files.iter().find(|f| f.contains("nemotron")))
            .and_then(|f| self.downloads.locate(f))
            .ok_or_else(|| anyhow!("The speech model is missing."))?;
        let id = util::id("d");
        w.send(&json!({"id": id, "op": "listen", "model": file, "language": s.language, "vocabulary": s.words})).await?;

        let (mut waiting, mut text, mut heard, mut parts) = (Vec::<f32>::new(), String::new(), 0usize, 0usize);
        let began = Instant::now();
        let mut finishing = false;
        let raw = loop {
            tokio::select! {
                o = orders.recv(), if !finishing => match o {
                    Some(Order::Finish) => {
                        finishing = true;
                        while let Ok(x) = sound.try_recv() {
                            waiting.extend(x);
                        }
                        feed(w, &id, &mut waiting).await?;
                        w.send(&json!({"id": id, "op": "finish"})).await?;
                    }
                    _ => {
                        w.send(&json!({"id": id, "op": "finish"})).await?; // leaves the worker ready for next time
                        while w.read().await?.get("done").is_none() {}
                        self.emit("dictation", json!({"state": "cancelled"}));
                        return Ok(());
                    }
                },
                x = sound.recv(), if !finishing => match x {
                    Some(x) => {
                        let loud = x.iter().fold(0f32, |m, v| m.max(v.abs()));
                        (parts, heard) = (parts + 1, heard + usize::from(loud > SILENT));
                        self.emit("voice", json!(loud));
                        waiting.extend(x);
                        if waiting.len() >= 1600 {
                            feed(w, &id, &mut waiting).await?;
                        }
                        if began.elapsed() > Duration::from_secs(600) {
                            self.ear.finish(); // forgotten microphones stop after ten minutes
                        }
                    }
                    None => bail!("The microphone stopped."),
                },
                m = w.read() => {
                    let m = m?;
                    if m["id"] != json!(id) {
                        continue;
                    }
                    if let Some(e) = m["error"].as_str() {
                        bail!("{e}");
                    }
                    if let Some(d) = m.get("done") {
                        break d["text"].as_str().unwrap_or_default().to_string();
                    }
                    if let Some(t) = m["text"].as_str() {
                        text = t.into();
                        self.emit("dictation", json!({"state": "listening", "text": text, "sure": m["sure"]}));
                    }
                }
            }
        };
        drop(guard);
        drop(_off); // the microphone closes before anything else happens
        let raw = if raw.is_empty() { text } else { raw };
        // a working microphone always hears the room; one that sends nothing at all is muted or switched off
        if raw.trim().is_empty() && parts > 20 && heard * 10 < parts {
            bail!("{name} sent only silence. Check that it is not muted: many laptops have a key with a microphone on it, often with a small light, and some a switch.");
        }
        if raw.trim().is_empty() {
            self.emit("dictation", json!({"state": "done", "text": "", "raw": ""}));
            return Ok(());
        }
        let mut out = raw.trim().to_string();
        if level != "exact" {
            self.emit("dictation", json!({"state": "cleaning", "text": raw}));
            match self.clean(&raw, &level).await {
                Ok(t) => out = t,
                Err(e) => tracing::warn!("kept the exact words: {e:#}"),
            }
        }
        let out = expand(&out, &s.snippets);
        let seconds = began.elapsed().as_secs_f64();
        let said = Said {
            id,
            at: util::now(),
            words: out.split_whitespace().count(),
            text: out.clone(),
            raw: raw.clone(),
            app: app.clone().unwrap_or_else(|| "null".into()),
            seconds,
        };
        if s.history {
            self.db.put("dictations", &said.id, said.at, &said)?;
        }
        let mut typed = false;
        if app.is_some()
            && let Some(f) = self.ear.typist.get()
        {
            typed = f(&out).map_err(|e| tracing::warn!("could not type: {e:#}")).is_ok();
        }
        self.emit("dictation", json!({"state": "done", "text": out, "raw": raw, "said": said, "typed": typed, "forApp": app.is_some()}));
        Ok(())
    }

    /// Loads the small clean-up model. It uses the card only when no job needs it.
    async fn prepare_cleaner(self: &Arc<Self>) -> Result<()> {
        if !self.downloads.ready(CLEANER) || !self.installer.ready(crate::capabilities::Engine::Llama) {
            bail!("the clean-up model is not downloaded");
        }
        let mut c = self.ear.cleaner.lock().await;
        if let Some((l, used)) = c.as_mut()
            && l.alive()
        {
            *used = Instant::now();
            return Ok(());
        }
        let l = Llama::open(self, CLEANER, 4096, !self.jobs.busy() && self.backend() != "cpu").await?;
        *c = Some((l, Instant::now()));
        let core = self.clone();
        tokio::spawn(async move {
            // give the memory back after a quiet minute
            loop {
                tokio::time::sleep(Duration::from_secs(15)).await;
                let mut c = core.ear.cleaner.lock().await;
                match c.as_mut() {
                    None => return,
                    Some((_, used)) if used.elapsed() < Duration::from_secs(60) && !core.jobs.busy() => {}
                    Some(_) if core.ear.listening() => {}
                    Some((l, _)) => {
                        l.stop().await;
                        *c = None;
                        return;
                    }
                }
            }
        });
        Ok(())
    }

    async fn clean(self: &Arc<Self>, raw: &str, level: &str) -> Result<String> {
        self.prepare_cleaner().await?;
        let mut c = self.ear.cleaner.lock().await;
        let (l, used) = c.as_mut().ok_or_else(|| anyhow!("the clean-up model is not running"))?;
        // the model was trained on exactly this sentence
        let mut out = l.ask(self, "Clean up this dictation. Return only the cleaned text.", raw).await?;
        if level == "polished" {
            out = l
                .ask(self, "Rewrite this text so that it is shorter and clearer. Keep every fact, name and number. Return only the text.", &out)
                .await
                .ok()
                .filter(|t| faithful(&out, t))
                .unwrap_or(out);
        }
        *used = Instant::now();
        if !faithful(raw, &out) {
            bail!("the clean-up changed too much");
        }
        Ok(out)
    }
}

async fn feed(w: &mut Worker, id: &str, sound: &mut Vec<f32>) -> Result<()> {
    if sound.is_empty() {
        return Ok(());
    }
    let bytes: Vec<u8> = sound.drain(..).flat_map(f32::to_le_bytes).collect();
    w.send(&json!({"id": id, "op": "feed", "pcm": BASE64_STANDARD.encode(bytes)})).await
}

/// A clean-up may drop words, but an answer that is empty, much longer, or about something else is not a clean-up.
fn faithful(raw: &str, out: &str) -> bool {
    let words = |s: &str| s.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| w.len() > 3).map(String::from).collect::<Vec<_>>();
    let (a, b) = (words(raw), words(out));
    let known = b.iter().filter(|w| a.contains(w)).count();
    !out.trim().is_empty() && out.len() < raw.len() * 2 + 40 && known * 2 >= b.len()
}

/// Replaces the short names of snippets with their full text.
fn expand(text: &str, snippets: &[(String, String)]) -> String {
    let mut out = text.to_string();
    for (name, full) in snippets.iter().filter(|s| !s.0.trim().is_empty() && !s.1.is_empty()) {
        let name = name.trim().to_lowercase();
        // lower case can change the length of some letters, so only replace where it did not
        while let Some(at) = Some(out.to_lowercase()).filter(|l| l.len() == out.len()).and_then(|l| l.find(&name)) {
            let end = at + name.len();
            let letter = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
            if letter(out[..at].chars().next_back()) || letter(out[end..].chars().next()) || full.to_lowercase().contains(&name) {
                break;
            }
            // a snippet that is all that was said takes its full stop with it
            let end = if out[end..].trim() == "." && at == 0 { out.len() } else { end };
            out.replace_range(at..end, full);
        }
    }
    out
}

/// Which style an app gets, from the name of its program.
pub fn kind_of(app: &str) -> &'static str {
    let a = app.to_lowercase();
    let has = |names: &[&str]| names.iter().any(|n| a.contains(n));
    if has(&["outlook", "thunderbird", "mail"]) {
        "Mail"
    } else if has(&["slack", "discord", "whatsapp", "telegram", "teams", "signal", "messages"]) {
        "Chat apps"
    } else if has(&["terminal", "powershell", "cmd.exe", "conhost", "wezterm", "alacritty", "kitty", "konsole"]) {
        "Terminal"
    } else if has(&["code", "devenv", "idea", "webstorm", "pycharm", "rider", "cursor", "zed", "sublime", "notepad++", "nvim"]) {
        "Code editor"
    } else if has(&["chrome", "firefox", "msedge", "brave", "opera", "safari", "vivaldi", "arc"]) {
        "Browser"
    } else {
        "Other"
    }
}

/// The names of the microphones, for the settings.
pub fn microphones() -> Vec<String> {
    cpal::default_host().input_devices().map(|d| d.filter_map(|d| d.name().ok()).collect()).unwrap_or_default()
}

/// An open microphone, as 16 kHz mono. It lives on its own thread, because the system requires that.
struct Microphone {
    name: String,
    sound: mpsc::UnboundedReceiver<Vec<f32>>,
    /// the microphone stays open until this is dropped
    _off: std::sync::mpsc::Sender<()>,
}
impl Microphone {
    fn open(wanted: Option<String>) -> Result<Self> {
        let (send, sound) = mpsc::unbounded_channel();
        let (_off, closed) = std::sync::mpsc::channel::<()>();
        // test builds can listen to a recording (raw 16 kHz mono f32), so that no test ever opens a real microphone
        if cfg!(debug_assertions)
            && let Some(file) = std::env::var_os("NULL_TEST_SOUND")
        {
            let pcm: Vec<f32> = std::fs::read(file)?.as_chunks::<4>().0.iter().map(|b| f32::from_le_bytes(*b)).collect();
            std::thread::spawn(move || {
                for part in pcm.chunks(1600) {
                    let _ = send.send(part.to_vec());
                    std::thread::sleep(Duration::from_millis(100));
                }
                let _ = closed.recv();
            });
            return Ok(Self { name: "A recording".into(), sound, _off });
        }
        let (tell, told) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let opened = capture(wanted, send);
            match opened {
                Ok((stream, name)) => {
                    let _ = tell.send(Ok(name));
                    let _ = closed.recv(); // until told, or until the session ends
                    drop(stream);
                }
                Err(e) => {
                    let _ = tell.send(Err(e));
                }
            }
        });
        let name = told.recv_timeout(Duration::from_secs(5)).map_err(|_| anyhow!("The microphone did not start."))??;
        Ok(Self { name, sound, _off })
    }
}

fn capture(wanted: Option<String>, send: mpsc::UnboundedSender<Vec<f32>>) -> Result<(cpal::Stream, String)> {
    let host = cpal::default_host();
    let named = wanted.and_then(|w| host.input_devices().ok()?.find(|d| d.name().is_ok_and(|n| n == w)));
    let device = named.or_else(|| host.default_input_device()).ok_or_else(|| anyhow!("No microphone was found."))?;
    let blocked = |e: &dyn std::fmt::Display| anyhow!("The microphone could not be used. Check that apps may use it in your system's privacy settings. ({e})");
    let config = device.default_input_config().map_err(|e| blocked(&e))?;
    let (channels, from) = (config.channels() as usize, f64::from(config.sample_rate().0));
    let mut to16k = Resampler::new(from, channels);
    let oops = |e| tracing::warn!("microphone: {e}");
    macro_rules! stream {
        ($t:ty, $f:expr) => {
            device.build_input_stream(
                &config.config(),
                move |d: &[$t], _: &_| {
                    let _ = send.send(to16k.take(d.iter().map($f)));
                },
                oops,
                None,
            )
        };
    }
    let stream = match config.sample_format() {
        cpal::SampleFormat::F32 => stream!(f32, |v| *v),
        cpal::SampleFormat::I16 => stream!(i16, |v| f32::from(*v) / 32768.0),
        cpal::SampleFormat::U16 => stream!(u16, |v| (f32::from(*v) - 32768.0) / 32768.0),
        cpal::SampleFormat::I32 => stream!(i32, |v| *v as f32 / 2_147_483_648.0),
        f => bail!("This microphone uses a format that null does not know ({f})."),
    }
    .map_err(|e| blocked(&e))?;
    stream.play().map_err(|e| blocked(&e))?;
    Ok((stream, device.name().unwrap_or_else(|_| "Microphone".into())))
}

/// Mixes channels to one and averages down to 16 kHz. Averaging keeps high sounds from folding back as noise.
struct Resampler {
    step: f64,
    channels: usize,
    part: Vec<f32>,
    at: f64,
    sum: f64,
    n: f64,
}
impl Resampler {
    fn new(from: f64, channels: usize) -> Self {
        Self { step: RATE / from, channels: channels.max(1), part: vec![], at: 0.0, sum: 0.0, n: 0.0 }
    }
    fn take(&mut self, samples: impl Iterator<Item = f32>) -> Vec<f32> {
        let mut out = vec![];
        for v in samples {
            self.part.push(v);
            if self.part.len() < self.channels {
                continue;
            }
            let mono = self.part.drain(..).sum::<f32>() / self.channels as f32;
            (self.sum, self.n) = (self.sum + f64::from(mono), self.n + 1.0);
            self.at += self.step;
            while self.at >= 1.0 {
                self.at -= 1.0;
                out.push(if self.n > 0.0 { (self.sum / self.n) as f32 } else { mono });
                (self.sum, self.n) = (0.0, 0.0);
            }
        }
        out
    }
}

/// Settings as the window edits them.
pub fn read_settings(v: Value) -> Result<Settings, String> {
    let s: Settings = serde_json::from_value(v).map_err(|e| e.to_string())?;
    if !["exact", "clean", "polished"].contains(&s.level.as_str()) {
        return Err("Unknown clean-up level.".into());
    }
    Ok(s)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn resampling_keeps_length_and_tone() {
        for rate in [8_000.0, 16_000.0, 44_100.0, 48_000.0] {
            let mut r = Resampler::new(rate, 2);
            let tone = (0..rate as usize).flat_map(|i| [(i as f64 * 440.0 * std::f64::consts::TAU / rate).sin() as f32; 2]);
            let out = r.take(tone);
            assert!((out.len() as i64 - 16_000).abs() <= 1, "{rate}: {}", out.len());
            let crossings = out.windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count();
            assert!((430..=450).contains(&crossings), "{rate}: {crossings}");
        }
    }
    #[test]
    fn snippets_replace_whole_names_only() {
        let s = [("my sign-off".to_string(), "Thanks, talk soon.".to_string()), ("ok".into(), "okay then".into())];
        assert_eq!(expand("See you. My sign-off", &s), "See you. Thanks, talk soon.");
        assert_eq!(expand("My sign-off.", &s), "Thanks, talk soon.");
        assert_eq!(expand("A joke", &s), "A joke");
    }
    #[test]
    fn a_clean_up_must_stay_close_to_what_was_said() {
        let raw = "um so make the the lighthouse a bit closer no wait actually further away";
        assert!(faithful(raw, "Make the lighthouse further away."));
        assert!(!faithful(raw, "Sure! Here are several beautiful places along the Scottish coast that people recommend visiting."));
        assert!(!faithful(raw, ""));
    }
    #[test]
    fn apps_get_their_style() {
        assert_eq!(kind_of("OUTLOOK.EXE"), "Mail");
        assert_eq!(kind_of("Code.exe"), "Code editor");
        assert_eq!(kind_of("WindowsTerminal.exe"), "Terminal");
    }
}
