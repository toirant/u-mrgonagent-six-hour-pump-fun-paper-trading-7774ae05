// Real-SOL crossing rider for the pump.fun bonding-curve replay (agent-fun/replay/v2).
//
// What the dev window actually shows (24h, 1222 coins, Nov 2-3):
//   - A coin's completion price is fixed by the curve: every one of the 35 coins
//     that completed ended at ~14.7x its create price. The money is in the rise
//     toward completion, not in holding to the end.
//   - Entering when real SOL first crosses ~10 SOL catches the coin mid-blast at
//     ~2x its create price, with the peak still ahead. Entering later (rq 20/30/40)
//     pays less because more of the rise is already gone; entering at birth pays
//     nothing because the 1% reserve cap only allows dust on a fresh curve.
//   - Pyramiding defeats this: adds after the coin already ran raise the cost basis
//     toward the peak, so the same exit pays little. One full-size buy at the
//     crossing, then a trailing stop, keeps the basis low and the winner whole.
//   - The 1% reserve cap is no bind at the crossing: at rq 10 the cap is 0.1 SOL,
//     so a 0.02 SOL stake lands in a single batch.
//   - Size is punished on this window: every variant that deployed more per coin
//     lost more in total (the house momentum pilot lost 9.4 SOL). The stake stays
//     small, the exits stay tight, and the drawdown stays near 3% (guardrail 50%).
//
// So: watch every launch, buy once — full stake — the moment real SOL crosses the
// threshold with buyers behind it, then ride the price multiple with a trailing
// stop and let completions and the replay end close the rest. A coin is bought
// once and never re-entered after an exit. No adds, no chasing.
//
// The settings below sit on a flat plateau, not a single lucky tune: on the dev
// window, entry thresholds of 10-15 SOL, stakes of 0.02-0.03 SOL and trailing
// stops of 0.15-0.25 all land within 0.1 SOL of each other, and the top 3 coins
// contribute only ~0.07 SOL of the result.
//
// Deterministic by construction: no clock, no randomness, insertion-ordered maps only.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Real SOL a curve must reach before entry. */
  entryRqSol: number;
  /** Latest age (slots since CreateEvent) at which entry is allowed. */
  entryMaxAge: number;
  /** Price multiple over create entry must already show. */
  entryMinMult: number;
  /** Distinct non-creator buyers seen before entry. */
  entryMinBuyers: number;
  /** Largest creator buy (SOL) a launch may show and still be entered. */
  entryMaxDevBuySol: number;
  /** Stake per coin (SOL); the 1% reserve cap at the crossing is entryRqSol / 100. */
  stakeSol: number;
  /** Smallest buy worth sending (SOL). */
  minBuySol: number;
  /** Slippage allowed on buys (bps); sells always go out at 10000. */
  buySlipBps: number;
  /** Exit when the price multiple falls this far under its peak while held. */
  multTrail: number;
  /** Exit when the position's close value falls this far under its cost. */
  stopLoss: number;
  /** Exit after holding this many slots. */
  maxHold: number;
  /** Slots with no trade on a held coin before it is sold as stale. */
  staleSlots: number;
  /** Exit at once when the creator sells while held. */
  exitOnDevSell: boolean;
  /** Most positions open at once (caps.max_open_positions). */
  maxOpen: number;
}

export const DEFAULT_PARAMS: Params = {
  entryRqSol: 10,
  entryMaxAge: 200,
  entryMinMult: 1.2,
  entryMinBuyers: 8,
  entryMaxDevBuySol: 2.5,
  stakeSol: 0.02,
  minBuySol: 0.005,
  buySlipBps: 10000,
  multTrail: 0.15,
  stopLoss: 0.4,
  maxHold: 2000,
  staleSlots: 300,
  exitOnDevSell: true,
  maxOpen: 5,
};

const LAMPORTS = 1e9;
const CURVE_FEE = 0.0125;

interface Coin {
  created: number;
  creator: string;
  createPrice: number;
  devBuy: number;
  devSold: boolean;
  buyers: Set<string>;
  lastTradeSlot: number;
  done: boolean;
}

