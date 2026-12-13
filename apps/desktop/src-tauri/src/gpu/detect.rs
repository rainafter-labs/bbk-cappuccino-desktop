//! 跨平台显卡适配器枚举与集成/独立显卡分类逻辑。

use std::path::{Path, PathBuf};
use std::process::Command;

use crate::gpu::{GpuAdapterDto, GpuKind};

fn vendor_name_from_id(vendor_id: &str) -> &'static str {
    match vendor_id.to_ascii_lowercase().as_str() {
        "0x8086" | "8086" => "Intel",
        "0x10de" | "10de" => "NVIDIA",
        "0x1002" | "1002" => "AMD",
        "0x15ad" | "15ad" => "VMware",
        "0x1af4" | "1af4" => "VirtIO",
        "0x1234" | "1234" => "QEMU",
        "0x80ee" | "80ee" => "VirtualBox",
        _ => "Unknown",
    }
}

/// 根据厂商 ID、PCI 设备类型、名称与引导 VGA 标志判断显卡类型（集显 / 独显 / 虚拟）
pub fn classify_gpu_kind(
    vendor_id: &str,
    pci_class: Option<&str>,
    pci_slot: Option<&str>,
    name: &str,
    boot_vga: bool,
) -> GpuKind {
    let vid = vendor_id.to_ascii_lowercase();
    let lower_name = name.to_ascii_lowercase();
    if matches!(
        vid.as_str(),
        "0x15ad" | "15ad" | "0x1af4" | "1af4" | "0x1234" | "1234" | "0x80ee" | "80ee"
    ) || lower_name.contains("llvmpipe")
        || lower_name.contains("vmware")
        || lower_name.contains("virtual")
    {
        return GpuKind::Virtual;
    }

    if let Some(cls) = pci_class {
        let norm = cls.trim().trim_start_matches("0x");
        // Why: PCI class 0x030200 为 3D controller，在双显卡本机拓扑中固定对应无输出直连的独立 GPU。
        if norm.starts_with("302") || norm.starts_with("0302") {
            return GpuKind::Discrete;
        }
    }

    if vid == "0x10de" || vid == "10de" {
        return GpuKind::Discrete;
    }

    if vid == "0x8086" || vid == "8086" {
        if let Some(slot) = pci_slot {
            if slot.starts_with("0000:00:02.") {
                return GpuKind::Integrated;
            }
        }
        if lower_name.contains("uhd")
            || lower_name.contains("hd graphics")
            || lower_name.contains("iris")
        {
            return GpuKind::Integrated;
        }
        if lower_name.contains("arc") {
            return GpuKind::Discrete;
        }
        return if boot_vga {
            GpuKind::Integrated
        } else {
            GpuKind::Discrete
        };
    }

    if vid == "0x1002" || vid == "1002" {
        if lower_name.contains("radeon graphics")
            || (boot_vga
                && (lower_name.contains("vega")
                    || lower_name.contains("cezanne")
                    || lower_name.contains("renoir")))
        {
            return GpuKind::Integrated;
        }
        return GpuKind::Discrete;
    }

    GpuKind::Unknown
}

/// 解析 `lspci -D -s <slot>` 输出为可读显卡名称
pub fn parse_lspci_gpu_name(line: &str) -> Option<String> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return None;
    }
    let after_slot = trimmed.split_once(": ")?.1.trim();
    let without_rev = match after_slot.rsplit_once(" (rev ") {
        Some((head, tail)) if tail.ends_with(')') => head.trim(),
        _ => after_slot,
    };
    let clean = without_rev
        .replace(" Corporation ", " ")
        .replace(" Inc. ", " ")
        .trim()
        .to_string();
    if clean.is_empty() {
        None
    } else {
        Some(clean)
    }
}

#[cfg(target_os = "linux")]
fn is_drm_card_dir(name: &str) -> bool {
    if let Some(rest) = name.strip_prefix("card") {
        !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit())
    } else {
        false
    }
}

#[cfg(target_os = "linux")]
fn parse_uevent_field(raw: &str, key: &str) -> Option<String> {
    for line in raw.lines() {
        if let Some((k, v)) = line.split_once('=') {
            if k.trim() == key {
                let val = v.trim();
                if !val.is_empty() {
                    return Some(val.to_string());
                }
            }
        }
    }
    None
}

#[cfg(target_os = "linux")]
fn query_lspci_name(slot: &str) -> Option<String> {
    let output = Command::new("lspci").args(["-D", "-s", slot]).output().ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout.lines().next().and_then(parse_lspci_gpu_name)
}

