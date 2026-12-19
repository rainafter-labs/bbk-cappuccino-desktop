import type { ScissorRect } from '@/pipeline/renderCoordinator';

/** 仅合并连续运动帧。LCD 独立更新、首次绘制和停稳帧始终即时同步。 */
export class BackdropMotion {
  private previous: ScissorRect | null = null;
  private busyUntil = 0;
  private deferred = false;
  private moving = false;

  shouldDefer(now: number, delta: number, moving: boolean): boolean {
    // Why: 连续运动中出现长帧时，短暂让出相邻快帧的合成开销。
    // 已经较慢的帧直接取样，且不允许连续跳过两帧。
    if (!moving) this.busyUntil = 0;
    if (moving && this.moving && delta > 1 / 45) this.busyUntil = now + 0.5;
    this.moving = moving;
    this.deferred = !!this.previous && moving && !this.deferred && now < this.busyUntil && delta <= 1 / 45;
    return this.deferred;
  }

  damage(current: ScissorRect | null): ScissorRect | null {
    // Why: 机身移出玻璃时还要擦除上一次实际取样的位置。
    const previous = this.previous;
    this.previous = current;
    if (!previous || !current) return null;
    const x = Math.min(previous.x, current.x);
    const y = Math.min(previous.y, current.y);
    return {
      x,
      y,
      width: Math.max(previous.x + previous.width, current.x + current.width) - x,
      height: Math.max(previous.y + previous.height, current.y + current.height) - y,
    };
  }
}
