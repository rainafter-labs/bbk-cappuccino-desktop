import { useRef } from 'react';
import { PerformanceMonitor } from '@react-three/drei';
import type { QualityTier } from '@/materials/i518Materials';

export interface AdaptiveQualityMonitorProps {
  quality: QualityTier;
  onPerfDegrade?: (avgFps: number) => void;
}

/**
 * 基于 `@react-three/drei` `<PerformanceMonitor>` 的自适应帧率守护。
 * // Why: 若连续检测到帧率持续偏低，仅主动向桌面壳发一次温和降档或切换独显建议，避免强行闪屏打断用户，同时在手动调整档位后重置防抖。
 */
export function AdaptiveQualityMonitor({ quality, onPerfDegrade }: AdaptiveQualityMonitorProps) {
  const lastNotifiedQualityRef = useRef<QualityTier | null>(null);

  if (quality === 'low' || quality === 'classic2d' || !onPerfDegrade) {
    return null;
  }

  return (
    <PerformanceMonitor
      bounds={() => [26, 54]}
      flipflops={3}
      onDecline={({ fps }) => {
        if (lastNotifiedQualityRef.current === quality) return;
        lastNotifiedQualityRef.current = quality;
        onPerfDegrade(Math.round(fps));
      }}
      onIncline={() => {
        lastNotifiedQualityRef.current = null;
      }}
    />
  );
}
