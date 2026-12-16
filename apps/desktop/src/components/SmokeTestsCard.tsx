import { useState } from 'react';
import {
  type CameraSmokeResult,
  runGetUserMediaSmoke,
  runWebAudioSpatialSmoke,
  type WebAudioSmokeResult,
} from '@/diagnostics';
import { SettingsActionRow, SettingsGroup } from '@/components/settings/IosSettingsPrimitives';
import { MESSAGES, type Locale } from '@/i18n';

export interface SmokeTestsCardProps {
  t: (typeof MESSAGES)[Locale];
  highlightAnchor?: string | null;
}

/** 音频与摄像头快速检测分组（纯 iOS 列表操作行） */
export function SmokeTestsCard({ t, highlightAnchor }: SmokeTestsCardProps) {
  const [audioSmoke, setAudioSmoke] = useState<WebAudioSmokeResult | null>(null);
  const [cameraSmoke, setCameraSmoke] = useState<CameraSmokeResult | null>(null);

  const audioResultText = audioSmoke
    ? `${audioSmoke.ok ? 'ok' : 'fail'} · ${audioSmoke.state} · ${audioSmoke.sampleRate}Hz · HRTF=${String(
        audioSmoke.hrtfSupported,
      )}${audioSmoke.error ? ` · ${audioSmoke.error}` : ''}`
    : undefined;

  const cameraResultText = cameraSmoke
    ? `${cameraSmoke.status} · devices=${cameraSmoke.videoInputCount}${
        cameraSmoke.status === 'api_missing' ? ` · ${t.cameraApiMissing}` : ''
      }${cameraSmoke.resolution ? ` · ${cameraSmoke.resolution}` : ''}${
        cameraSmoke.errorName ? ` (${cameraSmoke.errorName})` : ''
      }`
    : undefined;

  return (
    <SettingsGroup
      title={t.smokeTests}
      anchor="diagnostics-smoke"
      highlighted={highlightAnchor === 'diagnostics-smoke'}
    >
      <SettingsActionRow
        label={t.webaudioSmoke}
        description={audioResultText}
        tone="accent"
        onClick={() => void runWebAudioSpatialSmoke().then(setAudioSmoke)}
      />
      <SettingsActionRow
        label={t.cameraSmoke}
        description={cameraResultText}
        tone="accent"
        onClick={() => void runGetUserMediaSmoke().then(setCameraSmoke)}
      />
    </SettingsGroup>
  );
}
