//! Profiles (the owner, 2026-10-23): several game accounts in one app, each with its own data. The first profile is
//! the data folder as it always was (data\account.json and data\backups), so nothing moves; added profiles
//! live in profiles\<id>\data\. profiles.json names them and says which one is open.
use chrono::Utc;
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

pub const FIRST: &str = "main";

fn registry(root: &Path) -> PathBuf {
    root.join("profiles.json")
}

fn valid_id(id: &str) -> bool {
    id == FIRST || (id.starts_with('p') && id.len() <= 24 && id[1..].chars().all(|c| c.is_ascii_digit()))
}

/// The profile list, with the first profile always present.
pub fn read(root: &Path) -> Value {
    let mut v: Value = fs::read_to_string(registry(root))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| json!({}));
    if !v["profiles"].is_array() {
        v["profiles"] = json!([]);
    }
    let list = v["profiles"].as_array_mut().unwrap();
    list.retain(|p| p["id"].as_str().map(valid_id).unwrap_or(false) && p["name"].is_string());
    if !list.iter().any(|p| p["id"] == FIRST) {
        list.insert(0, json!({"id": FIRST, "name": "Main", "createdAt": null}));
    }
    let active_ok = v["active"].as_str().map(|a| v["profiles"].as_array().unwrap().iter().any(|p| p["id"] == a)).unwrap_or(false);
    if !active_ok {
        v["active"] = json!(FIRST);
    }
    v
}

fn write(root: &Path, v: &Value) -> Result<(), String> {
    crate::storage::atomic(&registry(root), serde_json::to_string_pretty(v).map_err(|e| e.to_string())?.as_bytes())
}

/// The folder a profile's data\ lives in.
pub fn profile_root(root: &Path, id: &str) -> PathBuf {
    if id == FIRST {
        root.to_path_buf()
    } else {
        root.join("profiles").join(id)
    }
}

/// The open profile's id and name.
pub fn active(root: &Path) -> (String, String) {
    let v = read(root);
    let id = v["active"].as_str().unwrap_or(FIRST).to_string();
    let name = v["profiles"].as_array().and_then(|l| l.iter().find(|p| p["id"] == id.as_str())).and_then(|p| p["name"].as_str()).unwrap_or("Main").to_string();
    (id, name)
}

/// The folder of the open profile (storage, backups and the sync's account check use it).
pub fn active_root(root: &Path) -> PathBuf {
    profile_root(root, read(root)["active"].as_str().unwrap_or(FIRST))
}

fn clean_name(name: &str) -> Result<String, String> {
    let n: String = name.trim().chars().filter(|c| !c.is_control()).take(40).collect();
    if n.is_empty() {
        Err("Give the profile a name.".into())
    } else {
        Ok(n)
    }
}

/// Lists profiles with their last save time (from each profile's account file).
pub fn list(root: &Path) -> Value {
    let mut v = read(root);
    for p in v["profiles"].as_array_mut().unwrap() {
        let id = p["id"].as_str().unwrap_or(FIRST).to_string();
        let file = crate::storage::account(&profile_root(root, &id));
        let saved = fs::metadata(&file).and_then(|m| m.modified()).ok().map(|t| chrono::DateTime::<Utc>::from(t).to_rfc3339());
        p["savedAt"] = json!(saved);
    }
    v
}

pub fn create(root: &Path, name: &str) -> Result<Value, String> {
    let name = clean_name(name)?;
    let mut v = read(root);
    let id = format!("p{}", Utc::now().timestamp_millis());
    fs::create_dir_all(profile_root(root, &id).join("data/backups")).map_err(|e| e.to_string())?;
    v["profiles"].as_array_mut().unwrap().push(json!({"id": id, "name": name, "createdAt": Utc::now().to_rfc3339()}));
    write(root, &v)?;
    Ok(json!({"ok": true, "id": id}))
}

pub fn rename(root: &Path, id: &str, name: &str) -> Result<Value, String> {
    let name = clean_name(name)?;
    let mut v = read(root);
    let p = v["profiles"].as_array_mut().unwrap().iter_mut().find(|p| p["id"] == id).ok_or("No such profile.")?;
    p["name"] = json!(name);
    write(root, &v)?;
    Ok(json!({"ok": true}))
}

/// Sets or clears a profile's picture: a character's chibi face, kept in profiles.json beside the name.
pub fn set_picture(root: &Path, id: &str, picture: &Value) -> Result<Value, String> {
    let mut v = read(root);
    let p = v["profiles"].as_array_mut().unwrap().iter_mut().find(|p| p["id"] == id).ok_or("No such profile.")?;
    if picture.is_null() {
        if let Some(o) = p.as_object_mut() {
            o.remove("picture");
        }
    } else {
        let kind = picture["kind"].as_str().unwrap_or("");
        let pid = picture["id"].as_str().unwrap_or("");
        let clean = !pid.is_empty() && pid.len() <= 64 && pid.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
        if kind != "character" || !clean {
            return Err("That picture is not available.".into());
        }
        p["picture"] = json!({"kind": kind, "id": pid});
    }
    write(root, &v)?;
    Ok(json!({"ok": true}))
}

