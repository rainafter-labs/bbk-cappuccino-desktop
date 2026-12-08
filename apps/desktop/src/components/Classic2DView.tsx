import { useEffect, useRef } from 'react';
import { LCD_HEIGHT, LCD_WIDTH } from '@bbk-cappuccino/scene';
import { Button } from '@bbk-cappuccino/ui';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

export interface Classic2DViewProps {
  onKeyInteraction: (semanticKey: string, down: boolean) => void;
  onExit2D: () => void;
}

const SOFTKEY_ROWS = [
  { key: 'LSK', label: '—' },
  { key: 'UP', label: '▲' },
  { key: 'RSK', label: '—' },
  { key: 'SEND', label: '📞' },
  { key: 'OK', label: 'OK' },
  { key: 'POWER', label: '⏻' },
  { key: 'LEFT', label: '◀' },
  { key: 'DOWN', label: '▼' },
  { key: 'RIGHT', label: '▶' },
] as const;

const NUMPAD_ROWS = [
  { key: '1', top: '1', sub: '' },
  { key: '2', top: '2', sub: 'ABC' },
  { key: '3', top: '3', sub: 'DEF' },
  { key: '4', top: '4', sub: 'GHI' },
  { key: '5', top: '5', sub: 'JKL' },
  { key: '6', top: '6', sub: 'MNO' },
  { key: '7', top: '7', sub: 'PQRS' },
  { key: '8', top: '8', sub: 'TUV' },
  { key: '9', top: '9', sub: 'WXYZ' },
  { key: 'STAR', top: '*', sub: '+' },
  { key: '0', top: '0', sub: '␣' },
  { key: 'HASH', top: '#', sub: '⚙' },
] as const;

/**
 * 零 WebGL 轻量 `Classic2D` 怀旧交互视图：
 * 使用原生 2D `<canvas>` 进行 240×320 像素级锐利显示（`image-rendering: pixelated`）并复现 BBK i518 黑白双色实体面板。
 */
export function Classic2DView({ onKeyInteraction, onExit2D }: Classic2DViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgDataRef = useRef<ImageData | null>(null);

  const locale = useAppStore((s) => s.locale);
  const variant = useAppStore((s) => s.variant);
  const latestFrame = useEmulatorStore((s) => s.latestFrame);
  const backlight = useEmulatorStore((s) => s.backlight);
  const pressedKeys = useEmulatorStore((s) => s.pressedKeys);
  const sidecarBooted = useEmulatorStore((s) => s.sidecarBooted);

  const t = MESSAGES[locale];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!imgDataRef.current) {
      imgDataRef.current = ctx.createImageData(LCD_WIDTH, LCD_HEIGHT);
      const data = imgDataRef.current.data;
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 10;
        data[i + 1] = 12;
        data[i + 2] = 16;
        data[i + 3] = 255;
      }
      ctx.putImageData(imgDataRef.current, 0, 0);
    }

    if (!latestFrame) return;
    const imgData = imgDataRef.current;
    const dst = imgData.data;
    const src = latestFrame.pixels;
    const w = latestFrame.width;
    const h = latestFrame.height;
    const roiX = latestFrame.roiX ?? 0;
    const roiY = latestFrame.roiY ?? 0;

    if (roiX < 0 || roiY < 0 || roiX + w > LCD_WIDTH || roiY + h > LCD_HEIGHT) return;
    if (src.byteLength < w * h * 3) return;

    for (let y = 0; y < h; y++) {
      const dstRow = ((roiY + y) * LCD_WIDTH + roiX) * 4;
      const srcRow = y * w * 3;
      for (let x = 0; x < w; x++) {
        const s = srcRow + x * 3;
        const d = dstRow + x * 4;
        dst[d] = src[s]!;
        dst[d + 1] = src[s + 1]!;
        dst[d + 2] = src[s + 2]!;
        dst[d + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }, [latestFrame]);

  const makeKeyHandlers = (semanticKey: string) => ({
    onPointerDown: (ev: React.PointerEvent<HTMLButtonElement>) => {
      ev.currentTarget.setPointerCapture(ev.pointerId);
      onKeyInteraction(semanticKey, true);
    },
    onPointerUp: () => onKeyInteraction(semanticKey, false),
    onPointerCancel: () => onKeyInteraction(semanticKey, false),
  });

  const screenBrightness = sidecarBooted ? 0.3 + Math.max(0.15, backlight) * 0.72 : 0.25;

  return (
    <div className="classic2d-stage">
      <div className={`classic2d-phone classic2d-phone--${variant.toLowerCase()}`}>
        <div className="classic2d-earpiece" />
        <div className="classic2d-bezel">
          <canvas
            ref={canvasRef}
            width={LCD_WIDTH}
            height={LCD_HEIGHT}
            className="classic2d-lcd"
            style={{ filter: `brightness(${screenBrightness.toFixed(2)})` }}
          />
        </div>
        <div className="classic2d-brand">BBK</div>

        <div className="classic2d-nav-grid">
          {SOFTKEY_ROWS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`classic2d-key ${item.key === 'OK' ? 'classic2d-key--ok' : ''} ${pressedKeys.has(item.key) ? 'pressed' : ''}`}
              {...makeKeyHandlers(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="classic2d-num-grid">
          {NUMPAD_ROWS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`classic2d-key classic2d-key--num ${pressedKeys.has(item.key) ? 'pressed' : ''}`}
              {...makeKeyHandlers(item.key)}
            >
              <span className="num-top">{item.top}</span>
              {item.sub && <span className="num-sub">{item.sub}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="classic2d-footer">
        <span className="muted-subtitle">{t.classic2dSubtitle}</span>
        <Button size="sm" variant="primary" onClick={onExit2D}>
          {t.classic2dSwitch3d}
        </Button>
      </div>
    </div>
  );
}
