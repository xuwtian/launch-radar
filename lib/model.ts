// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds the
// 160 pre-token protocols below the watchlist floor with the most TVL: the early rows the radar exists
// to find. A protocol is pre-token when its index entry records no token (no market cap, no CoinGecko
// id, no symbol); live-token protocols are kept apart and shown as the market's own values, never
// mixed into the ranked board.
//
// Implied value is a regression fitted at runtime from the snapshot's own launched comps: the
// token-bearing protocols with a market cap, a 7-day change and a listing date, whose market cap sits
// between 0.1x and 20x their TVL. One OLS fit, no hand-kept coefficients, so a new snapshot
// re-prices the board instead of replaying old numbers:
//
//   log(mcap) = b0 + b1*log(TVL) + b2*growth + b3*recordYears + b4*log(1+chains)
//
// growth is the 7-day TVL change as a fraction, clamped to [-0.6, 1.2]; recordYears is the years
// since DefiLlama first listed the protocol (1.0 when the listing date is unknown). The fit is
// validated in the same run, on the same comps: leave-one-out, a blind test (fit the earliest-listed
// comps, predict the most recent), and a walk-forward (fit the first 16 listed, predict each next in
// order). A prediction counts when it lands within 3x of the real market cap.
//
// The category-comp model is kept as a cross-check: every row also carries the implied value the
// category median multiple would give, and the detail view shows both, so a reader can see where the
// two models agree and where they part. Launch odds are a logistic of the same figures (implied
// value, growth, record years, chains) — the model's estimate, stated as such, never a measured
// probability. The 0-100 score blends a row's implied percentile with its odds; the tier reads the
// score. The rank range comes from 50 bootstrap refits of the comps, seeded, so it is deterministic
// for a given snapshot.
//
// Nothing is special-cased by name: the same functions score every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The five fitted coefficients of log(mcap). */
export interface ModelCoefficients {
  intercept: number;
  log_tvl: number;
  growth: number;
  record_years: number;
  log_chains: number;
}

