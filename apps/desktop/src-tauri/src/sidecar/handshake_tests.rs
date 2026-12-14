use super::*;
use crate::upstream::UpstreamConfig;

#[tokio::test]
async fn retry_timed_out_hello_once() {
    let upstream = UpstreamConfig::load_default().unwrap();
    let mut spec = upstream.launch_spec().unwrap();
    let marker = std::env::temp_dir().join(format!("bbk-cold-start-{}", std::process::id()));
    let _ = std::fs::remove_file(&marker);
    let fixture = upstream.repo_root.join("vendor/emulator/fixtures/v1/hello_ack.bin");
    assert!(fixture.is_file(), "缺少握手金标 {}", fixture.display());
    // Why: macOS 的 python3 可能是开发工具启动器，启动器耗时不应计入测试的首次握手预算。
    let (program, script) = if cfg!(unix) {
        ("/bin/sh", r#"
if [ ! -f "$1" ]; then
    : > "$1"
    exec /bin/sleep 60
fi
/bin/cat "$2" || exit 1
exec /bin/cat >/dev/null
"#)
    } else {
        ("python", r#"
import pathlib, sys, time
marker = pathlib.Path(sys.argv[1])
if not marker.exists():
    marker.touch()
    time.sleep(60)
sys.stdin.buffer.read(1)
sys.stdout.buffer.write(pathlib.Path(sys.argv[2]).read_bytes())
sys.stdout.buffer.flush()
sys.stdin.buffer.read()
"#)
    };
    spec.program = program.into();
    spec.args = vec!["-c".into(), script.into()];
    if cfg!(unix) {
        spec.args.push("bbk-handshake-test".into());
    }
    spec.args.push(marker.to_string_lossy().into_owned());
    spec.args.push(fixture.to_string_lossy().into_owned());
    let supervisor = SidecarSupervisor::new(spec, BridgeHub::new());
    let ack = supervisor.start_with_budgets(Duration::from_secs(2), Some(Duration::from_secs(15))).await;
    let _ = std::fs::remove_file(marker);
    assert_eq!(ack.unwrap().protocol_version, "1.0");
    supervisor.stop().await.unwrap();
}
