//! 固件探测、导入与保险库管理 Tauri 命令。

use std::path::PathBuf;
use std::sync::Arc;

use tauri::State;

use crate::commands::AppState;
use crate::firmware::{FirmwareProbeResultDto, FirmwareProfileDto};

#[tauri::command]
#[specta::specta]
pub async fn firmware_probe(
    state: State<'_, Arc<AppState>>,
    dir: String,
) -> Result<FirmwareProbeResultDto, String> {
    state.vault.probe_dir(&PathBuf::from(dir)).await
}

#[tauri::command]
#[specta::specta]
pub async fn firmware_list(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<FirmwareProfileDto>, String> {
    Ok(state.vault.list_profiles().await)
}

#[tauri::command]
#[specta::specta]
pub async fn firmware_import_dir(
    state: State<'_, Arc<AppState>>,
    dir: String,
    label: Option<String>,
) -> Result<FirmwareProfileDto, String> {
    state
        .vault
        .import_directory(&PathBuf::from(dir), label)
        .await
}

#[tauri::command]
#[specta::specta]
pub async fn firmware_import_zip(
    state: State<'_, Arc<AppState>>,
    zip_path: String,
    label: Option<String>,
) -> Result<FirmwareProfileDto, String> {
    state
        .vault
        .import_zip(&PathBuf::from(zip_path), label)
        .await
}

#[tauri::command]
#[specta::specta]
pub async fn firmware_remove(
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<bool, String> {
    state.vault.remove_profile(&id).await
}

#[tauri::command]
#[specta::specta]
pub async fn firmware_detect_local_default() -> Result<Option<String>, String> {
    Ok(crate::upstream::UpstreamConfig::for_runtime().ok()
        .and_then(|config| config.detect_default_firmware_dir())
        .map(|p| p.to_string_lossy().into_owned()))
}
