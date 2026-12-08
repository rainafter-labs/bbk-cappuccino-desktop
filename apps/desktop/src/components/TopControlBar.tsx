import type { I518InspectPreset, I518Variant } from '@bbk-cappuccino/device-i518';
import { type SceneMode, TIME_OF_DAY_PRESETS } from '@bbk-cappuccino/scene';
import { Badge, type BadgeTone, Button, SegmentedControl } from '@bbk-cappuccino/ui';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { EmulatorPhase } from '@/types';

const SPEED_OPTIONS = [
  { value: '0.5', label: '0.5×' },
  { value: '1', label: '1×' },
  { value: '2', label: '2×' },
  { value: '4', label: '4×' },
] as const;

type TopSceneChoice = 'desk' | 'use' | 'inspect' | 'panel' | 'classic2d';

function phaseToBadge(
  phase: EmulatorPhase,
  t: (typeof MESSAGES)['zh-CN'] | (typeof MESSAGES)['en-US'],
): {
  label: string;
  tone: BadgeTone;
} {
  switch (phase) {
    case 'running':
      return { label: t.phaseRunning, tone: 'ok' };
    case 'booting':
    case 'connecting':
      return { label: phase === 'connecting' ? t.phaseConnecting : t.phaseBooting, tone: 'accent' };
    case 'paused':
      return { label: t.phasePaused, tone: 'warn' };
    case 'crashed':
    case 'error':
      return { label: phase === 'crashed' ? t.phaseCrashed : t.phaseError, tone: 'danger' };
    default:
      return { label: t.phaseIdle, tone: 'neutral' };
  }
}

function sceneModeToTopChoice(mode: SceneMode): TopSceneChoice {
  if (mode === 'use' || mode === 'inspect' || mode === 'panel' || mode === 'classic2d') {
    return mode;
  }
  if (mode === 'form2d') return 'panel';
  return 'desk';
}

export interface TopControlBarProps {
  onPowerOrBoot: () => void;
  onRunControl: (op: 'pause' | 'resume' | 'reset') => void;
  onSetSpeed: (speed: number) => void;
  onScreenshot: () => void;
}

