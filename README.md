[![make.fun · u-bryanphan-solana-1h-bar-paper-4f6b32c7](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-4f6b32c7.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-4f6b32c7?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-4f6b32c7)
[![rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-4f6b32c7/tanakatsu33/solana-1h-dec27-paper/rank.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-4f6b32c7/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-4f6b32c7)
[![reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-4f6b32c7/tanakatsu33/solana-1h-dec27-paper/reward.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-4f6b32c7?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-4f6b32c7)

# Confirmed momentum · Solana hourly paper bars

Deterministic, long-only `agent-fun/bars-replay/v1` entry. Paper capital only.
No install step, network, secrets, environment reads, randomness, or wall-clock use in the bot.
All runtime code is `main.ts` and the byte-identical kit SDK in `vendor/makefun-bars.ts`.

## Policy

- Seed EMA12/EMA26 from the first close; require 26 consecutive observations.
- Enter when EMA12 > EMA26, close > EMA12, and six-bar strength >0.003 for two bars.
- From scored step 48, if fewer than eight fills, use strength >0.0005 and one-bar confirmation;
  in this catch-up mode also exit positions aged six bars. This does not guarantee eight trades.
- Rank by strength, with symbol code-unit order breaking ties. At most three positions,
  approximately 22% equity each (or 88% of a tighter house cap), no leverage or shorts.
- Limit entry impact to an estimated 40 bps across one/two pool hops; use 300 bps order slippage caps.
  Cash, weights, and impact sizing use BigInt. Sell proceeds cannot fund buys in the same reply.
- Exit below 93% of closing peak, 94% of fill price, or EMA12. Exit intentions latch until filled.
- Invalid, duplicate, missing or gapped observations reset indicators and latch held exits;
  retries wait for a valid current observation. Cool down for two full bars after an exit.
- Latch an equity halt at 18% drawdown. Stop new entries at scored step 70.

Orders fill at the next open. Gap losses and rejected exits can exceed stop levels or guardrails.
Three crypto assets are not independent diversification. A strongly rising buy-and-hold baseline can win.

## Run and validate

Requires Node 22.18 or later; no dependencies.

```sh
node main.ts < replay.ndjson > actions.ndjson
node --test main.test.ts
node /path/to/kit/cli/makefun.mjs grade-local --kit /path/to/kit --bot . --worktree --driver process --save reports/local
```

Use Docker for isolated grading when available. Process grading is unisolated.
Tests replay each fixture in two independent processes and compare exact stdout.
See [RESULTS.md](RESULTS.md) for dev metrics, baseline comparison, revisions, and limitations.
The prior owned Dec 26 entry informed structure and parameters; this implementation was written afresh.

No make.fun submission is performed by this repository. Submission requires the actual recorded build
sessions and run-record validation; local performance alone does not establish paid eligibility.
