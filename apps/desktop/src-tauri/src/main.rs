#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(all(feature = "runtime-cef", not(feature = "runtime-wry")))]
compile_error!(
    "CEF runtime requires the tauri 3.0.0-alpha + tauri-runtime-cef build profile; evaluate P0 wry benchmark first."
);

#[cfg(feature = "runtime-wry")]
fn main() {
    bbk_cappuccino_desktop::runtime::run_app(tauri::Builder::default());
}
