# CASH V1 — Final product specification
Status: product scope baseline, 2026-12-01. Implementation and release acceptance are separate.

## Mission and scope
A mobile-first, manual decision-support and quantitative research terminal for Kalshi BTC15. BTC5 is a conditional expansion only after confirming actual listings, settlement rules, historical data and feasibility. No brokerage automation, real-money order placement, automatic model promotion, wallet connections, or unsupported performance claims. No new asset classes in V1. Preserve all existing research records, timestamps, hashes and frozen forecasts.

## Product modules
- OS: Apple-inspired light/OLED dark, source-backed price and contract charts, target and settlement countdown, manual position analysis, paper/real results kept separate. Market, Position, Assist, Lab and System navigation remains the initial shell.
- CORE: seven evidence-backed stages (Scout, Filter, Analyst, Strategist, Guardian, Signal, Logger), timestamped decision trace, actual activity only; advanced network visualization is secondary to working telemetry.
- Studio: versioned typed strategy rules and visual IF/ELSE builder; conversational inputs propose configurations, never execute arbitrary generated code.
- Arena: competing candidates for momentum, mean reversion, volatility, settlement distance, microstructure and ensembles; regime-dependent selection is experimental until independently evaluated.
- Lab: chronological evaluation, calibration, baseline comparison, fee/slippage-aware paper economics, drawdown, uncertainty, stress tests and block-aware Monte Carlo. Distinguish source cohorts and checkpoint windows.
- Breaker: independent skeptical review, leakage checks, adverse regimes, doubled costs, execution delays, low liquidity and missing observations.
- Critic: identify failures on development data, propose one targeted rule change per revision; proposed maximum three revisions per hypothesis, then archive. Never tune against a revealed final holdout.
- Guardian: deterministic fail-closed checks; stale data, unverified rules, unqualified model, unknown costs, insufficient liquidity, overlapping exposure and unapproved risk policies block qualified signals. Paper kill-switch is code-enforced and latched, with reviewed reset. Settlement/evidence capture continues while halted. Example 2% daily loss, 8% drawdown and 5% exposure are unapproved simulation defaults from references, not active limits.
- Memory: append-only hypothesis ledger, canonical strategy and data fingerprints, versions, rationale, rejected ideas, revision ancestry, test evidence; exact repeats are flagged, legitimate re-tests require new data or justification.
- Journal V2: transactional append, cross-stream uniqueness, bounded-memory replay/recovery, migration reconciliation, early/late scanner separation and independent witness evidence; no destructive migration or live activation without approval.
- Briefing: evidence-backed morning/evening summaries of health, coverage, outcomes, failures, model status and paper accounting. 09:00 and 21:00 Mountain are proposed times, not activated schedules.
- Ask CASH: read-only, source-cited explanations grounded in current cached data and audit records; explicit unavailable states, no fabricated observations or execution capability.

## Research lifecycle
Independent price, microstructure, macro/context and skeptic reports use isolated inputs before aggregation; shared market data means reports are not statistically independent. Convert hypotheses into typed configurations, record preregistered metrics and thresholds, build on chronological training/development partitions, freeze code/configuration/data identity, then evaluate on sealed future data. Proposed split 55/20/25, subject to sample size and temporal overlap; purge/embargo overlapping contracts and settlement windows. A consumed holdout cannot qualify subsequent revisions. Retain both successes and failures and account for multiple testing. Require fresh prospective paper evidence and explicit review before promotion.

## Quantitative acceptance
Verify contract-specific strike, equality rule, reference index, expiry averaging and market identity. Exchange spot proxy is not official settlement index. Use only contemporaneously available inputs, timestamps, executable-price assumptions and public fee evidence. Missing or stale evidence must remain unavailable. Compare against market-price and simple direction/abstention baselines on identical eligible cohorts; report coverage, accuracy with uncertainty, Brier/log loss for genuinely probabilistic models, net paper returns, drawdown, and stress results. Preserve pending/void/excluded denominators. Avoid guarantees. 100 independently attested prospective contracts is the existing minimum evidence gate, not proof of profitability or sufficient statistical power. No qualified real-money recommendation until a separate approved release assessment.

## Engineering order / gates
1. Journal V2: complete restart and migration rehearsal, reconcile all explicitly supplied sources, verify exclusive writer/cutover and rollback plan; retain production records and require approval before migration or deployment.
2. Reproducible research runner + Memory: deterministic inputs/outputs, deduplication, fixed partitions, baseline and cost-aware metrics, retained failed candidates.
3. Arena/Breaker/Critic: regime research, independent comparisons and bounded revision policy; no automatic active-model changes.
4. Guardian: test missing/invalid inputs, stale evidence, exposure, drawdown and latched simulation halt.
5. Integrate CORE (existing draft PR #224) with real evidence and decision trace; charts, calendar, Studio, Ask and briefings follow core research reliability. No decorative fake telemetry.
6. Release candidate: integration tests, clean review, data preservation proof, explicit cutover approval, browser/mobile smoke tests, staging health and rollback readiness. No orders or automated execution at any stage.

## Status at baseline
Existing application has chart shell, manual position tools and research diagnostics. Draft PR #222 contains Journal V2 experimental PostgreSQL storage and scanners; head add03600724354f40c8476e24d1e8478b56f2fa3, 11 reported successful PR workflows including PostgreSQL integration. Draft PR #224 adds a read-only seven-module Intelligence panel; head 28c8cc2c738f93db04cf1d22cbffeca5358a2e8f, 10 reported successful PR workflows. Both were reported mergeable when checked. Neither is merged or deployed. The above status is a snapshot, not a live system health claim. All other proposed capabilities require implementation and validation; no verified return figures from the references are adopted.

## Change control
This document consolidates the discussed product direction. Keep new features within this scope unless the owner explicitly changes it. Separate implementation evidence from plans. Never access secrets, modify production variables/volumes, reset or overwrite research, deploy, restart, or merge higher-risk changes without explicit approval. Existing scheduled engineering work remains separate; this document does not activate any new schedule.
