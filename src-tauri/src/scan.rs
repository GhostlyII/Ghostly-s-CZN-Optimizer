use czno_capture::session::ScanSession;
use serde::Deserialize;
use serde_json::Value;
use std::sync::{atomic::Ordering, Mutex};
use std::time::Instant;
use tauri::Manager;
pub struct ScanState(pub Mutex<ScanSession>);

async fn call<T: Send + 'static>(
    app: tauri::AppHandle,
    input: bool,
    work: impl FnOnce(&mut ScanSession) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<ScanState>();
        let mut session = state.0.lock().map_err(|e| e.to_string())?;
        if input
            && app
                .state::<crate::AppState>()
                .closing
                .load(Ordering::SeqCst)
        {
            return Err("The application is closing.".into());
        }
        work(&mut session)
    })
    .await
    .map_err(|e| e.to_string())?
}
pub fn shutdown(app: &tauri::AppHandle) {
    if let Some(s) = app.try_state::<ScanState>() {
        if let Ok(mut s) = s.0.lock() {
            s.shutdown();
        }
    }
}
#[tauri::command]
pub async fn scan_self_elevated(app: tauri::AppHandle) -> Result<String, String> {
    call(app, false, |s| s.self_elevated()).await
}
#[tauri::command]
pub async fn scan_foreground(app: tauri::AppHandle) -> Result<Value, String> {
    call(app, false, |s| s.foreground()).await
}
#[tauri::command]
pub async fn scan_window(app: tauri::AppHandle, hwnd: String) -> Result<Value, String> {
    call(app, false, move |s| s.window(&hwnd)).await
}
/// Bring the game window to the front at Start (item 13). Only the window this app began a scan with,
/// only while it is the same program; any doubt answers with a reason and does nothing.
#[tauri::command]
pub async fn scan_focus(app: tauri::AppHandle, hwnd: String, process: String) -> Result<Value, String> {
    call(app, false, move |s| s.focus(&hwnd, &process)).await
}
#[tauri::command]
pub async fn scan_input(app: tauri::AppHandle) -> Result<Value, String> {
    call(app, false, |s| s.input()).await
}
#[tauri::command]
pub async fn scan_begin(app: tauri::AppHandle, hwnd: String) -> Result<(), String> {
    call(app, true, move |s| s.begin(&hwnd)).await
}
#[tauri::command]
pub async fn scan_end(app: tauri::AppHandle) -> Result<(), String> {
    call(app, false, |s| {
        s.end();
        Ok(())
    })
    .await
}
#[tauri::command]
pub async fn scan_click(
    app: tauri::AppHandle,
    hwnd: String,
    ref_width: f64,
    ref_height: f64,
    x: f64,
    y: f64,
) -> Result<Value, String> {
    call(app, true, move |s| {
        s.click(&hwnd, ref_width, ref_height, x, y)
    })
    .await
}
#[tauri::command]
pub async fn scan_drag(
    app: tauri::AppHandle,
    hwnd: String,
    ref_width: f64,
    ref_height: f64,
    x1: f64,
    y1: f64,
    x2: f64,
    y2: f64,
) -> Result<Value, String> {
    call(app, true, move |s| {
        s.drag(&hwnd, ref_width, ref_height, x1, y1, x2, y2)
    })
    .await
}
#[tauri::command]
pub async fn scan_shutdown(app: tauri::AppHandle) -> Result<(), String> {
    call(app, false, |s| {
        s.shutdown();
        Ok(())
    })
    .await
}
#[tauri::command]
pub async fn scan_capture(hwnd: String) -> Result<tauri::ipc::Response, String> {
    let handle = hwnd.parse::<isize>().map_err(|_| "Invalid window handle")?;
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        czno_capture::capture_client(handle).map(|c| c.to_wire())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[derive(Deserialize)]
pub struct ScanRegionRect {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

/// Hash a small client-region capture on the blocking pool. Only the hash and timing cross IPC.
#[tauri::command]
pub async fn scan_hash_region(hwnd: String, ref_width: f64, ref_height: f64, rect: ScanRegionRect) -> Result<Value, String> {
    let handle = hwnd.parse::<isize>().map_err(|_| "Invalid window handle")?;
    tauri::async_runtime::spawn_blocking(move || {
        let start = Instant::now();
        let hash = czno_capture::capture_region_hash(handle, ref_width, ref_height, [rect.left, rect.top, rect.width, rect.height])?;
        Ok(serde_json::json!({ "hash": hash, "ms": start.elapsed().as_secs_f64() * 1_000.0 }))
    })
    .await
    .map_err(|e| e.to_string())?
}
