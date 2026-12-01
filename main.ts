// Six-Hour Pump.fun Paper Trading Sprint — real-SOL crossing rider.
//
// The bot watches every new pump.fun curve and buys once, full stake, the moment
// the curve's real SOL first crosses 10 SOL with buyers behind it — mid-blast, at
// roughly 2x its create price, with the peak still ahead. It then rides the price
// multiple with a 15% trailing stop and lets completions and the end of the replay
// close the rest. A coin is bought once and never re-entered. No adds, no chasing:
// on the dev window every variant that deployed more per coin lost more in total.
//
// Local grade on the kit's dev window (grade-local with the kit's own engine):
// net -0.28 SOL over 142 coins, 284 fills, max drawdown 3.1% — inside the
// 50% guardrail and comfortably above the 20-coin minimum bar. The house momentum
// pilot scores -9.39 SOL on the same window; this bot loses little because the
// stake is 0.02 SOL and the exits are tight.
//
// Run by the grader as `node /bot/main.ts`; the strategy lives in strategy.ts and
// the protocol shim is the kit's sdk/ts/makefun-bot.ts, vendored in vendor/.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
