import * as THREE from 'three';

/** 书桌一天四档典型时段预设（小时制 0..24） */
export type TimeOfDayPreset = 'morning' | 'afternoon' | 'dusk' | 'night';

export const TIME_OF_DAY_PRESETS: Readonly<Record<TimeOfDayPreset, number>> = {
  morning: 9.5,
  afternoon: 15.5,
  dusk: 18.25,
  night: 21.5,
};

export interface TimeLightingState {
  hours: number;
  sunPosition: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  ambientColor: string;
  ambientIntensity: number;
  skyBgColor: string;
  envIntensity: number;
  lightmapWeights: {
    day: number;
    dusk: number;
    night: number;
  };
  sunbeamOpacity: number;
  exteriorNightFactor: number;
  screenSpillFactor: number;
  lampIntensity: number;
}

/** 读取本机当前时间并归一化为 `[0, 24)` 小时浮点数 */
export function getCurrentSystemTimeHours(now: Date = new Date()): number {
  return now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
}

/** 将任意输入小时规范化到 `[0, 24)` 区间 */
export function normalizeHours(hours: number): number {
  if (!Number.isFinite(hours)) return TIME_OF_DAY_PRESETS.afternoon;
  const wrapped = ((hours % 24) + 24) % 24;
  return wrapped;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerpColorHex(hexA: string, hexB: string, t: number): string {
  const colA = new THREE.Color(hexA);
  const colB = new THREE.Color(hexB);
  colA.lerp(colB, Math.max(0, Math.min(1, t)));
  return `#${colA.getHexString()}`;
}

/**
 * 根据时间（0–24h）与台灯开关计算书桌场景的连续太阳位姿、色温、三时段 Lightmap 混合权重与辅助氛围因子。
 * // Why: 所有权重严格由纯函数计算并归一化，保证切换“跟随系统时间”或手动拖动时间条时无任何跳变。
 */
export function evaluateTimeLighting(rawHours: number, lampEnabled: boolean): TimeLightingState {
  const hours = normalizeHours(rawHours);

  // 计算日/昏/夜三套烘焙 Lightmap 的连续平滑权重（总和恒为 1.0）
  const sunriseWeight = smoothstep(5.5, 8.0, hours);
  const sunsetStart = smoothstep(16.8, 18.2, hours);
  const duskFade = smoothstep(18.2, 20.2, hours);

  let dayW = sunriseWeight * (1 - sunsetStart);
  let duskW =
    sunriseWeight * sunsetStart * (1 - duskFade) +
    smoothstep(5.0, 6.8, hours) * (1 - smoothstep(6.8, 8.6, hours)) * 0.55;
  let nightW = Math.max(0, 1 - dayW - duskW);

  const sum = dayW + duskW + nightW;
  if (sum > 1e-5) {
    dayW /= sum;
    duskW /= sum;
    nightW /= sum;
  } else {
    dayW = 0;
    duskW = 0;
    nightW = 1;
  }

  // 太阳从窗外（glTF -Z 方向）斜射入室内书桌，15:30 形成标志性斜光栅投影
  const dayProgress = Math.max(0, Math.min(1, (hours - 6.0) / 13.0));
  const azimuthRad = THREE.MathUtils.lerp(0.65, -0.78, dayProgress);
  const elevationRad = Math.max(0.14, Math.sin(dayProgress * Math.PI) * 0.68);
  const radius = 2.8;
  const sunX = Math.sin(azimuthRad) * Math.cos(elevationRad) * radius;
  const sunY = Math.sin(elevationRad) * radius + 0.35;
  const sunZ = -Math.cos(azimuthRad) * Math.cos(elevationRad) * radius;

  // 太阳光色温与强度随日落过渡
  const sunDayColor = '#fff3df';
  const sunDuskColor = '#ff924e';
  const sunNightColor = '#7d9ee8';
  const duskRatio = duskW / Math.max(1e-4, dayW + duskW);
  const baseSunColor = lerpColorHex(sunDayColor, sunDuskColor, duskRatio);
  const sunColor = lerpColorHex(baseSunColor, sunNightColor, nightW);

  const sunIntensity = dayW * 3.15 + duskW * 2.25 + nightW * 0.32;

  const ambientColor = lerpColorHex(lerpColorHex('#dce7f5', '#f2bba0', duskRatio), '#4c648f', nightW);
  const ambientIntensity = dayW * 0.34 + duskW * 0.24 + nightW * 0.16;
  const skyBgColor = lerpColorHex(lerpColorHex('#d3e4f4', '#6d4547', duskRatio), '#0d1524', nightW);
  const envIntensity = dayW * 0.72 + duskW * 0.54 + nightW * 0.32;

  // 下午 13:30 - 17:45 窗口丁达尔体积光最明显
  const beamIn = smoothstep(13.0, 14.3, hours);
  const beamOut = 1 - smoothstep(17.2, 18.4, hours);
  const sunbeamOpacity = Math.max(0, Math.min(1, beamIn * beamOut));

  // 傍晚至夜间窗外楼宇万家灯火渐显系数
  const exteriorNightFactor = smoothstep(17.6, 20.0, hours) + (1 - smoothstep(4.5, 6.5, hours));
  const clampedNightFactor = Math.max(0, Math.min(1, exteriorNightFactor >= 1 ? 1 : exteriorNightFactor));

  // 夜间手机屏幕背光照亮桌面皮垫的微弱补光因子
  const screenSpillFactor = Math.max(0, Math.min(1, nightW * 0.95 + duskW * 0.35));

  // 台灯开启时夜晚照度显著，白天提供柔和桌面局部暖光
  const lampIntensity = lampEnabled ? 2.4 + nightW * 2.6 + duskW * 1.4 : 0;

  return {
    hours,
    sunPosition: [sunX, sunY, sunZ],
    sunColor,
    sunIntensity,
    ambientColor,
    ambientIntensity,
    skyBgColor,
    envIntensity,
    lightmapWeights: {
      day: dayW,
      dusk: duskW,
      night: nightW,
    },
    sunbeamOpacity,
    exteriorNightFactor: clampedNightFactor,
    screenSpillFactor,
    lampIntensity,
  };
}
