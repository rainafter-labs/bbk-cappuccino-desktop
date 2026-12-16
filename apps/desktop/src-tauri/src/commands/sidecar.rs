//! Sidecar 进程控制与 IPC 流订阅 Tauri 命令实现。

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use bbk_protocol::{
    AudioHasReplyPayload, BootPayload, CameraFramePayload, EmptyPayload, HostMessage, KeyPayload,
    PowerEnvPayload, RunControlPayload, ScreenshotReqPayload, SdPayload, MAX_CAMERA_PAYLOAD_BYTES,
    MAX_SCREENSHOT_PAYLOAD_BYTES, PIXEL_FMT_RGB24,
};
use bytes::Bytes;
use sha2::{Digest, Sha256};
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tauri::State;

use crate::commands::dto::{
    BootParamsDto, HelloAckDto, PingResultDto, PowerEnvParamsDto, RunControlParamsDto, SdParamsDto,
};
use crate::commands::AppState;

/// 为宿主机目录生成应用数据目录内的确定性托管镜像路径（避免污染源目录或写入只读安装包目录）。
fn managed_cache_image_path(
    data_dir: &Path,
    cache_subdir: &str,
    prefix: &str,
    source_dir: &str,
) -> String {
    let normalized = std::fs::canonicalize(source_dir).unwrap_or_else(|_| PathBuf::from(source_dir));
    let mut hasher = Sha256::new();
    hasher.update(normalized.to_string_lossy().as_bytes());
    let digest = hex::encode(hasher.finalize());
    data_dir
        .join(cache_subdir)
        .join(format!("{prefix}_{}.img", &digest[..16]))
        .to_string_lossy()
        .into_owned()
}

/// 为宿主机 SD 文件夹生成应用数据目录内的确定性托管镜像路径（绝不污染用户源文件夹）。
fn managed_sd_image_path(data_dir: &Path, sd_dir: &str) -> String {
    managed_cache_image_path(data_dir, "sd_cache", "sd", sd_dir)
}

/// 为未显式指定 `nand_img` 的开机请求分配应用数据目录内的可写 NAND 镜像路径。
/// // Why: 模拟器默认使用相对路径 `data/nand_fat.img`；托管到 `app_data_dir` 可确保只读包体可写、不同固件隔离且跨版本持久化。
fn resolve_boot_nand_image_path(
    data_dir: &Path,
    explicit_nand_img: Option<String>,
    firmware_dir: Option<&str>,
) -> String {
    if let Some(explicit) = explicit_nand_img
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        return explicit;
    }
    if let Some(fw_dir) = firmware_dir.map(str::trim).filter(|s| !s.is_empty()) {
        return managed_cache_image_path(data_dir, "nand_cache", "nand", fw_dir);
    }
    data_dir
        .join("nand_cache")
        .join("default.img")
        .to_string_lossy()
        .into_owned()
}

