const paths = {
  power: 'M12 2v10m4-7a8 8 0 1 1-8 0',
  play: 'M8 5l12 7-12 7V5Z',
  pause: 'M9 5v14m6-14v14',
  restart: 'M20 10a8 8 0 1 0-.8 6M20 4v6h-6',
  camera: 'M4 7h4l2-3h4l2 3h4v13H4V7Zm11 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  sound: 'M4 9h4l5-4v14l-5-4H4Zm12.5.3a4 4 0 0 1 0 5.4m2.5-8a7.5 7.5 0 0 1 0 10.6',
  muted: 'M4 9h4l5-4v14l-5-4H4Zm12 0 5 6m0-6-5 6',
  display: 'M3 5h18v12H3Zm9 12v4m-4 0h8',
  settings: 'M4 7h16M4 17h16M9 4v6m6 4v6',
  more: 'M5 12h.02m6.98 0h.02m6.98 0h.02',
};

export function ToolbarIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3.25 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
