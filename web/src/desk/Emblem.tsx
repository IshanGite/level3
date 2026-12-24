// One small drawing per desk, on a 24 by 24 grid: each shows what its desk is about.
const D: Record<string, [string, string?]> = {
  MARKET: ["M3 6h12M3 10h7M3 14h16M3 18h10", "M18 5v2M13 9v2M21.5 13v2M16 17v2"],
  UNIVERSE: ["M12 3a9 9 0 100 18 9 9 0 000-18zM2 15.5c5 2.5 15-3 20-7", "M12 11.2v1.6M7 8.2v1M16.5 15.6v1M9 16.5v1M15.5 7v1"],
  CREDIT: ["M3 5h5v4h4v5h4v6", "M19 5v8M16.5 10.5L19 13l2.500-2.500"],
  CONTAGION: ["M12 4l7 4v8l-7 4-7-4V8zM12 12l7-4M12 12v8M12 12L5 8", "M12 10.500v3M10.500 12h3"],
  VENTURE: ["M4 20V13c0-3 8-2 8-6V4M20 20v-5c0-3-8-2-8-6", "M9.500 6L12 3.500 14.500 6"],
  COMPANY: ["M6 4v16M12 7v13M18 3v14", "M4.500 8h3v7h-3zM10.500 10h3v6h-3zM16.500 6h3v7h-3z"],
  BUYOUT: ["M12 3l9 17H3zM8.800 9.200h6.400M5.900 14.600h12.200", "M12 5.500v2"],
  RISK: ["M2 19c6 0 6-14 10-14s4 14 10 14", "M6.500 12v8M4.500 17v3"],
  SCREEN: ["M3 4h18l-7 8v5l-4 3v-8z", "M8 7.500h8"],
  RATES: ["M3 20C4 10 9 7 21 6M3 20h18", "M7 11v2M12 7.600v2M17 6v2"],
};
export const Emblem = ({ of, size = 22 }: { of: string; size?: number }) => {
  const [a, b] = D[of] ?? ["M4 4h16v16H4z", "M9 12h6"];
  return <svg className="em" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d={a} stroke="currentColor" strokeWidth="1.1" /><path className="hot" d={b} strokeWidth="1.5" /></svg>;
};
