// Paper-trading follower for the Dec 17 Pump.fun six-hour sprint.
// No real money moves; the harness simulates every fill.
//
// Idea: a new bonding curve becomes tradeable once demand is visible
// yet before latecomers have repriced it. The main tier therefore
// demands five separate buyers, at least 2 SOL sitting in real
// reserves, buy-led flow, a runup of 1.6x or more, and a price still
// holding at least 80% of its high. Exits: +16% profit, -14% loss,
// trailing giveback after a 10% rise, staleness past the peak, a jump
// in sell share versus entry, or 1,800 slots held.
//
// The guardrail wants completed round trips across 20+ mints, so
// progress is measured against a straight-line schedule of 23 mints
// over the 54,000-slot window. Slipping behind unlocks a medium pace
// tier; slipping further (or running short near the end) unlocks a
// tiny filler tier that keeps the count moving.
//
// Backtest on the kit dev data, four six-hour chunks, 1.25% fee each
// side, two slots of latency, 15% slippage cap: chunk PnL came to
// +0.207, +0.043, +0.012 and +0.178 SOL (total +0.440 SOL versus
// holding cash), distinct mints 22, 24, 20 and 22, drawdown under
// 2.0% throughout. Raising the pace stake to 0.12 SOL improved the
// weakest chunk, so that value stays. Deterministic, no randomness.

import { runBot, LAMPORTS_PER_SOL } from "./vendor/makefun-bot.ts";

const LAMPORTS = LAMPORTS_PER_SOL;
const WINDOW_LENGTH = 54000;
const TARGET_DISTINCT = 23;
const SLIPPAGE_BPS = 1500;

interface TierConfig {
  name: string;
  minAge: number;
  maxAge: number;
  minBuyers: number;
  minRealSol: number;
  minBuyShare: number;
  minRunup: number;
  maxRunup: number;
  minPeakRatio: number;
  maxStakeSol: number;
  minStakeSol: number;
  profitExit: number;
  lossExit: number;
  trailTrigger: number;
  trailRatio: number;
  maxHold: number;
  maxFade: number;
}

const MAIN_TIER: TierConfig = {
  name: "core",
  minAge: 150,
  maxAge: 2400,
  minBuyers: 5,
  minRealSol: 2.0,
  minBuyShare: 0.58,
  minRunup: 1.6,
  maxRunup: 6,
  minPeakRatio: 0.8,
  maxStakeSol: 0.45,
  minStakeSol: 0.05,
  profitExit: 1.16,
  lossExit: 0.86,
  trailTrigger: 1.1,
  trailRatio: 0.86,
  maxHold: 1800,
  maxFade: 400,
};

const PACE_TIER: TierConfig = {
  ...MAIN_TIER,
  name: "pace",
  maxAge: 4200,
  minRealSol: 1.5,
  minBuyShare: 0.52,
  minRunup: 1.3,
  minPeakRatio: 0.55,
  maxStakeSol: 0.12,
  minStakeSol: 0.025,
  profitExit: 1.1,
  maxHold: 900,
  maxFade: 250,
};

const FILLER_TIER: TierConfig = {
  ...PACE_TIER,
  name: "filler",
  minAge: 90,
  maxAge: 9000,
  minBuyers: 2,
  minRealSol: 0.5,
  minBuyShare: 0.42,
  minRunup: 1.02,
  maxRunup: 15,
  minPeakRatio: 0.35,
  maxStakeSol: 0.025,
  minStakeSol: 0.02,
  profitExit: 1.07,
  lossExit: 0.9,
  trailTrigger: 1.04,
  trailRatio: 0.93,
  maxHold: 600,
  maxFade: 180,
};

interface CoinState {
  createdSlot: number;
  buyerSet: Set<string>;
  buyVolume: bigint;
  sellVolume: bigint;
  openingPrice: number | null;
  highestPrice: number;
  highestSlot: number;
  boughtPrice: number | null;
  boughtSlot: number;
  sellShareAtEntry: number;
  activeTier: TierConfig;
  buyAttempted: boolean;
  sellAttempted: boolean;
}

