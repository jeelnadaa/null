//! Only one null may run on a data folder. Two would fight over the graphics card and the library.
//!
//! The lock is held by the operating system, so it disappears with the process, even after a crash.
//! The window has its own check on top of this one, which brings the running app to the front.
use serde::{Deserialize, Serialize};
use std::{
    fs::{File, OpenOptions, TryLockError},
    hash::{DefaultHasher, Hash, Hasher},
    io,
    path::{Path, PathBuf},
};

/// How the window and `null mcp` find the running app. The key is new at every start.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Running {
    pub pid: u32,
    pub port: u16,
    pub key: String,
    /// the data folder, so notes left by a crash can be recognised and removed
    #[serde(default)]
    pub home: Option<PathBuf>,
}

#[derive(Debug)]
pub struct Instance {
    _lock: File,
    note: PathBuf,
    home: PathBuf,
}

/// The note is kept in the personal folder, because other users may be able to read the data folder.
fn note(home: &Path) -> PathBuf {
    let mut h = DefaultHasher::new();
    std::path::absolute(home).unwrap_or_else(|_| home.into()).hash(&mut h);
    crate::paths::personal().join(format!("running-{:016x}.json", h.finish()))
}

impl Instance {
    /// `Ok(None)` means that null is already running.
    pub fn claim(home: &Path) -> io::Result<Option<Self>> {
        std::fs::create_dir_all(home)?;
        let lock = OpenOptions::new().create(true).truncate(false).write(true).open(home.join("null.lock"))?;
        match lock.try_lock() {
            Ok(()) => Ok(Some(Self { _lock: lock, note: note(home), home: std::path::absolute(home).unwrap_or_else(|_| home.into()) })),
            Err(TryLockError::WouldBlock) => Ok(None),
            Err(TryLockError::Error(e)) => Err(e),
        }
    }
    pub fn announce(&self, port: u16, key: &str) -> io::Result<()> {
        std::fs::create_dir_all(self.note.parent().expect("a folder"))?;
        forget_stopped(self.note.parent().expect("a folder"));
        let text = serde_json::to_vec(&Running { pid: std::process::id(), port, key: key.into(), home: Some(self.home.clone()) })?;
        let mut open = OpenOptions::new();
        open.create(true).truncate(true).write(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut open, 0o600);
        io::Write::write_all(&mut open.open(&self.note)?, &text)
    }
}

impl Drop for Instance {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.note);
    }
}

/// Removes notes of cores that have stopped without removing their own, for example after a crash,
/// so tools that look for "the newest note" do not find a dead one.
fn forget_stopped(dir: &Path) {
    for f in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = f.file_name().to_string_lossy().to_string();
        if !name.starts_with("running-") || !name.ends_with(".json") {
            continue;
        }
        let Some(home) = std::fs::read(f.path()).ok().and_then(|t| serde_json::from_slice::<Running>(&t).ok()).and_then(|r| r.home) else { continue };
        let free = OpenOptions::new().write(true).open(home.join("null.lock")).map_or(true, |l| l.try_lock().is_ok());
        if free {
            let _ = std::fs::remove_file(f.path());
        }
    }
}

/// The app that is running now, if there is one. A note left behind by a crash does not count.
pub fn running(home: &Path) -> Option<Running> {
    let text = std::fs::read(note(home)).ok()?;
    let lock = OpenOptions::new().write(true).open(home.join("null.lock")).ok()?;
    match lock.try_lock() {
        Err(TryLockError::WouldBlock) => serde_json::from_slice(&text).ok(),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_second_instance_is_refused_until_the_first_ends() {
        let d = tempfile::tempdir().unwrap();
        let first = Instance::claim(d.path()).unwrap().expect("nothing is running yet");
        first.announce(4321, "k").unwrap();
        assert!(Instance::claim(d.path()).unwrap().is_none());
        assert_eq!(running(d.path()).map(|r| r.port), Some(4321));
        drop(first);
        assert_eq!(running(d.path()), None);
        assert!(Instance::claim(d.path()).unwrap().is_some());
    }

    #[test]
    fn a_note_left_by_a_crash_is_ignored() {
        let d = tempfile::tempdir().unwrap();
        drop(Instance::claim(d.path()).unwrap());
        std::fs::create_dir_all(crate::paths::personal()).unwrap();
        let left = note(d.path());
        std::fs::write(&left, r#"{"pid":1,"port":9,"key":""}"#).unwrap();
        assert_eq!(running(d.path()), None);
        std::fs::remove_file(left).unwrap();
    }
}
