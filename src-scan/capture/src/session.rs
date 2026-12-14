//! The scan session under Tauri: the native half of Electron's `ScreenReader` (electron/screenReader.ts)
//! minus OCR, which runs in the WebView. One instance lives in the app's state (the desktop shell registers thin
//! commands around it); it owns the one persistent window helper, the scan target, the lowered process
//! priority and the guarded input.
//!
//! Input safety, as in the Electron app:
//! - a click or drag is only sent while a scan is running, and only to that scan's window (`no-scan`);
//! - reference coordinates must be finite and inside the reference screen (`outside`);
//! - the window must still exist (`gone`);
//! - the helper script then refuses unless that window is in front and the point is inside its client
//!   area (`not-foreground` / `outside`), and reports `blocked` if Windows refuses the input.
//! Pausing on the player's own mouse/keyboard input stays in the scan flows (src/state/scan.ts,
//! src/state/equipScan.ts), which read `input()` between steps, exactly as today.
use crate::helper::WinHelper;
use crate::priority::PriorityGuard;
use serde_json::{json, Map, Value};
use std::path::PathBuf;
use std::time::Duration;

const CALL_TIMEOUT: Duration = Duration::from_secs(5);

pub struct ScanSession {
    helper_path: PathBuf,
    helper: Option<WinHelper>,
    /// Window the player chose for the current scan; clicks are only ever sent to it.
    target: Option<String>,
    /// The game window of the last scan this app began (kept after `end`): the only window `focus` may raise.
    known_game: Option<String>,
    priority: PriorityGuard,
}

fn valid_hwnd(hwnd: &str) -> Result<(), String> {
    if !hwnd.is_empty() && hwnd.len() <= 20 && hwnd.bytes().all(|b| b.is_ascii_digit()) {
        Ok(())
    } else {
        Err("Invalid window.".into())
    }
}

/// JavaScript's Math.round (half up), used for the same pixel conversion as the Electron app.
fn js_round(v: f64) -> i64 {
    (v + 0.5).floor() as i64
}

fn inside(x: f64, y: f64, ref_w: f64, ref_h: f64) -> bool {
    x.is_finite() && y.is_finite() && ref_w.is_finite() && ref_h.is_finite() && x >= 0.0 && y >= 0.0 && x < ref_w && y < ref_h
}

/// Why the game window may not be raised, or whether it must be restored from minimized first (pure).
pub fn focus_decision(known: Option<&str>, hwnd: &str, expected_process: &str, info: &Value) -> Result<bool, &'static str> {
    if known != Some(hwnd) {
        return Err("unknown-window");
    }
    if info.get("exists").and_then(Value::as_bool) != Some(true) {
        return Err("gone");
    }
    let process = info.get("process").and_then(Value::as_str).unwrap_or("");
    if expected_process.is_empty() || !process.eq_ignore_ascii_case(expected_process) {
        return Err("other-program");
    }
    let client = info.get("client");
    let wide = client.and_then(|c| c.get("width")).and_then(Value::as_f64).unwrap_or(0.0);
    let minimized = info.get("minimized").and_then(Value::as_bool) == Some(true);
    if !minimized && wide <= 0.0 {
        return Err("no-client");
    }
    Ok(minimized)
}

/// The decision plus the raise itself (injected so tests never touch a real window).
pub fn focus_with(known: Option<&str>, hwnd: &str, expected_process: &str, info: &Value, raise: impl FnOnce(isize, bool) -> bool) -> Value {
    match focus_decision(known, hwnd, expected_process, info) {
        Err(reason) => status(reason),
        Ok(restore) => match hwnd.parse::<isize>() {
            Ok(h) if raise(h, restore) => status("focused"),
            _ => status("refused"),
        },
    }
}

/// Restore (when minimized) and raise a window; true when Windows then reports it as the window in front.
fn raise_window(hwnd: isize, restore: bool) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, SetForegroundWindow, ShowWindow, SW_RESTORE};
    let h = HWND(hwnd as *mut core::ffi::c_void);
    unsafe {
        if restore {
            let _ = ShowWindow(h, SW_RESTORE);
        }
        let _ = SetForegroundWindow(h);
        GetForegroundWindow() == h
    }
}

fn status(s: &str) -> Value {
    json!({ "status": s, "lastInput": 0 })
}

