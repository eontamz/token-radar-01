// Token Radar 01 — the model (written by Muse in the Phase 3 build session).
//
// One snapshot in, one ranked board out. The design lock governs:
//   - Board: the 198 README-eligible pre-token protocols (40 watchlist +
//     20 above the floor + 138 below it). The watchlist is the floor,
//     never a ceiling.
//   - Valuation `radar-2`: implied = round(exp(6.9646 + 0.5223 * ln(TVL))).
//     The two constants are the OLS fit of log market cap on log TVL over
//     the 128 live-token protocols with a positive market cap. No growth,
//     no age, no category, no chain-count term: repeated nested validation
//     rejected every one of them. Age is descriptive metadata only.
//   - Prediction interval: 80% empirical cross-validated interval,
//     implied x [0.054, 9.201], from pooled nested out-of-fold residuals.
//   - Farm plans: six steps per protocol, from category, chains, TVL and
//     age. Costs are illustrative estimates, labelled as such.
//
// Pure functions only: no clock, no random value, no network, no
// environment secret. The same snapshot always gives the same board.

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

/** The fitted constants of `radar-2`, with their derivation beside them. */
export const LOG_INTERCEPT = 6.9646;
export const LOG_SLOPE = 0.5223;
export const MODEL_VERSION = 'radar-2';

/** The 80% empirical cross-validated prediction interval, as multipliers. */
export const PI80_LOW = 0.054;
export const PI80_HIGH = 9.201;
/** The 50% and 90% intervals, for the methodology note. */
export const PI50_LOW = 0.305;
export const PI50_HIGH = 4.144;
export const PI90_LOW = 0.032;
export const PI90_HIGH = 30.652;

/** How many live-token protocols the dashboard's live section carries, by market cap. */
export const LIVE_ROWS = 24;

/** One farm step: the action, what it costs, and how long it takes. */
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
    log_intercept: number;
    log_slope: number;
    age_days: number | null;
    pi_low_usd: number;
    pi_high_usd: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with the farm plan carried verbatim. */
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
  pi_low_usd: number;
  pi_high_usd: number;
  farm_steps: string[];
  farm_capital_usd: number;
  farm_gas_total_usd: number;
  farm_gas_share_pct: number;
  watchlist: boolean;
  peers: PeerRow[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** A mixed protocol: a symbol is recorded but no CoinGecko id, so its token status is uncertain. */
export interface UncertainRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  symbol: string | null;
}

/** Everything the dashboard needs: the board, the live set, the uncertain set, and the model. */
/** An excluded pre-token protocol with the README rule(s) it fails. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  reasons: string[];
}

/** A priced peer: a live-token protocol in the same category, with a positive market cap. */
export interface PeerRow {
  slug: string;
  name: string;
  tvl_usd: number;
  mcap_usd: number;
}

/** One protocol's class in the universe ledger: ranked, live, uncertain or excluded. */
export type UniverseClass = 'ranked' | 'live' | 'uncertain' | 'excluded';
export interface UniverseRow {
  slug: string;
  cls: UniverseClass;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: {
    log_intercept: number;
    log_slope: number;
    pi80_low: number;
    pi80_high: number;
    pi50_low: number;
    pi50_high: number;
    pi90_low: number;
    pi90_high: number;
  };
  validation: {
    method: string;
    n: number;
    med_ale: number;
    med_ape: number;
    bias: number;
    mean_ale: number;
    p90_ale: number;
    pi80_coverage: number;
  };
  watchlist_size: number;
  board_size: number;
  early_size: number;
  above_floor_size: number;
  live_size: number;
  uncertain_size: number;
  excluded_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  uncertain: UncertainRow[];
  excluded: ExcludedRow[];
  excluded_counts: Record<string, number>;
  watchlist: string[];
  universe: UniverseRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/**
 * The implied value of one protocol under `radar-2`. TVL is the only
 * input: the fitted line is log(mcap) = 6.9646 + 0.5223 * log(TVL), so
 * implied = round(exp(6.9646 + 0.5223 * ln(tvl_usd))), at least $1.
 * Growth, age, category and chain count were tested and rejected by
 * repeated nested validation; they are shown as context, never used here.
 */
export function impliedValue(protocol: SnapshotProtocol): number {
  return Math.max(1, Math.round(Math.exp(LOG_INTERCEPT + LOG_SLOPE * Math.log(protocol.tvl_usd))));
}

/** Whether a protocol records no token at all (all three token fields null). */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol records a live token (CoinGecko id and symbol both present). */
export function isLiveToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null && p.symbol !== null;
}

