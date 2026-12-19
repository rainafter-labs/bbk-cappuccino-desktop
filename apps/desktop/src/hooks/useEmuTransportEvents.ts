import { useCallback, type MutableRefObject } from 'react';
import type { WebAudioEngine } from '@bbk-cappuccino/audio';
import type { EmuEvent, EmuFrameEvent, EmuTransport } from '@bbk-cappuccino/emu-client';
import type { WebCameraBridge } from '@/hooks/useCameraBridge';
import { MESSAGES } from '@/i18n';
import { publishEmuFrame } from '@/stores/frameChannel';
import { getResolvedLocaleSnapshot, useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import { saveScreenshotPayload } from '@/utils/screenshot';

export interface UseEmuTransportEventsOptions {
  isTauriEnv: boolean;
  getAudioEngine: () => WebAudioEngine;
  audioEngineRef: MutableRefObject<WebAudioEngine | null>;
  cameraBridge: WebCameraBridge;
}

/**
 * 统一绑定单个 `EmuTransport`（Tauri / Mock）的帧、WebAudio 与控制事件监听，并同步外设、SD 存储及摄像头状态。
 */
export function useEmuTransportEvents({
  isTauriEnv,
  getAudioEngine,
  audioEngineRef,
  cameraBridge,
}: UseEmuTransportEventsOptions) {
  return useCallback(
    (target: EmuTransport, expectedKind: 'tauri' | 'mock') => {
      const isCurrentKind = () => useEmulatorStore.getState().transportMode === expectedKind;
      const markPoweredOff = () => {
        useEmulatorStore.setState({
          sidecarBooted: false,
          sidecarConnected: false,
          cameraActive: false,
          phase: 'idle',
          milestones: [],
          backlight: 1,
          keypadLed: 0,
          vibrator: false,
        });
        cameraBridge.stop();
        audioEngineRef.current?.stopAll();
      };
      let powerEnvSyncedForBoot = false;

      const syncPersistedPowerEnvOnce = () => {
        if (powerEnvSyncedForBoot) return;
        powerEnvSyncedForBoot = true;
        const { powerEnv } = useAppStore.getState();
        // Why: 仅在持久化外设偏离模拟机初始上电态（80% / 未插充电器 / 未插耳机）时主动同步，
        // 既确保用户保存的电量/充电/耳机状态开机自动还原，又避免默认状态下触发多余的“拔出”弹窗。
        const payload: { battery_pct?: number; charger?: boolean; headset?: boolean } = {};
        if (powerEnv.batteryPct !== 80) payload.battery_pct = powerEnv.batteryPct;
        if (powerEnv.charger) payload.charger = true;
        if (powerEnv.headset) payload.headset = true;
        if (Object.keys(payload).length > 0) {
          void target.setPowerEnv(payload).catch(() => {});
        }
      };

      const unsubFrame = target.onFrame((frame: EmuFrameEvent) => {
        if (!isCurrentKind()) return;
        // Why: 高频 LCD 帧经由零 React 重渲染总线直通 Three.js 纹理控制器，仅在启动阶段切换一次 phase。
        publishEmuFrame(frame);
        const cur = useEmulatorStore.getState();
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
        const t = MESSAGES[getResolvedLocaleSnapshot()];

        if (ev.type === 'hello_ack') {
          cur.setSidecarConnected(true);
          cur.setCrashDetail(null);
          cur.setLastError(null);
          cur.appendLog(`hello_ack: protocol=${ev.data.protocol_version}, pkg=${ev.data.package_version}`);
        } else if (ev.type === 'ready') {
          powerEnvSyncedForBoot = false;
          cur.setSidecarBooted(true);
          // Why: READY 和 LCD 帧经不同 IPC 通道投递，首帧先到时应保留运行状态。
          if (cur.phase !== 'running' && cur.phase !== 'paused') cur.setPhase('booting');
          cur.setStorageState(ev.data.sd_mounted, null, false);
          cur.appendLog(`ready: ${ev.data.width}x${ev.data.height}, symbols=${ev.data.symbols_count}`);
          if (expectedKind === 'mock') {
            syncPersistedPowerEnvOnce();
          }
        } else if (ev.type === 'milestone') {
          cur.pushMilestone(ev.data.name);
          cur.appendLog(`milestone: ${ev.data.name}`);
          if (ev.data.name === 'DRV_POWEROFF' && cur.sidecarBooted) {
            // Why: 固件断电后旧机器仍拒绝再次 BOOT。立即恢复开机入口，由主管进程串行完成刷盘退出与下次启动。
            markPoweredOff();
            void target.shutdown().catch((err) => cur.appendLog(`Stop after power off failed: ${String(err)}`));
          } else if (ev.data.name === 'EntryIdleScreen' || ev.data.name === 'EntryScrnSimErrorScreen') {
            syncPersistedPowerEnvOnce();
          }
        } else if (ev.type === 'device_state') {
          cur.setDeviceState(ev.data.backlight, ev.data.keypad_led, ev.data.vibrator);
        } else if (ev.type === 'storage') {
          const reportedDir = ev.data.sd_dir ?? ev.data.pending_sd_dir ?? null;
          cur.setStorageState(ev.data.sd_mounted, reportedDir, ev.data.requires_reset);
          cur.appendLog(`storage: mounted=${String(ev.data.sd_mounted)} dir=${reportedDir ?? 'none'}`);
          if (ev.data.requires_reset) {
            app.showToast(t.sdResetToast, 'info');
          }
        } else if (ev.type === 'camera_request') {
          cur.setCameraActive(ev.data.active);
          cur.appendLog(`camera_request: active=${String(ev.data.active)} (${ev.data.w}x${ev.data.h})`);
          cameraBridge.handleRequest(target, ev.data);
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
          cameraBridge.stop();
          cur.setPhase('crashed');
          cur.setCrashDetail([ev.data.message, ev.data.detail].filter(Boolean).join('\n'));
          cur.setLastError(ev.data.message);
          cur.appendLog(`fatal(${ev.data.code}): ${ev.data.message}`);
          audioEngineRef.current?.stopAll();
        } else if (ev.type === 'shutdown_ack') {
          // Why: 固件关机时已清理状态，迟到的确认不能将下一次连接重置到空闲态。
          if (cur.sidecarBooted || cur.sidecarConnected) markPoweredOff();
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
        cameraBridge.stop();
      };
    },
    [getAudioEngine, audioEngineRef, isTauriEnv, cameraBridge],
  );
}
