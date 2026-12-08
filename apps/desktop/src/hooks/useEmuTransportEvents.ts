import { useCallback, type MutableRefObject } from 'react';
import type { WebAudioEngine } from '@bbk-cappuccino/audio';
import type { EmuEvent, EmuFrameEvent, EmuTransport } from '@bbk-cappuccino/emu-client';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import { saveScreenshotPayload } from '@/utils/screenshot';

export interface UseEmuTransportEventsOptions {
  isTauriEnv: boolean;
  getAudioEngine: () => WebAudioEngine;
  audioEngineRef: MutableRefObject<WebAudioEngine | null>;
}

/**
 * 统一绑定单个 `EmuTransport`（Tauri / Mock）的帧、WebAudio 与控制事件监听，并同步外设、SD 存储及摄像头状态。
 */
export function useEmuTransportEvents({ isTauriEnv, getAudioEngine, audioEngineRef }: UseEmuTransportEventsOptions) {
  return useCallback(
    (target: EmuTransport, expectedKind: 'tauri' | 'mock') => {
      const isCurrentKind = () => useEmulatorStore.getState().transportMode === expectedKind;

      const unsubFrame = target.onFrame((frame: EmuFrameEvent) => {
        if (!isCurrentKind()) return;
        const cur = useEmulatorStore.getState();
        cur.setLatestFrame(frame);
        if (cur.phase === 'booting' || cur.phase === 'connecting') {
          cur.setPhase('running');
        }
      });

      const unsubAudio = target.onAudio((cmd) => {
        if (!isCurrentKind()) return;
        void getAudioEngine().handleCommand(cmd, (id, has) => target.replyAudioHas(id, has));
      });

      const unsubEvent = target.onEvent((ev: EmuEvent) => {
        if (!isCurrentKind()) return;
        const cur = useEmulatorStore.getState();
        const app = useAppStore.getState();
        const t = MESSAGES[app.locale];

        if (ev.type === 'hello_ack') {
          cur.setSidecarConnected(true);
          cur.setCrashDetail(null);
          cur.setLastError(null);
          cur.appendLog(`hello_ack: protocol=${ev.data.protocol_version}, pkg=${ev.data.package_version}`);
        } else if (ev.type === 'ready') {
          cur.setSidecarBooted(true);
          cur.setPhase('running');
          cur.setStorageState(ev.data.sd_mounted, null, false);
          cur.appendLog(`ready: ${ev.data.width}x${ev.data.height}, symbols=${ev.data.symbols_count}`);
        } else if (ev.type === 'milestone') {
          cur.pushMilestone(ev.data.name);
          cur.appendLog(`milestone: ${ev.data.name}`);
        } else if (ev.type === 'device_state') {
          cur.setDeviceState(ev.data.backlight, ev.data.keypad_led, ev.data.vibrator);
        } else if (ev.type === 'storage') {
          cur.setStorageState(ev.data.sd_mounted, ev.data.sd_image, ev.data.requires_reset);
          cur.appendLog(`storage: mounted=${String(ev.data.sd_mounted)} image=${ev.data.sd_image ?? 'none'}`);
          if (ev.data.requires_reset) {
            app.showToast(
              app.locale === 'zh-CN'
                ? '虚拟 SD 卡变更将在下次冷重启后生效'
                : 'Virtual SD card change takes effect after cold reset',
              'info',
            );
          }
        } else if (ev.type === 'camera_request') {
          cur.setCameraActive(ev.data.active);
          cur.appendLog(`camera_request: active=${String(ev.data.active)} (${ev.data.w}x${ev.data.h})`);
        } else if (ev.type === 'stats') {
          cur.setStatsText(
            `speed=${ev.data.speed.toFixed(2)}x fps=${ev.data.fps.toFixed(1)} frames=${ev.data.frame_count}`,
          );
          if (ev.data.paused && cur.phase === 'running') {
            cur.setPhase('paused');
          } else if (!ev.data.paused && cur.phase === 'paused') {
            cur.setPhase('running');
          }
        } else if (ev.type === 'error') {
          cur.appendLog(`error(${ev.data.code}): ${ev.data.message}`);
          if (ev.data.code === 'boot_failed') {
            cur.setPhase('error');
            cur.setLastError(ev.data.message);
          }
        } else if (ev.type === 'fatal') {
          cur.setSidecarBooted(false);
          cur.setSidecarConnected(false);
          cur.setCameraActive(false);
          cur.setPhase('crashed');
          cur.setCrashDetail(ev.data.detail ?? ev.data.message);
          cur.setLastError(ev.data.message);
          cur.appendLog(`fatal(${ev.data.code}): ${ev.data.message}`);
          audioEngineRef.current?.stopAll();
        } else if (ev.type === 'shutdown_ack') {
          cur.setSidecarBooted(false);
          cur.setSidecarConnected(false);
          cur.setCameraActive(false);
          cur.setPhase('idle');
          cur.resetMilestones();
          cur.setDeviceState(1, 0, false);
          audioEngineRef.current?.stopAll();
          cur.appendLog(`shutdown_ack: flushed=${String(ev.data.flushed)}`);
        } else if (ev.type === 'screenshot_data') {
          void saveScreenshotPayload(
            isTauriEnv,
            ev.data,
            () => app.showToast(t.screenshotSaved, 'ok'),
            (errMsg) => app.showToast(`${t.screenshotFailed}: ${errMsg}`, 'danger'),
          );
        }
      });

      return () => {
        unsubFrame();
        unsubAudio();
        unsubEvent();
      };
    },
    [getAudioEngine, audioEngineRef, isTauriEnv],
  );
}
