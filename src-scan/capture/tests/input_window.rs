//! Real mouse input through `ScanSession` into controlled test windows only (never the game).
//! Opt-in, because it moves the mouse and clicks for a few seconds: CZNO_INPUT_TEST=1 cargo test
//! --release --test input_window -- --test-threads=1. Uses scripts/scan-spike/test-window.ps1.
use czno_capture::session::ScanSession;
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::{Duration, Instant};

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..")
}

struct TestWindow {
    child: Child,
    hwnd: String,
    log: PathBuf,
}

impl TestWindow {
    fn open(name: &str, x: i32, y: i32, w: i32, h: i32) -> TestWindow {
        let dir = std::env::temp_dir().join(format!("czno-input-{}-{}", std::process::id(), name));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let handle = dir.join("hwnd.txt");
        let log = dir.join("clicks.log");
        let child = Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(root().join("scripts").join("scan-spike").join("test-window.ps1"))
            .args(["-Width", &w.to_string(), "-Height", &h.to_string(), "-X", &x.to_string(), "-Y", &y.to_string(), "-Seconds", "30"])
            .arg("-HandleFile")
            .arg(&handle)
            .arg("-LogFile")
            .arg(&log)
            .spawn()
            .expect("test window");
        let until = Instant::now() + Duration::from_secs(20);
        loop {
            if let Ok(s) = std::fs::read_to_string(&handle) {
                if !s.trim().is_empty() {
                    std::thread::sleep(Duration::from_millis(400));
                    return TestWindow { child, hwnd: s.trim().to_string(), log };
                }
            }
            assert!(Instant::now() < until, "test window did not open");
            std::thread::sleep(Duration::from_millis(100));
        }
    }
    fn events(&self) -> Vec<String> {
        std::thread::sleep(Duration::from_millis(400));
        std::fs::read_to_string(&self.log).unwrap_or_default().lines().map(str::to_string).collect()
    }
}

impl Drop for TestWindow {
    fn drop(&mut self) {
        let _ = self.child.kill();
    }
}

fn enabled() -> bool {
    std::env::var_os("CZNO_INPUT_TEST").is_some()
}

#[test]
fn clicks_and_drags_land_exactly_and_only_when_allowed() {
    if !enabled() {
        return;
    }
    let mut s = ScanSession::new(root().join("resources").join("win-helper.ps1"));
    // 800x600 test window on the primary screen, reference screen 1600x1200 (half scale, as for a smaller game window).
    let a = TestWindow::open("a", 200, 150, 800, 600);

    // No scan yet: refused, nothing received.
    assert_eq!(s.click(&a.hwnd, 1600.0, 1200.0, 200.0, 100.0).unwrap()["status"], "no-scan");
    assert!(a.events().is_empty());

    s.begin(&a.hwnd).unwrap();
    let r = s.click(&a.hwnd, 1600.0, 1200.0, 200.0, 100.0).unwrap();
    assert_eq!(r["status"], "ok", "{r}");
    assert_eq!(a.events(), vec!["down 100 50", "up 100 50"]);

    // A drag (list scrolling) presses at the first point and releases at the second.
    let r = s.drag(&a.hwnd, 1600.0, 1200.0, 400.0, 800.0, 400.0, 300.0).unwrap();
    assert_eq!(r["status"], "ok", "{r}");
    assert_eq!(a.events()[2..], ["down 200 400".to_string(), "up 200 150".to_string()]);

    // Outside the reference screen, or another window than the scan's: refused before any input.
    assert_eq!(s.click(&a.hwnd, 1600.0, 1200.0, 1600.0, 10.0).unwrap()["status"], "outside");
    assert_eq!(s.click("1", 1600.0, 1200.0, 10.0, 10.0).unwrap()["status"], "no-scan");
    assert_eq!(a.events().len(), 4);

    // Another window in front (the player switched away): the helper refuses, nothing reaches either window.
    let b = TestWindow::open("b", 300, 250, 400, 300);
    let r = s.click(&a.hwnd, 1600.0, 1200.0, 200.0, 100.0).unwrap();
    assert_eq!(r["status"], "not-foreground", "{r}");
    assert_eq!(a.events().len(), 4);
    assert!(b.events().is_empty());
    drop(b);

    // Scan ended: refused again.
    s.end();
    assert_eq!(s.click(&a.hwnd, 1600.0, 1200.0, 200.0, 100.0).unwrap()["status"], "no-scan");
    assert_eq!(a.events().len(), 4);
    s.shutdown();
}
