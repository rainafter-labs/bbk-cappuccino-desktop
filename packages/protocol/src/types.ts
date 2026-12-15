import type { MsgKindValue } from '@/constants';

export class ProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProtocolError';
  }
}

export interface RawFrame {
  kind: MsgKindValue;
  seq: number;
  payload: Uint8Array;
}

export interface HelloPayload {
  min_version: string;
  max_version: string;
  client?: string;
  capabilities?: string[];
}

export interface BootPayload {
  firmware_dir?: string;
  config_path?: string;
  no_config?: boolean;
  nand_img?: string;
  factory_archive?: string;
  factory_config_dir?: string;
  sd_img?: string;
  sd_dir?: string;
  sd_pack?: string;
  no_sd?: boolean;
  virtual_sim?: boolean;
  enable_net?: boolean;
  https_proxy?: boolean;
  skip_boot_anim?: boolean;
  trace_mmio?: boolean;
  slice_size?: number;
  audio_sink?: 'protocol' | 'pygame' | 'none';
  camera_mode?: 'external' | 'host' | 'synthetic' | 'none';
  camera_device?: string;
  soundfont?: string;
}

export interface KeyPayload {
  code: string;
  down: boolean;
}

export type EmptyPayload = Record<string, never>;

export interface RunControlPayload {
  op: 'pause' | 'resume' | 'reset' | 'speed';
  cold?: boolean;
  speed?: number;
}

export interface SdPayload {
  op: 'insert' | 'eject';
  dir?: string;
  image?: string;
}

export interface PowerEnvPayload {
  battery_pct?: number;
  charger?: boolean;
  headset?: boolean;
}

export interface ScreenshotReqPayload {
  format?: 'png' | 'rgb24';
}

export interface AudioHasReplyPayload {
  id: string;
  has: boolean;
}

export interface PingPongPayload {
  ts?: number;
}

export interface HelloAckPayload {
  protocol_version: string;
  package_version: string;
  capabilities: string[];
}

export interface ReadyPayload {
  firmware_dir: string;
  symbols_count: number;
  width: number;
  height: number;
  sd_mounted: boolean;
  audio_sink: string;
  camera_mode: string;
}

export interface StatsPayload {
  speed: number;
  fps: number;
  tdma_ticks: number;
  total_steps: number;
  frame_count: number;
  paused: boolean;
}

export interface LogPayload {
  level: string;
  tag?: string;
  message: string;
}

export interface ErrorPayload {
  code: string;
  message: string;
  ref_seq?: number;
  fatal: boolean;
}

export interface FatalPayload {
  code: string;
  message: string;
  detail?: string;
}

export interface MilestonePayload {
  name: string;
  addr: number;
}

export interface CameraRequestPayload {
  active: boolean;
  w: number;
  h: number;
}

export interface StoragePayload {
  sd_mounted: boolean;
  sd_image: string | null;
  pending_sd_image: string | null;
  sd_dir?: string | null;
  pending_sd_dir?: string | null;
  requires_reset: boolean;
}

export interface DeviceStatePayload {
  backlight: number;
  backlight_level: number;
  keypad_led: number;
  vibrator: boolean;
}

export interface ShutdownAckPayload {
  flushed: boolean;
}

export interface AudioHasPayload {
  id: string;
}

export interface AudioPlayPayload {
  ch: number;
  id: string;
  volume: number;
  loops: number;
  offset_ms: number;
}

export interface AudioChannelPayload {
  ch: number;
}

export interface AudioVolumePayload {
  ch: number;
  volume: number;
}

export type AudioRoute = 'speaker' | 'earpiece' | 'headset';

export interface AudioRoutePayload {
  route: AudioRoute;
}

export interface FramePayload {
  width: number;
  height: number;
  roi_x: number;
  roi_y: number;
  fmt: number;
  pixels: Uint8Array;
}

export interface CameraFramePayload {
  width: number;
  height: number;
  fmt: number;
  rgb24: Uint8Array;
}

export interface AudioLoadPayload {
  audio_id: string;
  fmt: number;
  audio_bytes: Uint8Array;
}

export interface ScreenshotPayload {
  width: number;
  height: number;
  fmt: number;
  data: Uint8Array;
}
