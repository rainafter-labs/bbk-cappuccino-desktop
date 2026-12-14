import { useState } from 'react';
import { PanelButton } from '@bbk-cappuccino/ui';
import {
  type CameraSmokeResult,
  runGetUserMediaSmoke,
  runWebAudioSpatialSmoke,
  type WebAudioSmokeResult,
} from '@/diagnostics';
import { MESSAGES, type Locale } from '@/i18n';

export interface SmokeTestsCardProps {
  t: (typeof MESSAGES)[Locale];
}

/** 音频与摄像头快速检测分组 */
export function SmokeTestsCard({ t }: SmokeTestsCardProps) {
  const [audioSmoke, setAudioSmoke] = useState<WebAudioSmokeResult | null>(null);
  const [cameraSmoke, setCameraSmoke] = useState<CameraSmokeResult | null>(null);

  return (
    <section className="lg-group">
      <div className="lg-group-header">
        <h3 className="lg-group-title">{t.smokeTests}</h3>
      </div>
      <div className="lg-group-list">
        <div className="lg-action-row">
          <PanelButton size="xs" onClick={async () => setAudioSmoke(await runWebAudioSpatialSmoke())}>
            {t.webaudioSmoke}
          </PanelButton>
          <PanelButton size="xs" onClick={async () => setCameraSmoke(await runGetUserMediaSmoke())}>
            {t.cameraSmoke}
          </PanelButton>
        </div>
        {audioSmoke && (
          <div className="mono-small">
            Audio: {audioSmoke.ok ? 'ok' : 'fail'} · {audioSmoke.state} · {audioSmoke.sampleRate}Hz · HRTF=
            {String(audioSmoke.hrtfSupported)}
            {audioSmoke.error ? ` · ${audioSmoke.error}` : ''}
          </div>
        )}
        {cameraSmoke && (
          <div className="mono-small">
            Camera: {cameraSmoke.status} · devices={cameraSmoke.videoInputCount}
            {cameraSmoke.status === 'api_missing' && ` · ${t.cameraApiMissing}`}
            {cameraSmoke.resolution ? ` · ${cameraSmoke.resolution}` : ''}
            {cameraSmoke.errorName ? ` (${cameraSmoke.errorName})` : ''}
          </div>
        )}
      </div>
    </section>
  );
}
