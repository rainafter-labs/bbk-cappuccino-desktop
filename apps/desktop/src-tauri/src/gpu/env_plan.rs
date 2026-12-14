//! GPU 环境变量注入规划与 WebGL `powerPreference` 映射逻辑。

use std::collections::BTreeMap;

use crate::gpu::{GpuAdapterDto, GpuKind};

#[cfg(target_os = "linux")]
const NVIDIA_EGL_VENDOR_PATH: &str = "/usr/share/glvnd/egl_vendor.d/10_nvidia.json";
#[cfg(target_os = "linux")]
const MESA_EGL_VENDOR_PATH: &str = "/usr/share/glvnd/egl_vendor.d/50_mesa.json";

#[cfg(target_os = "linux")]
fn build_egl_vendor_filenames(
    primary_exists: bool,
    primary_path: &str,
    fallback_exists: bool,
    fallback_path: &str,
) -> Option<String> {
    if !primary_exists {
        return None;
    }
    // Why: 在双显卡 Wayland/X11 会话中，WebKitGTK 的 DMABUF 渲染器会为合成器主显卡（常见为核显）创建 GBM EGL Display。
    // 若 `__EGL_VENDOR_LIBRARY_FILENAMES` 只保留单一厂商 JSON，GLVND 无法回退到合成器对应驱动，
    // `WebKitWebProcess` 会立即报 `Could not create GBM EGL display: EGL_SUCCESS. Aborting...` 崩溃；
    // 按“首选驱动:回退驱动”顺序拼接可兼顾 WebGL 选卡与 GBM 合成。
    if fallback_exists {
        Some(format!("{primary_path}:{fallback_path}"))
    } else {
        Some(primary_path.to_string())
    }
}

