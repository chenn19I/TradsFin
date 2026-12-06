# TradsFin — Liquidity-Adjusted Solana Portfolio & Execution Risk Engine

> **The price on screen isn’t the price you get.**  
> Official entry for the **Superteam Earn × CoinGecko — "Long Tail: Trading & Financial Markets with Coingecko Data"** hackathon (built from scratch starting December 6, 2026).

- **Live App (Production):** [https://tradsfin.vercel.app](https://tradsfin.vercel.app)
- **GitHub Repository:** [https://github.com/chenn19I/TradsFin](https://github.com/chenn19I/TradsFin)
- **3-Minute Demo Walkthrough:** [`docs/demo-script-3min.md`](./docs/demo-script-3min.md)
- **Hackathon PRD Critique & Upgrades:** [`docs/PRD-critique-and-upgrades.md`](./docs/PRD-critique-and-upgrades.md)

TradsFin replaces misleading spot balances (`price × quantity`) with auditable, **liquidity-adjusted liquidation value**, multi-day exit horizons, LP vs Exit yield reality checks, perpetual funding hedge coverage, and cryptographic Solana proof across long-tail DEX pools, Token-2022 assets, and tokenized RWAs.

---

## Screenshots

| **Overview — 3D Coverflow Vault & Exit Reality** | **Simulate — Black Swan Crash & Impact Breakdown** |
| :---: | :---: |
| ![TradsFin Overview Dashboard](./docs/screenshots/01-overview.png) | ![TradsFin Black Swan Simulator](./docs/screenshots/02-simulator.png) |
| **LP Plan — 30d Instant Exit vs HODL vs CLMM LP** | **Explore — Live CoinGecko Pro Megafilter Scanner** |
| ![TradsFin LP Reality Check](./docs/screenshots/03-lp-planner.png) | ![TradsFin Megafilter Scanner](./docs/screenshots/04-explore-megafilter.png) |

---

## Architecture & Risk Pipeline

### 1. System Architecture

```mermaid
flowchart LR
    U["User Wallet / Address Search"] --> FE["Next.js App Router UI (7 Pages)"]
    CG["CoinGecko Pro Onchain & Derivatives API"] --> API["Server API Routes (Zod + Rate Limit + LRU Cache)"]
    RPC["Solana Mainnet RPC (SPL + Token-2022)"] --> API
    FIX["Captured Real Snapshot Fixtures (Zero-Key Fallback)"] --> API
    FE <-->|"JSON Valuation Payloads"| API
    API --> CORE["Pure TypeScript Quant Core (src/core)"]
    CORE -->|"Exit Range, Grade, LP IL, Crash, TWAP, Basis"| FE
    CORE -->|"SHA-256 Digest"| BLINK["Solana Memo Program & Actions Blinks"]
```

### 2. Hard Data-Honesty Gate & Model Calibration Flow

```mermaid
flowchart TD
    IN["Solana Token Position + Pool Snapshots"] --> PRICE{"Spot Price Present?"}
    PRICE -->|"No"| GATE["Gate: Insufficient Data (NO_PRICE)"]
    PRICE -->|"Yes"| POOL{"Eligible DEX Pool >= $1,000 TVL?"}
    POOL -->|"No"| GATE2["Gate: Insufficient Data (NO_POOL / BELOW_MIN_LIQ)"]
    POOL -->|"Yes"| HIST{"OHLCV >= 7d & Median Vol > 0 & Fresh <= 15m?"}
    HIST -->|"No"| GATE3["Gate: Insufficient Data (INSUFFICIENT_OHLCV / STALE)"]
    HIST -->|"Yes"| MODELS["Dual Impact Engine: Model A (CPMM) & Model B (Sqrt Law)"]
    MODELS --> RC{"Model Report Card Audit (n >= 20 Large Swaps)"}
    RC -->|"Median Error > 3.0 pp or n < 20"| PEN["Downgrade Confidence Grade by -1 Tier"]
    RC -->|"Calibrated <= 3.0 pp"| OK["Keep Raw Confidence Grade (A-D)"]
    PEN --> OUT["Output Honest Exit Range + Days to Exit + Haircut"]
    OK --> OUT
```

---

## Quick Start (< 5 Minutes)

### Option A — Instant Demo Snapshot Mode (Zero API Keys Required)

Demo Mode runs on real captured CoinGecko Pro / GeckoTerminal Solana market snapshots stored in [`fixtures/demo-snapshots.json`](./fixtures/demo-snapshots.json), [`fixtures/megafilter-snapshot.json`](./fixtures/megafilter-snapshot.json), and [`fixtures/derivatives-snapshot.json`](./fixtures/derivatives-snapshot.json) with explicit `captured_at` UTC timestamps and **zero fabricated numbers**:

```bash
pnpm install
pnpm dev
```

Open **http://localhost:3000** (or visit **[https://tradsfin.vercel.app](https://tradsfin.vercel.app)**).

### Option B — Live Wallet & Live CoinGecko Pro Mode

Copy [`.env.example`](./.env.example) to `.env.local` (`.env.local` is ignored by `.gitignore` — **never commit real API keys**):

```bash
cp .env.example .env.local
```

Set server-only variables in `.env.local`:

```env
COINGECKO_API_KEY=your_key_here
COINGECKO_API_TIER=pro
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
NEXT_PUBLIC_SOLANA_CLUSTER=mainnet-beta
NEXT_PUBLIC_SOLANA_RPC_PUBLIC=https://api.mainnet-beta.solana.com
```

> When `COINGECKO_API_KEY` is configured on the server, `/api/analyze`, `/api/megafilter`, `/api/derivatives`, `/api/market-pulse`, and `/api/presets` query CoinGecko Pro endpoints live by default (`mode: "auto"`). If omitted, Live Mode gracefully falls back to public GeckoTerminal v2 rate limits while Demo Snapshot Mode remains 100% functional.

---

## How CoinGecko API is Used

All CoinGecko calls execute strictly server-side (`src/lib/coingecko/`) with Zod response validation (`schemas.ts`), token-bucket concurrency/rate limiting (`<= 6 req/s`), and tiered LRU caching (`60s` spot prices, `2m` megafilter, `5m` trades/derivatives, `10m` pools, `15m` token info, `1h` OHLCV):

| CoinGecko Endpoint | Purpose in TradsFin |
| --- | --- |
| `GET /onchain/simple/networks/solana/token_price/{addresses}` | Batch spot USD prices + 24h price change (`include_24hr_price_change=true`) for Mark Value and live freshness enforcement |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Batch token symbols, names, decimals, and official CoinGecko token logos |
| `GET /onchain/networks/solana/tokens/{address}/info` | Trust signals (`gt_score`, `gt_verified`, `freeze_authority`, `is_honeypot`, Top-10 holder concentration) driving **Confidence Grade** and **Whale Race** |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Anti-spoof pool selection preferring verified `USDC`/`USDT`/`SOL` quote pools with deepest real TVL, fee tiers, and CLMM vs AMM detection |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/day` | 30-day daily candles for log-return volatility (`σ`), median daily volume (`V`), volume stability CV, and 30d CLMM **Time-in-Range %** |
| `GET /onchain/networks/solana/pools/{pool}/trades` | Up to 300 recent swaps to compute realized vs predicted impact error in the **Model Report Card** (`/report-card`) |
| `GET /onchain/networks/solana/trending_pools` | Real-time Solana pool momentum, volume/TVL ratios, and token avatars on `/explore` |
| `GET /onchain/pools/megafilter` *(Analyst/Pro exclusive)* | Multi-filter DEX scanner (`/explore`) surfacing `Liquidity Mirage Traps`, `Fresh Launches <48h`, `Deep DEX Leaders`, and `Thin Long-Tail Active` |
| `GET /derivatives?include_tickers=unexpired` | Perpetual open interest, 8h funding rates, and spot-perp basis for **Perp Funding & Basis Hedge Radar** (`/simulator`) |

---

## How Solana is Used

1. **Read-Only On-Chain Balance & Program Parsing (`src/lib/solana/rpc.ts`, `src/core/solana-parser.ts`)**: Reads native `SOL` (`getBalance`), legacy SPL accounts (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`), and Token-2022 accounts (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) via `@solana/web3.js` using exact `BigInt` decimal scaling.
2. **Token-2022 Transfer Fee Detection**: Parses `transferFeeConfig` extensions on Token-2022 mints (e.g., `BERN` `2.69%`) and surfaces transfer-tax warnings directly in position audits.
3. **NFT & Dust Hygiene**: Excludes NFTs (`decimals === 0 && rawAmount === 1`) from fungible liquidity math and separates sub-`$1` dust holdings cleanly.
4. **Read-Only Browser Wallet Connect (`src/lib/solana/wallet-provider.tsx`)**: Connects Phantom, Solflare, or Backpack by requesting only the public key (never requests keys/seed phrases; transactions are constructed only when the user explicitly initiates attestation).
5. **Solana Memo Program Attestation (`/attest`)**: Computes a canonical sorted-JSON `SHA-256` digest of the valuation report and allows anchoring `TRADSFIN:v1:<hash16>|...` on-chain via **`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`**, complete with a built-in client-side tamper verifier.
6. **Solana Actions & Blinks (`/actions.json`, `/api/actions/attest`)**: Exposes a spec-compliant Solana Action endpoint (`X-Action-Version: 2.2`) so any compatible wallet or Blink client can inspect the liquidity audit summary and sign the Memo attestation transaction directly.

---

## Alignment with Track Criteria (*Long Tail: Trading & Financial Markets with Coingecko Data*)

| Judging Criterion | How TradsFin Delivers |
| --- | --- |
| **Usefulness** | Solves a weekly pain point for **Solana DAO treasuries, active traders & LPs**: knowing real exit capacity (`Exit Range` & `Days to Exit`) and whether providing CLMM LP fees covers immediate exit slippage. |
| **CoinGecko Data at Work** | 9 live CoinGecko Onchain, Trending, Exclusive Megafilter, and Derivatives endpoints directly drive impact math, Confidence Grades, wash-trade detection, RWA open/closed status, and perp hedging. |
| **Execution** | End-to-end production Next.js app ([live on Vercel](https://tradsfin.vercel.app)), 7 interactive pages, 7 server API routes, zero-key Demo Snapshot Mode, plus 38 passing Vitest unit & fixture-integrity tests. |
| **Solana Integration** | Real Solana mainnet RPC parsing (`SPL` + `Token-2022` `transferFeeConfig`), Phantom/Solflare/Backpack wallet connect, Solana **Memo Program** anchoring, and **Solana Actions / Blinks**. |
| **Design & Demo** | Clean dark-emerald & porcelain glass UI with interactive 3D Coverflow Vault cards, token sparklines, 1200×630 shareable PNG Truth Card receipts, and structured [`3-minute script`](./docs/demo-script-3min.md). |
| **This Track's Lens** | **Numbers right & risk visible**: Dual slippage bounds (`Model A CPMM` vs `Model B Sqrt`), hard `"Insufficient Data"` honesty gates, historical trade **Model Report Card** self-auditing, and clickable provenance on every metric. |

---

## Quantitative Methodology & Disclosed Limitations

All core financial math lives strictly in pure TypeScript modules under [`src/core/`](./src/core/):

- **Model A (Constant-Product Impact):** `s_A = Q / (L/2 + Q)`
- **Model B (Square-Root Volatility Law):** `s_B = min(1, k · σ · sqrt(Q / V))` (`k = 1.0`)
- **Conservative–Optimistic Exit Range:** `Exit_low = max(0, Q · (1 - min(1, max(s_A, s_B) + f)))`, `Exit_high = max(Exit_low, Q · (1 - min(1, min(s_A, s_B) + f)))`
- **Days to Exit (90%):** `(0.9 × Q) / (p · V · (1 − h))` (default participation `p = 10%`, volume haircut `h = 0%`). Portfolio Days = `max(Days_i)`.
- **Max Safe Trade Size & TWAP Escape:** `min(I_max·(L/2)/(1 - I_max), V·(I_max / (k·σ))²)` (`I_max = 2.0%`), splitting large exits into safe staggered tranches.
- **Full-Range & Concentrated CLMM LP Impermanent Loss:** Exact Uniswap v3/CLMM `[P_a, P_b]` formulas across Orca Whirlpools, Raydium CLMM, and Meteora DLMM (`±50%`, `±25%`, `±10%`, Full Range).
- **Confidence Grade (0–100):** Liquidity (`25`) + Volume CV (`20`) + History (`15`) + Freshness (`10`) + Holders (`15`) + Security (`15`). Thresholds: `A >= 80`, `B = 65–79`, `C = 50–64`, `D < 50`. CLMM/unknown pools cap raw grade at `B`; insufficient trade history (`n < 20`) or median error `> 3.0 pp` lowers grade by 1 tier.

### Disclosed Limitations
1. Concentrated liquidity (CLMM / Whirlpool / DLMM) total pool TVL does not equal per-tick depth at spot; CLMM pools carry a mandatory raw grade cap (`B`) and explicit UI warnings.
2. Portfolio base Exit Value sums independent single-asset exits; correlated drawdown risk is modeled explicitly in the **Black Swan Crash Simulator** (`/simulator`).
3. Wash-trading flags (`24h Vol / TVL > 10×`) are heuristic liquidity risk alerts, not cryptographic proof of wash trading.
4. Token-2022 transfer fees and RWA reference market-hour closures (`OPEN` / `EXTENDED` / `CLOSED`) are surfaced and penalized in risk scoring rather than subtracted as DEX pool fees.
5. Report Card backtests evaluate historical swaps against current pool depth `L` because per-minute historical reserve depth snapshots are not available.
6. 30d LP Reality Check projects current 24h fee turnover across historical 30d OHLCV closes without modeling future TVL dilution from depositing `Q`.

---

## Testing & Verification

```bash
pnpm run typecheck
pnpm test
pnpm build
```

[`tests/`](./tests/) verifies `TC-01` analytical math proofs, monotonicity invariants, `"Insufficient Data"` honesty gates, Report Card error computation & `-1` grade downgrades, `BigInt` SPL/Token-2022 parsing, Black Swan & Whale Race simulations, CLMM IL & Time-in-Range math, Perp Funding/Basis matching, Auto-De-Risk rebalancing, SHA-256 tamper detection, and real snapshot fixture integrity (`7 test files`, `38 tests passing`).

---

## Built Since December 1, 2026

All architecture, math modules ([`src/core/`](./src/core/)), server CoinGecko/Solana RPC adapters ([`src/lib/`](./src/lib/)), API routes, custom studio 3D glass/jelly assets ([`public/`](./public/)), snapshot capture scripts, and Vitest test suites were built from scratch starting **December 6, 2026** for the **Superteam Earn × CoinGecko Long Tail Hackathon** (single-track entry: *Trading & Financial Markets with Coingecko Data*).

---

## Attribution & Disclaimer

- **Data powered by [CoinGecko](https://www.coingecko.com/en/api)** · **[GeckoTerminal](https://www.geckoterminal.com)** — visible in app footers, truth cards, and API provenance popovers per the CoinGecko API Attribution Guide.
- **Not financial advice.** TradsFin is an open-source liquidity valuation, risk-estimation, and execution-sizing tool; it does not predict prices, custody funds, or execute swaps.