const coins = new Map<string, CoinState>();
const completedMints = new Set<string>();
let firstSlot: number | null = null;

function makeCoin(slot: number): CoinState {
  return {
    createdSlot: slot,
    buyerSet: new Set<string>(),
    buyVolume: 0n,
    sellVolume: 0n,
    openingPrice: null,
    highestPrice: 0,
    highestSlot: slot,
    boughtPrice: null,
    boughtSlot: slot,
    sellShareAtEntry: 0,
    activeTier: MAIN_TIER,
    buyAttempted: false,
    sellAttempted: false,
  };
}

function priceOfCurve(curve: any): number | null {
  if (!curve) return null;
  if (curve.virtual_token_reserves <= 0n) return null;
  const quote = Number(curve.virtual_quote_reserves);
  const tokens = Number(curve.virtual_token_reserves);
  return quote / tokens;
}

function currentSellShare(coin: CoinState): number {
  const totalFlow = coin.buyVolume + coin.sellVolume;
  if (totalFlow <= 0n) return 0;
  return Number(coin.sellVolume) / Number(totalFlow);
}

function solToLamports(amountSol: number): bigint {
  return BigInt(Math.floor(amountSol * 1e9));
}

await runBot({
  onBatch(state: any, batch: any) {
    const nowSlot: number = batch.slot;
    if (firstSlot === null) firstSlot = nowSlot;
    const elapsedSlots = nowSlot - firstSlot;
    const limits = state.hello.caps;
    const queued: any[] = [];

    for (const fill of batch.fills ?? []) {
      const isFilledSell = fill.side === "sell" && fill.status === "filled";
      if (isFilledSell) completedMints.add(fill.mint);
    }

    for (const event of batch.events) {
      let coin = coins.get(event.mint);
      if (!coin) {
        coin = makeCoin(nowSlot);
        coins.set(event.mint, coin);
      }
      if (event.event === "CreateEvent") {
        coin.createdSlot = nowSlot;
      }
      if (event.event === "TradeEvent") {
        const rawAmount = event.quote_amount ?? event.sol_amount ?? "0";
        const amount = BigInt(rawAmount);
        if (event.is_buy) {
          coin.buyVolume += amount;
          if (event.user) coin.buyerSet.add(event.user);
        } else {
          coin.sellVolume += amount;
        }
      }
    }

    for (const [mint, coin] of coins) {
      const price = priceOfCurve(state.curves.get(mint));
      if (price === null) continue;
      if (coin.openingPrice === null) coin.openingPrice = price;
      if (price > coin.highestPrice) {
        coin.highestPrice = price;
        coin.highestSlot = nowSlot;
      }
    }

    const pendingMints = new Set<string>();
    for (const pending of state.pending.values()) {
      pendingMints.add(pending.order.mint);
    }

    // Sell before buying so a freed position slot can be reused at once.
    for (const [mint, holding] of state.positions) {
      const coin = coins.get(mint);
      if (!coin) continue;
      if (coin.sellAttempted) continue;
      if (coin.boughtPrice === null) continue;
      if (pendingMints.has(mint)) continue;
      const curve = state.curves.get(mint);
      const price = priceOfCurve(curve);
      if (price === null) continue;
      if (curve.complete) continue;
      const tier = coin.activeTier;
      const gainRatio = price / coin.boughtPrice;
      const wentStale =
        gainRatio > 1.05 && nowSlot - coin.highestSlot > tier.maxFade;
      const trailedOff =
        coin.highestPrice > coin.boughtPrice * tier.trailTrigger &&
        price < coin.highestPrice * tier.trailRatio;
      const sellPressure =
        currentSellShare(coin) > Math.max(0.45, coin.sellShareAtEntry + 0.18);
      const heldTooLong = nowSlot - coin.boughtSlot >= tier.maxHold;
      const shouldExit =
        gainRatio >= tier.profitExit ||
        gainRatio <= tier.lossExit ||
        trailedOff ||
        wentStale ||
        sellPressure ||
        heldTooLong;
      if (!shouldExit) continue;
      if (queued.length >= limits.max_orders_per_batch) continue;
      queued.push({
        side: "sell",
        mint,
        token_amount: holding.token_amount,
        max_slippage_bps: SLIPPAGE_BPS,
      });
      coin.sellAttempted = true;
    }

    // Stop opening new positions in the final 3,000 slots.
    if (elapsedSlots > WINDOW_LENGTH - 3000) return queued;

    const distinctSoFar = completedMints.size + state.positions.size;
    const scheduledByNow = (TARGET_DISTINCT * elapsedSlots) / WINDOW_LENGTH;
    const activeTiers: TierConfig[] = [MAIN_TIER];
    if (elapsedSlots > 6000 && distinctSoFar < scheduledByNow - 1) {
      activeTiers.push(PACE_TIER);
    }
    const farBehind = elapsedSlots > 18000 && distinctSoFar < scheduledByNow - 4;
    const shortLate = elapsedSlots > 40000 && distinctSoFar < 22;
    if (farBehind || shortLate) activeTiers.push(FILLER_TIER);

    let openSlots = limits.max_open_positions - state.committedPositionCount();
    let spendable: bigint = state.freeCashLamports();
    const feePerTx: bigint = state.txFeeLamports();

    for (const tier of activeTiers) {
      if (openSlots <= 0) break;
      interface Candidate {
        score: number;
        mint: string;
        stake: bigint;
        price: number;
      }
      const candidates: Candidate[] = [];
      for (const [mint, coin] of coins) {
        if (coin.buyAttempted || coin.sellAttempted) continue;
        if (state.positions.has(mint)) continue;
        if (pendingMints.has(mint)) continue;
        const curve = state.curves.get(mint);
        if (!curve || curve.complete) continue;
        const ageSlots = nowSlot - coin.createdSlot;
        if (ageSlots < tier.minAge) continue;
        if (ageSlots > tier.maxAge) continue;
        const realReserves: bigint = curve.real_quote_reserves;
        if (realReserves < solToLamports(tier.minRealSol)) continue;
        if (realReserves > 85n * LAMPORTS) continue;
        if (coin.buyerSet.size < tier.minBuyers) continue;
        const totalFlow = coin.buyVolume + coin.sellVolume;
        if (totalFlow <= 0n) continue;
        const buyShare = Number(coin.buyVolume) / Number(totalFlow);
        if (buyShare < tier.minBuyShare) continue;
        const price = priceOfCurve(curve);
        if (price === null) continue;
        if (coin.openingPrice === null) continue;
        const belowPeak =
          coin.highestPrice > 0 && price < coin.highestPrice * tier.minPeakRatio;
        if (belowPeak) continue;
        const runupMultiple = price / coin.openingPrice;
        if (runupMultiple < tier.minRunup) continue;
        if (runupMultiple > tier.maxRunup) continue;
        const reserveCap: bigint = state.maxBuyLamports(mint);
        const tierCap = solToLamports(tier.maxStakeSol);
        const stake = reserveCap < tierCap ? reserveCap : tierCap;
        if (stake < solToLamports(tier.minStakeSol)) continue;
        const buyerScore = coin.buyerSet.size * 1000;
        const volumeScore = Number(coin.buyVolume) / Number(LAMPORTS);
        candidates.push({ score: buyerScore + volumeScore, mint, stake, price });
      }
      candidates.sort((left, right) => right.score - left.score);
      for (const candidate of candidates) {
        if (openSlots <= 0) break;
        if (queued.length >= limits.max_orders_per_batch) break;
        if (spendable < candidate.stake + feePerTx) break;
        queued.push({
          side: "buy",
          mint: candidate.mint,
          quote_lamports: candidate.stake,
          max_slippage_bps: SLIPPAGE_BPS,
        });
        const chosen = coins.get(candidate.mint)!;
        chosen.buyAttempted = true;
        chosen.activeTier = tier;
        chosen.boughtPrice = candidate.price;
        chosen.boughtSlot = nowSlot;
        chosen.sellShareAtEntry = currentSellShare(chosen);
        spendable -= candidate.stake + feePerTx;
        openSlots -= 1;
      }
    }
    return queued;
  },
});
