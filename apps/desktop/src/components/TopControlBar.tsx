import type { I518InspectPreset } from '@bbk-cappuccino/device-i518';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuSeparator,
  GlassDropdownMenuTrigger,
  GlassPopover,
  GlassPopoverContent,
  GlassPopoverTitle,
  PopoverTrigger,
  RangeSlider,
  StatusText,
  Switch,
  type StatusTone,
} from '@bbk-cappuccino/ui';
import { ToolbarIcon } from '@/components/ToolbarIcon';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { EmulatorPhase } from '@/types';

const SPEEDS = [0.5, 1, 2, 4];
const PHASE_STATUS = {
  idle: ['phaseIdle', 'neutral'],
  connecting: ['phaseConnecting', 'accent'],
  booting: ['phaseBooting', 'accent'],
  running: ['phaseRunning', 'ok'],
  paused: ['phasePaused', 'warn'],
  crashed: ['phaseCrashed', 'danger'],
  error: ['phaseError', 'danger'],
} as const satisfies Record<EmulatorPhase, readonly [keyof (typeof MESSAGES)['zh-CN'], StatusTone]>;

export interface TopControlBarProps {
  onPowerOrBoot: () => void;
  onRunControl: (op: 'pause' | 'resume' | 'reset') => void;
  onSetSpeed: (speed: number) => void;
  onScreenshot: () => void;
}

