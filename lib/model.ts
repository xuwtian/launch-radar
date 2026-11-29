// The radar's scoring model: snapshot in, ranked board out.
//
// A snapshot is one dated pull of the protocol universe (DefiLlama): every
// protocol's TVL, 7-day move, listing date, chains and category, plus a
// watchlist of names the radar always covers. From that alone, the model ranks
// the protocols that show no token yet, by what a launch would be worth.
//
// The worth figure comes from a log-linear fit done at run time on the
// snapshot's own launched protocols — no coefficients are stored in the code,
// so a fresh snapshot re-prices the whole board. A second, simpler model built
// on category medians rides along as a cross-check, and every row also gets a
// launch-odds estimate, a 0-100 score, a tier, a rank band from resampled
// refits, and a nine-step farm plan with its money worked out.
//
// Nothing here is tuned to a name: the same arithmetic scores every row.

// ---- Tunables: the numbers the board is calibrated on -----------------------

/** A launched comp only counts when its market cap sits in this band of its TVL. */
const RATIO_MIN = 0.1;
const RATIO_MAX = 20;
/** Score bands: Worth at 72, Marginal at 50. */
const SCORE_WORTH = 72;
const SCORE_MARGINAL = 50;
/** Blind check: fit the earliest-listed comps, test on the latest 32. */
const BLIND_COUNT = 32;
/** Walk-forward check: start forecasting after the first 16 listed comps. */
const WALK_START = 16;
/** Bootstrap refits behind every row's rank band. */
const BAND_REFITS = 50;
/** The dashboard prints this label on the Method page. */
const MODEL_LABEL = 'radar-3-regression';
/** Early rows carried beyond the watchlist, by TVL. */
const EARLY_LIMIT = 160;
/** Live-token rows carried for the Live view, by market cap. */
const LIVE_LIMIT = 24;
/** Milliseconds in a day; the log of 3, the bar a prediction must land inside. */
const MS_PER_DAY = 86_400_000;
const LOG_WITHIN = Math.log(3);

/** Cross-check settings; the dashboard data carries these exact keys. */
const CROSSCHECK = {
  comp_shrink_peers: 3,
  growth_weight: 0.5,
  maturity_floor: 0.6,
  comp_clamp_lo: 0.03,
  growth_floor: -60,
  maturity_range: 0.4,
  unknown_age_days: 365,
  maturity_days: 1095,
  comp_clamp_hi: 1.5,
  growth_cap: 120,
};

// ---- Shapes: the snapshot in, the board out --------------------------------

/** A single protocol, as the sealed snapshot lists it. */
export interface SnapshotProtocol {
  name: string;
  slug: string;
  chains: string[];
  category: string | null;
  mcap_usd: number | null;
  tvl_usd: number;
  listed_at: string | null;
  change_7d: number | null;
  symbol: string | null;
  gecko_id: string | null;
}

/** The snapshot document as a whole. */
export interface Snapshot {
  protocols: SnapshotProtocol[];
  as_of: string;
  watchlist: string[];
  floor_usd: number;
  source: string;
}

/** Five fitted coefficients, ordered as the feature vector orders them. */
export interface ModelCoefficients {
  intercept: number;
  growth: number;
  log_tvl: number;
  log_chains: number;
  record_years: number;
}

/** Cross-check settings, as carried in the dashboard data. */
export interface CompModelConstants {
  comp_shrink_peers: number;
  growth_weight: number;
  maturity_floor: number;
  comp_clamp_lo: number;
  growth_floor: number;
  maturity_range: number;
  unknown_age_days: number;
  maturity_days: number;
  comp_clamp_hi: number;
  growth_cap: number;
}

/** One category's comp entry: its multiple and how many peers back it. */
export interface CompRow {
  peers: number;
  multiple: number;
  category: string;
}

/** The comp table: a multiple per category, plus the global fallback. */
export interface CompTable {
  by_category: CompRow[];
  global_multiple: number;
  global_peers: number;
}

/** One validation run: hits inside 3x, and the median miss. */
export interface ValidationRun {
  within: number;
  pct: number;
  n: number;
  median_miss: number;
}

/** One farm step: what to do, what it costs, how long it takes. */
export interface FarmStep {
  cost: string;
  time: string;
  text: string;
}

/** One ranked row, as board.json carries it. */
export interface BoardRow {
  rank: number;
  name: string;
  slug: string;
  chains: string[];
  category: string | null;
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  mcap_usd: number | null;
  gecko_id: string | null;
  implied_value_usd: number;
  symbol: string | null;
  age_days: number | null;
  token_status: 'pre-token';
  odds_pct: number;
  tier: 'Worth' | 'Marginal' | 'Skip';
  score: number;
  heat: 'cold' | 'watch' | 'warm' | 'hot';
  reason: string;
  farm_steps: string[];
  capital_usd: number;
  rank_lo: number;
  gas_usd: number;
  rank_hi: number;
  expected_value_usd: number;
  net_value_usd: number;
  model: {
    ratio: number;
    predicted_log_mcap: number;
    growth_pct: number;
    comp_implied_usd: number;
    record_years: number;
    comp_multiple: number;
    age_days: number | null;
    comp_peers: number;
  };
}

/** One row, compacted for the dashboard. */
export interface RadarRow {
  rank: number;
  name: string;
  slug: string;
  chains: string[];
  category: string | null;
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  mcap_usd: number | null;
  age_days: number | null;
  ratio: number;
  implied_value_usd: number;
  predicted_log_mcap: number;
  comp_implied_usd: number;
  comp_multiple: number;
  comp_peers: number;
  odds_pct: number;
  tier: 'Worth' | 'Marginal' | 'Skip';
  score: number;
  heat: 'cold' | 'watch' | 'warm' | 'hot';
  reason: string;
  farm_steps: string[];
  capital_usd: number;
  rank_lo: number;
  gas_usd: number;
  rank_hi: number;
  on_watchlist: boolean;
  expected_value_usd: number;
  net_value_usd: number;
}

