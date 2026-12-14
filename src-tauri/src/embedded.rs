//! Files the exe carries, so the portable copy is one file: written out only when no installed copy sits beside the exe.
use std::{
    fs,
    path::{Path, PathBuf},
};

/// Byte-identical to `resources/win-helper.ps1`.
const WIN_HELPER: &[u8] = include_bytes!("../../resources/win-helper.ps1");
const ROOT_DOCS: &[(&str, &[u8])] = &[
    ("PRIVACY.md", include_bytes!("../../PRIVACY.md")),
    ("DISCLAIMER.md", include_bytes!("../../DISCLAIMER.md")),
];
include!(concat!(env!("OUT_DIR"), "/embedded_docs.rs"));

/// Writes `bytes` to `path` unless it already holds exactly them.
fn write_if_changed(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if fs::read(path).ok().as_deref() == Some(bytes) {
        return Ok(());
    }
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(path, bytes).map_err(|e| e.to_string())
}

/// The installed window helper, or the carried copy written into the account folder. `true` = running as the single-file portable.
pub fn win_helper(resources: &Path, root: &Path) -> Result<(PathBuf, bool), String> {
    let installed = resources.join("win-helper.ps1");
    if installed.is_file() {
        return Ok((installed, false));
    }
    let path = root.join("runtime").join("win-helper.ps1");
    write_if_changed(&path, WIN_HELPER)?;
    Ok((path, true))
}

/// The installed docs folder, or the carried docs written into the account folder.
pub fn docs(resources: &Path, root: &Path) -> Result<PathBuf, String> {
    let installed = resources.join("docs");
    if installed.is_dir() {
        return Ok(installed);
    }
    let dir = root.join("docs");
    // Keep ../PRIVACY.md and ../DISCLAIMER.md links in the user guide valid on disk.
    for (name, bytes) in ROOT_DOCS {
        write_if_changed(&root.join(name), bytes)?;
    }
    for (name, bytes) in DOCS {
        write_if_changed(&dir.join(name), bytes)?;
    }
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn carried_helper_is_written_once_and_matches_the_source() {
        let resources = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let (path, portable) = win_helper(resources.path(), root.path()).unwrap();
        assert!(portable);
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../resources/win-helper.ps1");
        assert_eq!(fs::read(&path).unwrap(), fs::read(source).unwrap());
        // A changed copy is replaced on the next start.
        fs::write(&path, b"changed").unwrap();
        win_helper(resources.path(), root.path()).unwrap();
        assert_eq!(fs::read(&path).unwrap(), WIN_HELPER);
        // An installed helper wins.
        fs::write(resources.path().join("win-helper.ps1"), b"installed").unwrap();
        let (installed, portable) = win_helper(resources.path(), root.path()).unwrap();
        assert!(!portable);
        assert_eq!(installed, resources.path().join("win-helper.ps1"));
    }

    #[test]
    fn carried_docs_include_the_guide_notices_and_screenshots() {
        let resources = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let dir = docs(resources.path(), root.path()).unwrap();
        assert!(dir.join("USER_GUIDE.md").is_file());
        assert!(dir.join("CHANGELOG.md").is_file());
        assert!(dir.join("THIRD_PARTY_NOTICES.md").is_file());
        assert!(dir.join("screenshots/character.png").is_file());
        let notices = fs::read_to_string(dir.join("licenses/DEPENDENCY-LICENSES.txt")).unwrap();
        assert!(notices.contains("Meta Platforms"));
        assert!(notices.contains("Cole Bemis"));
        assert!(dir.join("licenses/APP-LICENSE.txt").is_file());
        assert!(dir.join("licenses/inventory.json").is_file());
        assert!(!dir.join("DEVELOPMENT.md").exists());
        for name in ["ARTWORK.md", "BUILD_INPUTS.md", "DATA_MAINTENANCE.md"] {
            assert!(dir.join(name).is_file());
        }
        assert!(root.path().join("PRIVACY.md").is_file());
        assert!(root.path().join("DISCLAIMER.md").is_file());
    }
}
