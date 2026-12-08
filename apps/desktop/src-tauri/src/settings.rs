//! 应用偏好设置持久化存储，支持向后兼容字段补全与原子写落盘。

use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::storage::{read_json_or_default, write_json_atomic};

/// 默认开机引导选项偏好
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct BootPreferences {
    pub skip_boot_anim: bool,
    pub virtual_sim: bool,
    pub enable_net: bool,
    pub sd_img: Option<String>,
}

impl Default for BootPreferences {
    fn default() -> Self {
        Self {
            skip_boot_anim: false,
            virtual_sim: true,
            enable_net: false,
            sd_img: None,
        }
    }
}

/// 持久化桌面壳应用设置 DTO（与前端 `useAppStore` 双向同步）
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub compliance_accepted: bool,
    pub active_firmware_id: Option<String>,
    pub variant: String,
    pub quality: String,
    pub camera_mode: String,
    pub lighting_preset: String,
    pub locale: String,
    pub master_volume: f64,
    pub muted: bool,
    pub boot_options: BootPreferences,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            compliance_accepted: false,
            active_firmware_id: None,
            variant: "White".to_string(),
            quality: "high".to_string(),
            camera_mode: "use".to_string(),
            lighting_preset: "studio".to_string(),
            locale: "zh-CN".to_string(),
            master_volume: 0.85,
            muted: false,
            boot_options: BootPreferences::default(),
        }
    }
}

impl AppSettings {
    /// 清洗并规范化枚举与数值范围，防止手改配置文件传入非法状态导致前端异常。
    pub fn sanitized(mut self) -> Self {
        if self.variant != "White" && self.variant != "Black" {
            self.variant = "White".to_string();
        }
        if !matches!(self.quality.as_str(), "ultra" | "high" | "low") {
            self.quality = "high".to_string();
        }
        if !matches!(self.camera_mode.as_str(), "use" | "inspect") {
            self.camera_mode = "use".to_string();
        }
        if !matches!(self.lighting_preset.as_str(), "studio" | "warm") {
            self.lighting_preset = "studio".to_string();
        }
        if !matches!(self.locale.as_str(), "zh-CN" | "en-US") {
            self.locale = "zh-CN".to_string();
        }
        if !self.master_volume.is_finite() {
            self.master_volume = 0.85;
        } else {
            self.master_volume = self.master_volume.clamp(0.0, 1.0);
        }
        self.active_firmware_id = self
            .active_firmware_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        self.boot_options.sd_img = self
            .boot_options
            .sd_img
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        self
    }
}

/// 管理 `settings.json` 的内存缓存与磁盘原子持久化
pub struct SettingsStore {
    path: PathBuf,
    current: Mutex<AppSettings>,
}

impl SettingsStore {
    pub fn new(data_dir: PathBuf) -> Self {
        let path = data_dir.join("settings.json");
        let loaded = read_json_or_default::<AppSettings>(&path).sanitized();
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
        assert!(def.boot_options.virtual_sim);
        assert!(!def.compliance_accepted);

        let updated = AppSettings {
            compliance_accepted: true,
            active_firmware_id: Some("abc123".to_string()),
            variant: "Black".to_string(),
            quality: "invalid_tier".to_string(),
            camera_mode: "inspect".to_string(),
            lighting_preset: "warm".to_string(),
            locale: "en-US".to_string(),
            master_volume: 1.5,
            muted: true,
            boot_options: BootPreferences {
                skip_boot_anim: true,
                virtual_sim: false,
                enable_net: true,
                sd_img: Some("  ".to_string()),
            },
        };
        let saved = store.update(updated).expect("save settings");
        assert_eq!(saved.quality, "high");
        assert_eq!(saved.master_volume, 1.0);
        assert!(saved.boot_options.sd_img.is_none());

        // 重新加载验证原子持久化生效
        let reloaded = SettingsStore::new(tmp.clone()).get();
        assert_eq!(reloaded, saved);

        // 损坏 JSON 文件时应优雅回退默认值而非 panic
        std::fs::write(tmp.join("settings.json"), b"{bad json").unwrap();
        let recovered = SettingsStore::new(tmp.clone()).get();
        assert_eq!(recovered, AppSettings::default());

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
