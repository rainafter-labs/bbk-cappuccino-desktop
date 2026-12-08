import { PROTOCOL_MAJOR, PROTOCOL_MINOR } from '@/constants';
import { ProtocolError } from '@/types';

const VERSION_RE = /^([0-9]+)\.([0-9]+)$/;

/**
 * 解析严格的 `MAJOR.MINOR` 版本字符串。
 */
export function parseVersion(ver: string): [number, number] {
  if (typeof ver !== 'string') {
    throw new ProtocolError(`Protocol version must be a string, got ${typeof ver}`);
  }
  const m = VERSION_RE.exec(ver.trim());
  if (!m) {
    throw new ProtocolError(`Invalid protocol version string: ${JSON.stringify(ver)}`);
  }
  return [Number(m[1]), Number(m[2])];
}

/**
 * 判断实际版本是否满足 `^MAJOR.MINOR` 兼容约束。
 */
export function satisfiesCaret(actual: string, constraint: string): boolean {
  const trimmed = constraint.trim();
  if (!trimmed.startsWith('^')) {
    throw new ProtocolError(`Invalid caret constraint: ${JSON.stringify(constraint)}`);
  }
  const [actMaj, actMin] = parseVersion(actual);
  const [reqMaj, reqMin] = parseVersion(trimmed.slice(1));
  return actMaj === reqMaj && actMin >= reqMin;
}

/**
 * 在客户端支持区间 `[clientMin, clientMax]` 与服务端版本号之间完成协议版本协商。
 */
export function negotiateVersion(
  clientMin: string,
  clientMax: string,
  serverMajor = PROTOCOL_MAJOR,
  serverMinor = PROTOCOL_MINOR,
): string {
  const [minMaj, minMin] = parseVersion(clientMin);
  const [maxMaj, maxMin] = parseVersion(clientMax);
  if (minMaj > maxMaj || (minMaj === maxMaj && minMin > maxMin)) {
    throw new ProtocolError(`Invalid client version range: ${clientMin} > ${clientMax}`);
  }
  if (serverMajor < minMaj || serverMajor > maxMaj) {
    throw new ProtocolError(
      `Incompatible protocol MAJOR version: client=[${clientMin}, ${clientMax}], server=${serverMajor}.${serverMinor}`,
    );
  }
  if (minMaj === serverMajor && minMin > serverMinor) {
    throw new ProtocolError(
      `Client requires newer protocol MINOR version ${clientMin} than server ${serverMajor}.${serverMinor}`,
    );
  }
  const negMinor = maxMaj > serverMajor ? serverMinor : Math.min(serverMinor, maxMin);
  return `${serverMajor}.${negMinor}`;
}
