// Keep only the wasm-pack package outside the server bundle. Its Node loader
// reads the binary next to itself. Database drivers and SQL remain traceable.
export type { LineKeys, RankedLine, RankedSong, RankStatus, Result, TermStats } from '@pg-tamil/wasm';
export const { BUNDLE_SHA256, RULES_VERSION, lineKeys, songTerms, prepareTermStats, planQuery, rank } =
  await import(/* turbopackIgnore: true */ /* webpackIgnore: true */ '@pg-tamil/wasm');
