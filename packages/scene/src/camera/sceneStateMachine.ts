import type { I518InspectPreset } from '@bbk-cappuccino/device-i518';
import { assign, setup } from 'xstate';
import type { CameraInteractionMode, SceneMode } from '@/types';

export interface SceneMachineContext {
  lastInteractiveMode: 'use' | 'classic2d';
  inspectPreset: I518InspectPreset;
}

export type SceneMachineEvent =
  | { type: 'COMPLETE_ONBOARDING' }
  | { type: 'ENTER_USE' }
  | { type: 'ENTER_INSPECT'; preset?: I518InspectPreset }
  | { type: 'EXIT_INSPECT' }
  | { type: 'TOGGLE_CAMERA' }
  | { type: 'SET_CLASSIC_2D' }
  | { type: 'EXIT_CLASSIC_2D'; target?: 'use' | 'inspect' }
  | { type: 'SYNC_MODE'; mode: SceneMode; preset?: I518InspectPreset };

const INITIAL_CONTEXT: SceneMachineContext = {
  lastInteractiveMode: 'use',
  inspectPreset: 'inspect',
};

/**
 * 高级棚拍场景与机模状态机（XState v5）。
 * // Why: 收口为 `onboarding / use / inspect / classic2d` 四态，默认进入正面可操作棚拍 `use` 视角，
 * // 拖拽进入 `inspect` 360° 自由检视，双击或按 F 一键回正，外设与参数均改由顶部菜单与设置弹窗承担。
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
    SET_CLASSIC_2D: {
      target: '.classic2d',
      actions: assign({ lastInteractiveMode: 'classic2d' }),
    },
    SYNC_MODE: [
      { guard: ({ event }) => event.mode === 'onboarding', target: '.onboarding' },
      {
        guard: ({ event }) => event.mode === 'use',
        target: '.use',
        actions: assign({ lastInteractiveMode: 'use' }),
      },
      {
        guard: ({ event }) => event.mode === 'inspect',
        target: '.inspect',
        actions: assign(({ context, event }) => ({
          inspectPreset: event.preset ?? context.inspectPreset,
        })),
      },
      {
        guard: ({ event }) => event.mode === 'classic2d',
        target: '.classic2d',
        actions: assign({ lastInteractiveMode: 'classic2d' }),
      },
    ],
  },
  states: {
    onboarding: {
      on: {
        COMPLETE_ONBOARDING: [
          {
            guard: ({ context }) => context.lastInteractiveMode === 'classic2d',
            target: 'classic2d',
          },
          { target: 'use' },
        ],
      },
    },
    use: {
      entry: assign({ lastInteractiveMode: 'use' }),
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
    classic2d: {
      entry: assign({ lastInteractiveMode: 'classic2d' }),
      on: {
        EXIT_CLASSIC_2D: [{ guard: ({ event }) => event.target === 'inspect', target: 'inspect' }, { target: 'use' }],
      },
    },
  },
});

/** 从 4 态场景状态映射回持久化的精简相机/交互模式 */
export function sceneModeToPersistedCameraMode(mode: SceneMode): CameraInteractionMode {
  if (mode === 'inspect' || mode === 'classic2d') {
    return mode;
  }
  return 'use';
}