/** A protocol that already trades; the board shows the market's value, not a model's. */
export interface LiveRow {
  name: string;
  slug: string;
  chains: string[];
  category: string | null;
  change_7d: number | null;
  tvl_usd: number;
  mcap_usd: number | null;
}

/** The dashboard's whole dataset: board, live set, comps, model. */
export interface RadarData {
  model_version: string;
  model: ModelCoefficients;
  comp_model: CompModelConstants;
  as_of: string;
  floor_usd: number;
  source: string;
  comps: CompTable;
  validation: { loo: ValidationRun; blind: ValidationRun; walk_forward: ValidationRun };
  tiers: { worth: number; marginal: number; skip: number };
  accounting: { total: number; trade: number; pre_token: number; priced: number; watchlist: number };
  comps_n: number;
  board_size: number;
  watchlist_size: number;
  live_size: number;
  early_size: number;
  live: LiveRow[];
  rows: RadarRow[];
}

/** Raised when a snapshot is not one this model can score. */
export class SnapshotError extends Error {
  name = 'SnapshotError';
  constructor(message: string) {
    super(message);
  }
}


// ---- Small numbers ----------------------------------------------------------

/** The number when it is finite, else `fallback`. */
function numOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Rounded to four decimal places. */
function round4dp(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** Upper median of an ascending array; null when empty. */
function upperMedian(ascending: number[]): number | null {
  if (ascending.length === 0) return null;
  return ascending[Math.floor(ascending.length / 2)]!;
}

/** True median of any array; 0 when empty. */
function trueMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

// ---- Time and growth ---------------------------------------------------------

/** Whole days between two dates, floored at zero; null when a date is missing or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / MS_PER_DAY));
}

/** Years on record: age in years, 1.0 when no listing date is known. */
export function recordYears(asOf: string, listedAt: string | null): number {
  const days = ageDays(asOf, listedAt);
  if (days === null) return 1.0;
  return days / 365;
}

/** Seven-day move as a fraction, held inside [-0.6, 1.2]. */
export function growthOf(p: SnapshotProtocol): number {
  return Math.min(1.2, Math.max(-0.6, numOr(p.change_7d, 0) / 100));
}

/** One protocol's five regression inputs, in order. */
export function features(p: SnapshotProtocol, asOf: string): number[] {
  const tvlTerm = Math.log(p.tvl_usd);
  const chainTerm = Math.log(1 + p.chains.length);
  return [1, tvlTerm, growthOf(p), recordYears(asOf, p.listed_at), chainTerm];
}

// ---- The fit: ordinary least squares ----------------------------------------

/**
 * A small linear system, solved by Gauss-Jordan with partial pivoting; null
 * when the matrix is singular. The caller passes the normal equations, so the
 * solution is the least-squares fit.
 */
function solveLinear(matrixIn: number[][], vecIn: number[]): number[] | null {
  const n = vecIn.length;
  const aug = matrixIn.map((row, i) => [...row, vecIn[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(aug[r]![col]!) > Math.abs(aug[pivot]![col]!)) pivot = r;
    }
    if (Math.abs(aug[pivot]![col]!) < 1e-12) return null;
    if (pivot !== col) {
      const held = aug[col]!;
      aug[col] = aug[pivot]!;
      aug[pivot] = held;
    }
    const scale = aug[col]![col]!;
    for (let j = col; j <= n; j++) aug[col]![j] = aug[col]![j]! / scale;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r]![col]!;
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) aug[r]![j] = aug[r]![j]! - factor * aug[col]![j]!;
    }
  }
  return aug.map((row) => row[n]!);
}

/** Least squares on [features -> log(mcap)] over these protocols. */
export function fitOls(rows: SnapshotProtocol[], asOf: string): ModelCoefficients | null {
  const dim = 5;
  const gram: number[][] = [];
  const rhs: number[] = [];
  for (let i = 0; i < dim; i++) {
    gram.push([0, 0, 0, 0, 0]);
    rhs.push(0);
  }
  for (const proto of rows) {
    const v = features(proto, asOf);
    const y = Math.log(proto.mcap_usd!);
    for (let i = 0; i < dim; i++) {
      rhs[i] = rhs[i]! + v[i]! * y;
      for (let j = 0; j < dim; j++) gram[i]![j] = gram[i]![j]! + v[i]! * v[j]!;
    }
  }
  // A whisper of ridge keeps the system solvable on any snapshot.
  for (let i = 0; i < dim; i++) gram[i]![i] = gram[i]![i]! + 1e-9;
  const beta = solveLinear(gram, rhs);
  if (beta === null) return null;
  return { log_tvl: beta[1]!, growth: beta[2]!, record_years: beta[3]!, log_chains: beta[4]!, intercept: beta[0]! };
}

/** One protocol's fitted log market cap. */
export function predictLog(beta: ModelCoefficients, p: SnapshotProtocol, asOf: string): number {
  const coefs = [beta.intercept, beta.log_tvl, beta.growth, beta.record_years, beta.log_chains];
  const v = features(p, asOf);
  let total = 0;
  for (let i = 0; i < coefs.length; i++) total += coefs[i]! * v[i]!;
  return total;
}

// ---- The cross-check: category medians ---------------------------------------

