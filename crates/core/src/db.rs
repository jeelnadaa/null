//! SQLite storage. Entities are stored as JSON next to the columns that are searched or sorted.
use anyhow::{Context, Result};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Serialize, de::DeserializeOwned};
use serde_json::Value;
use std::{path::Path, sync::Mutex};

pub struct Db(Mutex<Connection>);

const MIGRATIONS: &[&str] = &[
    "CREATE TABLE kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
     CREATE TABLE projects(id TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL);
     CREATE TABLE threads(id TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL);
     CREATE TABLE messages(id TEXT PRIMARY KEY, at INTEGER NOT NULL, thread TEXT NOT NULL, data TEXT NOT NULL);
     CREATE INDEX messages_thread ON messages(thread, at);
     CREATE TABLE jobs(id TEXT PRIMARY KEY, at INTEGER NOT NULL, state TEXT NOT NULL, data TEXT NOT NULL);
     CREATE INDEX jobs_state ON jobs(state, at);
     CREATE TABLE assets(id TEXT PRIMARY KEY, at INTEGER NOT NULL, project TEXT NOT NULL, hash TEXT NOT NULL, deleted INTEGER, data TEXT NOT NULL);
     CREATE INDEX assets_at ON assets(deleted, at);
     CREATE TABLE runs(id TEXT PRIMARY KEY, at INTEGER NOT NULL, capability TEXT NOT NULL, model TEXT NOT NULL, quality TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL);
     CREATE INDEX runs_key ON runs(capability, model, quality, status, at);
     CREATE TABLE agents(id TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL);
     CREATE TABLE agent_log(n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, agent TEXT NOT NULL, data TEXT NOT NULL);
     CREATE TABLE pipelines(id TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL);
     CREATE TABLE dictations(id TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL);",
];
const TABLES: &[&str] = &["projects", "threads", "jobs", "agents", "pipelines", "dictations"];

impl Db {
    pub fn open(path: &Path) -> Result<Self> {
        Self::setup(Connection::open(path).with_context(|| format!("Could not open {}", path.display()))?)
    }
    pub fn memory() -> Result<Self> {
        Self::setup(Connection::open_in_memory()?)
    }
    fn setup(c: Connection) -> Result<Self> {
        c.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;")?;
        let at: usize = c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? as usize;
        anyhow::ensure!(at <= MIGRATIONS.len(), "This library was made by a newer version of null. Update null to open it.");
        for (i, sql) in MIGRATIONS.iter().enumerate().skip(at) {
            c.execute_batch(&format!("BEGIN; {sql} PRAGMA user_version={}; COMMIT;", i + 1))?;
        }
        Ok(Self(Mutex::new(c)))
    }
    pub fn with<T>(&self, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Result<T> {
        Ok(f(&self.0.lock().unwrap_or_else(|e| e.into_inner()))?)
    }

    // ---- simple tables: id, at, data
    fn check(table: &str) {
        assert!(TABLES.contains(&table), "unknown table {table}");
    }
    pub fn put<T: Serialize>(&self, table: &str, id: &str, at: i64, v: &T) -> Result<()> {
        Self::check(table);
        let data = serde_json::to_string(v)?;
        self.with(|c| c.execute(&format!("INSERT INTO {table}(id, at, data) VALUES(?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET data = ?3"), params![id, at, data]))?;
        Ok(())
    }
    pub fn list<T: DeserializeOwned>(&self, table: &str) -> Result<Vec<T>> {
        Self::check(table);
        self.query(&format!("SELECT data FROM {table} ORDER BY at DESC, rowid DESC"), [])
    }
    pub fn get<T: DeserializeOwned>(&self, table: &str, id: &str) -> Result<Option<T>> {
        Self::check(table);
        let s: Option<String> = self.with(|c| c.query_row(&format!("SELECT data FROM {table} WHERE id = ?1"), [id], |r| r.get(0)).optional())?;
        Ok(s.map(|s| serde_json::from_str(&s)).transpose()?)
    }
    pub fn delete(&self, table: &str, id: &str) -> Result<()> {
        Self::check(table);
        self.with(|c| c.execute(&format!("DELETE FROM {table} WHERE id = ?1"), [id]))?;
        Ok(())
    }
    pub fn query<T: DeserializeOwned>(&self, sql: &str, p: impl rusqlite::Params) -> Result<Vec<T>> {
        let rows: Vec<String> = self.with(|c| c.prepare(sql)?.query_map(p, |r| r.get(0))?.collect())?;
        rows.iter().map(|s| Ok(serde_json::from_str(s)?)).collect()
    }

    // ---- settings
    pub fn kv(&self, k: &str) -> Option<Value> {
        self.with(|c| c.query_row("SELECT v FROM kv WHERE k = ?1", [k], |r| r.get::<_, String>(0)).optional()).ok().flatten().and_then(|s| serde_json::from_str(&s).ok())
    }
    pub fn set_kv(&self, k: &str, v: &Value) -> Result<()> {
        let s = v.to_string();
        self.with(|c| c.execute("INSERT INTO kv VALUES(?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2", params![k, s]))?;
        Ok(())
    }

    /// A consistent copy while the app runs. Keeps the newest fourteen.
    pub fn backup(&self, dir: &Path, name: &str) -> Result<()> {
        std::fs::create_dir_all(dir)?;
        let to = dir.join(name);
        if to.exists() {
            return Ok(());
        }
        let path = to.to_string_lossy().to_string();
        self.with(|c| c.execute("VACUUM INTO ?1", [path]))?;
        let mut all: Vec<_> = std::fs::read_dir(dir)?.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "db")).collect();
        all.sort();
        for old in all.iter().rev().skip(14) {
            let _ = std::fs::remove_file(old);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stores_lists_and_survives_reopening() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("x.db");
        {
            let db = Db::open(&p).unwrap();
            db.put("threads", "a", 1, &serde_json::json!({"t": 1})).unwrap();
            db.put("threads", "b", 2, &serde_json::json!({"t": 2})).unwrap();
            db.put("threads", "a", 1, &serde_json::json!({"t": 3})).unwrap();
            db.set_kv("x", &serde_json::json!([1])).unwrap();
        }
        let db = Db::open(&p).unwrap();
        assert_eq!(db.list::<Value>("threads").unwrap(), vec![serde_json::json!({"t": 2}), serde_json::json!({"t": 3})]);
        assert_eq!(db.kv("x"), Some(serde_json::json!([1])));
        db.backup(&d.path().join("b"), "one.db").unwrap();
        assert!(Db::open(&d.path().join("b/one.db")).unwrap().get::<Value>("threads", "b").unwrap().is_some());
    }
    #[test]
    fn refuses_a_newer_library() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("x.db");
        Db::open(&p).unwrap().with(|c| c.execute_batch("PRAGMA user_version = 99")).unwrap();
        assert!(Db::open(&p).err().unwrap().to_string().contains("newer version"));
    }
}
