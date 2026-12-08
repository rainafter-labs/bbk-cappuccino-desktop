/**
 * 异步等待指定毫秒数。
 * 供延迟采样、WebAudio 冒烟及自动基准测试复用。
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 将浮点数四舍五入到指定小数位，避免直接拼装字符串导致报告字段类型退化。
 */
export function roundNumber(value: number, digits = 2): number {
  return Number(value.toFixed(digits));
}