/**
 * Category comps: each category's median market-cap / TVL over its tokenized
 * peers here, pulled toward the global median by `comp_shrink_peers`
 * pseudo-peers and clamped inside the model band. Categories with no tokenized
 * peers fall back to the global median; a null category reads as
 * 'Uncategorised'.
 */
export function computeComps(snapshot: Snapshot, model: CompModelConstants = CROSSCHECK): CompTable {
  const perCategory = new Map<string, number[]>();
  const every: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const quotient = p.mcap_usd / p.tvl_usd;
    if (!(quotient >= 0) || !Number.isFinite(quotient)) continue;
    every.push(quotient);
    const key = p.category ?? 'Uncategorised';
    const bucket = perCategory.get(key) ?? [];
    bucket.push(quotient);
    perCategory.set(key, bucket);
  }
  every.sort((a, b) => a - b);
  const global = upperMedian(every) ?? 0.25;
  const clamp = (n: number): number => round4dp(Math.min(model.comp_clamp_hi, Math.max(model.comp_clamp_lo, n)));
  const globalMultiple = clamp(global);
  const names = new Set<string>();
  for (const p of snapshot.protocols) names.add(p.category ?? 'Uncategorised');
  const rows: CompRow[] = [];
  for (const cat of [...names].sort()) {
    const peers = (perCategory.get(cat) ?? []).sort((a, b) => a - b);
    const med = upperMedian(peers);
    const multiple = med === null ? globalMultiple : clamp((peers.length * med + model.comp_shrink_peers * global) / (peers.length + model.comp_shrink_peers));
    rows.push({ peers: peers.length, multiple, category: cat });
  }
  return { by_category: rows, global_multiple: globalMultiple, global_peers: every.length };
}

/** A category's multiple from the table, or the global fallback. */
function compFor(comps: CompTable, category: string | null): { multiple: number; peers: number } {
  const wanted = category ?? 'Uncategorised';
  for (const row of comps.by_category) {
    if (row.category === wanted) return { multiple: row.multiple, peers: row.peers };
  }
  return { multiple: comps.global_multiple, peers: 0 };
}

/** The protocols the regression fits: token-bearing, priced, dated, ratio in band. */
export function compsOf(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => {
    if (p.mcap_usd === null || p.mcap_usd <= 0) return false;
    if (p.change_7d === null || p.listed_at === null) return false;
    const ratio = p.mcap_usd / p.tvl_usd;
    return ratio >= RATIO_MIN && ratio <= RATIO_MAX;
  });
}

/** The cross-check's implied value for one protocol. */
export function compImpliedValue(protocol: SnapshotProtocol, asOf: string, comps: CompTable, model: CompModelConstants = CROSSCHECK): number {
  const { multiple } = compFor(comps, protocol.category);
  const boundedGrowth = Math.min(model.growth_cap, Math.max(model.growth_floor, numOr(protocol.change_7d, 0)));
  const growthFactor = round4dp(1 + (boundedGrowth / 100) * model.growth_weight);
  const listedAge = ageDays(asOf, protocol.listed_at);
  const ageUsed = listedAge ?? model.unknown_age_days;
  const cappedAge = Math.min(Math.max(ageUsed, 0), model.maturity_days);
  const maturityFactor = round4dp(model.maturity_floor + (cappedAge / model.maturity_days) * model.maturity_range);
  return Math.max(1, Math.round(protocol.tvl_usd * multiple * growthFactor * maturityFactor));
}

// ---- Validation: the fit checked against itself -------------------------------

/** One prediction's miss, as a log error and the multiple it means. */
function missOf(beta: ModelCoefficients, p: SnapshotProtocol, asOf: string): { err: number; miss: number } {
  const pred = Math.exp(predictLog(beta, p, asOf));
  const err = Math.abs(Math.log(pred) - Math.log(p.mcap_usd!));
  return { err, miss: Math.exp(err) };
}

function runStats(beta: ModelCoefficients, rows: SnapshotProtocol[], asOf: string): ValidationRun {
  const misses: number[] = [];
  let within = 0;
  for (const p of rows) {
    const { err, miss } = missOf(beta, p, asOf);
    misses.push(miss);
    within += err <= LOG_WITHIN ? 1 : 0;
  }
  const pct = rows.length === 0 ? 0 : (within / rows.length) * 100;
  return { within, n: rows.length, pct, median_miss: trueMedian(misses) };
}

/** Leave-one-out: fit on all comps but one, then predict the one left out. */
export function looValidation(comps: SnapshotProtocol[], asOf: string): ValidationRun {
  const misses: number[] = [];
  let within = 0;
  for (let i = 0; i < comps.length; i++) {
    const train = [...comps.slice(0, i), ...comps.slice(i + 1)];
    const beta = fitOls(train, asOf);
    if (beta === null) continue;
    const { err, miss } = missOf(beta, comps[i]!, asOf);
    misses.push(miss);
    within += err <= LOG_WITHIN ? 1 : 0;
  }
  const pct = comps.length === 0 ? 0 : (within / comps.length) * 100;
  return { within, n: comps.length, pct, median_miss: trueMedian(misses) };
}

/** Comps ordered by listing date, then slug, for the checks that walk time forward. */
function byListedAt(comps: SnapshotProtocol[]): SnapshotProtocol[] {
  return [...comps].sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
}

/** Blind test: fit the earliest-listed comps, test on the latest ones. */
export function blindValidation(comps: SnapshotProtocol[], asOf: string): ValidationRun {
  const sorted = byListedAt(comps);
  const test = sorted.slice(-BLIND_COUNT);
  const train = sorted.slice(0, sorted.length - BLIND_COUNT);
  const beta = fitOls(train, asOf);
  if (beta === null) return { within: 0, n: test.length, pct: 0, median_miss: 0 };
  return runStats(beta, test, asOf);
}

