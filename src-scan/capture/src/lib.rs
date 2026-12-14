//! Screen capture for CZNO Optimizer's screen reader under Tauri (feasibility spike, REVIEW-012).
//!
//! Replaces Electron's `desktopCapturer` + `nativeImage.crop` in `electron/screenReader.ts`: it captures
//! what is on screen inside the game window's client area (like a screenshot, so whatever covers the
//! game is captured too, exactly as today), in physical pixels. Nothing here reads the game's memory or
//! files or sends it input; clicks stay in `resources/win-helper.ps1`.
//!
//! Wire format handed to the WebView (`scan_capture` command, to be registered by the shell):
//! 8-byte header (width, height as little-endian u32) + width x height RGBA bytes, top row first.

pub mod helper;
pub mod priority;
pub mod session;

use std::hash::{DefaultHasher, Hash, Hasher};
use windows::core::BOOL;
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Gdi::{
    BitBlt, ClientToScreen, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits, ReleaseDC,
    SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS, HGDIOBJ, SRCCOPY,
};
use windows::Win32::UI::HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetClientRect, GetWindow, GetWindowTextLengthW, GetWindowThreadProcessId, IsIconic,
    IsWindow, IsWindowVisible, GW_OWNER,
};

/// A captured rectangle of the screen, RGBA, top row first.
pub struct Capture {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

impl Capture {
    /// The wire format for the WebView (see the module comment).
    pub fn to_wire(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(8 + self.rgba.len());
        out.extend_from_slice(&self.width.to_le_bytes());
        out.extend_from_slice(&self.height.to_le_bytes());
        out.extend_from_slice(&self.rgba);
        out
    }
}

/// Screen rectangle (physical pixels) of a window's client area.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScreenRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// Make this process per-monitor DPI aware (v2), so window and screen coordinates are physical pixels.
/// Tauri's manifest already declares this; tools and tests call it themselves. Harmless if already set.
pub fn ensure_dpi_aware() {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
}

/// The client area of a window in screen coordinates, or an error the reader can show.
pub fn client_rect(hwnd: isize) -> Result<ScreenRect, String> {
    unsafe {
        let h = HWND(hwnd as *mut core::ffi::c_void);
        if !IsWindow(Some(h)).as_bool() {
            return Err("The game window is gone.".into());
        }
        if IsIconic(h).as_bool() {
            return Err("The game window is minimized.".into());
        }
        let mut r = RECT::default();
        GetClientRect(h, &mut r).map_err(|e| format!("Could not read the window size: {e}"))?;
        let mut origin = POINT { x: 0, y: 0 };
        if !ClientToScreen(h, &mut origin).as_bool() {
            return Err("Could not locate the game window.".into());
        }
        Ok(ScreenRect { x: origin.x, y: origin.y, width: r.right - r.left, height: r.bottom - r.top })
    }
}

/// Reject title strips and tiny or implausible clients. Reading only, so odd aspect ratios are allowed (the owner, 2026-11-20).
fn readable_size(rect: ScreenRect) -> bool {
    rect.width >= 400 && rect.height >= 300 && rect.width <= 16384 && rect.height <= 16384
}

fn readable_client_rect(hwnd: isize) -> Result<ScreenRect, String> {
    let rect = client_rect(hwnd)?;
    if !readable_size(rect) {
        return Err("Game window is minimized or too small. Restore or resize it and try again.".into());
    }
    Ok(rect)
}

/// If a game process brought a small/owned companion window forward, prefer its largest visible,
/// titled, unowned client in the same process. Leave selection unchanged if none can be verified.
pub fn main_game_window(hwnd: isize) -> isize {
    let selected = HWND(hwnd as *mut core::ffi::c_void);
    unsafe {
        let mut pid = 0;
        GetWindowThreadProcessId(selected, Some(&mut pid));
        if pid == 0 {
            return hwnd;
        }
        let mut found = MainWindow { pid, hwnd, area: 0 };
        let _ = EnumWindows(Some(choose_main_window), LPARAM((&mut found as *mut MainWindow) as isize));
        found.hwnd
    }
}

struct MainWindow {
    pid: u32,
    hwnd: isize,
    area: i64,
}

unsafe extern "system" fn choose_main_window(window: HWND, data: LPARAM) -> BOOL {
    let found = unsafe { &mut *(data.0 as *mut MainWindow) };
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut pid)) };
    if pid != found.pid || !unsafe { IsWindowVisible(window).as_bool() }
        || unsafe { GetWindow(window, GW_OWNER).is_ok() || GetWindowTextLengthW(window) == 0 }
    {
        return BOOL(1);
    }
    let hwnd = window.0 as isize;
    if let Ok(rect) = readable_client_rect(hwnd) {
        let area = i64::from(rect.width) * i64::from(rect.height);
        if area > found.area {
            found.hwnd = hwnd;
            found.area = area;
        }
    }
    BOOL(1)
}

