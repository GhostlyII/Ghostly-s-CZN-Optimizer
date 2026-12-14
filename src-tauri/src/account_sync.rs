//! Optional local capture; all file paths/actions are native-owned, never renderer-supplied.
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::Manager;

pub struct AccountSync(pub Mutex<Option<Child>>);
const CONTROL: &[u8] = include_bytes!("../../account-sync/control.ps1");
const ADDON: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/account_addon.py"));
const INIT: &[u8] = include_bytes!("../../account-sync/init_ca.py");
const DICT: &[u8] = include_bytes!("../../account-sync/zstd_dictionary.bin");
const LICENSE: &[u8] = include_bytes!("../../account-sync/THIRD_PARTY_LICENSES.txt");
// The WinDivert-free engine's build list and stand-ins (2026-10-24), used by control.ps1 Install.
const ENGINE_FILES: [(&str, &[u8]); 4] = [
    ("engine-manifest.json", include_bytes!("../../account-sync/engine-files/engine-manifest.json")),
    ("mitmdump.py", include_bytes!("../../account-sync/engine-files/mitmdump.py")),
    ("mitmproxy_windows.py", include_bytes!("../../account-sync/engine-files/mitmproxy_windows.py")),
    ("pydivert_stub.py", include_bytes!("../../account-sync/engine-files/pydivert_stub.py")),
];

