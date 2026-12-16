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

#[test]
fn release_launch_spec_uses_writable_working_dir_instead_of_packaged_sidecar_root() {
    let base = std::env::temp_dir().join(format!("bbk-release-workdir-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);

    let packaged_root = base.join("appimage-mount/usr/bin");
    let triple = current_target_triple();
    let sidecar_root = packaged_root.join("vendor/emulator/sidecar").join(triple);
    let exe_name = if cfg!(windows) {
        "mtk6235-sidecar.exe"
    } else {
        "mtk6235-sidecar"
    };
    let sidecar_dir = sidecar_root.join(format!("mtk6235-sidecar-0.2.6-{triple}"));
    std::fs::create_dir_all(&sidecar_dir).unwrap();
    std::fs::write(sidecar_dir.join(exe_name), b"").unwrap();
    std::fs::write(
        packaged_root.join("upstreams.toml"),
        "[emulator]\nrepo = \"rainafter-labs/bbk-cappuccino-emulator\"\nprotocol = \"^1.0\"\n\n[blender]\nrepo = \"rainafter-labs/bbk-cappuccino-blender\"\nmanifest = \"^1\"\n",
    )
    .unwrap();
    std::fs::write(
        packaged_root.join("vendor/upstreams.resolved.json"),
        format!(
            r#"{{
  "targetTriple": "{triple}",
  "emulator": {{ "repo": "rainafter-labs/bbk-cappuccino-emulator", "mode": "remote", "version": "0.2.6" }},
  "blender": {{ "repo": "rainafter-labs/bbk-cappuccino-blender", "mode": "remote", "version": "1.0.1" }}
}}"#
        ),
    )
    .unwrap();

    let cfg = UpstreamConfig::load_packaged(&packaged_root).unwrap();
    let app_data_dir = base.join("user-data-dir");
    std::fs::create_dir_all(&app_data_dir).unwrap();

    let spec = cfg.launch_spec_with_data_dir(Some(&app_data_dir)).unwrap();
    assert_eq!(spec.mode, "release");
    assert_eq!(PathBuf::from(&spec.working_dir), app_data_dir);
    assert_ne!(PathBuf::from(&spec.working_dir), sidecar_root);

    let tool_spec = cfg
        .tool_launch_spec_with_data_dir(Some(&app_data_dir))
        .unwrap();
    assert_eq!(tool_spec.mode, "release");
    assert_eq!(PathBuf::from(&tool_spec.working_dir), app_data_dir);

    let fallback_spec = cfg.launch_spec().unwrap();
    assert_eq!(PathBuf::from(&fallback_spec.working_dir), std::env::temp_dir());
    assert_ne!(PathBuf::from(&fallback_spec.working_dir), sidecar_root);

    let _ = std::fs::remove_dir_all(&base);
}

#[cfg(unix)]
#[test]
fn release_working_dir_allows_creating_data_when_sidecar_root_is_read_only() {
    use std::os::unix::fs::PermissionsExt;

    let base = std::env::temp_dir().join(format!("bbk-ro-sidecar-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);

    let packaged_root = base.join("ro-mount/usr/bin");
    let triple = current_target_triple();
    let sidecar_root = packaged_root.join("vendor/emulator/sidecar").join(triple);
    let sidecar_dir = sidecar_root.join("mtk6235-sidecar");
    std::fs::create_dir_all(&sidecar_dir).unwrap();
    let fake_sidecar = sidecar_dir.join("mtk6235-sidecar");
    std::fs::write(
        &fake_sidecar,
        "#!/bin/sh\nmkdir -p data\nprintf 'ok\\n' > data/probe.txt\n",
    )
    .unwrap();
    std::fs::set_permissions(&fake_sidecar, std::fs::Permissions::from_mode(0o755)).unwrap();
    std::fs::write(
        packaged_root.join("upstreams.toml"),
        "[emulator]\nrepo = \"rainafter-labs/bbk-cappuccino-emulator\"\nprotocol = \"^1.0\"\n\n[blender]\nrepo = \"rainafter-labs/bbk-cappuccino-blender\"\nmanifest = \"^1\"\n",
    )
    .unwrap();
    std::fs::write(
        packaged_root.join("vendor/upstreams.resolved.json"),
        format!(
            r#"{{
  "targetTriple": "{triple}",
  "emulator": {{ "repo": "rainafter-labs/bbk-cappuccino-emulator", "mode": "remote", "version": "0.2.6" }},
  "blender": {{ "repo": "rainafter-labs/bbk-cappuccino-blender", "mode": "remote", "version": "1.0.1" }}
}}"#
        ),
    )
    .unwrap();

    // 将 sidecar 根目录与上级目录设为只读，模拟 AppImage 只读挂载
    std::fs::set_permissions(&sidecar_dir, std::fs::Permissions::from_mode(0o555)).unwrap();
    std::fs::set_permissions(&sidecar_root, std::fs::Permissions::from_mode(0o555)).unwrap();

    let cfg = UpstreamConfig::load_packaged(&packaged_root).unwrap();
    let app_data_dir = base.join("writable-data-dir");
    std::fs::create_dir_all(&app_data_dir).unwrap();

    let spec = cfg.launch_spec_with_data_dir(Some(&app_data_dir)).unwrap();
    let status = std::process::Command::new(&spec.program)
        .current_dir(&spec.working_dir)
        .status()
        .unwrap();
    assert!(status.success(), "sidecar running under writable working_dir must succeed");
    assert_eq!(
        std::fs::read_to_string(app_data_dir.join("data/probe.txt")).unwrap(),
        "ok\n"
    );

    let _ = std::fs::set_permissions(&sidecar_root, std::fs::Permissions::from_mode(0o755));
    let _ = std::fs::set_permissions(&sidecar_dir, std::fs::Permissions::from_mode(0o755));
    let _ = std::fs::remove_dir_all(&base);
}
