#[cfg(any(feature = "custom-protocol", test))]
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use bbk_protocol::parse_version;
use serde::{Deserialize, Serialize};
use specta::Type;
use thiserror::Error;

/// 测试可直接提供制品规格，宿主在每次使用时重新解析，从而允许原地修复缺失制品。
#[derive(Clone)]
pub enum LaunchSource<T> {
    Fixed(T),
    Resolve(fn() -> Result<T, UpstreamError>),
}

impl<T: Clone> LaunchSource<T> {
    pub fn resolve(&self) -> Result<T, UpstreamError> {
        match self {
            Self::Fixed(value) => Ok(value.clone()),
            Self::Resolve(load) => load(),
        }
    }
}

impl<T> From<T> for LaunchSource<T> {
    fn from(value: T) -> Self {
        Self::Fixed(value)
    }
}

#[derive(Debug, Error)]
pub enum UpstreamError {
    #[error("Failed to locate upstreams.toml from workspace")]
    NotFound,
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("TOML parse error: {0}")]
    Toml(#[from] toml::de::Error),
    #[error("Invalid upstream configuration: {0}")]
    Invalid(String),
}

#[derive(Debug, Deserialize)]
struct UpstreamsToml {
    emulator: EmulatorUpstreamToml,
    blender: BlenderUpstreamToml,
}

#[derive(Debug, Deserialize)]
struct EmulatorUpstreamToml {
    repo: String,
    protocol: String,
}

