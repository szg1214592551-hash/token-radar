// The token radar's model, radar-2: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and every
// other pre-token protocol below the watchlist floor that passes the house's own launch-candidate
// rule: not a bridge, a liquid-staking or restaking product, a CEX, a versioned pool, a wrapped or
// staked product, or an exchange's own product. A protocol is pre-token when its record carries no
// token (no market cap, no CoinGecko id, no symbol); the snapshot's live-token protocols are kept
// apart and shown as the market's own values, never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures, and the multiple is fitted from this
// very snapshot at run time, never hardcoded. It is an implied MARKET CAP (the multiple is fitted
// on mcap/TVL; the snapshot carries no FDV field, so no FDV figure is ever claimed):
//
//   multiple   = the category's median mcap/TVL over the live-token protocols, shrunk toward the
//                global median (prior weight 10), from categories with at least 3 live protocols;
//                every other category uses the global median. Clamped to [0.05, 1.5].
//                The median is used, not a mean, so one outlier cannot drag a category: a
//                log-space (geometric-mean) fit was tested on the same held-out split and scored
//                worse (1.556 vs 1.479), so it was not adopted.
//   attrib     = 0.5 when the protocol's TVL is pass-through capital or a stable asset, else 1.0.
//                Risk Curators and Onchain Capital Allocators allocate capital into other
//                protocols, so the same dollar is counted twice in DefiLlama's totals; stable
//                assets (CDP and the stable-named categories) have mcap/TVL ~ 1 by construction,
//                so a fitted multiple adds no information there. Category-level only: no protocol
//                name is ever special-cased.
//   base       = tvl_usd x multiple x attrib
//   growth     = clamp(change_7d, -60, 120) per cent; growthMult = 1 + (growth / 100) x GROWTH_WEIGHT
//                (grid-searched, see validateModel). The clamp means growthMult is never below
//                0.1 and the implied value can never go negative from growth.
//   maturity   = 0.5 + min(age_days, 1095) / 1095 x 0.5    (age_days unknown: 365)
//                Age shows no linear signal in the calibration (partial R-squared of age after
//                log TVL is 0.001), and bucketed age factors fitted from the same data score
//                worse held out (1.79 vs 1.48), so the linear factor is kept as shrinkage on
//                young and unknown-age rows, not as an age prediction: removing it worsens the
//                held-out error to 1.600.
//   implied    = max(1, round(base x growthMult x maturity))     (implied market cap, dollars)
//
// The launch score is a separate, display-only sort key: score = implied x integrityMult x signal.
// integrityMult discounts rows whose own figures trip a flag (spike 0.65, fresh 0.85, thin 0.90,
// ageless 0.95; no flag 1.0; multiplied when several trip). signal is a launch-likelihood
// heuristic from snapshot-only signals (age band, 7-day growth band, TVL band, chain count),
// disclosed in full on the page. The board's ranks stay by implied value, as the gate requires;
// the page may sort by score, with a switch back to implied value.
//
// The weights were chosen by grid search on a held-out split of the live-token protocols (see
// validateModel, which recomputes the same split at run time and reports it, with the ablation
// table and a bootstrap interval): the fitted model beats the starter's flat 0.25 multiple on
// held-out live tokens, and the dashboard states the error honestly, because a multiple is a
// benchmark, not a prediction. No protocol name is ever special-cased: the same function scores
// every row.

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

/** The model's constants: weights, clamps and the fitting prior. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  shrink_prior: number;
  multiple_floor: number;
  multiple_cap: number;
  min_category_n: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 1.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.5,
  maturity_range: 0.5,
  maturity_days: 1095,
  unknown_age_days: 365,
  shrink_prior: 10,
  multiple_floor: 0.05,
  multiple_cap: 1.5,
  min_category_n: 3,
};

import { createHash } from 'node:crypto';

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One fitted category: how many live protocols it rests on, the raw median, the shrunk value. */
export interface CategoryMultiple {
  n: number;
  raw_median: number;
  shrunk: number;
}

/** The multiples fitted from the snapshot's own live-token protocols. */
export interface FittedModel {
  global_multiple: number;
  multiples: Record<string, number>;
  category_detail: Record<string, CategoryMultiple>;
  n_live: number;
  n_categories: number;
}

