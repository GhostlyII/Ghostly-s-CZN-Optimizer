#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod desktop;
mod overlay;
mod account_sync;
mod embedded;
mod profiles;
mod roll_study;
mod scan;
mod storage;
mod updater;
mod window_state;
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Condvar, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};

pub struct AppState {
    pub root: PathBuf,
    io: Mutex<()>,
    pub media_io: Mutex<()>,
    instance: Mutex<Option<File>>,
    ready: Mutex<Option<Result<(), String>>>,
    wake: Condvar,
    pub closing: AtomicBool,
    exiting: AtomicBool,
    portable: bool,
}
impl AppState {
    pub fn wait_ready(&self) -> Result<(), String> {
        let guard = self.ready.lock().map_err(|e| e.to_string())?;
        let (guard, timeout) = self
            .wake
            .wait_timeout_while(guard, Duration::from_secs(25), |r| r.is_none())
            .map_err(|e| e.to_string())?;
        if timeout.timed_out() && guard.is_none() {
            return Err("Timed out waiting for the previous copy to finish saving.".into());
        }
        guard
            .clone()
            .unwrap_or_else(|| Err("Application storage is not ready.".into()))
    }
    fn ready(&self, result: Result<(), String>) {
        *self.ready.lock().unwrap() = Some(result);
        self.wake.notify_all();
    }
}
/// Records startup phases without account contents, so an interrupted admin handoff is diagnosable.
fn startup_log(root: &Path, phase: &str, detail: &str) {
    let _ = desktop::log(root, &json!({
        "kind": "startup",
        "message": phase,
        "details": format!("version={} pid={} {}", env!("CARGO_PKG_VERSION"), std::process::id(), detail),
    }), None);
}
fn argument(name: &str) -> Option<String> {
    std::env::args().find_map(|a| a.strip_prefix(&format!("--{name}=")).map(str::to_owned))
}
fn normalize(path: &Path) -> String {
    path.to_string_lossy()
        .replace('/', "\\")
        .replace("\\\\?\\", "")
        .trim_end_matches('\\')
        .to_lowercase()
}
/// Whether files can be created in `dir` (made if missing).
fn writable(dir: &Path) -> bool {
    let probe = dir.join(".write-test");
    let ok = fs::create_dir_all(dir).is_ok() && fs::write(&probe, b"ok").is_ok();
    let _ = fs::remove_file(&probe);
    ok
}
/// The account folder, whether this copy is portable, and whether a portable copy had to fall back to
/// AppData because the folder next to the exe cannot be written (e.g. Program Files).
/// Where synced account snapshots are kept: a CZN-Optimizer-Snapshots folder next to the exe when the
/// data folder sits there (so it shows up beside the app), otherwise a snapshots folder inside the data.
pub fn snapshots_dir(root: &Path) -> PathBuf {
    let beside_exe = root.file_name().is_some_and(|n| n == "CZN-Optimizer-Data" || n == "CZNO-Optimizer-Data");
    match root.parent() {
        Some(parent) if beside_exe => parent.join("CZN-Optimizer-Snapshots"),
        _ => root.join("snapshots"),
    }
}
/// Where crash reports go: a CZN-Optimizer-Crash-Reports folder next to the exe when the data folder sits
/// there (the owner, 2026-11-16: beside the app), otherwise a crash-reports folder inside the data. Made only
/// when a crash is written.
pub fn crash_reports_dir(root: &Path) -> PathBuf {
    let beside_exe = root.file_name().is_some_and(|n| n == "CZN-Optimizer-Data" || n == "CZNO-Optimizer-Data");
    match root.parent() {
        Some(parent) if beside_exe => parent.join("CZN-Optimizer-Crash-Reports"),
        _ => root.join("crash-reports"),
    }
}
/// Writes a crash report for a Rust panic (native side), then lets the default handler run.
fn install_panic_report(root: PathBuf) {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let message = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "(no message)".into());
        let place = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        let thread = std::thread::current().name().unwrap_or("unnamed").to_string();
        let text = format!(
            "WHAT HAPPENED\n  The app's native (Rust) side hit an internal error. If the window closed or stopped responding, this is why.\n  Error: {message}\n  Where: {place} (thread {thread})\n\nNATIVE STACK\n{}\n\nHOW TO RECREATE\n  Repeat the last thing you did before the crash. The daily error log (Settings -> Open error log)\n  lists the app's last start-up and helper steps with times.\n",
            std::backtrace::Backtrace::force_capture()
        );
        let _ = desktop::crash_report(&root, "native", &text);
        previous(info);
    }));
}
/// Folder name of the throwaway account used by clean-slate test mode (R10).
const CLEAN_SLATE_DIR: &str = "CZN-Optimizer-CleanSlate-Test";
/// Read-only key check: Ctrl and Alt are both held right now. Nothing is opened or changed.
fn ctrl_alt_held() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL, VK_MENU};
    unsafe { (GetAsyncKeyState(VK_CONTROL.0 as i32) as u16 & 0x8000 != 0) && (GetAsyncKeyState(VK_MENU.0 as i32) as u16 & 0x8000 != 0) }
}
fn data_root(app: &tauri::AppHandle) -> Result<(PathBuf, bool, bool), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let base = exe.parent().ok_or("Missing executable directory")?;
    // The one-file exe has no installed helper beside it.
    let single_file = app.path().resource_dir().map(|d| !d.join("win-helper.ps1").is_file()).unwrap_or(true);
    let portable = base.join("portable.marker").exists() || single_file;
    let beside = base.join("CZN-Optimizer-Data");
    let legacy = base.join("CZNO-Optimizer-Data");
    let mut fell_back = false;
    // R10: holding Ctrl+Alt while the app starts uses an empty throwaway folder in Temp. The real data
    // folder is never opened, renamed or wiped; only this app-made throwaway is cleared at each start.
    let clean_slate = argument("data-root").is_none() && std::env::var_os("CZNO_USER_DATA_DIR").is_none() && ctrl_alt_held();
    let clean_dir = std::env::temp_dir().join(CLEAN_SLATE_DIR);
    if clean_slate {
        // Only wipe when no other clean-slate copy is running: try its instance lock first (the lock is released again before the wipe).
        let in_use = clean_dir.is_dir() && lock_instance(&clean_dir).is_err();
        if !in_use {
            let _ = fs::remove_dir_all(&clean_dir);
        }
    }
    let root = match clean_slate
        .then(|| clean_dir.clone())
        .or_else(|| argument("data-root").map(PathBuf::from))
        .or_else(|| std::env::var_os("CZNO_USER_DATA_DIR").map(PathBuf::from))
    {
        Some(root) => root,
        None if beside.is_dir() => beside,
        None if legacy.is_dir() => legacy,
        None if portable && writable(&beside) => beside,
        None => {
            fell_back = portable;
            app.path().app_data_dir().map_err(|e| e.to_string())?
        }
    };
    // Resolve the existing ancestor before creating anything, including an override folder.
    let mut existing = std::path::absolute(&root).map_err(|e| e.to_string())?;
    let mut tail = vec![];
    while !existing.exists() {
        tail.push(
            existing
                .file_name()
                .ok_or("Invalid data directory")?
                .to_os_string(),
        );
        existing = existing
            .parent()
            .ok_or("Invalid data directory")?
            .to_path_buf();
    }
    let mut root = existing.canonicalize().map_err(|e| e.to_string())?;
    for part in tail.into_iter().rev() {
        root.push(part);
    }
    if let Some(roaming) = std::env::var_os("APPDATA") {
        let production = PathBuf::from(roaming).join("CZNO Optimizer");
        let production = production.canonicalize().unwrap_or(production);
        let a = normalize(&root);
        let b = normalize(&production);
        if a == b || a.starts_with(&(b + "\\")) {
            return Err("The Tauri preview cannot use the production Electron account folder. Use an isolated copy.".into());
        }
    }
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    Ok((root, portable, fell_back))
}
fn lock_instance(root: &Path) -> Result<File, String> {
    let f = fs::OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .truncate(false)
        .open(root.join(".instance.lock"))
        .map_err(|e| e.to_string())?;
    f.try_lock()
        .map_err(|_| "Another copy is using this account folder.".to_string())?;
    Ok(f)
}
fn focus_previous(root: &Path) {
    use windows::Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE},
    };
    if let Ok(text) = fs::read_to_string(root.join(".instance.json")) {
        if let Ok(v) = serde_json::from_str::<Value>(&text) {
            if let Some(h) = v["hwnd"].as_str().and_then(|s| s.parse::<isize>().ok()) {
                unsafe {
                    let hwnd = HWND(h as *mut _);
                    // Only undo a minimize: SW_RESTORE on a maximized window would shrink it to its normal size.
                    if IsIconic(hwnd).as_bool() {
                        let _ = ShowWindow(hwnd, SW_RESTORE);
                    }
                    let _ = SetForegroundWindow(hwnd);
                }
            }
        }
    }
}
/// While waiting for the previous copy to exit, one log line every five seconds (the owner, 2026-11-20, REVIEW-024:
/// an administrator restart that stalls at the splash needs to show how long the old copy held on).
fn should_log_wait(elapsed_secs: u64, last_logged_secs: Option<u64>) -> bool {
    elapsed_secs >= 5 && last_logged_secs.is_none_or(|last| elapsed_secs >= last + 5)
}
fn wait_previous(root: &Path, pid: u32, max_secs: u64) -> Result<(), String> {
    use windows::Win32::{
        Foundation::CloseHandle,
        System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
    };
    let started = Instant::now();
    let deadline = started + Duration::from_secs(max_secs);
    let mut last_logged: Option<u64> = None;
    loop {
        let running = unsafe {
            match OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                Ok(h) => {
                    let mut code = 0;
                    let ok = GetExitCodeProcess(h, &mut code).is_ok();
                    let _ = CloseHandle(h);
                    ok && code == 259
                }
                Err(_) => false,
            }
        };
        if !running {
            return Ok(());
        }
        let waited = started.elapsed().as_secs();
        if should_log_wait(waited, last_logged) {
            last_logged = Some(waited);
            startup_log(root, "Still waiting for the previous copy to exit.", &format!("previous_pid={pid} waited={waited}s"));
        }
        if Instant::now() > deadline {
            return Err(
                "The previous copy has not exited. No account data was read or written.".into(),
            );
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}
fn cancel_close(app: &tauri::AppHandle) {
    let state = app.state::<AppState>();
    state.closing.store(false, Ordering::SeqCst);
    state.exiting.store(false, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window("main") { let _ = window.show(); }
}
fn finish_close(app: &tauri::AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    if state.exiting.swap(true, Ordering::SeqCst) { return Ok(()); }
    // Time each cleanup step (the owner, 2026-11-20, REVIEW-024): a slow close holds up an administrator restart.
    let t0 = Instant::now();
    scan::shutdown(app);
    startup_log(&state.root, "Close: game helper stopped.", &format!("took={}ms", t0.elapsed().as_millis()));
    let t1 = Instant::now();
    let cleanup = account_sync::shutdown_checked(app);
    startup_log(&state.root, "Close: Sync cleanup finished.", &format!("took={}ms ok={}", t1.elapsed().as_millis(), cleanup.is_ok()));
    if let Err(error) = cleanup {
        cancel_close(app);
        startup_log(&state.root, "Close stopped during helper cleanup.", &error);
        return Err(format!("Helper cleanup did not finish: {error}"));
    }
    // The renderer has acknowledged its flush. Also wait for any native write in progress.
    let _write = state.io.lock().map_err(|error| { cancel_close(app); error.to_string() })?;
    startup_log(&state.root, "Save and helper cleanup complete; exiting.", "");
    app.exit(0);
    Ok(())
}

#[tauri::command]
async fn storage_request(
    app: tauri::AppHandle,
    action: String,
    payload: Option<Value>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        state.wait_ready()?;
        let _g = state.io.lock().map_err(|e| e.to_string())?;
        let p = payload.unwrap_or(Value::Null);
        // Profiles: each has its own data\ folder; storage and backups always use the open one.
        let root = &state.root;
        let active = profiles::active_root(root);
        let r = &active;
        let result = match action.as_str() {
            "profiles.list" => return Ok(profiles::list(root)),
            // Settings every profile shares (2026-10-24). Missing at first: Main's account file is
            // returned so the app can take Main's values once.
            "shared.load" => {
                let file = root.join("shared-settings.json");
                let text = fs::read_to_string(&file).ok();
                let main = if text.is_none() { fs::read_to_string(storage::account(root)).ok() } else { None };
                return Ok(json!({"ok": true, "json": text, "main": main}));
            }
            "shared.save" => {
                let text = p["text"].as_str().ok_or("Missing settings JSON")?;
                serde_json::from_str::<Value>(text).map_err(|e| e.to_string())?;
                storage::atomic(&root.join("shared-settings.json"), text.as_bytes()).map(|_| json!({"ok": true}))
            }
            "profiles.create" => profiles::create(root, p["name"].as_str().unwrap_or("")),
            "profiles.rename" => profiles::rename(root, p["id"].as_str().unwrap_or(""), p["name"].as_str().unwrap_or("")),
            "profiles.setPicture" => profiles::set_picture(root, p["id"].as_str().unwrap_or(""), &p["picture"]),
            "profiles.switch" => profiles::switch(root, p["id"].as_str().unwrap_or("")),
            "profiles.delete" => profiles::delete(root, p["id"].as_str().unwrap_or("")),
            "load" => {
                startup_log(root, "Reading account file.", "");
                let result = storage::load(r);
                startup_log(root, "Account read completed.", if result["ok"] == true { "ok" } else { "read failed" });
                return Ok(result);
            },
            "save" => storage::save(r, p["text"].as_str().ok_or("Missing account JSON")?),
            "preserve" => storage::preserve(r),
            "backups.list" => return storage::list(r).map(|v| json!(v)),
            "backups.create" => storage::backup(
                r,
                p["kind"].as_str().unwrap_or(""),
                p["label"].as_str().unwrap_or(""),
                p["text"].as_str(),
            ),
            "backups.read" => {
                storage::backup_path(r, p["id"].as_str().unwrap_or("")).and_then(|path| {
                    fs::read_to_string(path)
                        .map(|text| json!({"ok":true,"json":text}))
                        .map_err(|e| e.to_string())
                })
            }
            "backups.remove" => {
                storage::backup_path(r, p["id"].as_str().unwrap_or("")).and_then(|path| {
                    if path.exists() {
                        fs::remove_file(path).map_err(|e| e.to_string())?;
                    }
                    Ok(json!({"ok":true}))
                })
            }
            _ => Err("Unknown storage operation.".into()),
        };
        Ok(result.unwrap_or_else(|e| json!({"ok":false,"error":e})))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn desktop_request(
    app: tauri::AppHandle,
    action: String,
    payload: Option<Value>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        desktop::request(&app, &action, &payload.unwrap_or(Value::Null))
    })
    .await
    .map_err(|e| e.to_string())?
}
fn cpu_model() -> String {
    use windows::{
        core::w,
        Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ},
    };
    let mut text = [0u16; 256];
    let mut size = std::mem::size_of_val(&text) as u32;
    let result = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            w!("HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0"),
            w!("ProcessorNameString"),
            RRF_RT_REG_SZ,
            None,
            Some(text.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    if result.0 == 0 {
        String::from_utf16_lossy(&text[..text.iter().position(|v| *v == 0).unwrap_or(text.len())])
            .trim()
            .to_string()
    } else {
        std::env::var("PROCESSOR_IDENTIFIER").unwrap_or_else(|_| "unknown".into())
    }
}
#[tauri::command]
async fn app_info(app: tauri::AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move||{
        let s=app.state::<AppState>();s.wait_ready()?;
        use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx,MEMORYSTATUSEX};
        let mut mem=MEMORYSTATUSEX{dwLength:std::mem::size_of::<MEMORYSTATUSEX>() as u32,..Default::default()};
        let total=unsafe{if GlobalMemoryStatusEx(&mut mem).is_ok(){mem.ullTotalPhys as f64/1024f64.powi(3)}else{0.0}};
        let active = profiles::active_root(&s.root);
        Ok(json!({"version":env!("CARGO_PKG_VERSION"),"dataDir":active.join("data"),"backupDir":active.join("data/backups"),"isPackaged":!cfg!(debug_assertions),"portable":s.portable,"cleanSlate":s.root.file_name().is_some_and(|n| n == CLEAN_SLATE_DIR),"electron":"","runtime":"tauri","elevated":is_elevated(),"updated":updater::started_by_update(),"release":updater::is_release_build(),"updateFeed":updater::has_feed(),"platform":"win32 x64","cpuModel":cpu_model(),"cpuThreads":std::thread::available_parallelism().map(|n|n.get()).unwrap_or(1),"totalMemGB":(total*10.0).round()/10.0}))
    }).await.map_err(|e|e.to_string())?
}
#[tauri::command]
fn app_own_windows(app: tauri::AppHandle) -> Vec<String> {
    app.webview_windows()
        .values()
        .filter_map(|w| w.hwnd().ok().map(|h| (h.0 as isize).to_string()))
        .collect()
}
#[tauri::command]
fn app_focus(app: tauri::AppHandle) -> Result<(), String> {
    let w = app
        .get_webview_window("main")
        .ok_or("App window is unavailable")?;
    let _ = w.unminimize();
    let _ = w.show();
    w.set_focus().map_err(|e| e.to_string())?;
    if !w.is_focused().unwrap_or(false) {
        let _ = w.request_user_attention(Some(tauri::UserAttentionType::Informational));
    }
    Ok(())
}
#[tauri::command]
async fn app_close_ready(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || finish_close(&app)).await.map_err(|error| error.to_string())?
}
#[tauri::command]
fn app_request_close(app: tauri::AppHandle) -> Result<(), String> {
    app.get_webview_window("main").ok_or("The main window is unavailable.")?.close().map_err(|error| error.to_string())
}
#[tauri::command]
fn app_cancel_close(app: tauri::AppHandle) { cancel_close(&app); }
fn quote_arg(s: &str) -> String {
    // Windows command-line quoting; paths can contain spaces and trailing backslashes, never NUL.
    let mut out = String::from("\"");
    let mut slashes = 0;
    for c in s.chars() {
        if c == '\\' {
            slashes += 1;
        } else {
            if c == '"' {
                out.push_str(&"\\".repeat(slashes * 2 + 1));
            } else {
                out.push_str(&"\\".repeat(slashes));
            }
            slashes = 0;
            out.push(c);
        }
    }
    out.push_str(&"\\".repeat(slashes * 2));
    out.push('"');
    out
}
const RESUME_FILE: &str = "restart-resume.json";
/// The restarted copy's hand-over from "Restart as administrator", once (the file is removed).
#[tauri::command]
fn app_take_resume(app: tauri::AppHandle) -> Option<String> {
    let path = app.state::<AppState>().root.join(RESUME_FILE);
    let text = fs::read_to_string(&path).ok();
    let _ = fs::remove_file(&path);
    text
}
#[tauri::command]
async fn app_restart_admin(app: tauri::AppHandle, resume: Option<String>) -> Result<(), String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let s = handle.state::<AppState>();
        s.wait_ready()?;
        // What the restarted copy reopens (page, open windows, scan progress); read once by app_take_resume.
        let resume_file = s.root.join(RESUME_FILE);
        if let Some(text) = &resume {
            storage::atomic(&resume_file, text.as_bytes())?;
        }
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let args = [
            format!("--wait-for-pid={}", std::process::id()),
            format!("--data-root={}", s.root.display()),
        ];
        // Saved before the new copy starts, so it opens where this window is.
        if let Some(w) = handle.get_webview_window("main") {
            window_state::save(&w, &s.root);
        }
        // The administrator copy is started first (the owner, 2026-11-20): if the permission prompt is declined or the
        // launch fails, nothing was stopped and the game helpers and Sync keep running. The new copy waits for
        // this process to exit before it uses anything, so stopping them afterwards is still in time.
        if std::env::var("CZNO_RESTART_TEST").as_deref() == Ok("1")
            && std::env::var_os("CZNO_USER_DATA_DIR").is_some()
        {
            std::process::Command::new(&exe)
                .args(&args)
                .spawn()
                .map_err(|e| e.to_string())?;
        } else {
            desktop::open(
                &exe.to_string_lossy(),
                "runas",
                Some(
                    &args
                        .iter()
                        .map(|s| quote_arg(s))
                        .collect::<Vec<_>>()
                        .join(" "),
                ),
            )
            .inspect_err(|_| {
                let _ = fs::remove_file(&resume_file);
            })?;
        }
        startup_log(&s.root, "Administrator copy started; stopping helpers.", "");
        let t0 = Instant::now();
        scan::shutdown(&handle);
        account_sync::shutdown(&handle);
        startup_log(&s.root, "Administrator restart: helpers stopped.", &format!("took={}ms", t0.elapsed().as_millis()));
        Ok::<_, String>(())
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.close();
    }
    Ok(())
}
#[tauri::command]
fn spike_window(window: tauri::WebviewWindow) -> Result<String, String> {
    if std::env::var_os("CZNO_SPIKE_REPORT").is_none() {
        return Err("Not running in the isolated feasibility harness".into());
    }
    window.set_focus().map_err(|e| e.to_string())?;
    window
        .hwnd()
        .map(|h| (h.0 as isize).to_string())
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn spike_report(app: tauri::AppHandle, report: Value) -> Result<(), String> {
    let target = std::env::var_os("CZNO_SPIKE_REPORT")
        .ok_or("Not running in the isolated feasibility harness")?;
    fs::write(
        target,
        serde_json::to_vec_pretty(&report).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    if std::env::var_os("CZNO_SPIKE_AUTOCLOSE").is_some() {
        app.exit(if report["ok"] == true { 0 } else { 1 });
    }
    Ok(())
}
/// Whether this process runs elevated (as administrator); shown in the title bar and the sidebar.
fn is_elevated() -> bool {
    use windows::Win32::{
        Foundation::{CloseHandle, HANDLE},
        Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY},
        System::Threading::{GetCurrentProcess, OpenProcessToken},
    };
    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut e = TOKEN_ELEVATION::default();
        let mut len = 0u32;
        let ok = GetTokenInformation(token, TokenElevation, Some(&mut e as *mut _ as *mut _), std::mem::size_of::<TOKEN_ELEVATION>() as u32, &mut len).is_ok();
        let _ = CloseHandle(token);
        ok && e.TokenIsElevated != 0
    }
}
const APP_NAME: &str = "Ghostly’s CZN Optimizer";
const WEBVIEW2_DOWNLOAD: &str = "https://developer.microsoft.com/microsoft-edge/webview2/";
fn main() {
    // Only on PCs without the WebView2 runtime (Windows 11 and most Windows 10 PCs have it).
    if tauri::webview_version().is_err() {
        let open = rfd::MessageDialog::new()
            .set_level(rfd::MessageLevel::Warning)
            .set_title(APP_NAME)
            .set_description("This app needs Microsoft Edge WebView2 Runtime, which is not installed on this PC.\n\nPress Yes to open Microsoft's download page. Install the \"Evergreen Bootstrapper\", then start the app again.")
            .set_buttons(rfd::MessageButtons::YesNo)
            .show();
        if open == rfd::MessageDialogResult::Yes {
            let _ = desktop::open(WEBVIEW2_DOWNLOAD, "open", None);
        }
        return;
    }
    let app = tauri::Builder::default()
        .setup(|app| {
            app.manage(account_sync::AccountSync(Mutex::new(None)));
            let handle = app.handle();
            let (root, portable, fell_back) = data_root(handle).map_err(std::io::Error::other)?;
            if fell_back {
                rfd::MessageDialog::new()
                    .set_level(rfd::MessageLevel::Info)
                    .set_title(APP_NAME)
                    .set_description(format!("The folder this app is in can't be written to, so your data is kept in\n{}\ninstead.\n\nTo keep your data next to the app, move the app to a folder you can write to (for example Documents) and start it from there.", root.display()))
                    .set_buttons(rfd::MessageButtons::Ok)
                    .show();
            }
            install_panic_report(root.clone());
            let (helper, _) = embedded::win_helper(&app.path().resource_dir()?, &root).map_err(std::io::Error::other)?;
            let old_pid = argument("wait-for-pid")
                .and_then(|s| s.parse::<u32>().ok())
                .filter(|p| *p > 0 && *p != std::process::id());
            startup_log(&root, "Starting native initialization.", &format!("elevated={} previous_pid={old_pid:?}", is_elevated()));
            let instance = if old_pid.is_none() {
                match lock_instance(&root) {
                    Ok(f) => Some(f),
                    Err(e) if e == "Another copy is using this account folder." => {
                        focus_previous(&root);
                        app.handle().exit(0);
                        return Ok(());
                    }
                    Err(e) => return Err(std::io::Error::other(e).into()),
                }
            } else {
                None
            };
            app.manage(AppState {
                root: root.clone(),
                io: Mutex::new(()),
                media_io: Mutex::new(()),
                instance: Mutex::new(instance),
                ready: Mutex::new(None),
                wake: Condvar::new(),
                closing: AtomicBool::new(false),
                exiting: AtomicBool::new(false),
                portable,
            });
            app.manage(overlay::OverlayState::default());
            app.manage(scan::ScanState(Mutex::new(
                czno_capture::session::ScanSession::new(helper),
            )));
            let url = if std::env::var_os("CZNO_SPIKE_REPORT").is_some() {
                "index.html?tauri-spike=1"
            } else if old_pid.is_some() {
                "index.html?restart=1"
            } else {
                "index.html"
            };
            startup_log(&root, "Creating main WebView.", "");
            let main_window = tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::App(url.into()))
                .title(if is_elevated() { format!("{APP_NAME} — Running as Administrator") } else { APP_NAME.to_string() })
                .inner_size(window_state::DEFAULT_SIZE.0, window_state::DEFAULT_SIZE.1)
                .min_inner_size(1080.0, 680.0)
                // Shown by window_state::restore once it is in place (saved spot, or centred on the primary monitor).
                .visible(false)
                .background_color(tauri::webview::Color(13, 15, 20, 255))
                .data_directory(root.join("webview"))
                // The app takes no file drops; Tauri's drop handler would swallow the page's own drag events
                // (Characters → List reordering did nothing in the desktop app, 2026-10-22).
                .disable_drag_drop_handler()
                .on_navigation(|url| {
                    matches!(url.host_str(), Some("tauri.localhost")) || url.scheme() == "tauri"
                        // Dev Test.bat only (debug builds): the page comes from the local Vite server.
                        || (cfg!(debug_assertions) && matches!(url.host_str(), Some("localhost")) && url.port() == Some(5180))
                })
                .on_new_window(|url, _| {
                    if desktop::allowed_url(url.as_str()) {
                        let _ = desktop::open(url.as_str(), "open", None);
                    }
                    tauri::webview::NewWindowResponse::Deny
                })
                .build()?;
            startup_log(&root, "Main WebView created.", "");
            window_state::restore(&main_window, &root);
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let state = handle.state::<AppState>();
                let result = (|| -> Result<(), String> {
                    if let Some(pid) = old_pid {
                        startup_log(&state.root, "Waiting for previous process to exit.", &format!("previous_pid={pid}"));
                        // After an update the old copy may need a while (save prompt, cancelled close), so wait longer.
                        wait_previous(&state.root, pid, if updater::started_by_update() { 120 } else { 20 })?;
                        startup_log(&state.root, "Previous process exited; acquiring account lock.", "");
                        *state.instance.lock().map_err(|e| e.to_string())? =
                            Some(lock_instance(&state.root)?);
                    }
                    fs::create_dir_all(state.root.join("data/backups"))
                        .map_err(|e| e.to_string())?;
                    let _ = fs::create_dir_all(snapshots_dir(&state.root));
                    let hwnd = app_own_windows(handle.clone())
                        .first()
                        .cloned()
                        .unwrap_or_default();
                    storage::atomic(
                        &state.root.join(".instance.json"),
                        json!({"pid":std::process::id(),"hwnd":hwnd})
                            .to_string()
                            .as_bytes(),
                    )?;
                    let _ = fs::create_dir_all(profiles::active_root(&state.root).join("data/backups"));
                    startup_log(&state.root, "Checking automatic backup.", "");
                    if let Err(e) = storage::launch_backup(&profiles::active_root(&state.root)) {
                        let _ =
                            desktop::log(&state.root, &json!({"kind":"backup","message":e}), None);
                    }
                    Ok(())
                })();
                // Only now (instance lock held, setup done) drop the leftovers of an update: `<exe>.old` stays until the
                // new copy has started properly, so a copy that crashes on start can still be rolled back by hand.
                if result.is_ok() {
                    if let Ok(exe) = std::env::current_exe() { updater::cleanup_old(&exe); }
                }
                match &result {
                    Ok(()) => startup_log(&state.root, "Native storage ready.", ""),
                    Err(error) => startup_log(&state.root, "Native initialization failed.", error),
                }
                state.ready(result);
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // Only the main window closes the app (the overlay has no close button of its own).
            if window.label() != "main" {
                if let tauri::WindowEvent::Moved(p) = event {
                    if window.label() == "overlay" {
                        overlay::on_moved(window.app_handle(), p.x, p.y);
                    }
                }
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                if let Some(state) = app.try_state::<AppState>() {
                    api.prevent_close();
                    if !state.exiting.load(Ordering::SeqCst) {
                        if !state.closing.swap(true, Ordering::SeqCst) {
                            if let Some(w) = app.get_webview_window("main") {
                                window_state::save(&w, &state.root);
                            }
                            // Keep the window visible while saving/cleanup runs. Never bypass an unacknowledged flush.
                            startup_log(&state.root, "Close requested; waiting for save acknowledgement.", "");
                            if let Err(error) = window.emit("app:before-close", ()) {
                                cancel_close(app);
                                let _ = window.emit("app:close-error", format!("Could not request a safe close: {error}"));
                            }
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            account_sync::account_sync_request,
            storage_request,
            desktop_request,
            app_info,
            app_own_windows,
            app_focus,
            app_close_ready,
            app_request_close,
            app_cancel_close,
            app_restart_admin,
            app_take_resume,
            updater::update_check,
            updater::update_install,
            roll_study::roll_study_available,
            roll_study::roll_study_post,
            spike_window,
            spike_report,
            scan::scan_capture,
            scan::scan_hash_region,
            scan::scan_self_elevated,
            scan::scan_foreground,
            scan::scan_window,
            scan::scan_focus,
            scan::scan_input,
            scan::scan_begin,
            scan::scan_end,
            scan::scan_click,
            scan::scan_drag,
            scan::scan_shutdown,
            overlay::overlay_show,
            overlay::overlay_hide,
            overlay::overlay_state,
            overlay::overlay_scan,
            overlay::overlay_hotkey,
            overlay::overlay_lines_show,
            overlay::overlay_lines_hide,
            overlay::overlay_lines_state
        ])
        .build(tauri::generate_context!())
        .expect("Could not start Ghostly’s CZN Optimizer");
    app.run(|app, event| {
        // A second copy that hands over to the running one exits before AppState exists (try_state, never state: state() panicked there and wrote a crash report).
        if matches!(event, tauri::RunEvent::Exit) && app.try_state::<AppState>().is_some_and(|s| !s.exiting.swap(true, Ordering::SeqCst)) {
            scan::shutdown(app);
            account_sync::shutdown(app);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn waiting_for_the_previous_copy_logs_every_five_seconds() {
        assert!(!should_log_wait(0, None));
        assert!(!should_log_wait(4, None));
        assert!(should_log_wait(5, None));
        assert!(!should_log_wait(7, Some(5)));
        assert!(should_log_wait(10, Some(5)));
        assert!(should_log_wait(15, Some(10)));
    }
    #[test]
    fn snapshots_sit_next_to_a_data_folder_beside_the_exe() {
        assert_eq!(snapshots_dir(Path::new("C:/Games/CZN-Optimizer-Data")), PathBuf::from("C:/Games/CZN-Optimizer-Snapshots"));
        assert_eq!(snapshots_dir(Path::new("C:/Games/CZNO-Optimizer-Data")), PathBuf::from("C:/Games/CZN-Optimizer-Snapshots"));
        let appdata = Path::new("C:/Users/a/AppData/Roaming/com.ghostly.czn-optimizer");
        assert_eq!(snapshots_dir(appdata), appdata.join("snapshots"));
        assert_eq!(crash_reports_dir(Path::new("C:/Games/CZN-Optimizer-Data")), PathBuf::from("C:/Games/CZN-Optimizer-Crash-Reports"));
        assert_eq!(crash_reports_dir(appdata), appdata.join("crash-reports"));
    }
    #[test]
    fn one_writer_per_root_and_release() {
        let d = tempfile::tempdir().unwrap();
        let f = lock_instance(d.path()).unwrap();
        assert!(lock_instance(d.path()).is_err());
        drop(f);
        assert!(lock_instance(d.path()).is_ok());
    }
    #[test]
    fn windows_arguments_preserve_spaces_quotes_and_trailing_slashes() {
        assert_eq!(quote_arg("a b\\"), "\"a b\\\\\"");
        assert_eq!(quote_arg("a\"b"), "\"a\\\"b\"");
    }
}
