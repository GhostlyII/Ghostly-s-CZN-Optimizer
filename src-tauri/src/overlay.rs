//! "Keep upgrading?" overlay (Storage Assessment phase 4, 2026-10-25): a small window on top of the game that
//! shows whether the piece on the game's Upgrade screen is still worth upgrading. The main window reads the
//! game and sends the content here; the overlay window only displays it. It never takes focus (the game stays
//! in front) and has no title bar or taskbar button.
use czno_capture::{client_rect, ScreenRect};
use serde::Serialize;
use serde_json::Value;
use std::sync::Mutex;
use std::thread::JoinHandle;
use tauri::{Emitter, Manager};

/// The last content sent (for an overlay page that has just loaded; field 3 is the same for the next-roll lines window), where the app last put the overlay (so a
/// move by the player can be told apart from the app's own), and the hotkey thread while it runs.
#[derive(Default)]
pub struct OverlayState(Mutex<Value>, Mutex<Option<Placement>>, Mutex<Option<HotkeyThread>>, Mutex<Value>);

struct Placement {
    hwnd: isize,
    rect: ScreenRect,
    applying: bool,
}

struct HotkeyThread {
    id: u32,
    worker: JoinHandle<()>,
}

#[derive(Serialize)]
pub struct OverlayRect {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

const LABEL: &str = "overlay";

/// Convert a logical overlay size to physical pixels, fitting even a small client or high-DPI monitor.
fn fit(client: ScreenRect, x: i32, y: i32, width: i32, height: i32) -> ScreenRect {
    let width = width.clamp(1, client.width);
    let height = height.clamp(1, client.height);
    ScreenRect {
        x: x.clamp(client.x, client.x + client.width - width),
        y: y.clamp(client.y, client.y + client.height - height),
        width,
        height,
    }
}

fn outer_rect(w: &tauri::WebviewWindow) -> Result<ScreenRect, String> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
    let hwnd = w.hwnd().map_err(|e| e.to_string())?;
    let mut rect = RECT::default();
    unsafe { GetWindowRect(HWND(hwnd.0), &mut rect) }.map_err(|e| e.to_string())?;
    Ok(ScreenRect { x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top })
}

fn apply_rect(w: &tauri::WebviewWindow, state: &OverlayState, hwnd: isize, rect: ScreenRect) -> Result<ScreenRect, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};
    let overlay = w.hwnd().map_err(|e| e.to_string())?;
    *state.1.lock().map_err(|e| e.to_string())? = Some(Placement { hwnd, rect, applying: true });
    // Tauri set_size sets the inner size, which excludes the shadow window's hidden frame.
    // Move and size the outer HWND in one operation, preserving focus and z-order.
    let move_outer = || unsafe { SetWindowPos(HWND(overlay.0), None, rect.x, rect.y, rect.width, rect.height, SWP_NOACTIVATE | SWP_NOZORDER) }.map_err(|e| e.to_string());
    let applied = (|| {
        move_outer()?;
        if outer_rect(w)? != rect {
            // A cross-monitor move can let WM_DPICHANGED apply a suggested rectangle. Reapply
            // the fit after the transition, then verify the window's actual bounds.
            move_outer()?;
        }
        let actual = outer_rect(w)?;
        if actual != rect {
            return Err("Could not fit the overlay inside the game window.".into());
        }
        Ok(actual)
    })();
    *state.1.lock().map_err(|e| e.to_string())? = applied.as_ref().ok()
        .map(|&rect| Placement { hwnd, rect, applying: false });
    applied
}