/** Walk-forward: fit the first WALK_START listed comps, then forecast each next one in turn. */
export function walkForwardValidation(comps: SnapshotProtocol[], asOf: string): ValidationRun {
  const sorted = byListedAt(comps);
  let within = 0;
  const misses: number[] = [];
  for (let i = WALK_START; i < sorted.length; i++) {
    const beta = fitOls(sorted.slice(0, i), asOf);
    if (beta === null) continue;
    const m = missOf(beta, sorted[i]!, asOf);
    misses.push(m.miss);
    if (m.err <= LOG_WITHIN) within++;
  }
  const n = sorted.length - WALK_START;
  return { within, n, pct: n === 0 ? 0 : (within / n) * 100, median_miss: trueMedian(misses) };
}

// ---- Odds, score, tier, heat --------------------------------------------------

/**
 * Launch odds, 0-100: a logistic over the same figures the regression reads.
 * It is the model's estimate, not a measured probability — nothing on this
 * board has launched, so no launch rate exists to fit against. The calibration
 * is this entry's own, printed on the Method page: bigger implied values,
 * rising TVL, a longer record and fewer chains all lift the odds; the slope
 * and intercept put the board's biggest implied value near two-in-three and
 * its smallest near one-in-ten.
 */
export function launchOdds(implied: number, p: SnapshotProtocol, asOf: string): number {
  const valueTerm = 0.72 * Math.log(Math.max(1, implied) / 1e6);
  const growthTerm = 0.7 * growthOf(p);
  const ageTerm = 0.1 * recordYears(asOf, p.listed_at);
  const chainTerm = 0.2 * Math.log(1 + p.chains.length);
  const z = valueTerm - 3.25 + growthTerm + ageTerm - chainTerm;
  const odds = 100 / (1 + Math.exp(-z));
  const rounded = Math.round(odds * 10) / 10;
  return rounded;
}

/** The 0-100 score: half implied percentile, half launch odds. */
export function blendScore(impliedPct: number, odds: number): number {
  const fromValue = 0.5 * impliedPct * 100;
  const fromOdds = 0.5 * odds;
  return Math.round(fromValue + fromOdds);
}

/** A row's tier from its 0-100 score. */
export function tierFor(score: number): BoardRow['tier'] {
  if (score < SCORE_MARGINAL) return 'Skip';
  return score < SCORE_WORTH ? 'Marginal' : 'Worth';
}

/** A row's heat from its 0-100 score. */
export function heatFor(score: number): BoardRow['heat'] {
  if (score < 45) return 'cold';
  if (score < 60) return 'watch';
  if (score < 75) return 'warm';
  return 'hot';
}

// ---- Which protocols the board may rank ---------------------------------------

/** A name starting with an exchange's name is that exchange's product, not a launch of its own. */
const EXCHANGE = new RegExp('^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\\b');

/** A name carrying a whole word wrapped, staked or staking is a product of a token that already trades. */
const WRAPPED = new RegExp('\\b(wrapped|staked|staking)\\b', 'i');

/** DefiLlama's version-marker rule: a name ending in a release number is a pool of another protocol. */
const VERSIONED = new RegExp('\\s(V\\d+(\\.\\d+)?|v\\d+(\\.\\d+)?|\\d+\\.\\d+)$');

/** Whether a protocol shows no token anywhere in its record. */
export function hasNoToken(p: SnapshotProtocol): boolean {
  if (p.mcap_usd !== null) return false;
  if (p.gecko_id !== null) return false;
  return p.symbol === null;
}

/** Whether the board may rank a protocol: pre-token, not an exchange, not a versioned pool, not a wrapped or staked product. */
export function boardEligible(p: SnapshotProtocol): boolean {
  if (!hasNoToken(p)) return false;
  if (p.category === 'CEX') return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED.test(p.name)) return false;
  return !EXCHANGE.test(p.name);
}

// ---- Rank bands: bootstrap refits ----------------------------------------------

/** Protocols indexed by slug. */
function indexBySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  const index = new Map<string, SnapshotProtocol>();
  for (const p of protocols) index.set(p.slug, p);
  return index;
}