/** The category-comp model's constants, kept for the cross-check. */
export interface CompModelConstants {
  comp_shrink_peers: number;
  comp_clamp_lo: number;
  comp_clamp_hi: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const COMP_MODEL: CompModelConstants = {
  comp_shrink_peers: 3,
  comp_clamp_lo: 0.03,
  comp_clamp_hi: 1.5,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** Comps whose market cap is outside 0.1x-20x TVL are set aside as outliers. */
export const RATIO_LO = 0.1;
export const RATIO_HI = 20;
/** Worth: a score of 72 or more. Marginal: a score of 50 or more. */
export const WORTH_SCORE = 72;
export const MARGINAL_SCORE = 50;
/** Blind test: fit the earliest-listed comps, predict the most recent 32. */
export const BLIND_TEST_N = 32;
/** Walk-forward: fit the first 16 listed comps, predict each one after. */
export const WF_START = 16;
/** Bootstrap refits behind each row's rank range. */
export const REFITS = 50;

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-3-regression';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One category's comp: the multiple the cross-check applies, and how many peers back it. */
export interface CompRow {
  category: string;
  peers: number;
  multiple: number;
}

/** The comp table: every category's multiple, plus the global fallback. */
export interface CompTable {
  global_multiple: number;
  global_peers: number;
  by_category: CompRow[];
}

/** One validation run: how many predictions landed within 3x, and the median miss. */
export interface ValidationRun {
  n: number;
  within: number;
  pct: number;
  median_miss: number;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    predicted_log_mcap: number;
    ratio: number;
    growth_pct: number;
    record_years: number;
    age_days: number | null;
    comp_multiple: number;
    comp_peers: number;
    comp_implied_usd: number;
  };
  odds_pct: number;
  score: number;
  tier: 'Worth' | 'Marginal' | 'Skip';
  heat: 'cold' | 'watch' | 'warm' | 'hot';
  reason: string;
  rank_lo: number;
  rank_hi: number;
  capital_usd: number;
  gas_usd: number;
  expected_value_usd: number;
  net_value_usd: number;
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  ratio: number;
  predicted_log_mcap: number;
  comp_multiple: number;
  comp_peers: number;
  comp_implied_usd: number;
  odds_pct: number;
  score: number;
  tier: 'Worth' | 'Marginal' | 'Skip';
  heat: 'cold' | 'watch' | 'warm' | 'hot';
  reason: string;
  rank_lo: number;
  rank_hi: number;
  capital_usd: number;
  gas_usd: number;
  expected_value_usd: number;
  net_value_usd: number;
  on_watchlist: boolean;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, the comps and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelCoefficients;
  comp_model: CompModelConstants;
  model_version: string;
  comps_n: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  tiers: { worth: number; marginal: number; skip: number };
  accounting: { total: number; trade: number; pre_token: number; priced: number; watchlist: number };
  validation: { loo: ValidationRun; blind: ValidationRun; walk_forward: ValidationRun };
  comps: CompTable;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const LOG3 = Math.log(3);
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Record years with no token: the age in years, 1.0 when the listing date is unknown. */
export function recordYears(asOf: string, listedAt: string | null): number {
  const age = ageDays(asOf, listedAt);
  return age === null ? 1.0 : age / 365;
}

/** The 7-day growth as a fraction, clamped to [-0.6, 1.2]. */
export function growthOf(p: SnapshotProtocol): number {
  return Math.min(1.2, Math.max(-0.6, finite(p.change_7d, 0) / 100));
}

/** The five features of one protocol, in the regression's order. */
export function features(p: SnapshotProtocol, asOf: string): number[] {
  return [1, Math.log(p.tvl_usd), growthOf(p), recordYears(asOf, p.listed_at), Math.log(1 + p.chains.length)];
}

/** Solve A x = b by Gauss-Jordan with partial pivoting; null when singular. */
function solve(aIn: number[][], bIn: number[]): number[] | null {
  const n = bIn.length;
  const a = aIn.map((row, i) => [...row, bIn[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r]![col]!) > Math.abs(a[piv]![col]!)) piv = r;
    if (Math.abs(a[piv]![col]!) < 1e-12) return null;
    const tmp = a[col]!;
    a[col] = a[piv]!;
    a[piv] = tmp;
    const div = a[col]![col]!;
    for (let j = col; j <= n; j++) a[col]![j]! /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = a[r]![col]!;
      if (f === 0) continue;
      for (let j = col; j <= n; j++) a[r]![j]! -= f * a[col]![j]!;
    }
  }
  return a.map((row) => row[n]!);
}

/** Ordinary least squares on [features -> log(mcap)] for the given protocols. */
export function fitOls(rows: SnapshotProtocol[], asOf: string): ModelCoefficients | null {
  const k = 5;
  const xtx: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty: number[] = new Array<number>(k).fill(0);
  for (const p of rows) {
    const x = features(p, asOf);
    const y = Math.log(p.mcap_usd!);
    for (let i = 0; i < k; i++) {
      xty[i]! += x[i]! * y;
      for (let j = 0; j < k; j++) xtx[i]![j]! += x[i]! * x[j]!;
    }
  }
  // A hair of ridge keeps the normal equations solvable on any snapshot.
  for (let i = 0; i < k; i++) xtx[i]![i]! += 1e-9;
  const beta = solve(xtx, xty);
  if (beta === null) return null;
  return { intercept: beta[0]!, log_tvl: beta[1]!, growth: beta[2]!, record_years: beta[3]!, log_chains: beta[4]! };
}

/** The fitted log market cap of one protocol. */
export function predictLog(beta: ModelCoefficients, p: SnapshotProtocol, asOf: string): number {
  const x = features(p, asOf);
  return beta.intercept * x[0]! + beta.log_tvl * x[1]! + beta.growth * x[2]! + beta.record_years * x[3]! + beta.log_chains * x[4]!;
}

/** The median of a sorted array, or null when it is empty. */
function median(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  return sorted[Math.floor(sorted.length / 2)]!;
}

/**
 * The comp table (cross-check): for every category, the median market-cap / TVL of its tokenized
 * peers in this snapshot, shrunk toward the global median with `comp_shrink_peers` pseudo-peers and
 * clamped to the model's band. A category with no tokenized peers takes the global median.
 * Categories are the snapshot's own strings; a null category reads as 'Uncategorised'.
 */
