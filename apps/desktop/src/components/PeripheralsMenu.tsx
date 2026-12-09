import { useEffect, useRef, useState } from 'react';
import { Badge, Button } from '@bbk-cappuccino/ui';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

export interface PeripheralsMenuProps {
  onSetPowerEnv: (patch: { batteryPct?: number; charger?: boolean; headset?: boolean }) => void;
  onToggleSd: () => void;
  onPickSdImage: () => void;
}

/**
 * 顶部控制条中的外设与硬件状态快捷下拉菜单（方案 A）：
 * 集中管理 USB 充电器、有线耳机音频路由、虚拟电池电量、虚拟 SD 卡、摄像头激活状态以及 SIM/联网启动选项。
 */
export function PeripheralsMenu({ onSetPowerEnv, onToggleSd, onPickSdImage }: PeripheralsMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const locale = useAppStore((s) => s.locale);
  const bootOptions = useAppStore((s) => s.bootOptions);
  const updatePrefs = useAppStore((s) => s.updatePrefs);

  const batteryPct = useEmulatorStore((s) => s.batteryPct);
  const chargerConnected = useEmulatorStore((s) => s.chargerConnected);
  const headsetConnected = useEmulatorStore((s) => s.headsetConnected);
  const sdMounted = useEmulatorStore((s) => s.sdMounted);
  const sdImage = useEmulatorStore((s) => s.sdImage);
  const sdRequiresReset = useEmulatorStore((s) => s.sdRequiresReset);
  const cameraActive = useEmulatorStore((s) => s.cameraActive);

  const t = MESSAGES[locale];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const sdLabel = sdImage ? (sdImage.split(/[/\\]/).pop() ?? sdImage) : 'virtual-sd.img';
  const activeCount = Number(chargerConnected) + Number(headsetConnected) + Number(sdMounted) + Number(cameraActive);

  return (
    <div ref={wrapRef} className="peripherals-menu-wrap">
      <Button size="sm" active={open || activeCount > 0} onClick={() => setOpen((v) => !v)}>
        {t.peripheralsBtn}
        {activeCount > 0 ? ` (${activeCount})` : ''}
      </Button>

      {open && (
        <div className="peripherals-popover" role="dialog" aria-label={t.peripheralsTitle}>
          <div className="peripherals-popover-header">
            <span>{t.peripheralsTitle}</span>
            <Badge tone={cameraActive ? 'ok' : 'neutral'}>
              {cameraActive ? t.cameraActiveLabel : t.cameraStandbyLabel}
            </Badge>
          </div>

          <div className="peripherals-section">
            <div className="peripherals-row">
              <div className="peripherals-copy">
                <span>{t.chargerLabel}</span>
                <small>{chargerConnected ? t.chargerOnDesc : t.chargerOffDesc}</small>
              </div>
              <Button
                size="sm"
                variant={chargerConnected ? 'primary' : 'default'}
                onClick={() => onSetPowerEnv({ charger: !chargerConnected })}
              >
                {chargerConnected ? t.connectedTag : t.disconnectedTag}
              </Button>
            </div>

            <div className="peripherals-row">
              <div className="peripherals-copy">
                <span>{t.headsetLabel}</span>
                <small>{headsetConnected ? t.headsetOnDesc : t.headsetOffDesc}</small>
              </div>
              <Button
                size="sm"
                variant={headsetConnected ? 'primary' : 'default'}
                onClick={() => onSetPowerEnv({ headset: !headsetConnected })}
              >
                {headsetConnected ? t.connectedTag : t.disconnectedTag}
              </Button>
            </div>

            <div className="peripherals-row">
              <div className="peripherals-copy">
                <span>{t.batteryLevelLabel}</span>
                <small>{batteryPct}%</small>
              </div>
              <input
                className="peripherals-range"
                type="range"
                min={5}
                max={100}
                step={5}
                value={batteryPct}
                aria-label={t.batteryLevelLabel}
                onChange={(ev) => onSetPowerEnv({ batteryPct: Number(ev.target.value) })}
              />
            </div>
          </div>

          <div className="peripherals-section">
            <div className="peripherals-row">
              <div className="peripherals-copy">
                <span>{t.sdCardTitle}</span>
                <small>
                  {sdMounted ? `${t.sdMountedPrefix}: ${sdLabel}` : t.sdNotMounted}
                  {sdRequiresReset ? ` · ${t.sdPendingReset}` : ''}
                </small>
              </div>
            </div>
            <div className="row">
              <Button size="sm" variant={sdMounted ? 'danger' : 'primary'} onClick={onToggleSd}>
                {sdMounted ? t.sdEjectBtn : t.sdInsertBtn}
              </Button>
              <Button size="sm" onClick={onPickSdImage}>
                {t.sdPickFileBtn}
              </Button>
            </div>
          </div>

          <div className="peripherals-section">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={bootOptions.virtualSim}
                onChange={(ev) => updatePrefs({ bootOptions: { ...bootOptions, virtualSim: ev.target.checked } })}
              />
              <span>{t.optVirtualSim}</span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={bootOptions.enableNet}
                onChange={(ev) => updatePrefs({ bootOptions: { ...bootOptions, enableNet: ev.target.checked } })}
              />
              <span>{t.optEnableNet}</span>
            </label>
            <small className="muted-subtitle">{t.bootFlagsHint}</small>
          </div>
        </div>
      )}
    </div>
  );
}