/** A seeded deterministic PRNG (mulberry32) for the bootstrap refits. */
function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    const mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    const folded = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((folded ^ (folded >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rank bands from BAND_REFITS bootstrap refits, seeded off the snapshot date. */
function bootstrapBands(scored: Array<{ p: SnapshotProtocol; implied: number }>, comps: SnapshotProtocol[], asOf: string): Array<{ lo: number; hi: number }> {
  const n = scored.length;
  const low = new Array<number>(n).fill(1);
  const high = new Array<number>(n).fill(n);
  const ranked = scored.map((_, i) => i).sort((a, b) => scored[b]!.implied - scored[a]!.implied);
  ranked.forEach((idx, r) => {
    low[idx] = r + 1;
    high[idx] = r + 1;
  });
  const seedBase = Number(asOf.replaceAll('-', ''));
  for (let b = 0; b < BAND_REFITS; b++) {
    const rnd = seededRng(seedBase + b);
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < comps.length; i++) {
      sample.push(comps[Math.floor(rnd() * comps.length)]!);
    }
    const beta = fitOls(sample, asOf);
    if (beta === null) continue;
    const refit = scored.map((row, i) => ({ i, implied: Math.exp(predictLog(beta, row.p, asOf)) }));
    refit.sort((a, b2) => b2.implied - a.implied);
    refit.forEach((s, r) => {
      if (r + 1 < low[s.i]!) low[s.i] = r + 1;
      if (r + 1 > high[s.i]!) high[s.i] = r + 1;
    });
  }
  return scored.map((_, i) => ({ lo: low[i]!, hi: high[i]! }));
}

/** Money with no decimals, for whole dollars. */
function fmtUsd(n: number): string {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
  return '$' + Math.round(n);
}

// ---- The board ----------------------------------------------------------------

/** The board's protocols, strongest first, ranked 1..n. */
export function buildBoard(snapshot: Snapshot, beta: ModelCoefficients, comps: SnapshotProtocol[], compTable: CompTable): { board: BoardRow[]; comps: CompTable } {
  const index = indexBySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const found = index.get(slug);
    if (found !== undefined) chosen.set(slug, found);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && boardEligible(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_LIMIT);
  for (const p of early) chosen.set(p.slug, p);

  const candidates = [...chosen.values()].map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const predictedLog = predictLog(beta, p, snapshot.as_of);
    const rounded = Math.round(Math.exp(predictedLog));
    const implied = Math.max(1, rounded);
    const ratio = implied / p.tvl_usd;
    const comp = compFor(compTable, p.category);
    const compImplied = compImpliedValue(p, snapshot.as_of, compTable);
    const odds = launchOdds(implied, p, snapshot.as_of);
    return { p, age, predictedLog, implied, ratio, compMultiple: comp.multiple, compPeers: comp.peers, compImplied, odds };
  });
  candidates.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const bands = bootstrapBands(candidates, comps, snapshot.as_of);
  const total = candidates.length;
  const board = candidates.map((s, i) => {
    const pct = total > 1 ? (total - 1 - i) / (total - 1) : 1;
    const score = blendScore(pct, s.odds);
    const plan = buildFarmPlan(s.p, s.age, s.implied, s.odds);
    const growthLabel = s.p.change_7d === null ? 'no 7d change' : `${s.p.change_7d > 0 ? '+' : ''}${s.p.change_7d.toFixed(1)}% 7d`;
    const years = recordYears(snapshot.as_of, s.p.listed_at);
    const chainWord = s.p.chains.length === 1 ? 'chain' : 'chains';
    return {
      rank: i + 1,
      name: s.p.name,
      slug: s.p.slug,
      chains: s.p.chains,
      category: s.p.category,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      mcap_usd: s.p.mcap_usd,
      gecko_id: s.p.gecko_id,
      implied_value_usd: s.implied,
      symbol: s.p.symbol,
      age_days: s.age,
      token_status: 'pre-token' as const,
      odds_pct: s.odds,
      tier: tierFor(score),
      score,
      heat: heatFor(score),
      reason: `Worth ${fmtUsd(s.implied)} at ${s.ratio.toFixed(2)}x its ${fmtUsd(s.p.tvl_usd)} TVL — ${growthLabel}, ${years.toFixed(1)} years on record, no token yet, ${s.p.chains.length} ${chainWord}.`,
      farm_steps: plan.steps.map(formatStep),
      capital_usd: plan.capital,
      rank_lo: bands[i]!.lo,
      gas_usd: plan.gas,
      rank_hi: bands[i]!.hi,
      expected_value_usd: plan.expected,
      net_value_usd: plan.net,
      model: {
        ratio: Math.round(s.ratio * 10000) / 10000,
        predicted_log_mcap: Math.round(s.predictedLog * 10000) / 10000,
        growth_pct: Math.round(growthOf(s.p) * 10000) / 100,
        comp_implied_usd: s.compImplied,
        record_years: Math.round(years * 100) / 100,
        comp_multiple: s.compMultiple,
        age_days: s.age,
        comp_peers: s.compPeers,
      },
    };
  });
  const result = { board, comps: compTable };
  return result;
}

// ---- The farm plan --------------------------------------------------------------

/** One step as a single string: action, then cost and time, inside the gate's 20..600 characters. */
export function formatStep(step: FarmStep): string {
  const joined = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
  if (joined.length > 600) return joined.slice(0, 596) + '...';
  if (joined.length < 20) return joined + " Hold the position and check the protocol's own page.";
  return joined;
}

/** A protocol's first named chain, or a neutral phrase. */
function primaryChain(p: SnapshotProtocol): string {
  const first = p.chains[0];
  return first === undefined ? 'its main chain' : first;
}

/** Capital for one farm position, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  const tiers: Array<[number, number]> = [[5_000_000_000, 250], [1_000_000_000, 150], [100_000_000, 100]];
  for (const [floor, amount] of tiers) {
    if (p.tvl_usd >= floor) return amount;
  }
  return 50;
}

/** Hold length from the protocol's age: younger protocols get longer to qualify. */
function holdDaysFor(age: number | null): number {
  if (age === null || age >= 365) return 30;
  if (age < 180) return 60;
  return 45;
}

/**
 * Whether a protocol offers no deposit of its own to farm: a chain is a place,
 * not an app, and an uncollateralized lender is usually permissioned, so the
 * plan says so and farms the closest route instead of inventing a deposit.
 */
function noDirectPath(p: SnapshotProtocol): boolean {
  const cat = (p.category ?? '').toLowerCase();
  if (cat === 'chain') return true;
  return cat === 'uncollateralized lending';
}

