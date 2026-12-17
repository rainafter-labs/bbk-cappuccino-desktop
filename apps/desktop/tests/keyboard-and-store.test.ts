import { describe, expect, it } from 'vitest';
import { resolveKeymap } from '@bbk-cappuccino/device-i518';
import { readGamepadSemanticKeys } from '@/hooks/useGamepadMapping';
import { classifyKeyDown, isEditableElement } from '@/hooks/useKeyboardMapping';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

describe('@bbk-cappuccino/desktop keyboard, gamepad, and Zustand stores', () => {
  it('blocks emulator keys when disabled or focused on editable elements, and handles F / Alt / Escape', () => {
    const inputEl = { tagName: 'input' } as unknown as EventTarget;
    const textAreaEl = { tagName: 'TEXTAREA' } as unknown as EventTarget;
    const editableEl = { tagName: 'div', isContentEditable: true } as unknown as EventTarget;
    const bodyEl = { tagName: 'BODY', isContentEditable: false } as unknown as EventTarget;

    expect(isEditableElement(inputEl)).toBe(true);
    expect(isEditableElement(textAreaEl)).toBe(true);
    expect(isEditableElement(editableEl)).toBe(true);
    expect(isEditableElement(bodyEl)).toBe(false);
    const glassControl = {
      tagName: 'BUTTON',
      closest: (selector: string) => (selector.includes('[role="combobox"]') ? {} : null),
    } as unknown as EventTarget;
    expect(classifyKeyDown({ code: 'ArrowDown' }, true, glassControl)).toEqual({ kind: 'ignore' });
    expect(classifyKeyDown({ code: 'Space' }, true, glassControl)).toEqual({ kind: 'ignore' });

    // 弹窗打开或焦点在输入框内时屏蔽转发
    expect(classifyKeyDown({ code: 'Escape' }, false, bodyEl)).toEqual({ kind: 'ignore' });
    expect(classifyKeyDown({ code: 'KeyF' }, false, bodyEl)).toEqual({ kind: 'ignore' });
    expect(classifyKeyDown({ code: 'Digit5' }, true, inputEl)).toEqual({ kind: 'ignore' });

    // 正常游玩状态：Alt、F、Escape 直接透传 POWER
    expect(classifyKeyDown({ code: 'AltLeft', key: 'Alt' }, true, bodyEl)).toEqual({ kind: 'alt_on' });
    expect(classifyKeyDown({ code: 'KeyF' }, true, bodyEl)).toEqual({ kind: 'toggle_camera' });
    expect(classifyKeyDown({ code: 'Escape' }, true, bodyEl)).toEqual({
      kind: 'emu_key',
      semanticKey: 'POWER',
    });
    expect(classifyKeyDown({ code: 'ArrowUp' }, true, bodyEl)).toEqual({ kind: 'emu_key', semanticKey: 'UP' });
    expect(classifyKeyDown({ code: 'KeyQ', ctrlKey: true }, true, bodyEl)).toEqual({ kind: 'ignore' });
    expect(classifyKeyDown({ code: 'Digit1', repeat: true }, true, bodyEl)).toEqual({ kind: 'ignore' });

    const customMap = resolveKeymap('wasd', { KeyH: 'OK' });
    expect(classifyKeyDown({ code: 'KeyW' }, true, bodyEl, { codeMap: customMap })).toEqual({
      kind: 'emu_key',
      semanticKey: 'UP',
    });
    expect(classifyKeyDown({ code: 'KeyH' }, true, bodyEl, { codeMap: customMap })).toEqual({
      kind: 'emu_key',
      semanticKey: 'OK',
    });
  });

  it('maps standard Gamepad buttons and left-stick/D-pad axes to semantic keys', () => {
    const fakePad = {
      axes: [-0.8, 0.0],
      buttons: Array.from({ length: 16 }, (_, idx) => ({
        pressed: idx === 0 || idx === 12,
        touched: false,
        value: idx === 0 || idx === 12 ? 1 : 0,
      })),
    } as unknown as Gamepad;

    const keys = readGamepadSemanticKeys(fakePad);
    expect(keys.has('LEFT')).toBe(true);
    expect(keys.has('UP')).toBe(true);
    expect(keys.has('OK')).toBe(true);
    expect(keys.has('RSK')).toBe(false);
  });

  it('hydrates and updates studio preferences, legacy desk/classic2d migration, multi-GPU field, and camera presets', () => {
    const store = useAppStore.getState();
    store.hydrate({
      complianceAccepted: true,
      firmwareDir: '/tmp/my-fw',
      variant: 'Black',
      quality: 'classic2d',
      cameraMode: 'classic2d',
      lightingPreset: 'warm',
      studioBackdrop: false,
      gpuPreference: 'pci:0000:01:00.0',
      keymapPreset: 'wasd',
      customKeymap: { KeyH: 'OK' },
      locale: 'en-US',
      masterVolume: 2.5,
      muted: true,
      bootOptions: {
        skipBootAnim: true,
        virtualSim: false,
        enableNet: true,
        sdDir: '/tmp/my-sd',
      },
      powerEnv: {
        batteryPct: 120,
        charger: true,
        headset: true,
      },
    });

    const afterHydrate = useAppStore.getState();
    expect(afterHydrate.hydrated).toBe(true);
    expect(afterHydrate.variant).toBe('Black');
    expect(afterHydrate.quality).toBe('high');
    // 旧版 classic2d / desk 配置迁移后默认落入 3D 高画质与正面可操作的 use 棚拍视角
    expect(afterHydrate.sceneMode).toBe('use');
    expect(afterHydrate.cameraMode).toBe('use');
    expect(afterHydrate.studioBackdrop).toBe(false);
    // 旧配置未携带 showHudHint 时默认开启左下角提示
    expect(afterHydrate.showHudHint).toBe(true);
    expect(afterHydrate.gpuPreference).toBe('pci:0000:01:00.0');
    expect(afterHydrate.keymapPreset).toBe('wasd');
    expect(afterHydrate.masterVolume).toBe(1);
    expect(afterHydrate.firmwareDir).toBe('/tmp/my-fw');
    expect(afterHydrate.bootOptions.sdDir).toBe('/tmp/my-sd');
    expect(afterHydrate.powerEnv).toEqual({ batteryPct: 100, charger: true, headset: true });

    expect(afterHydrate.settingsTab).toBe('peripherals');
    afterHydrate.openSettings('display');
    expect(useAppStore.getState().settingsOpen).toBe(true);
    expect(useAppStore.getState().settingsTab).toBe('display');
    afterHydrate.openSettings('firmware');
    expect(useAppStore.getState().settingsTab).toBe('firmware');
    afterHydrate.setSettingsOpen(false);
    expect(useAppStore.getState().settingsOpen).toBe(false);
    afterHydrate.openSettings();
    expect(useAppStore.getState().settingsOpen).toBe(true);
    expect(useAppStore.getState().settingsTab).toBe('peripherals');
    afterHydrate.setSettingsOpen(false);
    expect(useAppStore.getState().settingsOpen).toBe(false);

    afterHydrate.updatePrefs({ showHudHint: false });
    expect(useAppStore.getState().showHudHint).toBe(false);

    // 切换画质档位自动同步推荐渲染选项
    afterHydrate.updatePrefs({ quality: 'low' });
    expect(useAppStore.getState().quality).toBe('low');
    expect(useAppStore.getState().renderOptions.hdrOffscreen).toBe(false);

    afterHydrate.updatePrefs({ quality: 'high' });
    expect(useAppStore.getState().quality).toBe('high');

    // 预设切换与相机视角同步
    const prevNonce = useAppStore.getState().cameraViewNonce;
    useAppStore.getState().jumpCameraPreset('back');
    expect(useAppStore.getState().sceneMode).toBe('inspect');
    expect(useAppStore.getState().cameraMode).toBe('inspect');
    expect(useAppStore.getState().cameraPreset).toBe('back');
    expect(useAppStore.getState().cameraViewNonce).toBe(prevNonce + 1);

    useAppStore.getState().toggleCameraMode();
    expect(useAppStore.getState().sceneMode).toBe('use');
  });

  it('tracks milestones, device_state, peripherals, storage, and pressed keys in useEmulatorStore', () => {
    const emu = useEmulatorStore.getState();
    emu.resetMilestones();
    emu.pushMilestone('INT_Initialize');
    emu.pushMilestone('INT_Initialize');
    emu.pushMilestone('MMI_task');
    expect(useEmulatorStore.getState().milestones).toEqual(['INT_Initialize', 'MMI_task']);

    emu.setDeviceState(0.75, 0.5, true);
    emu.setPowerEnvState({ batteryPct: 60, charger: true, headset: true });
    emu.setStorageState(true, '/tmp/my-sd', false);
    emu.setCameraActive(true);

    const s = useEmulatorStore.getState();
    expect(s.backlight).toBe(0.75);
    expect(s.batteryPct).toBe(60);
    expect(s.chargerConnected).toBe(true);
    expect(s.headsetConnected).toBe(true);
    expect(s.sdMounted).toBe(true);
    expect(s.sdDir).toBe('/tmp/my-sd');
    expect(s.cameraActive).toBe(true);

    emu.setKeyPressed('OK', true);
    expect(useEmulatorStore.getState().pressedKeys.has('OK')).toBe(true);
    emu.clearPressedKeys();
    expect(useEmulatorStore.getState().pressedKeys.size).toBe(0);
  });
});
