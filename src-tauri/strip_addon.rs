// Shared by build.rs (include!) and the unit test in src/account_sync.rs: removes the development-only blocks
// from the sync add-on's source. Line-marker algorithm, identical in spirit to stripResearch in
// scripts/export-roll-stubs.mjs. Line endings are preserved.
// The marker words are joined here so this public file never spells a marker out in full.
const STRIP_STARTS: [&str; 2] = [concat!("# --- res", "earch (owner ", "only) start ---"), concat!("# --- dev ", "only start ---")];
const STRIP_ENDS: [&str; 2] = [concat!("# --- res", "earch (owner ", "only) end ---"), concat!("# --- dev ", "only end ---")];

pub fn strip_dev_blocks(text: &str) -> Result<String, String> {
    let mut out = String::with_capacity(text.len());
    let mut open: Option<usize> = None;
    for (number, line) in text.split_inclusive('\n').enumerate() {
        let trimmed = line.trim();
        match open {
            None => {
                if let Some(kind) = STRIP_STARTS.iter().position(|m| *m == trimmed) {
                    open = Some(kind);
                } else if STRIP_ENDS.contains(&trimmed) {
                    return Err(format!("line {}: end marker without start", number + 1));
                } else {
                    out.push_str(line);
                }
            }
            Some(kind) => {
                if STRIP_ENDS[kind] == trimmed {
                    open = None;
                } else if STRIP_STARTS.contains(&trimmed) || STRIP_ENDS.contains(&trimmed) {
                    return Err(format!("line {}: nested or mismatched marker", number + 1));
                }
            }
        }
    }
    if open.is_some() {
        return Err("unterminated dev block".into());
    }
    Ok(out)
}