/// Capture a rectangle of the (virtual) screen.
pub fn capture_rect(rect: ScreenRect) -> Result<Capture, String> {
    if rect.width <= 0 || rect.height <= 0 || rect.width > 16384 || rect.height > 16384 {
        return Err("The game window is too small or too large to capture.".into());
    }
    unsafe {
        let screen = GetDC(None);
        if screen.is_invalid() {
            return Err("Could not capture the screen.".into());
        }
        let mem = CreateCompatibleDC(Some(screen));
        let bmp = CreateCompatibleBitmap(screen, rect.width, rect.height);
        let old = SelectObject(mem, HGDIOBJ(bmp.0));
        let blit = BitBlt(mem, 0, 0, rect.width, rect.height, Some(screen), rect.x, rect.y, SRCCOPY | CAPTUREBLT);
        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: rect.width,
                biHeight: -rect.height, // top row first
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut px = vec![0u8; rect.width as usize * rect.height as usize * 4];
        SelectObject(mem, old);
        let lines = GetDIBits(mem, bmp, 0, rect.height as u32, Some(px.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS);
        let _ = DeleteObject(HGDIOBJ(bmp.0));
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);
        blit.map_err(|e| format!("Could not capture the screen: {e}"))?;
        if lines != rect.height {
            return Err("Could not capture the screen.".into());
        }
        // GDI gives BGRA with an undefined alpha byte; the reader wants opaque RGBA.
        for p in px.chunks_exact_mut(4) {
            p.swap(0, 2);
            p[3] = 255;
        }
        Ok(Capture { width: rect.width as u32, height: rect.height as u32, rgba: px })
    }
}

/// Capture what is on screen inside a window's client area (the screen reader's `read`).
pub fn capture_client(hwnd: isize) -> Result<Capture, String> {
    capture_rect(readable_client_rect(hwnd)?)
}

/// Scale a reader rectangle into the client area, using the same pixel rounding as the OCR reader.
fn client_region(client: ScreenRect, ref_width: f64, ref_height: f64, rect: [f64; 4]) -> Result<ScreenRect, String> {
    let [left, top, width, height] = rect;
    if ![ref_width, ref_height, left, top, width, height].into_iter().all(f64::is_finite)
        || left < 0.0 || top < 0.0 || width <= 0.0 || height <= 0.0
        || left + width > ref_width || top + height > ref_height
    {
        return Err("The scan region must be inside the reference screen.".into());
    }
    let sx = f64::from(client.width) / ref_width;
    let sy = f64::from(client.height) / ref_height;
    let x = (left * sx).round() as i32;
    let y = (top * sy).round() as i32;
    let width = ((width * sx).round() as i32).min(client.width - x);
    let height = ((height * sy).round() as i32).min(client.height - y);
    if width < 1 || height < 1 || i64::from(width) * i64::from(height) > 1_000_000 {
        return Err("The scan region is empty or too large for a quick check.".into());
    }
    Ok(ScreenRect { x: client.x + x, y: client.y + y, width, height })
}

fn region_hash(rect: ScreenRect) -> Result<String, String> {
    let captured = capture_rect(rect)?;
    let mut hash = DefaultHasher::new();
    captured.width.hash(&mut hash);
    captured.height.hash(&mut hash);
    captured.rgba.hash(&mut hash);
    Ok(format!("{:016x}", hash.finish()))
}