/// Places the overlay at an offset from the current game client in physical pixels. The requested
/// size is logical. Return the actual physical rectangle so the first-placement log is accurate.
#[tauri::command]
pub async fn overlay_show(app: tauri::AppHandle, hwnd: String, dx: i32, dy: i32, width: f64, height: f64, payload: Value) -> Result<Option<OverlayRect>, String> {
    let hwnd = hwnd.parse::<isize>().map_err(|_| "Invalid game window.")?;
    let Ok(client) = client_rect(hwnd) else {
        overlay_hide(app).await?;
        return Ok(None);
    };
    if client.width <= 0 || client.height <= 0 {
        overlay_hide(app).await?;
        return Ok(None);
    }
    if let Some(s) = app.try_state::<OverlayState>() {
        *s.0.lock().map_err(|e| e.to_string())? = payload.clone();
    }
    let w = match app.get_webview_window(LABEL) {
        Some(w) => w,
        None => {
            let root = app.state::<crate::AppState>().root.clone();
            let w = tauri::WebviewWindowBuilder::new(&app, LABEL, tauri::WebviewUrl::App("index.html?overlay=1".into()))
                .title("Keep upgrading?")
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .focusable(false)
                .focused(false)
                .resizable(false)
                .shadow(true)
                .visible(false)
                .background_color(tauri::webview::Color(13, 15, 20, 255))
                .data_directory(root.join("webview"))
                .inner_size(width, height)
                .build()
                .map_err(|e| e.to_string())?;
            // Left out of screen captures: the app reads the game by capturing the screen, and the overlay sits
            // on the game (5.0.59 read the overlay instead of the game and kept hiding and showing it).
            if let Ok(h) = w.hwnd() {
                use windows::Win32::UI::WindowsAndMessaging::{SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE};
                let _ = unsafe { SetWindowDisplayAffinity(windows::Win32::Foundation::HWND(h.0), WDA_EXCLUDEFROMCAPTURE) };
            }
            w
        }
    };
    let x = client.x + dx.clamp(0, client.width - 1);
    let y = client.y + dy.clamp(0, client.height - 1);
    let scale = w.monitor_from_point(f64::from(x), f64::from(y)).ok().flatten()
        .map(|m| m.scale_factor()).unwrap_or(w.scale_factor().unwrap_or(1.0));
    let rect = fit(client, x, y, (width * scale).round() as i32, (height * scale).round() as i32);
    let state = app.state::<OverlayState>();
    let rect = match apply_rect(&w, &state, hwnd, rect) {
        Ok(rect) => rect,
        Err(error) => {
            let _ = w.hide();
            return Err(error);
        }
    };
    if !w.is_visible().unwrap_or(false) {
        w.show().map_err(|e| e.to_string())?;
    }
    app.emit_to(LABEL, "overlay:update", payload).map_err(|e| e.to_string())?;
    Ok(Some(OverlayRect { x: rect.x, y: rect.y, width: rect.width, height: rect.height }))
}