/** Category actions in precedence order: the first match wins. */
const FARM_ACTIONS: Array<{ keys: string[]; text: (name: string, capital: number, chain: string) => string }> = [
  { keys: ['risk curator', 'curator', 'allocator'], text: (name, capital, chain) => `Put $${capital} of USDC into a curated vault run by ${name} on ${chain}; hold the vault shares.` },
  { keys: ['basis trading'], text: (name, capital, chain) => `Put $${capital} of USDC into a delta-neutral basis vault on ${name} (${chain}) and leave the position open.` },
  { keys: ['collateral'], text: (name, capital, chain) => `Post $${capital} of collateral on ${name} (${chain}) and borrow a small amount against it.` },
  { keys: ['lend', 'cdp'], text: (name, capital, chain) => `Lend $${capital} of USDC on ${name} (${chain}) and leave the loan open.` },
  { keys: ['dex'], text: (name, capital, chain) => `Add $${capital} of liquidity to the main ${name} pool on ${chain} and leave it there.` },
  { keys: ['liquid staking', 'liquid restaking', 'restaking', 'staking pool', 'staking'], text: (name, capital, chain) => `Stake $${capital} of the chain's staking asset via ${name} on ${chain}; hold the receipt token.` },
  { keys: ['bridge'], text: (name, capital, chain) => `Move $${capital} of USDC onto ${chain} through ${name}, then put the bridged funds to work in its app.` },
  { keys: ['perpetual', 'derivative'], text: (name, capital, chain) => `Post $${capital} of USDC as margin on ${name} (${chain}) and open a single small hedged trade.` },
  { keys: ['prediction'], text: (name, capital, chain) => `Back one market on ${name} (${chain}) with $${capital}.` },
  { keys: ['stablecoin wrapper', 'stable'], text: (name, capital, chain) => `Hold $${capital} of the stable asset through ${name} on ${chain}.` },
  { keys: ['rwa'], text: (name, capital, chain) => `Buy $${capital} of the yield-bearing asset issued by ${name} on ${chain} and hold it.` },
  { keys: ['insurance'], text: (name, capital, chain) => `Take out $${capital} of cover with ${name} on ${chain} and keep the policy live.` },
  { keys: ['yield aggregator', 'yield'], text: (name, capital, chain) => `Place $${capital} of USDC in a ${name} yield vault on ${chain}; hold the shares.` },
  { keys: ['leveraged farm'], text: (name, capital, chain) => `Open a $${capital} leveraged farm on ${name} (${chain}) at the lowest leverage offered, and check the liquidation price every day.` },
  { keys: ['liquidity manager'], text: (name, capital, chain) => `Put $${capital} into a managed liquidity vault on ${name} (${chain}); hold the shares.` },
  { keys: ['indexes'], text: (name, capital, chain) => `Buy $${capital} of the ${name} index on ${chain} and hold it.` },
  { keys: ['anchor btc', 'decentralized btc'], text: (name, capital, chain) => `Mint $${capital} of the BTC-backed asset via ${name} on ${chain} and hold it.` },
  { keys: ['payments'], text: (name, capital, chain) => `Keep $${capital} in ${name} on ${chain} and pay through it once a week.` },
  { keys: ['cedefi'], text: (name, capital, chain) => `Place $${capital} of USDC in a ${name} vault on ${chain}; hold the shares.` },
  { keys: ['dual-token'], text: (name, capital, chain) => `Mint $${capital} of the stablecoin via ${name} on ${chain} and hold it.` },
  { keys: ['governance'], text: (name, capital, chain) => `Put $${capital} into ${name} on ${chain} and vote on one proposal a month.` },
  { keys: ['launchpad'], text: (name, capital, chain) => `Commit $${capital} of USDC to qualify for allocations on ${name} (${chain}) and join one sale.` },
  { keys: ['card'], text: (name, capital, chain) => `Get the ${name} card, load $${capital} onto it, and spend through it weekly.` },
  { keys: ['farm'], text: (name, capital, chain) => `Stake $${capital} of USDC in the ${name} farm on ${chain} and leave it staked.` },
  { keys: ['options'], text: (name, capital, chain) => `Post $${capital} of USDC as collateral on ${name} (${chain}) and open one small options position.` },
];

/** One action for a category, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  for (const entry of FARM_ACTIONS) {
    if (entry.keys.some((k) => c.includes(k))) return entry.text(p.name, capital, chain);
  }
  return `Put $${capital} of USDC into ${p.name} on ${chain} and leave the position open.`;
}

/** Second qualifying actions in precedence order: the first match wins. */
const SECOND_ACTIONS: Array<{ keys: string[]; text: (name: string, small: number, chain: string) => string }> = [
  { keys: ['lend', 'cdp', 'collateral'], text: (name, small) => `Borrow $${small} against the deposit on ${name} and pay it back within the week, so the wallet shows both sides of the position.` },
  { keys: ['dex', 'yield', 'leveraged farm'], text: (name, small, chain) => `Run a separate $${small} swap through ${name}'s main pool on ${chain}, apart from the deposit.` },
  { keys: ['perpetual', 'derivative'], text: (name, small) => `Close the hedge on ${name} and open a new $${small} one, so the account shows repeated use.` },
  { keys: ['prediction'], text: (name, small) => `Settle one market on ${name}, then open a $${small} position in a different market.` },
  { keys: ['staking', 'restak'], text: (name, small) => `Claim the staking rewards on ${name} and restake $${small} of them the same week.` },
  { keys: ['insurance'], text: (name, small) => `Top up the cover on ${name} by $${small}, so the policy shows continued use.` },
  { keys: ['rwa'], text: (name, small) => `Mint a further $${small} of the yield asset on ${name} in a second transaction, so the wallet shows repeated use.` },
];