#[cfg(target_os = "linux")]
pub fn enumerate_linux_drm_from_root(drm_root: &Path, resolve_pci_names: bool) -> Vec<GpuAdapterDto> {
    let Ok(entries) = std::fs::read_dir(drm_root) else {
        return Vec::new();
    };

    let mut cards: Vec<PathBuf> = entries
        .filter_map(|e| e.ok())
        .filter(|e| {
            e.file_name()
                .to_str()
                .map(is_drm_card_dir)
                .unwrap_or(false)
        })
        .map(|e| e.path())
        .collect();
    cards.sort();

    let mut adapters = Vec::new();
    let mut seen_ids = std::collections::HashSet::new();

    for card in cards {
        let dev = card.join("device");
        let Ok(vendor_raw) = std::fs::read_to_string(dev.join("vendor")) else {
            continue;
        };
        let vendor_id = vendor_raw.trim().to_ascii_lowercase();
        let device_id = std::fs::read_to_string(dev.join("device"))
            .map(|s| s.trim().to_ascii_lowercase())
            .unwrap_or_default();
        let uevent = std::fs::read_to_string(dev.join("uevent")).unwrap_or_default();
        let pci_slot = parse_uevent_field(&uevent, "PCI_SLOT_NAME");
        let driver = parse_uevent_field(&uevent, "DRIVER");
        let pci_class = parse_uevent_field(&uevent, "PCI_CLASS");
        let boot_vga = std::fs::read_to_string(dev.join("boot_vga"))
            .map(|s| s.trim() == "1")
            .unwrap_or(false);

        let card_name = card
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("card")
            .to_string();
        let id = match &pci_slot {
            Some(slot) => format!("pci:{slot}"),
            None => format!("drm:{card_name}"),
        };
        if !seen_ids.insert(id.clone()) {
            continue;
        }

        let vendor = vendor_name_from_id(&vendor_id).to_string();
        let friendly_name = pci_slot
            .as_deref()
            .filter(|_| resolve_pci_names)
            .and_then(query_lspci_name)
            .unwrap_or_else(|| format!("{vendor} GPU ({vendor_id}:{device_id})"));

        let kind = classify_gpu_kind(
            &vendor_id,
            pci_class.as_deref(),
            pci_slot.as_deref(),
            &friendly_name,
            boot_vga,
        );

        adapters.push(GpuAdapterDto {
            id,
            name: friendly_name,
            vendor,
            vendor_id,
            device_id,
            pci_slot,
            driver,
            kind,
            is_default: boot_vga,
        });
    }

    if adapters.len() == 1 && !adapters[0].is_default {
        adapters[0].is_default = true;
    }
    adapters
}

/// 枚举当前宿主系统上的显卡适配器列表
pub fn enumerate_gpu_adapters() -> Vec<GpuAdapterDto> {
    #[cfg(target_os = "linux")]
    {
        enumerate_linux_drm_from_root(Path::new("/sys/class/drm"), true)
    }
    #[cfg(target_os = "windows")]
    {
        enumerate_windows_adapters()
    }
    #[cfg(target_os = "macos")]
    {
        enumerate_macos_adapters()
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        Vec::new()
    }
}

#[cfg(target_os = "windows")]
fn enumerate_windows_adapters() -> Vec<GpuAdapterDto> {
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterCompatibility,PNPDeviceID | ConvertTo-Json -Compress",
        ])
        .output();
    let Ok(out) = output else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    let parsed: serde_json::Value = match serde_json::from_slice(&out.stdout) {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };
    let rows = match parsed {
        serde_json::Value::Array(arr) => arr,
        obj @ serde_json::Value::Object(_) => vec![obj],
        _ => Vec::new(),
    };
    rows.into_iter()
        .enumerate()
        .filter_map(|(idx, item)| {
            let name = item.get("Name")?.as_str()?.trim().to_string();
            let compat = item
                .get("AdapterCompatibility")
                .and_then(|v| v.as_str())
                .unwrap_or("Unknown")
                .to_string();
            let pnp = item
                .get("PNPDeviceID")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let vid = if pnp.contains("10DE") {
                "0x10de"
            } else if pnp.contains("8086") {
                "0x8086"
            } else if pnp.contains("1002") {
                "0x1002"
            } else {
                ""
            };
            let kind = classify_gpu_kind(vid, None, None, &name, idx == 0);
            Some(GpuAdapterDto {
                id: format!("win:{idx}:{pnp}"),
                name,
                vendor: if vid.is_empty() {
                    compat
                } else {
                    vendor_name_from_id(vid).to_string()
                },
                vendor_id: vid.to_string(),
                device_id: String::new(),
                pci_slot: None,
                driver: None,
                kind,
                is_default: idx == 0,
            })
        })
        .collect()
}