fn assets(root: &Path) -> Result<PathBuf, String> {
    let dir = root.join("account-sync");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    for (name, bytes) in [
        ("control.ps1", CONTROL),
        ("account_addon.py", ADDON),
        ("init_ca.py", INIT),
        ("zstd_dictionary.bin", DICT),
        ("THIRD_PARTY_LICENSES.txt", LICENSE),
    ] {
        if fs::read(dir.join(name)).ok().as_deref() != Some(bytes) {
            fs::write(dir.join(name), bytes).map_err(|e| e.to_string())?;
        }
    }
    let files = dir.join("engine-files");
    fs::create_dir_all(&files).map_err(|e| e.to_string())?;
    for (name, bytes) in ENGINE_FILES {
        if fs::read(files.join(name)).ok().as_deref() != Some(bytes) {
            fs::write(files.join(name), bytes).map_err(|e| e.to_string())?;
        }
    }
    Ok(dir)
}
fn command(dir: &Path, action: &str) -> Command {
    // Use the Windows system executable, not PATH lookup. Every argument has a fixed meaning.
    let mut cmd = Command::new(
        PathBuf::from(std::env::var_os("WINDIR").unwrap_or("C:\\Windows".into()))
            .join("System32/WindowsPowerShell/v1.0/powershell.exe"),
    );
    cmd.args([
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
    ])
    .arg(dir.join("control.ps1"))
    .arg("-Root")
    .arg(dir)
    .arg("-Action")
    .arg(action)
    .creation_flags(0x08000000);
    cmd
}
fn run(dir: &Path, action: &str) -> Result<Value, String> {
    if action != "Status" {
        let _ = fs::remove_file(dir.join("last-error.txt"));
    }
    let output = command(dir, action).output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        let _ = fs::write(dir.join("last-operation-error.log"), &output.stderr);
        return Err(
            fs::read_to_string(dir.join("last-error.txt")).unwrap_or_else(|_| "Account sync could not complete this operation. Check the component installation, internet connection and data-folder permissions, then retry. Details are in account-sync/last-operation-error.log.".into()),
        );
    }
    serde_json::from_slice(&output.stdout)
        .map_err(|_| "Sync component returned an invalid reply.".into())
}
/// The profile that started the current capture. Captures from before profiles existed belong to the first one.
fn capture_owner(dir: &Path) -> (String, String) {
    fs::read(dir.join("capture-profile.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| Some((v["id"].as_str()?.to_string(), v["name"].as_str().unwrap_or("?").to_string())))
        .unwrap_or_else(|| (crate::profiles::FIRST.to_string(), "Main".to_string()))
}
/// Sync copies kept in the snapshots folder (the owner, 2026-11-20): each one holds the game account's id, so only the newest few are kept.
const SNAPSHOT_KEEP: usize = 10;
fn is_snapshot_copy(name: &str) -> bool {
    name.starts_with("CZN-sync-") && name.ends_with(".json")
}
/// The Sync copies in the folder, newest first (by modified time, then name). Only files named `CZN-sync-*.json`, no subfolders.
fn snapshot_copies(dir: &Path) -> Vec<(PathBuf, String)> {
    let mut found: Vec<(std::time::SystemTime, PathBuf, String)> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            is_snapshot_copy(&name).then(|| (e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH), e.path(), name))
        })
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.2.cmp(&a.2)));
    found.into_iter().map(|(_, p, n)| (p, n)).collect()
}
/// Removes every Sync copy beyond the newest `keep`; returns the names removed (a file that cannot be removed is left).
pub fn prune_snapshots(dir: &Path, keep: usize) -> Vec<String> {
    snapshot_copies(dir)
        .into_iter()
        .skip(keep)
        .filter_map(|(path, name)| fs::remove_file(path).ok().map(|_| name))
        .collect()
}
fn stop(app: &tauri::AppHandle) -> Result<(), String> {
    let state = app.state::<AccountSync>();
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(mut child) = guard.take() {
        if let Some(mut input) = child.stdin.take() {
            let _ = input.write_all(b"stop\n");
        }
        let until = Instant::now() + Duration::from_secs(10);
        while child.try_wait().map_err(|e| e.to_string())?.is_none() {
            if Instant::now() > until {
                // Preserve the controller so its parent watchdog can clean up. Do not orphan its proxy.
                *guard = Some(child);
                return Err("Sync is still stopping. Keep the app open and try again.".into());
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
    Ok(())
}
/// The app's certificate is trusted only while a sync runs: removed again (with routing restored) after
/// each sync, on Stop and when the app closes. Start sync trusts it again once the disclosure was accepted.
fn untrust(dir: &std::path::Path) -> Result<Value, String> {
    let result = run(dir, "Remove")?;
    write_trust_state(dir, false);
    Ok(result)
}

/// Whether this app may have left its certificate in the Windows store (the owner, 2026-11-20). Windows asks to
/// confirm every change to the user's Trusted Root store, so the app touches it only while a sync runs:
/// Start marks it pending before adding the certificate, a verified removal clears the mark, and closing or
/// restarting only runs the removal when the mark says it is needed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TrustState {
    /// No record (data from before this build): remove once to be safe, then keep the record.
    Unknown,
    Pending,
    Clear,
}
const TRUST_STATE_FILE: &str = "trust-state.json";
fn read_trust_state(dir: &Path) -> TrustState {
    match fs::read(dir.join(TRUST_STATE_FILE)).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) {
        Some(v) if v["pending"] == true => TrustState::Pending,
        Some(_) => TrustState::Clear,
        None => TrustState::Unknown,
    }
}
fn write_trust_state(dir: &Path, pending: bool) {
    let _ = fs::write(dir.join(TRUST_STATE_FILE), json!({"pending": pending}).to_string());
}
/// The app's own certificate files now exist (its private key included). Marking them pending makes the next
/// close or sync end run the verified removal, which deletes the key files; with the certificate not in the
/// Windows store that removal asks nothing, so a key is never left lying around untrusted.
fn note_ca_prepared(dir: &Path) {
    write_trust_state(dir, true);
}
/// Closing the app or restarting as administrator removes the certificate only when it may be there.
fn must_untrust(consented: bool, state: TrustState) -> bool {
    consented && state != TrustState::Clear
}
/// Starting a sync needs administrator rights (routing the game's server). Checked before anything in the
/// Windows certificate store changes, so a regular launch never adds a certificate it cannot use.
fn elevation_gate(elevated: bool) -> Result<(), String> {
    if elevated {
        Ok(())
    } else {
        Err("Restart the app as administrator to start sync. Nothing was changed.".into())
    }
}
/// What the removal answered about the game-server redirect (the owner, 2026-11-20): `Some(why)` when the certificate is out of
/// the Windows store but the redirect is still in the hosts file because this copy is not an administrator.
fn routing_left(removal: &Value) -> Option<String> {
    removal["routing"].as_str().filter(|r| *r != "removed").map(str::to_string)
}
pub fn shutdown_checked(app: &tauri::AppHandle) -> Result<(), String> {
    stop(app)?;
    if let Some(state) = app.try_state::<crate::AppState>() {
        let dir = state.root.join("account-sync");
        let consented = dir.join("consent-v1.json").is_file();
        if dir.join("control.ps1").is_file() && must_untrust(consented, read_trust_state(&dir)) {
            // The certificate is removed first; a redirect that could not be removed (not administrator) does not stop the
            // app from closing. The next start shows "Routing from an interrupted sync is still present" and the repair button.
            let removal = untrust(&dir)?;
            if let Some(why) = routing_left(&removal) {
                crate::startup_log(&state.root, "Close: the certificate was removed, the game-server redirect was left in place.", &why);
            }
        }
    }
    Ok(())
}
pub fn shutdown(app: &tauri::AppHandle) {
    let _ = shutdown_checked(app);
}

#[tauri::command]
pub async fn account_sync_request(
    app: tauri::AppHandle,
    action: String,
    payload: Option<Value>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<crate::AppState>(); state.wait_ready()?;
        let dir = assets(&state.root)?;
        let p = payload.unwrap_or(Value::Null);
        if state.closing.load(std::sync::atomic::Ordering::SeqCst) && action != "stop" { return Err("The app is closing.".into()); }
        match action.as_str() {
            "status" => {
                let sync = app.state::<AccountSync>();
                let mut running = sync.0.lock().map_err(|e| e.to_string())?;
                let active = running.as_mut().is_some_and(|c| c.try_wait().ok().flatten().is_none());
                if !active { *running = None; }
                let mut status = run(&dir, "Status")?;
                status["running"] = json!(active);
                status["consented"] = json!(dir.join("consent-v1.json").is_file());
                status["capture"] = fs::read(dir.join("session/status.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
                // Profiles (2026-10-24): a capture belongs to the profile that started the sync.
                let (owner_id, owner_name) = capture_owner(&dir);
                let (active_id, _) = crate::profiles::active(&state.root);
                status["captureProfile"] = json!(owner_name);
                status["snapshotCopies"] = json!(snapshot_copies(&crate::snapshots_dir(&state.root)).len());
                status["captureForThisProfile"] = json!(owner_id == active_id);
                Ok(status)
            }
            "install" => run(&dir, "Install"),
            "trust" => {
                if p["accepted"] != true { return Err("Read and accept the account sync disclosure first.".into()); }
                // Consent only prepares the app's own certificate files (the owner, 2026-11-20): nothing is added to the
                // Windows store here. Start adds it (administrator only) and the end of the sync removes it.
                let result = run(&dir, "Generate")?;
                note_ca_prepared(&dir);
                fs::write(dir.join("consent-v1.json"), json!({"acceptedAt":chrono::Utc::now().to_rfc3339()}).to_string()).map_err(|e| e.to_string())?;
                Ok(result)
            }
            "remove" => { stop(&app)?; let result = run(&dir, "Remove")?; write_trust_state(&dir, false); let _ = fs::remove_file(dir.join("consent-v1.json")); Ok(result) }
            // Force end (2026-10-23): ends this app's own sync processes left running (even a controller
            // that would not stop), then restores routing and removes this app's certificate.
            "forceend" => {
                let sync = app.state::<AccountSync>();
                if let Some(mut child) = sync.0.lock().map_err(|e| e.to_string())?.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                let result = run(&dir, "ForceEnd")?;
                if result["certificateTrusted"] == false { write_trust_state(&dir, false); }
                Ok(result)
            }
            "stop" | "recover" => { stop(&app)?; if dir.join("consent-v1.json").is_file() { untrust(&dir) } else { run(&dir, "Recover") } }
            "start" => {
                if !dir.join("consent-v1.json").is_file() { return Err("Review the disclosure and set up the app certificate first.".into()); }
                // Before any change to the Windows certificate store: a regular launch cannot route the game anyway.
                elevation_gate(crate::is_elevated())?;
                let region = p["region"].as_str().filter(|r| matches!(*r, "global" | "asia")).ok_or("Choose Global or Asia.")?;
                let sync = app.state::<AccountSync>();
                let mut session = sync.0.lock().map_err(|e| e.to_string())?;
                if session.is_some() { return Err("Stop the current sync first.".into()); }
                // Trusted only for this sync (removed after it). Marked first, so a crash still gets cleaned up.
                write_trust_state(&dir, true);
                run(&dir, "Trust")?;
                let (pid, pname) = crate::profiles::active(&state.root);
                fs::write(dir.join("capture-profile.json"), json!({"id": pid, "name": pname}).to_string()).map_err(|e| e.to_string())?;
                let _ = fs::remove_file(dir.join("running.json")); let _ = fs::remove_file(dir.join("last-error.txt"));
                let mut child = command(&dir, "Run").arg("-Region").arg(region).arg("-ParentId").arg(std::process::id().to_string())
                    .stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
                let until = Instant::now() + Duration::from_secs(20);
                loop {
                    if child.try_wait().map_err(|e| e.to_string())?.is_some() { return Err(fs::read_to_string(dir.join("last-error.txt")).unwrap_or("Sync could not start. Check the component and administrator permission.".into())); }
                    if dir.join("running.json").is_file() { break; }
                    if Instant::now() > until { if let Some(input) = child.stdin.as_mut() { let _ = input.write_all(b"stop\n"); } *session = Some(child); return Err("Sync startup is taking too long. Press Stop / repair routing.".into()); }
                    std::thread::sleep(Duration::from_millis(100));
                }
                *session = Some(child); Ok(json!({"ok":true}))
            }
            "snapshot" => {
                stop(&app)?;
                // Capture is over: remove the certificate now; the snapshot is already on disk.
                let _ = untrust(&dir);
                let status: Value = serde_json::from_slice(&fs::read(dir.join("session/status.json")).map_err(|_| "No account data yet. Start sync before launching the game.")?).map_err(|_| "Invalid sync status.")?;
                if status["complete"] != true || !status["error"].is_null() { return Err("This capture is incomplete or contains different accounts. Start a fresh session.".into()); }
                let file = dir.join("session/snapshot.json");
                if fs::metadata(&file).map_err(|e| e.to_string())?.len() > 50 * 1024 * 1024 { return Err("Snapshot is too large.".into()); }
                let text = fs::read_to_string(file).map_err(|e| e.to_string())?;
                let snapshot: Value = serde_json::from_str(&text).map_err(|_| "Invalid snapshot.")?;
                if snapshot["account_sync"]["account"] != status["account"] || snapshot["account_sync"]["revision"] != status["revision"] { return Err("Snapshot is stale. Capture a fresh session.".into()); }
                let (owner_id, owner_name) = capture_owner(&dir);
                let (active_id, active_name) = crate::profiles::active(&state.root);
                if owner_id != active_id {
                    return Err(format!("This capture was made in the profile \"{owner_name}\", not \"{active_name}\". Open that profile to import it, or start a new sync here."));
                }
                if let Ok(bytes) = fs::read(crate::profiles::active_root(&state.root).join("data/account.json")) {
                    if let Ok(account) = serde_json::from_slice::<Value>(&bytes) {
                        let identity = &account["settings"]["accountSyncIdentity"];
                        if identity.is_object() && (identity["account"] != status["account"] || identity["region"] != status["region"]) {
                            return Err("This profile is linked to a different game account or region. Add or open another profile (Settings, Profiles) for that account; accounts are never merged.".into());
                        }
                    }
                }
                // A dated copy in the snapshots folder, so earlier syncs can be imported again (Import opens there).
                let snapshots = crate::snapshots_dir(&state.root);
                let region = status["region"].as_str().unwrap_or("game").chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>();
                let who: String = active_name.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect::<String>().trim_matches('-').chars().take(30).collect();
                let copy = snapshots.join(format!("CZN-sync-{region}-{}-{}.json", if who.is_empty() { "profile" } else { &who }, chrono::Local::now().format("%Y-%m-%d_%H-%M-%S")));
                let saved = fs::create_dir_all(&snapshots).is_ok() && crate::storage::atomic(&copy, text.as_bytes()).is_ok();
                if saved {
                    let removed = prune_snapshots(&snapshots, SNAPSHOT_KEEP);
                    if !removed.is_empty() {
                        crate::startup_log(&state.root, "Sync copies: older ones removed (only the newest few are kept).", &format!("removed={}", removed.join(", ")));
                    }
                }
                // The capture is used up once its copy is kept: the next preview needs a new sync (2026-10-24).
                if saved {
                    let _ = fs::remove_file(dir.join("session/snapshot.json"));
                    let _ = fs::remove_file(dir.join("session/status.json"));
                    let _ = fs::remove_file(dir.join("capture-profile.json"));
                }
                Ok(json!({"text":text,"account":status["account"],"region":status["region"],"savedTo":if saved { Value::from(copy.to_string_lossy().into_owned()) } else { Value::Null }}))
            }
            _ => Err("Unsupported account sync action.".into())
        }
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn start_is_refused_before_anything_changes_when_not_administrator() {
        let err = elevation_gate(false).unwrap_err();
        assert!(err.contains("administrator") && err.contains("Nothing was changed"));
        assert!(elevation_gate(true).is_ok());
    }

    #[test]
    fn closing_removes_the_certificate_only_when_it_may_be_there() {
        // No consent: the certificate was never set up, nothing to remove.
        assert!(!must_untrust(false, TrustState::Pending));
        assert!(!must_untrust(false, TrustState::Unknown));
        // Consent given but no sync ever added it: closing or restarting does not touch the store.
        assert!(!must_untrust(true, TrustState::Clear));
        // A sync was started (or the run crashed) and the removal was never verified.
        assert!(must_untrust(true, TrustState::Pending));
        // Data from before this build has no record: clean up once, to be safe.
        assert!(must_untrust(true, TrustState::Unknown));
    }

    #[test]
    fn preparing_the_certificate_files_schedules_their_removal_even_after_a_clean_session() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path();
        write_trust_state(dir, false);
        assert!(!must_untrust(true, read_trust_state(dir)));
        note_ca_prepared(dir);
        assert!(must_untrust(true, read_trust_state(dir)));
    }

    #[test]
    fn a_redirect_left_for_lack_of_administrator_rights_is_reported_not_fatal() {
        assert_eq!(routing_left(&json!({"ok": true, "routing": "removed"})), None);
        assert_eq!(routing_left(&json!({"ok": true})), None);
        let left = routing_left(&json!({"ok": true, "routing": "needs-admin: Access to the path is denied."}));
        assert_eq!(left.as_deref(), Some("needs-admin: Access to the path is denied."));
    }

    #[test]
    fn only_the_newest_sync_copies_are_kept_and_nothing_else_is_touched() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path();
        let make = |name: &str, age_secs: u64| {
            let p = dir.join(name);
            fs::write(&p, "{}").unwrap();
            let t = std::time::SystemTime::now() - std::time::Duration::from_secs(age_secs);
            fs::File::options().write(true).open(&p).unwrap().set_modified(t).unwrap();
        };
        for i in 0..14u64 {
            make(&format!("CZN-sync-global-Main-2026-11-{:02}_10-00-00.json", i + 1), (14 - i) * 1000);
        }
        // Other files and folders with similar names must never be removed.
        make("notes.txt", 99_999);
        make("CZN-sync-keep.txt", 99_999);
        make("other-CZN-sync-1.json", 99_999);
        fs::create_dir(dir.join("CZN-sync-folder.json")).unwrap();
        assert_eq!(snapshot_copies(dir).len(), 14);
        let removed = prune_snapshots(dir, 10);
        assert_eq!(removed.len(), 4);
        // The four oldest went; the newest ten stayed.
        assert!(removed.iter().all(|n| n.contains("2026-11-01") || n.contains("2026-11-02") || n.contains("2026-11-03") || n.contains("2026-11-04")));
        assert_eq!(snapshot_copies(dir).len(), 10);
        assert!(dir.join("notes.txt").exists() && dir.join("CZN-sync-keep.txt").exists() && dir.join("other-CZN-sync-1.json").exists() && dir.join("CZN-sync-folder.json").is_dir());
        // Nothing more to remove, and a missing folder is not an error.
        assert!(prune_snapshots(dir, 10).is_empty());
        assert!(prune_snapshots(&dir.join("missing"), 10).is_empty());
    }

    #[test]
    fn the_trust_record_follows_start_and_verified_removal() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path();
        assert_eq!(read_trust_state(dir), TrustState::Unknown);
        write_trust_state(dir, true);
        assert_eq!(read_trust_state(dir), TrustState::Pending);
        write_trust_state(dir, false);
        assert_eq!(read_trust_state(dir), TrustState::Clear);
        // An unreadable record counts as unknown, which errs on the side of cleaning up.
        fs::write(dir.join(TRUST_STATE_FILE), "not json").unwrap();
        assert_eq!(read_trust_state(dir), TrustState::Unknown);
    }
}