#[derive(Debug, Deserialize)]
struct BlenderUpstreamToml {
    repo: String,
    manifest: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Resolved {
    target_triple: String,
    emulator: Component,
    blender: Component,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Component {
    repo: String,
    mode: String,
    version: String,
    local_path: Option<PathBuf>,
}

impl Component {
    fn directory(
        &self,
        root: &Path,
        repo: &str,
        packaged: bool,
    ) -> Result<Option<PathBuf>, UpstreamError> {
        match (self.mode.as_str(), &self.local_path) {
            ("remote", None) if self.repo == repo => Ok(None),
            ("local", Some(path)) if !packaged && self.repo == repo => Ok(Some(root.join(path))),
            _ => Err(UpstreamError::Invalid(format!("Invalid source for {repo}"))),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SidecarLaunchSpec {
    pub mode: String, // "local" | "release"
    pub program: String,
    pub args: Vec<String>,
    pub working_dir: String,
    pub protocol_constraint: String,
    pub emulator_version: String,
    pub blender_version: String,
    pub blender_manifest_constraint: String,
    pub default_firmware_available: bool,
    pub default_emulator_toml: Option<String>,
}

/// 离线 CLI 工具子命令（`firmware probe` / `sd`）启动规格。
/// // Why: 本地联调模式直接调用 `uv run python -m mtk6235.server`，打包发布模式调用 `mtk6235-sidecar` 可执行文件。
#[derive(Debug, Clone)]
pub struct ToolLaunchSpec {
    pub mode: String,
    pub program: String,
    pub base_args: Vec<String>,
    pub working_dir: String,
}

#[derive(Debug, Clone)]
pub struct UpstreamConfig {
    pub repo_root: PathBuf,
    pub emulator_repo: String,
    pub emulator_version: String,
    pub protocol_constraint: String,
    pub blender_repo: String,
    pub blender_version: String,
    pub blender_manifest_constraint: String,
    pub local_emulator_dir: Option<PathBuf>,
    pub local_blender_dir: Option<PathBuf>,
}

pub fn current_target_triple() -> &'static str {
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    return "x86_64-unknown-linux-gnu";
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    return "aarch64-unknown-linux-gnu";
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    return "x86_64-apple-darwin";
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    return "aarch64-apple-darwin";
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    return "x86_64-pc-windows-msvc";
}

fn find_repo_root() -> Result<PathBuf, UpstreamError> {
    let mut candidates = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(p) = exe.parent() {
            candidates.push(p.to_path_buf());
        }
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")));

    for start in candidates {
        let mut cur: Option<&Path> = Some(start.as_path());
        while let Some(dir) = cur {
            if dir.join("upstreams.toml").is_file() {
                return Ok(dir.to_path_buf());
            }
            cur = dir.parent();
        }
    }
    Err(UpstreamError::NotFound)
}

fn resolve_uv_binary() -> Result<String, UpstreamError> {
    if let Ok(home) = std::env::var("HOME") {
        let local_uv = PathBuf::from(home).join(".local/bin/uv");
        if local_uv.is_file() {
            return Ok(local_uv.to_string_lossy().into_owned());
        }
    }
    let binary = if cfg!(windows) { "uv.exe" } else { "uv" };
    std::env::var_os("PATH")
        .and_then(|paths| {
            std::env::split_paths(&paths)
                .map(|dir| dir.join(binary))
                .find(|path| path.is_file())
        })
        .map(|path| path.to_string_lossy().into_owned())
        .ok_or_else(|| UpstreamError::Invalid(format!("本地源码模式缺少 {binary}，请安装 uv 或同步当前平台的发行制品")))
}

fn resolve_emulator_default_firmware_dir(emu_dir: &Path) -> (Option<PathBuf>, Option<String>) {
    let toml_path = emu_dir.join("emulator.toml");
    if !toml_path.is_file() {
        return (None, None);
    }
    let toml_str = Some(toml_path.to_string_lossy().into_owned());
    let Ok(raw) = std::fs::read_to_string(&toml_path) else {
        return (None, toml_str);
    };
    let Ok(val) = toml::from_str::<toml::Value>(&raw) else {
        return (None, toml_str);
    };
    let fw_dir = val
        .get("firmware")
        .and_then(|t| t.get("dir"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let resolved = fw_dir.and_then(|raw_path| {
        let expanded = if let Some(rest) = raw_path.strip_prefix("~/") {
            std::env::var("HOME")
                .map(|h| PathBuf::from(h).join(rest))
                .unwrap_or_else(|_| PathBuf::from(raw_path))
        } else {
            let p = PathBuf::from(raw_path);
            if p.is_absolute() {
                p
            } else {
                emu_dir.join(p)
            }
        };
        if expanded.is_dir() {
            Some(std::fs::canonicalize(&expanded).unwrap_or(expanded))
        } else {
            None
        }
    });
    (resolved, toml_str)
}

fn check_emulator_default_firmware(emu_dir: &Path) -> (bool, Option<String>) {
    let (resolved, toml_str) = resolve_emulator_default_firmware_dir(emu_dir);
    (resolved.is_some(), toml_str)
}

#[cfg(any(feature = "custom-protocol", test))]
fn packaged_root_from_exe(exe: &Path) -> Result<PathBuf, UpstreamError> {
    let exe_dir = exe.parent().ok_or(UpstreamError::NotFound)?;
    if exe_dir.join("upstreams.toml").is_file() {
        return Ok(exe_dir.to_path_buf());
    }
    // Why: macOS `.app` bundle 将可执行文件放在 `Contents/MacOS/`，
    // 而配置文件、sidecar 与许可材料放在同级的 `Contents/Resources/`。
    if exe_dir.file_name() == Some(OsStr::new("MacOS")) {
        if let Some(resources_dir) = exe_dir.parent().map(|contents| contents.join("Resources")) {
            if resources_dir.join("upstreams.toml").is_file() {
                return Ok(resources_dir);
            }
        }
    }
    Ok(exe_dir.to_path_buf())
}

impl UpstreamConfig {
    pub fn for_runtime() -> Result<Self, UpstreamError> {
        #[cfg(feature = "custom-protocol")]
        {
            let exe = std::env::current_exe()?;
            let root = packaged_root_from_exe(&exe)?;
            Self::load_packaged(&root)
        }
        #[cfg(not(feature = "custom-protocol"))]
        Self::load_default()
    }

    pub fn load_default() -> Result<Self, UpstreamError> {
        let root = find_repo_root()?;
        Self::load_from_repo_root(&root)
    }

    pub fn load_from_repo_root(repo_root: &Path) -> Result<Self, UpstreamError> {
        Self::load(repo_root, false)
    }

    pub fn load_packaged(root: &Path) -> Result<Self, UpstreamError> {
        Self::load(root, true)
    }

    fn load(repo_root: &Path, packaged: bool) -> Result<Self, UpstreamError> {
        let up_path = repo_root.join("upstreams.toml");
        if !up_path.is_file() {
            return Err(UpstreamError::Invalid(format!(
                "缺少 {}，请检查 {} 平台的完整制品目录",
                up_path.display(), current_target_triple()
            )));
        }
        let raw = std::fs::read_to_string(&up_path)?;
        let parsed: UpstreamsToml = toml::from_str(&raw)?;

        // 提前校验 `^MAJOR.MINOR` 协议范围语法，尽早暴露损坏的 upstreams.toml
        let req = parsed
            .emulator
            .protocol
            .trim()
            .strip_prefix('^')
            .ok_or_else(|| {
                UpstreamError::Invalid(format!(
                    "emulator.protocol must start with '^', got {}",
                    parsed.emulator.protocol
                ))
            })?;
        parse_version(req).map_err(|e| UpstreamError::Invalid(e.to_string()))?;

        // Why: 以本次同步结果为准，避免远程构建被遗留的本地覆盖配置切回源码模式。
        let vendor = repo_root.join("vendor");
        let target_dir = vendor.join("targets").join(current_target_triple());
        let manifest = if !packaged && target_dir.is_dir() {
            target_dir.join("upstreams.resolved.json")
        } else {
            vendor.join("upstreams.resolved.json")
        };
        let bytes = std::fs::read(&manifest)
            .map_err(|err| UpstreamError::Invalid(format!("{}: {err}", manifest.display())))?;
        let resolved: Resolved = serde_json::from_slice(&bytes)
            .map_err(|e| UpstreamError::Invalid(e.to_string()))?;
        if resolved.target_triple != current_target_triple() {
            return Err(UpstreamError::Invalid(format!("目标平台不匹配：需要 {}，清单为 {}", current_target_triple(), resolved.target_triple)));
        }
        let local_emulator_dir =
            resolved
                .emulator
                .directory(repo_root, &parsed.emulator.repo, packaged)?;
        let local_blender_dir =
            resolved
                .blender
                .directory(repo_root, &parsed.blender.repo, packaged)?;

        Ok(Self {
            repo_root: repo_root.to_path_buf(),
            emulator_repo: parsed.emulator.repo,
            emulator_version: resolved.emulator.version,
            protocol_constraint: parsed.emulator.protocol,
            blender_repo: parsed.blender.repo,
            blender_version: resolved.blender.version,
            blender_manifest_constraint: parsed.blender.manifest,
            local_emulator_dir,
            local_blender_dir,
        })
    }

    pub fn launch_spec(&self) -> Result<SidecarLaunchSpec, UpstreamError> {
        if let Some(emu_dir) = &self.local_emulator_dir {
            let abs = std::fs::canonicalize(emu_dir).unwrap_or_else(|_| emu_dir.clone());
            if !abs.is_dir() {
                return Err(UpstreamError::Invalid(format!(
                    "Local emulator directory not found: {}",
                    abs.display()
                )));
            }
            let (fw_ok, toml_path) = check_emulator_default_firmware(&abs);
            let uv = resolve_uv_binary()?;
            return Ok(SidecarLaunchSpec {
                mode: "local".to_string(),
                program: uv,
                args: vec![
                    "run".to_string(),
                    "--directory".to_string(),
                    abs.to_string_lossy().into_owned(),
                    "python".to_string(),
                    "-m".to_string(),
                    "mtk6235.server".to_string(),
                    "--protocol".to_string(),
                    "stdio".to_string(),
                ],
                working_dir: abs.to_string_lossy().into_owned(),
                protocol_constraint: self.protocol_constraint.clone(),
                emulator_version: self.emulator_version.clone(),
                blender_version: self.blender_version.clone(),
                blender_manifest_constraint: self.blender_manifest_constraint.clone(),
                default_firmware_available: fw_ok,
                default_emulator_toml: toml_path,
            });
        }

        let triple = current_target_triple();
        let sidecar_root = self.repo_root.join("vendor/emulator/sidecar").join(triple);
        let exe_name = if cfg!(windows) {
            "mtk6235-sidecar.exe"
        } else {
            "mtk6235-sidecar"
        };
        let direct = sidecar_root.join(exe_name);
        let nested = sidecar_root.join("mtk6235-sidecar").join(exe_name);
        let versioned = sidecar_root
            .join(format!(
                "mtk6235-sidecar-{}-{triple}",
                self.emulator_version
            ))
            .join(exe_name);
        let program = if versioned.is_file() {
            versioned
        } else if direct.is_file() {
            direct
        } else if nested.is_file() {
            nested
        } else {
            return Err(UpstreamError::Invalid(format!(
                "Sidecar binary not found under {}. Run `pnpm run upstreams:fetch` or configure upstreams.local.toml.",
                sidecar_root.display()
            )));
        };

        Ok(SidecarLaunchSpec {
            mode: "release".to_string(),
            program: program.to_string_lossy().into_owned(),
            args: vec!["--protocol".to_string(), "stdio".to_string()],
            working_dir: sidecar_root.to_string_lossy().into_owned(),
            protocol_constraint: self.protocol_constraint.clone(),
            emulator_version: self.emulator_version.clone(),
            blender_version: self.blender_version.clone(),
            blender_manifest_constraint: self.blender_manifest_constraint.clone(),
            default_firmware_available: false,
            default_emulator_toml: None,
        })
    }

    /// 构造离线 CLI 工具（`firmware probe` / `sd`）启动规格。
    pub fn tool_launch_spec(&self) -> Result<ToolLaunchSpec, UpstreamError> {
        let spec = self.launch_spec()?;
        let base_args = if spec.mode == "local" {
            spec.args
                .into_iter()
                .take_while(|arg| arg != "--protocol")
                .collect()
        } else {
            Vec::new()
        };
        Ok(ToolLaunchSpec {
            mode: spec.mode,
            program: spec.program,
            base_args,
            working_dir: spec.working_dir,
        })
    }

    /// 仅在本地联调模式且 `../emulator/emulator.toml` 配置了有效目录时返回默认固件目录，用于向导一键验证导入。
    pub fn detect_default_firmware_dir(&self) -> Option<PathBuf> {
        let emu_dir = self.local_emulator_dir.as_ref()?;
        let abs = std::fs::canonicalize(emu_dir).unwrap_or_else(|_| emu_dir.clone());
        let (fw_dir, _) = resolve_emulator_default_firmware_dir(&abs);
        fw_dir
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packaged_app_rejects_local_component() {
        let mut component = Component {
            repo: "repo".into(),
            mode: "local".into(),
            version: "0.2.1".into(),
            local_path: Some("../emulator".into()),
        };
        let root = Path::new("desktop");
        assert!(component.directory(root, "repo", false).unwrap().is_some());
        assert!(component.directory(root, "repo", true).is_err());
        component.mode = "remote".into();
        assert!(component.directory(root, "repo", true).is_err());
        component.local_path = None;
        assert!(component.directory(root, "other", true).is_err());
        assert!(component.directory(root, "repo", true).unwrap().is_none());
    }

    #[test]
    fn packaged_root_supports_portable_dir_and_macos_app_bundle() {
        let base = std::env::temp_dir().join(format!("bbk-upstream-root-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);

        let portable = base.join("portable");
        std::fs::create_dir_all(&portable).unwrap();
        std::fs::write(portable.join("upstreams.toml"), "").unwrap();
        let portable_exe = portable.join("bbk-cappuccino-desktop");
        assert_eq!(packaged_root_from_exe(&portable_exe).unwrap(), portable);

        let contents = base.join("BBK Cappuccino.app/Contents");
        let macos = contents.join("MacOS");
        let resources = contents.join("Resources");
        std::fs::create_dir_all(&macos).unwrap();
        std::fs::create_dir_all(&resources).unwrap();
        std::fs::write(resources.join("upstreams.toml"), "").unwrap();
        let macos_exe = macos.join("bbk-cappuccino-desktop");
        assert_eq!(packaged_root_from_exe(&macos_exe).unwrap(), resources);

        let _ = std::fs::remove_dir_all(&base);
    }
}
