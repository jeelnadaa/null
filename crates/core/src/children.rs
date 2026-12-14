//! Engines must never outlive null, not even when it crashes: a forgotten one would hold the graphics card.
use tokio::process::Child;

#[cfg(windows)]
mod system {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, HANDLE},
        System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
            SetInformationJobObject,
        },
    };
    /// Windows ends every program in this group when the last handle closes, which happens when we end for any reason.
    pub struct Group(HANDLE);
    unsafe impl Send for Group {}
    unsafe impl Sync for Group {}
    impl Group {
        pub fn new() -> Self {
            unsafe {
                let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                SetInformationJobObject(job, JobObjectExtendedLimitInformation, (&raw const info).cast(), size_of_val(&info) as u32);
                Self(job)
            }
        }
        pub fn adopt(&self, child: &tokio::process::Child) {
            if let Some(h) = child.raw_handle() {
                unsafe { AssignProcessToJobObject(self.0, h) };
            }
        }
    }
    impl Drop for Group {
        fn drop(&mut self) {
            unsafe { CloseHandle(self.0) };
        }
    }
}

#[cfg(not(windows))]
mod system {
    /// Elsewhere the pipe or the parent check in `util::command` does this work.
    pub struct Group;
    impl Group {
        pub fn new() -> Self {
            Self
        }
        pub fn adopt(&self, _: &tokio::process::Child) {}
    }
}

pub struct Children(system::Group);
impl Default for Children {
    fn default() -> Self {
        Self(system::Group::new())
    }
}
impl Children {
    pub fn adopt(&self, child: &Child) {
        self.0.adopt(child);
    }
}
