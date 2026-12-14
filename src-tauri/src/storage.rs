use chrono::{DateTime, Local, Utc};
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

pub fn stamp() -> String {
    Local::now().format("%Y%m%d-%H%M%S-%3f").to_string()
}
pub fn account(root: &Path) -> PathBuf {
    root.join("data/account.json")
}
/// A path as people know it, without Windows' internal long-path prefix (bug hunt 2026-10-24: messages
/// showed it in front of the drive letter).
pub fn shown(p: &Path) -> String {
    let s = p.display().to_string();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else {
        s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s)
    }
}
pub fn load(root: &Path) -> Value {
    let file = account(root);
    if !file.exists() {
        return json!({"ok":true,"json":null,"path":shown(&file)});
    }
    let read = |p: &Path| -> Result<String, String> {
        let s = fs::read_to_string(p).map_err(|e| e.to_string())?;
        serde_json::from_str::<Value>(&s).map_err(|e| e.to_string())?;
        Ok(s)
    };
    match read(&file) {
        Ok(s) => json!({"ok":true,"json":s,"path":shown(&file)}),
        Err(e) => {
            let prev = root.join("data/account.prev.json");
            match read(&prev) {
                Ok(s) => match fs::copy(
                    &file,
                    root.join(format!(
                        "data/account.corrupt-{}.json",
                        Utc::now().timestamp_nanos_opt().unwrap_or_default()
                    )),
                ) {
                    Ok(_) => json!({"ok":true,"json":s,"path":shown(&file),"recoveredFrom":shown(&prev)}),
                    Err(e) => json!({"ok":false,"error":e.to_string(),"path":file}),
                },
                Err(_) => {
                    json!({"ok":false,"error":format!("Could not read {}: {e}",shown(&file)),"path":shown(&file)})
                }
            }
        }
    }
}
pub fn atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("Missing parent folder")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    tmp.write_all(bytes)
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}
pub fn save(root: &Path, text: &str) -> Result<Value, String> {
    if text.len() < 2 {
        return Err("Refusing to write an empty document.".into());
    }
    serde_json::from_str::<Value>(text).map_err(|e| e.to_string())?;
    let file = account(root);
    // Validate before replacing either the primary or previous save.
    fs::create_dir_all(root.join("data")).map_err(|e| e.to_string())?;
    // The previous copy is only replaced by a file that still parses (2026-11-20): after a recovery from
    // account.prev.json the unreadable account.json must not overwrite the one good copy.
    if let Ok(current) = fs::read_to_string(&file) {
        if serde_json::from_str::<Value>(&current).is_ok() {
            atomic(&root.join("data/account.prev.json"), current.as_bytes())?;
        }
    }
    atomic(&file, text.as_bytes())?;
    Ok(json!({"ok":true,"savedAt":Utc::now().to_rfc3339(),"bytes":text.len()}))
}
pub fn preserve(root: &Path) -> Result<Value, String> {
    if !account(root).exists() {
        return Ok(json!({"ok":true,"name":null}));
    }
    let name = format!(
        "account.unreadable-{}.json",
        Utc::now().timestamp_nanos_opt().unwrap_or_default()
    );
    fs::copy(account(root), root.join("data").join(&name)).map_err(|e| e.to_string())?;
    Ok(json!({"ok":true,"name":name}))
}
const KINDS: [&str; 5] = ["auto", "manual", "pre-import", "pre-restore", "safety"];
pub fn valid_id(id: &str) -> bool {
    let Some(rest) = KINDS.iter().find_map(|k| id.strip_prefix(&format!("{k}-"))) else {
        return false;
    };
    let Some(body) = rest.strip_suffix(".json") else {
        return false;
    };
    let b = body.as_bytes();
    if b.len() < 19 || b[8] != b'-' || b[15] != b'-' {
        return false;
    }
    if !b[..8]
        .iter()
        .chain(&b[9..15])
        .chain(&b[16..19])
        .all(u8::is_ascii_digit)
    {
        return false;
    }
    b.len() == 19
        || (b[19] == b'-'
            && b.len() <= 60
            && b[20..]
                .iter()
                .all(|x| x.is_ascii_lowercase() || x.is_ascii_digit() || *x == b'-'))
}
fn info(path: &Path) -> Result<Value, String> {
    let id = path
        .file_name()
        .ok_or("Invalid backup")?
        .to_string_lossy()
        .to_string();
    if !valid_id(&id) {
        return Err("Invalid backup id.".into());
    }
    let kind = KINDS
        .iter()
        .find(|k| id.starts_with(&format!("{k}-")))
        .unwrap();
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    let modified: DateTime<Utc> = meta.modified().map_err(|e| e.to_string())?.into();
    let rest = &id[kind.len() + 1..id.len() - 5];
    let label = if rest.len() > 20 {
        rest[20..].replace('-', " ")
    } else {
        String::new()
    };
    Ok(
        json!({"id":id,"kind":kind,"label":label,"createdAt":modified.to_rfc3339(),"bytes":meta.len()}),
    )
}
pub fn list(root: &Path) -> Result<Vec<Value>, String> {
    let dir = root.join("data/backups");
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut values = Vec::new();
    for e in fs::read_dir(dir).map_err(|e| e.to_string())? {
        // One unreadable or locked entry must not hide every other backup (or stop the daily copy and pruning).
        let Ok(e) = e else { continue };
        if e.file_type().is_ok_and(|t| t.is_file()) && valid_id(&e.file_name().to_string_lossy()) {
            if let Ok(v) = info(&e.path()) {
                values.push(v);
            }
        }
    }
    // Match Electron's timestamp ordering, independent of kind or user label.
    values.sort_by(|a, b| {
        let key = |v: &Value| {
            let id = v["id"].as_str().unwrap();
            let k = v["kind"].as_str().unwrap();
            id[k.len() + 1..k.len() + 20].to_string()
        };
        key(b)
            .cmp(&key(a))
            .then_with(|| b["id"].as_str().cmp(&a["id"].as_str()))
    });
    Ok(values)
}
pub fn backup_path(root: &Path, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("Invalid backup id.".into());
    }
    Ok(root.join("data/backups").join(id))
}
pub fn prune(root: &Path, kind: &str, keep: usize) -> Result<(), String> {
    // Try every old copy even if one cannot be removed (for example, a file another program has open).
    let mut first_error = None;
    for value in list(root)?.iter().filter(|v| v["kind"] == kind).skip(keep) {
        let removed = backup_path(root, value["id"].as_str().unwrap())
            .and_then(|p| fs::remove_file(p).map_err(|e| e.to_string()));
        if let Err(e) = removed {
            first_error.get_or_insert(e);
        }
    }
    first_error.map_or(Ok(()), Err)
}
pub fn backup(root: &Path, kind: &str, label: &str, text: Option<&str>) -> Result<Value, String> {
    if !KINDS.contains(&kind) {
        return Err("Unknown backup kind.".into());
    }
    let content = match text {
        Some(s) => s.to_string(),
        None => fs::read_to_string(account(root)).map_err(|e| e.to_string())?,
    };
    serde_json::from_str::<Value>(&content).map_err(|e| e.to_string())?;
    let mut slug = String::new();
    for c in label.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            slug.push(c)
        } else if !slug.ends_with('-') && !slug.is_empty() {
            slug.push('-')
        };
    }
    slug = slug.trim_matches('-').chars().take(40).collect();
    fs::create_dir_all(root.join("data/backups")).map_err(|e| e.to_string())?;
    let base = stamp();
    let mut id = format!(
        "{kind}-{base}{}.json",
        if slug.is_empty() {
            String::new()
        } else {
            format!("-{slug}")
        }
    );
    // Never overwrite a backup when multiple operations share the same millisecond.
    let mut file = loop {
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(backup_path(root, &id)?)
        {
            Ok(f) => break f,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                id = format!(
                    "{kind}-{}-{}.json",
                    stamp(),
                    Utc::now().timestamp_nanos_opt().unwrap_or_default()
                );
            }
            Err(e) => return Err(e.to_string()),
        }
    };
    file.write_all(content.as_bytes())
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    let mut value = info(&backup_path(root, &id)?)?;
    value["label"] = json!(label);
    // The backup exists at this point: a failed cleanup of older ones is a warning, not a failed backup.
    let warning = if kind != "manual" {
        prune(root, kind, if kind == "auto" { 7 } else { 10 }).err()
    } else {
        None
    };
    Ok(match warning {
        Some(w) => json!({"ok":true,"backup":value,"warning":format!("Older backups could not be cleaned up: {w}")}),
        None => json!({"ok":true,"backup":value}),
    })
}
/// The account without its save time, so two copies of unchanged data compare equal.
fn content_without_save_time(text: &str) -> Option<Value> {
    let mut value: Value = serde_json::from_str(text).ok()?;
    if let Some(obj) = value.as_object_mut() {
        obj.remove("savedAt");
    }
    Some(value)
}
/// Whether the account holds the same data as the newest backup of any kind (ignoring the save time).
fn same_as_newest_backup(root: &Path, current: &str) -> bool {
    let Some(newest) = list(root).ok().and_then(|l| l.into_iter().next()) else {
        return false;
    };
    let Some(id) = newest["id"].as_str() else {
        return false;
    };
    let saved = backup_path(root, id).ok().and_then(|p| fs::read_to_string(p).ok());
    match (saved.as_deref().and_then(content_without_save_time), content_without_save_time(current)) {
        (Some(a), Some(b)) => a == b,
        _ => false,
    }
}
/// One automatic copy a day, but only when the data changed since the newest backup (the owner, 2026-11-16:
/// identical daily copies are redundant).
pub fn launch_backup(root: &Path) -> Result<(), String> {
    if !account(root).exists() {
        return Ok(());
    }
    let last = list(root)?.into_iter().find(|v| v["kind"] == "auto");
    let due = last
        .and_then(|v| DateTime::parse_from_rfc3339(v["createdAt"].as_str()?).ok())
        .is_none_or(|t| Utc::now().signed_duration_since(t).num_seconds() >= 86400);
    if due {
        let current = fs::read_to_string(account(root)).map_err(|e| e.to_string())?;
        if !same_as_newest_backup(root, &current) {
            backup(root, "auto", "daily", Some(&current))?;
        }
    }
    for kind in ["auto", "pre-import", "pre-restore", "safety"] {
        prune(root, kind, if kind == "auto" { 7 } else { 10 })?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recovery_preserves_corruption_and_rejects_invalid_writes() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path();
        save(p, "{\"v\":1}").unwrap();
        assert!(save(p, "").is_err());
        assert!(save(p, "broken").is_err());
        assert_eq!(load(p)["json"], "{\"v\":1}");
        save(p, "{\"v\":2}").unwrap();
        fs::write(account(p), "broken").unwrap();
        assert_eq!(load(p)["json"], "{\"v\":1}");
        assert!(preserve(p).unwrap()["name"].is_string());
        assert!(fs::read_dir(p.join("data")).unwrap().any(|e| e
            .unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with("account.corrupt-")));
    }
    #[test]
    fn compatible_backups_retention_and_daily_policy() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path();
        save(p, "{\"v\":1}").unwrap();
        assert!(!valid_id("../account.json"));
        assert!(valid_id("pre-restore-20261018-231122-123-first-one.json"));
        let b = backup(p, "manual", "First one", None).unwrap();
        let id = b["backup"]["id"].as_str().unwrap();
        assert_eq!(
            fs::read_to_string(backup_path(p, id).unwrap()).unwrap(),
            "{\"v\":1}"
        );
        for _ in 0..12 {
            backup(p, "safety", "", None).unwrap();
        }
        assert_eq!(
            list(p)
                .unwrap()
                .iter()
                .filter(|b| b["kind"] == "safety")
                .count(),
            10
        );
        // Changed since those copies, so the daily copy is due once.
        save(p, "{\"v\":2}").unwrap();
        launch_backup(p).unwrap();
        launch_backup(p).unwrap();
        assert_eq!(
            list(p)
                .unwrap()
                .iter()
                .filter(|b| b["kind"] == "auto")
                .count(),
            1
        );
        assert!(list(p).unwrap().iter().any(|v| v["id"] == id));
    }
    #[test]
    fn unreadable_current_file_never_replaces_the_previous_copy() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path();
        save(p, "{\"v\":1}").unwrap();
        save(p, "{\"v\":2}").unwrap();
        // v1 is the previous copy. The current file becomes unreadable; the app recovers from the previous copy.
        fs::write(account(p), "broken").unwrap();
        let recovered = load(p);
        assert_eq!(recovered["json"], "{\"v\":1}");
        assert!(!recovered["path"].as_str().unwrap().starts_with(r"\\?\"));
        assert!(!recovered["recoveredFrom"].as_str().unwrap().starts_with(r"\\?\"));
        // The next save must not copy the unreadable file over the one good previous copy.
        save(p, "{\"v\":3}").unwrap();
        assert_eq!(fs::read_to_string(p.join("data/account.prev.json")).unwrap(), "{\"v\":1}");
        assert_eq!(fs::read_to_string(account(p)).unwrap(), "{\"v\":3}");
        // Once the current file is healthy again, the previous copy follows it as before.
        save(p, "{\"v\":4}").unwrap();
        assert_eq!(fs::read_to_string(p.join("data/account.prev.json")).unwrap(), "{\"v\":3}");
    }
    #[test]
    fn odd_entries_in_the_backup_folder_do_not_break_listing_or_cleanup() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path();
        save(p, "{\"v\":1}").unwrap();
        let dir = p.join("data/backups");
        let first = backup(p, "manual", "keep me", None).unwrap();
        // A folder with a valid backup name, a stray file and many safety copies.
        fs::create_dir_all(dir.join("safety-20200101-000000-000.json")).unwrap();
        fs::write(dir.join("notes.txt"), "x").unwrap();
        for _ in 0..12 {
            let made = backup(p, "safety", "", None).unwrap();
            assert!(made.get("warning").is_none());
        }
        let all = list(p).unwrap();
        assert_eq!(all.iter().filter(|b| b["kind"] == "safety").count(), 10);
        assert!(all.iter().any(|b| b["id"] == first["backup"]["id"]));
    }
    #[test]
    fn daily_backup_is_skipped_when_nothing_changed() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path();
        let autos = || list(p).unwrap().iter().filter(|b| b["kind"] == "auto").count();
        // Make the only automatic copy look two days old, so another one is due.
        let age = |id: &str| {
            let old = std::time::SystemTime::now() - std::time::Duration::from_secs(2 * 86400);
            fs::File::options().write(true).open(backup_path(p, id).unwrap()).unwrap().set_modified(old).unwrap();
        };
        save(p, "{\"v\":1,\"savedAt\":\"2026-11-01T00:00:00Z\"}").unwrap();
        launch_backup(p).unwrap();
        assert_eq!(autos(), 1);
        age(list(p).unwrap()[0]["id"].as_str().unwrap());
        // Only the save time differs: no new copy.
        save(p, "{\"v\":1,\"savedAt\":\"2026-11-02T00:00:00Z\"}").unwrap();
        launch_backup(p).unwrap();
        assert_eq!(autos(), 1);
        // Real change: a new copy.
        save(p, "{\"v\":2,\"savedAt\":\"2026-11-03T00:00:00Z\"}").unwrap();
        launch_backup(p).unwrap();
        assert_eq!(autos(), 2);
        // A newer manual backup of the same data also counts as a copy.
        let d2 = tempfile::tempdir().unwrap();
        let q = d2.path();
        save(q, "{\"v\":3}").unwrap();
        backup(q, "manual", "mine", None).unwrap();
        launch_backup(q).unwrap();
        assert_eq!(list(q).unwrap().iter().filter(|b| b["kind"] == "auto").count(), 0);
    }
}
