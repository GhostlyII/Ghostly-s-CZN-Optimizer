use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::{Local, Utc};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::Manager;

pub fn image(data: &str, limit: usize) -> Result<(Vec<u8>, &'static str), String> {
    let (head, body) = data.split_once(',').ok_or("Unsupported image.")?;
    let ext = match head {
        "data:image/png;base64" => "png",
        "data:image/jpeg;base64" => "jpg",
        "data:image/webp;base64" => "webp",
        _ => return Err("Unsupported image (PNG, JPG or WebP).".into()),
    };
    if body.len() > limit.saturating_mul(4) / 3 + 8 {
        return Err("Image too large.".into());
    }
    let bytes = STANDARD.decode(body).map_err(|_| "Invalid image data.")?;
    if bytes.len() > limit {
        return Err("Image too large.".into());
    }
    Ok((bytes, ext))
}
fn data_url(path: &Path) -> Result<String, String> {
    let mime = match path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => "image/png",
    };
    Ok(format!(
        "data:{mime};base64,{}",
        STANDARD.encode(fs::read(path).map_err(|e| e.to_string())?)
    ))
}
fn pictures(dir: &Path, prefix: &str) -> Result<Vec<PathBuf>, String> {
    if !dir.exists() {
        return Ok(vec![]);
    }
    Ok(fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .map(|e| e.path())
        .filter(|p| {
            p.file_stem().and_then(|s| s.to_str()) == Some(prefix)
                && ["png", "jpg", "jpeg", "webp"]
                    .contains(&p.extension().and_then(|s| s.to_str()).unwrap_or(""))
        })
        .collect())
}
fn id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 40
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}
fn set_picture(dir: &Path, prefix: &str, data: &str) -> Result<Value, String> {
    let (bytes, ext) = image(data, 15 * 1024 * 1024)?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let dest = dir.join(format!("{prefix}.{ext}"));
    crate::storage::atomic(&dest, &bytes)?;
    for p in pictures(dir, prefix)? {
        if p != dest {
            fs::remove_file(p).map_err(|e| e.to_string())?;
        }
    }
    Ok(json!({"ok":true}))
}
fn remove_picture(dir: &Path, prefix: &str) -> Result<Value, String> {
    for p in pictures(dir, prefix)? {
        fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    Ok(json!({"ok":true}))
}
pub fn allowed_url(url: &str) -> bool {
    const HOSTS: [&str; 9] = [
        "www.prydwen.gg",
        "prydwen.gg",
        "docs.google.com",
        "czn.gg",
        "game8.co",
        "github.com",
        "gamewith.net",
        // The sidebar Feedback button (the owner's Google Form, 2026-11-28).
        "forms.gle",
        // The sidebar and Settings "Support on Ko-fi" button (the owner's Ko-fi page, 2026-11-29).
        "ko-fi.com",
    ];
    tauri::Url::parse(url)
        .is_ok_and(|u| u.scheme() == "https" && u.host_str().is_some_and(|h| HOSTS.contains(&h)))
}
pub fn open(target: &str, verb: &str, args: Option<&str>) -> Result<(), String> {
    use windows::{
        core::PCWSTR,
        Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
    };
    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }
    let t = wide(target);
    let v = wide(verb);
    let a = args.map(wide);
    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(v.as_ptr()),
            PCWSTR(t.as_ptr()),
            a.as_ref().map_or(PCWSTR::null(), |s| PCWSTR(s.as_ptr())),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if result.0 as isize <= 32 {
        Err("Windows did not open the item (or the request was declined).".into())
    } else {
        Ok(())
    }
}
pub fn log(root: &Path, entry: &Value, picture: Option<&str>) -> Result<Value, String> {
    use std::io::Write;
    let dir = root.join("data/logs");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let text = |k: &str, n: usize| {
        entry
            .get(k)
            .and_then(Value::as_str)
            .unwrap_or("")
            .chars()
            .take(n)
            .collect::<String>()
    };
    let kind = text("kind", 40);
    let message = text("message", 2000);
    let details = text("details", 20000);
    let now = Local::now();
    let mut saved = None;
    if let Some(data) = picture {
        if let Ok((bytes, ext)) = image(data, 30 * 1024 * 1024) {
            let name = format!(
                "{}_{}-{}.{}",
                now.format("%Y-%m-%d_%H%M%S"),
                kind.chars()
                    .filter(char::is_ascii_alphanumeric)
                    .collect::<String>(),
                Utc::now().timestamp_nanos_opt().unwrap_or_default(), ext
            );
            crate::storage::atomic(&dir.join(&name), &bytes)?;
            saved = Some(name);
        }
    }
    let mut line = format!("[{}] {}: {}\n", Utc::now().to_rfc3339(), kind, message);
    for l in details.lines() {
        line.push_str(&format!("    {l}\n"));
    }
    if let Some(name) = &saved {
        line.push_str(&format!("    picture: {name}\n"));
    }
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join(format!("{}.log", now.format("%Y-%m-%d"))))
        .and_then(|mut f| f.write_all(line.as_bytes()))
        .map_err(|e| e.to_string())?;
    let mut pics = vec![];
    if let Ok(items) = fs::read_dir(&dir) {
        for p in items.flatten() {
            if let Ok(meta) = p.metadata() {
                if !meta.is_file() {
                    continue;
                }
                if let Ok(time) = meta.modified() {
                    if time.elapsed().is_ok_and(|t| t.as_secs() > 30 * 86400) {
                        let _ = fs::remove_file(p.path());
                    } else if p.path().extension().is_some_and(|s| s == "png" || s == "jpg" || s == "webp") {
                        pics.push((time, p.path()));
                    }
                }
            }
        }
    }
    pics.sort_by(|a, b| b.0.cmp(&a.0));
    for (_, p) in pics.into_iter().skip(40) {
        let _ = fs::remove_file(p);
    }
    Ok(json!({"ok":true,"picture":saved}))
}
/// Writes one crash report (`crash-YYYY-MM-DD_HH-MM-SS.log`) beside the app: a header with the app and
/// PC details, then `body` (what happened, where, recent steps, how to recreate). Keeps the newest 30
/// reports and notes the file in the daily error log. The Windows user folder is hidden.
pub fn crash_report(root: &Path, source: &str, body: &str) -> Result<Value, String> {
    let dir = crate::crash_reports_dir(root);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let now = Local::now();
    let base = format!("crash-{}", now.format("%Y-%m-%d_%H-%M-%S"));
    let mut name = format!("{base}.log");
    let mut n = 2;
    while dir.join(&name).exists() {
        name = format!("{base}_{n}.log");
        n += 1;
    }
    let body: String = body.chars().take(200_000).collect();
    let header = [
        "Ghostly's CZN Optimizer - crash report".to_string(),
        "=====================================".into(),
        format!("Date:           {}", now.format("%A, %B %-d, %Y at %H:%M:%S (%Z)")),
        format!("App version:    {}", env!("CARGO_PKG_VERSION")),
        format!("Crashed part:   {}", if source == "native" { "native (Rust) side" } else { "window (user interface)" }),
        format!("Windows:        {} | WebView2 {}", std::env::consts::ARCH, tauri::webview_version().unwrap_or_else(|_| "not found".into())),
        format!("Administrator:  {}", crate::is_elevated()),
        format!("Data folder:    {}", root.to_string_lossy()),
        String::new(),
        "Your inventory, characters and builds are not in this file. Your data was saved; nothing was reset.".into(),
        String::new(),
    ]
    .join("\n");
    let text = mask_user(&format!("{header}\n{body}\n"));
    // CRLF so Notepad on older Windows shows the lines too.
    crate::storage::atomic(&dir.join(&name), text.replace("\r\n", "\n").replace('\n', "\r\n").as_bytes())?;
    let mut reports: Vec<PathBuf> = fs::read_dir(&dir)
        .map(|it| it.flatten().map(|e| e.path()).filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("crash-"))).collect())
        .unwrap_or_default();
    reports.sort();
    let extra = reports.len().saturating_sub(30);
    for old in reports.into_iter().take(extra) {
        let _ = fs::remove_file(old);
    }
    let _ = log(root, &json!({"kind":"crash","message":format!("Crash report written: {name}"),"details":format!("folder: {}", mask_user(&dir.to_string_lossy()))}), None);
    Ok(json!({"ok":true,"name":name,"path":dir.join(&name)}))
}
/// Hides the Windows user folder in a path or log line ("C:\\Users\\Name\\..." -> "%USERPROFILE%\\...").
fn mask_user(text: &str) -> String {
    match std::env::var("USERPROFILE") {
        Ok(home) if !home.is_empty() => text.replace(&home, "%USERPROFILE%").replace(&home.replace('\\', "/"), "%USERPROFILE%"),
        _ => text.to_string(),
    }
}
/// The newest `max` lines of the error log (data/logs/*.log), oldest first.
fn recent_log_lines(root: &Path, max: usize) -> Vec<String> {
    let mut files: Vec<PathBuf> = fs::read_dir(root.join("data/logs"))
        .map(|it| it.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "log")).collect())
        .unwrap_or_default();
    files.sort();
    let mut lines = vec![];
    for f in files.iter().rev() {
        let text = fs::read_to_string(f).unwrap_or_default();
        let mut these: Vec<String> = text.lines().map(str::to_string).collect();
        these.append(&mut lines);
        lines = these;
        if lines.len() >= max {
            break;
        }
    }
    let skip = lines.len().saturating_sub(max);
    lines.into_iter().skip(skip).collect()
}
/// "Copy diagnostic info": what the app is and how it runs, plus recent error-log lines. Never reads the account.
fn diagnostics(state: &crate::AppState) -> String {
    let mut out = vec![
        format!("Ghostly’s CZN Optimizer {} (Tauri)", env!("CARGO_PKG_VERSION")),
        format!("Portable: {} | Administrator: {}", state.portable, crate::is_elevated()),
        format!("Windows: {} | WebView2: {}", std::env::consts::ARCH, tauri::webview_version().unwrap_or_else(|_| "not found".into())),
        format!("CPU: {} ({} threads)", crate::cpu_model(), std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1)),
        format!("Data folder: {}", mask_user(&state.root.to_string_lossy())),
        format!("Generated: {}", Local::now().format("%Y-%m-%d %H:%M:%S")),
        String::new(),
        "Recent error log (newest last):".into(),
    ];
    let log = recent_log_lines(&state.root, 60);
    if log.is_empty() {
        out.push("  (empty)".into());
    }
    out.extend(log.iter().map(|l| mask_user(l)));
    out.join("\n")
}
pub fn request(app: &tauri::AppHandle, action: &str, p: &Value) -> Result<Value, String> {
    let state = app.state::<crate::AppState>();
    state.wait_ready()?;
    let root = &state.root;
    let s = |key: &str| p.get(key).and_then(Value::as_str).unwrap_or("");
    match action {
        "app.diagnostics" => Ok(json!(diagnostics(&state))),
        "app.resetWindowSize" => {
            let w = app.get_webview_window("main").ok_or("No main window.")?;
            crate::window_state::reset(&w, root)?;
            Ok(Value::Null)
        }
        "background.get" => {
            let v = pictures(&root.join("appearance"), "background")?
                .into_iter()
                .next()
                .map(|f| data_url(&f))
                .transpose()?;
            Ok(json!(v))
        }
        "background.set" => {
            let _g = state.media_io.lock().map_err(|e| e.to_string())?;
            set_picture(&root.join("appearance"), "background", s("dataUrl"))
        }
        "background.remove" => {
            let _g = state.media_io.lock().map_err(|e| e.to_string())?;
            remove_picture(&root.join("appearance"), "background")
        }
        "portraits.list" => {
            let dir = root.join("portraits");
            let mut out = serde_json::Map::new();
            if dir.exists() {
                for entry in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
                    let path = entry.path();
                    let key = path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
                    if id(key)
                        && path
                            .extension()
                            .and_then(|s| s.to_str())
                            .is_some_and(|e| ["png", "jpg", "jpeg", "webp"].contains(&e))
                        && entry.file_type().is_ok_and(|t| t.is_file())
                    {
                        out.insert(key.to_string(), json!(data_url(&path)?));
                    }
                }
            }
            Ok(Value::Object(out))
        }
        "portraits.set" | "portraits.remove" => {
            let key = s("characterId");
            if !id(key) {
                return Err("Invalid character id.".into());
            }
            let _g = state.media_io.lock().map_err(|e| e.to_string())?;
            if action == "portraits.set" {
                set_picture(&root.join("portraits"), key, s("dataUrl"))
            } else {
                remove_picture(&root.join("portraits"), key)
            }
        }
        "files.saveText" | "files.savePng" => {
            let png = action.ends_with("Png");
            let bytes = if png {
                let (b, e) = image(s("dataUrl"), 30 * 1024 * 1024)?;
                if e != "png" {
                    return Err("Not a PNG image.".into());
                }
                b
            } else {
                s("text").as_bytes().to_vec()
            };
            let name = s("defaultName")
                .chars()
                .map(|c| {
                    if c.is_ascii_alphanumeric() || " ._-".contains(c) {
                        c
                    } else {
                        '_'
                    }
                })
                .take(80)
                .collect::<String>();
            let name = if name.is_empty() {
                if png {
                    "showcase.png".into()
                } else {
                    "account.json".into()
                }
            } else {
                name
            };
            let parent = app
                .get_webview_window("main")
                .ok_or("App window is unavailable")?;
            let mut dialog = rfd::FileDialog::new()
                .set_parent(&parent)
                .set_file_name(&name);
            if let Ok(dir) = if png {
                app.path().picture_dir()
            } else {
                app.path().document_dir()
            } {
                dialog = dialog.set_directory(dir);
            }
            dialog = if png {
                dialog.add_filter("PNG image", &["png"])
            } else {
                dialog
                    .add_filter("JSON", &["json"])
                    .add_filter("All files", &["*"])
            };
            let Some(file) = dialog.save_file() else {
                return Ok(json!({"canceled":true}));
            };
            crate::storage::atomic(&file, &bytes)?;
            Ok(json!({"canceled":false,"path":file}))
        }
        "files.openText" => {
            let parent = app
                .get_webview_window("main")
                .ok_or("App window is unavailable")?;
            let mut dialog = rfd::FileDialog::new().set_parent(&parent);
            // Import starts in the snapshots folder (synced accounts are saved there).
            if p.get("start").and_then(Value::as_str) == Some("snapshots") {
                let dir = crate::snapshots_dir(root);
                if fs::create_dir_all(&dir).is_ok() {
                    dialog = dialog.set_directory(dir);
                }
            }
            let Some(file) = dialog
                .add_filter("JSON", &["json"])
                .add_filter("All files", &["*"])
                .pick_file()
            else {
                return Ok(json!({"canceled":true}));
            };
            if fs::metadata(&file).map_err(|e| e.to_string())?.len() > 50 * 1024 * 1024 {
                return Ok(json!({"canceled":false,"error":"File is larger than 50 MB."}));
            }
            Ok(
                json!({"canceled":false,"name":file.file_name().unwrap_or_default().to_string_lossy(),"text":fs::read_to_string(&file).map_err(|e|e.to_string())?}),
            )
        }
        "files.openImages" => {
            let parent = app
                .get_webview_window("main")
                .ok_or("App window is unavailable")?;
            let dialog = rfd::FileDialog::new()
                .set_parent(&parent)
                .add_filter("Images", &["png", "jpg", "jpeg", "webp"]);
            let files = if p["multi"] == true {
                dialog.pick_files()
            } else {
                dialog.pick_file().map(|p| vec![p])
            };
            let Some(paths) = files else {
                return Ok(json!({"canceled":true,"files":[]}));
            };
            let mut files = vec![];
            for path in paths {
                if fs::metadata(&path).is_ok_and(|m| m.len() <= 15 * 1024 * 1024) {
                    files.push(json!({"name":path.file_name().unwrap_or_default().to_string_lossy(),"dataUrl":data_url(&path)?}));
                }
            }
            Ok(json!({"canceled":false,"files":files}))
        }
        "app.log" => {
            let _g = state.media_io.lock().map_err(|e| e.to_string())?;
            log(root, &p["entry"], p["pngDataUrl"].as_str())
        }
        "app.crashReport" => {
            let _g = state.media_io.lock().map_err(|e| e.to_string())?;
            crash_report(root, "window", s("text"))
        }
        "app.openCrashReports" => {
            let dir = crate::crash_reports_dir(root);
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            open(&dir.to_string_lossy(), "open", None)?;
            Ok(json!(""))
        }
        "app.openExternal" => {
            if allowed_url(s("url")) {
                open(s("url"), "open", None)?;
            }
            Ok(Value::Null)
        }
        "app.openDataFolder" | "app.openLogsFolder" | "app.openDocs" | "backups.openFolder" | "app.openSnapshotsFolder" => {
            let path = match action {
                "app.openSnapshotsFolder" => crate::snapshots_dir(root),
                "app.openDataFolder" => crate::profiles::active_root(root).join("data"),
                "app.openLogsFolder" => root.join("data/logs"),
                "backups.openFolder" => crate::profiles::active_root(root).join("data/backups"),
                _ => crate::embedded::docs(&app.path().resource_dir().map_err(|e| e.to_string())?, root)?,
            };
            if action != "app.openDocs" {
                fs::create_dir_all(&path).map_err(|e| e.to_string())?;
            }
            open(&path.to_string_lossy(), "open", None)?;
            Ok(json!(""))
        }
        _ => Err("Unknown desktop operation.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn error_logs_preserve_jpeg_and_png_snapshots() {
        let root = tempfile::tempdir().unwrap();
        for (mime, ext) in [("jpeg", "jpg"), ("png", "png")] {
            let result = log(root.path(), &json!({"kind":"scan-equip","message":"fixture"}), Some(&format!("data:image/{mime};base64,AQID"))).unwrap();
            let name = result["picture"].as_str().unwrap();
            assert!(name.ends_with(&format!(".{ext}")));
            assert_eq!(fs::read(root.path().join("data/logs").join(name)).unwrap(), vec![1, 2, 3]);
        }
    }
    #[test]
    fn diagnostics_keep_the_newest_log_lines_and_hide_the_user_folder() {
        let root = tempfile::tempdir().unwrap();
        let logs = root.path().join("data/logs");
        fs::create_dir_all(&logs).unwrap();
        fs::write(logs.join("2026-10-20.log"), (1..=50).map(|i| format!("old {i}\n")).collect::<String>()).unwrap();
        fs::write(logs.join("2026-10-21.log"), "new 1\nnew 2\n").unwrap();
        let lines = recent_log_lines(root.path(), 5);
        assert_eq!(lines, ["old 48", "old 49", "old 50", "new 1", "new 2"]);
        let home = std::env::var("USERPROFILE").unwrap();
        assert_eq!(mask_user(&format!("{home}\\Documents\\x")), "%USERPROFILE%\\Documents\\x");
    }
    #[test]
    fn crash_reports_are_dated_kept_apart_and_capped() {
        let parent = tempfile::tempdir().unwrap();
        let root = parent.path().join("CZN-Optimizer-Data");
        fs::create_dir_all(&root).unwrap();
        let home = std::env::var("USERPROFILE").unwrap();
        let first = crash_report(&root, "window", &format!("WHAT HAPPENED\n  boom at {home}\\x")).unwrap();
        let second = crash_report(&root, "window", "again").unwrap();
        let dir = parent.path().join("CZN-Optimizer-Crash-Reports");
        let name = first["name"].as_str().unwrap();
        assert!(name.starts_with("crash-20") && name.ends_with(".log"), "{name}");
        assert_ne!(name, second["name"].as_str().unwrap());
        let text = fs::read_to_string(dir.join(name)).unwrap();
        assert!(text.contains("App version:") && text.contains("WHAT HAPPENED") && text.contains("\r\n"));
        assert!(!text.contains(&home), "user folder hidden");
        for i in 0..35 {
            fs::write(dir.join(format!("crash-2000-01-01_00-00-{i:02}.log")), "old").unwrap();
        }
        crash_report(&root, "native", "third").unwrap();
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 30);
        assert!(dir.join(name).is_file(), "the newest reports are kept");
        assert!(fs::read_to_string(root.join("data/logs").join(format!("{}.log", Local::now().format("%Y-%m-%d")))).unwrap().contains("Crash report written"));
    }
    #[test]
    fn pictures_survive_invalid_replacement_and_ids_cannot_escape() {
        let d = tempfile::tempdir().unwrap();
        set_picture(d.path(), "background", "data:image/png;base64,AQID").unwrap();
        assert!(set_picture(d.path(), "background", "bad").is_err());
        assert_eq!(
            fs::read(d.path().join("background.png")).unwrap(),
            vec![1, 2, 3]
        );
        assert!(!id("../escape"));
        assert!(!id(""));
        assert!(!allowed_url("https://prydwen.gg.evil.test"));
        assert!(!allowed_url("file:///a"));
        assert!(allowed_url("https://www.prydwen.gg/chaos-zero-nightmare/"));
        assert!(allowed_url("https://forms.gle/KbkFSWVoagEbCZoLA"));
        assert!(!allowed_url("http://forms.gle/KbkFSWVoagEbCZoLA"));
        assert!(allowed_url("https://ko-fi.com/O6R62BJC3E"));
        assert!(!allowed_url("http://ko-fi.com/O6R62BJC3E"));
        assert!(!allowed_url("https://ko-fi.com.evil.example/O6R62BJC3E"));
        assert!(allowed_url("https://github.com/GhostlyII/Ghostly-s-CZN-Optimizer"));
        assert!(image("data:image/png;base64,AQID", 2).is_err());
        remove_picture(d.path(), "background").unwrap();
        assert!(pictures(d.path(), "background").unwrap().is_empty());
    }
}
