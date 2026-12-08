import { useEffect, useRef } from 'react';
import type { I518SemanticKey } from '@bbk-cappuccino/device-i518';

export interface UseGamepadMappingOptions {
  enabled: boolean;
  onKeyInteraction: (semanticKey: string, down: boolean) => void;
}

const AXIS_DEADZONE = 0.45;

/** 将标准 Gamepad 对象抽取为当前激活的 BBK i518 语义键集合（纯函数） */
export function readGamepadSemanticKeys(pad: Gamepad): Set<I518SemanticKey> {
  const pressed = new Set<I518SemanticKey>();
  const btn = (idx: number) => Boolean(pad.buttons[idx]?.pressed);

  const axX = pad.axes[0] ?? 0;
  const axY = pad.axes[1] ?? 0;
  if (btn(12) || axY < -AXIS_DEADZONE) pressed.add('UP');
  if (btn(13) || axY > AXIS_DEADZONE) pressed.add('DOWN');
  if (btn(14) || axX < -AXIS_DEADZONE) pressed.add('LEFT');
  if (btn(15) || axX > AXIS_DEADZONE) pressed.add('RIGHT');

  if (btn(0)) pressed.add('OK');
  if (btn(1)) pressed.add('RSK');
  if (btn(2)) pressed.add('LSK');
  if (btn(3)) pressed.add('SEND');
  if (btn(4)) pressed.add('STAR');
  if (btn(5)) pressed.add('HASH');
  if (btn(9) || btn(8)) pressed.add('POWER');
  return pressed;
}

/**
 * 标准游戏手柄即插即用输入桥接。
 * // Why: 仅在浏览器检测到真实连接手柄时按需激活 `requestAnimationFrame` 轮询；无手柄连接时零轮询、零电池唤醒。
 */
export function useGamepadMapping({ enabled, onKeyInteraction }: UseGamepadMappingOptions): void {
  const pressedRef = useRef<Set<I518SemanticKey>>(new Set());

  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return;
    }
    let rafId: number | null = null;
    let disposed = false;

    const releaseHeldGamepadKeys = () => {
      for (const k of pressedRef.current) {
        onKeyInteraction(k, false);
      }
      pressedRef.current.clear();
    };

    const hasAnyConnectedGamepad = () => {
      try {
        return Array.from(navigator.getGamepads()).some((p) => Boolean(p && p.connected));
      } catch {
        return false;
      }
    };

    const tick = () => {
      if (disposed || !enabled) return;
      const pads = navigator.getGamepads();
      const next = new Set<I518SemanticKey>();
      let connectedCount = 0;

      for (const pad of pads) {
        if (!pad || !pad.connected) continue;
        connectedCount++;
        for (const k of readGamepadSemanticKeys(pad)) {
          next.add(k);
        }
      }

      for (const k of next) {
        if (!pressedRef.current.has(k)) {
          onKeyInteraction(k, true);
        }
      }
      for (const prev of pressedRef.current) {
        if (!next.has(prev)) {
          onKeyInteraction(prev, false);
        }
      }
      pressedRef.current = next;

      if (connectedCount > 0) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    const startPollingIfNeeded = () => {
      if (disposed || !enabled || rafId !== null) return;
      if (hasAnyConnectedGamepad()) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onConnected = () => startPollingIfNeeded();
    const onDisconnected = () => {
      if (!hasAnyConnectedGamepad()) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        releaseHeldGamepadKeys();
      }
    };

    if (!enabled) {
      releaseHeldGamepadKeys();
    } else {
      startPollingIfNeeded();
    }

    window.addEventListener('gamepadconnected', onConnected);
    window.addEventListener('gamepaddisconnected', onDisconnected);
    return () => {
      disposed = true;
      window.removeEventListener('gamepadconnected', onConnected);
      window.removeEventListener('gamepaddisconnected', onDisconnected);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      releaseHeldGamepadKeys();
    };
  }, [enabled, onKeyInteraction]);
}
