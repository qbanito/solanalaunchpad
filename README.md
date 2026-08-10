# Phantom Launch Hunter V9 Final

Professional Solana / Raydium LaunchLab intelligence terminal focused on the first seconds and minutes of new launches surfaced through the Phantom trading ecosystem.

**Release:** `9.0.1`  
**Mode:** observation + simulation only

## Final architecture

LaunchLab WebSocket activity flows through:

1. exact LaunchLab IDL instruction decoding;
2. BUY / SELL flow tracking;
3. 1s / 3s / 5s / 10s / 20s / 30s momentum snapshots;
4. token and holder intelligence;
5. creator reputation;
6. smart-wallet reputation and wallet-cluster analysis;
7. historical Pattern Memory;
8. 1m / 5m / 15m / 60m realized Outcome Tracking;
9. Adaptive Scoring trained only after enough finalized samples;
10. Strategy Lab historical signal simulation;
11. SQLite persistence and JSON/WebSocket APIs.

## Final frontend

The final UI is a responsive intelligence terminal with three views:

- **Intelligence** — portfolio-style KPIs, live BUY/SELL flow chart, momentum state donut, signal-quality bars, realized outcome calibration, adaptive-model status, and ranked high-conviction launches.
- **Live Radar** — dense real-time launch table with Hunter Score, trajectory, wallet quality, Pattern Memory, adaptive score, flow and creator reputation.
- **Strategy Lab** — historical simulations for strategy templates with expansion rate, reversal rate, drawdown, coverage, expectancy index and confidence.

The charts are implemented as lightweight SVG/CSS components, so there is no charting-library dependency.

## Important final-review corrections

The 9.0.1 review fixed several issues that existed in the iterative V1–V9 builds:

- removed the mandatory Raydium SDK dependency that made clean installation fragile;
- corrected creator identity so a later buyer is not mistaken for the launch creator;
- deduplicated wallet-pair relationships per launch so coordination risk is not artificially inflated;
- corrected the curve buy-count feature name used by Pattern Memory;
- Pattern Memory now prefers finalized realized outcomes when those outcomes exist;
- Strategy Lab now reads persisted smart-wallet and Pattern Memory values rather than approximating them;
- corrected adaptive-scoring and outcome typing;
- production `npm start` now serves the compiled Vite frontend from `dist/`;
- SQLite path is now `data/launch-radar-v9.sqlite`;
- added dependency-free project preflight checks.

See `RELEASE_NOTES.md` for the audit summary.

## Raydium LaunchLab

Configured mainnet program:

```text
LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj
```

The project includes a verified compact IDL snapshot containing the instructions used by the radar:

- `initialize`
- `buy_exact_in`
- `buy_exact_out`
- `sell_exact_in`
- `sell_exact_out`

The IDL file is configurable through `LAUNCHLAB_IDL_PATH`.

## Install

Node.js 20+ is recommended.

```bash
cp .env.example .env
npm install
npm run preflight
npm run build
npm start
```

Open:

```text
http://localhost:8787
```

For development with hot reload:

```bash
npm run dev
```

Vite UI:

```text
http://localhost:5173
```

## Deploy on Render

The repo includes `render.yaml` (a Render Blueprint) that runs the same build/start
as local production (`npm install && npm run build`, then `npm start`) as a single
web service with a 1GB persistent disk for the SQLite database.

1. In the Render dashboard: **New +** → **Blueprint** → select this GitHub repo. Render
   detects `render.yaml` automatically.
2. Pick a paid plan (`starter` or above) - the free tier sleeps after ~15 min of
   inactivity, which breaks the always-on Solana listener and the execution engine.
3. During Blueprint creation, Render prompts for every `sync: false` variable in
   `render.yaml`. Fill in at least:
   - `SOLANA_RPC_HTTP` / `SOLANA_RPC_WS` - a dedicated RPC provider (Helius, Triton,
     QuickNode). The public endpoint gets rate-limited (429) under real traffic.
   - `EXECUTION_ADMIN_TOKEN` - a random secret; required to call the mutating
     `/api/execution/*` endpoints and the "Test signal" button.
   - `BASIC_AUTH_USER` / `BASIC_AUTH_PASS` (optional) - set both to put the whole
     dashboard behind an HTTP login, since it's otherwise reachable by anyone with
     the URL. Leave blank to keep it open like local dev. Note this does not cover
     the `/ws` WebSocket upgrade, only regular HTTP requests.
4. After the first deploy, go to the service's **Environment** tab → **Secret Files**
   → add a file named exactly `trading-wallet.json` with the contents of your local
   `config/wallet/trading-wallet.json` (generate one first with
   `node scripts/create-trading-wallet.mjs` if you haven't). It lands at
   `/etc/secrets/trading-wallet.json`, matching `TRADING_WALLET_KEYPAIR_PATH` in
   `render.yaml`. Never commit this file - it is gitignored.
5. `render.yaml` ships with `TRADING_ENABLED=false` and `TRADING_MODE=paper` so the
   first deployment cannot submit live transactions. Keep the wallet unfunded
   while validating the service. When you are deliberately ready to enable live
   execution, change both values in Render and review the risk limits first.
6. Once deployed, confirm `WEB_ORIGIN` in the service's environment variables matches
   the actual `https://<service-name>.onrender.com` URL Render assigned (it may
   differ from the one baked into `render.yaml` if that name was taken).

API:

```text
http://localhost:8787
```

## RPC configuration

The default public Solana endpoints are appropriate only for initial testing. For low-latency launch observation, set a dedicated provider in `.env`:

```env
SOLANA_RPC_HTTP=https://YOUR_RPC_HTTP
SOLANA_RPC_WS=wss://YOUR_RPC_WS
```

## Key API endpoints

```text
GET  /api/health
GET  /api/launches
GET  /api/launches/priority
GET  /api/momentum/exploding
GET  /api/momentum/accelerating
GET  /api/wallets/smart
GET  /api/patterns/high-expansion
GET  /api/patterns/high-reversal
GET  /api/outcomes/stats
GET  /api/adaptive/model
GET  /api/strategies
POST /api/strategies/simulate
GET  /api/snapshot.json
```

Per-token:

```text
GET /api/launches/:mint
GET /api/launches/:mint/trajectory
GET /api/launches/:mint/outcome
```

## Verification

Run the dependency-free structural check before installing anything:

```bash
npm run preflight
```

After dependencies are available:

```bash
npm run check
npm run build
```

The OpenAI execution environment used to package this release has an internal npm registry that currently returns `404` for public packages such as `@solana/web3.js`, so a full dependency installation could not be completed inside that restricted registry. The project was nevertheless checked for internal TypeScript consistency, IDL/config validity, release structure and ZIP integrity. Use the public npm registry or your normal development environment for the final dependency install.

## Curve-state note

V9 Final intentionally removes a hard dependency on Raydium's alpha SDK. `CurveReader` verifies the LaunchLab account on-chain and remains failure-safe; detailed SDK-specific reserve/target fields can be null. All primary order-flow, wallet, IDL, outcome, Pattern Memory and adaptive systems continue to operate independently of that optional detail.

## Execution boundary

This final V9 contains **no private-key storage, no automatic buy/sell execution, and no transaction-order manipulation**. Strategy Lab is an outcome/signal simulator, not a live capital executor and not a guarantee of profitability.
