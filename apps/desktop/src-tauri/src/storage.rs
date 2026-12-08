//! 共享持久化工具：提供原子 JSON 文件写入与容错读取，避免崩溃写坏用户配置或固件清单。

use std::fs;
use std::io::Write;
use std::path::Path;

use serde::de::DeserializeOwned;
use serde::Serialize;

/// 将可序列化数据以临时文件 + 原子重命名的方式写入磁盘。
/// // Why: 设置文件与固件清单在应用异常退出或并发保存时若直接截断覆写易产生半截 JSON，先落盘同目录临时文件再 rename 可保障原子性。
pub fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("Invalid target path without parent: {}", path.display()))?;
    fs::create_dir_all(parent)
        .map_err(|e| format!("Failed to create parent dir {}: {e}", parent.display()))?;

    let bytes = serde_json::to_vec_pretty(value)
        .map_err(|e| format!("Failed to serialize JSON for {}: {e}", path.display()))?;

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("data.json");
    let tmp_path = parent.join(format!(".{file_name}.tmp.{}", std::process::id()));

    {
        let mut file = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp file {}: {e}", tmp_path.display()))?;
        file.write_all(&bytes)
            .and_then(|_| file.sync_all())
            .map_err(|e| {
                let _ = fs::remove_file(&tmp_path);
                format!("Failed to write temp file {}: {e}", tmp_path.display())
            })?;
    }

    // Why: Windows 上若目标已存在，std::fs::rename 在部分旧环境或占用下可能表现差异；先尽力清理仅在必要时回退，现代 Rust std::fs::rename 在主流平台已覆盖原子替换。
    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!(
            "Failed to atomically replace {}: {err}",
            path.display()
        ));
    }

    Ok(())
}

/// 从磁盘读取 JSON 文件；不存在或解析损坏时记录警告并回退默认值（不会阻塞应用启动）。
pub fn read_json_or_default<T: DeserializeOwned + Default>(path: &Path) -> T {
    if !path.is_file() {
        return T::default();
    }
    match fs::read_to_string(path) {
        Ok(raw) => match serde_json::from_str::<T>(&raw) {
            Ok(parsed) => parsed,
            Err(err) => {
                log::warn!(
                    "[storage] Corrupted JSON at {}, falling back to default: {err}",
                    path.display()
                );
                T::default()
            }
        },
        Err(err) => {
            log::warn!(
                "[storage] Failed to read {}, falling back to default: {err}",
                path.display()
            );
            T::default()
        }
    }
}

/// 返回当前 Unix 毫秒时间戳。
pub fn now_unix_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
