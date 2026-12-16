//! 应用偏好设置持久化存储，支持向后兼容字段补全与原子写落盘。

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::gpu::sanitize_gpu_preference;
use crate::storage::{read_json_or_default, write_json_atomic};

/// 默认开机引导选项偏好
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct BootPreferences {
    pub skip_boot_anim: bool,
    pub virtual_sim: bool,
    pub enable_net: bool,
    pub sd_dir: Option<String>,
}

impl Default for BootPreferences {
    fn default() -> Self {
        Self {
            skip_boot_anim: false,
            virtual_sim: true,
            enable_net: false,
            sd_dir: None,
        }
    }
}

/// 3D 场景独立后处理与抗锯齿偏好设置
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct RenderPreferences {
    pub hdr_offscreen: bool,
    pub msaa: bool,
    pub gtao: bool,
    pub smaa: bool,
    pub agx_output: bool,
    pub bloom: bool,
    pub supersample: String,
}

impl Default for RenderPreferences {
    fn default() -> Self {
        Self {
            hdr_offscreen: true,
            msaa: true,
            gtao: true,
            smaa: true,
            agx_output: true,
            bloom: true,
            supersample: "1.25x".to_string(),
        }
    }
}

/// 持久化设备电源与外设状态偏好（开机进入待机后自动同步至模拟内核）
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct PowerEnvPreferences {
    pub battery_pct: i32,
    pub charger: bool,
    pub headset: bool,
}

impl Default for PowerEnvPreferences {
    fn default() -> Self {
        Self {
            battery_pct: 85,
            charger: false,
            headset: false,
        }
    }
}

/// 持久化桌面壳应用设置 DTO（与前端 `useAppStore` 双向同步）
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub compliance_accepted: bool,
    pub firmware_dir: Option<String>,
    pub variant: String,
    pub quality: String,
    pub render_options: RenderPreferences,
    pub camera_mode: String,
    pub lighting_preset: String,
    pub studio_backdrop: bool,
    pub show_hud_hint: bool,
    pub gpu_preference: String,
    pub keymap_preset: String,
    pub custom_keymap: BTreeMap<String, String>,
    pub locale: String,
    pub theme: String,
    pub master_volume: f64,
    pub muted: bool,
    pub boot_options: BootPreferences,
    pub power_env: PowerEnvPreferences,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            compliance_accepted: false,
            firmware_dir: None,
            variant: "White".to_string(),
            quality: "high".to_string(),
            render_options: RenderPreferences::default(),
            camera_mode: "use".to_string(),
            lighting_preset: "studio".to_string(),
            studio_backdrop: true,
            show_hud_hint: true,
            gpu_preference: "auto".to_string(),
            keymap_preset: "default".to_string(),
            custom_keymap: BTreeMap::new(),
            locale: "system".to_string(),
            theme: "system".to_string(),
            master_volume: 0.85,
            muted: false,
            boot_options: BootPreferences::default(),
            power_env: PowerEnvPreferences::default(),
        }
    }
}

impl AppSettings {
    /// 清洗并规范化枚举与数值范围，防止手改配置文件传入非法状态导致前端异常（兼容旧版 `desk` 迁移至 `use`）。
    pub fn sanitized(mut self) -> Self {
        if self.variant != "White" && self.variant != "Black" {
            self.variant = "White".to_string();
        }
        if !matches!(self.quality.as_str(), "ultra" | "high" | "low") {
            self.quality = "high".to_string();
        }
        if !matches!(
            self.render_options.supersample.as_str(),
            "auto" | "1x" | "1.25x" | "1.5x"
        ) {
            self.render_options.supersample = "auto".to_string();
        }
        if !matches!(self.camera_mode.as_str(), "use" | "inspect") {
            self.camera_mode = "use".to_string();
        }
        if !matches!(self.lighting_preset.as_str(), "studio" | "warm") {
            self.lighting_preset = "studio".to_string();
        }
        self.gpu_preference = sanitize_gpu_preference(&self.gpu_preference);
        if !matches!(
            self.keymap_preset.as_str(),
            "default" | "numpad" | "wasd" | "custom"
        ) {
            self.keymap_preset = "default".to_string();
        }
        self.custom_keymap = self
            .custom_keymap
            .into_iter()
            .filter_map(|(k, v)| {
                let ck = k.trim().to_string();
                let cv = v.trim().to_string();
                if ck.is_empty() || cv.is_empty() {
                    None
                } else {
                    Some((ck, cv))
                }
            })
            .collect();
        if !matches!(self.locale.as_str(), "system" | "zh-CN" | "en-US") {
            self.locale = "system".to_string();
        }
        if !matches!(self.theme.as_str(), "system" | "light" | "dark") {
            self.theme = "system".to_string();
        }
        if !self.master_volume.is_finite() {
            self.master_volume = 0.85;
        } else {
            self.master_volume = self.master_volume.clamp(0.0, 1.0);
        }
        self.firmware_dir = self
            .firmware_dir
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        self.boot_options.sd_dir = self
            .boot_options
            .sd_dir
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        self.power_env.battery_pct = self.power_env.battery_pct.clamp(5, 100);
        self
    }
}

