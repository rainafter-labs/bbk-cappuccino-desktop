import type { I518InspectPreset } from '@bbk-cappuccino/device-i518';
import { assign, setup } from 'xstate';
import type { CameraInteractionMode, SceneMode } from '@/types';

export interface SceneMachineContext {
  inspectPreset: I518InspectPreset;
}

export type SceneMachineEvent =
  | { type: 'COMPLETE_ONBOARDING' }
  | { type: 'ENTER_USE' }
  | { type: 'ENTER_INSPECT'; preset?: I518InspectPreset }
  | { type: 'EXIT_INSPECT' }
  | { type: 'TOGGLE_CAMERA' }
  | { type: 'SYNC_MODE'; mode: SceneMode; preset?: I518InspectPreset };

const INITIAL_CONTEXT: SceneMachineContext = {
  inspectPreset: 'inspect',
};

/**
 * 高级棚拍场景与机模状态机（XState v5）。
 * // Why: 收口为 `onboarding / use / inspect` 三态，默认进入正面可操作棚拍 `use` 视角，
 * // 拖拽进入 `inspect` 360° 自由检视，双击或按 F 一键回正。
 */
export const sceneStateMachine = setup({
  types: {
    context: {} as SceneMachineContext,
    events: {} as SceneMachineEvent,
  },
}).createMachine({
  id: 'bbkStudioScene',
  initial: 'use',
  context: INITIAL_CONTEXT,
  on: {
    SYNC_MODE: [
      { guard: ({ event }) => event.mode === 'onboarding', target: '.onboarding' },
      { guard: ({ event }) => event.mode === 'use', target: '.use' },
      {
        guard: ({ event }) => event.mode === 'inspect',
        target: '.inspect',
        actions: assign(({ context, event }) => ({
          inspectPreset: event.preset ?? context.inspectPreset,
        })),
      },
    ],
  },
  states: {
    onboarding: {
      on: {
        COMPLETE_ONBOARDING: { target: 'use' },
      },
    },
    use: {
      on: {
        TOGGLE_CAMERA: { target: 'inspect', actions: assign({ inspectPreset: 'inspect' }) },
        ENTER_INSPECT: {
          target: 'inspect',
          actions: assign(({ context, event }) => ({
            inspectPreset: event.preset ?? context.inspectPreset,
          })),
        },
      },
    },
    inspect: {
      on: {
        ENTER_USE: { target: 'use' },
        EXIT_INSPECT: { target: 'use' },
        TOGGLE_CAMERA: { target: 'use' },
        ENTER_INSPECT: {
          target: 'inspect',
          actions: assign(({ context, event }) => ({
            inspectPreset: event.preset ?? context.inspectPreset,
          })),
        },
      },
    },
  },
});

/** 从 3 态场景状态映射回持久化的相机交互模式 */
export function sceneModeToPersistedCameraMode(mode: SceneMode): CameraInteractionMode {
  return mode === 'inspect' ? 'inspect' : 'use';
}
