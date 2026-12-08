import { save as saveDialog } from '@tauri-apps/plugin-dialog';
import { commands } from '@/bindings';

/**
 * 将模拟器截屏载荷（PNG 或 RGB24）保存为本地 PNG 文件：
 * - Tauri 桌面环境下调用原生文件保存对话框并经 Rust 校验落盘；
 * - 纯浏览器 / Mock 模式下触发下载。
 */
export async function saveScreenshotPayload(
  isTauriEnv: boolean,
  data: { width: number; height: number; fmt: number; data: Uint8Array },
  onSaved: () => void,
  onFailed: (reason: string) => void,
): Promise<void> {
  try {
    let pngBytes = data.data;
    if (data.fmt === 0) {
      // 将 Mock 模式返回的 RGB24 原始帧转换为标准 PNG 再写出
      const canvas = document.createElement('canvas');
      canvas.width = data.width;
      canvas.height = data.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      const img = ctx.createImageData(data.width, data.height);
      for (let i = 0, s = 0, d = 0; i < data.width * data.height; i++, s += 3, d += 4) {
        img.data[d] = data.data[s]!;
        img.data[d + 1] = data.data[s + 1]!;
        img.data[d + 2] = data.data[s + 2]!;
        img.data[d + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('PNG encode failed');
      pngBytes = new Uint8Array(await blob.arrayBuffer());
    }

    if (isTauriEnv) {
      const target = await saveDialog({
        defaultPath: `bbk-i518-${Date.now()}.png`,
        filters: [{ name: 'PNG Image', extensions: ['png'] }],
      });
      if (!target) return;
      await commands.saveScreenshotFile(target, Array.from(pngBytes));
      onSaved();
      return;
    }

    const blobCopy = new Uint8Array(pngBytes.byteLength);
    blobCopy.set(pngBytes);
    const url = URL.createObjectURL(new Blob([blobCopy.buffer], { type: 'image/png' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `bbk-i518-${Date.now()}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onSaved();
  } catch (err) {
    onFailed(String(err));
  }
}
