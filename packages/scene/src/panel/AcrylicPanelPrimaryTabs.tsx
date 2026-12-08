import { Container } from '@react-three/uikit';
import { AcrylicButton, AcrylicLabel, AcrylicStepperRow, AcrylicToggleRow } from '@/panel/AcrylicPanelPrimitives';
import type { AcrylicPanelTab, DeskInteractiveState, ScenePanelActions } from '@/types';

export interface AcrylicTabContentProps {
  tab: AcrylicPanelTab;
  locale: 'zh-CN' | 'en-US';
  state: DeskInteractiveState;
  actions: ScenePanelActions;
}

/** 渲染 3D 立牌前四个核心机能页签：运行、存储、相机、电源 */
export function AcrylicPanelPrimaryTabs({ tab, locale, state, actions }: AcrylicTabContentProps) {
  const isZh = locale === 'zh-CN';

  if (tab === 'run') {
    const phaseMap: Record<DeskInteractiveState['phase'], string> = {
      idle: isZh ? '未开机' : 'Idle',
      connecting: isZh ? '连接中' : 'Connecting',
      booting: isZh ? '引导中' : 'Booting',
      running: isZh ? '运行中' : 'Running',
      paused: isZh ? '已暂停' : 'Paused',
      crashed: isZh ? '异常崩溃' : 'Crashed',
      error: isZh ? '启动出错' : 'Error',
    };
    return (
      <Container flexDirection="column" gap={8}>
        <AcrylicLabel
          text={`${isZh ? '状态' : 'State'}: ${phaseMap[state.phase]} · ${state.speed}x`}
          fontSize={13}
          color="#a8c0df"
        />
        <Container flexDirection="row" flexWrap="wrap" gap={6}>
          {!state.sidecarBooted ? (
            <AcrylicButton label={isZh ? '开机引导' : 'Power On'} tone="primary" onClick={actions.onPowerOrBoot} />
          ) : (
            <AcrylicButton
              label={state.phase === 'paused' ? (isZh ? '继续运行' : 'Resume') : isZh ? '暂停' : 'Pause'}
              tone={state.phase === 'paused' ? 'ok' : 'default'}
              onClick={() => actions.onRunControl(state.phase === 'paused' ? 'resume' : 'pause')}
            />
          )}
          <AcrylicButton
            label={isZh ? '热复位' : 'Reset'}
            disabled={!state.sidecarBooted}
            onClick={() => actions.onRunControl('reset')}
          />
          <AcrylicButton
            label={isZh ? '截图' : 'Snap'}
            disabled={!state.sidecarBooted}
            onClick={actions.onScreenshot}
          />
        </Container>
        <Container flexDirection="row" gap={6} alignItems="center">
          <AcrylicLabel text={isZh ? '倍速' : 'Speed'} fontSize={12} color="#c3d3ec" />
          {[0.5, 1, 2, 4].map((spd) => (
            <AcrylicButton
              key={spd}
              label={`${spd}x`}
              active={Math.abs(state.speed - spd) < 0.05}
              onClick={() => actions.onSetSpeed(spd)}
            />
          ))}
        </Container>
        <AcrylicButton
          label={isZh ? '展开固件与诊断表单 (FLIP)' : 'Open Firmware / Diag Form'}
          onClick={() => actions.onOpenForm2D('firmware')}
        />
      </Container>
    );
  }

  if (tab === 'storage') {
    return (
      <Container flexDirection="column" gap={8}>
        <AcrylicLabel
          text={
            state.sdMounted
              ? `${isZh ? '已插卡' : 'Mounted'}: ${state.sdImageLabel ?? 'virtual-sd.img'}`
              : isZh
                ? '当前未插入虚拟 SD 卡'
                : 'No virtual SD card inserted'
          }
          fontSize={13}
          color="#b9d0ef"
          maxWidth={340}
        />
        <Container flexDirection="row" gap={8}>
          <AcrylicButton
            label={state.sdMounted ? (isZh ? '安全弹出 SD' : 'Eject SD') : isZh ? '插入默认 SD' : 'Insert SD'}
            tone={state.sdMounted ? 'danger' : 'ok'}
            onClick={() => actions.onToggleSd()}
          />
          <AcrylicButton label={isZh ? '选择镜像文件…' : 'Pick .img…'} onClick={actions.onPickSdImage} />
        </Container>
        <AcrylicLabel
          text={isZh ? '提示：也可直接点击书桌右前方三个 SD 卡套快速换卡' : 'Tip: Click the 3 SD cases on the desk'}
          fontSize={11}
          color="#8ca4c8"
          maxWidth={350}
        />
      </Container>
    );
  }

  if (tab === 'camera') {
    return (
      <Container flexDirection="column" gap={8}>
        <AcrylicLabel
          text={
            state.cameraActive
              ? isZh
                ? '摄像头状态：外置供帧激活中（指示灯亮）'
                : 'Camera: External feed requested (LED ON)'
              : isZh
                ? '摄像头状态：待机（手机端开启相机后自动联动）'
                : 'Camera: Standby (links when phone camera starts)'
          }
          fontSize={13}
          color={state.cameraActive ? '#8ef5c8' : '#b4c7e4'}
          maxWidth={350}
        />
        <AcrylicLabel
          text={
            isZh
              ? '书桌右上角的 USB 摄像头指示灯会随真机相机请求同步点亮。'
              : 'Desk webcam LED illuminates on camera_request.'
          }
          fontSize={11}
          color="#8ca4c8"
          maxWidth={350}
        />
        <AcrylicButton
          label={isZh ? '在高级设置里管理设备偏好' : 'Open Device Settings'}
          onClick={() => actions.onOpenForm2D('settings')}
        />
      </Container>
    );
  }

  return (
    <Container flexDirection="column" gap={8}>
      <AcrylicStepperRow
        label={isZh ? '虚拟电池电量' : 'Battery Level'}
        displayValue={`${state.batteryPct}%`}
        onDec={() => actions.onSetPowerEnv({ batteryPct: Math.max(5, state.batteryPct - 10) })}
        onInc={() => actions.onSetPowerEnv({ batteryPct: Math.min(100, state.batteryPct + 10) })}
      />
      <AcrylicToggleRow
        label={isZh ? 'USB 充电线（联动桌面白线）' : 'USB Charger (Desk Cable)'}
        valueLabel={state.chargerConnected ? (isZh ? '已插上' : 'Plugged') : isZh ? '已拔出' : 'Unplugged'}
        checked={state.chargerConnected}
        onToggle={() => actions.onSetPowerEnv({ charger: !state.chargerConnected })}
      />
      <AcrylicToggleRow
        label={isZh ? '有线耳机（切换音频路由）' : 'Wired Headset (Audio Route)'}
        valueLabel={state.headsetConnected ? (isZh ? '已接入' : 'Connected') : isZh ? '未接入' : 'Disconnected'}
        checked={state.headsetConnected}
        onToggle={() => actions.onSetPowerEnv({ headset: !state.headsetConnected })}
      />
    </Container>
  );
}
