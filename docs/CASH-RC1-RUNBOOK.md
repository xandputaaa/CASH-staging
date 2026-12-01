# CASH V1 RC1 — release and research operation

## Safe local build

```sh
git checkout release/cash-v1-rc1
npm test
npm start
```

The server listens on port 3000. Existing startup safeguards still apply.
The default server does not activate Journal V2 migration, Arena collection,
or the Arena read directory. Never reuse a production volume for local testing.

## Isolated Arena / Studio

Follow docs/CASH-ARENA-RUNNER.md to collect into a dedicated directory.
To evaluate completed, explicitly designated **development** windows:

```sh
node cash-research-studio.js "$HOME/cash-arena-v1" MOMENTUM_V1 TREND START_UTC_ISO END_UTC_ISO
```

Replace START_UTC_ISO and END_UTC_ISO with actual UTC timestamps. The CLI
returns a JSON report, fixed cost stress comparison, Critic review suggestion
(if eligible), and replayable Memory events. Save that output separately if
needed; it does not modify the Arena source or maintain a shared Memory
repository. The existing three-revision ledger policy is not automatically
applied across separate reports.

An operator can opt into the Studio panel by setting
CASH_ARENA_READ_DIR to the dedicated Arena directory in a **local disposable
session**. Do not point it at any legacy audit/archive directory or their
subdirectories. The read endpoint uses the existing journal lease. The
Studio panel accepts a model, regime and at most seven-day completed
development window. Missing evidence is not a profitable strategy.
The interface cannot establish which windows were previously inspected or
independently sealed. Do not use it on a final holdout.

The System tab exposes a read-only Briefing / Ask CASH topic selector backed
by /api/cognition. It does not run an LLM, schedule notifications, read account
data or authorize orders.

## Release gates (not waived by green CI)

1. Recheck combined CI at the exact latest revision.
2. Run desktop/mobile browser smoke checks and an actual disposable public-feed
   capture and settlement session. Capture success depends on source availability.
3. Review Arena retention (160 forecasts) and independent pre-expiry attestation.
4. Finish Journal V2 restart, source reconciliation, cutover and rollback
   rehearsal before any approved production migration.
5. Preserve original gross paper accounting. The fee preview is illustrative;
   durable Guardian latch and fee-aware wallet accounting are not finished.
6. Review explicit approval for deployment, migration, volume/configuration
   changes and rollback. Do not turn on production research or place orders.
7. Independently qualify prospective results; no validated edge is claimed.

This is a manual research release candidate, not a qualified automated
trading system. No production configuration or volume changes are included.