pub fn switch(root: &Path, id: &str) -> Result<Value, String> {
    let mut v = read(root);
    if !v["profiles"].as_array().unwrap().iter().any(|p| p["id"] == id) {
        return Err("No such profile.".into());
    }
    fs::create_dir_all(profile_root(root, id).join("data/backups")).map_err(|e| e.to_string())?;
    v["active"] = json!(id);
    write(root, &v)?;
    Ok(json!({"ok": true}))
}

/// Deletes a profile that is not open (never the first one). Its data is kept first as a backup of the open
/// profile, so it can be restored from Settings → Backups.
pub fn delete(root: &Path, id: &str) -> Result<Value, String> {
    let mut v = read(root);
    if id == FIRST {
        return Err("The first profile keeps the app's original data folder and cannot be deleted; rename it instead.".into());
    }
    if v["active"] == id {
        return Err("Switch to another profile before deleting this one.".into());
    }
    let list = v["profiles"].as_array_mut().unwrap();
    let pos = list.iter().position(|p| p["id"] == id).ok_or("No such profile.")?;
    let name = list[pos]["name"].as_str().unwrap_or("profile").to_string();
    let dir = profile_root(root, id);
    if let Ok(text) = fs::read_to_string(crate::storage::account(&dir)) {
        // A manual copy is never cleaned up, so later automatic safety copies cannot push it out (2026-11-20).
        crate::storage::backup(&active_root(root), "manual", &format!("deleted profile {name}"), Some(&text))?;
    }
    list.remove(pos);
    write(root, &v)?;
    if dir.starts_with(root.join("profiles")) && dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(json!({"ok": true}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_profile_is_the_original_folder_and_profiles_round_trip() {
        let root = std::env::temp_dir().join(format!("czno-profiles-{}", Utc::now().timestamp_nanos_opt().unwrap()));
        fs::create_dir_all(root.join("data")).unwrap();
        assert_eq!(active_root(&root), root);
        assert_eq!(read(&root)["profiles"][0]["name"], "Main");
        let id = create(&root, "  Alt account ").unwrap()["id"].as_str().unwrap().to_string();
        assert_eq!(read(&root)["profiles"][1]["name"], "Alt account");
        switch(&root, &id).unwrap();
        assert_eq!(active_root(&root), root.join("profiles").join(&id));
        assert!(delete(&root, &id).is_err(), "the open profile cannot be deleted");
        assert!(delete(&root, FIRST).is_err(), "the first profile cannot be deleted");
        crate::storage::save(&active_root(&root), r#"{"schemaVersion":1}"#).ok();
        switch(&root, FIRST).unwrap();
        rename(&root, FIRST, "Main account").unwrap();
        delete(&root, &id).unwrap();
        assert_eq!(read(&root)["profiles"].as_array().unwrap().len(), 1);
        assert!(!root.join("profiles").join(&id).exists());
        assert!(switch(&root, "../x").is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn awkward_names_and_ids_are_safe() {
        let root = std::env::temp_dir().join(format!("czno-profiles-names-{}", Utc::now().timestamp_nanos_opt().unwrap()));
        fs::create_dir_all(root.join("data")).unwrap();
        assert!(create(&root, "   ").is_err(), "a name of spaces only");
        assert!(create(&root, "").is_err());
        let long = "x".repeat(100);
        for name in ["🙂 Alt", "メイン", "Quote \"me\"", r"..\..\evil", "tab\tname", long.as_str()] {
            let id = create(&root, name).unwrap()["id"].as_str().unwrap().to_string();
            // Ids are made by the app, never from the name; folders stay under profiles\.
            assert!(valid_id(&id));
            assert!(profile_root(&root, &id).starts_with(root.join("profiles")));
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        let list = read(&root);
        let names: Vec<&str> = list["profiles"].as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap()).collect();
        assert!(names.iter().all(|n| n.chars().count() <= 40 && !n.contains('\t')), "{names:?}");
        assert!(rename(&root, "../../x", "a").is_err());
        let first = json!({"kind": "character", "id": "renoa"});
        set_picture(&root, FIRST, &first).unwrap();
        assert_eq!(read(&root)["profiles"][0]["picture"], first);
        assert!(set_picture(&root, FIRST, &json!({"kind": "character", "id": "../x"})).is_err());
        assert!(set_picture(&root, "../../x", &first).is_err());
        rename(&root, FIRST, "Main again").unwrap();
        assert_eq!(read(&root)["profiles"][0]["picture"], first, "a rename keeps the picture");
        set_picture(&root, FIRST, &Value::Null).unwrap();
        assert!(read(&root)["profiles"][0].get("picture").is_none());
        assert!(delete(&root, "p../../x").is_err());
        assert!(switch(&root, "p123abc").is_err());
        // A damaged profiles.json falls back to Main instead of failing.
        fs::write(root.join("profiles.json"), "{not json").unwrap();
        assert_eq!(read(&root)["active"], FIRST);
        assert_eq!(active_root(&root), root);
        let _ = fs::remove_dir_all(&root);
    }
}
