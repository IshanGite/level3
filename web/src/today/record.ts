// How the forecasts did on filings the model had never seen: every filing made public from October 2025 to September 2026,
// predicted the evening before it, scored once, with every setting frozen first. tests/test_today.py runs it again.
export const TEST_FROM = "2025-10-01";
/** Average miss, as a share of the price (the log difference, capped at 0.5). `lo` and `hi` are the 95% range of `better`. */
export type Score = { name: string; filings: number; assets: number; same: number; other: number; model: number; better: number; lo: number; hi: number; perAsset: number;
  closer: number; further: number; inside: number; right: number; moved: number; alone: number; aloneShare: number };
export const SCORES: Record<"loan" | "share", Score> = {
  loan: { name: "Private loans", filings: 3762, assets: 310, same: 0.01377, other: 0.01022, model: 0.00877, better: 0.364, lo: 0.31, hi: 0.409, perAsset: 0.347,
    closer: 0.335, further: 0.198, inside: 0.748, right: 0.897, moved: 1131, alone: 0, aloneShare: 0.325 },
  share: { name: "Private shares", filings: 30733, assets: 2948, same: 0.10845, other: 0.09707, model: 0.08567, better: 0.21, lo: 0.175, hi: 0.245, perAsset: 0.05,
    closer: 0.35, further: 0.397, inside: 0.782, right: 0.88, moved: 8124, alone: -0.006, aloneShare: 0.34 },
};