/** One integrity flag: a signal from the snapshot's own figures, never a verdict. */
export interface IntegrityFlag {
  code: 'spike' | 'fresh' | 'thin' | 'ageless';
  label: string;
  note: string;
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
    multiple: number;
    multiple_source: string;
    multiple_capped: boolean;
    attribution: 'attributed' | 'pass-through' | 'stable';
    attribution_multiplier: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  integrity_multiplier: number;
  launch_signal: number;
  launch_signal_reason: string;
  launch_score_usd: number;
  flags: IntegrityFlag[];
  farm_steps: string[];
  /** Where this row sits in its own category, by implied value: the category's median implied
   * value, this row's rank and size in the category, its percentile (0-100), and the effective
   * multiple (implied mcap per $1 of attributed TVL). All computed from the board itself. */
  cat_median_implied: number;
  cat_rank: number;
  cat_n: number;
  cat_percentile: number;
  eff_multiple: number;
  /** The farm monitoring tier, from snapshot-only signals (see monitorTier): young and growing,
   * pass-through / stable TVL, or neither — with the reason citing the row's own figures. */
  monitor_tier: 'hot' | 'attrib' | 'cold';
  monitor_reason: string;
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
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
  multiple: number;
  multiple_source: string;
  multiple_capped: boolean;
  attribution: 'attributed' | 'pass-through' | 'stable';
  attribution_multiplier: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  integrity_multiplier: number;
  launch_signal: number;
  launch_signal_reason: string;
  launch_score_usd: number;
  flags: IntegrityFlag[];
  cat_median_implied: number;
  cat_rank: number;
  cat_n: number;
  cat_percentile: number;
  eff_multiple: number;
  monitor_tier: 'hot' | 'attrib' | 'cold';
  monitor_reason: string;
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
  ratio: number | null;
  predicted_usd: number | null;
}

/** The held-out validation, recomputed from the snapshot at run time. */
export interface Validation {
  n_live: number;
  train_n: number;
  test_n: number;
  final_train_err: number;
  final_test_err: number;
  starter_test_err: number;
  median_factor_off: number;
  loglog_slope: number;
  loglog_intercept: number;
  loglog_r2: number;
  /** The ablation table, all on the same test split: growth weight 1.0, no maturity factor,
   * bucketed maturity factors, and the three extra baselines. */
  ablation: {
    gw10_test: number;
    no_maturity_test: number;
    bucketed_test: number;
    tvl_only_test: number;
    cat_ratio_only_test: number;
    global_only_test: number;
  };
  /** Paired bootstrap (seeded, 10,000 resamples) of (starter - fitted) median error on test. */
  bootstrap: { ci_low: number; ci_high: number; p_beats_starter: number };
}

/** Everything the dashboard needs: the board, the live set, the fitted model and its validation. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  fitted: FittedModel;
  validation: Validation;
  watchlist: string[];
  protocols_total: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  /** Rows whose multiple is the global fallback (category too thin to fit), and rows at the cap. */
  global_fallback_rows: number;
  capped_rows: number;
  /** sha256 of the canonical board JSON (no trailing newline): identical across runs. */
  board_sha256: string;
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

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty array of numbers. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** The deterministic 70/30 split for the held-out validation: the md5 of the slug, first 8 hex
 * digits, mod 10 under 3 is the test split. The low bits of a small string hash are biased by
 * the slug's last characters, so the split uses a cryptographic digest. */