export function TopControlBar({ onPowerOrBoot, onRunControl, onSetSpeed, onScreenshot }: TopControlBarProps) {
  const locale = useAppStore((s) => s.locale);
  const variant = useAppStore((s) => s.variant);
  const sceneMode = useAppStore((s) => s.sceneMode);
  const cameraPreset = useAppStore((s) => s.cameraPreset);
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
  const [phaseLabel, tone] = PHASE_STATUS[phase];
  const paused = phase === 'paused';
  const primaryLabel = !sidecarBooted ? t.powerOn : paused ? t.resume : t.pause;
  const views: ReadonlyArray<[I518InspectPreset, string]> = [
    ['front', t.viewFront],
    ['back', t.viewBack],
    ['side', t.viewSide],
    ['bottom', t.viewBottom],
  ];

  function selectPreset(preset: I518InspectPreset) {
    if (sceneMode === 'classic2d')
      dispatchScene({ type: 'EXIT_CLASSIC_2D', target: preset === 'front' ? 'use' : 'inspect' });
    jumpCameraPreset(preset);
  }

  return (
    <header className="glass-toolbar">
      <div className="glass-identity">
        <strong>{t.appName}</strong>
        <StatusText tone={tone} dot>
          {t[phaseLabel]}
          {transportMode === 'mock' ? ' · Mock' : ''}
        </StatusText>
      </div>
      {/* Why: 常驻的两组玻璃使用浅色材质，避免指针经过工具栏时读回正在绘制的 3D 帧。 */}
      <div className="glass-toolbar-controls">
        <GlassButtonGroup material="tinted" className="glass-cluster bg-[#f2f5f9]" aria-label={t.runtimeControls}>
          <GlassButtonGroupItem
            id="power-control"
            aria-label={primaryLabel}
            title={primaryLabel}
            onClick={sidecarBooted ? () => onRunControl(paused ? 'resume' : 'pause') : onPowerOrBoot}
          >
            <ToolbarIcon name={sidecarBooted ? (paused ? 'play' : 'pause') : 'power'} />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            aria-label={t.reset}
            title={t.reset}
            disabled={!sidecarBooted}
            onClick={() => onRunControl('reset')}
          >
            <ToolbarIcon name="restart" />
          </GlassButtonGroupItem>
          <GlassDropdownMenu>
            <GlassDropdownMenuTrigger asChild>
              <GlassButtonGroupItem aria-label={t.speed} title={t.speed}>
                {speed}×
              </GlassButtonGroupItem>
            </GlassDropdownMenuTrigger>
            <GlassDropdownMenuContent className="glass-menu">
              {SPEEDS.map((rate) => (
                <GlassDropdownMenuItem key={rate} onSelect={() => onSetSpeed(rate)}>
                  {rate}× {rate === speed && <span aria-hidden="true">✓</span>}
                </GlassDropdownMenuItem>
              ))}
            </GlassDropdownMenuContent>
          </GlassDropdownMenu>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem
            aria-label={t.screenshot}
            title={t.screenshot}
            disabled={!sidecarBooted}
            onClick={onScreenshot}
          >
            <ToolbarIcon name="camera" />
          </GlassButtonGroupItem>
          <GlassPopover>
            <PopoverTrigger render={<GlassButtonGroupItem title={t.volume} aria-label={t.volume} />}>
              <ToolbarIcon name={muted ? 'muted' : 'sound'} />
            </PopoverTrigger>
            <GlassPopoverContent over="edge" sideOffset={48} align="end" className="glass-menu w-56">
              <GlassPopoverTitle>{t.volume}</GlassPopoverTitle>
              <RangeSlider
                label={t.volume}
                size="sm"
                min={0}
                max={100}
                step={5}
                value={muted ? 0 : masterVolume * 100}
                onChange={(value) => updatePrefs({ masterVolume: value / 100, muted: false })}
              />
              <Switch
                label={t.mute}
                size="sm"
                labelSide="left"
                checked={muted}
                onChange={(value) => updatePrefs({ muted: value })}
              />
            </GlassPopoverContent>
          </GlassPopover>
        </GlassButtonGroup>
        <GlassButtonGroup material="tinted" className="glass-cluster bg-[#f2f5f9]" aria-label={t.viewTools}>
          <GlassDropdownMenu>
            <GlassDropdownMenuTrigger asChild>
              <GlassButtonGroupItem aria-label={t.viewMenu} title={t.viewMenu}>
                <ToolbarIcon name="display" />
                <span aria-hidden="true" className="glass-chevron">
                  ⌄
                </span>
              </GlassButtonGroupItem>
            </GlassDropdownMenuTrigger>
            <GlassDropdownMenuContent align="end" className="glass-menu">
              <GlassDropdownMenuItem onSelect={() => selectPreset('front')}>
                {t.cameraUse} {sceneMode === 'use' && '✓'}
              </GlassDropdownMenuItem>
              <GlassDropdownMenuItem onSelect={() => selectPreset('inspect')}>
                {t.cameraInspect} {sceneMode === 'inspect' && '✓'}
              </GlassDropdownMenuItem>
              <GlassDropdownMenuItem onSelect={() => updatePrefs({ quality: 'classic2d' })}>
                {t.modeClassic2d} {sceneMode === 'classic2d' && '✓'}
              </GlassDropdownMenuItem>
              <GlassDropdownMenuSeparator />
              {views.map(([preset, label]) => (
                <GlassDropdownMenuItem key={preset} onSelect={() => selectPreset(preset)}>
                  {label} {sceneMode === 'inspect' && cameraPreset === preset && '✓'}
                </GlassDropdownMenuItem>
              ))}
              <GlassDropdownMenuSeparator />
              <GlassDropdownMenuItem onSelect={() => updatePrefs({ variant: 'White' })}>
                {t.white} {variant === 'White' && '✓'}
              </GlassDropdownMenuItem>
              <GlassDropdownMenuItem onSelect={() => updatePrefs({ variant: 'Black' })}>
                {t.black} {variant === 'Black' && '✓'}
              </GlassDropdownMenuItem>
            </GlassDropdownMenuContent>
          </GlassDropdownMenu>
          <GlassButtonGroupItem
            id="settings-control"
            aria-label={t.settingsBtn}
            title={t.settingsBtn}
            onClick={() => setSettingsOpen(true)}
          >
            <ToolbarIcon name="settings" />
          </GlassButtonGroupItem>
          <GlassDropdownMenu>
            <GlassDropdownMenuTrigger asChild>
              <GlassButtonGroupItem id="more-control" title={t.moreControls} aria-label={t.moreControls}>
                <ToolbarIcon name="more" />
              </GlassButtonGroupItem>
            </GlassDropdownMenuTrigger>
            <GlassDropdownMenuContent align="end" className="glass-menu">
              <GlassDropdownMenuItem onSelect={() => setWizardOpen(true)}>{t.firmwareBtn}</GlassDropdownMenuItem>
              <GlassDropdownMenuItem onSelect={() => setDiagnosticsOpen(!diagnosticsOpen)}>
                {t.peripheralsAndDiagnostics}
              </GlassDropdownMenuItem>
              <GlassDropdownMenuItem onSelect={() => updatePrefs({ locale: locale === 'zh-CN' ? 'en-US' : 'zh-CN' })}>
                {locale === 'zh-CN' ? 'English' : '简体中文'}
              </GlassDropdownMenuItem>
            </GlassDropdownMenuContent>
          </GlassDropdownMenu>
        </GlassButtonGroup>
      </div>
    </header>
  );
}
