import { StrictMode, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { setGlassRendering } from '@bbk-cappuccino/ui';
import { App } from '@/App';
import { getGlassMode, subscribeGlassMode } from '@/glassMode';
import '@/glass-utilities.css';
import '@bbk-cappuccino/ui/styles.css';
import '@/styles.css';
import '@/styles-p2.css';

setGlassRendering(getGlassMode());

function DesktopRoot() {
  return <App glassRendering={useSyncExternalStore(subscribeGlassMode, getGlassMode)} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DesktopRoot />
  </StrictMode>,
);
