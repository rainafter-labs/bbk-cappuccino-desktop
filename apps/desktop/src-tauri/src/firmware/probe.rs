//! 固件目录离线校验器：调用上游 `firmware probe --firmware <dir> --no-config --json` 验证固件完整性。

use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

use tokio::process::Command;

use crate::firmware::{
    FirmwareImageDigestDto, FirmwareProbeResultDto, FirmwareSymbolsDigestDto,
};
use crate::upstream::{LaunchSource, ToolLaunchSpec};

const PROBE_TIMEOUT: Duration = Duration::from_secs(20);

/// 无状态固件目录校验器
pub struct FirmwareProber {
    tool_spec: LaunchSource<ToolLaunchSpec>,
}

impl FirmwareProber {
    pub fn new(tool_spec: impl Into<LaunchSource<ToolLaunchSpec>>) -> Self {
        Self {
            tool_spec: tool_spec.into(),
        }
    }

    /// 调用上游离线工具 `firmware probe --firmware <dir> --no-config --json` 校验固件目录合法性
    pub async fn probe_dir(&self, dir: &Path) -> Result<FirmwareProbeResultDto, String> {
        if !dir.is_dir() {
            return Err(format!("固件目录不存在: {}", dir.display()));
        }

        let canonical = std::fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
        let tool_spec = self.tool_spec.resolve().map_err(|err| err.to_string())?;
        let mut cmd = Command::new(&tool_spec.program);
        crate::process::hide_console_window_tokio(&mut cmd);
        cmd.args(&tool_spec.base_args)
            .args([
                "firmware",
                "probe",
                "--firmware",
                &canonical.to_string_lossy(),
                "--no-config",
                "--json",
            ])
            .current_dir(&tool_spec.working_dir)
            .env("PYGAME_HIDE_SUPPORT_PROMPT", "1")
            .kill_on_drop(true);

        let output = tokio::time::timeout(PROBE_TIMEOUT, cmd.output())
            .await
            .map_err(|_| format!("固件校验超时（>{}s）", PROBE_TIMEOUT.as_secs()))?
            .map_err(|e| format!("启动固件探测工具失败: {e}"))?;

        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        let json_val: serde_json::Value = serde_json::from_str(stdout.trim()).map_err(|e| {
            let tail = stderr.trim();
            if tail.is_empty() {
                format!("解析固件探测结果失败: {e}")
            } else {
                format!("解析固件探测结果失败: {e} ({tail})")
            }
        })?;

        if json_val.get("ok").and_then(|v| v.as_bool()) != Some(true) {
            let msg = json_val
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("未知固件校验错误");
            return Err(msg.to_string());
        }

        parse_probe_json(&json_val)
    }
}

fn parse_digest(val: &serde_json::Value, key: &str) -> Result<FirmwareImageDigestDto, String> {
    let obj = val
        .get("images")
        .and_then(|imgs| imgs.get(key))
        .ok_or_else(|| format!("firmware probe 缺少 images.{key}"))?;
    Ok(FirmwareImageDigestDto {
        name: obj
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(key)
            .to_string(),
        bytes: obj.get("bytes").and_then(|v| v.as_u64()).unwrap_or(0),
        sha256: obj
            .get("sha256")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
    })
}

fn parse_probe_json(val: &serde_json::Value) -> Result<FirmwareProbeResultDto, String> {
    let sym = val
        .get("images")
        .and_then(|imgs| imgs.get("symbols"))
        .ok_or_else(|| "firmware probe 缺少 images.symbols".to_string())?;

    let mut milestones = HashMap::new();
    if let Some(map) = val.get("milestones").and_then(|m| m.as_object()) {
        for (k, v) in map {
            milestones.insert(k.clone(), v.as_str().map(ToString::to_string));
        }
    }

    Ok(FirmwareProbeResultDto {
        firmware_dir: val
            .get("firmware_dir")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        secondary_rom_offset: val
            .get("secondary_rom_offset")
            .and_then(|v| v.as_str())
            .unwrap_or("0x0051bb44")
            .to_string(),
        ram_size: val.get("ram_size").and_then(|v| v.as_u64()).unwrap_or(0),
        demand_paging_size: val
            .get("demand_paging_size")
            .and_then(|v| v.as_u64())
            .unwrap_or(0),
        rom: parse_digest(val, "rom")?,
        secondary_rom: parse_digest(val, "secondary_rom")?,
        demand_paging_rom0: parse_digest(val, "demand_paging_rom0")?,
        symbols: FirmwareSymbolsDigestDto {
            name: sym
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("*.sym")
                .to_string(),
            bytes: sym.get("bytes").and_then(|v| v.as_u64()).unwrap_or(0),
            sha256: sym
                .get("sha256")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            count: sym.get("count").and_then(|v| v.as_u64()).unwrap_or(0) as u32,
        },
        factory_archive: val
            .get("factory_archive")
            .and_then(|v| v.as_str())
            .map(ToString::to_string),
        factory_config_dir: val
            .get("factory_config_dir")
            .and_then(|v| v.as_str())
            .map(ToString::to_string),
        milestones,
    })
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    use super::*;
    use crate::upstream::UpstreamConfig;

    fn create_synthetic_fw(dir: &Path) {
        fs::create_dir_all(dir.join("config")).unwrap();
        fs::write(dir.join("ROM"), b"SYNTHETIC_ROM_IMAGE_".repeat(16)).unwrap();
        fs::write(dir.join("SECONDARY_ROM"), b"SYNTHETIC_SEC_ROM_".repeat(8)).unwrap();
        fs::write(dir.join("DEMAND_PAGING_ROM0"), b"SYNTHETIC_DP0_".repeat(16)).unwrap();
        fs::write(
            dir.join("synthetic.sym"),
            "0x00000000 A INT_Initialize\n0x00100000 T MMI_task\n0x00200000 T IdleTask\n0x00300000 T EntryIdleScreen\n",
        )
        .unwrap();
        fs::write(dir.join("config/Resource.irf"), b"IRF_OK").unwrap();
    }

    #[tokio::test]
    async fn prober_validates_synthetic_firmware_directory() {
        let upstream = UpstreamConfig::load_default().expect("load upstream config");
        let tool_spec = upstream.tool_launch_spec().expect("tool launch spec");

        let root = std::env::temp_dir().join(format!("bbk_probe_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let user_fw_dir = root.join("user_fw");
        create_synthetic_fw(&user_fw_dir);

        let prober = FirmwareProber::new(tool_spec);
        let probe = prober
            .probe_dir(&user_fw_dir)
            .await
            .expect("probe synthetic directory");
        assert_eq!(probe.symbols.count, 4);
        assert!(probe.factory_config_dir.is_some());
        assert_eq!(
            PathBuf::from(&probe.firmware_dir),
            fs::canonicalize(&user_fw_dir).unwrap()
        );

        let missing = root.join("missing_fw");
        assert!(prober.probe_dir(&missing).await.is_err());

        let _ = fs::remove_dir_all(&root);
    }
}