/// Keep the process names in sync with GAME_PROCESSES in src/shared/launcherWindows.ts.
fn is_game_window(info: &Value) -> bool {
    let title = info["title"].as_str().unwrap_or_default().trim();
    let process = info["process"].as_str().unwrap_or_default().to_ascii_lowercase();
    title.eq_ignore_ascii_case("Chaos Zero Nightmare") || process.contains("chaoszeronightmare")
        || matches!(process.as_str(), "czn" | "cznlive" | "ssr-stove-shield") || process.starts_with("czn-win")
}

impl ScanSession {
    pub fn new(helper_path: PathBuf) -> ScanSession {
        ScanSession { helper_path, helper: None, target: None, known_game: None, priority: PriorityGuard::default() }
    }

    fn call(&mut self, cmd: &str, args: Map<String, Value>) -> Result<Value, String> {
        if self.helper.is_none() {
            self.helper = Some(WinHelper::start(&self.helper_path)?);
        }
        let res = self.helper.as_mut().unwrap().call(cmd, args, CALL_TIMEOUT);
        // A helper that stopped or stopped answering is replaced on the next call rather than reused.
        if let Err(e) = &res {
            if e.starts_with("The window helper") {
                self.helper = None;
            }
        }
        res
    }

    /// Whether this app runs as administrator: "yes" | "no" | "unknown".
    pub fn self_elevated(&mut self) -> Result<String, String> {
        let r = self.call("self", Map::new())?;
        Ok(r.get("elevated").and_then(Value::as_str).unwrap_or("unknown").to_string())
    }

    /// The window in front (for picking the game window).
    pub fn foreground(&mut self) -> Result<Value, String> {
        let foreground = self.call("foreground", Map::new())?;
        let hwnd = foreground["hwnd"].as_str().and_then(|h| h.parse::<isize>().ok());
        let Some(hwnd) = hwnd.filter(|_| is_game_window(&foreground)) else { return Ok(foreground) };
        let main = crate::main_game_window(hwnd);
        if main != hwnd {
            let candidate = self.window(&main.to_string())?;
            if candidate["exists"] == true && candidate["pid"] == foreground["pid"] {
                return Ok(candidate);
            }
        }
        Ok(foreground)
    }

    pub fn window(&mut self, hwnd: &str) -> Result<Value, String> {
        valid_hwnd(hwnd)?;
        let mut a = Map::new();
        a.insert("hwnd".into(), json!(hwnd));
        self.call("window", a)
    }

    /// Time of the last keyboard/mouse input anywhere and the cursor position.
    pub fn input(&mut self) -> Result<Value, String> {
        self.call("input", Map::new())
    }

    pub fn begin(&mut self, hwnd: &str) -> Result<(), String> {
        valid_hwnd(hwnd)?;
        self.target = Some(hwnd.to_string());
        self.known_game = Some(hwnd.to_string());
        self.priority.lower();
        Ok(())
    }

    /// End the scan: no more input to any window, priorities restored. Safe to call at any time.
    pub fn end(&mut self) {
        self.target = None;
        self.priority.restore();
    }

    /// Bring the game window to the front at Start (item 13, the owner 2026-11-20). Acts only on the window this app
    /// itself began a scan with, and only while it is still the same program (`expected_process`). Any doubt
    /// answers with a reason and does nothing; the caller then falls back to the player switching by hand.
    /// Never used mid-run to win focus back.
    pub fn focus(&mut self, hwnd: &str, expected_process: &str) -> Result<Value, String> {
        valid_hwnd(hwnd)?;
        let info = if self.known_game.as_deref() == Some(hwnd) { self.window(hwnd)? } else { Value::Null };
        Ok(focus_with(self.known_game.as_deref(), hwnd, expected_process, &info, raise_window))
    }

    pub fn target(&self) -> Option<&str> {
        self.target.as_deref()
    }

    pub fn priority_lowered(&self) -> bool {
        self.priority.is_lowered()
    }

    /// Screen point for a reference-screen point inside the window's client area.
    fn to_screen(&mut self, hwnd: &str, ref_w: f64, ref_h: f64, pts: &[(f64, f64)]) -> Result<Option<Vec<(i64, i64)>>, String> {
        let info = self.window(hwnd)?;
        let client = info.get("client");
        if info.get("exists").and_then(Value::as_bool) != Some(true) || client.is_none() {
            return Ok(None);
        }
        let c = client.unwrap();
        let n = |k: &str| c.get(k).and_then(Value::as_f64).unwrap_or(0.0);
        let (cx, cy, cw, ch) = (n("x"), n("y"), n("width"), n("height"));
        if cw <= 0.0 || ch <= 0.0 {
            return Ok(None);
        }
        Ok(Some(pts.iter().map(|&(x, y)| (cx as i64 + js_round(x * cw / ref_w), cy as i64 + js_round(y * ch / ref_h))).collect()))
    }