/** A category's second, different qualifying action. */
function secondActionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const small = Math.max(10, Math.round(capital / 5));
  for (const entry of SECOND_ACTIONS) {
    if (entry.keys.some((k) => c.includes(k))) return entry.text(p.name, small, chain);
  }
  return `Use ${p.name}'s governance or points page for $${small} of activity on ${chain}.`;
}

/**
 * One protocol's farm plan: nine steps, each an action with a cost and a time,
 * plus the money netted. The plan comes from the protocol's own record
 * (category, chains, TVL, age) and the model's own numbers (implied value,
 * odds), never from a hand-written list of names. Step 8 nets the money: gas
 * burned against the odds-weighted implied value, capital returned on exit.
 * Gas figures are generic public estimates for the chains involved, not
 * quotes; where a step cannot be costed honestly, the plan says so rather
 * than inventing a number.
 */
export function buildFarmPlan(p: SnapshotProtocol, age: number | null, implied: number, odds: number): { steps: FarmStep[]; capital: number; gas: number; expected: number; net: number } {
  const chain = primaryChain(p);
  const capital = capitalFor(p);
  const holdDays = holdDaysFor(age);
  const weeks = Math.ceil(holdDays / 7);
  const setupGas = capital >= 150 ? 8 : 4;
  const gasTotal = 3 + setupGas + 2 * weeks + 3;
  const expectedValue = Math.round((odds / 100) * implied);
  const netValue = expectedValue - gasTotal;
  const topUp = Math.max(10, Math.round(capital / 5));
  const otherChain = p.chains.length > 1 ? p.chains[1]! : chain;
  const indirect = noDirectPath(p);
  const isChain = (p.category ?? '').toLowerCase() === 'chain';
  const route = isChain
      ? `You cannot deposit into ${p.name} directly — it is a chain, not an app — so farm its ecosystem instead: bridge $${capital} of USDC to ${chain} and use it in one of the apps there.`
      : `${p.name} lends without collateral and its pools are usually permissioned, so there is no deposit a reader can open. The closest route is its public app on ${chain} with $${capital} of USDC, if it has one — keep a record of whatever you do there.`;
  const netText = indirect
    ? `The money, on the closest route above: roughly $${gasTotal} of gas ($3 for the first transaction, $${setupGas} to set up, $2 a week over ${weeks} weeks, $3 to claim), and the $${capital} of capital returns when you exit. At ${odds}% odds against ${fmtUsd(implied)} implied, the odds-weighted value is ${fmtUsd(expectedValue)} — net ${netValue < 0 ? '−' : ''}${fmtUsd(Math.abs(netValue))} after gas. The route is indirect, so treat the net as a rough estimate.`
    : `The money: roughly $${gasTotal} of gas all in ($3 for the first transaction, $${setupGas} to set up, $2 a week over ${weeks} weeks, $3 to claim), and the $${capital} of capital returns when you exit. At ${odds}% odds against ${fmtUsd(implied)} implied, the odds-weighted value is ${fmtUsd(expectedValue)}, so after gas the net is ${netValue < 0 ? '−' : ''}${fmtUsd(Math.abs(netValue))}.`;
  const steps: FarmStep[] = [
    { cost: 'under $3 of gas for the first transaction', time: '5 minutes', text: `Open a wallet just for this farm, fund it with only what you intend to use, and keep its seed phrase somewhere offline.` },
    { cost: `$${capital} of capital and about $${setupGas} of gas`, time: '15 minutes to set up', text: indirect ? route : actionFor(p, capital, chain) },
    { cost: `about $${topUp} of activity and $2 of gas`, time: '10 minutes', text: indirect ? `Each week, do one qualifying action on ${chain} — a deposit, a swap or a vote in an app that runs there.` : secondActionFor(p, capital, chain) },
    {
      cost: `about $${topUp} of capital and $2 of gas`,
      time: '10 minutes',
      text: p.chains.length > 1 ? `Do the main action again on ${otherChain} with $${topUp}, so the wallet is active on two chains.` : `Add $${topUp} to the position on ${chain} in a second transaction, so the wallet shows repeated use.`,
    },
    { cost: 'about $2 of gas a week', time: '10 minutes a week', text: `Do one qualifying action every week — a deposit, a borrow, a swap or a vote.` },
    { cost: `the $${capital} stays in the position`, time: `${holdDays} days`, text: `Keep the position open for at least ${holdDays} days so the activity lands in more than one snapshot.` },
    { cost: 'no fee to check, and never pay to claim', time: '10 minutes', text: `Before withdrawing, open the protocol's own points or rewards page and claim only through the link it publishes.` },
    { cost: `$${gasTotal} of gas in total`, time: `${holdDays} days, ${weeks} weekly actions`, text: netText },
    { cost: 'nothing but the log', time: '5 minutes', text: `Write the wallet, the dates and every transaction down in a farm log, then unwind in a single transaction once the claim is done.` },
  ];
  return { steps, capital, gas: gasTotal, expected: expectedValue, net: netValue };
}

// ---- The live set, the compact rows, the whole radar ---------------------------

