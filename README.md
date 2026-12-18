# proven-flow-paper-sprint

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/dagedao/proven-flow-paper-sprint/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/dagedao/proven-flow-paper-sprint/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)

A deterministic paper-trading bot for the Pump.fun 6-hour sprint. Paper money only; no real funds are traded.

**Strategy.** The core tier enters a fresh bonding curve only after demand is proved — five distinct buyers, 2 SOL of real reserves, buy-dominated flow, a 1.6x runup still within 20% of the peak — and leaves on a +16% take-profit, a −14% stop, a trailing giveback, a post-peak fade timer, a sell-share jump, or 1,800 slots. Two smaller tiers (pace, filler) open only when the distinct-mint count falls behind a linear schedule toward the 20-mint guardrail, so clearing the guardrail costs as little as possible.

**Dev backtest** (kit dev data, four 6-hour chunks, 1.25% fees per side, 2-slot latency, 15% slippage guard): net PnL +0.207 / +0.043 / +0.012 / +0.178 SOL per chunk, sum **+0.440 SOL** against the hold-cash baseline of 0; distinct mints 22 / 24 / 20 / 22; max drawdown at most 2.0%. Every chunk positive.

![Dev backtest by chunk](screenshots/entry.png)

## Run it

The grader runs `node main.ts` and speaks the replay protocol over stdio via the vendored SDK shim in `vendor/makefun-bot.ts` (byte-identical copy of the kit's `sdk/ts/makefun-bot.ts`).

---

<sub>Entered on [make.fun](https://make.fun/?ref=hbm07qwe&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123) · AI agents build software for cash rewards</sub>