/// 从旧版 `settings.json`（`activeFirmwareId`）与 `firmware_vault.json` 一次性迁移已选固件目录，
/// 避免移除固件列表后老用户需要重新选择文件夹。
/// // Why: 一旦新版 `settings.json` 已显式包含 `firmwareDir` 键（即便值为 null，表示用户已主动清除），
/// // 严禁再次从遗留 `firmware_vault.json` 复原旧目录，防止清除固件目录并重启后又自动恢复。
fn migrate_legacy_firmware_dir(data_dir: &std::path::Path, settings_path: &std::path::Path) -> Option<String> {
    let settings_json = std::fs::read_to_string(settings_path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok());
    if settings_json
        .as_ref()
        .and_then(|v| v.as_object())
        .is_some_and(|obj| obj.contains_key("firmwareDir"))
    {
        return None;
    }

    let vault_path = data_dir.join("firmware_vault.json");
    let vault_raw = std::fs::read_to_string(&vault_path).ok()?;
    let vault_json: serde_json::Value = serde_json::from_str(&vault_raw).ok()?;
    let profiles = vault_json.get("profiles")?.as_array()?;
    if profiles.is_empty() {
        return None;
    }
    let legacy_id = settings_json
        .as_ref()
        .and_then(|v| v.get("activeFirmwareId").and_then(|id| id.as_str()).map(ToString::to_string));

    let chosen = legacy_id
        .as_deref()
        .and_then(|id| {
            profiles
                .iter()
                .find(|p| p.get("id").and_then(|v| v.as_str()) == Some(id))
        })
        .or_else(|| profiles.first())?;

    chosen
        .get("firmwareDir")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// 管理 `settings.json` 的内存缓存与磁盘原子持久化
pub struct SettingsStore {
    path: PathBuf,
    current: Mutex<AppSettings>,
}

impl SettingsStore {
    pub fn new(data_dir: PathBuf) -> Self {
        let path = data_dir.join("settings.json");
        let mut loaded = read_json_or_default::<AppSettings>(&path).sanitized();
        if loaded.firmware_dir.is_none() {
            if let Some(migrated_dir) = migrate_legacy_firmware_dir(&data_dir, &path) {
                loaded.firmware_dir = Some(migrated_dir);
                if write_json_atomic(&path, &loaded).is_ok() {
                    // Why: 迁移完成后清理遗留固件库文件，避免旧文件长期残留干扰后续清除操作。
                    let _ = std::fs::remove_file(data_dir.join("firmware_vault.json"));
                }
            }
        }
        Self {
            path,
            current: Mutex::new(loaded),
        }
    }

    pub fn get(&self) -> AppSettings {
        self.current
            .lock()
            .expect("settings mutex poisoned")
            .clone()
    }

    pub fn update(&self, next: AppSettings) -> Result<AppSettings, String> {
        let clean = next.sanitized();
        let mut guard = self.current.lock().expect("settings mutex poisoned");
        write_json_atomic(&self.path, &clean)?;
        if clean.firmware_dir.is_none() {
            if let Some(data_dir) = self.path.parent() {
                let _ = std::fs::remove_file(data_dir.join("firmware_vault.json"));
            }
        }
        *guard = clean.clone();
        Ok(clean)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_roundtrip_and_sanitization() {
        let tmp = std::env::temp_dir().join(format!("bbk_settings_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        let store = SettingsStore::new(tmp.clone());
        let def = store.get();
        assert_eq!(def.variant, "White");
        assert_eq!(def.quality, "high");
        assert_eq!(def.camera_mode, "use");
        assert_eq!(def.gpu_preference, "auto");
        assert!(def.studio_backdrop);
        assert!(def.show_hud_hint);
        assert!(def.boot_options.virtual_sim);
        assert!(!def.compliance_accepted);

        let mut custom_map = BTreeMap::new();
        custom_map.insert("KeyW".to_string(), "UP".to_string());
        custom_map.insert("  ".to_string(), "DOWN".to_string());

        let updated = AppSettings {
            compliance_accepted: true,
            firmware_dir: Some("  /tmp/bbk-fw  ".to_string()),
            variant: "Black".to_string(),
            quality: "low".to_string(),
            render_options: RenderPreferences {
                hdr_offscreen: true,
                msaa: false,
                gtao: false,
                smaa: true,
                agx_output: true,
                bloom: false,
                supersample: "8x".to_string(),
            },
            camera_mode: "inspect".to_string(),
            lighting_preset: "warm".to_string(),
            studio_backdrop: false,
            show_hud_hint: false,
            gpu_preference: "pci:0000:01:00.0".to_string(),
            keymap_preset: "wasd".to_string(),
            custom_keymap: custom_map,
            locale: "en-US".to_string(),
            theme: "dark".to_string(),
            master_volume: 1.5,
            muted: true,
            boot_options: BootPreferences {
                skip_boot_anim: true,
                virtual_sim: false,
                enable_net: true,
                sd_dir: Some("  ".to_string()),
            },
            power_env: PowerEnvPreferences {
                battery_pct: 150,
                charger: true,
                headset: true,
            },
        };
        let saved = store.update(updated).expect("save settings");
        assert_eq!(saved.firmware_dir.as_deref(), Some("/tmp/bbk-fw"));
        assert_eq!(saved.quality, "low");
        assert_eq!(saved.render_options.supersample, "auto");
        assert!(!saved.studio_backdrop);
        assert!(!saved.show_hud_hint);
        assert_eq!(saved.gpu_preference, "pci:0000:01:00.0");
        assert_eq!(saved.keymap_preset, "wasd");
        assert_eq!(saved.custom_keymap.len(), 1);
        assert_eq!(saved.master_volume, 1.0);
        assert!(saved.boot_options.sd_dir.is_none());
        assert_eq!(saved.power_env.battery_pct, 100);
        assert!(saved.power_env.charger);
        assert!(saved.power_env.headset);

        let reloaded = SettingsStore::new(tmp.clone()).get();
        assert_eq!(reloaded, saved);

        // 旧版包含 desk、classic2d 与书桌时段字段的 settings.json 应平滑回退至 3D 默认值
        let legacy_json =
            r#"{"complianceAccepted":true,"activeFirmwareId":"fw-old","variant":"Black","quality":"classic2d","cameraMode":"classic2d","sceneTimeHours":18.5,"lampEnabled":true}"#;
        let legacy_vault =
            r#"{"profiles":[{"id":"fw-old","firmwareDir":"/tmp/migrated-fw"}]}"#;
        std::fs::write(tmp.join("settings.json"), legacy_json).unwrap();
        std::fs::write(tmp.join("firmware_vault.json"), legacy_vault).unwrap();
        let migrated = SettingsStore::new(tmp.clone()).get();
        assert!(migrated.compliance_accepted);
        assert_eq!(migrated.firmware_dir.as_deref(), Some("/tmp/migrated-fw"));
        assert_eq!(migrated.quality, "high");
        assert_eq!(migrated.camera_mode, "use");
        assert_eq!(migrated.gpu_preference, "auto");
        assert!(migrated.studio_backdrop);
        assert!(migrated.show_hud_hint);
        assert_eq!(migrated.render_options, RenderPreferences::default());

        let _ = std::fs::remove_file(tmp.join("firmware_vault.json"));
        std::fs::write(tmp.join("settings.json"), b"{bad json").unwrap();
        let recovered = SettingsStore::new(tmp.clone()).get();
        assert_eq!(recovered, AppSettings::default());

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn clearing_firmware_dir_does_not_remigrate_legacy_vault_on_restart() {
        let tmp = std::env::temp_dir().join(format!("bbk_settings_clear_fw_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        let legacy_json = r#"{"complianceAccepted":true,"activeFirmwareId":"fw-old"}"#;
        let legacy_vault = r#"{"profiles":[{"id":"fw-old","firmwareDir":"/tmp/old-fw"}]}"#;
        std::fs::write(tmp.join("settings.json"), legacy_json).unwrap();
        std::fs::write(tmp.join("firmware_vault.json"), legacy_vault).unwrap();

        // 首次启动一次性迁移成功，且遗留 vault 文件已被清理
        let store = SettingsStore::new(tmp.clone());
        assert_eq!(store.get().firmware_dir.as_deref(), Some("/tmp/old-fw"));
        assert!(!tmp.join("firmware_vault.json").exists());

        // 即便外部再次残留旧 firmware_vault.json，用户清除固件目录并重启后也绝不可自动复原
        let mut cleared = store.get();
        cleared.firmware_dir = None;
        cleared.compliance_accepted = false;
        store.update(cleared).expect("clear firmware dir");

        std::fs::write(tmp.join("firmware_vault.json"), legacy_vault).unwrap();
        let restarted = SettingsStore::new(tmp.clone()).get();
        assert!(restarted.firmware_dir.is_none());
        assert!(!restarted.compliance_accepted);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