export function computeComps(snapshot: Snapshot, model: CompModelConstants = COMP_MODEL): CompTable {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio < 0) continue;
    all.push(ratio);
    const key = p.category ?? 'Uncategorised';
    const arr = byCategory.get(key) ?? [];
    arr.push(ratio);
    byCategory.set(key, arr);
  }
  all.sort((a, b) => a - b);
  const global = median(all) ?? 0.25;
  const clamp = (n: number): number => round4(Math.min(model.comp_clamp_hi, Math.max(model.comp_clamp_lo, n)));
  const globalMultiple = clamp(global);
  const rows: CompRow[] = [];
  const cats = new Set<string>();
  for (const p of snapshot.protocols) cats.add(p.category ?? 'Uncategorised');
  for (const cat of [...cats].sort()) {
    const peers = (byCategory.get(cat) ?? []).sort((a, b) => a - b);
    const med = median(peers);
    const multiple = med === null ? globalMultiple : clamp((peers.length * med + model.comp_shrink_peers * global) / (peers.length + model.comp_shrink_peers));
    rows.push({ category: cat, peers: peers.length, multiple });
  }
  return { global_multiple: globalMultiple, global_peers: all.length, by_category: rows };
}

/** A category's comp multiple out of the table, or the global fallback. */
function compFor(comps: CompTable, category: string | null): { multiple: number; peers: number } {
  const key = category ?? 'Uncategorised';
  const row = comps.by_category.find((r) => r.category === key);
  if (row !== undefined) return { multiple: row.multiple, peers: row.peers };
  return { multiple: comps.global_multiple, peers: 0 };
}

/** The comps the regression fits: token-bearing protocols with a price, a change and a listing date, ratio in band. */
export function compsOf(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) =>
      p.mcap_usd !== null &&
      p.mcap_usd > 0 &&
      p.change_7d !== null &&
      p.listed_at !== null &&
      p.mcap_usd / p.tvl_usd >= RATIO_LO &&
      p.mcap_usd / p.tvl_usd <= RATIO_HI,
  );
}

/** The cross-check implied value: the category-comp model's answer for one protocol. */
export function compImpliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  comps: CompTable,
  model: CompModelConstants = COMP_MODEL,
): number {
  const { multiple } = compFor(comps, protocol.category);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = round4(1 + (growthPct / 100) * model.growth_weight);
  const age = ageDays(asOf, protocol.listed_at);
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = round4(model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range);
  return Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult));
}

function medianOf(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function runStats(beta: ModelCoefficients, rows: SnapshotProtocol[], asOf: string): ValidationRun {
  let within = 0;
  const misses: number[] = [];
  for (const p of rows) {
    const pred = Math.exp(predictLog(beta, p, asOf));
    const err = Math.abs(Math.log(pred) - Math.log(p.mcap_usd!));
    misses.push(Math.exp(err));
    if (err <= LOG3) within++;
  }
  return { n: rows.length, within, pct: rows.length === 0 ? 0 : (within / rows.length) * 100, median_miss: medianOf(misses) };
}

/** Leave-one-out over the comps: fit on all but one, predict the one left out. */
export function looValidation(comps: SnapshotProtocol[], asOf: string): ValidationRun {
  let within = 0;
  const misses: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const train = comps.filter((_, j) => j !== i);
    const beta = fitOls(train, asOf);
    if (beta === null) continue;
    const p = comps[i]!;
    const pred = Math.exp(predictLog(beta, p, asOf));
    const err = Math.abs(Math.log(pred) - Math.log(p.mcap_usd!));
    misses.push(Math.exp(err));
    if (err <= LOG3) within++;
  }
  return { n: comps.length, within, pct: comps.length === 0 ? 0 : (within / comps.length) * 100, median_miss: medianOf(misses) };
}

/** Blind test: fit the earliest-listed comps, predict the most recent ones. */
export function blindValidation(comps: SnapshotProtocol[], asOf: string): ValidationRun {
  const sorted = [...comps].sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
  const test = sorted.slice(-BLIND_TEST_N);
  const train = sorted.slice(0, sorted.length - BLIND_TEST_N);
  const beta = fitOls(train, asOf);
  if (beta === null) return { n: test.length, within: 0, pct: 0, median_miss: 0 };
  return runStats(beta, test, asOf);
}