#[cfg(target_os = "macos")]
fn enumerate_macos_adapters() -> Vec<GpuAdapterDto> {
    let output = Command::new("system_profiler")
        .args(["SPDisplaysDataType", "-json"])
        .output();
    let Ok(out) = output else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    let parsed: serde_json::Value = match serde_json::from_slice(&out.stdout) {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };
    let Some(items) = parsed.get("SPDisplaysDataType").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    items
        .iter()
        .enumerate()
        .filter_map(|(idx, item)| {
            let name = item
                .get("sppci_model")
                .and_then(|v| v.as_str())
                .unwrap_or("macOS GPU")
                .to_string();
            let vendor_raw = item
                .get("spdisplays_vendor")
                .and_then(|v| v.as_str())
                .unwrap_or("Apple")
                .to_string();
            let lower = format!("{name} {vendor_raw}").to_ascii_lowercase();
            let kind = if lower.contains("radeon pro") || lower.contains("nvidia") {
                GpuKind::Discrete
            } else {
                GpuKind::Integrated
            };
            Some(GpuAdapterDto {
                id: format!("macos:{idx}:{name}"),
                name,
                vendor: vendor_raw,
                vendor_id: String::new(),
                device_id: String::new(),
                pci_slot: None,
                driver: Some("metal".to_string()),
                kind,
                is_default: idx == 0,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_lspci_and_classifies_intel_plus_nvidia_adapters() {
        assert_eq!(
            parse_lspci_gpu_name(
                "0000:00:02.0 VGA compatible controller: Intel Corporation CoffeeLake-H GT2 [UHD Graphics 630]"
            )
            .as_deref(),
            Some("Intel CoffeeLake-H GT2 [UHD Graphics 630]")
        );
        assert_eq!(
            parse_lspci_gpu_name(
                "0000:01:00.0 3D controller: NVIDIA Corporation GP107M [GeForce GTX 1050 Ti Mobile] (rev a1)"
            )
            .as_deref(),
            Some("NVIDIA GP107M [GeForce GTX 1050 Ti Mobile]")
        );

        assert_eq!(
            classify_gpu_kind(
                "0x8086",
                Some("30000"),
                Some("0000:00:02.0"),
                "Intel CoffeeLake-H GT2 [UHD Graphics 630]",
                true,
            ),
            GpuKind::Integrated
        );
        assert_eq!(
            classify_gpu_kind(
                "0x10de",
                Some("30200"),
                Some("0000:01:00.0"),
                "NVIDIA GP107M [GeForce GTX 1050 Ti Mobile]",
                false,
            ),
            GpuKind::Discrete
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn enumerates_synthetic_sysfs_drm_cards() {
        let tmp = std::env::temp_dir().join(format!("bbk_drm_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        let c1 = tmp.join("card1/device");
        let c2 = tmp.join("card2/device");
        let conn = tmp.join("card2-DP-1");
        std::fs::create_dir_all(&c1).unwrap();
        std::fs::create_dir_all(&c2).unwrap();
        std::fs::create_dir_all(&conn).unwrap();

        std::fs::write(c1.join("vendor"), "0x10de\n").unwrap();
        std::fs::write(c1.join("device"), "0x1c8c\n").unwrap();
        std::fs::write(
            c1.join("uevent"),
            "DRIVER=nvidia\nPCI_CLASS=30200\nPCI_SLOT_NAME=0000:01:00.0\n",
        )
        .unwrap();

        std::fs::write(c2.join("vendor"), "0x8086\n").unwrap();
        std::fs::write(c2.join("device"), "0x3e9b\n").unwrap();
        std::fs::write(c2.join("boot_vga"), "1\n").unwrap();
        std::fs::write(
            c2.join("uevent"),
            "DRIVER=i915\nPCI_CLASS=30000\nPCI_SLOT_NAME=0000:00:02.0\n",
        )
        .unwrap();

        let list = enumerate_linux_drm_from_root(&tmp, false);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].id, "pci:0000:01:00.0");
        assert_eq!(list[0].kind, GpuKind::Discrete);
        assert!(!list[0].is_default);
        assert_eq!(list[1].id, "pci:0000:00:02.0");
        assert_eq!(list[1].kind, GpuKind::Integrated);
        assert!(list[1].is_default);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn probes_live_host_drm_adapters_read_only() {
        let drm_root = Path::new("/sys/class/drm");
        // Why: 容器和无 GPU 的 CI runner 可能只有空的 DRM sysfs 目录，纯软件枚举由合成 sysfs 测试覆盖。
        let has_host_cards = std::fs::read_dir(drm_root)
            .ok()
            .into_iter()
            .flatten()
            .filter_map(Result::ok)
            .any(|entry| {
                entry
                    .file_name()
                    .to_str()
                    .map(is_drm_card_dir)
                    .unwrap_or(false)
            });
        if !has_host_cards {
            return;
        }

        let host_adapters = enumerate_gpu_adapters();
        assert!(
            !host_adapters.is_empty(),
            "DRM card devices are present but no adapters were enumerated"
        );
        for adapter in &host_adapters {
            assert!(!adapter.id.is_empty());
            assert!(!adapter.name.is_empty());
            let planned = crate::gpu::plan_gpu_env_for_adapter(
                adapter,
                Path::new("/usr/share/glvnd/egl_vendor.d/10_nvidia.json").is_file(),
                Path::new("/usr/share/glvnd/egl_vendor.d/50_mesa.json").is_file(),
                Path::new("/usr/share/vulkan/icd.d/nvidia_icd.json").is_file(),
            );
            if adapter.driver.as_deref() == Some("nvidia") {
                assert_eq!(
                    planned.get("__NV_PRIME_RENDER_OFFLOAD").map(String::as_str),
                    Some("1")
                );
                assert!(!planned.contains_key("DRI_PRIME"));
            } else if adapter.pci_slot.is_some() {
                assert!(planned.contains_key("DRI_PRIME"));
                assert!(!planned.contains_key("__NV_PRIME_RENDER_OFFLOAD"));
            }
        }
    }
}