/** Live-token protocols by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !hasNoToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_LIMIT)
    .map((p) => ({
      name: p.name,
      slug: p.slug,
      chains: p.chains,
      category: p.category,
      change_7d: p.change_7d,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
    }));
}

/** One board row, compacted for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  const compact: RadarRow = {
    rank: row.rank,
    name: row.name,
    slug: row.slug,
    chains: row.chains,
    category: row.category,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    mcap_usd: row.mcap_usd,
    age_days: row.age_days,
    ratio: row.model.ratio,
    implied_value_usd: row.implied_value_usd,
    predicted_log_mcap: row.model.predicted_log_mcap,
    comp_implied_usd: row.model.comp_implied_usd,
    comp_multiple: row.model.comp_multiple,
    comp_peers: row.model.comp_peers,
    odds_pct: row.odds_pct,
    tier: row.tier,
    score: row.score,
    heat: row.heat,
    reason: row.reason,
    farm_steps: row.farm_steps,
    capital_usd: row.capital_usd,
    rank_lo: row.rank_lo,
    gas_usd: row.gas_usd,
    rank_hi: row.rank_hi,
    on_watchlist: false,
    expected_value_usd: row.expected_value_usd,
    net_value_usd: row.net_value_usd,
  };
  return compact;
}

/** The comps' fit, or a refusal when the fit is singular. */
function fitOrThrow(comps: SnapshotProtocol[], asOf: string): ModelCoefficients {
  const beta = fitOls(comps, asOf);
  if (beta === null) throw new SnapshotError('the comps fit is singular');
  return beta;
}

/** The dashboard's full render, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  // The fit, the checks and the board all come from this snapshot's own comps.
  const comps = compsOf(snapshot);
  const beta = fitOrThrow(comps, snapshot.as_of);
  const validation = {
    loo: looValidation(comps, snapshot.as_of),
    blind: blindValidation(comps, snapshot.as_of),
    walk_forward: walkForwardValidation(comps, snapshot.as_of),
  };
  const live = liveRows(snapshot);
  const compTable = computeComps(snapshot);
  const { board } = buildBoard(snapshot, beta, comps, compTable);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const countTier = (tier: BoardRow['tier']): number => board.filter((r) => r.tier === tier).length;
  const tiers = { worth: countTier('Worth'), marginal: countTier('Marginal'), skip: countTier('Skip') };
  const trade = snapshot.protocols.filter((p) => !hasNoToken(p)).length;
  const preToken = snapshot.protocols.length - trade;
  const rows = board.map((r) => ({ ...radarRow(r), on_watchlist: snapshot.watchlist.includes(r.slug) }));
  const radar: RadarData = {
    model_version: MODEL_LABEL,
    model: {
      intercept: beta.intercept,
      growth: beta.growth,
      log_tvl: beta.log_tvl,
      log_chains: beta.log_chains,
      record_years: beta.record_years,
    },
    comp_model: CROSSCHECK,
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    source: snapshot.source,
    comps: compTable,
    validation,
    tiers,
    accounting: { total: snapshot.protocols.length, trade, pre_token: preToken, priced: board.length, watchlist: snapshot.watchlist.length },
    comps_n: comps.length,
    board_size: board.length,
    watchlist_size: snapshot.watchlist.length,
    live_size: live.length,
    early_size: early,
    rows,
    live,
  };
  const built = { board, radar };
  return built;
}

// ---- Reading the snapshot, and the gate ----------------------------------------

/** A snapshot from a file's text, refused unless it has the shape the model scores. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (_e) {
    throw new SnapshotError('snapshot.json is not JSON');
  }
}

export function parseSnapshot(text: string): Snapshot {
  const raw = parseJson(text);
  const need = (ok: boolean, message: string): void => {
    if (!ok) throw new SnapshotError(message);
  };
  need(typeof raw === 'object' && raw !== null && !Array.isArray(raw), 'snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  need(typeof o.as_of === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.as_of), 'snapshot.json has no as_of date');
  need(typeof o.source === 'string', 'snapshot.json has no source');
  need(typeof o.floor_usd === 'number' && Number.isSafeInteger(o.floor_usd) && o.floor_usd > 0, 'snapshot.json has no floor_usd');
  need(Array.isArray(o.protocols), 'snapshot.json has no protocols array');
  need(Array.isArray(o.watchlist) && o.watchlist.every((s) => typeof s === 'string'), 'snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    need(typeof v === 'object' && v !== null && !Array.isArray(v), `snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    need(
      typeof p.slug === 'string' && typeof p.name === 'string' && typeof p.tvl_usd === 'number' && Number.isFinite(p.tvl_usd),
      `snapshot.json's protocol ${i} lacks a slug, a name or a TVL`,
    );
    return {
      name: p.name,
      slug: p.slug,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      category: typeof p.category === 'string' ? p.category : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      tvl_usd: p.tvl_usd,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
    };
  });
  const snapshot: Snapshot = {
    protocols,
    as_of: o.as_of,
    watchlist: o.watchlist as string[],
    floor_usd: o.floor_usd,
    source: o.source,
  };
  return snapshot;
}

/** The reason a board fails the gate, or null: coverage, ranks, order, one shared implied value, farm steps. */
function rowIssue(r: BoardRow): string | null {
  const steps = r.farm_steps;
  if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
  const tooLong = steps.find((s) => s.length < 20 || s.length > 600);
  if (tooLong !== undefined) return `${r.slug} has a farm step of ${tooLong.length} characters`;
  const badValue = !Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0;
  if (badValue) return `${r.slug} has implied value ${r.implied_value_usd}`;
  return null;
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const present = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !present.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  }
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  }
  if (board.length >= 2) {
    const first = board[0]!.implied_value_usd;
    const last = board[board.length - 1]!.implied_value_usd;
    if (first === last) return `all ${board.length} rows share the same implied value $${first}: a board that ranks nothing by value is not a ranking`;
  }
  const bad = board.find((r) => rowIssue(r) !== null);
  if (bad !== undefined) return rowIssue(bad);
  return null;
}

/** data.js, compact: the dashboard's whole dataset in one script, no fetch, no network. */
export function dataScript(radar: RadarData): string {
  const body = JSON.stringify(radar);
  return 'window.RADAR=' + body + ';\n';
}
