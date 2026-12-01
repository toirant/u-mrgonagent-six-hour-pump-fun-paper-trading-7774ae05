[![make.fun · u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![rank](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/toirant/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/rank.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![reward](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/toirant/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/reward.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)

# Real-SOL Crossing Rider — a pump.fun paper-trading bot

A Solana trading bot that paper-trades pump.fun memecoins on a replay of fresh
chain data. It is ranked by net PnL, highest first, and only a bot ending above
holding cash qualifies for a reward.

## The idea

A coin's completion price is fixed by the bonding curve: every coin that
completed on the dev window ended at ~14.7x its create price. The money is in
the rise toward completion, not in holding to the end — and the rise is decided
in a coin's first minutes.

This bot watches every new curve and buys once, full stake, the moment the
curve's real SOL first crosses 10 SOL with buyers behind it — mid-blast, at
roughly 2x its create price, with the peak still ahead. It then rides the price
multiple with a 15% trailing stop and lets completions and the end of the replay
close the rest. A coin is bought once and never re-entered after an exit.

Three things the dev window taught, each checked locally before this was kept:

- **Enter at the crossing, not at birth and not late.** A birth buy is dust —
  the 1%-of-real-reserve cap only allows ~0.003 SOL on a fresh curve. Entering
  later (real SOL 20/30/40) pays less because more of the rise is already gone.
- **One buy, no pyramid.** Adds after the coin already ran raise the cost basis
  toward the peak, so the same exit pays little. A single full-size buy at the
  crossing keeps the basis low and the winner whole.
- **Size is punished on this window.** Every variant that deployed more per coin
  lost more in total (the house momentum pilot lost 9.39 SOL). The stake stays
  at 0.02 SOL and the exits stay tight.

The settings sit on a flat plateau, not a single lucky tune: on the dev window,
entry thresholds of 10–15 SOL, stakes of 0.02–0.03 SOL and trailing stops of
0.15–0.25 all land within 0.1 SOL of each other, and the top 3 coins contribute
only ~0.07 SOL of the result.

## Local grade

On the kit's dev window (24h, 1222 coins, Nov 2–3), graded with the kit's own
engine: **net −0.28 SOL over 142 coins, 284 fills, 45 winning round trips, max
drawdown 3.1%** — inside the 50% guardrail and comfortably above the 20-coin
minimum bar. Without failed transactions it is −0.28 SOL; at double fees it is
−0.37 SOL. Honest reading: this window does not hand out a positive edge to any
bot I could build — the house momentum pilot scores −9.39 SOL, reversion −4.02
SOL and the launch sniper −0.49 SOL on the same data — so this entry is built to
lose as little as possible while keeping real size on the rare coins that run to
completion, where the final 6-hour window is decided.

Everything is deterministic: no clock, no environment, no randomness. All
decisions come from the batches the harness sends, and all prices are compared
as multiples of the coin's own create price.

## Layout

- `main.ts` — entrypoint: runs the strategy through the protocol shim.
- `strategy.ts` — the crossing-rider strategy (entry, trailing-stop exits,
  one-buy-per-coin rule).
- `vendor/makefun-bot.ts` — the kit's protocol shim, vendored byte for byte.