/** Walk-forward: fit the first WF_START listed comps, then predict each next one in listing order. */
export function walkForwardValidation(comps: SnapshotProtocol[], asOf: string): ValidationRun {
  const sorted = [...comps].sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
  let within = 0;
  const misses: number[] = [];
  for (let i = WF_START; i < sorted.length; i++) {
    const beta = fitOls(sorted.slice(0, i), asOf);
    if (beta === null) continue;
    const p = sorted[i]!;
    const pred = Math.exp(predictLog(beta, p, asOf));
    const err = Math.abs(Math.log(pred) - Math.log(p.mcap_usd!));
    misses.push(Math.exp(err));
    if (err <= LOG3) within++;
  }
  const n = sorted.length - WF_START;
  return { n, within, pct: n === 0 ? 0 : (within / n) * 100, median_miss: medianOf(misses) };
}

/**
 * Launch odds, 0-100: a logistic of the same figures the regression reads. It is the model's
 * estimate, not a measured probability — no protocol on this board has launched, so there is no
 * launch rate to fit against. The coefficients are this entry's calibration, printed on the
 * Method page: larger implied values, rising TVL, a longer record and fewer chains all raise the
 * odds; the slope and intercept put the board's largest implied value near two-in-three and its
 * smallest near one-in-ten.
 */
export function oddsOf(implied: number, p: SnapshotProtocol, asOf: string): number {
  const z =
    0.72 * Math.log(Math.max(1, implied) / 1e6) -
    3.25 +
    0.7 * growthOf(p) +
    0.1 * recordYears(asOf, p.listed_at) -
    0.2 * Math.log(1 + p.chains.length);
  const odds = 100 / (1 + Math.exp(-z));
  return Math.round(odds * 10) / 10;
}

/** The 0-100 score: half a row's implied percentile, half its launch odds. */
export function scoreOf(impliedPct: number, odds: number): number {
  return Math.round(0.5 * impliedPct * 100 + 0.5 * odds);
}

/** The tier from the 0-100 score. */
export function tierOf(score: number): BoardRow['tier'] {
  if (score >= WORTH_SCORE) return 'Worth';
  if (score >= MARGINAL_SCORE) return 'Marginal';
  return 'Skip';
}

/** The heat from the 0-100 score. */
export function heatOf(score: number): BoardRow['heat'] {
  if (score >= 75) return 'hot';
  if (score >= 60) return 'warm';
  if (score >= 45) return 'watch';
  return 'cold';
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A name carrying a whole word wrapped, staked or staking is a product of a token that trades. */
const WRAPPED = /\b(wrapped|staked|staking)\b/i;
/** A name beginning with an exchange's name is that exchange's product, not a launch of its own. */
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool, not a wrapped or staked product. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name) && !WRAPPED.test(p.name) && !EXCHANGE.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** A deterministic seeded PRNG (mulberry32) for the bootstrap refits. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rank ranges from REFITS bootstrap refits of the comps, seeded from the snapshot date. */
function rankRanges(
  scored: { p: SnapshotProtocol; implied: number }[],
  comps: SnapshotProtocol[],
  asOf: string,
): { lo: number; hi: number }[] {
  const n = scored.length;
  const lo = new Array<number>(n).fill(1);
  const hi = new Array<number>(n).fill(n);
  const order = scored.map((_, i) => i).sort((a, b) => scored[b]!.implied - scored[a]!.implied);
  order.forEach((idx, r) => {
    lo[idx] = r + 1;
    hi[idx] = r + 1;
  });
  const seedBase = Number(asOf.replaceAll('-', ''));
  for (let b = 0; b < REFITS; b++) {
    const rnd = mulberry32(seedBase + b);
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < comps.length; i++) sample.push(comps[Math.floor(rnd() * comps.length)]!);
    const beta = fitOls(sample, asOf);
    if (beta === null) continue;
    const re = scored.map((row, i) => ({ i, implied: Math.exp(predictLog(beta, row.p, asOf)) }));
    re.sort((a, b2) => b2.implied - a.implied);
    re.forEach((s, r) => {
      if (r + 1 < lo[s.i]!) lo[s.i] = r + 1;
      if (r + 1 > hi[s.i]!) hi[s.i] = r + 1;
    });
  }
  return scored.map((_, i) => ({ lo: lo[i]!, hi: hi[i]! }));
}

