//! 多显卡列表查询、当前显卡生效状态读取与干净重启应用 IPC 命令。

use std::sync::Arc;

use tauri::State;

use crate::commands::AppState;
use crate::gpu::{sanitize_gpu_preference, GpuStatusDto};

/// 查询宿主机检测到的显卡列表以及当前 WebView 实际绑定的显卡状态
#[tauri::command]
#[specta::specta]
pub async fn gpu_get_status(state: State<'_, Arc<AppState>>) -> Result<GpuStatusDto, String> {
    let selected = sanitize_gpu_preference(&state.settings.get().gpu_preference);
    let applied = &state.applied_gpu.applied_gpu_id;
    let needs_restart = selected != *applied;
    Ok(GpuStatusDto {
        adapters: state.applied_gpu.adapters.clone(),
        selected_gpu_id: selected,
        applied_gpu_id: applied.clone(),
        applied_env: state.applied_gpu.applied_env.clone(),
        needs_restart,
        power_preference: state.applied_gpu.power_preference.clone(),
        multi_gpu_available: state.applied_gpu.adapters.len() > 1,
    })
}

/// 通知桌面主循环停机 sidecar 后以干净 GPU 环境变量重启进程
#[tauri::command]
#[specta::specta]
pub async fn app_restart(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    state.restart_notify.notify_one();
    Ok(())
}