/** Whether a protocol records a symbol but no CoinGecko id: token status uncertain. */
export function isMixedToken(p: SnapshotProtocol): boolean {
  return p.symbol !== null && p.gecko_id === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole word wrapped, staked or staking in the name. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Exchange names that mark a protocol as an exchange product. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** The README's excluded categories. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/**
 * The README exclusion reasons a pre-token protocol carries, if any.
 * The list is the README's own: no reason is added by opinion.
 */
export function exclusionReasons(p: SnapshotProtocol): string[] {
  const reasons: string[] = [];
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) reasons.push(`category:${p.category}`);
  if (VERSIONED.test(p.name)) reasons.push('versioned');
  if (WRAPPED_WORD.test(p.name)) reasons.push('wrapped-word');
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) reasons.push('exchange-prefix');
  return reasons;
}

/** Whether a protocol is one the board may rank: pre-token with no exclusion reason. */
export function isEligible(p: SnapshotProtocol): boolean {
  return isPreToken(p) && exclusionReasons(p).length === 0;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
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
export function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The gas of the main action, an illustrative estimate: $8 for the larger positions, $4 otherwise. */
function mainGasFor(capital: number): number {
  return capital >= 150 ? 8 : 4;
}

/**
 * The estimated total gas of one plan, in dollars, under the stated
 * assumption of ordinary gas levels (about $2-$8 per transaction):
 * $3 for the first transaction, the main action's gas, $2 for the second
 * action, and $2 a week for the hold. Illustrative, never a measured fee:
 * the snapshot carries no gas data.
 */
export function gasTotalFor(capital: number, hold: number): number {
  const weeks = Math.floor(hold / 7);
  return 3 + mainGasFor(capital) + 2 + 2 * weeks;
}

/**
 * The category's main action and second action. Checked top to bottom;
 * the first match wins. Yield Aggregator is checked before Dexs/Yield
 * because the word "yield" would otherwise capture it. Every action names
 * the protocol's first chain, so the plan always names its main chain.
 */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): [string, string] {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('aggregator')) {
    return [
      `Deposit $${capital} into ${n}'s main vault on ${chain}.`,
      `Harvest the yield from ${n} and redeposit it into the same vault on ${chain}.`,
    ];
  }
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return [
      `Supply $${capital} of USDC to ${n} on ${chain} as collateral and borrow a small amount against it, keeping the health factor above the safe level.`,
      `Repay part of the borrow on ${n} and top up the supply so the position stays active on ${chain}.`,
    ];
  }
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) {
    return [
      `Provide $${capital} of liquidity to ${n}'s main pool on ${chain} and keep the position open.`,
      `Swap a small amount through ${n}'s pool on ${chain} once a week to keep routing activity.`,
    ];
  }
  if (c.includes('bridge')) {
    return [
      `Bridge $${capital} of USDC to ${chain} through ${n} and use the bridged funds in its app.`,
      `Bridge a smaller amount back through ${n} after the hold period to complete a round trip.`,
    ];
  }
  if (c.includes('rwa')) {
    return [
      `Mint $${capital} of ${n}'s yield asset on ${chain} and hold it.`,
      `Reinvest the yield the asset accrues back into the same ${n} asset on ${chain}.`,
    ];
  }
  if (c.includes('curator') || c.includes('allocator')) {
    return [
      `Deposit $${capital} into a ${n} vault on ${chain} and keep the shares.`,
      `Move part of the deposit to a second vault of ${n} on ${chain} after the hold period.`,
    ];
  }
  if (c.includes('restak') || c.includes('staking pool')) {
    return [
      `Stake $${capital} of staking asset on ${chain} through ${n} and keep the receipt.`,
      `Restake the rewards the ${n} position earns on ${chain}.`,
    ];
  }
  if (c.includes('derivative') || c.includes('perpetual')) {
    return [
      `Deposit $${capital} of USDC as margin on ${n} on ${chain} and open one small hedged position.`,
      `Close and reopen the hedge on ${n} on ${chain} once so the position shows continued activity.`,
    ];
  }
  if (c.includes('basis')) {
    return [
      `Deposit $${capital} into ${n}'s basis strategy vault on ${chain}.`,
      `Withdraw and redeposit a small part of the ${n} position on ${chain} to keep it active.`,
    ];
  }
  if (c.includes('prediction')) {
    return [
      `Fund your ${n} account with $${capital} on ${chain} and place one market position.`,
      `Place a second position on a different market on ${n} on ${chain}.`,
    ];
  }
  if (c === 'chain') {
    return [
      `Bridge $${capital} to ${chain} and use ${n}'s main app.`,
      `Use a second app on ${chain} through ${n} once a week.`,
    ];
  }
  if (c.includes('cedefi') || c.includes('stable') || c.includes('insurance')) {
    return [
      `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open.`,
      `Repeat the deposit into ${n} on ${chain} once after the hold period.`,
    ];
  }
  return [
    `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open.`,
    `Make a second deposit into ${n} on ${chain} after the hold period.`,
  ];
}

