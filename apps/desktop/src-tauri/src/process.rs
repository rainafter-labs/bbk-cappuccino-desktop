//! 跨平台子进程辅助函数（统一处理 Windows 下隐藏控制台黑窗）。

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// 为 `std::process::Command` 屏蔽 Windows 控制台窗口。
pub fn hide_console_window_std(cmd: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Why: Release 版桌面端采用 `windows_subsystem = "windows"`，直接拉起控制台子进程
        // （如 PowerShell）会闪现黑色终端窗口，统一通过 `CREATE_NO_WINDOW` 屏蔽。
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// 为 `tokio::process::Command` 屏蔽 Windows 控制台窗口。
pub fn hide_console_window_tokio(
    cmd: &mut tokio::process::Command,
) -> &mut tokio::process::Command {
    #[cfg(windows)]
    {
        // Why: Sidecar 与离线工具均以控制台子系统构建，设置 `CREATE_NO_WINDOW` 避免
        // GUI 桌面端拉起子进程时弹出空白控制台黑窗。
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}