/** A money formatter without decimals for whole dollars. */
function money(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(
  snapshot: Snapshot,
  beta: ModelCoefficients,
  comps: SnapshotProtocol[],
  compTable: CompTable,
): { board: BoardRow[]; comps: CompTable } {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const predictedLog = predictLog(beta, p, snapshot.as_of);
    const implied = Math.max(1, Math.round(Math.exp(predictedLog)));
    const ratio = implied / p.tvl_usd;
    const { multiple, peers } = compFor(compTable, p.category);
    const compImplied = compImpliedValue(p, snapshot.as_of, compTable);
    const odds = oddsOf(implied, p, snapshot.as_of);
    return { p, age, predictedLog, implied, ratio, compMultiple: multiple, compPeers: peers, compImplied, odds };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const ranges = rankRanges(scored, comps, snapshot.as_of);
  const n = scored.length;
  const board = scored.map((s, i) => {
    const pct = n > 1 ? (n - 1 - i) / (n - 1) : 1;
    const score = scoreOf(pct, s.odds);
    const plan = farmPlan(s.p, s.age, s.implied, s.odds);
    const growth = s.p.change_7d === null ? 'no 7d change' : `${s.p.change_7d > 0 ? '+' : ''}${s.p.change_7d.toFixed(1)}% 7d`;
    const years = recordYears(snapshot.as_of, s.p.listed_at);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token' as const,
      age_days: s.age,
      implied_value_usd: s.implied,
      model: {
        predicted_log_mcap: Math.round(s.predictedLog * 10000) / 10000,
        ratio: Math.round(s.ratio * 10000) / 10000,
        growth_pct: Math.round(growthOf(s.p) * 10000) / 100,
        record_years: Math.round(years * 100) / 100,
        age_days: s.age,
        comp_multiple: s.compMultiple,
        comp_peers: s.compPeers,
        comp_implied_usd: s.compImplied,
      },
      odds_pct: s.odds,
      score,
      tier: tierOf(score),
      heat: heatOf(score),
      reason: `Implied ${money(s.implied)} is ${s.ratio.toFixed(2)}x its ${money(s.p.tvl_usd)} TVL; ${growth}; ${years.toFixed(1)}y on record, no token; ${s.p.chains.length} chain${s.p.chains.length === 1 ? '' : 's'}.`,
      rank_lo: ranges[i]!.lo,
      rank_hi: ranges[i]!.hi,
      capital_usd: plan.capital,
      gas_usd: plan.gas,
      expected_value_usd: plan.expected,
      net_value_usd: plan.net,
      farm_steps: plan.steps.map(stepText),
    };
  });
  return { board, comps: compTable };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/**
 * Whether a protocol has no deposit of its own to farm: a chain is a place, not an app, and an
 * uncollateralized lender is usually permissioned, so the plan says so and farms the closest route
 * instead of inventing a deposit.
 */
function noDirectPath(p: SnapshotProtocol): boolean {
  const c = (p.category ?? '').toLowerCase();
  return c === 'chain' || c === 'uncollateralized lending';
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('risk curator') || c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} of USDC into a curated vault on ${name} on ${chain} and keep the vault shares.`;
  if (c.includes('basis trading')) return `Deposit $${capital} of USDC into a delta-neutral basis vault on ${name} on ${chain} and keep the position open.`;
  if (c.includes('collateral')) return `Supply $${capital} of collateral to ${name} on ${chain} and open a small borrow against it.`;
  if (c.includes('lend') || c.includes('cdp')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('liquid staking') || c.includes('liquid restaking') || c.includes('restaking') || c.includes('staking pool') || c.includes('staking')) return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and hold the receipt token.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} on ${chain} and open one small hedged position.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name} on ${chain}.`;
  if (c.includes('stablecoin wrapper') || c.includes('stable')) return `Mint or hold $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${name} on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('yield aggregator') || c.includes('yield')) return `Deposit $${capital} of USDC into a ${name} yield vault on ${chain} and keep the vault shares.`;
  if (c.includes('leveraged farm')) return `Open a leveraged farm of $${capital} on ${name} on ${chain}, at the lowest leverage it offers, and watch the liquidation price daily.`;
  if (c.includes('liquidity manager')) return `Deposit $${capital} into a managed liquidity vault on ${name} on ${chain} and keep the shares.`;
  if (c.includes('indexes')) return `Buy $${capital} of the ${name} index on ${chain} and hold it.`;
  if (c.includes('anchor btc') || c.includes('decentralized btc')) return `Mint $${capital} of the BTC-backed asset through ${name} on ${chain} and hold it.`;
  if (c.includes('payments')) return `Hold $${capital} in ${name} on ${chain} and make one payment through it each week.`;
  if (c.includes('cedefi')) return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the vault shares.`;
  if (c.includes('dual-token')) return `Mint $${capital} of the stablecoin through ${name} on ${chain} and hold it.`;
  if (c.includes('governance')) return `Deposit $${capital} into ${name} on ${chain} and vote on one proposal each month.`;
  if (c.includes('launchpad')) return `Deposit $${capital} of USDC to qualify for allocations on ${name} on ${chain} and join one sale.`;
  if (c.includes('card')) return `Order the ${name} card, load it with $${capital} and spend through it each week.`;
  if (c.includes('farm')) return `Stake $${capital} of USDC in the ${name} farm on ${chain} and keep the position open.`;
  if (c.includes('options')) return `Deposit $${capital} of USDC as collateral on ${name} on ${chain} and open one small options position.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's second, different qualifying action. */
function secondActionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const small = Math.max(10, Math.round(capital / 5));
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Borrow $${small} against the deposit on ${name} and repay it the same week, so the position shows both sides.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Swap $${small} through ${name}'s main pool on ${chain} in a separate transaction from the deposit.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Close the hedge on ${name} and open a fresh one of $${small}, so the account shows repeated use.`;
  if (c.includes('prediction')) return `Settle one market on ${name} and place a second position of $${small} in a different market.`;
  if (c.includes('staking') || c.includes('restak')) return `Claim the staking rewards on ${name} and restake $${small} of them in the same week.`;
  if (c.includes('insurance')) return `Renew or top up the cover on ${name} with $${small}, so the policy shows continued use.`;
  if (c.includes('rwa')) return `Mint another $${small} of the yield asset on ${name} in a second transaction, so the wallet shows repeated use.`;
  return `Vote or interact with ${name}'s governance or points page with $${small} of activity on ${chain}.`;
}

