/** Tauri 运行时与 sidecar 启动信息（由 Rust `get_runtime_info` 返回） */
export interface RuntimeInfo {
  runtime: string;
  targetTriple: string;
  launch: {
    mode: string;
    program: string;
    args: string[];
    workingDir: string;
    protocolConstraint: string;
    emulatorVersion: string;
    blenderVersion: string;
    blenderManifestConstraint: string;
    defaultFirmwareAvailable: boolean;
    defaultEmulatorToml: string | null;
  };
  sidecarRunning: boolean;
  autoBench: boolean;
}

/** 前端传输通道模式 */
export type TransportMode = 'mock' | 'tauri';