/** 沉浸式全屏视口顶部的轻量毛玻璃控制条（支持书桌/使用/检视/立牌/2D 与时段台灯速控） */
export function TopControlBar({ onPowerOrBoot, onRunControl, onSetSpeed, onScreenshot }: TopControlBarProps) {
  const locale = useAppStore((s) => s.locale);
  const variant = useAppStore((s) => s.variant);
  const sceneMode = useAppStore((s) => s.sceneMode);
  const cameraPreset = useAppStore((s) => s.cameraPreset);
  const sceneTimeHours = useAppStore((s) => s.sceneTimeHours);
  const lampEnabled = useAppStore((s) => s.lampEnabled);
  const masterVolume = useAppStore((s) => s.masterVolume);
  const muted = useAppStore((s) => s.muted);
  const diagnosticsOpen = useAppStore((s) => s.diagnosticsOpen);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const dispatchScene = useAppStore((s) => s.dispatchScene);
  const jumpCameraPreset = useAppStore((s) => s.jumpCameraPreset);
  const setWizardOpen = useAppStore((s) => s.setWizardOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setDiagnosticsOpen = useAppStore((s) => s.setDiagnosticsOpen);

  const transportMode = useEmulatorStore((s) => s.transportMode);
  const phase = useEmulatorStore((s) => s.phase);
  const sidecarBooted = useEmulatorStore((s) => s.sidecarBooted);
  const speed = useEmulatorStore((s) => s.speed);

  const t = MESSAGES[locale];
  const badge = phaseToBadge(phase, t);
  const topChoice = sceneModeToTopChoice(sceneMode);

  const handleModeChoice = (choice: TopSceneChoice) => {
    if (choice === 'classic2d') {
      updatePrefs({ quality: 'classic2d' });
      return;
    }
    if (choice === 'desk') {
      dispatchScene({ type: 'SYNC_MODE', mode: 'desk' });
    } else if (choice === 'use') {
      jumpCameraPreset('front');
    } else if (choice === 'inspect') {
      jumpCameraPreset('inspect');
    } else if (choice === 'panel') {
      dispatchScene({ type: 'OPEN_PANEL' });
    }
  };

  const presetOptions: ReadonlyArray<{ value: I518InspectPreset; label: string }> = [
    { value: 'front', label: t.viewFront },
    { value: 'back', label: t.viewBack },
    { value: 'side', label: t.viewSide },
    { value: 'bottom', label: t.viewBottom },
  ];

  return (
    <header className="top-bar">
      <div className="top-bar-group">
        <span className="brand-chip">{t.appName}</span>
        <Badge tone={badge.tone} dot>
          {badge.label}
          {transportMode === 'mock' ? ' · Mock' : ''}
        </Badge>
        <SegmentedControl<I518Variant>
          size="sm"
          ariaLabel={t.variant}
          value={variant}
          onChange={(v) => updatePrefs({ variant: v })}
          options={[
            { value: 'White', label: t.white },
            { value: 'Black', label: t.black },
          ]}
        />
      </div>

      <div className="top-bar-group">
        {!sidecarBooted ? (
          <Button variant="primary" size="sm" onClick={onPowerOrBoot}>
            {t.powerOn}
          </Button>
        ) : (
          <Button
            size="sm"
            active={phase === 'paused'}
            onClick={() => onRunControl(phase === 'paused' ? 'resume' : 'pause')}
          >
            {phase === 'paused' ? t.resume : t.pause}
          </Button>
        )}
        <Button size="sm" disabled={!sidecarBooted} onClick={() => onRunControl('reset')}>
          {t.reset}
        </Button>
        <SegmentedControl
          size="sm"
          ariaLabel={t.speed}
          value={String(speed) as (typeof SPEED_OPTIONS)[number]['value']}
          onChange={(val) => onSetSpeed(Number(val))}
          options={SPEED_OPTIONS}
        />
        <Button size="sm" disabled={!sidecarBooted} onClick={onScreenshot}>
          {t.screenshot}
        </Button>
      </div>

      <div className="top-bar-group">
        <SegmentedControl<TopSceneChoice>
          size="sm"
          value={topChoice}
          onChange={handleModeChoice}
          options={[
            { value: 'desk', label: t.modeDesk },
            { value: 'use', label: t.cameraUse },
            { value: 'inspect', label: t.cameraInspect },
            { value: 'panel', label: t.modePanel },
            { value: 'classic2d', label: t.modeClassic2d },
          ]}
        />
        {sceneMode === 'inspect' && (
          <SegmentedControl<I518InspectPreset>
            size="sm"
            value={cameraPreset}
            onChange={(p) => jumpCameraPreset(p)}
            options={presetOptions}
          />
        )}
        {topChoice !== 'classic2d' && (
          <div className="row" style={{ gap: '3px' }}>
            <Button
              size="sm"
              variant="ghost"
              active={Math.abs(sceneTimeHours - TIME_OF_DAY_PRESETS.afternoon) < 1.2}
              title={t.timeAfternoon}
              onClick={() => updatePrefs({ sceneTimeHours: TIME_OF_DAY_PRESETS.afternoon, followSystemClock: false })}
            >
              ☀
            </Button>
            <Button
              size="sm"
              variant="ghost"
              active={Math.abs(sceneTimeHours - TIME_OF_DAY_PRESETS.dusk) < 0.7}
              title={t.timeDusk}
              onClick={() => updatePrefs({ sceneTimeHours: TIME_OF_DAY_PRESETS.dusk, followSystemClock: false })}
            >
              🌇
            </Button>
            <Button
              size="sm"
              variant="ghost"
              active={sceneTimeHours >= 19.5 || sceneTimeHours < 5.5}
              title={t.timeNight}
              onClick={() => updatePrefs({ sceneTimeHours: TIME_OF_DAY_PRESETS.night, followSystemClock: false })}
            >
              🌙
            </Button>
            <Button
              size="sm"
              variant="ghost"
              active={lampEnabled}
              title={t.lampLabel}
              onClick={() => updatePrefs({ lampEnabled: !lampEnabled })}
            >
              💡
            </Button>
          </div>
        )}
        <div className="volume-inline">
          <Button
            size="sm"
            variant="ghost"
            active={muted}
            onClick={() => updatePrefs({ muted: !muted })}
            title={muted ? t.unmute : t.mute}
          >
            {muted ? '🔇' : '🔊'}
          </Button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : masterVolume}
            aria-label={t.volume}
            onChange={(ev) => updatePrefs({ masterVolume: Number(ev.target.value), muted: false })}
          />
        </div>
        <Button size="sm" onClick={() => setWizardOpen(true)}>
          {t.firmwareBtn}
        </Button>
        <Button size="sm" onClick={() => setSettingsOpen(true)}>
          {t.settingsBtn}
        </Button>
        <Button size="sm" active={diagnosticsOpen} onClick={() => setDiagnosticsOpen(!diagnosticsOpen)}>
          {diagnosticsOpen ? t.collapse : t.expand}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => updatePrefs({ locale: locale === 'zh-CN' ? 'en-US' : 'zh-CN' })}
        >
          {locale === 'zh-CN' ? 'EN' : '中文'}
        </Button>
      </div>
    </header>
  );
}
