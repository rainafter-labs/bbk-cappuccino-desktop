/**
 * 上游同步工具公共路径常量、哈希校验、版本约束解析与文件操作工具。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parse as parseToml } from 'smol-toml';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const UPSTREAMS_TOML = path.join(REPO_ROOT, 'upstreams.toml');
export const LOCAL_TOML = path.join(REPO_ROOT, 'upstreams.local.toml');
export const LOCAL_EXAMPLE_TOML = path.join(REPO_ROOT, 'upstreams.local.toml.example');
export const VENDOR_DIR = path.join(REPO_ROOT, 'vendor');

export const SUPPORTED_TARGET_TRIPLES = [
  'x86_64-unknown-linux-gnu',
  'aarch64-unknown-linux-gnu',
  'x86_64-apple-darwin',
  'aarch64-apple-darwin',
  'x86_64-pc-windows-msvc',
];

/** 探测目标 Rust 三元组（支持通过 `BBK_TARGET_TRIPLE` 显式覆盖以用于交叉编译） */
export function detectTargetTriple() {
  const override = process.env.BBK_TARGET_TRIPLE?.trim();
  if (override) {
    if (!SUPPORTED_TARGET_TRIPLES.includes(override)) {
      throw new Error(`Unsupported BBK_TARGET_TRIPLE: ${override}`);
    }
    return override;
  }
  const platform = os.platform();
  const arch = os.arch();
  const rustArch = arch === 'x64' ? 'x86_64' : arch === 'arm64' ? 'aarch64' : arch;
  if (platform === 'linux') return `${rustArch}-unknown-linux-gnu`;
  if (platform === 'darwin') return `${rustArch}-apple-darwin`;
  if (platform === 'win32') return `${rustArch}-pc-windows-msvc`;
  throw new Error(`Unsupported host platform: ${platform}-${arch}`);
}

/** 计算内存缓冲区的 SHA-256 小写十六进制摘要 */
export function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** 计算磁盘文件的 SHA-256 小写十六进制摘要 */
export async function sha256File(filePath) {
  const data = await fsp.readFile(filePath);
  return sha256Buffer(data);
}

/** 解析严格的 `MAJOR.MINOR` 版本字符串 */
export function parseMajorMinor(ver) {
  const m = String(ver)
    .trim()
    .match(/^(\d+)\.(\d+)$/);
  if (!m) throw new Error(`Invalid MAJOR.MINOR version: ${ver}`);
  return [Number(m[1]), Number(m[2])];
}

/** 校验协议版本是否满足 `^MAJOR.MINOR` 兼容约束 */
export function satisfiesProtocolCaret(versionStr, rangeStr) {
  const [maj, min] = parseMajorMinor(versionStr);
  const trimmed = String(rangeStr).trim();
  if (!trimmed.startsWith('^')) {
    throw new Error(`Unsupported protocol range format (expected ^MAJOR.MINOR): ${rangeStr}`);
  }
  const [reqMaj, reqMin] = parseMajorMinor(trimmed.slice(1));
  return maj === reqMaj && min >= reqMin;
}

/** 校验 Blender 资产清单主版本号是否满足 `^MAJOR` 约束 */
export function satisfiesManifestCaret(versionNum, rangeStr) {
  const trimmed = String(rangeStr).trim();
  if (!trimmed.startsWith('^')) {
    throw new Error(`Unsupported manifest range format (expected ^MAJOR): ${rangeStr}`);
  }
  const reqMaj = Number(trimmed.slice(1));
  return Number(versionNum) === reqMaj;
}

/** 提取 `sha256:<hex>` 规范中的小写摘要 */
export function normalizeSha256Spec(spec) {
  const s = String(spec).trim();
  if (!s.startsWith('sha256:')) {
    throw new Error(`Expected sha256:<hex> spec, got: ${spec}`);
  }
  return s.slice('sha256:'.length).toLowerCase();
}

/** 读取并解析 JSON 文件，统一处理 UTF-8 解码与反序列化 */
export async function readJsonFile(filePath) {
  const raw = await fsp.readFile(filePath, 'utf8');
  return JSON.parse(raw);
}

/** 若 TOML 文件存在则读取解析，否则返回 null */
export async function readTomlIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const raw = await fsp.readFile(filePath, 'utf8');
  return parseToml(raw);
}

/** 通过 HTTP GET 下载远端制品至本地临时路径（自动跟随重定向） */
export async function downloadToFile(url, destPath) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const arrBuf = await res.arrayBuffer();
  await fsp.mkdir(path.dirname(destPath), { recursive: true });
  await fsp.writeFile(destPath, Buffer.from(arrBuf));
}

/** 递归复制目录内容到目标位置 */
export async function copyDirRecursive(src, dest) {
  await fsp.mkdir(dest, { recursive: true });
  const entries = await fsp.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      await fsp.copyFile(srcPath, destPath);
    }
  }
}
