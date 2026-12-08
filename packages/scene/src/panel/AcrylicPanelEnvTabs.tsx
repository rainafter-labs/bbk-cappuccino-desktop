import { Container } from '@react-three/uikit';
import type { I518Variant } from '@bbk-cappuccino/device-i518';
import { TIME_OF_DAY_PRESETS } from '@/environment/timeLighting';
import type { QualityTier } from '@/materials/i518Materials';
import { AcrylicButton, AcrylicLabel, AcrylicToggleRow } from '@/panel/AcrylicPanelPrimitives';
import type { DeskInteractiveState, ScenePanelActions } from '@/types';

export interface AcrylicPanelEnvTabsProps {
  tab: 'network' | 'scene' | 'keymap';
  locale: 'zh-CN' | 'en-US';
  quality: QualityTier;
  state: DeskInteractiveState;
  actions: ScenePanelActions;
}

/** 渲染 3D 立牌后三个环境与系统页签：网络、书桌环境、键位 */
export function AcrylicPanelEnvTabs({ tab, locale, quality, state, actions }: AcrylicPanelEnvTabsProps) {
  const isZh = locale === 'zh-CN';

  if (tab === 'network') {
    return (
      <Container flexDirection="column" gap={8}>
        <AcrylicToggleRow
          label={isZh ? '虚拟 SIM 卡' : 'Virtual SIM'}
          valueLabel={state.virtualSim ? (isZh ? '启用' : 'On') : isZh ? '禁用' : 'Off'}
          checked={state.virtualSim}
          onToggle={() => actions.onToggleBootFlag('virtualSim', !state.virtualSim)}
        />
        <AcrylicToggleRow
          label={isZh ? 'GPRS 代理联网' : 'GPRS Network'}
          valueLabel={state.enableNet ? (isZh ? '启用' : 'On') : isZh ? '禁用' : 'Off'}
          checked={state.enableNet}
          onToggle={() => actions.onToggleBootFlag('enableNet', !state.enableNet)}
        />
        <AcrylicLabel
          text={
            isZh ? '注：SIM 与联网选项会在下次开机或重启侧端时生效。' : 'Note: Applies on next boot / sidecar restart.'
          }
          fontSize={11}
          color="#9cb2d6"
          maxWidth={350}
        />
      </Container>
    );
  }

  if (tab === 'scene') {
    const timeLabel = `${String(Math.floor(state.sceneTimeHours)).padStart(2, '0')}:${String(
      Math.round((state.sceneTimeHours % 1) * 60) % 60,
    ).padStart(2, '0')}`;

    return (
      <Container flexDirection="column" gap={7}>
        <Container flexDirection="row" alignItems="center" justifyContent="space-between">
          <AcrylicLabel
            text={`${isZh ? '时段' : 'Time'}: ${timeLabel}`}
            fontSize={12}
            color="#ffd19e"
            fontWeight="bold"
          />
          <AcrylicButton
            label={state.followSystemClock ? (isZh ? '跟随系统✓' : 'System✓') : isZh ? '跟随系统' : 'System'}
            active={state.followSystemClock}
            fontSize={11}
            onClick={() => actions.onFollowSystemClockChange(!state.followSystemClock)}
          />
          <AcrylicButton
            label={state.lampEnabled ? (isZh ? '台灯开' : 'Lamp ON') : isZh ? '台灯关' : 'Lamp OFF'}
            active={state.lampEnabled}
            fontSize={11}
            onClick={actions.onLampToggle}
          />
        </Container>

        <Container flexDirection="row" gap={5}>
          {(
            [
              ['morning', '清晨', 'AM'],
              ['afternoon', '午后', 'PM'],
              ['dusk', '黄昏', 'Dusk'],
              ['night', '深夜', 'Night'],
            ] as const
          ).map(([presetKey, zh, en]) => (
            <AcrylicButton
              key={presetKey}
              label={isZh ? zh : en}
              active={
                !state.followSystemClock && Math.abs(state.sceneTimeHours - TIME_OF_DAY_PRESETS[presetKey]) < 0.35
              }
              fontSize={11}
              onClick={() => actions.onTimeChange(TIME_OF_DAY_PRESETS[presetKey])}
            />
          ))}
        </Container>

        <Container flexDirection="row" gap={5} alignItems="center">
          <AcrylicLabel text={isZh ? '配色' : 'Body'} fontSize={11} color="#c3d3ec" />
          {(['White', 'Black'] as I518Variant[]).map((v) => (
            <AcrylicButton
              key={v}
              label={v === 'White' ? (isZh ? '白' : 'Wht') : isZh ? '黑' : 'Blk'}
              active={state.variant === v}
              fontSize={11}
              onClick={() => actions.onVariantChange(v)}
            />
          ))}
          <AcrylicLabel text={isZh ? '画质' : 'Qual'} fontSize={11} color="#c3d3ec" />
          {(['low', 'high', 'ultra', 'classic2d'] as QualityTier[]).map((q) => (
            <AcrylicButton
              key={q}
              label={q === 'classic2d' ? '2D' : q.toUpperCase()}
              active={quality === q}
              fontSize={10}
              onClick={() => actions.onQualityChange(q)}
            />
          ))}
        </Container>

        <AcrylicButton
          label={
            state.gpuMultiAdapterCount > 1
              ? isZh
                ? `完整设置与双 GPU 切换${state.gpuNeedsRestart ? '（待重启）' : ''}`
                : `Settings & Dual-GPU${state.gpuNeedsRestart ? ' (Restart)' : ''}`
              : isZh
                ? '展平进入 2D 设置表单 (FLIP)'
                : 'Open 2D Settings Form (FLIP)'
          }
          tone="primary"
          fontSize={12}
          onClick={() => actions.onOpenForm2D('settings')}
        />
      </Container>
    );
  }

  return (
    <Container flexDirection="column" gap={8}>
      <AcrylicLabel
        text={`${isZh ? '当前键盘映射方案' : 'Active Keymap'}: ${state.keymapPreset.toUpperCase()}`}
        fontSize={13}
        color="#d7e4f8"
      />
      <AcrylicLabel
        text={
          isZh
            ? '支持预设切换、自定义按键录制、冲突标红以及 Xbox/PS 手柄直接游玩。'
            : 'Customize key bindings, detect conflicts, or play with a connected gamepad.'
        }
        fontSize={11}
        color="#9cb2d6"
        maxWidth={350}
      />
      <AcrylicButton
        label={isZh ? '打开完整键位编辑表单 (FLIP)' : 'Open Keymap Editor (FLIP)'}
        tone="primary"
        onClick={() => actions.onOpenForm2D('keymap')}
      />
    </Container>
  );
}
