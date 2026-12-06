# TradsFin — 3-Minute Hackathon Demo Script

*Tagline: "The price on screen isn't the price you get."*

## 0:00–0:25 — The Hook: Spot Illusion vs Exit Reality
- Open `/` (`Overview` Bento Dashboard) in **Demo Snapshot Mode** (`Solana Ecosystem DAO` preset).
- Cycle through the **Interactive 3D Tilt Carousel** showing the 3D Liquidity Vault and Top 3 Haircut Spotlight cards.
- Point out **Exit Reality Today**: Mark Value vs Exit Value Range, Liquidity Haircut ($ & %), and Portfolio Days to Exit.
- Note zero API keys are required to run Demo Mode, with exact `captured_at` UTC timestamps and `Data powered by CoinGecko`.

## 0:25–1:15 — Positions Audit, Provenance & Data Honesty Gate
- Click any position row to open the **Position Drill-Down Modal** (Impact Curve `Model A` vs `Model B`, 30d OHLCV, Eligible DEX Pools, Confidence Grade breakdown, and Token-2022 Transfer Fee / RWA Market Hours flags) and click **"How is this calculated?"** `?` popovers.
- Navigate to `/positions`: drag the sliders (**0-API-call** live recalculation), then scroll to **Unvalued / Data-Gated** showing both `PIB` (`BELOW_MIN_LIQ` < $1,000) and `UNLISTED` (`NO_PRICE`) honestly gated as `Insufficient Data`.

## 1:15–2:00 — LP Reality Check & Live CoinGecko Pro Megafilter
- Open `/lp-planner`: compare **Option 1: Instant Exit Now** vs **Option 2: 30d HODL** vs **Option 3: Best Pool 30d LP** across Raydium, Orca & Meteora with CLMM active range bands and Break-Even Days.
- Open `/explore`: inspect **CoinGecko Pro Onchain Megafilter** (`Liquidity Mirage Traps` with `Vol / TVL > 10×` flags, `Fresh Launches <48h`) and show 1-click **"Audit $25K Exit Live"**.

## 2:00–2:40 — Black Swan, Whale Race, Perp Hedge & Auto-De-Risk Lab
- Open `/simulator`:
  - Trigger **SOL −30% Flash Crash** / **Black Swan Contagion**; inspect **Whale Race** sequential depletion + **TWAP Escape Planner**.
  - Show **Perp Funding & Basis Hedge Radar** separating `HEDGEABLE` positions from `UNHEDGEABLE_LONG_TAIL` tokens via CoinGecko Derivatives.
  - Slide **Auto-De-Risk Targets** (`<= 5%` Haircut, `<= 5 days`) to generate instant exact Trim-to-USDC trade instructions.

## 2:40–3:00 — Self-Auditing Report Card, PNG Truth Card & Solana Blinks
- Briefly show `/report-card` (`>= 5` calibrated tokens with `n >= 20` large trades + honest `"Not enough large trades"` rows).
- Open `/attest`: preview & download the **1200×630 PNG Liquidity Truth Card**, inspect the **Solana Blink** endpoint (`/api/actions/attest` + `/actions.json`), **Solana Memo Program** anchoring, and click **"Test Tamper Detection"** on the SHA-256 verifier.
