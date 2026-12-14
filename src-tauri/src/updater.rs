//! Self-updating portable exe. Checks a small `latest.json` feed on GitHub, downloads the new exe beside the
//! running one, verifies its minisign signature (Tauri signer format) and SHA-256, then swaps the files and
//! restarts. Nothing here is personal: the only request is the feed and the exe, with a plain User-Agent.
//!
//! Release builds (CZNO_RELEASE=1) read the GitHub feed. Test builds never touch GitHub; they only use an
//! optional `update-feed.txt` beside the exe (a local folder, a latest.json path or a URL).
use base64::{engine::general_purpose::STANDARD, Engine as _};
use minisign_verify::{PublicKey, Signature};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    time::Duration,
};

/// Stable channel: the newest full release (GitHub `releases/latest` skips prereleases).
const RELEASE_FEED: &str = "https://github.com/GhostlyII/Ghostly-s-CZN-Optimizer/releases/latest/download/latest.json";
/// Beta channel: the fixed `beta` prerelease, whose latest.json points to whichever is newer, the newest beta or the
/// newest release.
const BETA_FEED: &str = "https://github.com/GhostlyII/Ghostly-s-CZN-Optimizer/releases/download/beta/latest.json";
pub const RELEASE_PAGE: &str = "https://github.com/GhostlyII/Ghostly-s-CZN-Optimizer/releases/latest";
const FEED_FILE: &str = "update-feed.txt";
/// The public half of the signing key (src-tauri/updater-public.key; see `public_key`).
const PUBLIC_KEY: &str = include_str!("../updater-public.key");
/// Larger than any real exe; stops a bad feed from filling the disk.
const MAX_EXE_BYTES: u64 = 600 * 1024 * 1024;

/// True for builds made with `npm run build:release` (set by build.rs).
pub fn is_release_build() -> bool {
    env!("CZNO_RELEASE_BUILD") == "1"
}

/// A failure with a plain message for the user and a kind the page can act on.
#[derive(Debug)]
pub struct UpErr {
    pub kind: &'static str,
    pub message: String,
}
fn err<T>(kind: &'static str, message: &str) -> Result<T, UpErr> {
    Err(UpErr { kind, message: message.to_string() })
}
impl UpErr {
    fn json(&self) -> Value {
        json!({"status": "error", "ok": false, "kind": self.kind, "message": self.message, "pageUrl": RELEASE_PAGE})
    }
}

/// Where a feed or exe is read from.
#[derive(Debug, Clone, PartialEq)]
pub enum Loc {
    Remote(String),
    Local(PathBuf),
}

#[derive(Debug, Deserialize, Clone)]
pub struct Feed {
    pub version: String,
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub notes: Vec<String>,
    pub url: String,
    pub sha256: String,
    pub signature: String,
}

/// The embedded public key text, or None while the file is still the placeholder (or empty).
pub fn public_key() -> Option<&'static str> {
    configured_key(PUBLIC_KEY)
}
fn configured_key(text: &str) -> Option<&str> {
    let line = text.lines().map(str::trim).find(|l| !l.is_empty() && !l.starts_with('#'))?;
    if line.to_ascii_uppercase().starts_with("PLACEHOLDER") {
        None
    } else {
        Some(line)
    }
}

pub fn parse_feed(text: &str) -> Result<Feed, UpErr> {
    let feed: Feed = match serde_json::from_str(text.trim_start_matches('\u{feff}')) {
        Ok(f) => f,
        Err(_) => return err("feed", "The update information was not readable."),
    };
    if semver::Version::parse(&feed.version).is_err() || feed.url.trim().is_empty() {
        return err("feed", "The update information was not readable.");
    }
    Ok(feed)
}

/// Whether `candidate` is a newer version than `current`.
pub fn is_newer(current: &str, candidate: &str) -> Result<bool, UpErr> {
    match (semver::Version::parse(current), semver::Version::parse(candidate)) {
        (Ok(a), Ok(b)) => Ok(b > a),
        _ => err("feed", "The update information was not readable."),
    }
}

/// Update channel chosen in Settings. Only these two values are accepted; the page never supplies a URL.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Channel {
    Stable,
    Beta,
}
pub fn parse_channel(text: &str) -> Result<Channel, UpErr> {
    match text {
        "stable" => Ok(Channel::Stable),
        "beta" => Ok(Channel::Beta),
        _ => err("other", "Unknown update channel."),
    }
}
pub fn channel_feed(channel: Channel) -> &'static str {
    match channel {
        Channel::Stable => RELEASE_FEED,
        Channel::Beta => BETA_FEED,
    }
}

