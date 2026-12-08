import { describe, expect, it } from 'vitest';
import { classifyKeyDown, isEditableElement } from '@/hooks/useKeyboardMapping';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

describe('@bbk-cappuccino/desktop keyboard isolation and Zustand stores', () => {
  it('blocks emulator keys when disabled or focused on editable elements, and classifies F / Alt / Escape', () => {
    const inputEl = { tagName: 'input' } as unknown as EventTarget;
    const textAreaEl = { tagName: 'TEXTAREA' } as unknown as EventTarget;
    const editableEl = { tagName: 'div', isContentEditable: true } as unknown as EventTarget;
    const bodyEl = { tagName: 'BODY', isContentEditable: false } as unknown as EventTarget;

    expect(isEditableElement(inputEl)).toBe(true);
    expect(isEditableElement(textAreaEl)).toBe(true);
    expect(isEditableElement(editableEl)).toBe(true);
    expect(isEditableElement(bodyEl)).toBe(false);

    // 弹窗打开（enabled=false）或焦点在输入框内时必须完全屏蔽按键转发
    expect(classifyKeyDown({ code: 'Escape' }, false, bodyEl)).toEqual({ kind: 'ignore' });
    expect(classifyKeyDown({ code: 'KeyF' }, false, bodyEl)).toEqual({ kind: 'ignore' });
    expect(classifyKeyDown({ code: 'Digit5' }, true, inputEl)).toEqual({ kind: 'ignore' });

    // 正常游玩状态：Alt 显示提示标、F 切换镜头、Escape 透传电源键、修饰组合不拦截
    expect(classifyKeyDown({ code: 'AltLeft', key: 'Alt' }, true, bodyEl)).toEqual({ kind: 'alt_on' });
    expect(classifyKeyDown({ code: 'KeyF' }, true, bodyEl)).toEqual({ kind: 'toggle_camera' });
    expect(classifyKeyDown({ code: 'Escape' }, true, bodyEl)).toEqual({ kind: 'emu_key', semanticKey: 'POWER' });
    expect(classifyKeyDown({ code: 'ArrowUp' }, true, bodyEl)).toEqual({ kind: 'emu_key', semanticKey: 'UP' });
    expect(classifyKeyDown({ code: 'KeyQ', ctrlKey: true }, true, bodyEl)).toEqual({ kind: 'ignore' });
    expect(classifyKeyDown({ code: 'Digit1', repeat: true }, true, bodyEl)).toEqual({ kind: 'ignore' });
  });

  it('hydrates and updates useAppStore preferences and camera presets safely', () => {
    const store = useAppStore.getState();
    store.hydrate({
      complianceAccepted: true,
      activeFirmwareId: 'fw-01',
      variant: 'Black',
      quality: 'unknown-tier',
      cameraMode: 'use',
      lightingPreset: 'warm',
      locale: 'en-US',
      masterVolume: 2.5,
      muted: true,
      bootOptions: {
        skipBootAnim: true,
        virtualSim: false,
        enableNet: true,
        sdImg: null,
      },
    });

    const afterHydrate = useAppStore.getState();
    expect(afterHydrate.hydrated).toBe(true);
    expect(afterHydrate.variant).toBe('Black');
    expect(afterHydrate.quality).toBe('high');
    expect(afterHydrate.renderOptions).toEqual({
      hdrOffscreen: true,
      msaa: true,
      gtao: true,
      smaa: true,
      agxOutput: true,
      bloom: true,
      supersample: '1.25x',
    });
    expect(afterHydrate.masterVolume).toBe(1);
    expect(afterHydrate.lightingPreset).toBe('warm');

    // 切换画质预设时同步刷新独立渲染参数，并支持单项覆盖不互相覆盖预设名
    afterHydrate.updatePrefs({ quality: 'low' });
    expect(useAppStore.getState().renderOptions).toEqual({
      hdrOffscreen: false,
      msaa: false,
      gtao: false,
      smaa: false,
      agxOutput: true,
      bloom: false,
      supersample: '1x',
    });
    useAppStore.getState().updatePrefs({
      renderOptions: {
        ...useAppStore.getState().renderOptions,
        msaa: true,
        gtao: true,
        bloom: true,
        supersample: '1.5x',
      },
    });
    expect(useAppStore.getState().quality).toBe('low');
    expect(useAppStore.getState().renderOptions.msaa).toBe(true);
    expect(useAppStore.getState().renderOptions.gtao).toBe(true);
    expect(useAppStore.getState().renderOptions.bloom).toBe(true);
    expect(useAppStore.getState().renderOptions.supersample).toBe('1.5x');

    const prevNonce = afterHydrate.cameraViewNonce;
    afterHydrate.jumpCameraPreset('back');
    expect(useAppStore.getState().cameraMode).toBe('inspect');
    expect(useAppStore.getState().cameraPreset).toBe('back');
    expect(useAppStore.getState().cameraViewNonce).toBe(prevNonce + 1);

    useAppStore.getState().toggleCameraMode();
    expect(useAppStore.getState().cameraMode).toBe('use');
  });

  it('tracks milestones, device_state, and pressed keys in useEmulatorStore', () => {
    const emu = useEmulatorStore.getState();
    emu.resetMilestones();
    emu.pushMilestone('INT_Initialize');
    emu.pushMilestone('INT_Initialize');
    emu.pushMilestone('MMI_task');
    expect(useEmulatorStore.getState().milestones).toEqual(['INT_Initialize', 'MMI_task']);

    emu.setDeviceState(0.75, 0.5, true);
    expect(useEmulatorStore.getState().backlight).toBe(0.75);
    expect(useEmulatorStore.getState().keypadLed).toBe(0.5);
    expect(useEmulatorStore.getState().vibrator).toBe(true);

    emu.setKeyPressed('OK', true);
    expect(useEmulatorStore.getState().pressedKeys.has('OK')).toBe(true);
    emu.clearPressedKeys();
    expect(useEmulatorStore.getState().pressedKeys.size).toBe(0);
  });
});
