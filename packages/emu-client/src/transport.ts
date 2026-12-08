import type {
  AudioRoute,
  BootPayload,
  CameraRequestPayload,
  DeviceStatePayload,
  ErrorPayload,
  FatalPayload,
  HelloAckPayload,
  LogPayload,
  MilestonePayload,
  PingPongPayload,
  PowerEnvPayload,
  ReadyPayload,
  RunControlPayload,
  SdPayload,
  ShutdownAckPayload,
  StatsPayload,
  StoragePayload,
} from '@bbk-cappuccino/protocol';

export interface EmuFrameEvent {
  width: number;
  height: number;
  roiX: number;
  roiY: number;
  fmt: number;
  pixels: Uint8Array;
  receivedAtMs: number;
}

export type EmuEvent =
  | { type: 'hello_ack'; data: HelloAckPayload }
  | { type: 'ready'; data: ReadyPayload }
  | { type: 'stats'; data: StatsPayload }
  | { type: 'log'; data: LogPayload }
  | { type: 'error'; data: ErrorPayload }
  | { type: 'fatal'; data: FatalPayload }
  | { type: 'milestone'; data: MilestonePayload }
  | { type: 'camera_request'; data: CameraRequestPayload }
  | { type: 'storage'; data: StoragePayload }
  | { type: 'device_state'; data: DeviceStateEventData }
  | { type: 'screenshot_data'; data: { width: number; height: number; fmt: number; data: Uint8Array } }
  | { type: 'pong'; data: PingPongPayload }
  | { type: 'shutdown_ack'; data: ShutdownAckPayload };

export type DeviceStateEventData = DeviceStatePayload;

export type EmuAudioCommand =
  | { type: 'audio_has'; id: string }
  | { type: 'audio_load'; id: string; fmt: number; audioBytes: Uint8Array }
  | { type: 'audio_play'; ch: number; id: string; volume: number; loops: number; offsetMs: number }
  | { type: 'audio_pause'; ch: number }
  | { type: 'audio_resume'; ch: number }
  | { type: 'audio_stop'; ch: number }
  | { type: 'audio_volume'; ch: number; volume: number }
  | { type: 'audio_route'; route: AudioRoute };

export interface EmuTransport {
  readonly kind: 'mock' | 'tauri';
  connect(): Promise<HelloAckPayload>;
  boot(params: BootPayload): Promise<void>;
  sendKey(code: string, down: boolean): Promise<void>;
  releaseAllKeys(): Promise<void>;
  runControl(op: RunControlPayload): Promise<void>;
  setPowerEnv(env: PowerEnvPayload): Promise<void>;
  setSd(params: SdPayload): Promise<void>;
  requestScreenshot(format?: 'png' | 'rgb24'): Promise<void>;
  sendCameraFrame(width: number, height: number, rgb24: Uint8Array): Promise<void>;
  replyAudioHas(id: string, has: boolean): Promise<void>;
  ping(ts?: number): Promise<void>;
  shutdown(): Promise<void>;
  onFrame(cb: (frame: EmuFrameEvent) => void): () => void;
  onEvent(cb: (ev: EmuEvent) => void): () => void;
  onAudio(cb: (cmd: EmuAudioCommand) => void): () => void;
}
