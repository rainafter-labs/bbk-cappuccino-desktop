//! 固件目录离线校验模块。

pub mod probe;

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use specta::Type;

pub use probe::FirmwareProber;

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
    pub factory_config_dir: Option<String>,
    pub milestones: HashMap<String, Option<String>>,
}
