//! Linux 窗口标识与 AppImage 用户级桌面集成。
use crate::gpu::APP_IDENTIFIER;
use std::env;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const MARKER: &str = "X-BBK-AppImage=true";

pub fn window_id() -> &'static str {
    if cfg!(feature = "custom-protocol") {
        APP_IDENTIFIER
    } else {
        "io.github.rainafterlabs.bbk-cappuccino.dev"
    }
}

pub fn image_path(exe: &Path) -> Option<PathBuf> {
    // Why: 开发工具可能从其他 AppImage 启动，不能把继承的 APPIMAGE 当成自己的路径。
    let dir = PathBuf::from(env::var_os("APPDIR")?);
    let image = PathBuf::from(env::var_os("APPIMAGE")?);
    (dir.join("usr/bin/bbk-cappuccino-desktop") == exe && image.is_absolute() && image.is_file())
        .then_some(image)
}

pub fn integrate() -> io::Result<()> {
    let Some(image) = image_path(&env::current_exe()?) else {
        return Ok(());
    };
    let data = env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
        .ok_or_else(|| io::Error::other("未找到用户数据目录"))?;
    install(&data, &image)
}

fn escape(path: &Path, exec: bool) -> io::Result<String> {
    let value = path
        .to_str()
        .filter(|s| !s.contains(['\n', '\r']))
        .ok_or_else(|| io::Error::other("桌面条目路径无效"))?;
    // Why: Exec 在桌面文件转义后还会再解析一次双引号和字段代码。
    let value = if exec {
        value
            .replace('\\', "\\\\")
            .replace('"', "\\\"")
            .replace('$', "\\$")
            .replace('`', "\\`")
            .replace('%', "%%")
    } else {
        value.to_owned()
    };
    Ok(value.replace('\\', "\\\\"))
}

fn install(data: &Path, image: &Path) -> io::Result<()> {
    let entry = data.join(format!("applications/{APP_IDENTIFIER}.desktop"));
    let icon = data.join(format!("{APP_IDENTIFIER}/appimage.png"));
    let content = format!(
        "[Desktop Entry]\nType=Application\nName=BBK Cappuccino\nExec=\"{}\"\nIcon={}\n\
         StartupWMClass={APP_IDENTIFIER}\nCategories=Utility;\nTerminal=false\n{MARKER}\n",
        escape(image, true)?,
        escape(&icon, false)?,
    );
    // Why: 尊重外部管理器及用户手工创建的条目，只更新本程序登记的路径。
    if entry.is_symlink() {
        return Ok(());
    }
    match fs::read_to_string(&entry) {
        Ok(old) if !old.lines().any(|line| line == MARKER) => return Ok(()),
        Err(err) if err.kind() != io::ErrorKind::NotFound => return Err(err),
        _ => {}
    }
    update(&icon, include_bytes!("../icons/icon.png"))?;
    update(&entry, content.as_bytes())
}

fn update(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if fs::read(path).is_ok_and(|old| old == bytes) {
        return Ok(());
    }
    fs::create_dir_all(path.parent().unwrap())?;
    let temp = path.with_extension(format!("{}.tmp", std::process::id()));
    let mut file = fs::File::create_new(&temp)?;
    let result = std::io::Write::write_all(&mut file, bytes).and_then(|_| fs::rename(&temp, path));
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn integrates_moves_and_preserves_external_entries() {
        let data = env::temp_dir().join(format!("bbk-xdg-{}", std::process::id()));
        fs::create_dir(&data).unwrap();
        let entry = data.join(format!("applications/{APP_IDENTIFIER}.desktop"));
        install(&data, Path::new("/tmp/中文 $a 50%.AppImage")).unwrap();
        assert!(fs::read_to_string(&entry)
            .unwrap()
            .contains("Exec=\"/tmp/中文 \\\\$a 50%%.AppImage\""));
        assert!(data
            .join(format!("{APP_IDENTIFIER}/appimage.png"))
            .is_file());
        install(&data, Path::new("/tmp/new.AppImage")).unwrap();
        assert!(fs::read_to_string(&entry)
            .unwrap()
            .contains("/tmp/new.AppImage"));
        fs::write(&entry, "custom").unwrap();
        install(&data, Path::new("/tmp/other.AppImage")).unwrap();
        assert_eq!(fs::read_to_string(entry).unwrap(), "custom");
        assert!(escape(Path::new("/tmp/\nExec=x"), true).is_err());
        fs::remove_dir_all(data).unwrap();
    }
}
