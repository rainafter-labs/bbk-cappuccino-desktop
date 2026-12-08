#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(all(feature = "runtime-cef", not(feature = "runtime-wry")))]
compile_error!(
    "CEF runtime requires the tauri 3.0.0-alpha + tauri-runtime-cef build profile; evaluate P0 wry benchmark first."
);

#[cfg(feature = "runtime-wry")]
fn main() {
    // Why: 必须在调用 `tauri::Builder::default()` 初始化 WebKitGTK/WebView2 前读取显卡偏好并写入环境变量。
    let applied_gpu = bbk_cappuccino_desktop::gpu::init_gpu_environment_before_webview();
    bbk_cappuccino_desktop::runtime::run_app(tauri::Builder::default(), applied_gpu);
}
