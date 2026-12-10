import { setGlassRendering } from '@bbk-cappuccino/ui';
import { useAppStore } from '@/stores/useAppStore';

const reduceTransparency = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

export function getGlassMode() {
  const { hydrated, quality, sceneMode } = useAppStore.getState();
  return (
    hydrated &&
    quality !== 'classic2d' &&
    sceneMode !== 'classic2d' &&
    !reduceTransparency.matches &&
    !reduceMotion.matches
  );
}

export function subscribeGlassMode(onChange: () => void) {
  const sync = () => {
    setGlassRendering(getGlassMode());
    onChange();
  };
  const unsubscribe = useAppStore.subscribe(sync);
  reduceTransparency.addEventListener('change', sync);
  reduceMotion.addEventListener('change', sync);
  return () => {
    unsubscribe();
    reduceTransparency.removeEventListener('change', sync);
    reduceMotion.removeEventListener('change', sync);
  };
}

// Why: 指针移动不修改选项底色，方向键仍需要可见的当前项。
const usePointer = () => {
  document.documentElement.dataset.glassInput = 'pointer';
};

window.addEventListener('pointerdown', usePointer, { passive: true });
window.addEventListener('pointermove', usePointer, { passive: true });
window.addEventListener(
  'keydown',
  (event) => {
    if (['Tab', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      document.documentElement.dataset.glassInput = 'keyboard';
    }
  },
  true,
);
