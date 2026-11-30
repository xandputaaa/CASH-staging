# CASH PULSE — GODMODE chart direction
Approved visual direction: black/chrome CASH OS, glowing green/red trend ribbons, neutral grey for uncertainty, a GODMODE toggle, source-backed price data and clearly identified Kalshi target. Keep desktop and mobile layouts and all existing tools.

## Implemented in this branch
- Toggleable BTC-only descriptive momentum ribbon, using causal time-weighted 1- and 3-minute exponential smoothing of observed prices. Neutral deadband, gap resets, no interpolation of missing observations. These are visualization defaults, not trained strategy parameters.
- A verified, fresh active BRTI target reference when inside the Kraken chart scale. Kraken spot and BRTI are distinct.
- Stale/missing observations suppress the overlay; no execution, prediction, or model changes.
- Existing Market, Position, Assist, Lab and System screens and legacy research modules retained.

## Remaining approved design
- Real OHLC candlesticks from validated source fields, not reconstructed from the existing price series.
- Immutable timestamped research markers: BUY/SELL or contract-specific ENTER YES/NO and exits only from validated source-backed manual signals, never inferred from ribbon color. No backfilled or repainted calls.
- Journal V2 runtime integration is separate (draft PR #222). Continuous BTC15 and prospective model performance need verification. BTC5 depends on verified market availability and settlement. No claims that these are released.
- Browser/mobile rendering tests, review, CI and explicit deployment approval before public/live rollout. No automatic orders, research data changes or deployment.