/// 根据选定适配器规划待注入进程环境的键值对（纯函数，便于单测验证 NVIDIA 与 Mesa 规则）
pub fn plan_gpu_env_for_adapter(
    adapter: &GpuAdapterDto,
    nvidia_egl_exists: bool,
    mesa_egl_exists: bool,
    nvidia_vk_exists: bool,
) -> BTreeMap<String, String> {
    #[cfg_attr(not(any(target_os = "linux", target_os = "windows")), allow(unused_mut))]
    let mut env = BTreeMap::new();
    let is_nvidia = adapter.driver.as_deref() == Some("nvidia")
        || (adapter.driver.as_deref() != Some("nouveau")
            && adapter.vendor_id.eq_ignore_ascii_case("0x10de"));

    #[cfg(target_os = "linux")]
    {
        if is_nvidia {
            env.insert("__NV_PRIME_RENDER_OFFLOAD".to_string(), "1".to_string());
            env.insert(
                "__NV_PRIME_RENDER_OFFLOAD_PROVIDER".to_string(),
                "NVIDIA-G0".to_string(),
            );
            env.insert("__GLX_VENDOR_LIBRARY_NAME".to_string(), "nvidia".to_string());
            if let Some(egl_vendors) = build_egl_vendor_filenames(
                nvidia_egl_exists,
                NVIDIA_EGL_VENDOR_PATH,
                mesa_egl_exists,
                MESA_EGL_VENDOR_PATH,
            ) {
                env.insert("__EGL_VENDOR_LIBRARY_FILENAMES".to_string(), egl_vendors);
            }
            if nvidia_vk_exists {
                let icd = "/usr/share/vulkan/icd.d/nvidia_icd.json".to_string();
                env.insert("VK_ICD_FILENAMES".to_string(), icd.clone());
                env.insert("VK_DRIVER_FILES".to_string(), icd);
            }
        } else {
            if let Some(slot) = &adapter.pci_slot {
                let dri_id = format!("pci-{}", slot.replace([':', '.'], "_"));
                env.insert("DRI_PRIME".to_string(), dri_id);
            }
            if let Some(egl_vendors) = build_egl_vendor_filenames(
                mesa_egl_exists,
                MESA_EGL_VENDOR_PATH,
                nvidia_egl_exists,
                NVIDIA_EGL_VENDOR_PATH,
            ) {
                env.insert("__EGL_VENDOR_LIBRARY_FILENAMES".to_string(), egl_vendors);
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        let _ = (nvidia_egl_exists, mesa_egl_exists, nvidia_vk_exists, is_nvidia);
        let flag = match adapter.kind {
            GpuKind::Integrated => "--force-low-power-gpu",
            GpuKind::Discrete => "--force-high-performance-gpu",
            _ => "",
        };
        if !flag.is_empty() {
            env.insert(
                "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS".to_string(),
                flag.to_string(),
            );
        }
    }

    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        let _ = (nvidia_egl_exists, mesa_egl_exists, nvidia_vk_exists, is_nvidia);
    }

    env
}

/// 将选定显卡映射为 Three.js WebGL `powerPreference`
pub fn resolve_webgl_power_preference(adapter: Option<&GpuAdapterDto>) -> String {
    match adapter.map(|a| a.kind) {
        Some(GpuKind::Integrated) => "low-power".to_string(),
        Some(GpuKind::Discrete) => "high-performance".to_string(),
        _ => "default".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plans_isolated_env_for_nvidia_and_mesa_without_cross_pollution() {
        let nvidia = GpuAdapterDto {
            id: "pci:0000:01:00.0".to_string(),
            name: "NVIDIA GeForce GTX 1050 Ti Mobile".to_string(),
            vendor: "NVIDIA".to_string(),
            vendor_id: "0x10de".to_string(),
            device_id: "0x1c8c".to_string(),
            pci_slot: Some("0000:01:00.0".to_string()),
            driver: Some("nvidia".to_string()),
            kind: GpuKind::Discrete,
            is_default: false,
        };
        let intel = GpuAdapterDto {
            id: "pci:0000:00:02.0".to_string(),
            name: "Intel UHD Graphics 630".to_string(),
            vendor: "Intel".to_string(),
            vendor_id: "0x8086".to_string(),
            device_id: "0x3e9b".to_string(),
            pci_slot: Some("0000:00:02.0".to_string()),
            driver: Some("i915".to_string()),
            kind: GpuKind::Integrated,
            is_default: true,
        };

        #[cfg(target_os = "linux")]
        {
            let nv_env = plan_gpu_env_for_adapter(&nvidia, true, true, true);
            assert_eq!(nv_env.get("__NV_PRIME_RENDER_OFFLOAD").map(String::as_str), Some("1"));
            assert_eq!(nv_env.get("__GLX_VENDOR_LIBRARY_NAME").map(String::as_str), Some("nvidia"));
            assert_eq!(
                nv_env.get("__EGL_VENDOR_LIBRARY_FILENAMES").map(String::as_str),
                Some("/usr/share/glvnd/egl_vendor.d/10_nvidia.json:/usr/share/glvnd/egl_vendor.d/50_mesa.json")
            );
            assert!(!nv_env.contains_key("DRI_PRIME"));

            let nv_only_env = plan_gpu_env_for_adapter(&nvidia, true, false, true);
            assert_eq!(
                nv_only_env.get("__EGL_VENDOR_LIBRARY_FILENAMES").map(String::as_str),
                Some("/usr/share/glvnd/egl_vendor.d/10_nvidia.json")
            );

            let igpu_env = plan_gpu_env_for_adapter(&intel, true, true, true);
            assert_eq!(igpu_env.get("DRI_PRIME").map(String::as_str), Some("pci-0000_00_02_0"));
            assert_eq!(
                igpu_env.get("__EGL_VENDOR_LIBRARY_FILENAMES").map(String::as_str),
                Some("/usr/share/glvnd/egl_vendor.d/50_mesa.json:/usr/share/glvnd/egl_vendor.d/10_nvidia.json")
            );
            assert!(!igpu_env.contains_key("__NV_PRIME_RENDER_OFFLOAD"));

            let igpu_only_env = plan_gpu_env_for_adapter(&intel, false, true, false);
            assert_eq!(
                igpu_only_env.get("__EGL_VENDOR_LIBRARY_FILENAMES").map(String::as_str),
                Some("/usr/share/glvnd/egl_vendor.d/50_mesa.json")
            );

            let nouveau = GpuAdapterDto {
                driver: Some("nouveau".to_string()),
                ..nvidia.clone()
            };
            let nouveau_env = plan_gpu_env_for_adapter(&nouveau, true, true, true);
            assert_eq!(nouveau_env.get("DRI_PRIME").map(String::as_str), Some("pci-0000_01_00_0"));
            assert_eq!(
                nouveau_env.get("__EGL_VENDOR_LIBRARY_FILENAMES").map(String::as_str),
                Some("/usr/share/glvnd/egl_vendor.d/50_mesa.json:/usr/share/glvnd/egl_vendor.d/10_nvidia.json")
            );
            assert!(!nouveau_env.contains_key("__NV_PRIME_RENDER_OFFLOAD"));
        }

        assert_eq!(resolve_webgl_power_preference(Some(&nvidia)), "high-performance");
        assert_eq!(resolve_webgl_power_preference(Some(&intel)), "low-power");
        assert_eq!(resolve_webgl_power_preference(None), "default");
    }
}
