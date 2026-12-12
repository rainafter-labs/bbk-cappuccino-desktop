import { useCallback, useEffect, useRef } from 'react';
import { WebAudioEngine } from '@bbk-cappuccino/audio';
import { getAppStoreSnapshot, useAppStore } from '@/stores/useAppStore';

/**
 * 托管 WebAudio 空间音频引擎的生命周期、音量同步与用户手势解锁。
 * // Why: 将 WebAudioEngine 托管在 useRef + useEffect 中而非 useMemo，避免 React 19 StrictMode 双重挂载先 dispose 单例导致永久静音。
 */
export function useAudioEngineLifecycle() {
  const masterVolume = useAppStore((s) => s.masterVolume);
  const muted = useAppStore((s) => s.muted);
  const audioEngineRef = useRef<WebAudioEngine | null>(null);

  const getAudioEngine = useCallback(() => {
    if (!audioEngineRef.current || audioEngineRef.current.isDisposed) {
      const initial = getAppStoreSnapshot();
      audioEngineRef.current = new WebAudioEngine({
        initialVolume: initial.masterVolume,
        initialMuted: initial.muted,
      });
    }
    return audioEngineRef.current;
  }, []);

  useEffect(() => {
    const engine = getAudioEngine();
    const snap = getAppStoreSnapshot();
    engine.setMasterVolume(snap.masterVolume);
    engine.setMuted(snap.muted);
    return () => {
      if (audioEngineRef.current === engine) {
        audioEngineRef.current = null;
      }
      void engine.dispose();
    };
  }, [getAudioEngine]);

  useEffect(() => {
    const engine = getAudioEngine();
    engine.setMasterVolume(masterVolume);
    engine.setMuted(muted);
  }, [getAudioEngine, masterVolume, muted]);

  const unlockAudio = useCallback(() => {
    void getAudioEngine()
      .unlock()
      .catch(() => {});
  }, [getAudioEngine]);

  const stopAllAudio = useCallback(() => {
    audioEngineRef.current?.stopAll();
  }, []);

  return { audioEngineRef, getAudioEngine, unlockAudio, stopAllAudio };
}
