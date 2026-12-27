# Development results

Competition: `u-bryanphan-solana-1h-bar-paper-4f6b32c7`.

The kit verified 43 files and re-derived 952 hourly bars across seven symbols from
333,907 pool-state samples. Starting capital: 10,000 USDC. Graded with
`~/workspace/tools/node22/bin/node` (v22.18.0), `grade-local --worktree --driver process`,
and the supplied frozen dev dataset. Docker was unavailable. No transcript bundle was supplied.

## Scores

| Policy | Net PnL (USDC) | Filled trades | Symbols | Max drawdown | Fees (USDC) | Rejections |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Draft | -301.488406 | 18 | 4 | 3.014884% | 38.709251 | 0 |
| Revised | -301.488406 | 18 | 4 | 3.014884% | 38.709251 | 0 |
| Kit buy-and-hold | -869.338396 | 7 | 7 | 10.918309% | 19.139808 | 0 |

**Margin above buy-and-hold: +567.849990 USDC.** Draft and revised satisfy the dev
8-trade / <=25% drawdown guardrails. Buy-and-hold is a reference baseline, exempt
from entrant trade-count requirements. Both strategies lost money; the entry's
absolute return is -3.014884%.

At twice the fee rate: entry -339.852925 USDC, baseline -887.597637 USDC.
The entry's individual 90% net-PnL interval is [-548.381733, -71.084616] USDC;
the baseline's is [-1065.023677, -673.894974] USDC. These are not a paired margin
interval and do not establish statistical or forward superiority.

## Self-review and revision

After grading the draft and re-reading `main.ts`, applied two targeted edits:

1. Require actual JSON strings before canonical u64 validation, preventing regex
   coercion from accepting numeric price or boolean depth values. Added both fault
   cases to the invalid-data exit-latching tests.
2. Compute the 88% house-weight buffer with exact BigInt arithmetic. Added a
   regression fixture for a tighter 1234-bps house cap (1085-bps integer budget).

The EMA, strength, confirmation, position count, impact, stops, equity halt,
cooldown, catch-up exit and step-70 cutoff parameters were preserved from the
prior owned entry. Implementation was written afresh with the write tool; only
the kit SDK was copied byte-identically. Revisions do not change any dev action.

## Determinism and validation

- Each kit grade executed its policy twice and reported byte-for-byte reproduction.
- Draft and revised action logs have the same SHA256 below.
- Both draft and revised six-test suites passed twice. Every replay fixture also
  runs two independent processes with empty environments and compares exact stdout.
  Action-hash lists match across both complete runs of each suite.
- TAP timing fields vary and are not bot output.
- Tests cover hello/batch/reply sequencing, warmup, signal confirmation, invalid
  prices/depths, missing/duplicate/gapped data, rejected-sale retry, two-bar cooldown,
  permanent equity halt, deterministic symbol ties, three slots, order/cash/weight
  caps, two-hop impact, quote-scale conversion, entry cutoff, falling-market
  inactivity and the late six-bar catch-up exit.
- Synthetic account/fill fixtures test decisions, not execution accounting. The
  supplied grader validates execution on the dev dataset.

| Artifact | SHA256 |
| --- | --- |
| Draft and revised dev actions | `226515146724f21d7dfff2be4afcfea2214a94d6aff38d3fedbb0d16f989bf02` |
| Buy-and-hold dev actions | `b54162bc0405742f36e5ed0384ab0b5e076f9187b08127f232ae07d610e4e148` |
| Draft local result | `2a5818ac7ef4daa17b6fafb638c45adbd5206ab90c809db1ff66dddd53ebfa0f` |
| Revised local result | `e685f1e32bd687f224134f4718fb0de8a6ce325d9e1317f0d46034a277a12d9d` |
| Buy-and-hold local result | `9644306d2fc6a9b2bfedb8858f33c73db5be2e3a534371f62b715df61c178e7e` |

Result hashes refer to worktree snapshots before final documentation and publication.
Snapshot/provenance changes can change result hashes without changing action bytes.
Generated `reports/` are ignored local validation artifacts, not runtime dependencies.

## Limitations and next steps

- The final 72 hours are unseen. This falling dev window favours low exposure;
  confirmed momentum and cash reserves can underperform a strongly rising baseline.
  No parameter sweep, block resampling or leave-one-symbol-out experiment was run.
  Four traded symbols and synthetic regime fixtures do not prove block robustness.
- Eight fills are not guaranteed forward. Weak signals, gaps, shallow liquidity,
  and rejected orders may prevent enough trades. Catch-up turnover costs fees.
- The 18% halt and closing-price stops execute at the next open, with a 300-bps
  slippage cap. Gaps or persistently rejected exits can breach 25% drawdown.
  Invalid data latches an exit but waits for a usable current bar before retrying.
- The 40-bps impact budget estimates next-open liquidity from current close depth;
  it is not a realised-impact guarantee. The three crypto positions may be highly
  correlated. No shorts or leverage are used.
- Indicators use deterministic IEEE-754 arithmetic. Raw u64 prices beyond exact
  Number precision can lose precision; balances, weights and sizing use BigInt.
- Process grading is unisolated and records no image digest. Local Node v22.18.0
  differs from the server's grader v26.13.1 and pinned entry runtime v22.23.4;
  local result hashes are not predictions of server result hashes.
- Without transcripts, local grades report no prize eligibility. A discovery-only
  `bundle --dry-run --json` found the current recorded Pi build session, the system
  prompt in-session and one instruction file. It requests explicit harness-version
  and MCP declarations. No transcript bundle was written and no transcript gate
  was run. The owner must bundle the actual complete build/parent sessions and
  validate the run record and kit checks before eventual submission.
- Runtime reads only protocol stdin and ships all code here: no network, secrets,
  environment, external code, wall clock or randomness. The suggested external
  LICENSE had an SPDX preamble, so a standard MIT license was authored instead;
  this repository's LICENSE starts with `MIT License`.

No make.fun submission was made.
