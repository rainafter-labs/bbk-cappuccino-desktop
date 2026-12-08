import type { I518InspectPreset } from '@bbk-cappuccino/device-i518';
import { assign, setup } from 'xstate';
import type { AcrylicPanelTab, CameraInteractionMode, Form2DSection, SceneMode } from '@/types';

export interface SceneMachineContext {
  lastInteractiveMode: 'desk' | 'use' | 'classic2d';
  activePanelTab: AcrylicPanelTab;
  activeFormSection: Form2DSection;
  inspectPreset: I518InspectPreset;
  formReturnMode: SceneMode;
}

export type SceneMachineEvent =
  | { type: 'COMPLETE_ONBOARDING' }
  | { type: 'PICK_UP_PHONE' }
  | { type: 'PUT_DOWN_PHONE' }
  | { type: 'ENTER_INSPECT'; preset?: I518InspectPreset }
  | { type: 'EXIT_INSPECT' }
  | { type: 'TOGGLE_CAMERA' }
  | { type: 'OPEN_PANEL'; tab?: AcrylicPanelTab }
  | { type: 'CLOSE_PANEL' }
  | { type: 'SELECT_PANEL_TAB'; tab: AcrylicPanelTab }
  | { type: 'OPEN_FORM2D'; section: Form2DSection }
  | { type: 'CLOSE_FORM2D' }
  | { type: 'SET_CLASSIC_2D' }
  | { type: 'EXIT_CLASSIC_2D'; target?: 'desk' | 'use' }
  | { type: 'SYNC_MODE'; mode: SceneMode; preset?: I518InspectPreset };

const INITIAL_CONTEXT: SceneMachineContext = {
  lastInteractiveMode: 'desk',
  activePanelTab: 'run',
  activeFormSection: 'settings',
  inspectPreset: 'inspect',
  formReturnMode: 'panel',
};

/**
 * 2009 书桌与手机全场景状态机（XState v5）。
 * // Why: 使用 XState 明确建模 `onboarding / desk / use / inspect / panel / form2d / classic2d` 七态切换，
 * // 确保进入/退出检视、立牌、2D 表单与经典 2D 模式时能够安全恢复之前的交互焦点而不会迷路。
 */