#[cfg(test)]
mod strip_tests {
    include!("../strip_addon.rs");

    fn source() -> String {
        std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../account-sync/account_addon.py")).unwrap()
    }

    #[test]
    fn stripped_addon_has_no_development_features() {
        let source = source();
        assert!(source.contains(STRIP_STARTS[0]) && source.contains(STRIP_STARTS[1]));
        let stripped = strip_dev_blocks(&source).unwrap();
        for word in ["diagnostic", concat!("res", "earch"), "record_diagnostic", concat!("dev ", "only"), "_shape_key"] {
            assert!(!stripped.to_lowercase().contains(word), "{word} left in the stripped add-on");
        }
        assert!(stripped.contains("class AccountState") && stripped.contains("merge_savedata"));
    }

    #[test]
    fn staged_addon_matches_this_build() {
        let staged = include_str!(concat!(env!("OUT_DIR"), "/account_addon.py"));
        // Local builds keep the development blocks; only release builds strip them.
        assert_eq!(staged.contains("record_diagnostic"), env!("CZNO_RELEASE_BUILD") != "1");
    }

    #[test]
    fn unbalanced_markers_are_refused() {
        assert!(strip_dev_blocks(&format!("{}
x
", STRIP_STARTS[1])).is_err());
        assert!(strip_dev_blocks(&format!("x
{}
", STRIP_ENDS[1])).is_err());
        assert_eq!(strip_dev_blocks(&format!("a
{}
b
{}
c
", STRIP_STARTS[1], STRIP_ENDS[1])).unwrap(), "a
c
");
    }
}