/// Capture and fingerprint just the requested screen region. No full-frame capture or OCR.
pub fn capture_region_hash(hwnd: isize, ref_width: f64, ref_height: f64, rect: [f64; 4]) -> Result<String, String> {
    region_hash(client_region(readable_client_rect(hwnd)?, ref_width, ref_height, rect)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wire_format_has_header_and_rgba() {
        let c = Capture { width: 2, height: 1, rgba: vec![1, 2, 3, 255, 4, 5, 6, 255] };
        let w = c.to_wire();
        assert_eq!(&w[0..4], &2u32.to_le_bytes());
        assert_eq!(&w[4..8], &1u32.to_le_bytes());
        assert_eq!(&w[8..], &[1, 2, 3, 255, 4, 5, 6, 255]);
    }

    #[test]
    fn captures_a_screen_rectangle_opaque() {
        ensure_dpi_aware();
        let c = capture_rect(ScreenRect { x: 0, y: 0, width: 64, height: 32 }).expect("capture");
        assert_eq!((c.width, c.height, c.rgba.len()), (64, 32, 64 * 32 * 4));
        assert!(c.rgba.chunks_exact(4).all(|p| p[3] == 255));
    }

    #[test]
    fn refuses_bad_rectangles_and_windows() {
        assert!(capture_rect(ScreenRect { x: 0, y: 0, width: 0, height: 10 }).is_err());
        assert!(client_rect(0x7fff_fff0).is_err());
    }

    #[test]
    fn rejects_title_strips_but_accepts_common_game_client_sizes() {
        let readable = |width, height| readable_size(ScreenRect { x: -20, y: 80, width, height });
        assert!(!readable(2560, 48));
        assert!(!readable(640, 299));
        assert!(!readable(399, 800));
        assert!(readable(2560, 600));
        assert!(readable(5120, 1440));
        assert!(readable(1851, 1041));
        assert!(readable(800, 600));
        assert!(readable(3440, 1440));
    }

    #[test]
    fn scales_hash_region_into_a_physical_client_offset_and_refuses_invalid_requests() {
        let client = ScreenRect { x: -300, y: 100, width: 1851, height: 1041 };
        assert_eq!(client_region(client, 2560.0, 1440.0, [1925.0, 386.0, 175.0, 377.0]).unwrap(),
            ScreenRect { x: 1092, y: 379, width: 127, height: 273 });
        assert!(client_region(client, 2560.0, 1440.0, [0.0, 0.0, 2560.0, 1440.0]).is_err());
        assert!(client_region(client, 2560.0, 1440.0, [2500.0, 0.0, 80.0, 40.0]).is_err());
        assert!(client_region(client, 2560.0, 1440.0, [f64::NAN, 0.0, 8.0, 8.0]).is_err());
    }

    #[test]
    #[ignore = "desktop timing measurement; run explicitly with --nocapture"]
    fn measure_upgrade_region_hash() {
        ensure_dpi_aware();
        for (width, height) in [(175, 377), (263, 566)] {
            let rect = ScreenRect { x: 0, y: 0, width, height };
            let _ = region_hash(rect).expect("warm-up");
            let mut times = Vec::new();
            for _ in 0..50 {
                let started = std::time::Instant::now();
                assert_eq!(region_hash(rect).expect("hash").len(), 16);
                times.push(started.elapsed().as_secs_f64() * 1_000.0);
            }
            times.sort_by(f64::total_cmp);
            println!("{width}x{height}: median {:.2} ms, p95 {:.2} ms, max {:.2} ms", times[25], times[47], times[49]);
        }
    }

    #[test]
    fn runs_the_unchanged_window_helper() {
        let _serial = crate::priority::test_lock();
        use serde_json::Map;
        let script = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("resources").join("win-helper.ps1");
        let mut h = helper::WinHelper::start(&script).expect("helper starts");
        let t = std::time::Duration::from_secs(10);
        let me = h.call("self", Map::new(), t).expect("self");
        assert!(me.get("elevated").is_some(), "{me}");
        let fg = h.call("foreground", Map::new(), t).expect("foreground");
        assert!(fg.get("hwnd").is_some(), "{fg}");
        // The script's own errors come back as Err with its message.
        assert!(h.call("no-such-command", Map::new(), t).is_err());
        // ...and the helper keeps answering afterwards.
        assert!(h.call("self", Map::new(), t).is_ok());
    }
}
