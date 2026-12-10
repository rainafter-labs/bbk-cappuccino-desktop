import type { I518InspectPreset } from '@bbk-cappuccino/device-i518';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassMenu,
  GlassMenuContent,
  GlassMenuGroup,
  GlassMenuItem,
  GlassMenuLabel,
  GlassMenuRadioGroup,
  GlassMenuRadioItem,
  GlassMenuSeparator,
  GlassMenuTrigger,
  GlassPopover,
  GlassPopoverContent,
  GlassPopoverTitle,
  GlassPopoverTrigger,
  PanelSwitch,
  RangeSlider,
} from '@bbk-cappuccino/ui';
import { ToolbarIcon } from '@/components/ToolbarIcon';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

const SPEEDS = [0.5, 1, 2, 4] as const;

export interface TopControlBarProps {
  onPowerOrBoot: () => void;
  onRunControl: (op: 'pause' | 'resume' | 'reset') => void;
  onSetSpeed: (speed: number) => void;
  onScreenshot: () => void;
}

/** 顶部右侧悬浮 Liquid Glass 工具栏 */
export function TopControlBar({ onPowerOrBoot, onRunControl, onSetSpeed, onScreenshot }: TopControlBarProps) {
  const locale = useAppStore((s) => s.locale);
  const variant = useAppStore((s) => s.variant);
  const sceneMode = useAppStore((s) => s.sceneMode);
  const cameraPreset = useAppStore((s) => s.cameraPreset);
  const masterVolume = useAppStore((s) => s.masterVolume);
  const muted = useAppStore((s) => s.muted);
  const diagnosticsOpen = useAppStore((s) => s.diagnosticsOpen);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const jumpCameraPreset = useAppStore((s) => s.jumpCameraPreset);
  const setWizardOpen = useAppStore((s) => s.setWizardOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setDiagnosticsOpen = useAppStore((s) => s.setDiagnosticsOpen);
  const phase = useEmulatorStore((s) => s.phase);
  const sidecarBooted = useEmulatorStore((s) => s.sidecarBooted);
  const speed = useEmulatorStore((s) => s.speed);

  const t = MESSAGES[locale];
  const paused = phase === 'paused';
  const primaryLabel = !sidecarBooted ? t.powerOn : paused ? t.resume : t.pause;
  const views: ReadonlyArray<[I518InspectPreset, string]> = [
    ['front', t.viewFront],
    ['back', t.viewBack],
    ['side', t.viewSide],
    ['bottom', t.viewBottom],
  ];

  return (
    <header className="lg-toolbar">
      <div className="lg-toolbar-clusters">
        <GlassButtonGroup aria-label={t.runtimeControls} tempo="quick">
          <GlassButtonGroup material="clear">
            <GlassButtonGroupItem
              id="power-control"
              aria-label={primaryLabel}
              title={primaryLabel}
              className="px-2.5"
              onClick={sidecarBooted ? () => onRunControl(paused ? 'resume' : 'pause') : onPowerOrBoot}
            >
              <ToolbarIcon name={sidecarBooted ? (paused ? 'play' : 'pause') : 'power'} />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem
              aria-label={t.reset}
              title={t.reset}
              disabled={!sidecarBooted}
              className="px-2.5"
              onClick={() => onRunControl('reset')}
            >
              <ToolbarIcon name="restart" />
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem
              aria-label={t.screenshot}
              title={t.screenshot}
              disabled={!sidecarBooted}
              className="px-2.5"
              onClick={onScreenshot}
            >
              <ToolbarIcon name="camera" />
            </GlassButtonGroupItem>
          </GlassButtonGroup>

          <GlassMenu opening="stretch" tempo="quick">
            <GlassButtonGroup material="clear">
              <GlassMenuTrigger asChild>
                <GlassButtonGroupItem aria-label={t.speed} title={t.speed} className="px-3 tabular-nums">
                  {speed}×
                </GlassButtonGroupItem>
              </GlassMenuTrigger>
            </GlassButtonGroup>
            <GlassMenuContent align="end" sideOffset={16} className="min-w-32">
              <GlassMenuGroup>
                <GlassMenuLabel>{t.speed}</GlassMenuLabel>
                <GlassMenuRadioGroup value={String(speed)} onValueChange={(next) => onSetSpeed(Number(next))}>
                  {SPEEDS.map((rate) => (
                    <GlassMenuRadioItem key={rate} value={String(rate)}>
                      {rate}×
                    </GlassMenuRadioItem>
                  ))}
                </GlassMenuRadioGroup>
              </GlassMenuGroup>
            </GlassMenuContent>
          </GlassMenu>
        </GlassButtonGroup>

        <GlassPopover from="top" tempo="quick">
          <GlassPopoverTrigger title={t.volume} aria-label={t.volume} className="h-10! w-10 px-0!">
            <ToolbarIcon name={muted ? 'muted' : 'sound'} />
          </GlassPopoverTrigger>
          <GlassPopoverContent over="edge" side="bottom" align="end" className="w-64">
            <GlassPopoverTitle>{t.volume}</GlassPopoverTitle>
            <RangeSlider
              label={t.volume}
              size="sm"
              min={0}
              max={100}
              step={5}
              value={muted ? 0 : Math.round(masterVolume * 100)}
              onChange={(value) => updatePrefs({ masterVolume: value / 100, muted: false })}
            />
            <PanelSwitch label={t.mute} checked={muted} onChange={(value) => updatePrefs({ muted: value })} />
          </GlassPopoverContent>
        </GlassPopover>

        <GlassButtonGroup aria-label={t.viewTools} tempo="quick">
          <GlassMenu opening="stretch" tempo="quick">
            <GlassButtonGroup material="clear">
              <GlassMenuTrigger asChild>
                <GlassButtonGroupItem aria-label={t.viewMenu} title={t.viewMenu} className="gap-1 px-2.5">
                  <ToolbarIcon name="display" />
                  <ToolbarIcon name="chevronDown" className="size-3.5! opacity-60" />
                </GlassButtonGroupItem>
              </GlassMenuTrigger>
            </GlassButtonGroup>
            <GlassMenuContent align="end" sideOffset={16} className="min-w-44">
              <GlassMenuGroup>
                <GlassMenuLabel>{t.viewMenu}</GlassMenuLabel>
                <GlassMenuRadioGroup
                  value={sceneMode}
                  onValueChange={(next) => {
                    if (next === 'use') {
                      jumpCameraPreset('front');
                    } else if (next === 'inspect') {
                      jumpCameraPreset('inspect');
                    }
                  }}
                >
                  <GlassMenuRadioItem value="use">{t.cameraUse}</GlassMenuRadioItem>
                  <GlassMenuRadioItem value="inspect">{t.cameraInspect}</GlassMenuRadioItem>
                </GlassMenuRadioGroup>
              </GlassMenuGroup>
              <GlassMenuSeparator />
              <GlassMenuGroup>
                <GlassMenuRadioGroup
                  value={sceneMode === 'inspect' ? cameraPreset : ''}
                  onValueChange={(next) => jumpCameraPreset(next as I518InspectPreset)}
                >
                  {views.map(([preset, label]) => (
                    <GlassMenuRadioItem key={preset} value={preset}>
                      {label}
                    </GlassMenuRadioItem>
                  ))}
                </GlassMenuRadioGroup>
              </GlassMenuGroup>
              <GlassMenuSeparator />
              <GlassMenuGroup>
                <GlassMenuLabel>{t.variant}</GlassMenuLabel>
                <GlassMenuRadioGroup
                  value={variant}
                  onValueChange={(next) => updatePrefs({ variant: next as 'White' | 'Black' })}
                >
                  <GlassMenuRadioItem value="White">{t.white}</GlassMenuRadioItem>
                  <GlassMenuRadioItem value="Black">{t.black}</GlassMenuRadioItem>
                </GlassMenuRadioGroup>
              </GlassMenuGroup>
            </GlassMenuContent>
          </GlassMenu>

          <GlassButtonGroup material="clear">
            <GlassButtonGroupItem
              id="settings-control"
              aria-label={t.settingsBtn}
              title={t.settingsBtn}
              className="px-2.5"
              onClick={() => setSettingsOpen(true)}
            >
              <ToolbarIcon name="settings" />
            </GlassButtonGroupItem>
          </GlassButtonGroup>

          <GlassMenu opening="stretch" tempo="quick">
            <GlassButtonGroup material="clear">
              <GlassMenuTrigger asChild>
                <GlassButtonGroupItem
                  id="more-control"
                  title={t.moreControls}
                  aria-label={t.moreControls}
                  className="px-2.5"
                >
                  <ToolbarIcon name="more" />
                </GlassButtonGroupItem>
              </GlassMenuTrigger>
            </GlassButtonGroup>
            <GlassMenuContent align="end" sideOffset={16} className="min-w-44">
              <GlassMenuItem onSelect={() => setWizardOpen(true)}>{t.firmwareBtn}</GlassMenuItem>
              <GlassMenuItem onSelect={() => setDiagnosticsOpen(!diagnosticsOpen)}>
                {t.peripheralsAndDiagnostics}
              </GlassMenuItem>
              <GlassMenuSeparator />
              <GlassMenuItem onSelect={() => updatePrefs({ locale: locale === 'zh-CN' ? 'en-US' : 'zh-CN' })}>
                {locale === 'zh-CN' ? 'English' : '简体中文'}
              </GlassMenuItem>
            </GlassMenuContent>
          </GlassMenu>
        </GlassButtonGroup>
      </div>
    </header>
  );
}
