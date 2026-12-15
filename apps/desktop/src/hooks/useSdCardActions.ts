import { useCallback } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type { EmuTransport } from '@bbk-cappuccino/emu-client';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

export interface UseSdCardActionsOptions {
  isTauriEnv: boolean;
  transport: EmuTransport;
}

/** 封装 SD 文件夹选择、挂载/弹出与清除交互，供会话编排层复用。 */
export function useSdCardActions({ isTauriEnv, transport }: UseSdCardActionsOptions) {
  const handlePickSdDir = useCallback(async () => {
    if (!isTauriEnv) {
      const app = useAppStore.getState();
      app.updatePrefs({ bootOptions: { ...app.bootOptions, sdDir: 'mock-sd-folder' } }, true);
      void transport.setSd({ op: 'insert', dir: 'mock-sd-folder' });
      return;
    }
    const selected = await openDialog({
      directory: true,
      multiple: false,
    });
    if (typeof selected === 'string' && selected) {
      const app = useAppStore.getState();
      app.updatePrefs({ bootOptions: { ...app.bootOptions, sdDir: selected } }, true);
      const emu = useEmulatorStore.getState();
      if (emu.sidecarBooted) {
        void transport
          .setSd({ op: 'insert', dir: selected })
          .catch((err) => emu.appendLog(`setSd failed: ${String(err)}`));
      }
    }
  }, [isTauriEnv, transport]);

  const handleToggleSd = useCallback(() => {
    const emu = useEmulatorStore.getState();
    const app = useAppStore.getState();
    if (emu.sdMounted) {
      if (emu.sidecarBooted || transport.kind === 'mock') {
        void transport.setSd({ op: 'eject' }).catch((err) => emu.appendLog(`setSd failed: ${String(err)}`));
      }
      return;
    }
    const targetDir = app.bootOptions.sdDir;
    if (!targetDir) {
      void handlePickSdDir();
      return;
    }
    if (emu.sidecarBooted || transport.kind === 'mock') {
      void transport
        .setSd({ op: 'insert', dir: targetDir })
        .catch((err) => emu.appendLog(`setSd failed: ${String(err)}`));
    }
  }, [transport, handlePickSdDir]);

  const handleClearSdDir = useCallback(() => {
    const app = useAppStore.getState();
    const emu = useEmulatorStore.getState();
    app.updatePrefs({ bootOptions: { ...app.bootOptions, sdDir: null } }, true);
    if (emu.sdMounted && (emu.sidecarBooted || transport.kind === 'mock')) {
      void transport.setSd({ op: 'eject' }).catch((err) => emu.appendLog(`setSd failed: ${String(err)}`));
    }
  }, [transport]);

  return {
    handlePickSdDir,
    handleToggleSd,
    handleClearSdDir,
  };
}
