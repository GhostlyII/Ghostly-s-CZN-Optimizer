//! The roll features are not part of this copy: the commands exist so the app's command list stays the same, and do nothing.

#[tauri::command]
pub fn roll_study_available() -> bool {
    false
}

#[tauri::command]
pub async fn roll_study_post(_body: String) -> Result<String, String> {
    Err("not available".into())
}