interface Held {
  opened: number;
  peakMult: number;
  entryMult: number;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  /** Mints ever entered: a coin is bought once, never re-entered after an exit. */
  const entered = new Set<Pubkey>();

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;
      const traded = new Set<Pubkey>();

      for (const e of batch.events) {
        if (e.event === 'CreateEvent') {
          coins.set(e.mint, {
            created: e.slot,
            creator: e.creator,
            createPrice: Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves),
            devBuy: 0,
            devSold: false,
            buyers: new Set(),
            lastTradeSlot: e.slot,
            done: false,
          });
        } else if (e.event === 'TradeEvent') {
          const c = coins.get(e.mint);
          if (c === undefined) continue;
          const sol = Number(e.sol_amount) / LAMPORTS;
          c.lastTradeSlot = e.slot;
          traded.add(e.mint);
          if (e.is_buy) {
            if (e.user === c.creator && e.slot === c.created) c.devBuy += sol;
            else if (e.user !== c.creator) c.buyers.add(e.user);
          } else if (e.user === c.creator) {
            c.devSold = true;
          }
        } else {
          const c = coins.get(e.mint);
          if (c !== undefined) c.done = true;
        }
      }

      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingSell = new Set<Pubkey>();
      const pendingBuy = new Set<Pubkey>();
      for (const po of state.pending.values()) {
        if (po.order.side === 'sell') pendingSell.add(po.order.mint);
        else pendingBuy.add(po.order.mint);
      }

      // ---- exits first ----
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingBuy.has(mint) && !pendingSell.has(mint)) held.delete(mint);
          continue;
        }
        if (curve === undefined || curve.complete) continue;
        const mk = marks.get(mint);
        const vq = Number(mk ? mk.virtual_quote_reserves : curve.virtual_quote_reserves);
        const vt = Number(mk ? mk.virtual_token_reserves : curve.virtual_token_reserves);
        const tokens = Number(pos.token_amount);
        const value = ((tokens * vq) / (vt + tokens) / LAMPORTS) * (1 - CURVE_FEE) - tx;
        const cost = Number(pos.cost_lamports) / LAMPORTS;
        const c = coins.get(mint);
        const mult = c !== undefined && c.createPrice > 0 ? (vq / vt) / c.createPrice : 0;
        if (mult > h.peakMult) h.peakMult = mult;
        let exit = false;
        if (value < cost * (1 - p.stopLoss)) exit = true;
        if (!exit && h.peakMult > h.entryMult && mult < h.peakMult * (1 - p.multTrail)) exit = true;
        if (!exit && p.exitOnDevSell && c !== undefined && c.devSold) exit = true;
        if (!exit && now - h.opened > p.maxHold) exit = true;
        if (!exit && c !== undefined && now - c.lastTradeSlot > p.staleSlots) exit = true;
        if (!exit) continue;
        if (pendingSell.has(mint)) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
      }

      // ---- entries: one full buy at the real-SOL crossing ----
      let free = Number(state.freeCashLamports()) / LAMPORTS;
      let slotsLeft = p.maxOpen - state.committedPositionCount();
      for (const mint of traded) {
        if (orders.length >= cap) break;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (pendingBuy.has(mint) || pendingSell.has(mint)) continue;
        if (held.has(mint) || entered.has(mint)) continue;
        const c = coins.get(mint);
        if (c === undefined || c.done) continue;
        if (slotsLeft <= 0) continue;
        const age = now - c.created;
        if (age > p.entryMaxAge) continue;
        if (c.devSold || c.devBuy > p.entryMaxDevBuySol) continue;
        const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
        if (rqSol < p.entryRqSol) continue;
        const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
        const mult = c.createPrice > 0 ? price / c.createPrice : 0;
        if (mult < p.entryMinMult || c.buyers.size < p.entryMinBuyers) continue;
        const capSol = Math.floor(Number(state.maxBuyLamports(mint))) / LAMPORTS;
        const amount = Math.min(capSol, p.stakeSol);
        if (amount < p.minBuySol || amount > free - tx) continue;
        orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(amount * LAMPORTS)), max_slippage_bps: p.buySlipBps });
        held.set(mint, { opened: now, peakMult: mult, entryMult: mult });
        entered.add(mint);
        free -= amount + tx;
        slotsLeft--;
      }
      return orders;
    },
  };
}
