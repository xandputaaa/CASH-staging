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

## New operational hardening paths

The following additions are opt-in and have no automatic server startup or
production migration effect. Review CI at the exact commit being used.

**Continuous Arena in PostgreSQL.** The new worker uses the existing Journal V2
schema with a separate arena:v1 lane and UTC-day streams. Cross-day market
uniqueness is enforced by the database. Reads are bounded per day and reports
accept at most seven days. A dedicated database client and pre-existing,
approved schema/role are required. On a disposable database only, install the
test driver with `npm install --no-save --package-lock=false --ignore-scripts pg@8.16.3`.
With standard PostgreSQL connection configuration already supplied by the
operator, the explicit command is:

```sh
CASH_ARENA_SQL_OPT_IN=1 node cash-arena-postgres-runner.js collect
```

The existing local Arena JSONL journal is not imported automatically. Do not
run both collectors as one validation cohort. The SQL path does not prove
independent pre-expiry attestation; ingestion timing is a local check. Storage
capacity and backups still require operator monitoring.

**Persistent development workflow.** Create a separate empty absolute Memory
directory. Run on a completed, explicitly designated development window only:

```sh
node cash-research-workflow.js file "$HOME/cash-arena-v1" "$HOME/cash-memory-v1" MOMENTUM_V1 ANY START_UTC_ISO END_UTC_ISO
```

For SQL evidence, use the same explicit SQL opt-in and replace the source mode
and directory with `sql -`. The command saves a complete report and Memory
registration/result in an append-only journal, rejects exact repeats, and
requires a matching Critic suggestion plus a fresh subsequent window for a
parent-linked revision. Pass the parent hypothesis ID as the optional final
argument. Windows are limited to 24 hours per evaluation. This does not
implement externally sealed holdout designation, automatic research promotion,
or unlimited storage. The browser Studio remains a read-only file-backed
report viewer.

**Fee-inclusive paper wallet.** Create a different empty absolute directory.
The original browser gross wallet is unchanged. The isolated $100 simulation
uses integer monetary units, the existing whole-contract fee preview, and
the proposed 2% daily / 8% historical / 5% aggregate exposure limits. No real
fills or slippage are modeled. Unknown void fees retain their reserve and
latch a halt for review. There is no reset command.

```sh
CASH_NET_PAPER_OPT_IN=1 node cash-net-paper-cli.js snapshot "$HOME/cash-net-paper-v1"
```

The manual `reserve DIRECTORY MARKET_ID YES|NO 2|5|10` command requires the
exact current contract and a fresh quote and fee schedule; the `settle
DIRECTORY MARKET_ID` command checks two public finalized observations and
numeric settlement evidence. No order is submitted. This wallet is not yet
wired to the existing browser position controls.

**Browser qualification.** The disposable release browser workflow starts
the server on loopback without inherited CASH/PG credentials or volumes,
tests desktop/mobile navigation and Studio/Briefing controls, and checks
fail-closed APIs. It does not establish actual public-source availability,
a full live collection/settlement cycle, or prediction quality.

**Railway cutover remains gated.** Before any release on the existing staging
service, verify the exact candidate CI, perform a disposable live-feed
capture/settlement, inventory and hash all existing research sources,
rehearse the import and exact reconciliation, confirm one writer and backups,
and obtain explicit cutover/rollback approval. Never auto-delete, migrate or
reseed existing journals. Keep real orders and automatic model promotion
disabled. Independent evidence collection takes real elapsed market windows.
