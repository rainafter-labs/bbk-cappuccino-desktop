export interface LogEntry {
  id: number;
  line: string;
}

type Listener = () => void;

const MAX_LOG_ENTRIES = 200;
const FLUSH_INTERVAL_MS = 180;

let nextLogId = 1;
let entriesSnapshot: readonly LogEntry[] = [];
let pendingLines: LogEntry[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

const entryListeners = new Set<Listener>();
const countListeners = new Set<Listener>();

function emitLogChanges(): void {
  for (const listener of countListeners) {
    listener();
  }
  for (const listener of entryListeners) {
    listener();
  }
}

function flushPendingLogs(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (pendingLines.length === 0) return;

  // 新日志排在最前（倒序展示），合并批处理后单次切片，避免高频逐条触发 React 重渲染
  const incoming = pendingLines.reverse();
  pendingLines = [];
  entriesSnapshot = [...incoming, ...entriesSnapshot].slice(0, MAX_LOG_ENTRIES);
  emitLogChanges();
}

function formatLogLine(message: string): string {
  const trimmed = message.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('[')) {
    return trimmed;
  }
  const stamp = new Date().toLocaleTimeString();
  return `[${stamp}] ${trimmed}`;
}

/**
 * 写入一条实时运行日志至独立环形缓冲通道。
 * // Why: 使用 180ms 批处理节流通知与独立外部订阅，防止后端/内核高频打日志时引起设置弹窗或 3D 场景卡顿重渲染。
 */
export function appendAppLog(message: string, options?: { immediate?: boolean }): void {
  const line = formatLogLine(message);
  if (!line) return;
  pendingLines.push({ id: nextLogId++, line });

  if (options?.immediate || (entryListeners.size === 0 && countListeners.size === 0)) {
    // 无人订阅时直接低成本合入缓冲，避免挂起多余定时器
    if (entryListeners.size === 0 && countListeners.size === 0) {
      const incoming = pendingLines.reverse();
      pendingLines = [];
      entriesSnapshot = [...incoming, ...entriesSnapshot].slice(0, MAX_LOG_ENTRIES);
      return;
    }
    flushPendingLogs();
    return;
  }

  if (flushTimer === null) {
    flushTimer = setTimeout(flushPendingLogs, FLUSH_INTERVAL_MS);
  }
}

/** 批量重置日志快照（主要用于测试初始化或清空日志） */
export function setAppLogs(lines: readonly string[]): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  pendingLines = [];
  entriesSnapshot = lines
    .map((raw) => raw.trim())
    .filter(Boolean)
    .slice(0, MAX_LOG_ENTRIES)
    .map((line) => ({ id: nextLogId++, line }));
  emitLogChanges();
}

export function getLogEntries(): readonly LogEntry[] {
  return entriesSnapshot;
}

export function getLogCount(): number {
  return entriesSnapshot.length;
}

export function subscribeLogEntries(listener: Listener): () => void {
  if (pendingLines.length > 0) {
    flushPendingLogs();
  }
  entryListeners.add(listener);
  return () => {
    entryListeners.delete(listener);
  };
}

export function subscribeLogCount(listener: Listener): () => void {
  if (pendingLines.length > 0) {
    flushPendingLogs();
  }
  countListeners.add(listener);
  return () => {
    countListeners.delete(listener);
  };
}