/**
 * The risk of the protocol's category, added to the hold step. These are
 * risks of the category, never claims about a specific protocol's features.
 */
export function riskClauseFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('aggregator') || c.includes('curator') || c.includes('allocator')) return ' A vault strategy can lose value if its positions turn bad.';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return ' A borrow can be liquidated if the collateral value falls.';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return ' A liquidity position can lose value to impermanent loss.';
  if (c.includes('bridge')) return ' Bridged funds depend on the bridge contract working.';
  if (c.includes('rwa')) return " The asset depends on its off-chain issuer staying solvent.";
  if (c.includes('restak') || c.includes('staking pool')) return ' Staked assets can be slashed or locked for a long time.';
  if (c.includes('derivative') || c.includes('perpetual')) return ' A leveraged position can be liquidated if the market moves against it.';
  if (c.includes('basis')) return ' A basis trade can lose money if funding rates turn against it.';
  if (c.includes('prediction')) return ' A market position can lose its full stake.';
  if (c === 'chain') return ' Funds on a new chain depend on that chain staying live.';
  if (c.includes('cedefi') || c.includes('stable') || c.includes('insurance')) return ' The product depends on its issuer staying solvent.';
  return '';
}

/**
 * Whether a protocol's farm plan must verify first and allocate nothing:
 * payment networks take no deposits, so a deposit instruction would be a
 * factual mismatch. Category-derived, never a list of names; in this
 * snapshot it fires only for lightning-network.
 */
export function isVerificationFirst(p: { category: string | null }): boolean {
  return (p.category ?? '').toLowerCase() === 'payments';
}

/**
 * A verification-first plan: six steps that research and check before any
 * capital is allocated. No direct deposit opportunity has been verified
 * from the supplied snapshot, so the plan sends no funds and allocates no
 * capital (farm capital and gas are both zero) until the protocol's own
 * official pages publish a verified way to use funds.
 */
function verificationFirstSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const hold = holdDaysFor(age);
  return [
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: 'under $3 of gas for the first transaction (estimate)',
      time: '5 minutes',
    },
    {
      text: `Verify whether ${p.name} on ${chain} offers any verified way to use funds: read its own official documentation and check whether it publishes a deposit, channel, or rewards program. No direct deposit opportunity has been verified from the supplied snapshot. Do not send funds yet.`,
      cost: 'no funds sent yet, research only',
      time: '30 minutes to research',
    },
    {
      text: `Check ${p.name}'s own official eligibility rules and any points or rewards program it publishes, and write down what its official pages require before you decide anything.`,
      cost: 'no fee to check',
      time: '15 minutes to research',
    },
    {
      text: `Once a week, re-check ${p.name}'s official pages for a published, verified way to use funds. Act only on instructions from its own official pages, never on a link from a message or a search result.`,
      cost: 'no fee to check',
      time: '10 minutes a week',
    },
    {
      text: `Keep the planned capital unallocated for at least ${hold} days while you verify. If no verified opportunity is found in that time, do not allocate the capital at all. The capital stays in your own wallet and can lose value if the market moves.`,
      cost: 'no funds allocated yet',
      time: `${hold} days`,
    },
    {
      text: 'If no verified opportunity was found, withdraw nothing, because nothing was sent; keep the funds in your own wallet. If you did use a verified opportunity, follow only the protocol\u2019s own official withdrawal instructions. Never pay to claim. No airdrop is promised.',
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
  ];
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a
 * time. The plan is derived from the protocol's own record (category,
 * chains, TVL, age), never from a hand-written list of names. Gas costs
 * are illustrative estimates, marked "(estimate)" in the step text, and
 * capital and gas are stated separately. No step promises an airdrop, a
 * token, a yield or a profit. Payment networks get the verification-first
 * plan above, which allocates nothing until an opportunity is verified.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  if (isVerificationFirst(p)) return verificationFirstSteps(p, age);
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const [mainAction, secondAction] = actionsFor(p, capital, chain);
  const gas = mainGasFor(capital);
  return [
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: 'under $3 of gas for the first transaction (estimate)',
      time: '5 minutes',
    },
    {
      text: mainAction,
      cost: `$${capital} of capital and about $${gas} of gas (estimate)`,
      time: '15 minutes to set up',
    },
    {
      text: secondAction,
      cost: 'about $2 of gas (estimate)',
      time: '10 minutes',
    },
    {
      text: 'Make one qualifying action each week on the protocol, such as repeating the main action above or using another feature of its app.',
      cost: 'about $2 of gas a week (estimate)',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is sustained over time, not a one-off. The capital stays in the position and can lose value if the protocol fails or the market moves.${riskClauseFor(p)}`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes. Never pay to claim and never trust a link from a message or a search result. No airdrop is promised.",
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
  ];
}

/**
 * The protocols the board ranks, strongest first, with ranks 1..n.
 * The watchlist is the floor: every watchlist slug is taken first and
 * never filtered. Then every other eligible pre-token protocol is added.
 * The sort is by implied value, then TVL, then age (older first, unknown
 * age last), then slug: deterministic on snapshot data alone.
 */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) {
      if (!isPreToken(p)) throw new SnapshotError(`watchlist slug ${slug} records a token`);
      chosen.set(slug, p);
    }
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isEligible(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const implied = impliedValue(p);
    return { p, age, implied };
  });
  scored.sort((a, b) => {
    if (b.implied !== a.implied) return b.implied - a.implied;
    if (b.p.tvl_usd !== a.p.tvl_usd) return b.p.tvl_usd - a.p.tvl_usd;
    if (a.age !== b.age) {
      if (a.age === null) return 1;
      if (b.age === null) return -1;
      return a.age - b.age;
    }
    return a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0;
  });
  return scored.map((s, i) => ({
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
      log_intercept: LOG_INTERCEPT,
      log_slope: LOG_SLOPE,
      age_days: s.age,
      pi_low_usd: Math.max(1, Math.round(s.implied * PI80_LOW)),
      pi_high_usd: Math.round(s.implied * PI80_HIGH),
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's live section. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => isLiveToken(p))
    .sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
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

/** The uncertain protocols: a symbol is recorded but no CoinGecko id. */
export function uncertainRows(snapshot: Snapshot): UncertainRow[] {
  return snapshot.protocols
    .filter((p) => isMixedToken(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      symbol: p.symbol,
    }));
}

/** The excluded pre-token protocols, by TVL, each with the rule(s) it fails. */
export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && exclusionReasons(p).length > 0)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      reasons: exclusionReasons(p),
    }));
}

/** Counts of the excluded pre-token protocols, by exclusion reason. */
export function excludedCounts(snapshot: Snapshot): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    for (const r of exclusionReasons(p)) counts[r] = (counts[r] ?? 0) + 1;
  }
  return counts;
}

/**
 * The five nearest priced peers of one ranked protocol: live-token
 * protocols in the same category with a positive market cap, nearest by
 * log TVL — the same scale the model is fitted on. A category with no
 * priced live protocol gets an empty list, never an invented peer.
 */
export function peersFor(p: SnapshotProtocol, livePriced: SnapshotProtocol[]): PeerRow[] {
  if (p.category === null) return [];
  return livePriced
    .filter((q) => q.category === p.category && q.slug !== p.slug)
    .map((q) => ({ q, d: Math.abs(Math.log(q.tvl_usd) - Math.log(p.tvl_usd)) }))
    .sort((a, b) => a.d - b.d || (a.q.slug < b.q.slug ? -1 : a.q.slug > b.q.slug ? 1 : 0))
    .slice(0, 5)
    .map(({ q }) => ({ slug: q.slug, name: q.name, tvl_usd: q.tvl_usd, mcap_usd: q.mcap_usd! }));
}

/**
 * The whole snapshot as a ledger: every protocol once, with its class.
 * The four classes partition the snapshot — a protocol that fits none of
 * them fails the build loudly instead of being silently misclassified.
 */
export function universeLedger(snapshot: Snapshot): UniverseRow[] {
  const rows: UniverseRow[] = [];
  for (const p of snapshot.protocols) {
    if (isEligible(p)) rows.push({ slug: p.slug, cls: 'ranked' });
    else if (isLiveToken(p)) rows.push({ slug: p.slug, cls: 'live' });
    else if (isMixedToken(p)) rows.push({ slug: p.slug, cls: 'uncertain' });
    else if (isPreToken(p)) rows.push({ slug: p.slug, cls: 'excluded' });
    else throw new SnapshotError(`protocol ${p.slug} fits no universe class`);
  }
  return rows;
}

/** A board row's compact form for data.js, with the farm plan carried verbatim. */
export function radarRow(row: BoardRow, watchlist: boolean, peers: PeerRow[]): RadarRow {
  const verificationFirst = isVerificationFirst(row);
  const capital = verificationFirst ? 0 : capitalFor(row);
  const hold = holdDaysFor(row.age_days);
  const gasTotal = verificationFirst ? 0 : gasTotalFor(capital, hold);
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
    pi_low_usd: row.model.pi_low_usd,
    pi_high_usd: row.model.pi_high_usd,
    farm_steps: row.farm_steps,
    farm_capital_usd: capital,
    farm_gas_total_usd: gasTotal,
    farm_gas_share_pct: verificationFirst ? 0 : Math.round((100 * gasTotal) / capital),
    watchlist,
    peers,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const uncertain = uncertainRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const belowFloor = board.filter((r) => !watchlist.has(r.slug) && r.tvl_usd < snapshot.floor_usd).length;
  const aboveFloor = board.filter((r) => !watchlist.has(r.slug) && r.tvl_usd >= snapshot.floor_usd).length;
  const excluded = snapshot.protocols.filter((p) => isPreToken(p) && exclusionReasons(p).length > 0).length;
  const livePriced = snapshot.protocols.filter((p) => isLiveToken(p) && typeof p.mcap_usd === 'number' && p.mcap_usd > 0);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: {
      log_intercept: LOG_INTERCEPT,
      log_slope: LOG_SLOPE,
      pi80_low: PI80_LOW,
      pi80_high: PI80_HIGH,
      pi50_low: PI50_LOW,
      pi50_high: PI50_HIGH,
      pi90_low: PI90_LOW,
      pi90_high: PI90_HIGH,
    },
    validation: {
      method: 'repeated 5-fold nested cross-validation, 5 repeats, pre-registered',
      n: 128,
      med_ale: 1.277,
      med_ape: 0.85,
      bias: -0.02,
      mean_ale: 1.597,
      p90_ale: 3.444,
      pi80_coverage: 0.8,
    },
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: belowFloor,
    above_floor_size: aboveFloor,
    live_size: live.length,
    uncertain_size: uncertain.length,
    excluded_size: excluded,
    rows: board.map((r) => radarRow(r, watchlist.has(r.slug), peersFor(r, livePriced))),
    live,
    uncertain,
    excluded: excludedRows(snapshot),
    excluded_counts: excludedCounts(snapshot),
    watchlist: snapshot.watchlist,
    universe: universeLedger(snapshot),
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
  const inSnapshot = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) {
    if (!inSnapshot.has(r.slug)) return `${r.slug} is not in the snapshot`;
  }
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (slugs.size !== board.length) return 'the board has a duplicate slug';
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
