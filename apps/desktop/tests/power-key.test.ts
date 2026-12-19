import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type EmuEvent, TauriTransport } from '@bbk-cappuccino/emu-client';
import { WebCameraBridge } from '@/hooks/useCameraBridge';
import { createEmuInput } from '@/hooks/useEmuInput';
import { useEmuTransportEvents } from '@/hooks/useEmuTransportEvents';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

function setup() {
  const transport = new TauriTransport();
  const sendKey = vi.spyOn(transport, 'sendKey').mockResolvedValue();
  const shutdown = vi.spyOn(transport, 'shutdown').mockResolvedValue();
  const boot = vi.fn<Parameters<typeof createEmuInput>[2]>(async () => {
    useEmulatorStore.getState().setPhase('connecting');
  });
  const input = createEmuInput(transport, vi.fn<() => void>(), boot);
  return { ...input, key: input.handleKeyInteraction, transport, sendKey, shutdown, boot };
}

function bindEvents(transport: TauriTransport) {
  let dispatch: (event: EmuEvent) => void;
  vi.spyOn(transport, 'onEvent').mockImplementation((listener) => {
    dispatch = listener;
    return () => {};
  });
  let bind: ReturnType<typeof useEmuTransportEvents>;
  function Harness() {
    bind = useEmuTransportEvents({
      isTauriEnv: true,
      getAudioEngine: () => {
        throw new Error('电源事件不应初始化音频引擎');
      },
      audioEngineRef: { current: null },
      cameraBridge: new WebCameraBridge(),
    });
    return null;
  }
  renderToStaticMarkup(createElement(Harness));
  const dispose = bind!(transport, 'tauri');
  return { dispatch: dispatch!, dispose };
}

describe('挂机键长按开机', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useAppStore.setState({
      hydrated: true,
      complianceAccepted: true,
      firmwareDir: '/firmware',
      settingsOpen: false,
    });
    useEmulatorStore.setState({ ...useEmulatorStore.getInitialState(), transportMode: 'tauri' });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useAppStore.setState(useAppStore.getInitialState());
    useEmulatorStore.setState(useEmulatorStore.getInitialState());
  });

  it('运行中由固件处理关机，松开后重新按满两秒仅启动一次，抬键不进入新会话', () => {
    const { transport, sendKey, shutdown, boot, key } = setup();
    const { dispatch, dispose } = bindEvents(transport);
    useEmulatorStore.setState({ sidecarBooted: true, sidecarConnected: true, phase: 'running' });
    key('POWER', true);
    vi.advanceTimersByTime(3000);
    expect(sendKey).toHaveBeenCalledWith('POWER', true);
    expect(boot).not.toHaveBeenCalled();
    dispatch({ type: 'milestone', data: { name: 'DRV_POWEROFF', addr: 0 } });
    expect(shutdown).toHaveBeenCalledTimes(1);
    expect(useEmulatorStore.getState()).toMatchObject({ phase: 'idle', sidecarBooted: false, sidecarConnected: false });
    vi.advanceTimersByTime(3000);
    expect(boot).not.toHaveBeenCalled();
    key('POWER', false);
    key('POWER', true);
    vi.advanceTimersByTime(1999);
    expect(boot).not.toHaveBeenCalled();
    key('POWER', true);
    vi.advanceTimersByTime(1);
    expect(boot).toHaveBeenCalledWith('/firmware', useAppStore.getState().bootOptions);
    dispatch({ type: 'shutdown_ack', data: { flushed: true } });
    expect(useEmulatorStore.getState().phase).toBe('connecting');
    useEmulatorStore.setState({ sidecarBooted: true, sidecarConnected: true, phase: 'running' });
    vi.advanceTimersByTime(4000);
    key('POWER', false);
    expect(boot).toHaveBeenCalledTimes(1);
    expect(sendKey).toHaveBeenCalledTimes(1);
    key('POWER', true);
    key('POWER', false);
    expect(sendKey.mock.calls.slice(1)).toEqual([
      ['POWER', true],
      ['POWER', false],
    ]);
    dispose();
  });

  it('短按、其他按键、失焦和卸载均不会开机，下一次按下重新计时', () => {
    const { key, releaseAllPressedKeys, cancelPowerHold, boot, sendKey } = setup();
    key('SEND', true);
    vi.advanceTimersByTime(3000);
    key('SEND', false);
    key('POWER', true);
    vi.advanceTimersByTime(1999);
    key('POWER', false);
    key('POWER', true);
    vi.advanceTimersByTime(1500);
    releaseAllPressedKeys();
    key('POWER', true);
    vi.advanceTimersByTime(1500);
    cancelPowerHold();
    vi.advanceTimersByTime(3000);
    expect(boot).not.toHaveBeenCalled();
    expect(sendKey).not.toHaveBeenCalled();
  });

  it('设置未加载时按下，即使随后加载成功也不补发开机', () => {
    const { key, boot } = setup();
    useAppStore.setState({ hydrated: false });
    key('POWER', true);
    useAppStore.setState({ hydrated: true });
    vi.advanceTimersByTime(2000);
    expect(boot).not.toHaveBeenCalled();
    expect(useAppStore.getState().settingsOpen).toBe(false);
  });

  it.each([{ complianceAccepted: false }, { firmwareDir: null }])('到时重新检查许可和固件目录 %o', (prefs) => {
    const { key, boot } = setup();
    key('POWER', true);
    useAppStore.setState(prefs);
    vi.advanceTimersByTime(2000);
    expect(boot).not.toHaveBeenCalled();
    expect(useAppStore.getState()).toMatchObject({ settingsOpen: true, settingsTab: 'firmware' });
  });

  it('计时期间从工具栏开机，避免重复启动', () => {
    const { key, boot, handleBootActiveFirmware } = setup();
    key('POWER', true);
    vi.advanceTimersByTime(1000);
    void handleBootActiveFirmware();
    vi.advanceTimersByTime(2000);
    expect(boot).toHaveBeenCalledTimes(1);
  });
});