export const sceneStateMachine = setup({
  types: {
    context: {} as SceneMachineContext,
    events: {} as SceneMachineEvent,
  },
}).createMachine({
  id: 'bbkDeskScene',
  initial: 'desk',
  context: INITIAL_CONTEXT,
  on: {
    SET_CLASSIC_2D: {
      target: '.classic2d',
      actions: assign({ lastInteractiveMode: 'classic2d' }),
    },
    OPEN_FORM2D: {
      target: '.form2d',
      actions: assign(({ event }) => ({
        activeFormSection: event.section,
      })),
    },
    SYNC_MODE: [
      { guard: ({ event }) => event.mode === 'onboarding', target: '.onboarding' },
      {
        guard: ({ event }) => event.mode === 'desk',
        target: '.desk',
        actions: assign({ lastInteractiveMode: 'desk' }),
      },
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
      { guard: ({ event }) => event.mode === 'panel', target: '.panel' },
      { guard: ({ event }) => event.mode === 'form2d', target: '.form2d' },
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
          {
            guard: ({ context }) => context.lastInteractiveMode === 'use',
            target: 'use',
          },
          { target: 'desk' },
        ],
      },
    },
    desk: {
      entry: assign({ lastInteractiveMode: 'desk', formReturnMode: 'desk' }),
      on: {
        PICK_UP_PHONE: { target: 'use' },
        TOGGLE_CAMERA: { target: 'use' },
        ENTER_INSPECT: {
          target: 'inspect',
          actions: assign(({ context, event }) => ({
            inspectPreset: event.preset ?? context.inspectPreset,
          })),
        },
        OPEN_PANEL: {
          target: 'panel',
          actions: assign(({ context, event }) => ({
            activePanelTab: event.tab ?? context.activePanelTab,
          })),
        },
        OPEN_FORM2D: {
          target: 'form2d',
          actions: assign(({ event }) => ({
            activeFormSection: event.section,
            formReturnMode: 'desk',
          })),
        },
      },
    },
    use: {
      entry: assign({ lastInteractiveMode: 'use', formReturnMode: 'use' }),
      on: {
        PUT_DOWN_PHONE: { target: 'desk' },
        TOGGLE_CAMERA: { target: 'inspect', actions: assign({ inspectPreset: 'inspect' }) },
        ENTER_INSPECT: {
          target: 'inspect',
          actions: assign(({ context, event }) => ({
            inspectPreset: event.preset ?? context.inspectPreset,
          })),
        },
        OPEN_PANEL: {
          target: 'panel',
          actions: assign(({ context, event }) => ({
            activePanelTab: event.tab ?? context.activePanelTab,
          })),
        },
        OPEN_FORM2D: {
          target: 'form2d',
          actions: assign(({ event }) => ({
            activeFormSection: event.section,
            formReturnMode: 'use',
          })),
        },
      },
    },
    inspect: {
      on: {
        PUT_DOWN_PHONE: { target: 'desk' },
        EXIT_INSPECT: { target: 'use' },
        TOGGLE_CAMERA: { target: 'use' },
        ENTER_INSPECT: {
          target: 'inspect',
          actions: assign(({ context, event }) => ({
            inspectPreset: event.preset ?? context.inspectPreset,
          })),
        },
        OPEN_PANEL: {
          target: 'panel',
          actions: assign(({ context, event }) => ({
            activePanelTab: event.tab ?? context.activePanelTab,
          })),
        },
        OPEN_FORM2D: {
          target: 'form2d',
          actions: assign(({ event }) => ({
            activeFormSection: event.section,
            formReturnMode: 'inspect',
          })),
        },
      },
    },
    panel: {
      entry: assign({ formReturnMode: 'panel' }),
      on: {
        PICK_UP_PHONE: { target: 'use' },
        PUT_DOWN_PHONE: { target: 'desk' },
        CLOSE_PANEL: { target: 'desk' },
        TOGGLE_CAMERA: { target: 'use' },
        ENTER_INSPECT: {
          target: 'inspect',
          actions: assign(({ context, event }) => ({
            inspectPreset: event.preset ?? context.inspectPreset,
          })),
        },
        SELECT_PANEL_TAB: {
          actions: assign(({ event }) => ({ activePanelTab: event.tab })),
        },
        OPEN_FORM2D: {
          target: 'form2d',
          actions: assign(({ event }) => ({
            activeFormSection: event.section,
            formReturnMode: 'panel',
          })),
        },
      },
    },
    form2d: {
      on: {
        CLOSE_FORM2D: [
          { guard: ({ context }) => context.formReturnMode === 'desk', target: 'desk' },
          { guard: ({ context }) => context.formReturnMode === 'use', target: 'use' },
          { guard: ({ context }) => context.formReturnMode === 'inspect', target: 'inspect' },
          { guard: ({ context }) => context.formReturnMode === 'classic2d', target: 'classic2d' },
          { target: 'panel' },
        ],
        CLOSE_PANEL: { target: 'desk' },
        PUT_DOWN_PHONE: { target: 'desk' },
        PICK_UP_PHONE: { target: 'use' },
      },
    },
    classic2d: {
      entry: assign({ lastInteractiveMode: 'classic2d', formReturnMode: 'classic2d' }),
      on: {
        EXIT_CLASSIC_2D: [{ guard: ({ event }) => event.target === 'use', target: 'use' }, { target: 'desk' }],
        OPEN_FORM2D: {
          target: 'form2d',
          actions: assign(({ event }) => ({
            activeFormSection: event.section,
            formReturnMode: 'classic2d',
          })),
        },
      },
    },
  },
});

/** 从复杂 7 态场景状态映射回持久化的精简相机/交互模式 */
export function sceneModeToPersistedCameraMode(mode: SceneMode): CameraInteractionMode {
  if (mode === 'use' || mode === 'inspect' || mode === 'classic2d') {
    return mode;
  }
  return 'desk';
}
