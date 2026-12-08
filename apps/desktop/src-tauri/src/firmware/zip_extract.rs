//! 安全 ZIP 归档解压与固件根目录探测，防范 Zip-Slip 路径穿越与 Zip Bomb 体积膨胀。

use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use zip::ZipArchive;

/// 单个归档允许的最大文件条目数，防止海量空文件耗尽 inode
pub const MAX_ZIP_ENTRIES: usize = 4096;
/// 单个解压文件允许的最大字节数（128 MiB）
pub const MAX_ZIP_SINGLE_FILE_BYTES: u64 = 128 * 1024 * 1024;
/// 整个归档允许的最大解压总字节数（512 MiB）
pub const MAX_ZIP_TOTAL_BYTES: u64 = 512 * 1024 * 1024;

/// 校验归档格式并将 `.zip` 安全解压至 `staging_dir`；遇到 `.rar` 时给出明确降级指引。
pub fn extract_zip_safely(archive_path: &Path, staging_dir: &Path) -> Result<(), String> {
    if !archive_path.is_file() {
        return Err(format!("归档文件不存在: {}", archive_path.display()));
    }
    if archive_path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("rar"))
    {
        return Err(
            "暂不内置 UnRAR 解压（与 GPL 许可证不兼容）；请先使用系统工具将 .rar 解压为目录，或重新打包为 .zip 后导入。"
                .to_string(),
        );
    }

    fs::create_dir_all(staging_dir)
        .map_err(|e| format!("创建临时解压目录失败 {}: {e}", staging_dir.display()))?;

    let file = File::open(archive_path)
        .map_err(|e| format!("无法打开归档 {}: {e}", archive_path.display()))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("无效的 ZIP 归档 {}: {e}", archive_path.display()))?;

    if archive.len() > MAX_ZIP_ENTRIES {
        return Err(format!(
            "ZIP 条目数 ({}) 超过安全上限 ({MAX_ZIP_ENTRIES})",
            archive.len()
        ));
    }

    let mut total_written: u64 = 0;

    for idx in 0..archive.len() {
        let entry = archive
            .by_index(idx)
            .map_err(|e| format!("读取 ZIP 条目 #{idx} 失败: {e}"))?;

        // Why: 必须使用 `enclosed_name()` 校验条目路径，严格拒绝任何 `..`、盘符或绝对路径，防止 Zip-Slip 写入沙箱外部。
        let rel_path = entry.enclosed_name().ok_or_else(|| {
            format!("拒绝包含非法/穿越路径的 ZIP 条目: {:?}", entry.name())
        })?;

        if entry.is_symlink() {
            return Err(format!("安全策略禁止 ZIP 中包含符号链接条目: {:?}", entry.name()));
        }

        let target_path = staging_dir.join(rel_path);
        if entry.is_dir() {
            fs::create_dir_all(&target_path)
                .map_err(|e| format!("创建目录失败 {}: {e}", target_path.display()))?;
            continue;
        }

        if let Some(parent) = target_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("创建父目录失败 {}: {e}", parent.display()))?;
        }

        let mut out_file = File::create(&target_path)
            .map_err(|e| format!("创建解压文件失败 {}: {e}", target_path.display()))?;

        // Why: 不轻信 ZIP 头声明的 uncompressed_size，直接对流字节计数并在超出单文件/总体积阈值时立即中止，防范 Zip Bomb。
        let mut bounded = entry.take(MAX_ZIP_SINGLE_FILE_BYTES + 1);
        let written = io::copy(&mut bounded, &mut out_file)
            .map_err(|e| format!("解压文件失败 {}: {e}", target_path.display()))?;

        if written > MAX_ZIP_SINGLE_FILE_BYTES {
            return Err(format!(
                "ZIP 单文件超出安全上限 ({} > {MAX_ZIP_SINGLE_FILE_BYTES} bytes)",
                target_path.display()
            ));
        }

        total_written = total_written
            .checked_add(written)
            .ok_or_else(|| "ZIP 总解压体积溢出".to_string())?;
        if total_written > MAX_ZIP_TOTAL_BYTES {
            return Err(format!(
                "ZIP 总解压体积 ({total_written} bytes) 超过安全上限 ({MAX_ZIP_TOTAL_BYTES} bytes)"
            ));
        }
    }

    Ok(())
}

fn dir_looks_like_firmware_root(dir: &Path) -> bool {
    if !dir.join("ROM").is_file() {
        return false;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    entries.flatten().any(|entry| {
        let p = entry.path();
        p.is_file()
            && p.extension()
                .and_then(|e| e.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("sym"))
    })
}

/// 在解压目录中定位包含 `ROM` 与 `*.sym` 的固件根目录（兼容归档顶层多套一层文件夹的情况）。
pub fn find_firmware_root(staging_dir: &Path) -> Result<PathBuf, String> {
    if dir_looks_like_firmware_root(staging_dir) {
        return Ok(staging_dir.to_path_buf());
    }

    let mut matches = Vec::new();
    let entries = fs::read_dir(staging_dir)
        .map_err(|e| format!("扫描临时解压目录失败 {}: {e}", staging_dir.display()))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str == "__MACOSX" || name_str.starts_with('.') {
            continue;
        }
        if dir_looks_like_firmware_root(&path) {
            matches.push(path);
        }
    }

    match matches.len() {
        1 => Ok(matches.remove(0)),
        0 => Err("归档中未找到有效固件根目录（需包含 ROM 与 *.sym 符号表文件）".to_string()),
        _ => Err("归档顶层包含多个候选固件目录，请仅打包单个固件目录后重试".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn make_temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("bbk_zip_test_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn extract_valid_nested_zip_and_find_root() {
        let root = make_temp_dir("valid");
        let zip_path = root.join("fw.zip");
        {
            let f = File::create(&zip_path).unwrap();
            let mut zw = ZipWriter::new(f);
            let opt = SimpleFileOptions::default();
            zw.start_file("bbk_i518/ROM", opt).unwrap();
            zw.write_all(b"ROM_BYTES").unwrap();
            zw.start_file("bbk_i518/fw.sym", opt).unwrap();
            zw.write_all(b"0x00000000 A INT_Initialize\n").unwrap();
            zw.finish().unwrap();
        }

        let staging = root.join("staging");
        extract_zip_safely(&zip_path, &staging).expect("extract valid zip");
        let found = find_firmware_root(&staging).expect("find nested firmware root");
        assert_eq!(found, staging.join("bbk_i518"));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn reject_zip_slip_and_rar_archives() {
        let root = make_temp_dir("security");

        // 1. 构造含 `../evil.txt` 的恶意 ZIP
        let bad_zip = root.join("evil.zip");
        {
            let f = File::create(&bad_zip).unwrap();
            let mut zw = ZipWriter::new(f);
            let opt = SimpleFileOptions::default();
            zw.start_file("../evil.txt", opt).unwrap();
            zw.write_all(b"pwn").unwrap();
            zw.finish().unwrap();
        }
        let staging = root.join("staging");
        let err = extract_zip_safely(&bad_zip, &staging).expect_err("must reject zip-slip");
        assert!(err.contains("非法") || err.contains("穿越"));
        assert!(!root.join("evil.txt").exists());

        // 2. `.rar` 必须返回明确指引错误
        let rar_file = root.join("fw.rar");
        fs::write(&rar_file, b"Rar!").unwrap();
        let rar_err = extract_zip_safely(&rar_file, &staging).expect_err("must reject rar");
        assert!(rar_err.contains("UnRAR") || rar_err.contains(".zip"));

        let _ = fs::remove_dir_all(&root);
    }
}