    /// One left click at a reference-screen point inside the scan's window.
    pub fn click(&mut self, hwnd: &str, ref_w: f64, ref_h: f64, x: f64, y: f64) -> Result<Value, String> {
        if self.target.as_deref() != Some(hwnd) {
            return Ok(status("no-scan"));
        }
        if !inside(x, y, ref_w, ref_h) {
            return Ok(status("outside"));
        }
        let Some(p) = self.to_screen(hwnd, ref_w, ref_h, &[(x, y)])? else { return Ok(status("gone")) };
        let mut a = Map::new();
        a.insert("hwnd".into(), json!(hwnd));
        a.insert("x".into(), json!(p[0].0));
        a.insert("y".into(), json!(p[0].1));
        self.call("click", a)
    }

    /// Press-and-drag between two reference-screen points inside the scan's window (scrolls a list).
    #[allow(clippy::too_many_arguments)]
    pub fn drag(&mut self, hwnd: &str, ref_w: f64, ref_h: f64, x1: f64, y1: f64, x2: f64, y2: f64) -> Result<Value, String> {
        if self.target.as_deref() != Some(hwnd) {
            return Ok(status("no-scan"));
        }
        if !inside(x1, y1, ref_w, ref_h) || !inside(x2, y2, ref_w, ref_h) {
            return Ok(status("outside"));
        }
        let Some(p) = self.to_screen(hwnd, ref_w, ref_h, &[(x1, y1), (x2, y2)])? else { return Ok(status("gone")) };
        let mut a = Map::new();
        a.insert("hwnd".into(), json!(hwnd));
        a.insert("x1".into(), json!(p[0].0));
        a.insert("y1".into(), json!(p[0].1));
        a.insert("x2".into(), json!(p[1].0));
        a.insert("y2".into(), json!(p[1].1));
        self.call("drag", a)
    }

    /// App closing or restarting: end the scan and stop the helper.
    pub fn shutdown(&mut self) {
        self.end();
        self.helper = None;
    }
}

