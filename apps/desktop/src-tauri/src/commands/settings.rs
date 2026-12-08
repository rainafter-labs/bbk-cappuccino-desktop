//! 应用偏好设置读取与持久化更新 Tauri 命令。

use std::sync::Arc;

use tauri::State;

use crate::commands::AppState;
use crate::settings::AppSettings;

#[tauri::command]
#[specta::specta]
pub async fn settings_get(state: State<'_, Arc<AppState>>) -> Result<AppSettings, String> {
    Ok(state.settings.get())
}

#[tauri::command]
#[specta::specta]
pub async fn settings_update(
    state: State<'_, Arc<AppState>>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    state.settings.update(settings)
}
