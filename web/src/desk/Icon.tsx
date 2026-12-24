const PATHS = {
  ask: "M3.6 4.2a2.4 2.4 0 114 1.8C6.6 6.7 6 7 6 8M6 9.8v.9",
  full: "M1.5 4.5v-3h3M7.5 1.5h3v3M10.5 7.5v3h-3M4.5 10.5h-3v-3", back: "M4.5 1.5v3h-3M10.5 4.5h-3v-3M7.5 10.5v-3h3M1.5 7.5h3v3",
  right: "M1.5 1.5h9v9h-9zM6.5 1.5v9M8.5 4.5v3M7 6h3", below: "M1.5 1.5h9v9h-9zM1.5 6.5h9M4.5 8.5h3", close: "M2.5 2.5l7 7M9.5 2.5l-7 7",
  link: "M5 7l2-2M5.5 3.5l1-1a2.1 2.1 0 013 3l-1 1M6.5 8.5l-1 1a2.1 2.1 0 01-3-3l1-1", find: "M5 1.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM7.5 7.5l3 3",
};
export const Icon = ({ of }: { of: keyof typeof PATHS }) => <svg className="ic" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" aria-hidden="true"><path d={PATHS[of]} /></svg>;