impl Drop for ScanSession {
    fn drop(&mut self) {
        self.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session() -> ScanSession {
        ScanSession::new(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("resources").join("win-helper.ps1"))
    }

    #[test]
    fn refuses_input_without_a_matching_scan_and_outside_points_without_calling_the_helper() {
        let _serial = crate::priority::test_lock();
        let mut s = session();
        assert_eq!(s.click("123", 2560.0, 1440.0, 10.0, 10.0).unwrap()["status"], "no-scan");
        s.begin("123").unwrap();
        assert_eq!(s.click("456", 2560.0, 1440.0, 10.0, 10.0).unwrap()["status"], "no-scan");
        for (x, y) in [(-1.0, 5.0), (5.0, 1440.0), (2560.0, 5.0), (f64::NAN, 5.0), (5.0, f64::INFINITY)] {
            assert_eq!(s.click("123", 2560.0, 1440.0, x, y).unwrap()["status"], "outside");
        }
        assert_eq!(s.drag("123", 2560.0, 1440.0, 10.0, 10.0, 10.0, 2000.0).unwrap()["status"], "outside");
        assert_eq!(s.click("123", f64::NAN, 1440.0, 5.0, 5.0).unwrap()["status"], "outside");
        // None of the above started the helper: refusals happen before any input could be sent.
        assert!(s.helper.is_none());
        s.end();
        assert_eq!(s.click("123", 2560.0, 1440.0, 10.0, 10.0).unwrap()["status"], "no-scan");
        assert!(s.begin("12a").is_err());
        assert!(s.window("1; drop").is_err());
    }

    #[test]
    fn a_missing_window_is_gone_and_nothing_is_clicked() {
        let _serial = crate::priority::test_lock();
        let mut s = session();
        s.begin("1").unwrap();
        assert_eq!(s.click("1", 2560.0, 1440.0, 100.0, 100.0).unwrap()["status"], "gone");
        assert_eq!(s.drag("1", 2560.0, 1440.0, 100.0, 100.0, 100.0, 50.0).unwrap()["status"], "gone");
        s.end();
    }

    #[test]
    fn begin_lowers_and_end_restores_this_process_priority() {
        let _serial = crate::priority::test_lock();
        let me = unsafe { windows::Win32::System::Threading::GetCurrentProcessId() };
        let before = crate::priority::priority_class(me);
        let mut s = session();
        s.begin("123").unwrap();
        assert!(s.priority_lowered());
        assert_eq!(crate::priority::priority_class(me), windows::Win32::System::Threading::BELOW_NORMAL_PRIORITY_CLASS.0);
        s.end();
        assert!(!s.priority_lowered());
        assert_eq!(crate::priority::priority_class(me), before);
        // Dropping a session mid-scan restores too.
        s.begin("123").unwrap();
        drop(s);
        assert_eq!(crate::priority::priority_class(me), before);
    }

    #[test]
    fn reads_self_foreground_window_and_input_through_the_helper() {
        let _serial = crate::priority::test_lock();
        let mut s = session();
        assert!(["yes", "no", "unknown"].contains(&s.self_elevated().unwrap().as_str()));
        assert!(s.foreground().unwrap().get("hwnd").is_some());
        assert_eq!(s.window("1").unwrap()["exists"], false);
        let i = s.input().unwrap();
        assert!(i.get("lastInput").is_some() && i.get("cursor").is_some());
        s.shutdown();
        assert!(s.helper.is_none());
    }

    fn info(process: &str, minimized: bool, width: f64) -> Value {
        json!({ "exists": true, "process": process, "minimized": minimized, "client": { "x": 0, "y": 0, "width": width, "height": 720 } })
    }

    #[test]
    fn focus_only_raises_the_known_game_window_of_the_same_program() {
        let _serial = crate::priority::test_lock();
        let game = info("GameClient.exe", false, 1280.0);
        // Not the window this app began a scan with (or none yet): never touched.
        assert_eq!(focus_decision(None, "5", "GameClient.exe", &game), Err("unknown-window"));
        assert_eq!(focus_decision(Some("6"), "5", "GameClient.exe", &game), Err("unknown-window"));
        // The window is gone, or the handle now belongs to another program (stale handle after a restart).
        assert_eq!(focus_decision(Some("5"), "5", "GameClient.exe", &json!({ "exists": false })), Err("gone"));
        assert_eq!(focus_decision(Some("5"), "5", "GameClient.exe", &info("notepad.exe", false, 800.0)), Err("other-program"));
        assert_eq!(focus_decision(Some("5"), "5", "", &game), Err("other-program"));
        assert_eq!(focus_decision(Some("5"), "5", "GameClient.exe", &info("", false, 1280.0)), Err("other-program"));
        // Visible but with no drawable area.
        assert_eq!(focus_decision(Some("5"), "5", "GameClient.exe", &info("GameClient.exe", false, 0.0)), Err("no-client"));
        // Good: same program (case ignored); minimized windows are restored first.
        assert_eq!(focus_decision(Some("5"), "5", "gameclient.exe", &game), Ok(false));
        assert_eq!(focus_decision(Some("5"), "5", "GameClient.exe", &info("GameClient.exe", true, 0.0)), Ok(true));
    }

    #[test]
    fn focus_reports_what_happened_and_raises_only_after_every_check() {
        let _serial = crate::priority::test_lock();
        let game = info("GameClient.exe", true, 1280.0);
        let mut calls = Vec::new();
        let ok = focus_with(Some("5"), "5", "GameClient.exe", &game, |h, restore| {
            calls.push((h, restore));
            true
        });
        assert_eq!(ok["status"], "focused");
        assert_eq!(calls, vec![(5, true)]);
        // Windows refuses (foreground lock, elevated game): reported, so the caller waits for the player instead.
        assert_eq!(focus_with(Some("5"), "5", "GameClient.exe", &game, |_, _| false)["status"], "refused");
        // A refusal never calls raise.
        let mut called = false;
        assert_eq!(focus_with(Some("9"), "5", "GameClient.exe", &game, |_, _| { called = true; true })["status"], "unknown-window");
        assert!(!called);
    }

    #[test]
    fn focus_on_a_window_this_app_never_began_does_not_start_the_helper() {
        let _serial = crate::priority::test_lock();
        let mut s = session();
        assert_eq!(s.focus("123", "GameClient.exe").unwrap()["status"], "unknown-window");
        assert!(s.helper.is_none());
        assert!(s.focus("12a", "GameClient.exe").is_err());
        // A different handle than the one begun is refused without the helper too ("gone" and the rest of the
        // checks are covered by the pure tests, which need no helper process: other tests count child processes).
        s.known_game = Some("456".into());
        assert_eq!(s.focus("123", "GameClient.exe").unwrap()["status"], "unknown-window");
        assert!(s.helper.is_none());
    }

    #[test]
    fn rounds_like_javascript() {
        assert_eq!((js_round(2.5), js_round(-2.5), js_round(2.49)), (3, -2, 2));
    }
}
