use std::{env, fs, path::Path};

include!("strip_addon.rs");

/// Lists every file under `dir` (relative names with `/`), so the exe can carry the docs folder.
fn walk(dir: &Path, prefix: &str, out: &mut Vec<(String, String)>) {
    let mut entries: Vec<_> = fs::read_dir(dir).expect("docs folder").flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for e in entries {
        let name = format!("{prefix}{}", e.file_name().to_string_lossy());
        if e.path().is_dir() {
            walk(&e.path(), &format!("{name}/"), out);
        } else {
            out.push((name, e.path().canonicalize().unwrap().to_string_lossy().into_owned()));
        }
    }
}

fn user_doc(name: &str) -> bool {
    matches!(name, "USER_GUIDE.md" | "CHANGELOG.md" | "SETUP.md" | "LIMITATIONS.md" | "SECURITY.md" | "IMPORT_FORMAT.md" | "THIRD_PARTY_NOTICES.md" | "BUILD_INPUTS.md" | "DATA_MAINTENANCE.md" | "ARTWORK.md")
        || name.starts_with("licenses/") || name.starts_with("screenshots/")
}

fn main() {
    // Release builds (npm run build:release sets CZNO_RELEASE=1) use the GitHub update feed; test builds do not.
    println!("cargo:rerun-if-env-changed=CZNO_RELEASE");
    println!("cargo:rustc-env=CZNO_RELEASE_BUILD={}", if env::var("CZNO_RELEASE").as_deref() == Ok("1") { "1" } else { "0" });
    // The sync add-on is embedded from a staged copy. Local builds keep the development-only blocks
    // (inert without their flag files; the owner's own executables only). Release builds strip them.
    println!("cargo:rerun-if-changed=../account-sync/account_addon.py");
    let addon = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("account-sync").join("account_addon.py");
    let source = fs::read_to_string(&addon).expect("account_addon.py");
    let release = env::var("CZNO_RELEASE").as_deref() == Ok("1");
    let staged = if release { strip_dev_blocks(&source).expect("account_addon.py dev blocks") } else { source };
    // A release build must not carry development code that sits outside its markers.
    if release {
        for word in ["record_diagnostic", "DIAGNOSTIC_FLAG", "RESEARCH_FLAG", "research_player_key"] {
            assert!(!staged.contains(word), "account_addon.py: '{word}' is outside the development-only markers");
        }
    }
    fs::write(Path::new(&env::var("OUT_DIR").unwrap()).join("account_addon.py"), staged).unwrap();
    // The single-file portable exe writes these out when no installed docs sit beside it.
    let docs = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("docs");
    println!("cargo:rerun-if-changed={}", docs.display());
    let mut files = vec![];
    walk(&docs, "", &mut files);
    // Development/history documents remain in source rather than the portable user's payload.
    files.retain(|(name, _)| user_doc(name));
    let list: String = files.iter().map(|(name, path)| format!("    ({name:?}, include_bytes!({path:?})),\n")).collect();
    let out = Path::new(&env::var("OUT_DIR").unwrap()).join("embedded_docs.rs");
    fs::write(out, format!("pub const DOCS: &[(&str, &[u8])] = &[\n{list}];\n")).unwrap();
    tauri_build::build()
}
