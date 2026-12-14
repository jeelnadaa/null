//! Where everything lives. One folder, chosen once, holding models, engines, assets and the database.
use std::path::{Path, PathBuf};

#[derive(Clone, Debug)]
pub struct Paths {
    pub home: PathBuf,
}

/// Small personal notes: the chosen folder, and how to reach the running app.
/// Not in the system's app data folder, because Windows gives some programs a private copy of that one,
/// and an agent started by such a program would not find us.
pub fn personal() -> PathBuf {
    if cfg!(test) {
        return std::env::temp_dir().join("null-tests");
    }
    std::env::var_os("NULL_PERSONAL").map(PathBuf::from).unwrap_or_else(|| dirs::home_dir().unwrap_or_else(|| PathBuf::from(".")).join(".null"))
}

impl Paths {
    /// NULL_HOME, then the saved choice, then a folder the model manager made, then one in the home folder.
    pub fn find() -> Self {
        let saved = || std::fs::read_to_string(personal().join("home.txt")).ok().map(|s| PathBuf::from(s.trim())).filter(|p| p.is_absolute());
        let existing = || {
            let drives = if cfg!(windows) { ["D:/AI-Lab", "C:/AI-Lab", "E:/AI-Lab"].as_slice() } else { &[] };
            drives.iter().map(PathBuf::from).find(|p| p.join("models").is_dir())
        };
        let home = std::env::var_os("NULL_HOME").map(PathBuf::from).or_else(saved).or_else(existing);
        Self { home: home.unwrap_or_else(|| dirs::home_dir().unwrap_or_else(|| PathBuf::from(".")).join("null")) }
    }
    pub fn at(home: impl Into<PathBuf>) -> Self {
        Self { home: home.into() }
    }
    /// Remembers a new folder. Takes effect at the next start, so nothing moves under a running job.
    pub fn choose(home: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(personal())?;
        std::fs::create_dir_all(home)?;
        std::fs::write(personal().join("home.txt"), home.to_string_lossy().as_bytes())
    }
    pub fn models(&self) -> PathBuf {
        self.home.join("models")
    }
    pub fn engines(&self) -> PathBuf {
        self.home.join("engines")
    }
    pub fn assets(&self) -> PathBuf {
        self.home.join("assets")
    }
    pub fn thumbs(&self) -> PathBuf {
        self.home.join("thumbs")
    }
    pub fn cache(&self) -> PathBuf {
        self.home.join("cache")
    }
    pub fn work(&self) -> PathBuf {
        self.home.join("work")
    }
    pub fn logs(&self) -> PathBuf {
        self.home.join("logs")
    }
    pub fn backups(&self) -> PathBuf {
        self.home.join("backups")
    }
    pub fn db(&self) -> PathBuf {
        self.home.join("null.db")
    }
    pub fn create(&self) -> std::io::Result<()> {
        for d in [self.models(), self.engines(), self.assets(), self.thumbs(), self.cache(), self.work(), self.logs(), self.backups()] {
            std::fs::create_dir_all(d)?;
        }
        Ok(())
    }
}
