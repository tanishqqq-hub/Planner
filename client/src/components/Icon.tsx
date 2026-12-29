/** Stroke icon set ported from planner.html (24×24, stroke 1.75). */
export const PATHS: Record<string, string> = {
  menu: 'M4 6h16M4 12h16M4 18h16',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
  chart: 'M4 20V4M4 20h16M9 16v-5M14 16V8M19 16v-9',
  target: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8z',
  repeat: 'M4 11V8h14l-3-3M20 13v3H6l3 3',
  check: 'M4 12l5 5L20 6',
  circle: 'M12 4a8 8 0 100 16 8 8 0 000-16z',
  dumbbell: 'M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12',
  drop: 'M12 3s6 7 6 11a6 6 0 01-12 0c0-4 6-11 6-11z',
  moon: 'M20 14A8 8 0 1110 4a7 7 0 0010 10z',
  book: 'M4 4h6l2 2 2-2h6v15h-6l-2 2-2-2H4zM12 6v15',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  pen: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  flag: 'M5 21V4h13l-3 4 3 4H5',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  db: 'M5 6c0-4 14-4 14 0s-14 4-14 0v12c0 4 14 4 14 0V6M5 12c0 4 14 4 14 0',
  plus: 'M12 5v14M5 12h14',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  down: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  play: 'M8 5l11 7-11 7z',
  x: 'M6 6l12 12M18 6L6 18',
  pause: 'M9 5v14M15 5v14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-5-5',
  food: 'M4 3v8a3 3 0 003 3v7M7 3v6M10 3v6M17 3c-1.5 2-2 4-2 6h4c0-2-.5-4-2-6zM17 9v12',
  fire: 'M12 3s5 4 5 9a5 5 0 01-10 0c0-2 1-3 1-3s1 2 2 2c0-3 2-6 2-8z',
  sunrise: 'M4 18h16M12 4v5M7 9l2 2M17 9l-2 2M6 18a6 6 0 0112 0',
  scale: 'M4 20h16M6 20l2-12h8l2 12M9 8a3 3 0 016 0',
  bell: 'M6 9a6 6 0 1112 0c0 5 2 6 2 6H4s2-1 2-6zM10 20a2 2 0 004 0',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  upload: 'M12 21V9M7 14l5-5 5 5M5 3h14',
  inbox: 'M4 13h4l2 3h4l2-3h4M4 13l2-8h12l2 8v6H4z',
  zap: 'M13 2L4 14h6l-1 8 9-12h-6l1-8z',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  archive: 'M3 7h18v4H3zM5 11v10h14V11M10 15h4',
  refresh: 'M4 12a8 8 0 0114-5M20 12a8 8 0 01-14 5M18 4v4h-4M6 20v-4h4',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 9a3 3 0 100 6 3 3 0 000-6z',
  flask: 'M9 3h6M10 3v6L5 20h14L14 9V3M8 15h8',
};

export type IconName = keyof typeof PATHS | string;

export function Icon({ name, size = 17, className = '' }: { name: IconName; size?: number; className?: string }) {
  const d = PATHS[name] ?? PATHS.circle;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={d} />
    </svg>
  );
}