#[tauri::command]
pub async fn overlay_hide(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(s) = app.try_state::<OverlayState>() {
        *s.1.lock().map_err(|e| e.to_string())? = None;
    }
    if let Some(w) = app.get_webview_window(LABEL) {
        w.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The content to show, for the overlay page when it starts.
#[tauri::command]
pub fn overlay_state(app: tauri::AppHandle) -> Value {
    app.try_state::<OverlayState>().and_then(|s| s.0.lock().ok().map(|v| v.clone())).unwrap_or(Value::Null)
}

const LINES_LABEL: &str = "overlay-lines";

/// The lines window's rectangle as the page sends it (physical pixels, already scaled into the game's client).
fn lines_rect(x: i32, y: i32, width: i32, height: i32) -> Result<ScreenRect, String> {
    if !(1..=8000).contains(&width) || !(1..=8000).contains(&height) {
        return Err("The next-roll lines window has no usable size.".into());
    }
    Ok(ScreenRect { x, y, width, height })
}

/// Shows the click-through window that puts the next-roll range beside each sub-stat line of the Upgrade pop-up.
/// The rectangle is in physical pixels (the page computes it from the game's client); transparent, never focused,
/// left out of screen captures like the verdict overlay.
#[tauri::command]
pub async fn overlay_lines_show(app: tauri::AppHandle, x: i32, y: i32, width: i32, height: i32, payload: Value) -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};
    let rect = lines_rect(x, y, width, height)?;
    if let Some(s) = app.try_state::<OverlayState>() {
        *s.3.lock().map_err(|e| e.to_string())? = payload.clone();
    }
    let w = match app.get_webview_window(LINES_LABEL) {
        Some(w) => w,
        None => {
            let root = app.state::<crate::AppState>().root.clone();
            let w = tauri::WebviewWindowBuilder::new(&app, LINES_LABEL, tauri::WebviewUrl::App("index.html?overlayLines=1".into()))
                .title("Next-roll ranges")
                .decorations(false)
                .transparent(true)
                .always_on_top(true)
                .skip_taskbar(true)
                .focusable(false)
                .focused(false)
                .resizable(false)
                .shadow(false)
                .visible(false)
                .data_directory(root.join("webview"))
                .inner_size(f64::from(rect.width), f64::from(rect.height))
                .build()
                .map_err(|e| e.to_string())?;
            let _ = w.set_ignore_cursor_events(true);
            if let Ok(h) = w.hwnd() {
                use windows::Win32::UI::WindowsAndMessaging::{SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE};
                let _ = unsafe { SetWindowDisplayAffinity(HWND(h.0), WDA_EXCLUDEFROMCAPTURE) };
            }
            w
        }
    };
    let placed = (|| -> Result<(), String> {
        let hwnd = w.hwnd().map_err(|e| e.to_string())?;
        // Like apply_rect (which writes the verdict overlay's placement, so it is not used here): move, check, and
        // reapply once, because a monitor with another scale can let WM_DPICHANGED undo the first move.
        let move_outer = || unsafe { SetWindowPos(HWND(hwnd.0), None, rect.x, rect.y, rect.width, rect.height, SWP_NOACTIVATE | SWP_NOZORDER) }.map_err(|e| e.to_string());
        move_outer()?;
        if outer_rect(&w)? != rect {
            move_outer()?;
            if outer_rect(&w)? != rect {
                return Err("Could not fit the next-roll lines inside the game window.".into());
            }
        }
        // The content goes first, so the window never shows the previous numbers.
        app.emit_to(LINES_LABEL, "overlay-lines:update", payload).map_err(|e| e.to_string())?;
        if !w.is_visible().unwrap_or(false) {
            w.show().map_err(|e| e.to_string())?;
        }
        Ok(())
    })();
    if placed.is_err() {
        let _ = w.hide();
    }
    placed
}

