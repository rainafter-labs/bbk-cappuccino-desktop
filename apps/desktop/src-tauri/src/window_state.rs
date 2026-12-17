//! 主窗口尺寸与最大化状态持久化存储（独立于 `settings.json`，避免污染应用偏好 DTO）。

use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::storage::{read_json_or_default, write_json_atomic};

pub const DEFAULT_WINDOW_WIDTH: f64 = 1440.0;
pub const DEFAULT_WINDOW_HEIGHT: f64 = 900.0;
pub const MIN_WINDOW_WIDTH: f64 = 1024.0;
pub const MIN_WINDOW_HEIGHT: f64 = 720.0;
pub const MAX_WINDOW_WIDTH: f64 = 7680.0;
pub const MAX_WINDOW_HEIGHT: f64 = 4320.0;

/// 持久化的主窗口逻辑尺寸与最大化状态
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct WindowState {
    pub width: f64,
    pub height: f64,
    pub maximized: bool,
}

impl Default for WindowState {
    fn default() -> Self {
        Self {
            width: DEFAULT_WINDOW_WIDTH,
            height: DEFAULT_WINDOW_HEIGHT,
            maximized: false,
        }
    }
}

impl WindowState {
    /// 清洗非法浮点值并钳制在合理逻辑像素范围内，防止异常配置或跨屏断开导致窗口不可见或过小。
    pub fn sanitized(mut self) -> Self {
        if !self.width.is_finite() {
            self.width = DEFAULT_WINDOW_WIDTH;
        } else {
            self.width = self.width.round().clamp(MIN_WINDOW_WIDTH, MAX_WINDOW_WIDTH);
        }
        if !self.height.is_finite() {
            self.height = DEFAULT_WINDOW_HEIGHT;
        } else {
            self.height = self
                .height
                .round()
                .clamp(MIN_WINDOW_HEIGHT, MAX_WINDOW_HEIGHT);
        }
        self
    }
}

/// 管理 `window_state.json` 的内存缓存与原子持久化
pub struct WindowStateStore {
    path: PathBuf,
    current: Mutex<WindowState>,
    last_saved: Mutex<WindowState>,
}

impl WindowStateStore {
    pub fn new(data_dir: PathBuf) -> Self {
        let path = data_dir.join("window_state.json");
        let loaded = read_json_or_default::<WindowState>(&path).sanitized();
        Self {
            path,
            current: Mutex::new(loaded),
            last_saved: Mutex::new(loaded),
        }
    }

    pub fn get(&self) -> WindowState {
        *self.current.lock().expect("window_state mutex poisoned")
    }

    /// 仅在非最大化/非全屏/非最小化状态下更新普通逻辑尺寸；最大化状态始终同步。
    pub fn record_geometry(&self, logical_size: Option<(f64, f64)>, maximized: bool) {
        let mut guard = self.current.lock().expect("window_state mutex poisoned");
        if let Some((w, h)) = logical_size {
            if !maximized && w.is_finite() && h.is_finite() && w >= MIN_WINDOW_WIDTH && h >= MIN_WINDOW_HEIGHT {
                guard.width = w.round().clamp(MIN_WINDOW_WIDTH, MAX_WINDOW_WIDTH);
                guard.height = h.round().clamp(MIN_WINDOW_HEIGHT, MAX_WINDOW_HEIGHT);
            }
        }
        guard.maximized = maximized;
    }

    /// 将变更后的窗口状态原子写入磁盘（状态未变时跳过写盘）。
    pub fn flush(&self) -> Result<(), String> {
        let current = self.get().sanitized();
        let mut last_saved = self
            .last_saved
            .lock()
            .expect("window_state last_saved mutex poisoned");
        if *last_saved == current {
            return Ok(());
        }
        write_json_atomic(&self.path, &current)?;
        *last_saved = current;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_state_sanitizes_and_persists_correctly() {
        let tmp = std::env::temp_dir().join(format!("bbk_win_state_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        let store = WindowStateStore::new(tmp.clone());
        assert_eq!(store.get(), WindowState::default());

        // 正常逻辑尺寸更新应记录并落盘
        store.record_geometry(Some((1680.4, 980.6)), false);
        assert_eq!(
            store.get(),
            WindowState {
                width: 1680.0,
                height: 981.0,
                maximized: false,
            }
        );

        // 最大化状态下传入的全屏/最大化尺寸不应覆盖普通窗口尺寸
        store.record_geometry(Some((2560.0, 1440.0)), true);
        assert_eq!(
            store.get(),
            WindowState {
                width: 1680.0,
                height: 981.0,
                maximized: true,
            }
        );

        store.flush().expect("flush window state");
        let reloaded = WindowStateStore::new(tmp.clone()).get();
        assert_eq!(reloaded, store.get());

        // 畸形与越界值应安全钳制
        let clamped = WindowState {
            width: f64::NAN,
            height: 99999.0,
            maximized: false,
        }
        .sanitized();
        assert_eq!(clamped.width, DEFAULT_WINDOW_WIDTH);
        assert_eq!(clamped.height, MAX_WINDOW_HEIGHT);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