/// Which feed to use: GitHub for release builds (by channel); for test builds only `update-feed.txt` beside the exe
/// (the channel is ignored there).
pub fn feed_location(release: bool, channel: Channel, exe_dir: &Path) -> Option<Loc> {
    if release {
        return Some(Loc::Remote(channel_feed(channel).to_string()));
    }
    let text = fs::read_to_string(exe_dir.join(FEED_FILE)).ok()?;
    let line = text.lines().map(|l| l.trim().trim_matches('"').trim()).find(|l| !l.is_empty())?;
    if line.starts_with("http://") || line.starts_with("https://") {
        let url = if line.ends_with(".json") { line.to_string() } else { format!("{}/latest.json", line.trim_end_matches('/')) };
        return Some(Loc::Remote(url));
    }
    let path = PathBuf::from(line);
    let path = if path.is_absolute() { path } else { exe_dir.join(path) };
    Some(Loc::Local(if path.is_dir() { path.join("latest.json") } else { path }))
}

fn client(allow_http: bool, secs: u64) -> Result<reqwest::blocking::Client, UpErr> {
    let builder = reqwest::blocking::Client::builder()
        .user_agent(format!("Ghostlys-CZN-Optimizer/{}", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(secs))
        .redirect(reqwest::redirect::Policy::limited(10))
        .https_only(!allow_http);
    builder.build().or_else(|_| err("network", "Couldn't reach the update page."))
}

fn fetch_text(loc: &Loc, allow_http: bool) -> Result<String, UpErr> {
    match loc {
        Loc::Local(path) => match fs::read_to_string(path) {
            Ok(t) => Ok(t),
            Err(_) => err("network", "Couldn't read the update information."),
        },
        Loc::Remote(url) => {
            let response = client(allow_http, 15)?
                .get(url)
                .send()
                .or_else(|_| err("network", "Couldn't reach the update page."))?;
            if response.status() == reqwest::StatusCode::NOT_FOUND {
                return err("notfound", "No release is published there yet.");
            }
            let response = response
                .error_for_status()
                .or_else(|_| err("network", "Couldn't reach the update page."))?;
            match response.text() {
                Ok(t) if t.len() < 1_000_000 => Ok(t),
                _ => err("network", "Couldn't reach the update page."),
            }
        }
    }
}

/// Copies the exe to `dest`, giving the SHA-256 of what was written.
fn fetch_file(loc: &Loc, dest: &Path, allow_http: bool) -> Result<String, UpErr> {
    let mut hasher = Sha256::new();
    let mut out = match fs::File::create(dest) {
        Ok(f) => f,
        Err(_) => return err("folder", "The update can't be saved in the app's folder."),
    };
    let mut source: Box<dyn Read> = match loc {
        Loc::Local(path) => match fs::File::open(path) {
            Ok(f) => Box::new(f),
            Err(_) => return err("network", "Couldn't download the update."),
        },
        Loc::Remote(url) => {
            let response = client(allow_http, 600)?
                .get(url)
                .send()
                .and_then(|r| r.error_for_status())
                .or_else(|_| err("network", "Couldn't download the update."))?;
            Box::new(response)
        }
    };
    let mut buf = vec![0u8; 256 * 1024];
    let mut total = 0u64;
    loop {
        let n = match source.read(&mut buf) {
            Ok(n) => n,
            Err(_) => return err("network", "Couldn't download the update."),
        };
        if n == 0 {
            break;
        }
        total += n as u64;
        if total > MAX_EXE_BYTES {
            return err("verify", "The update file is not the expected size.");
        }
        hasher.update(&buf[..n]);
        if out.write_all(&buf[..n]).is_err() {
            return err("folder", "The update can't be saved in the app's folder.");
        }
    }
    if out.flush().is_err() || out.sync_all().is_err() {
        return err("folder", "The update can't be saved in the app's folder.");
    }
    Ok(format!("{:x}", hasher.finalize()))
}

/// Checks `data` against the minisign signature (the base64 text Tauri's signer writes) and public key.
pub fn verify_signature(data: &[u8], signature_b64: &str, public_key_b64: &str) -> Result<(), UpErr> {
    let bad = || -> Result<(), UpErr> { err("verify", "The update could not be verified, so it was not installed.") };
    let (Ok(pk_text), Ok(sig_text)) = (
        STANDARD.decode(public_key_b64.trim()).map(|b| String::from_utf8_lossy(&b).into_owned()),
        STANDARD.decode(signature_b64.trim()).map(|b| String::from_utf8_lossy(&b).into_owned()),
    ) else {
        return bad();
    };
    let (Ok(pk), Ok(sig)) = (PublicKey::decode(&pk_text), Signature::decode(&sig_text)) else {
        return bad();
    };
    match pk.verify(data, &sig, true) {
        Ok(()) => Ok(()),
        Err(_) => bad(),
    }
}

/// Reads the feed and says whether it holds a newer version.
pub fn check(current: &str, release: bool, channel: Channel, exe_dir: &Path, key: Option<&str>) -> Value {
    run_check(current, release, channel, exe_dir, key).unwrap_or_else(|e| e.json())
}
fn run_check(current: &str, release: bool, channel: Channel, exe_dir: &Path, key: Option<&str>) -> Result<Value, UpErr> {
    let Some(loc) = feed_location(release, channel, exe_dir) else {
        // Test builds without update-feed.txt never go online.
        return Ok(json!({"status": "off", "current": current}));
    };
    if key.is_none() {
        return err("setup", "Updates aren't set up in this build.");
    }
    let text = match fetch_text(&loc, !release) {
        Ok(t) => t,
        // No stable release published yet: not an error.
        Err(e) if e.kind == "notfound" && channel == Channel::Stable => {
            return Ok(json!({"status": "none", "current": current, "noRelease": true}));
        }
        Err(e) => return Err(UpErr { kind: "network", message: if e.kind == "notfound" { "Couldn't reach the update page.".into() } else { e.message } }),
    };
    let feed = parse_feed(&text)?;
    if !is_newer(current, &feed.version)? {
        return Ok(json!({"status": "none", "current": current}));
    }
    Ok(json!({
        "status": "update", "current": current, "version": feed.version, "date": feed.date,
        "notes": feed.notes, "pageUrl": RELEASE_PAGE,
    }))
}

fn sibling(exe: &Path, suffix: &str) -> PathBuf {
    let mut name = exe.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(suffix);
    exe.with_file_name(name)
}
pub fn new_path(exe: &Path) -> PathBuf {
    sibling(exe, ".new")
}
pub fn old_path(exe: &Path) -> PathBuf {
    sibling(exe, ".old")
}

/// Downloads the update to `<exe>.new` and verifies SHA-256 and signature. Removes the file on any failure.
pub fn download_verified(feed: &Feed, loc: &Loc, exe: &Path, key: &str, allow_http: bool) -> Result<PathBuf, UpErr> {
    let target = match (&feed.url, loc) {
        (u, _) if u.starts_with("https://") || (allow_http && u.starts_with("http://")) => Loc::Remote(u.clone()),
        (u, Loc::Local(feed_file)) if !u.contains("://") => {
            let p = PathBuf::from(u);
            Loc::Local(if p.is_absolute() { p } else { feed_file.parent().unwrap_or(Path::new(".")).join(p) })
        }
        _ => return err("feed", "The update information was not readable."),
    };
    let new = new_path(exe);
    let result = (|| {
        let sha = fetch_file(&target, &new, allow_http)?;
        if !sha.eq_ignore_ascii_case(feed.sha256.trim()) {
            return err("verify", "The update could not be verified, so it was not installed.");
        }
        let data = fs::read(&new).or_else(|_| err("folder", "The update can't be saved in the app's folder."))?;
        verify_signature(&data, &feed.signature, key)
    })();
    match result {
        Ok(()) => Ok(new),
        Err(e) => {
            let _ = fs::remove_file(&new);
            Err(e)
        }
    }
}

/// Renames the running exe to `<exe>.old` and `<exe>.new` to the exe name. Undone if the second rename fails.
pub fn swap(exe: &Path, new: &Path) -> Result<PathBuf, UpErr> {
    let old = old_path(exe);
    let _ = fs::remove_file(&old);
    if fs::rename(exe, &old).is_err() {
        return err("folder", "The app's folder can't be changed.");
    }
    if fs::rename(new, exe).is_err() {
        let _ = fs::rename(&old, exe);
        return err("folder", "The app's folder can't be changed.");
    }
    Ok(old)
}
/// Puts the previous exe back (used when the new one cannot be started).
pub fn rollback(exe: &Path, old: &Path) {
    let _ = fs::remove_file(new_path(exe));
    if fs::rename(exe, new_path(exe)).is_ok() || !exe.exists() {
        let _ = fs::rename(old, exe);
        let _ = fs::remove_file(new_path(exe));
    }
}
/// Deletes a leftover `<exe>.old` and `<exe>.new` (errors ignored). Call only once the new copy has started properly
/// and holds the instance lock; `.old` is the way back if an update won't start.
pub fn cleanup_old(exe: &Path) {
    let _ = fs::remove_file(old_path(exe));
    let _ = fs::remove_file(new_path(exe));
}

/// Download, verify, swap and start the new exe with `--updated`. The caller then closes this copy normally.
pub fn install(current: &str, release: bool, channel: Channel, exe: &Path, key: Option<&str>, root: &Path) -> Value {
    run_install(current, release, channel, exe, key, root).unwrap_or_else(|e| e.json())
}
fn run_install(current: &str, release: bool, channel: Channel, exe: &Path, key: Option<&str>, root: &Path) -> Result<Value, UpErr> {
    let exe_dir = exe.parent().ok_or(UpErr { kind: "folder", message: "The app's folder can't be changed.".into() })?;
    let Some(loc) = feed_location(release, channel, exe_dir) else {
        return err("setup", "Updates are off in this build.");
    };
    let Some(key) = key else {
        return err("setup", "Updates aren't set up in this build.");
    };
    let feed = parse_feed(&fetch_text(&loc, !release).map_err(|e| if e.kind == "notfound" { UpErr { kind: "network", message: "Couldn't reach the update page.".into() } } else { e })?)?;
    if !is_newer(current, &feed.version)? {
        return Ok(json!({"status": "none", "current": current}));
    }
    let new = download_verified(&feed, &loc, exe, key, !release)?;
    let old = match swap(exe, &new) {
        Ok(o) => o,
        Err(e) => {
            let _ = fs::remove_file(&new);
            return Err(e);
        }
    };
    let started = std::process::Command::new(exe)
        .arg("--updated")
        .arg(format!("--wait-for-pid={}", std::process::id()))
        .arg(format!("--data-root={}", root.display()))
        .spawn();
    if started.is_err() {
        rollback(exe, &old);
        return err("other", "The new version didn't start, so nothing was changed.");
    }
    Ok(json!({"status": "installing", "ok": true, "version": feed.version}))
}

#[tauri::command]
pub async fn update_check(channel: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let channel = match parse_channel(&channel) {
            Ok(c) => c,
            Err(e) => return Ok(e.json()),
        };
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let dir = exe.parent().unwrap_or(Path::new("."));
        Ok(check(env!("CARGO_PKG_VERSION"), is_release_build(), channel, dir, public_key()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn update_install(app: tauri::AppHandle, channel: String) -> Result<Value, String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let channel = match parse_channel(&channel) {
            Ok(c) => c,
            Err(e) => return Ok(e.json()),
        };
        let state = app.state::<crate::AppState>();
        state.wait_ready()?;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        Ok(install(env!("CARGO_PKG_VERSION"), is_release_build(), channel, &exe, public_key(), &state.root))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Whether this copy has any feed to read: a release build, or a test build with `update-feed.txt` beside the exe.
pub fn has_feed() -> bool {
    if is_release_build() {
        return true;
    }
    std::env::current_exe().ok().and_then(|e| e.parent().map(|d| feed_location(false, Channel::Stable, d).is_some())).unwrap_or(false)
}

/// Whether this copy was started by an update.
pub fn started_by_update() -> bool {
    std::env::args().any(|a| a == "--updated")
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_KEY: &str = include_str!("../tests/fixtures/TEST-public.key");
    const TEST_SIG: &str = include_str!("../tests/fixtures/test-payload.bin.sig");
    const PAYLOAD: &[u8] = include_bytes!("../tests/fixtures/test-payload.bin");

    fn sha(data: &[u8]) -> String {
        format!("{:x}", Sha256::digest(data))
    }
    fn feed_json(version: &str, url: &str, sha256: &str, signature: &str) -> String {
        json!({"version": version, "date": "2026-12-03", "notes": ["One", "Two"], "url": url, "sha256": sha256, "signature": signature}).to_string()
    }
    /// A temp "app folder" with a fake exe and a local feed folder holding the signed test payload.
    fn setup(version: &str) -> (tempfile::TempDir, PathBuf, PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let exe = d.path().join("My CZN.exe");
        fs::write(&exe, b"old exe").unwrap();
        let feed_dir = d.path().join("feed");
        fs::create_dir_all(&feed_dir).unwrap();
        fs::write(feed_dir.join("new.exe"), PAYLOAD).unwrap();
        fs::write(feed_dir.join("latest.json"), feed_json(version, "new.exe", &sha(PAYLOAD), TEST_SIG.trim())).unwrap();
        fs::write(d.path().join(FEED_FILE), format!("\"{}\"\n", feed_dir.display())).unwrap();
        (d, exe, feed_dir)
    }

    #[test]
    fn placeholder_key_means_not_configured() {
        assert!(configured_key("PLACEHOLDER - replace me").is_none());
        assert!(configured_key("# note\nplaceholder text").is_none());
        assert!(configured_key("").is_none());
        assert_eq!(configured_key("# c\nabc123\n"), Some("abc123"));
        // The key file in the repo is the real public key: present and a valid minisign public key.
        let key = public_key().expect("updater-public.key holds the real key");
        let text = String::from_utf8(STANDARD.decode(key).unwrap()).unwrap();
        assert!(PublicKey::decode(&text).is_ok());
    }

    #[test]
    fn versions_compare_with_semver() {
        assert!(is_newer("1.0.0", "1.0.1").unwrap());
        assert!(is_newer("1.0.9", "1.1.0").unwrap());
        assert!(is_newer("1.0.0-rc1", "1.0.0").unwrap());
        assert!(!is_newer("1.0.1", "1.0.1").unwrap());
        assert!(!is_newer("1.0.10", "1.0.2").unwrap());
        assert!(is_newer("1.0.0", "not a version").is_err());
    }

    #[test]
    fn prerelease_ordering_and_channel_choice() {
        let order = ["1.0.0-beta.2612031530", "1.0.0-beta.2612040900", "1.0.0", "1.0.1-beta.2701010000", "1.0.1"];
        for w in order.windows(2) {
            assert!(is_newer(w[0], w[1]).unwrap(), "{} < {}", w[0], w[1]);
            assert!(!is_newer(w[1], w[0]).unwrap());
        }
        assert!(!is_newer("1.0.0-beta.2612031530", "1.0.0-beta.2612031530").unwrap());
        // A 10-digit stamp is a plain number, so a later stamp is always newer.
        assert!(is_newer("1.0.0-beta.999999999", "1.0.0-beta.2612031530").unwrap());
        assert!(BETA_FEED.ends_with("/releases/download/beta/latest.json"));
        assert!(RELEASE_FEED.ends_with("/releases/latest/download/latest.json"));
        assert_eq!(channel_feed(parse_channel("stable").unwrap()), RELEASE_FEED);
        assert_eq!(channel_feed(parse_channel("beta").unwrap()), BETA_FEED);
        for bad in ["", "Beta", "https://evil.test/latest.json", "stable ", "latest"] {
            assert_eq!(parse_channel(bad).unwrap_err().kind, "other", "{bad:?}");
        }
        let d = tempfile::tempdir().unwrap();
        assert_eq!(feed_location(true, Channel::Beta, d.path()), Some(Loc::Remote(BETA_FEED.to_string())));
        assert_eq!(feed_location(true, Channel::Stable, d.path()), Some(Loc::Remote(RELEASE_FEED.to_string())));
        // Private test builds stay offline whatever the version.
        assert_eq!(feed_location(false, Channel::Beta, d.path()), None);
    }

    #[test]
    fn missing_feed_is_no_release_on_stable_only() {
        use std::io::{Read as _, Write as _};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in listener.incoming().take(2).flatten() {
                let mut stream = stream;
                let mut buf = [0u8; 1024];
                let _ = stream.read(&mut buf);
                let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            }
        });
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join(FEED_FILE), format!("http://127.0.0.1:{port}/latest.json")).unwrap();
        let stable = check("1.0.0", false, Channel::Stable, d.path(), Some(TEST_KEY.trim()));
        assert_eq!((stable["status"].as_str(), stable["noRelease"].as_bool()), (Some("none"), Some(true)));
        let beta = check("1.0.0", false, Channel::Beta, d.path(), Some(TEST_KEY.trim()));
        assert_eq!(beta["status"], "error");
    }

    #[test]
    fn feed_parses_and_rejects_bad_text() {
        let f = parse_feed(&feed_json("1.0.1", "https://x/y.exe", "ab", "sig")).unwrap();
        assert_eq!((f.version.as_str(), f.notes.len()), ("1.0.1", 2));
        assert!(parse_feed("{").is_err());
        assert!(parse_feed(&feed_json("nope", "https://x/y.exe", "ab", "sig")).is_err());
        assert!(parse_feed(r#"{"version":"1.0.1"}"#).is_err());
        // Notes and date are optional.
        let f = parse_feed(r#"{"version":"1.0.1","url":"u","sha256":"a","signature":"b"}"#).unwrap();
        assert!(f.notes.is_empty());
    }

    #[test]
    fn release_uses_github_and_test_builds_need_update_feed_txt() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(feed_location(true, Channel::Stable, d.path()), Some(Loc::Remote(RELEASE_FEED.to_string())));
        // Even with a feed file, a release build ignores it.
        fs::write(d.path().join(FEED_FILE), "C:/somewhere").unwrap();
        assert_eq!(feed_location(true, Channel::Stable, d.path()), Some(Loc::Remote(RELEASE_FEED.to_string())));
        fs::remove_file(d.path().join(FEED_FILE)).unwrap();
        assert_eq!(feed_location(false, Channel::Stable, d.path()), None);
        fs::write(d.path().join(FEED_FILE), "https://example.test/feed/\n").unwrap();
        assert_eq!(feed_location(false, Channel::Stable, d.path()), Some(Loc::Remote("https://example.test/feed/latest.json".into())));
        fs::write(d.path().join(FEED_FILE), "https://example.test/a/latest.json").unwrap();
        assert_eq!(feed_location(false, Channel::Stable, d.path()), Some(Loc::Remote("https://example.test/a/latest.json".into())));
        fs::write(d.path().join(FEED_FILE), "  \n").unwrap();
        assert_eq!(feed_location(false, Channel::Stable, d.path()), None);
    }

    #[test]
    fn test_build_without_feed_file_stays_offline() {
        let d = tempfile::tempdir().unwrap();
        let v = check("5.0.1", false, Channel::Stable, d.path(), Some(TEST_KEY.trim()));
        assert_eq!(v["status"], "off");
    }

    #[test]
    fn check_reports_update_none_and_errors_without_network() {
        let (d, _exe, _feed) = setup("5.0.9");
        let v = check("5.0.1", false, Channel::Stable, d.path(), Some(TEST_KEY.trim()));
        assert_eq!((v["status"].as_str(), v["version"].as_str()), (Some("update"), Some("5.0.9")));
        assert_eq!(v["notes"][1], "Two");
        assert_eq!(check("5.0.9", false, Channel::Stable, d.path(), Some(TEST_KEY.trim()))["status"], "none");
        // Placeholder key: a plain error, no panic.
        let v = check("5.0.1", false, Channel::Stable, d.path(), None);
        assert_eq!((v["status"].as_str(), v["kind"].as_str()), (Some("error"), Some("setup")));
        // Missing feed: plain error.
        fs::remove_file(d.path().join("feed/latest.json")).unwrap();
        assert_eq!(check("5.0.1", false, Channel::Stable, d.path(), Some(TEST_KEY.trim()))["status"], "error");
    }

    #[test]
    fn signature_accepts_the_signed_file_and_refuses_tampering_or_other_keys() {
        assert!(verify_signature(PAYLOAD, TEST_SIG, TEST_KEY).is_ok());
        let mut tampered = PAYLOAD.to_vec();
        tampered[0] ^= 1;
        assert!(verify_signature(&tampered, TEST_SIG, TEST_KEY).is_err());
        assert!(verify_signature(PAYLOAD, "not base64!", TEST_KEY).is_err());
        assert!(verify_signature(PAYLOAD, TEST_SIG, "PLACEHOLDER").is_err());
        assert!(verify_signature(PAYLOAD, TEST_SIG, "").is_err());
    }

    #[test]
    fn download_verifies_and_leaves_a_new_file() {
        let (d, exe, feed_dir) = setup("5.0.9");
        let loc = feed_location(false, Channel::Stable, d.path()).unwrap();
        let feed = parse_feed(&fs::read_to_string(feed_dir.join("latest.json")).unwrap()).unwrap();
        let new = download_verified(&feed, &loc, &exe, TEST_KEY.trim(), true).unwrap();
        assert_eq!(new, d.path().join("My CZN.exe.new"));
        assert_eq!(fs::read(&new).unwrap(), PAYLOAD);
    }

    #[test]
    fn a_tampered_download_is_refused_and_removed() {
        let (d, exe, feed_dir) = setup("5.0.9");
        let loc = feed_location(false, Channel::Stable, d.path()).unwrap();
        // Same feed, different file: SHA-256 no longer matches.
        fs::write(feed_dir.join("new.exe"), b"tampered").unwrap();
        let feed = parse_feed(&fs::read_to_string(feed_dir.join("latest.json")).unwrap()).unwrap();
        let e = download_verified(&feed, &loc, &exe, TEST_KEY.trim(), true).unwrap_err();
        assert_eq!(e.kind, "verify");
        assert!(!new_path(&exe).exists());
        // SHA-256 matches the tampered file but the signature does not.
        let mut feed2 = feed.clone();
        feed2.sha256 = sha(b"tampered");
        assert_eq!(download_verified(&feed2, &loc, &exe, TEST_KEY.trim(), true).unwrap_err().kind, "verify");
        assert!(!new_path(&exe).exists());
        assert_eq!(fs::read(&exe).unwrap(), b"old exe");
    }

    #[test]
    fn remote_feed_files_need_https_in_release_builds() {
        let (d, exe, feed_dir) = setup("5.0.9");
        let loc = feed_location(false, Channel::Stable, d.path()).unwrap();
        let mut feed = parse_feed(&fs::read_to_string(feed_dir.join("latest.json")).unwrap()).unwrap();
        feed.url = "http://example.invalid/x.exe".into();
        assert_eq!(download_verified(&feed, &loc, &exe, TEST_KEY.trim(), false).unwrap_err().kind, "feed");
    }

    #[test]
    fn swap_keeps_the_filename_and_rollback_restores() {
        let d = tempfile::tempdir().unwrap();
        let exe = d.path().join("Renamed By User.exe");
        fs::write(&exe, b"old").unwrap();
        fs::write(new_path(&exe), b"new").unwrap();
        let old = swap(&exe, &new_path(&exe)).unwrap();
        assert_eq!(fs::read(&exe).unwrap(), b"new");
        assert_eq!(fs::read(&old).unwrap(), b"old");
        assert!(!new_path(&exe).exists());
        rollback(&exe, &old);
        assert_eq!(fs::read(&exe).unwrap(), b"old");
        assert!(!old.exists() && !new_path(&exe).exists());
    }

    #[test]
    fn swap_failure_rolls_back() {
        let d = tempfile::tempdir().unwrap();
        let exe = d.path().join("app.exe");
        fs::write(&exe, b"old").unwrap();
        // The new file is missing, so the second rename fails and the first is undone.
        let e = swap(&exe, &d.path().join("missing.new")).unwrap_err();
        assert_eq!(e.kind, "folder");
        assert_eq!(fs::read(&exe).unwrap(), b"old");
        assert!(!old_path(&exe).exists());
    }

    #[test]
    fn leftover_old_file_is_cleaned_up() {
        let d = tempfile::tempdir().unwrap();
        let exe = d.path().join("app.exe");
        fs::write(&exe, b"x").unwrap();
        fs::write(old_path(&exe), b"y").unwrap();
        fs::write(new_path(&exe), b"z").unwrap();
        cleanup_old(&exe);
        assert!(exe.exists() && !old_path(&exe).exists() && !new_path(&exe).exists());
        cleanup_old(&exe); // nothing left: no error
    }

    #[test]
    fn install_refuses_when_not_configured_or_not_newer() {
        let (d, exe, _feed) = setup("5.0.9");
        let v = install("5.0.1", false, Channel::Stable, &exe, None, d.path());
        assert_eq!(v["kind"], "setup");
        let v = install("5.0.9", false, Channel::Stable, &exe, Some(TEST_KEY.trim()), d.path());
        assert_eq!(v["status"], "none");
        assert_eq!(fs::read(&exe).unwrap(), b"old exe");
    }
}