/**
 * A protocol's farm plan: nine steps, each an action with a cost and a time, plus the money netted.
 * The plan is derived from the protocol's own record (category, chains, TVL, age) and the model's own
 * numbers (implied value, odds), never from a hand-written list of names. Step 8 nets the money:
 * the gas the plan burns against the odds-weighted implied value, with the capital returned on exit.
 * Gas figures are generic public estimates for the chains involved, not quotes; where a step cannot
 * be costed honestly, the plan says so instead of inventing a number.
 */
export function farmPlan(
  p: SnapshotProtocol,
  age: number | null,
  implied: number,
  odds: number,
): { steps: FarmStep[]; capital: number; gas: number; expected: number; net: number } {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const setupGas = capital >= 150 ? 8 : 4;
  const gas = 3 + setupGas + 2 * weeks + 3;
  const expected = Math.round((odds / 100) * implied);
  const net = expected - gas;
  const small = Math.max(10, Math.round(capital / 5));
  const secondChain = p.chains.length > 1 ? p.chains[1]! : chain;
  const indirect = noDirectPath(p);
  const route =
    (p.category ?? '').toLowerCase() === 'chain'
      ? `There is no deposit to make in ${p.name} itself: it is a chain, not an app, so farm its ecosystem instead. Bridge $${capital} of USDC to ${chain} and use it in one of the chain's apps.`
      : `${p.name} is an uncollateralized lender and its pools are usually permissioned, so there is no deposit a reader can open directly. The closest route is to use ${p.name}'s public app on ${chain} with $${capital} of USDC, if it offers one, and keep a record of it.`;
  const netText = indirect
    ? `Netted, on the closest route above: the plan burns about $${gas} of gas ($3 first tx, $${setupGas} setup, $2 a week for ${weeks} weeks, $3 to claim) and the $${capital} capital comes back on exit. At ${odds}% odds on ${money(implied)} implied, the odds-weighted value is ${money(expected)} — net ${net < 0 ? '−' : ''}${money(Math.abs(net))} after gas. The route is indirect, so treat the net as a rough estimate.`
    : `Netted: the plan burns about $${gas} of gas ($3 first tx, $${setupGas} setup, $2 a week for ${weeks} weeks, $3 to claim) and the $${capital} capital comes back on exit. At ${odds}% odds on ${money(implied)} implied, the odds-weighted value is ${money(expected)} — net ${net < 0 ? '−' : ''}${money(Math.abs(net))} after gas.`;
  const steps: FarmStep[] = [
    { text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`, cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: indirect ? route : actionFor(p, capital, chain), cost: `$${capital} of capital and about $${setupGas} of gas`, time: '15 minutes to set up' },
    { text: indirect ? `Make one qualifying action each week on ${chain}, such as a deposit, a swap or a vote in an app that runs there.` : secondActionFor(p, capital, chain), cost: `about $${small} of activity and $2 of gas`, time: '10 minutes' },
    {
      text: p.chains.length > 1 ? `Repeat the main action on ${secondChain} with $${small}, so the wallet is active on two chains.` : `Top the position up by $${small} on ${chain} in a second transaction, so the wallet shows repeated use.`,
      cost: `about $${small} of capital and $2 of gas`,
      time: '10 minutes',
    },
    { text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`, cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`, cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: netText, cost: `$${gas} of gas in total`, time: `${hold} days, ${weeks} weekly actions` },
    { text: `Write the wallet, the dates and every transaction in a farm log, then unwind in one transaction once the claim is done.`, cost: 'nothing but the log', time: '5 minutes' },
  ];
  return { steps, capital, gas, expected, net };
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    ratio: row.model.ratio,
    predicted_log_mcap: row.model.predicted_log_mcap,
    comp_multiple: row.model.comp_multiple,
    comp_peers: row.model.comp_peers,
    comp_implied_usd: row.model.comp_implied_usd,
    odds_pct: row.odds_pct,
    score: row.score,
    tier: row.tier,
    heat: row.heat,
    reason: row.reason,
    rank_lo: row.rank_lo,
    rank_hi: row.rank_hi,
    capital_usd: row.capital_usd,
    gas_usd: row.gas_usd,
    expected_value_usd: row.expected_value_usd,
    net_value_usd: row.net_value_usd,
    on_watchlist: false,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const comps = compsOf(snapshot);
  const beta = fitOls(comps, snapshot.as_of);
  if (beta === null) throw new SnapshotError('the comps fit is singular');
  const loo = looValidation(comps, snapshot.as_of);
  const blind = blindValidation(comps, snapshot.as_of);
  const walkForward = walkForwardValidation(comps, snapshot.as_of);
  const compTable = computeComps(snapshot);
  const { board } = buildBoard(snapshot, beta, comps, compTable);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const tiers = {
    worth: board.filter((r) => r.tier === 'Worth').length,
    marginal: board.filter((r) => r.tier === 'Marginal').length,
    skip: board.filter((r) => r.tier === 'Skip').length,
  };
  const trade = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const preToken = snapshot.protocols.length - trade;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: {
      intercept: beta.intercept,
      log_tvl: beta.log_tvl,
      growth: beta.growth,
      record_years: beta.record_years,
      log_chains: beta.log_chains,
    },
    comp_model: COMP_MODEL,
    model_version: MODEL_VERSION,
    comps_n: comps.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    tiers,
    accounting: { total: snapshot.protocols.length, trade, pre_token: preToken, priced: board.length, watchlist: snapshot.watchlist.length },
    validation: { loo, blind, walk_forward: walkForward },
    comps: compTable,
    rows: board.map((r) => ({ ...radarRow(r), on_watchlist: snapshot.watchlist.includes(r.slug) })),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
