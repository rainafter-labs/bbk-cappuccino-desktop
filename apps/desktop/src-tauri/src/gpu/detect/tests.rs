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
fn readable_vendor_paths(root: &Path) -> Vec<PathBuf> {
    // Why: 虚拟显示设备可能存在 cardN 节点，却没有可读取的 PCI 厂商信息。
    std::fs::read_dir(root)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter(|entry| entry.file_name().to_str().is_some_and(is_drm_card_dir))
        .map(|entry| entry.path().join("device/vendor"))
        .filter(|path| std::fs::read_to_string(path).is_ok())
        .collect()
}

#[cfg(target_os = "linux")]
#[test]
fn enumerates_synthetic_sysfs_drm_cards() {
    let tmp = std::env::temp_dir().join(format!("bbk_drm_test_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).unwrap();
    assert!(readable_vendor_paths(&tmp).is_empty());
    assert!(enumerate_linux_drm_from_root(&tmp, false).is_empty());

    std::fs::create_dir_all(tmp.join("card0/device")).unwrap();
    assert!(readable_vendor_paths(&tmp).is_empty());
    assert!(enumerate_linux_drm_from_root(&tmp, false).is_empty());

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

    assert_eq!(readable_vendor_paths(&tmp).len(), 2);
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
    let vendors = readable_vendor_paths(drm_root);
    if vendors.is_empty() {
        eprintln!("No readable DRM vendor files under {}", drm_root.display());
        return;
    }

    let host_adapters = enumerate_gpu_adapters();
    assert!(
        !host_adapters.is_empty(),
        "No adapters enumerated despite readable DRM vendor files: {vendors:?}"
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
