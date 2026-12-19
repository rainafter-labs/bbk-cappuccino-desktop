import { describe, expect, it, vi } from 'vitest';
import { SceneBackdrop, type SceneView } from '@/sceneBackdrop';

function setup() {
  const backdrop = new SceneBackdrop();
  const source = { width: 1600, height: 1200 } as HTMLCanvasElement;
  const drawImage = vi.fn<CanvasRenderingContext2D['drawImage']>();
  const viewport = { left: 12, top: 20, right: 812, bottom: 620, width: 800, height: 600 };
  const mirror = {
    width: 0,
    height: 0,
    isConnected: true,
    getContext: () => ({ drawImage }),
    getBoundingClientRect: () => ({ ...viewport }),
  } as unknown as HTMLCanvasElement;
  const button: SceneView = { visible: true, sceneBox: { left: 512, top: 30, right: 612, bottom: 80 } };
  const other: SceneView = { visible: true, sceneBox: { left: 710, top: 30, right: 800, bottom: 80 } };
  const views = [button, other];
  const lcd = { x: 980, y: 1080, width: 260, height: 120 };
  const update = () => backdrop.update(source, mirror, lcd, views);
  return { backdrop, source, mirror, viewport, drawImage, button, other, views, update };
}

describe('场景玻璃随帧更新', () => {
  it('LCD 末帧位于当前玻璃外时，新弹层只请求一次完整底图', () => {
    const { backdrop, mirror, source, update, views } = setup();
    const request = vi.fn<() => void>();
    update();
    expect(backdrop.update(source, mirror, { x: 0, y: 0, width: 100, height: 100 }, views, request)).toBe(false);
    expect(request).not.toHaveBeenCalled();
    backdrop.reveal();
    backdrop.reveal();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('首帧建立完整镜像，连续 LCD 更新逐帧取样，只刷新相交控件', () => {
    const { update, drawImage, source, button, other } = setup();
    expect(update()).toBe(true);
    expect(drawImage).toHaveBeenLastCalledWith(source, 0, 0, 1600, 1200, 0, 0, 640, 480);
    other.repaint = false;
    for (let i = 0; i < 120; i++) {
      button.repaint = false;
      expect(update()).toBe(true);
      expect(button.repaint).toBe(true);
      expect(other.repaint).toBe(false);
    }
    expect(drawImage).toHaveBeenCalledTimes(121);
    expect(drawImage).toHaveBeenLastCalledWith(source, 1000, 20, 200, 100, 400, 8, 80, 40);
  });

  it('没有重叠或控件隐藏时跳过复制，停稳后同步最后一帧', () => {
    const { backdrop, source, mirror, update, views, button, other, drawImage } = setup();
    update();
    button.repaint = other.repaint = false;
    expect(backdrop.update(source, mirror, { x: 980, y: 0, width: 260, height: 120 }, views)).toBe(false);
    button.visible = false;
    expect(update()).toBe(false);
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(button.repaint || other.repaint).toBe(false);
    expect(backdrop.update(source, mirror, null, views)).toBe(true);
    expect(button.repaint).toBe(false);
    expect(other.repaint).toBe(true);
    expect(drawImage).toHaveBeenCalledTimes(2);
  });

  it('合并多处玻璃的复制范围，按镜像像素向外取整并裁到视口内', () => {
    const { backdrop, source, mirror, views, drawImage, button, other, update } = setup();
    update();
    button.sceneBox = { left: 510.2, top: -6, right: 610, bottom: 75 };
    other.sceneBox = { left: 720, top: 35, right: 840, bottom: 80 };
    expect(backdrop.update(source, mirror, { x: 0, y: 0, width: 1600, height: 1200 }, views)).toBe(true);
    expect(drawImage).toHaveBeenCalledTimes(2);
    expect(drawImage).toHaveBeenLastCalledWith(source, 995, 0, 605, 120, 398, 0, 242, 48);
  });

  it('视口尺寸变化时重建完整镜像，按 CSS 坐标取样，卸载后回退普通背景', () => {
    const { backdrop, viewport, mirror, source, update, button, drawImage } = setup();
    expect(backdrop.sample(button.sceneBox!)).toBeNull();
    update();
    viewport.width = 900;
    viewport.right = 912;
    update();
    expect(drawImage).toHaveBeenLastCalledWith(source, 0, 0, 1600, 1200, 0, 0, 640, 480);
    expect(backdrop.sample(button.sceneBox!)).toEqual({
      canvas: mirror,
      revision: 2,
      x: 500 / 900,
      y: 540 / 600,
      width: 100 / 900,
      height: 50 / 600,
      density: 640 / 900,
    });
    Object.defineProperty(mirror, 'isConnected', { value: false });
    expect(backdrop.sample(button.sceneBox!)).toBeNull();
  });
});
