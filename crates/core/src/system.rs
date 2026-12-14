//! Memory and disk, read fresh each time they are asked for.
use crate::gpu::Rest;
use std::path::Path;
use sysinfo::{Disks, System};

#[derive(Clone, Copy, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Memory {
    pub total_mb: u64,
    pub free_mb: u64,
    pub page_mb: u64,
}

pub fn memory() -> Memory {
    let mut s = System::new();
    s.refresh_memory();
    Memory { total_mb: s.total_memory() >> 20, free_mb: s.available_memory() >> 20, page_mb: s.total_swap() >> 20 }
}

/// Free and total bytes of the drive that holds this folder.
pub fn disk(path: &Path) -> (u64, u64) {
    let disks = Disks::new_with_refreshed_list();
    // the longest matching mount point is the drive the folder is really on
    let holds = disks.iter().filter(|d| path.starts_with(d.mount_point()));
    holds.max_by_key(|d| d.mount_point().as_os_str().len()).map(|d| (d.available_space(), d.total_space())).unwrap_or((0, 0))
}

pub async fn rest(home: &Path) -> Rest {
    let m = memory();
    Rest { ram_mb: m.total_mb, page_mb: m.page_mb, disk_free: disk(home).0, battery: crate::gpu::on_battery().await }
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_this_computer() {
        let m = super::memory();
        assert!(m.total_mb > 500 && m.free_mb <= m.total_mb);
        let here = std::env::current_dir().unwrap();
        let (free, total) = super::disk(&here);
        assert!(total > 0 && free <= total);
    }
}
