//! 固件校验、安全导入与档案保险库模块。

pub mod vault;
pub mod zip_extract;

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use specta::Type;

pub use vault::FirmwareVault;

/// 单个固件镜像文件的校验摘要
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FirmwareImageDigestDto {
    pub name: String,
    pub bytes: u64,
    pub sha256: String,
}

/// 固件 `.sym` 符号表文件的校验摘要
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FirmwareSymbolsDigestDto {
    pub name: String,
    pub bytes: u64,
    pub sha256: String,
    pub count: u32,
}

/// 调用 `firmware probe --json` 返回的结构化探测结果
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FirmwareProbeResultDto {
    pub firmware_dir: String,
    pub secondary_rom_offset: String,
    pub ram_size: u64,
    pub demand_paging_size: u64,
    pub rom: FirmwareImageDigestDto,
    pub secondary_rom: FirmwareImageDigestDto,
    pub demand_paging_rom0: FirmwareImageDigestDto,
    pub symbols: FirmwareSymbolsDigestDto,
    pub factory_archive: Option<String>,
    pub milestones: HashMap<String, Option<String>>,
}

/// 固件档案来源类型（目录原位引用 / ZIP 归档托管解压）
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FirmwareSourceKind {
    Directory,
    Zip,
}

/// 持久化在固件保险库中的已验证固件档案
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FirmwareProfileDto {
    pub id: String,
    pub label: String,
    pub firmware_dir: String,
    pub source_kind: FirmwareSourceKind,
    pub fingerprint_sha256: String,
    pub symbols_count: u32,
    pub factory_archive: Option<String>,
    pub imported_at_ms: u64,
    pub valid_on_disk: bool,
}
