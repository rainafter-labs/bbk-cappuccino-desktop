import {
  Camera,
  ChevronDown,
  Ellipsis,
  Monitor,
  Pause,
  Play,
  Power,
  RotateCw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
} from 'lucide-react';

const TOOLBAR_ICONS = {
  power: Power,
  play: Play,
  pause: Pause,
  restart: RotateCw,
  camera: Camera,
  sound: Volume2,
  muted: VolumeX,
  display: Monitor,
  settings: SlidersHorizontal,
  more: Ellipsis,
  chevronDown: ChevronDown,
  close: X,
} as const satisfies Record<string, LucideIcon>;

export type ToolbarIconName = keyof typeof TOOLBAR_ICONS;

export function ToolbarIcon({ name, className }: { name: ToolbarIconName; className?: string }) {
  const IconComponent = TOOLBAR_ICONS[name];
  return <IconComponent aria-hidden="true" strokeWidth={name === 'more' ? 2.6 : 1.85} className={className} />;
}
