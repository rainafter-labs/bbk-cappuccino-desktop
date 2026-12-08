import type { AudioBufferLike, AudioContextLike } from '@/types';

const FOURCC_RIFF = 0x52494646; // 'RIFF' (大端读取)
const FOURCC_WAVE = 0x57415645; // 'WAVE'
const FOURCC_FMT = 0x666d7420; // 'fmt '
const FOURCC_DATA = 0x64617461; // 'data'

interface ParsedWavPcmInfo {
  audioFormat: number;
  numChannels: number;
  sampleRate: number;
  bitsPerSample: number;
  dataOffset: number;
  dataByteLength: number;
}

/**
 * 修补 FFmpeg 管道输出流式 WAV 的未回填头（`RIFF` / `data` 块长度为 `0xFFFFFFFF` 或 `0`），
 * 使浏览器 `AudioContext.decodeAudioData` 与同步 PCM 解析器均能稳定识别。
 * // Why: FFmpeg 向 `pipe:1` 写入 WAV 时无法 seek 回填长度字段，WebKitGTK GStreamer 后端会直接拒绝解码 `0xFFFFFFFF` 长度流。
 */
export function normalizeStreamingWav(raw: Uint8Array): Uint8Array {
  if (raw.byteLength < 12) return raw;
  const srcView = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (srcView.getUint32(0, false) !== FOURCC_RIFF || srcView.getUint32(8, false) !== FOURCC_WAVE) {
    return raw;
  }

  const out = raw.slice();
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const riffSize = view.getUint32(4, true);
  const expectedRiffSize = out.byteLength - 8;
  if (riffSize === 0xffffffff || riffSize === 0 || riffSize > expectedRiffSize) {
    view.setUint32(4, expectedRiffSize, true);
  }

  let offset = 12;
  while (offset + 8 <= out.byteLength) {
    const chunkId = view.getUint32(offset, false);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadStart = offset + 8;
    const remaining = out.byteLength - payloadStart;

    if (chunkId === FOURCC_DATA) {
      if (chunkSize === 0xffffffff || chunkSize === 0 || chunkSize > remaining) {
        view.setUint32(offset + 4, remaining, true);
      }
      break;
    }

    // 若非 data 块出现非法未定长标记则停止扫描，避免游标溢出死循环
    if (chunkSize === 0xffffffff || chunkSize > remaining) {
      break;
    }
    // RIFF 规范要求奇数尺寸 chunk 后补 1 字节零对齐
    offset = payloadStart + chunkSize + (chunkSize & 1);
  }

  return out;
}

function parsePcmWavHeader(wavBytes: Uint8Array): ParsedWavPcmInfo | null {
  if (wavBytes.byteLength < 44) return null;
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  if (view.getUint32(0, false) !== FOURCC_RIFF || view.getUint32(8, false) !== FOURCC_WAVE) {
    return null;
  }

  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let hasFmt = false;
  let dataOffset = 0;
  let dataByteLength = 0;
  let hasData = false;

  let offset = 12;
  while (offset + 8 <= wavBytes.byteLength) {
    const chunkId = view.getUint32(offset, false);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadStart = offset + 8;
    const remaining = wavBytes.byteLength - payloadStart;

    if (chunkId === FOURCC_FMT) {
      if (chunkSize < 16 || remaining < 16) return null;
      audioFormat = view.getUint16(payloadStart, true);
      numChannels = view.getUint16(payloadStart + 2, true);
      sampleRate = view.getUint32(payloadStart + 4, true);
      bitsPerSample = view.getUint16(payloadStart + 14, true);
      hasFmt = true;
    } else if (chunkId === FOURCC_DATA) {
      dataOffset = payloadStart;
      dataByteLength = chunkSize === 0xffffffff || chunkSize === 0 ? remaining : Math.min(chunkSize, remaining);
      hasData = true;
      break;
    }

    if (chunkSize === 0xffffffff || chunkSize > remaining) {
      break;
    }
    offset = payloadStart + chunkSize + (chunkSize & 1);
  }

  if (!hasFmt || !hasData) return null;
  if (audioFormat !== 1) return null;
  if (numChannels < 1 || numChannels > 8) return null;
  if (sampleRate < 4000 || sampleRate > 192000) return null;
  if (bitsPerSample !== 8 && bitsPerSample !== 16 && bitsPerSample !== 24 && bitsPerSample !== 32) {
    return null;
  }

  return {
    audioFormat,
    numChannels,
    sampleRate,
    bitsPerSample,
    dataOffset,
    dataByteLength,
  };
}

/**
 * 对未压缩 PCM WAV（8/16/24/32-bit LE）执行同步零异步延迟解码并直接写入 `AudioBuffer`。
 * // Why: 绕开 WebKitGTK 异步 `decodeAudioData` 的首键取消竞态与流式头兼容性缺陷，将按键音与合成音频起播延迟降至亚毫秒级。
 */
export function tryDecodePcmWavSync(ctx: AudioContextLike, wavBytes: Uint8Array): AudioBufferLike | null {
  if (typeof ctx.createBuffer !== 'function') return null;

  const info = parsePcmWavHeader(wavBytes);
  if (!info) return null;

  const bytesPerSample = info.bitsPerSample >> 3;
  const frameStride = info.numChannels * bytesPerSample;
  const frameCount = Math.floor(info.dataByteLength / frameStride);
  if (frameCount <= 0) return null;

  const buffer = ctx.createBuffer(info.numChannels, frameCount, info.sampleRate);
  if (typeof buffer.getChannelData !== 'function') return null;

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < info.numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  let pos = info.dataOffset;

  if (info.bitsPerSample === 16) {
    for (let i = 0; i < frameCount; i++) {
      for (let ch = 0; ch < info.numChannels; ch++) {
        channels[ch]![i] = view.getInt16(pos, true) / 32768;
        pos += 2;
      }
    }
  } else if (info.bitsPerSample === 8) {
    for (let i = 0; i < frameCount; i++) {
      for (let ch = 0; ch < info.numChannels; ch++) {
        channels[ch]![i] = (wavBytes[pos]! - 128) / 128;
        pos += 1;
      }
    }
  } else if (info.bitsPerSample === 24) {
    for (let i = 0; i < frameCount; i++) {
      for (let ch = 0; ch < info.numChannels; ch++) {
        const b0 = wavBytes[pos]!;
        const b1 = wavBytes[pos + 1]!;
        const b2 = wavBytes[pos + 2]!;
        const signed = ((b0 | (b1 << 8) | (b2 << 16)) << 8) >> 8;
        channels[ch]![i] = signed / 8388608;
        pos += 3;
      }
    }
  } else {
    for (let i = 0; i < frameCount; i++) {
      for (let ch = 0; ch < info.numChannels; ch++) {
        channels[ch]![i] = view.getInt32(pos, true) / 2147483648;
        pos += 4;
      }
    }
  }

  return buffer;
}
