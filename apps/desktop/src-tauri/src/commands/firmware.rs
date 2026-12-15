//! 固件目录离线校验 Tauri 命令。

use std::path::PathBuf;
use std::sync::Arc;

use tauri::State;

use crate::commands::AppState;
use crate::firmware::FirmwareProbeResultDto;

#[tauri::command]
#[specta::specta]
pub async fn firmware_probe(
    state: State<'_, Arc<AppState>>,
    dir: String,
) -> Result<FirmwareProbeResultDto, String> {
    state.firmware_prober.probe_dir(&PathBuf::from(dir)).await
}
