use std::path::{Path, PathBuf};

use bbk_protocol::parse_version;
use serde::{Deserialize, Serialize};
use specta::Type;
use thiserror::Error;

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
    version: String,
    protocol: String,
}

#[derive(Debug, Deserialize)]
struct BlenderUpstreamToml {
    repo: String,
    version: String,
    manifest: String,
}

#[derive(Debug, Deserialize, Default)]
struct UpstreamsLocalToml {
    emulator: Option<LocalPathToml>,
    blender: Option<LocalPathToml>,
}

#[derive(Debug, Deserialize)]
struct LocalPathToml {
    path: Option<String>,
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

fn resolve_uv_binary() -> String {
    if let Ok(home) = std::env::var("HOME") {
        let local_uv = PathBuf::from(home).join(".local/bin/uv");
        if local_uv.is_file() {
            return local_uv.to_string_lossy().into_owned();
        }
    }
    "uv".to_string()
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

impl UpstreamConfig {
    pub fn load_default() -> Result<Self, UpstreamError> {
        let root = find_repo_root()?;
        Self::load_from_repo_root(&root)
    }

    pub fn load_from_repo_root(repo_root: &Path) -> Result<Self, UpstreamError> {
        let up_path = repo_root.join("upstreams.toml");
        if !up_path.is_file() {
            return Err(UpstreamError::NotFound);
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

        // Why: CI 与正式发布严禁强绑定开发机本地路径，仅当 gitignored 的 upstreams.local.toml 存在时才启用本地源码联调模式。
        let local_path = repo_root.join("upstreams.local.toml");
        let local: UpstreamsLocalToml = if local_path.is_file() {
            toml::from_str(&std::fs::read_to_string(&local_path)?)?
        } else {
            UpstreamsLocalToml::default()
        };

        let local_emulator_dir = local
            .emulator
            .and_then(|e| e.path)
            .map(|p| repo_root.join(p));
        let local_blender_dir = local
            .blender
            .and_then(|b| b.path)
            .map(|p| repo_root.join(p));

        Ok(Self {
            repo_root: repo_root.to_path_buf(),
            emulator_repo: parsed.emulator.repo,
            emulator_version: parsed.emulator.version,
            protocol_constraint: parsed.emulator.protocol,
            blender_repo: parsed.blender.repo,
            blender_version: parsed.blender.version,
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
            let uv = resolve_uv_binary();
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
        let program = if direct.is_file() {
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
