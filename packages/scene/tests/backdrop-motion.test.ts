import { describe, expect, it } from 'vitest';
import { BackdropMotion } from '@/pipeline/backdropMotion';

describe('机身运动时的玻璃背景', () => {
  const start = { x: 10, y: 30, width: 90, height: 70 };
  it('首帧完整刷新，移出工具栏时包含此前显示过的机身范围', () => {
    const motion = new BackdropMotion();
    expect(motion.damage(start)).toBeNull();
    expect(motion.damage({ x: 130, y: 10, width: 50, height: 20 })).toEqual({
      x: 10,
      y: 10,
      width: 170,
      height: 90,
    });
    expect(motion.damage(null)).toBeNull();
    expect(motion.damage(start)).toBeNull();
  });

  it('首帧不受空闲时间影响，稳定的 60Hz 与 120Hz 输入都逐帧取样', () => {
    for (const hz of [60, 120]) {
      const motion = new BackdropMotion();
      motion.damage(start);
      expect(motion.shouldDefer(10, 10, true)).toBe(false);
      for (let i = 1; i <= hz; i++) expect(motion.shouldDefer(10 + i / hz, 1 / hz, true)).toBe(false);
    }
  });

  it('发生长帧后最多合并相邻一帧，低帧率与停稳时仍立即取样', () => {
    const motion = new BackdropMotion();
    motion.damage(start);
    expect(motion.shouldDefer(0, 0, true)).toBe(false);
    expect(motion.shouldDefer(0.04, 0.04, true)).toBe(false);
    expect(motion.shouldDefer(0.056, 0.016, true)).toBe(true);
    expect(motion.shouldDefer(0.072, 0.016, true)).toBe(false);
    expect(motion.shouldDefer(0.088, 0.016, false)).toBe(false);
    expect(motion.shouldDefer(0.104, 0.016, true)).toBe(false);
  });
});
