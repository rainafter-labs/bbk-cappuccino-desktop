import { useEffect, useMemo } from 'react';
import type { EmuTransport } from '@bbk-cappuccino/emu-client';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { BootPreferencesState } from '@/types';
import { roundNumber } from '@/utils/timing';

const POWER_HOLD_MS = 2000;

type BootFirmware = (dir: string | undefined, options: BootPreferencesState) => Promise<void>;

function canHoldToBoot() {
  const emu = useEmulatorStore.getState();
  const app = useAppStore.getState();
  return (
    emu.transportMode === 'tauri' && !emu.sidecarBooted && emu.phase === 'idle' && app.hydrated && !app.settingsOpen
  );
}

export function createEmuInput(transport: EmuTransport, unlockAudio: () => void, bootFirmwareDir: BootFirmware) {
  let pendingKeyTs: number | null = null;
  let powerTimer: ReturnType<typeof setTimeout> | undefined;

  const handleBootActiveFirmware = async () => {
    const app = useAppStore.getState();
    const emu = useEmulatorStore.getState();
    if (emu.transportMode === 'mock') {
      await bootFirmwareDir(undefined, app.bootOptions);
      return;
    }
    if (!app.hydrated || emu.phase === 'connecting' || emu.phase === 'booting') return;
    if (!app.complianceAccepted || !app.firmwareDir) {
      app.openSettings('firmware');
      return;
    }
    await bootFirmwareDir(app.firmwareDir, app.bootOptions);
  };

  const cancelPowerHold = () => {
    clearTimeout(powerTimer);
    powerTimer = undefined;
  };

  const handleKeyInteraction = (key: string, down: boolean) => {
    const emu = useEmulatorStore.getState();
    const wasPressed = emu.pressedKeys.has(key);
    if (down) unlockAudio();
    emu.setKeyPressed(key, down);

    // Why: 开机手势的抬键可能晚于新会话的 READY，不能将它送进刚启动的固件。
    if (key === 'POWER' && powerTimer !== undefined) {
      if (!down) cancelPowerHold();
      return;
    }
    if (transport.kind === 'tauri' && !emu.sidecarBooted) {
      if (key === 'POWER' && down && !wasPressed && canHoldToBoot()) {
        powerTimer = setTimeout(() => {
          if (canHoldToBoot() && useEmulatorStore.getState().pressedKeys.has('POWER')) {
            void handleBootActiveFirmware();
          }
        }, POWER_HOLD_MS);
      }
      return;
    }

    if (down) pendingKeyTs = performance.now();
    void transport.sendKey(key, down).catch((err) => {
      emu.appendLog(`sendKey(${key}) err: ${String(err)}`);
    });
  };

  const releaseAllPressedKeys = () => {
    cancelPowerHold();
    const emu = useEmulatorStore.getState();
    emu.clearPressedKeys();
    if (transport.kind === 'mock' || emu.sidecarBooted) void transport.releaseAllKeys().catch(() => {});
  };

  const handleFrameRendered = (renderedAtMs: number) => {
    if (pendingKeyTs !== null) {
      useEmulatorStore.getState().setKeyLatencyMs(roundNumber(renderedAtMs - pendingKeyTs));
      pendingKeyTs = null;
    }
  };

  return {
    handleBootActiveFirmware,
    handleKeyInteraction,
    releaseAllPressedKeys,
    handleFrameRendered,
    cancelPowerHold,
  };
}

export function useEmuInput(transport: EmuTransport, unlockAudio: () => void, bootFirmwareDir: BootFirmware) {
  const input = useMemo(
    () => createEmuInput(transport, unlockAudio, bootFirmwareDir),
    [transport, unlockAudio, bootFirmwareDir],
  );
  useEffect(() => input.cancelPowerHold, [input]);
  return input;
}
