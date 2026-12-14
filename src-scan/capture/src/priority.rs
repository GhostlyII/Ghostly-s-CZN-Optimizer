//! While a scan runs, this app's processes run at below-normal priority so the game keeps first claim
//! on the CPU (Electron: `setScanPriority` over `app.getAppMetrics()`). Under Tauri the app's
//! processes are this process and its descendants (the WebView2 browser, renderer, GPU and utility
//! processes). Each one's previous priority class is remembered and restored when the scan ends.
use std::collections::HashMap;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows::Win32::System::Threading::{
    GetCurrentProcessId, GetPriorityClass, OpenProcess, SetPriorityClass, BELOW_NORMAL_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS, PROCESS_CREATION_FLAGS,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION,
};

/// This process and every process started under it (by parent id), at the time of the call.
pub fn own_process_tree() -> Vec<u32> {
    let me = unsafe { GetCurrentProcessId() };
    let mut parent_of: Vec<(u32, u32)> = Vec::new();
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return vec![me] };
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        if Process32FirstW(snap, &mut e).is_ok() {
            loop {
                parent_of.push((e.th32ProcessID, e.th32ParentProcessID));
                if Process32NextW(snap, &mut e).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    let mut tree = vec![me];
    let mut i = 0;
    while i < tree.len() {
        let p = tree[i];
        for &(pid, parent) in &parent_of {
            if parent == p && pid != p && !tree.contains(&pid) {
                tree.push(pid);
            }
        }
        i += 1;
    }
    tree
}

fn open(pid: u32) -> Option<HANDLE> {
    unsafe { OpenProcess(PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok() }
}

/// Lowered priorities, restored on `restore` (or drop).
#[derive(Default)]
pub struct PriorityGuard {
    previous: HashMap<u32, u32>,
}

impl PriorityGuard {
    /// Lower every process of the app to below normal, remembering each previous class. Processes
    /// Windows does not let us change (or that just ended) are skipped. Calling it again while lowered
    /// also lowers processes started since.
    pub fn lower(&mut self) -> usize {
        let mut changed = 0;
        for pid in own_process_tree() {
            if self.previous.contains_key(&pid) {
                continue;
            }
            let Some(h) = open(pid) else { continue };
            unsafe {
                let before = GetPriorityClass(h);
                if before != 0 && SetPriorityClass(h, BELOW_NORMAL_PRIORITY_CLASS).is_ok() {
                    self.previous.insert(pid, before);
                    changed += 1;
                }
                let _ = CloseHandle(h);
            }
        }
        changed
    }

    /// Put back each process's previous class. Processes started under the app during the scan (the
    /// window helper, a new WebView2 process) inherited below-normal from their lowered parent without
    /// being recorded; they get the class this process had before the scan.
    pub fn restore(&mut self) {
        if self.previous.is_empty() {
            return;
        }
        let me = unsafe { GetCurrentProcessId() };
        let base = self.previous.get(&me).copied().unwrap_or(NORMAL_PRIORITY_CLASS.0);
        for pid in own_process_tree() {
            if self.previous.contains_key(&pid) {
                continue;
            }
            let Some(h) = open(pid) else { continue };
            unsafe {
                if GetPriorityClass(h) == BELOW_NORMAL_PRIORITY_CLASS.0 {
                    let _ = SetPriorityClass(h, PROCESS_CREATION_FLAGS(base));
                }
                let _ = CloseHandle(h);
            }
        }
        for (pid, class) in self.previous.drain() {
            let Some(h) = open(pid) else { continue };
            unsafe {
                let _ = SetPriorityClass(h, PROCESS_CREATION_FLAGS(class));
                let _ = CloseHandle(h);
            }
        }
    }

    pub fn is_lowered(&self) -> bool {
        !self.previous.is_empty()
    }
}

impl Drop for PriorityGuard {
    fn drop(&mut self) {
        self.restore();
    }
}

/// The current priority class of a process (for tests and diagnostics); 0 if unknown.
pub fn priority_class(pid: u32) -> u32 {
    let Some(h) = open(pid) else { return 0 };
    unsafe {
        let c = GetPriorityClass(h);
        let _ = CloseHandle(h);
        c
    }
}

/// Tests that lower and restore this process's priority (or start the helper) run one at a time: in parallel they
/// would see each other's below-normal priority (the 16384-vs-32 failures).
#[cfg(test)]
pub(crate) fn test_lock() -> std::sync::MutexGuard<'static, ()> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lowers_and_restores_child_processes_too() {
        let _serial = crate::priority::test_lock();
        // A child process stands in for the WebView2 processes Tauri starts under the app.
        let mut child = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", "Start-Sleep -Seconds 20"])
            .spawn()
            .expect("child");
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(own_process_tree().contains(&child.id()));
        assert_eq!(priority_class(child.id()), NORMAL_PRIORITY_CLASS.0);
        let mut g = PriorityGuard::default();
        assert!(g.lower() >= 2);
        assert_eq!(priority_class(child.id()), BELOW_NORMAL_PRIORITY_CLASS.0);
        g.restore();
        assert_eq!(priority_class(child.id()), NORMAL_PRIORITY_CLASS.0);
        let _ = child.kill();
        let _ = child.wait();
    }

    #[test]
    fn restores_processes_started_during_the_scan_too() {
        let _serial = crate::priority::test_lock();
        // Started while lowered, a child inherits below-normal without being recorded (like the helper).
        let mut g = PriorityGuard::default();
        g.lower();
        let mut child = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", "Start-Sleep -Seconds 20"])
            .spawn()
            .expect("child");
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert_eq!(priority_class(child.id()), BELOW_NORMAL_PRIORITY_CLASS.0);
        g.restore();
        assert_eq!(priority_class(child.id()), NORMAL_PRIORITY_CLASS.0);
        let _ = child.kill();
        let _ = child.wait();
    }
}