function inTestSplit(slug: string): boolean {
  const hex = createHash('md5').update(slug).digest('hex').slice(0, 8);
  return parseInt(hex, 16) % 10 < 3;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** The live-token protocols with a usable market cap: the model's training ground. */
function livePriced(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

/**
 * Fit the multiples from the snapshot's own live-token protocols: each category's median mcap/TVL,
 * shrunk toward the global median with a prior weight, from categories with enough live protocols;
 * every other category uses the global median. Nothing here names a protocol.
 */
export function fitModel(snapshot: Snapshot, model: ModelConstants = MODEL): FittedModel {
  const live = livePriced(snapshot);
  const global = live.length > 0 ? median(live.map((p) => p.mcap_usd! / p.tvl_usd)) : 0.2;
  const byCategory = new Map<string, number[]>();
  for (const p of live) {
    const key = p.category ?? 'Other';
    const list = byCategory.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    byCategory.set(key, list);
  }
  const multiples: Record<string, number> = {};
  const category_detail: Record<string, CategoryMultiple> = {};
  for (const [category, ratios] of [...byCategory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (ratios.length < model.min_category_n) continue;
    const raw = median(ratios);
    const shrunk = (ratios.length * raw + model.shrink_prior * global) / (ratios.length + model.shrink_prior);
    multiples[category] = Math.min(model.multiple_cap, Math.max(model.multiple_floor, shrunk));
    category_detail[category] = { n: ratios.length, raw_median: Math.round(raw * 1e4) / 1e4, shrunk: Math.round(multiples[category] * 1e4) / 1e4 };
  }
  return {
    global_multiple: Math.round(global * 1e4) / 1e4,
    multiples,
    category_detail,
    n_live: live.length,
    n_categories: Object.keys(multiples).length,
  };
}

/** The multiple one protocol gets, and where it came from. */
function multipleFor(p: SnapshotProtocol, fitted: FittedModel): { multiple: number; source: string } {
  const own = p.category === null ? undefined : fitted.multiples[p.category];
  if (own !== undefined) return { multiple: own, source: `fitted ${p.category} median` };
  return { multiple: fitted.global_multiple, source: 'global median' };
}

/** TVL attribution: is this protocol's TVL its own, or capital passing through it?
 * Curators and onchain allocators deploy capital into other protocols, so the same dollar is
 * counted at the curator and at the market it sits in; stable assets have mcap/TVL ~ 1 by
 * construction, so a fitted multiple adds no information there. Category-level only, never a
 * name: the discount is 0.5, disclosed wherever the value is shown. */
const PASS_THROUGH_CATEGORIES = new Set(['Risk Curators', 'Onchain Capital Allocator']);
const STABLE_CATEGORIES = new Set(['CDP', 'Dual-Token Stablecoin', 'Stablecoin Wrapper', 'Algo-Stables', 'Stablecoin Issuer']);

export function attributionFor(p: SnapshotProtocol): { kind: 'attributed' | 'pass-through' | 'stable'; multiplier: number } {
  if (p.category !== null && PASS_THROUGH_CATEGORIES.has(p.category)) return { kind: 'pass-through', multiplier: 0.5 };
  if (p.category !== null && STABLE_CATEGORIES.has(p.category)) return { kind: 'stable', multiplier: 0.5 };
  return { kind: 'attributed', multiplier: 1 };
}

/** The integrity discount: a flag means the row's own figures deserve a second look, so the
 * launch score (not the implied value) is discounted. One flag each; multiplied when several trip. */
const FLAG_DISCOUNT: Record<string, number> = { spike: 0.65, fresh: 0.85, thin: 0.9, ageless: 0.95 };

export function integrityMult(flags: IntegrityFlag[]): number {
  let m = 1;
  for (const f of flags) m *= FLAG_DISCOUNT[f.code] ?? 1;
  return Math.round(m * 100) / 100;
}

/** The launch signal: a heuristic for how likely a launch is soon, from snapshot-only signals.
 * Age runs against a launch the longer a protocol has gone without a token; growth, size and
 * chain breadth run for it. Every factor is a disclosed band, never a fitted number: the signal
 * is a sorting aid, not a prediction. */
export function launchSignal(p: SnapshotProtocol, age: number | null): { signal: number; reason: string } {
  const ageF = age === null ? 0.75 : age < 180 ? 1 : age < 730 ? 0.85 : 0.6;
  const g = p.change_7d;
  const growthF = g === null ? 0.9 : g > 0 ? 1 : g >= -20 ? 0.9 : 0.8;
  const scaleF = p.tvl_usd >= 1_000_000_000 ? 1 : p.tvl_usd >= 100_000_000 ? 0.9 : 0.8;
  const reachF = p.chains.length >= 3 ? 1 : p.chains.length === 2 ? 0.95 : 0.9;
  const signal = Math.round(ageF * growthF * scaleF * reachF * 100) / 100;
  const drivers: Array<[number, string]> = [
    [ageF, age === null ? 'age unknown' : age < 180 ? 'young, launch window open' : age < 730 ? 'running 6–24 months' : 'no token for 2+ years'],
    [growthF, g === null ? 'no growth reported' : g > 0 ? 'TVL growing' : 'TVL shrinking'],
    [scaleF, p.tvl_usd >= 1_000_000_000 ? 'over $1B TVL' : p.tvl_usd >= 100_000_000 ? '$100M–$1B TVL' : 'under $100M TVL'],
    [reachF, p.chains.length >= 3 ? 'on 3+ chains' : p.chains.length === 2 ? 'on 2 chains' : 'single chain'],
  ];
  drivers.sort((a, b) => a[0] - b[0]);
  return { signal, reason: drivers[0]![1] };
}

/** The farm monitoring tier: which rows deserve a closer watch, from snapshot-only signals.
 * hot is young (<180 days) and growing (7-day TVL up) — the launch window is still open and
 * money is flowing in. attrib is a pass-through or stable row (TVL halved): judge the net
 * value, not the headline TVL. cold is everything else, with the reason naming the binding
 * fact (money leaving, an old listing, or a thin signal). The reason always cites the row's
 * own figures, never a field the snapshot does not carry — there is no incentive program,
 * audit status or launch date in the sealed snapshot, so no tier ever claims one. */
export function monitorTier(
  p: SnapshotProtocol,
  age: number | null,
): { tier: 'hot' | 'attrib' | 'cold'; reason: string } {
  const ch = p.change_7d;
  const attrib = attributionFor(p);
  if (ch !== null && ch > 0 && age !== null && age < 180) {
    return { tier: 'hot', reason: `7d +${ch.toFixed(1)}% and ${age} days old — young and growing, watch the launch window.` };
  }
  if (attrib.multiplier === 0.5) {
    return {
      tier: 'attrib',
      reason: `TVL is ${attrib.kind === 'pass-through' ? 'pass-through capital' : 'a stable asset'} (×0.5) — judge the net value, not the headline TVL.`,
    };
  }
  if (ch !== null && ch <= 0) {
    return { tier: 'cold', reason: `7d ${ch.toFixed(1)}% — money is leaving.` };
  }
  if (age !== null && age >= 730) {
    return { tier: 'cold', reason: `${age} days with no token — the launch window has narrowed.` };
  }
  if (ch !== null && ch > 0) {
    return { tier: 'cold', reason: `7d +${ch.toFixed(1)}% but ${age === null ? 'age unknown' : age + ' days old'} — growing, but no longer new.` };
  }
  if (ch === null) {
    return { tier: 'cold', reason: 'No 7-day change reported — thin signal.' };
  }
  return { tier: 'cold', reason: 'Age unknown — thin signal.' };
}

/** The maturity multiplier for an age in days (null: the unknown-age default). */
function maturityMult(age: number | null, model: ModelConstants): number {
  const a = age ?? model.unknown_age_days;
  return model.maturity_floor + (Math.min(Math.max(a, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
}

/** The three multipliers and the implied value one protocol gets. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  fitted: FittedModel,
  model: ModelConstants = MODEL,
): { implied: number; multiple: number; source: string; capped: boolean; attribution: 'attributed' | 'pass-through' | 'stable'; attributionMult: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const { multiple, source } = multipleFor(protocol, fitted);
  const attrib = attributionFor(protocol);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const mm = maturityMult(age, model);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * attrib.multiplier * growthMult * mm));
  return { implied, multiple, source, capped: multiple >= model.multiple_cap, attribution: attrib.kind, attributionMult: attrib.multiplier, growthPct, growthMult, maturityMult: mm, age };
}

/** The starter's flat model, for the validation's baseline. */
function starterImplied(protocol: SnapshotProtocol, asOf: string): number {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(120, Math.max(-60, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * 0.5;
  const a = age ?? 365;
  const mm = 0.6 + (Math.min(Math.max(a, 0), 1095) / 1095) * 0.4;
  return Math.max(1, Math.round(protocol.tvl_usd * 0.25 * growthMult * mm));
}

/** A seeded PRNG, so the bootstrap interval is identical on every run. */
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

/**
 * The held-out validation, recomputed from the snapshot: the live-token protocols split 70/30 by a
 * hash of the slug; the multiples are fitted on the train split only, and both the fitted model and
 * the starter's flat 0.25 are scored on the test split by the median absolute log error. Also the
 * log-log fit of market cap on TVL, which says how much TVL alone explains. The ablation table
 * scores every variant on the same test split, and the bootstrap interval is a paired resample
 * (seeded) of the test errors, so the 15% headline carries its uncertainty with it.
 */
export function validateModel(snapshot: Snapshot, model: ModelConstants = MODEL): Validation {
  const live = livePriced(snapshot);
  const train: SnapshotProtocol[] = [];
  const test: SnapshotProtocol[] = [];
  for (const p of live) (inTestSplit(p.slug) ? test : train).push(p);
  const trainSnap: Snapshot = { ...snapshot, protocols: train };
  const fittedTrain = fitModel(trainSnap, model);
  const err = (items: SnapshotProtocol[], predict: (p: SnapshotProtocol) => number): number => {
    if (items.length === 0) return 0;
    return median(items.map((p) => Math.abs(Math.log(predict(p) / p.mcap_usd!))));
  };
  const errList = (items: SnapshotProtocol[], predict: (p: SnapshotProtocol) => number): number[] =>
    items.map((p) => Math.abs(Math.log(predict(p) / p.mcap_usd!)));
  const finalTrain = err(train, (p) => impliedValue(p, snapshot.as_of, fittedTrain, model).implied);
  const finalTest = err(test, (p) => impliedValue(p, snapshot.as_of, fittedTrain, model).implied);
  const starterTest = err(test, (p) => starterImplied(p, snapshot.as_of));
  // Ablations, all on the same test split with the train-fitted multiples.
  const gw10Test = err(test, (p) => impliedValue(p, snapshot.as_of, fittedTrain, { ...model, growth_weight: 1 }).implied);
  const noMatTest = err(test, (p) => impliedValue(p, snapshot.as_of, fittedTrain, { ...model, maturity_floor: 1, maturity_range: 0 }).implied);
  const bandOf = (age: number | null): string => (age === null ? 'null' : age < 180 ? '<180d' : age < 730 ? '180-730d' : '>730d');
  const bandLog: Record<string, { n: number; med: number | null }> = {};
  for (const b of ['<180d', '180-730d', '>730d', 'null']) {
    const vals = train.filter((p) => bandOf(ageDays(snapshot.as_of, p.listed_at)) === b).map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
    bandLog[b] = { n: vals.length, med: vals.length > 0 ? median(vals) : null };
  }
  const refBand = bandLog['180-730d']!.med ?? 0;
  const bucketedTest = err(test, (p) => {
    const b = bandOf(ageDays(snapshot.as_of, p.listed_at));
    const med = bandLog[b]!.med;
    const mm = med === null ? 1 : Math.exp(med - refBand);
    const g = p.change_7d === null || !Number.isFinite(p.change_7d) ? 0 : Math.min(120, Math.max(-60, p.change_7d));
    const gm = 1 + (g / 100) * model.growth_weight;
    const mult = fittedTrain.multiples[p.category ?? ''] ?? fittedTrain.global_multiple;
    return Math.max(1, Math.round(p.tvl_usd * mult * gm * mm));
  });
  const tvlOnlyTest = err(test, (p) => Math.max(1, Math.round(p.tvl_usd)));
  const catRatioOnlyTest = err(test, (p) => Math.max(1, Math.round(p.tvl_usd * (fittedTrain.multiples[p.category ?? ''] ?? fittedTrain.global_multiple))));
  const globalOnlyTest = err(test, (p) => Math.max(1, Math.round(p.tvl_usd * fittedTrain.global_multiple)));
  // Paired bootstrap of (starter - fitted) median error on test.
  const fitErrs = errList(test, (p) => impliedValue(p, snapshot.as_of, fittedTrain, model).implied);
  const stErrs = errList(test, (p) => starterImplied(p, snapshot.as_of));
  const rnd = mulberry32(20261128);
  const boots: number[] = [];
  for (let i = 0; i < 10000; i++) {
    const idx: number[] = [];
    for (let j = 0; j < test.length; j++) idx.push(Math.floor(rnd() * test.length));
    boots.push(median(idx.map((k) => stErrs[k]!)) - median(idx.map((k) => fitErrs[k]!)));
  }
  boots.sort((a, b) => a - b);
  const ciLow = boots[Math.floor(0.05 * boots.length)]!;
  const ciHigh = boots[Math.floor(0.95 * boots.length)]!;
  const pBeats = boots.filter((b) => b > 0).length / boots.length;
  const xs = live.map((p) => Math.log(p.tvl_usd));
  const ys = live.map((p) => Math.log(p.mcap_usd!));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let sxy = 0;
  let sxx = 0;
  let sst = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    sst += (ys[i]! - my) ** 2;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const intercept = my - slope * mx;
  let ssr = 0;
  for (let i = 0; i < xs.length; i++) ssr += (ys[i]! - (intercept + slope * xs[i]!)) ** 2;
  return {
    n_live: live.length,
    train_n: train.length,
    test_n: test.length,
    final_train_err: Math.round(finalTrain * 1000) / 1000,
    final_test_err: Math.round(finalTest * 1000) / 1000,
    starter_test_err: Math.round(starterTest * 1000) / 1000,
    median_factor_off: Math.round(Math.exp(finalTest) * 10) / 10,
    loglog_slope: Math.round(slope * 1000) / 1000,
    loglog_intercept: Math.round(intercept * 1000) / 1000,
    loglog_r2: Math.round((sst === 0 ? 0 : 1 - ssr / sst) * 1000) / 1000,
    ablation: {
      gw10_test: Math.round(gw10Test * 1000) / 1000,
      no_maturity_test: Math.round(noMatTest * 1000) / 1000,
      bucketed_test: Math.round(bucketedTest * 1000) / 1000,
      tvl_only_test: Math.round(tvlOnlyTest * 1000) / 1000,
      cat_ratio_only_test: Math.round(catRatioOnlyTest * 1000) / 1000,
      global_only_test: Math.round(globalOnlyTest * 1000) / 1000,
    },
    bootstrap: {
      ci_low: Math.round(ciLow * 1000) / 1000,
      ci_high: Math.round(ciHigh * 1000) / 1000,
      p_beats_starter: Math.round(pBeats * 1000) / 1000,
    },
  };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** The house's wrapped / staked words, as whole words, in any case. */
const WRAPPED = /\b(wrapped|staked|staking)\b/i;
/** The house's excluded categories: bridges, liquid staking and restaking, CEX. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** The house's exchange names: a protocol beginning with one is the exchange's own product. */
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol passes the house's launch-candidate rule (the watchlist's rule, applied to every row). */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED.test(p.name)) return false;
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

/**
 * The integrity flags: signals from the snapshot's own figures, each labelled as a signal, never a
 * verdict. A spike is a 7-day TVL jump past 100%; fresh is a protocol under 90 days old already over
 * $100M of TVL; thin is a missing 7-day change; ageless is a missing listing date.
 */
export function integrityFlags(p: SnapshotProtocol, age: number | null): IntegrityFlag[] {
  const flags: IntegrityFlag[] = [];
  const growth = p.change_7d;
  if (growth !== null && growth > 100) {
    flags.push({
      code: 'spike',
      label: 'TVL spike',
      note: `TVL rose ${Math.round(growth)}% in 7 days: check the inflow is sticky, not one deposit or a points rush.`,
    });
  }
  if (age !== null && age < 90 && p.tvl_usd >= 100_000_000) {
    flags.push({
      code: 'fresh',
      label: 'New and large',
      note: `Listed ${age} days ago and already at $${Math.round(p.tvl_usd / 1_000_000)}M TVL: fast money can be mercenary capital.`,
    });
  }
  if (growth === null) {
    flags.push({ code: 'thin', label: 'Thin signal', note: 'No 7-day change reported: the growth multiplier uses 0%.' });
  }
  if (age === null) {
    flags.push({ code: 'ageless', label: 'Age unknown', note: 'No listing date recorded: the maturity multiplier uses the 365-day default.' });
  }
  return flags;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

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

/** What one transaction costs on a chain, in the words a farmer budgets with. */
function gasFor(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes('ethereum')) return 'about $3–15 of gas per transaction';
  if (c.includes('solana')) return 'about $0.01 of gas per transaction';
  if (c.includes('bsc') || c.includes('bnb')) return 'about $0.10–0.30 of gas per transaction';
  if (c.includes('polygon')) return 'about $0.05–0.20 of gas per transaction';
  if (c.includes('avalanche')) return 'about $0.20–0.80 of gas per transaction';
  if (c.includes('arbitrum') || c.includes('optimism') || c.includes('base') || c.includes('blast') || c.includes('mode') || c.includes('scroll') || c.includes('zksync') || c.includes('linea') || c.includes('mantle') || c.includes('fraxtal') || c.includes('ink') || c.includes('unichain')) {
    return 'about $0.05–0.50 of gas per transaction';
  }
  if (c.includes('fantom') || c.includes('gnosis') || c.includes('celo') || c.includes('moonbeam')) return 'about $0.05–0.20 of gas per transaction';
  if (c.includes('sui') || c.includes('aptos') || c.includes('near') || c.includes('tron') || c.includes('cosmos')) return 'about $0.01–0.10 of gas per transaction';
  return 'about $1–3 of gas per transaction';
}

/** How much capital one farm position needs, from the protocol's own TVL — and from its chain:
 * on Ethereum mainnet a $50 position is eaten by gas ($3–15 a transaction), so the floor there
 * is $1,000; on L2s and cheap chains the TVL bands ($50–250) stand. */
function capitalFor(p: SnapshotProtocol, chain: string): number {
  if (chain.toLowerCase().includes('ethereum')) return 1000;
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** The gas a plan of six transactions costs on a chain, in dollars (midpoint of the gas band):
 * the wear figure the detail view shows beside the capital. */
export function gasUsdMid(chain: string): number {
  const c = chain.toLowerCase();
  if (c.includes('ethereum')) return 9;
  if (c.includes('solana')) return 0.01;
  if (c.includes('bsc') || c.includes('bnb')) return 0.2;
  if (c.includes('polygon')) return 0.125;
  if (c.includes('avalanche')) return 0.5;
  if (c.includes('arbitrum') || c.includes('optimism') || c.includes('base') || c.includes('blast') || c.includes('mode') || c.includes('scroll') || c.includes('zksync') || c.includes('linea') || c.includes('mantle') || c.includes('fraxtal') || c.includes('ink') || c.includes('unichain')) return 0.275;
  if (c.includes('fantom') || c.includes('gnosis') || c.includes('celo') || c.includes('moonbeam')) return 0.125;
  if (c.includes('sui') || c.includes('aptos') || c.includes('near') || c.includes('tron') || c.includes('cosmos')) return 0.055;
  return 2;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('index')) return `Buy $${capital} of the ${name} index on ${chain} and hold it.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('payment')) return `Route $${capital} of payments through ${name} on ${chain}.`;
  if (c.includes('launchpad')) return `Commit $${capital} to a ${name} launch on ${chain} and hold the allocation.`;
  if (c.includes('locker')) return `Lock $${capital} worth of the chain's asset in ${name} on ${chain} for the longest term.`;
  if (c.includes('nft')) return `Buy or list one NFT through ${name} on ${chain} with $${capital}.`;
  if (c.includes('basis')) return `Deposit $${capital} as margin for a ${name} basis position on ${chain}.`;
  if (c.includes('privacy')) return `Shield $${capital} through ${name} on ${chain} and keep the receipt.`;
  if (c.includes('ai')) return `Deposit $${capital} into ${name} on ${chain} and run one agent task with it.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The weekly action: the same branch set as actionFor, phrased as what to do each week. */
function weeklyFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Top up the ${name} position with a small deposit or a small borrow on ${chain} each week.`;
  if (c.includes('index')) return `Rebalance the ${name} index position on ${chain} once a week.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Add a little more liquidity to the ${name} pool on ${chain}, or rotate it to the best pool, once a week.`;
  if (c.includes('bridge')) return `Bridge a small amount through ${name} to ${chain} once a week.`;
  if (c.includes('staking') || c.includes('restak')) return `Restake the staking rewards from ${name} once a week.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option')) return `Adjust the hedged position on ${name} once a week.`;
  if (c.includes('prediction')) return `Place one small market position on ${name} each week.`;
  if (c.includes('curator') || c.includes('allocator')) return `Add a little more to the ${name} vault on ${chain} once a week.`;
  if (c.includes('stable')) return `Mint or deposit a small amount of the stable asset through ${name} on ${chain} each week.`;
  if (c.includes('rwa')) return `Add a little more to the ${name} yield-bearing asset on ${chain} each week.`;
  if (c.includes('insurance')) return `Review the ${name} cover on ${chain} once a week and top it up if it lapsed.`;
  if (c.includes('payment')) return `Route a small payment through ${name} on ${chain} each week.`;
  if (c.includes('launchpad')) return `Check ${name} for a new launch on ${chain} each week and commit a small amount when one opens.`;
  if (c.includes('locker')) return `Check the ${name} lock on ${chain} once a week and extend it when it nears expiry.`;
  if (c.includes('nft')) return `List or buy one small NFT through ${name} on ${chain} each week.`;
  if (c.includes('basis')) return `Rebalance the ${name} basis position on ${chain} once a week.`;
  if (c.includes('privacy')) return `Shield a small amount through ${name} on ${chain} each week.`;
  if (c.includes('ai')) return `Run one more agent task with the ${name} deposit on ${chain} each week.`;
  return `Make one more qualifying deposit into ${name} on ${chain} each week.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 * The top 20 rows name the protocol's own chains (up to three) in the main action; every other row
 * uses the category template on its first chain, and the page says so. The snapshot records no
 * incentive program for any protocol, so every plan carries the same honest header on the page:
 * no known incentive — verify on the protocol's own page before depositing.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, rank = 999): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p, chain);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const venues = rank <= 20 && p.chains.length > 1 ? p.chains.slice(0, 3).join(', ') : chain;
  const action = actionFor(p, capital, venues);
  const weekly = weeklyFor(p, capital, chain);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: gas.replace('per transaction', 'for the first transaction'),
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and ${gas}`,
      time: '15 minutes to set up',
    },
    {
      text: weekly,
      cost: gas.replace('per transaction', 'a week'),
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: `free to check; one transaction's gas to claim, and never pay anyone for the claim itself`,
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, fitted: FittedModel, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor that pass the house's
  // launch-candidate rule, by TVL. Never a replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isLaunchCandidate(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, fitted, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  // Where each row sits in its own category, by implied value: the category's median implied
  // value and each row's rank in it. Categories are the snapshot's own labels, never invented.
  const catRows = new Map<string, Array<{ slug: string; implied: number }>>();
  for (const s of scored) {
    const key = s.p.category ?? 'Other';
    const list = catRows.get(key) ?? [];
    list.push({ slug: s.p.slug, implied: s.implied });
    catRows.set(key, list);
  }
  const catStat = new Map<string, { median: number; n: number; rankOf: Map<string, number> }>();
  for (const [cat, list] of catRows) {
    const sorted = [...list].sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    catStat.set(cat, { median: median(list.map((r) => r.implied)), n: list.length, rankOf: new Map(sorted.map((r, i) => [r.slug, i + 1])) });
  }
  return scored.map((s, i) => {
    const flags = integrityFlags(s.p, s.age);
    const im = integrityMult(flags);
    const sig = launchSignal(s.p, s.age);
    const score = Math.max(1, Math.round(s.implied * im * sig.signal));
    const cs = catStat.get(s.p.category ?? 'Other')!;
    const crank = cs.rankOf.get(s.p.slug)!;
    const mon = monitorTier(s.p, s.age);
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
      token_status: 'pre-token',
      age_days: s.age,
      implied_value_usd: s.implied,
      model: {
        multiple: s.multiple,
        multiple_source: s.source,
        multiple_capped: s.capped,
        attribution: s.attribution,
        attribution_multiplier: s.attributionMult,
        growth_pct: s.growthPct,
        growth_multiplier: round4(s.growthMult),
        maturity_multiplier: round4(s.maturityMult),
        age_days: s.age,
      },
      integrity_multiplier: im,
      launch_signal: sig.signal,
      launch_signal_reason: sig.reason,
      launch_score_usd: score,
      flags,
      farm_steps: farmSteps(s.p, s.age, i + 1).map(stepText),
      cat_median_implied: Math.round(cs.median),
      cat_rank: crank,
      cat_n: cs.n,
      cat_percentile: Math.round((1 - (crank - 1) / cs.n) * 100),
      eff_multiple: round4(s.implied / (s.p.tvl_usd * s.attributionMult)),
      monitor_tier: mon.tier,
      monitor_reason: mon.reason,
    };
  });
}

/** The live-token protocols, by market cap, with the model's prediction beside the market's own value. */
export function liveRows(snapshot: Snapshot, fitted: FittedModel, model: ModelConstants = MODEL): LiveRow[] {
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
      ratio: p.mcap_usd !== null && p.tvl_usd > 0 ? Math.round((p.mcap_usd / p.tvl_usd) * 1000) / 1000 : null,
      predicted_usd: p.mcap_usd !== null ? impliedValue(p, snapshot.as_of, fitted, model).implied : null,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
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
    multiple: row.model.multiple,
    multiple_source: row.model.multiple_source,
    multiple_capped: row.model.multiple_capped,
    attribution: row.model.attribution,
    attribution_multiplier: row.model.attribution_multiplier,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    integrity_multiplier: row.integrity_multiplier,
    launch_signal: row.launch_signal,
    launch_signal_reason: row.launch_signal_reason,
    launch_score_usd: row.launch_score_usd,
    flags: row.flags,
    cat_median_implied: row.cat_median_implied,
    cat_rank: row.cat_rank,
    cat_n: row.cat_n,
    cat_percentile: row.cat_percentile,
    eff_multiple: row.eff_multiple,
    monitor_tier: row.monitor_tier,
    monitor_reason: row.monitor_reason,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const fitted = fitModel(snapshot, model);
  const board = buildBoard(snapshot, fitted, model);
  const live = liveRows(snapshot, fitted, model);
  const validation = validateModel(snapshot, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const globalFallback = board.filter((r) => r.model.multiple_source === 'global median').length;
  const capped = board.filter((r) => r.model.multiple_capped).length;
  const boardSha = createHash('sha256').update(JSON.stringify({ rows: board })).digest('hex');
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    fitted,
    validation,
    watchlist: snapshot.watchlist,
    protocols_total: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_fallback_rows: globalFallback,
    capped_rows: capped,
    board_sha256: boardSha,
    rows: board.map(radarRow),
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
