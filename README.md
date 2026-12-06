# TradsFin

Liquidity-adjusted portfolio valuation and execution risk analysis for Solana tokens.

Live app: [tradsfin.vercel.app](https://tradsfin.vercel.app)

Most portfolio trackers multiply a token's spot price by your balance and call that net worth. On long-tail Solana tokens, that figure is often far from what you would actually receive if you tried to sell. TradsFin pulls on-chain DEX pool depth, daily volume, volatility, holder distribution, and recent swaps to estimate realistic exit proceeds, liquidation timelines, and pool risks.

## Preview

| Overview | Stress Simulator |
| :---: | :---: |
| ![Overview](./docs/screenshots/01-overview.png) | ![Stress Simulator](./docs/screenshots/02-simulator.png) |
| **LP Planner** | **Pool Explorer** |
| ![LP Planner](./docs/screenshots/03-lp-planner.png) | ![Pool Explorer](./docs/screenshots/04-explore-megafilter.png) |

## Views

| Route | Focus |
| --- | --- |
| `/` | Portfolio mark value vs exit range, total haircut, exit timeline, grade tiers, and flagged tokens |
| `/positions` | Full holdings breakdown, data-gated assets, and assumption sliders that recalculate locally with zero extra API calls |
| `/simulator` | Crash scenarios, Whale Race sequential depletion, TWAP tranche sizing, perp funding/basis hedges, and trim-to-USDC rebalancing |
| `/lp-planner` | 30-day comparison of instant exit, HODL, and full-range or concentrated CLMM LP positions across Raydium, Orca, and Meteora |
| `/explore` | Pool scanner for abnormal `Vol / TVL` ratios, pools under 48h old, deep/thin markets, and quick `$25K` exit checks |
| `/report-card` | Backtest comparing model slippage estimates against up to 300 recent swaps per pool |
| `/attest` | Canonical JSON `SHA-256` snapshot signing, tamper check, `1200x630` PNG export, Solana Memo anchoring, and Blinks action |

## Pricing & risk model

All valuation math lives in pure TypeScript under [`src/core/`](./src/core/) and runs identically on the server and in the browser.

### Slippage & exit range

Each position is evaluated under two market-impact models, plus pool swap fee `f`:

- Constant-product depth impact (Model A): `s_A = Q / (L/2 + Q)`
- Square-root volatility law (Model B): `s_B = min(1, k * σ * sqrt(Q / V))`, with default `k = 1.0`

Where `Q` is position mark value in USD, `L` is eligible pool liquidity (TVL), `V` is 30-day median daily volume, and `σ` is daily log-return volatility.

Instead of outputting a single false-precision quote, TradsFin brackets realized proceeds between the worse and better estimate:

- `Exit_low = max(0, Q * (1 - min(1, max(s_A, s_B) + f)))`
- `Exit_high = max(Exit_low, Q * (1 - min(1, min(s_A, s_B) + f)))`

### Horizon, sizing & LP math

- Days to exit (90% clip): `(0.9 * Q) / (p * V * (1 - h))`, defaulting to `p = 10%` daily participation and `h = 0%` volume haircut. Portfolio exit time is `max(Days_i)`.
- Max safe trade size: `min(I_max * (L/2) / (1 - I_max), V * (I_max / (k * σ))^2)` at a default `2.0%` impact limit, used to split oversized exits into TWAP tranches.
- Concentrated liquidity IL: closed-form `[P_a, P_b]` range math evaluated across historical 30-day daily closes (`Full Range`, `±50%`, `±25%`, `±10%`).

### Data gating & confidence grades

Tokens are gated as `Insufficient Data` whenever spot price is missing, no eligible pool clears `$1,000` TVL, OHLCV history has fewer than 7 daily candles, median daily volume is zero, or live quotes are older than 15 minutes.

Valued positions receive a 0-100 score across liquidity (`25`), volume stability (`20`), history depth (`15`), freshness (`10`), holder distribution (`15`), and security flags (`15`), mapped to `A` (`>= 80`), `B` (`65-79`), `C` (`50-64`), and `D` (`< 50`). Concentrated liquidity pools are capped at raw grade `B`, and pools with fewer than 20 large historical trades or a Report Card median error above `3.0 pp` drop one tier.

### Caveats

- Concentrated liquidity pools (Orca Whirlpools, Raydium CLMM, Meteora DLMM) report total TVL rather than active tick depth at spot, so raw confidence grades are capped at `B`.
- Base portfolio exit value sums independent single-asset liquidations; correlated market drawdowns are modeled separately in `/simulator`.
- High `24h Vol / TVL` alerts (`> 10x`) are heuristic liquidity-mirage flags, not proof of wash trading.
- Token-2022 transfer fees (`transferFeeConfig`) and TradFi market-hour closures on tokenized RWAs are surfaced as warnings and score penalties rather than subtracted as DEX swap fees.
- Report Card backtests evaluate historical swaps against current pool TVL because per-minute historical reserve snapshots are not available from the upstream API.
- 30-day LP projections extrapolate recent 24h fee turnover across historical price closes without modeling TVL dilution from your own deposit.

## Architecture & data sources

Next.js App Router serves the UI and API routes (`/api/analyze`, `/api/prices`, `/api/presets`, `/api/megafilter`, `/api/derivatives`, `/api/market-pulse`, `/api/health`, `/api/actions/attest`, and `/actions.json`).

Market data adapters in [`src/lib/coingecko/`](./src/lib/coingecko/) query CoinGecko Onchain and Derivatives endpoints server-side (`token_price`, `tokens/multi`, `tokens/{address}/info`, `tokens/{address}/pools`, `pools/{pool}/ohlcv/day`, `pools/{pool}/trades`, `trending_pools`, `pools/megafilter`, and `/derivatives`) with Zod response validation, rate limiting, 12s upstream timeouts, and LRU caching. When `COINGECKO_API_KEY` is configured on the server, the UI also syncs spot prices every 30 seconds while the tab is visible via `POST /api/prices`. Without an API key, live requests fall back to public GeckoTerminal v2 limits, and captured snapshots under [`fixtures/`](./fixtures/) keep preset portfolios usable offline.

Solana reads in [`src/lib/solana/`](./src/lib/solana/) and [`src/core/solana-parser.ts`](./src/core/solana-parser.ts) use `@solana/web3.js` read-only to fetch native SOL, SPL Token, and Token-2022 balances with `BigInt` decimal scaling, parse `transferFeeConfig` extensions, exclude NFTs (`decimals === 0` and raw balance `1`), and separate sub-`$1` dust. Connecting Phantom, Solflare, or Backpack only requests the public key unless you explicitly sign a Memo Program attestation (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) or trigger `/api/actions/attest`.

```text
src/
  core/          Pure TS valuation, stress, LP, basis, optimizer, parser & attestation math
  lib/
    coingecko/   Server API client, Zod schemas, LRU cache, rate limiter, megafilter & derivatives
    solana/      Mainnet RPC balance reader & browser wallet adapter
    http/        Proxy-aware IP extraction & upstream error sanitization
    jupiter/     Optional Jupiter Quote API cross-check helper
    snapshots/   Offline JSON fixture loader
  app/           Next.js pages & API route handlers
  components/    Charts, modals, layout shell & portfolio state provider
fixtures/        Captured Solana market, megafilter & derivatives snapshots
tests/           Vitest unit, security & fixture tests
```

## Running locally

Snapshot mode works out of the box with no API keys using the captured fixtures in [`fixtures/`](./fixtures/):

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

To enable live CoinGecko data and a custom Solana RPC endpoint, copy [`.env.example`](./.env.example) to `.env.local` and set your keys (`.env.local` is gitignored):

```env
COINGECKO_API_KEY=your_key_here
COINGECKO_API_TIER=pro
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
NEXT_PUBLIC_SOLANA_CLUSTER=mainnet-beta
NEXT_PUBLIC_SOLANA_RPC_PUBLIC=https://api.mainnet-beta.solana.com
```

### Scripts

```bash
pnpm run typecheck          # TypeScript check
pnpm test                   # Run Vitest suite (8 files, 43 tests)
pnpm build                  # Production build
pnpm run capture-snapshot   # Refresh offline fixtures from live APIs
```

## Notes

Market data is powered by [CoinGecko](https://www.coingecko.com/en/api) and [GeckoTerminal](https://www.geckoterminal.com).

TradsFin is an estimation and risk analysis tool. It does not custody funds, execute swaps, or give financial advice.
