import { Action } from '@bbk-cappuccino/ui';
import { useState } from 'react';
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

/** WebAudio HRTF 空间化音频与 WebView getUserMedia 摄像头冒烟测试卡片 */
export function SmokeTestsCard({ t }: SmokeTestsCardProps) {
  const [audioSmoke, setAudioSmoke] = useState<WebAudioSmokeResult | null>(null);
  const [cameraSmoke, setCameraSmoke] = useState<CameraSmokeResult | null>(null);

  return (
    <div className="card">
      <div className="card-title">{t.smokeTests}</div>
      <div className="row">
        <Action size="sm" type="button" onClick={async () => setAudioSmoke(await runWebAudioSpatialSmoke())}>
          {t.webaudioSmoke}
        </Action>
        <Action size="sm" type="button" onClick={async () => setCameraSmoke(await runGetUserMediaSmoke())}>
          {t.cameraSmoke}
        </Action>
      </div>
      {audioSmoke && (
        <div className="kv-val">
          WebAudio: ok={String(audioSmoke.ok)} state={audioSmoke.state} rate={audioSmoke.sampleRate}Hz HRTF=
          {String(audioSmoke.hrtfSupported)}
          {audioSmoke.error ? ` err=${audioSmoke.error}` : ''}
        </div>
      )}
      {cameraSmoke && (
        <div className="kv-val">
          Camera: status={cameraSmoke.status} devices={cameraSmoke.videoInputCount}
          {cameraSmoke.resolution ? ` res=${cameraSmoke.resolution}` : ''}
          {cameraSmoke.errorName ? ` (${cameraSmoke.errorName})` : ''}
        </div>
      )}
    </div>
  );
}
