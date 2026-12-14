//! Remembers the main window's size, position and maximized state (window.json in the account
//! folder), so a normal start and "Restart as administrator" come back where the window was. With
//! nothing saved, or a saved spot no longer on any screen (or bigger than it), the window opens at the
//! default size, centred on the primary monitor. Settings → Reset window size goes back to that default.
use serde_json::{json, Value};
use std::{fs, path::Path};
use windows::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MonitorFromRect, MonitorFromWindow, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONULL, MONITOR_DEFAULTTOPRIMARY},
    UI::WindowsAndMessaging::{GetWindowPlacement, GetWindowRect, SetWindowPlacement, SetWindowPos, ShowWindow, SHOW_WINDOW_CMD, SWP_NOMOVE, SWP_NOZORDER, SW_RESTORE, SW_SHOWMAXIMIZED, SW_SHOWNORMAL, WINDOWPLACEMENT},
};

const FILE: &str = "window.json";
/// Default inner size in logical pixels (was 1600x900 on 2026-10-26, the size the game runs at; 1760x990 since 2026-11-22 so Dashboard and Teams fit without a page scroll; a smaller work area still shrinks it, see `center`).
pub const DEFAULT_SIZE: (f64, f64) = (1760.0, 990.0);

fn hwnd(window: &tauri::WebviewWindow) -> Option<HWND> {
    window.hwnd().ok().map(|h| HWND(h.0 as _))
}

/// Saved rectangle (the normal, not maximized, bounds) and whether the window was maximized.
fn parse(v: &Value) -> Option<(RECT, bool)> {
    let n = |k: &str| v.get(k)?.as_i64().map(|x| x as i32);
    let r = RECT { left: n("left")?, top: n("top")?, right: n("right")?, bottom: n("bottom")? };
    (r.right - r.left >= 200 && r.bottom - r.top >= 150).then_some((r, v.get("maximized")?.as_bool()?))
}

/// Writes the window's current placement. A minimized window keeps its normal bounds, so that is fine too.
pub fn save(window: &tauri::WebviewWindow, root: &Path) {
    let Some(h) = hwnd(window) else { return };
    let mut p = WINDOWPLACEMENT { length: std::mem::size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
    if unsafe { GetWindowPlacement(h, &mut p) }.is_err() {
        return;
    }
    let r = p.rcNormalPosition;
    let maximized = p.showCmd == SW_SHOWMAXIMIZED.0 as u32 || unsafe { windows::Win32::UI::WindowsAndMessaging::IsZoomed(h) }.as_bool();
    let v = json!({ "left": r.left, "top": r.top, "right": r.right, "bottom": r.bottom, "maximized": maximized });
    let _ = crate::storage::atomic(&root.join(FILE), v.to_string().as_bytes());
}

/// Places and shows the (hidden) window: the saved placement when it is still on a screen, otherwise centred on the primary monitor.
pub fn restore(window: &tauri::WebviewWindow, root: &Path) {
    let saved = fs::read_to_string(root.join(FILE)).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()).and_then(|v| parse(&v));
    let Some(h) = hwnd(window) else {
        let _ = window.show();
        return;
    };
    if let Some((rect, maximized)) = saved.filter(|(r, _)| fits_a_screen(r)) {
        let p = WINDOWPLACEMENT {
            length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
            showCmd: if maximized { SW_SHOWMAXIMIZED.0 as u32 } else { SW_SHOWNORMAL.0 as u32 },
            rcNormalPosition: rect,
            ..Default::default()
        };
        if unsafe { SetWindowPlacement(h, &p) }.is_ok() {
            let _ = window.set_focus();
            return;
        }
    }
    center(h, unsafe { MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY) });
    unsafe {
        let _ = ShowWindow(h, SHOW_WINDOW_CMD(SW_SHOWNORMAL.0));
    }
    let _ = window.set_focus();
}

/// Settings → Reset window size: back to the default size (not maximized), centred on the screen the
/// window is on now, and saved so the next start opens the same way.
pub fn reset(window: &tauri::WebviewWindow, root: &Path) -> Result<(), String> {
    let h = hwnd(window).ok_or("No window.")?;
    unsafe {
        let _ = ShowWindow(h, SHOW_WINDOW_CMD(SW_RESTORE.0));
    }
    // Outer size = the default inner size at this screen's scale plus the frame (title bar and borders).
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let (inner, outer) = (window.inner_size().map_err(|e| e.to_string())?, window.outer_size().map_err(|e| e.to_string())?);
    let w = (DEFAULT_SIZE.0 * scale).round() as i32 + outer.width as i32 - inner.width as i32;
    let hgt = (DEFAULT_SIZE.1 * scale).round() as i32 + outer.height as i32 - inner.height as i32;
    unsafe {
        let _ = SetWindowPos(h, None, 0, 0, w, hgt, SWP_NOMOVE | SWP_NOZORDER);
    }
    center(h, unsafe { MonitorFromWindow(h, MONITOR_DEFAULTTOPRIMARY) });
    save(window, root);
    Ok(())
}

/// A saved spot is used only while it is on a screen and not bigger than that screen's work area
/// (a smaller monitor or a higher display scale since it was saved).
fn fits_a_screen(r: &RECT) -> bool {
    let monitor = unsafe { MonitorFromRect(r, MONITOR_DEFAULTTONULL) };
    if monitor.is_invalid() {
        return false;
    }
    let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    if !unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
        return true;
    }
    let work = info.rcWork;
    r.right - r.left <= work.right - work.left && r.bottom - r.top <= work.bottom - work.top
}

/// Centres the window on a monitor's work area, shrinking it first when it is bigger than that area
/// (1600×900 does not fit a 1600×900 screen with its taskbar).
fn center(h: HWND, monitor: HMONITOR) {
    unsafe {
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        let mut win = RECT::default();
        if !GetMonitorInfoW(monitor, &mut info).as_bool() || GetWindowRect(h, &mut win).is_err() {
            return;
        }
        let work = info.rcWork;
        let (ww, wh) = (work.right - work.left, work.bottom - work.top);
        let (w, hgt) = ((win.right - win.left).min(ww), (win.bottom - win.top).min(wh));
        let x = work.left + (ww - w) / 2;
        let y = work.top + (wh - hgt) / 2;
        let _ = SetWindowPos(h, None, x, y, w, hgt, SWP_NOZORDER);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saved_placement_is_read_back_and_nonsense_is_ignored() {
        let v = json!({ "left": -1900, "top": 100, "right": -400, "bottom": 1020, "maximized": false });
        let (r, max) = parse(&v).unwrap();
        assert_eq!((r.left, r.top, r.right, r.bottom, max), (-1900, 100, -400, 1020, false));
        assert!(parse(&json!({ "left": 0, "top": 0, "right": 50, "bottom": 50, "maximized": true })).is_none());
        assert!(parse(&json!({ "left": 0 })).is_none());
    }

    #[test]
    fn a_spot_on_no_screen_is_not_used() {
        let far = RECT { left: 100_000, top: 100_000, right: 101_000, bottom: 100_800 };
        assert!(unsafe { MonitorFromRect(&far, MONITOR_DEFAULTTONULL) }.is_invalid());
        assert!(!fits_a_screen(&far));
    }

    #[test]
    fn a_saved_size_bigger_than_its_screen_is_not_used() {
        assert!(!fits_a_screen(&RECT { left: 0, top: 0, right: 40_000, bottom: 30_000 }));
        assert!(fits_a_screen(&RECT { left: 10, top: 10, right: 810, bottom: 610 }));
    }
}
