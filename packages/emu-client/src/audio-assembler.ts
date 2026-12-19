import { AUDIO_FMT_WAV, parseAudioBytes, ProtocolError } from '@bbk-cappuccino/protocol';
import type { EmuAudioCommand } from '@/transport';

/** Sidecar 按顺序发送同一首曲目的所有分块，每个连接至多保留一首未完成的 WAV。 */
export class AudioAssembler {
  private pending: { id: string; bytes: Uint8Array; received: number } | null = null;

  reset(): void {
    this.pending = null;
  }

  accept(cmd: EmuAudioCommand): EmuAudioCommand | null {
    if (cmd.type !== 'audio_load') {
      if (cmd.type === 'audio_play' && this.pending?.id === cmd.id) {
        this.reset();
        throw new ProtocolError('Incomplete WAV before audio_play');
      }
      return cmd;
    }
    const previous = this.pending;
    this.reset();
    const chunk = parseAudioBytes(cmd.fmt, cmd.audioBytes);
    if (!chunk) return cmd;
    const current = chunk.offset === 0 ? { id: cmd.id, bytes: new Uint8Array(chunk.total), received: 0 } : previous;
    if (
      !current ||
      current.id !== cmd.id ||
      current.bytes.length !== chunk.total ||
      current.received !== chunk.offset
    ) {
      throw new ProtocolError('Out-of-order WAV chunk');
    }
    current.bytes.set(chunk.data, chunk.offset);
    current.received += chunk.data.length;
    if (current.received < chunk.total) {
      this.pending = current;
      return null;
    }
    return { ...cmd, fmt: AUDIO_FMT_WAV, audioBytes: current.bytes };
  }
}
