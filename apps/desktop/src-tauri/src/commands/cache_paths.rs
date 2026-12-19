//! 托管 NAND / SD 缓存镜像路径解析与出厂资源可用性检测。

use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

/// 检查目录子树中是否存在至少一个普通文件（用于识别非空出厂 `config/` 目录）。
fn dir_contains_any_file(dir: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            return true;
        }
        if path.is_dir() && dir_contains_any_file(&path) {
            return true;
        }
    }
    false
}

/// 判断固件目录是否包含可供 NAND 自动建盘使用的出厂资源（`config/` 目录或单个 `.rar`/`.zip` 归档）。
/// // Why: 与模拟器侧 `resolve_factory_config_dir` / `resolve_factory_archive` 保持一致；
/// 当用户后续补齐出厂资源时切换缓存键，避免永久沿用早期生成的空 NAND 镜像。
pub fn firmware_dir_has_factory_data(fw_dir: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(fw_dir) else {
        return false;
    };
    let mut archive_count = 0usize;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let is_config = path
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.eq_ignore_ascii_case("config"));
            if is_config && dir_contains_any_file(&path) {
                return true;
            }
        } else if path.is_file() {
            let is_archive = path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("rar") || e.eq_ignore_ascii_case("zip"));
            if is_archive {
                archive_count += 1;
            }
        }
    }
    archive_count == 1
}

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
pub fn managed_sd_image_path(data_dir: &Path, sd_dir: &str) -> String {
    managed_cache_image_path(data_dir, "sd_cache", "sd", sd_dir)
}

/// 为未显式指定 `nand_img` 的开机请求分配应用数据目录内的可写 NAND 镜像路径。
/// // Why: 模拟器默认使用相对路径 `data/nand_fat.img`；托管到 `app_data_dir` 可确保只读包体可写、
/// 不同固件隔离且跨版本持久化；无出厂资源时使用独立前缀，待用户补齐 `config/` 或 `.rar` 后自动重建完整 NAND。
pub fn resolve_boot_nand_image_path(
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
        let prefix = if firmware_dir_has_factory_data(Path::new(fw_dir)) {
            "nand"
        } else {
            "nand_nofactory"
        };
        return managed_cache_image_path(data_dir, "nand_cache", prefix, fw_dir);
    }
    data_dir
        .join("nand_cache")
        .join("default.img")
        .to_string_lossy()
        .into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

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

    #[test]
    fn resolve_boot_nand_image_path_switches_key_when_factory_data_added() {
        let dir = std::env::temp_dir().join(format!(
            "bbk-cache-paths-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create temp fw dir");
        let fw_str = dir.to_string_lossy().to_string();
        let data_dir = dir.join("data");

        let before = resolve_boot_nand_image_path(&data_dir, None, Some(&fw_str));
        assert!(before.contains("nand_nofactory_"));

        std::fs::write(dir.join("i518B_C_4.08.rar"), b"rar").expect("write rar");
        let after_rar = resolve_boot_nand_image_path(&data_dir, None, Some(&fw_str));
        assert!(!after_rar.contains("nand_nofactory_"));
        assert!(after_rar.contains("nand_"));
        assert_ne!(before, after_rar);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