/// 校验并解析 Raw Binary IPC 摄像头帧：`[u16 BE width][u16 BE height][RGB24 原始像素]`。
fn decode_raw_camera_packet(raw: Vec<u8>) -> Result<CameraFramePayload, String> {
    if raw.len() < 4 {
        return Err(format!("摄像头帧头长度不足: {} 字节", raw.len()));
    }
    let width = u16::from_be_bytes([raw[0], raw[1]]);
    let height = u16::from_be_bytes([raw[2], raw[3]]);
    if width == 0 || height == 0 {
        return Err(format!("非法摄像头帧尺寸: {width}x{height}"));
    }
    let expected = usize::from(width) * usize::from(height) * 3;
    let rgb24_len = raw.len() - 4;
    if rgb24_len != expected {
        return Err(format!(
            "摄像头 RGB24 字节数不匹配: 实际 {rgb24_len}, 期望 {expected} ({width}x{height})"
        ));
    }
    if 5 + rgb24_len > MAX_CAMERA_PAYLOAD_BYTES {
        return Err(format!(
            "摄像头帧载荷 ({}) 超出协议上限 ({MAX_CAMERA_PAYLOAD_BYTES})",
            5 + rgb24_len
        ));
    }
    Ok(CameraFramePayload {
        width,
        height,
        fmt: PIXEL_FMT_RGB24,
        rgb24: Bytes::from(raw).slice(4..),
    })
}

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
    let trimmed_sd_dir = params
        .sd_dir
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let (sd_dir, sd_img, no_sd) = match trimmed_sd_dir {
        Some(dir) => {
            let managed_img = managed_sd_image_path(&state.data_dir, &dir);
            (Some(dir), Some(managed_img), Some(false))
        }
        None => (None, None, Some(params.no_sd.unwrap_or(true))),
    };
    let nand_img = Some(resolve_boot_nand_image_path(
        &state.data_dir,
        params.nand_img,
        params.firmware_dir.as_deref(),
    ));
    dispatch_host_message(
        &state,
        HostMessage::Boot(BootPayload {
            firmware_dir: params.firmware_dir,
            config_path: params.config_path,
            no_config: params.no_config,
            nand_img,
            factory_archive: None,
            factory_config_dir: None,
            sd_img,
            sd_dir,
            sd_pack: None,
            no_sd,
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
    let trimmed_dir = params
        .dir
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let (dir, image) = if params.op == "insert" {
        match trimmed_dir {
            Some(d) => {
                let managed = managed_sd_image_path(&state.data_dir, &d);
                (Some(d), Some(managed))
            }
            None => (None, None),
        }
    } else {
        (None, None)
    };
    dispatch_host_message(&state, HostMessage::Sd(SdPayload { op: params.op, dir, image })).await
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

/// 从 `InvokeBody` 提取摄像头原始数据包（优先 Raw Binary，兼容 postMessage 回退时的 JSON 字节数组）。
fn extract_camera_packet_bytes(body: &InvokeBody) -> Result<Vec<u8>, String> {
    match body {
        InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        InvokeBody::Json(val) => {
            static WARNED_JSON_FALLBACK: AtomicBool = AtomicBool::new(false);
            if !WARNED_JSON_FALLBACK.swap(true, Ordering::Relaxed) {
                log::warn!(
                    "[camera] sidecar_send_camera_frame 收到 JSON 回退负载（custom protocol IPC 可能已回退至 postMessage）"
                );
            }
            let arr = val
                .as_array()
                .ok_or_else(|| "sidecar_send_camera_frame 仅接受二进制或字节数组负载".to_string())?;
            if arr.len() > 4 + MAX_CAMERA_PAYLOAD_BYTES {
                return Err(format!(
                    "摄像头帧载荷 ({}) 超出协议上限 ({MAX_CAMERA_PAYLOAD_BYTES})",
                    arr.len()
                ));
            }
            let mut bytes = Vec::with_capacity(arr.len());
            for item in arr {
                let n = item
                    .as_u64()
                    .and_then(|v| u8::try_from(v).ok())
                    .ok_or_else(|| "摄像头帧 JSON 负载包含非字节元素".to_string())?;
                bytes.push(n);
            }
            Ok(bytes)
        }
    }
}

#[tauri::command]
#[specta::specta]
pub async fn sidecar_send_camera_frame(
    state: State<'_, Arc<AppState>>,
    request: Request<'_>,
) -> Result<(), String> {
    let raw = extract_camera_packet_bytes(request.body())?;
    let payload = decode_raw_camera_packet(raw)?;
    static LOGGED_FIRST_FRAME: AtomicBool = AtomicBool::new(false);
    if !LOGGED_FIRST_FRAME.swap(true, Ordering::Relaxed) {
        log::info!(
            "[camera] 首帧已转发至 sidecar: {}x{} ({} bytes)",
            payload.width,
            payload.height,
            payload.rgb24.len()
        );
    }
    dispatch_host_message(&state, HostMessage::CameraFrame(payload)).await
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_raw_camera_packet_valid_and_bounds() {
        let mut pkt = Vec::with_capacity(4 + 4 * 2 * 3);
        pkt.extend_from_slice(&4u16.to_be_bytes());
        pkt.extend_from_slice(&2u16.to_be_bytes());
        pkt.extend_from_slice(&[0xAB; 4 * 2 * 3]);

        let decoded = decode_raw_camera_packet(pkt).expect("valid raw camera packet");
        assert_eq!(decoded.width, 4);
        assert_eq!(decoded.height, 2);
        assert_eq!(decoded.fmt, PIXEL_FMT_RGB24);
        assert_eq!(decoded.rgb24.len(), 24);

        assert!(decode_raw_camera_packet(vec![0, 1, 0]).is_err());
        assert!(decode_raw_camera_packet(vec![0, 0, 0, 2]).is_err());
        assert!(decode_raw_camera_packet(vec![0, 4, 0, 2, 1, 2, 3]).is_err());

        // 兼容 postMessage 回退路径的 JSON 字节数组解码与非法元素拒止
        let json_body = InvokeBody::Json(serde_json::json!([0, 2, 0, 1, 10, 20, 30, 40, 50, 60]));
        let extracted = extract_camera_packet_bytes(&json_body).expect("valid json byte array");
        let parsed = decode_raw_camera_packet(extracted).expect("valid decoded json camera packet");
        assert_eq!((parsed.width, parsed.height, parsed.rgb24.len()), (2, 1, 6));

        let bad_json = InvokeBody::Json(serde_json::json!([0, 256]));
        assert!(extract_camera_packet_bytes(&bad_json).is_err());
    }

    #[test]
    fn managed_sd_image_path_is_deterministic_inside_data_dir() {
        let base = PathBuf::from("/tmp/bbk-data");
        let p1 = managed_sd_image_path(&base, "/tmp/nonexistent-sd-a");
        let p2 = managed_sd_image_path(&base, "/tmp/nonexistent-sd-a");
        let p3 = managed_sd_image_path(&base, "/tmp/nonexistent-sd-b");
        assert_eq!(p1, p2);
        assert_ne!(p1, p3);
        assert!(Path::new(&p1).starts_with(base.join("sd_cache")));
    }

    #[test]
    fn resolve_boot_nand_image_path_uses_data_dir_and_respects_explicit_override() {
        let base = PathBuf::from("/tmp/bbk-data");
        let fw_a1 = resolve_boot_nand_image_path(&base, None, Some("/tmp/fw-a"));
        let fw_a2 = resolve_boot_nand_image_path(&base, Some("   ".into()), Some("/tmp/fw-a"));
        let fw_b = resolve_boot_nand_image_path(&base, None, Some("/tmp/fw-b"));
        let fallback = resolve_boot_nand_image_path(&base, None, None);

        assert_eq!(fw_a1, fw_a2);
        assert_ne!(fw_a1, fw_b);
        assert!(Path::new(&fw_a1).starts_with(base.join("nand_cache")));
        assert_eq!(
            Path::new(&fallback),
            base.join("nand_cache").join("default.img")
        );
        assert_eq!(
            resolve_boot_nand_image_path(&base, Some("/custom/nand.img".into()), Some("/tmp/fw-a")),
            "/custom/nand.img"
        );
    }
}
