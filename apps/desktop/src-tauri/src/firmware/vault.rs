//! 固件保险库：负责调用上游离线 `firmware probe` 校验、原位引用固件目录并维护档案清单。

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::process::Command;
use tokio::sync::Mutex;

use crate::firmware::{
    FirmwareImageDigestDto, FirmwareProbeResultDto, FirmwareProfileDto, FirmwareSymbolsDigestDto,
};
use crate::storage::{now_unix_ms, read_json_or_default, write_json_atomic};
use crate::upstream::{LaunchSource, ToolLaunchSpec};

const PROBE_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct VaultManifestFile {
    profiles: Vec<StoredFirmwareProfile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredFirmwareProfile {
    id: String,
    label: String,
    firmware_dir: String,
    fingerprint_sha256: String,
    symbols_count: u32,
    factory_archive: Option<String>,
    #[serde(default)]
    factory_config_dir: Option<String>,
    imported_at_ms: u64,
}

impl StoredFirmwareProfile {
    fn to_dto(&self) -> FirmwareProfileDto {
        let valid_on_disk = Path::new(&self.firmware_dir).is_dir();
        FirmwareProfileDto {
            id: self.id.clone(),
            label: self.label.clone(),
            firmware_dir: self.firmware_dir.clone(),
            fingerprint_sha256: self.fingerprint_sha256.clone(),
            symbols_count: self.symbols_count,
            factory_archive: self.factory_archive.clone(),
            factory_config_dir: self.factory_config_dir.clone(),
            imported_at_ms: self.imported_at_ms,
            valid_on_disk,
        }
    }
}

/// 固件保险库管理器
pub struct FirmwareVault {
    data_dir: PathBuf,
    manifest_path: PathBuf,
    tool_spec: LaunchSource<ToolLaunchSpec>,
    lock: Mutex<()>,
}

impl FirmwareVault {
    pub fn new(data_dir: PathBuf, tool_spec: impl Into<LaunchSource<ToolLaunchSpec>>) -> Self {
        let manifest_path = data_dir.join("firmware_vault.json");
        Self {
            data_dir,
            manifest_path,
            tool_spec: tool_spec.into(),
            lock: Mutex::new(()),
        }
    }

    fn compute_fingerprint(probe: &FirmwareProbeResultDto) -> (String, String) {
        let mut hasher = Sha256::new();
        hasher.update(probe.rom.sha256.as_bytes());
        hasher.update(b":");
        hasher.update(probe.secondary_rom.sha256.as_bytes());
        hasher.update(b":");
        hasher.update(probe.symbols.sha256.as_bytes());
        let full = hex::encode(hasher.finalize());
        let short_id = full[..16].to_string();
        (short_id, full)
    }

    fn default_label_for_path(path: &Path) -> String {
        path.file_stem()
            .or_else(|| path.file_name())
            .and_then(|s| s.to_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("BBK i518 Firmware")
            .to_string()
    }

    fn build_profile(
        id: String,
        label: String,
        firmware_dir: PathBuf,
        fingerprint_sha256: String,
        probe: &FirmwareProbeResultDto,
    ) -> StoredFirmwareProfile {
        StoredFirmwareProfile {
            id,
            label,
            firmware_dir: firmware_dir.to_string_lossy().into_owned(),
            fingerprint_sha256,
            symbols_count: probe.symbols.count,
            factory_archive: probe.factory_archive.clone(),
            factory_config_dir: probe.factory_config_dir.clone(),
            imported_at_ms: now_unix_ms(),
        }
    }

    /// 调用上游离线工具 `firmware probe --firmware <dir> --no-config --json` 校验固件目录合法性
    pub async fn probe_dir(&self, dir: &Path) -> Result<FirmwareProbeResultDto, String> {
        if !dir.is_dir() {
            return Err(format!("固件目录不存在: {}", dir.display()));
        }

        let tool_spec = self.tool_spec.resolve().map_err(|err| err.to_string())?;
        let mut cmd = Command::new(&tool_spec.program);
        crate::process::hide_console_window_tokio(&mut cmd);
        cmd.args(&tool_spec.base_args)
            .args([
                "firmware",
                "probe",
                "--firmware",
                &dir.to_string_lossy(),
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

    /// 原位引用已解压的固件目录（校验通过后仅记录路径与指纹，不复制大文件）
    pub async fn import_directory(
        &self,
        dir: &Path,
        label: Option<String>,
    ) -> Result<FirmwareProfileDto, String> {
        let canonical = fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
        let probe = self.probe_dir(&canonical).await?;
        let (id, fingerprint) = Self::compute_fingerprint(&probe);
        let chosen_label = label
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| Self::default_label_for_path(&canonical));

        let profile = Self::build_profile(id, chosen_label, canonical, fingerprint, &probe);
        self.upsert_profile(profile).await
    }

    async fn upsert_profile(
        &self,
        profile: StoredFirmwareProfile,
    ) -> Result<FirmwareProfileDto, String> {
        let _guard = self.lock.lock().await;
        let _ = fs::create_dir_all(&self.data_dir);
        let mut manifest = read_json_or_default::<VaultManifestFile>(&self.manifest_path);
        manifest.profiles.retain(|p| p.id != profile.id);
        manifest.profiles.insert(0, profile.clone());
        write_json_atomic(&self.manifest_path, &manifest)?;
        Ok(profile.to_dto())
    }

    pub async fn list_profiles(&self) -> Vec<FirmwareProfileDto> {
        let _guard = self.lock.lock().await;
        let manifest = read_json_or_default::<VaultManifestFile>(&self.manifest_path);
        manifest.profiles.into_iter().map(|p| p.to_dto()).collect()
    }

    pub async fn remove_profile(&self, id: &str) -> Result<bool, String> {
        let _guard = self.lock.lock().await;
        let mut manifest = read_json_or_default::<VaultManifestFile>(&self.manifest_path);
        let Some(pos) = manifest.profiles.iter().position(|p| p.id == id) else {
            return Ok(false);
        };
        // Why: 固件均按目录原位引用，移除档案仅删除索引，严禁删除用户的原始固件目录。
        manifest.profiles.remove(pos);
        write_json_atomic(&self.manifest_path, &manifest)?;
        Ok(true)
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
    async fn vault_probe_import_dir_and_remove_safety() {
        let upstream = UpstreamConfig::load_default().expect("load upstream config");
        let tool_spec = upstream.tool_launch_spec().expect("tool launch spec");

        let root = std::env::temp_dir().join(format!("bbk_vault_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let data_dir = root.join("app_data");
        let user_fw_dir = root.join("user_fw");
        create_synthetic_fw(&user_fw_dir);

        let vault = FirmwareVault::new(data_dir, tool_spec);

        let dir_profile = vault
            .import_directory(&user_fw_dir, Some("合成测试固件".to_string()))
            .await
            .expect("import synthetic directory");
        assert_eq!(dir_profile.symbols_count, 4);
        assert!(dir_profile.valid_on_disk);
        assert!(dir_profile.factory_config_dir.is_some());
        assert_eq!(
            PathBuf::from(&dir_profile.firmware_dir),
            fs::canonicalize(&user_fw_dir).unwrap()
        );

        let list = vault.list_profiles().await;
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, dir_profile.id);

        // 移除原位引用档案不得删除用户的原始目录
        assert!(vault.remove_profile(&dir_profile.id).await.unwrap());
        assert!(user_fw_dir.is_dir());
        assert!(vault.list_profiles().await.is_empty());

        let _ = fs::remove_dir_all(&root);
    }
}