#[tauri::command]
pub async fn overlay_lines_hide(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(s) = app.try_state::<OverlayState>() {
        *s.3.lock().map_err(|e| e.to_string())? = serde_json::json!({ "ranges": [] });
    }
    if let Some(w) = app.get_webview_window(LINES_LABEL) {
        // Clear the page first, so a later show never paints old numbers.
        let _ = app.emit_to(LINES_LABEL, "overlay-lines:update", serde_json::json!({ "ranges": [] }));
        w.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The ranges to show, for the lines page when it starts.
#[tauri::command]
pub fn overlay_lines_state(app: tauri::AppHandle) -> Value {
    app.try_state::<OverlayState>().and_then(|s| s.3.lock().ok().map(|v| v.clone())).unwrap_or(Value::Null)
}

/// The Scan button in the overlay asks the existing main-window watcher for one read.
#[tauri::command]
pub fn overlay_scan(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != LABEL {
        return Err("Open Keep upgrading? to scan the game.".into());
    }
    // The watcher registers a global listener. Dispatch the app event from Rust, just as
    // the overlay hotkey does, without a renderer-to-renderer emit_to command.
    window.app_handle().emit("overlay:scan", ()).map_err(|e| e.to_string())
}

/// The overlay window moved: when the player dragged it (not where the app put it), the main window is told the
/// new spot (physical pixels), so it can keep the overlay there from now on.
pub fn on_moved(app: &tauri::AppHandle, x: i32, y: i32) {
    let Some(state) = app.try_state::<OverlayState>() else { return };
    let Some(w) = app.get_webview_window(LABEL) else { return };
    // Ignore queued move notifications for a position that has already been superseded.
    let Ok(actual) = outer_rect(&w) else { return };
    if (actual.x, actual.y) != (x, y) { return }
    let Ok(mut placed) = state.1.lock() else { return };
    let Some(p) = placed.as_mut() else { return };
    if p.applying || p.rect == actual { return }
    let Ok(client) = client_rect(p.hwnd) else { return };
    if client.width <= 0 || client.height <= 0 { return }
    let hwnd = p.hwnd;
    let rect = fit(client, x, y, actual.width, actual.height);
    p.rect = rect;
    drop(placed);
    let clamped = rect != actual;
    if clamped && apply_rect(&w, &state, hwnd, rect).is_err() {
        let _ = w.hide();
        return;
    }
    let _ = app.emit("overlay:moved", serde_json::json!({ "x": rect.x, "y": rect.y, "dx": rect.x - client.x, "dy": rect.y - client.y, "clamped": clamped }));
}

/// Ctrl+Shift+U shows or hides the overlay (round 2 R4, the owner's choice). Registered only while the overlay watches
/// the game, so the key combination is not taken from other programs the rest of the time. Each press is sent to
/// the main window as "overlay:hotkey"; "overlay:hotkey-failed" when another program already uses it.
#[tauri::command]
pub fn overlay_hotkey(app: tauri::AppHandle, on: bool) -> Result<(), String> {
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, UnregisterHotKey, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT};
    use windows::Win32::UI::WindowsAndMessaging::{GetMessageW, PeekMessageW, PostThreadMessageW, MSG, PM_NOREMOVE, WM_HOTKEY, WM_QUIT};
    let state = app.state::<OverlayState>();
    let mut thread = state.2.lock().map_err(|e| e.to_string())?;
    if !on {
        if let Some(active) = thread.take() {
            if let Err(error) = unsafe { PostThreadMessageW(active.id, WM_QUIT, WPARAM(0), LPARAM(0)) } {
                if !active.worker.is_finished() {
                    *thread = Some(active);
                    return Err(error.to_string());
                }
            }
            let _ = active.worker.join();
        }
        return Ok(());
    }
    if thread.is_some() {
        return Ok(());
    }
    let (tx, rx) = std::sync::mpsc::channel();
    let handle = app.clone();
    let worker = std::thread::spawn(move || unsafe {
        let mut msg = MSG::default();
        // Ensure the message queue exists before handing its ID to the stop path.
        let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE);
        if RegisterHotKey(None, 1, MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT, 0x55).is_err() {
            let _ = tx.send(None);
            let _ = handle.emit("overlay:hotkey-failed", ());
            return;
        }
        let _ = tx.send(Some(GetCurrentThreadId()));
        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
            if msg.message == WM_HOTKEY {
                let _ = handle.emit("overlay:hotkey", ());
            }
        }
        let _ = UnregisterHotKey(None, 1);
    });
    if let Some(id) = rx.recv().map_err(|e| e.to_string())? {
        *thread = Some(HotkeyThread { id, worker });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fitting_uses_physical_dimensions_and_a_negative_monitor_origin() {
        let client = ScreenRect { x: -1920, y: 48, width: 1280, height: 720 };
        assert_eq!(fit(client, 0, 900, 480, 225), ScreenRect { x: -1120, y: 543, width: 480, height: 225 });
    }

    #[test]
    fn lines_rect_keeps_the_physical_rectangle_and_refuses_an_empty_one() {
        assert_eq!(lines_rect(-1000, 300, 190, 145), Ok(ScreenRect { x: -1000, y: 300, width: 190, height: 145 }));
        assert!(lines_rect(0, 0, 0, 145).is_err());
        assert!(lines_rect(0, 0, 190, -3).is_err());
    }

    #[test]
    fn fitting_shrinks_an_overlay_larger_than_the_game_client() {
        let client = ScreenRect { x: 50, y: 80, width: 350, height: 150 };
        assert_eq!(fit(client, 100, 150, 480, 225), client);
    }
}
