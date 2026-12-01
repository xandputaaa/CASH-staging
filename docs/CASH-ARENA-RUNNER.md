# Arena V1 standalone paper-research runner

This is an opt-in local research runner, not a live trading bot or a Railway
deployment. It does not access credentials, exchange balances, order APIs,
legacy CASH wallets or production journals. All results are exploratory.

## Start (review branch and CI before use)
Use the repository's supported Node.js version (Node 22 or later recommended).
No additional packages are needed.

```sh
git checkout research/arena-evaluation-v1
npm test
mkdir -p "$HOME/cash-arena-v1"
node cash-arena-runner.js collect "$HOME/cash-arena-v1"
```

The directory must be absolute, dedicated, and initially empty (or contain
only this Arena journal). Do not point it at CASH_AUDIT_DIR or a production
volume. The runner polls public sources at five-second intervals between
completed scans, warms its public spot history, and captures the first
eligible checkpoint 150–210 seconds before expiry. Unknown data is not a
forecast. The ledger preserves exactly one frozen forecast per market.
Outcomes require the existing two-check public resolution validation plus
matching published numerical strike rules. Stop with Ctrl-C; restart using
the same directory. Do not delete a stale writer lock or damaged ledger to
force continuation. A blocked runner requires operator review.

## Report
Supply an explicit chronological window in UTC ending no later than now:

```sh
node cash-arena-runner.js report "$HOME/cash-arena-v1" 2026-12-01T00:00:00Z 2026-12-02T00:00:00Z
```

The dates are illustrative; use completed windows for your own collection.
The report compares five candidate models with four baselines, retaining
pending, void and excluded denominators. The default estimated costs include
one cent of slippage and series-level fees. No real fills or independent
attestation are asserted. Moving-block resampling requires at least 64
contiguous eligible checkpoints and is not a profitability forecast.

## Release blockers
- This is a separate bounded JSONL prototype (160 forecasts, reserved space
  for 160 outcomes). It stops capturing new markets at capacity; settlement
  remains possible. No automatic rotation or migration is implemented.
- Journal V2 PostgreSQL integration, independent witness qualification,
  clock attestation and explicit retention/cutover approval remain required.
- Existing wallet accounting and manual calls are unchanged. No automatically
  promoted model, account execution, durable production risk policy, or
  verified profitability.
- Run the complete synthetic tests, review the new source and test a real
  public-feed collection session on a disposable directory before release.
  CI alone does not establish live source availability or production safety.
