//! Sidecar 进程控制与 IPC 流订阅 Tauri 命令实现。

use std::path::PathBuf;
use std::sync::Arc;

use bbk_protocol::{
    AudioHasReplyPayload, BootPayload, CameraFramePayload, EmptyPayload, HostMessage, KeyPayload,
    PowerEnvPayload, RunControlPayload, ScreenshotReqPayload, SdPayload,
    MAX_SCREENSHOT_PAYLOAD_BYTES, PIXEL_FMT_RGB24,
};
use bytes::Bytes;
use tauri::ipc::{Channel, Response};
use tauri::State;

use crate::commands::dto::{
    BootParamsDto, HelloAckDto, PingResultDto, PowerEnvParamsDto, RunControlParamsDto, SdParamsDto,
};
use crate::commands::AppState;

/// 统一发送宿主控制/媒体消息并转换错误文本，消除多命令中的重复样板
async fn dispatch_host_message(
    state: &State<'_, Arc<AppState>>,
    msg: HostMessage,
) -> Result<(), String> {
    state
        .supervisor
        .send_message(msg)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_start(state: State<'_, Arc<AppState>>) -> Result<HelloAckDto, String> {
    let ack = state.supervisor.start().await.map_err(|e| e.to_string())?;
    Ok(ack.into())
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_boot(
    state: State<'_, Arc<AppState>>,
    params: BootParamsDto,
) -> Result<(), String> {
    if !state.supervisor.is_running().await {
        state.supervisor.start().await.map_err(|e| e.to_string())?;
    }
    dispatch_host_message(
        &state,
        HostMessage::Boot(BootPayload {
            firmware_dir: params.firmware_dir,
            config_path: params.config_path,
            no_config: params.no_config,
            nand_img: params.nand_img,
            factory_archive: None,
            factory_config_dir: params.factory_config_dir,
            sd_img: params.sd_img,
            sd_pack: None,
            no_sd: params.no_sd,
            virtual_sim: params.virtual_sim,
            enable_net: params.enable_net,
            https_proxy: None,
            skip_boot_anim: params.skip_boot_anim,
            trace_mmio: None,
            slice_size: params.slice_size.map(u64::from),
            audio_sink: params.audio_sink.or_else(|| Some("protocol".to_string())),
            camera_mode: params.camera_mode.or_else(|| Some("external".to_string())),
            camera_device: None,
            soundfont: None,
        }),
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_stop(state: State<'_, Arc<AppState>>) -> Result<bool, String> {
    let ack = state.supervisor.stop().await.map_err(|e| e.to_string())?;
    Ok(ack.flushed)
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_restart(state: State<'_, Arc<AppState>>) -> Result<HelloAckDto, String> {
    let ack = state
        .supervisor
        .restart()
        .await
        .map_err(|e| e.to_string())?;
    Ok(ack.into())
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_send_key(
    state: State<'_, Arc<AppState>>,
    code: String,
    down: bool,
) -> Result<(), String> {
    dispatch_host_message(&state, HostMessage::Key(KeyPayload { code, down })).await
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_release_all_keys(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    dispatch_host_message(&state, HostMessage::KeyReleaseAll(EmptyPayload {})).await
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_run_control(
    state: State<'_, Arc<AppState>>,
    params: RunControlParamsDto,
) -> Result<(), String> {
    dispatch_host_message(
        &state,
        HostMessage::RunControl(RunControlPayload {
            op: params.op,
            cold: params.cold,
            speed: params.speed,
        }),
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_set_power_env(
    state: State<'_, Arc<AppState>>,
    params: PowerEnvParamsDto,
) -> Result<(), String> {
    dispatch_host_message(
        &state,
        HostMessage::PowerEnv(PowerEnvPayload {
            battery_pct: params.battery_pct,
            charger: params.charger,
            headset: params.headset,
        }),
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_sd(
    state: State<'_, Arc<AppState>>,
    params: SdParamsDto,
) -> Result<(), String> {
    dispatch_host_message(
        &state,
        HostMessage::Sd(SdPayload {
            op: params.op,
            image: params.image,
        }),
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_request_screenshot(
    state: State<'_, Arc<AppState>>,
    format: Option<String>,
) -> Result<(), String> {
    dispatch_host_message(
        &state,
        HostMessage::Screenshot(ScreenshotReqPayload { format }),
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_send_camera_frame(
    state: State<'_, Arc<AppState>>,
    width: u16,
    height: u16,
    rgb24: Vec<u8>,
) -> Result<(), String> {
    dispatch_host_message(
        &state,
        HostMessage::CameraFrame(CameraFramePayload {
            width,
            height,
            fmt: PIXEL_FMT_RGB24,
            rgb24: Bytes::from(rgb24),
        }),
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_reply_audio_has(
    state: State<'_, Arc<AppState>>,
    id: String,
    has: bool,
) -> Result<(), String> {
    dispatch_host_message(
        &state,
        HostMessage::AudioHasReply(AudioHasReplyPayload { id, has }),
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_ping(
    state: State<'_, Arc<AppState>>,
    ts: Option<f64>,
) -> Result<PingResultDto, String> {
    let (pong, rtt_ms) = state.supervisor.ping(ts).await.map_err(|e| e.to_string())?;
    Ok(PingResultDto {
        rtt_ms,
        ts: pong.ts,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn subscribe_frames(
    state: State<'_, Arc<AppState>>,
    channel: Channel<Response>,
) -> Result<(), String> {
    state.bridge.bind_frame_channel(channel).await;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn subscribe_events(
    state: State<'_, Arc<AppState>>,
    channel: Channel<serde_json::Value>,
) -> Result<(), String> {
    state.bridge.bind_event_channel(channel).await;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn subscribe_audio(
    state: State<'_, Arc<AppState>>,
    channel: Channel<Response>,
) -> Result<(), String> {
    state.bridge.bind_audio_channel(channel).await;
    Ok(())
}

/// 将模拟器回传的 PNG 截图字节保存至用户指定文件路径
#[tauri::command]
#[specta::specta]
pub async fn save_screenshot_file(path: String, png_bytes: Vec<u8>) -> Result<(), String> {
    if png_bytes.is_empty() {
        return Err("截图载荷为空".to_string());
    }
    if png_bytes.len() > MAX_SCREENSHOT_PAYLOAD_BYTES {
        return Err(format!(
            "截图载荷大小 ({}) 超出上限 ({MAX_SCREENSHOT_PAYLOAD_BYTES})",
            png_bytes.len()
        ));
    }
    let out_path = PathBuf::from(&path);
    if let Some(parent) = out_path.parent() {
        if !parent.as_os_str().is_empty() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|e| format!("创建截图输出目录失败: {e}"))?;
        }
    }
    tokio::fs::write(&out_path, &png_bytes)
        .await
        .map_err(|e| format!("保存截图文件失败: {e}"))?;
    Ok(())
}
