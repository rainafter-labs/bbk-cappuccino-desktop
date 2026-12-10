const ICON_PATHS = {
  power: 'M12 2.75v8.5m4.95-5.7a8 8 0 1 1-9.9 0',
  play: 'M7.5 5.25 18.5 12 7.5 18.75V5.25Z',
  pause: 'M8.5 5.25v13.5m7-13.5v13.5',
  restart: 'M20 11a8 8 0 1 1-2.34-5.66L20 7.7M20 3.5v4.2h-4.2',
  camera:
    'M4 8a2 2 0 0 1 2-2h2.2l1.4-2h4.8l1.4 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8Zm8 7.5a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5Z',
  sound: 'M4.5 9.5h3.75L13 5.5v13l-4.75-4H4.5v-5Zm11.75.25a3.75 3.75 0 0 1 0 4.5m2.5-7a7.25 7.25 0 0 1 0 9.5',
  muted: 'M4.5 9.5h3.75L13 5.5v13l-4.75-4H4.5v-5Zm12 0 4.5 5m0-5-4.5 5',
  display:
    'M3.5 5.5A1.5 1.5 0 0 1 5 4h14a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 19 17H5a1.5 1.5 0 0 1-1.5-1.5v-10ZM12 17v3m-4 0h8',
  settings: 'M4 7h16M4 17h16M9 4.5v5m6 5v5',
  more: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
  chevronDown: 'm6.5 9.5 5.5 5.5 5.5-5.5',
  close: 'M18 6 6 18M6 6l12 12',
} as const;

export type ToolbarIconName = keyof typeof ICON_PATHS;

export function ToolbarIcon({ name, className }: { name: ToolbarIconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
