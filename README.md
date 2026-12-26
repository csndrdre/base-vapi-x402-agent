# Base Intelligence & Security Agent — Powered by vAPI Call (x402 on Base)

An original, zero-dependency Node.js 20+ autonomous AI agent that runs **Web3 domain security, TLS, AI-crawler governance, and Base wallet due-diligence pipelines** using **live paid vAPI Call (`x402` v2) endpoints settled in Base Mainnet USDC** — with hard micro-USDC budget guardrails and on-chain BaseScan receipt verification.

> Built for autonomous agents that need to discover, price-check, budget-gate, pay for, and verify real x402 API calls on **Base Mainnet (`eip155:8453`)** without hardcoded API keys or runaway spend loops.

---

## Architecture

```text
User / Agent Goal (--domain uniswap.org --wallet 0x... --max-spend-usd 0.05)
   │
   ├─► 1. Live Catalog Discovery (`vapi search --network eip155:8453`)
   │
   ├─► 2. Live 402 Quote Probe (decodes base64 `PAYMENT-REQUIRED` header before signing)
   │
   ├─► 3. Penny-Exact Budget Guardrail (`BudgetController`, 6-decimal integer micro-USDC)
   │        ├─ Exceeds `--max-per-call-usd` or `--max-spend-usd`? ─► Auto-Refuse ($0 spent)
   │        └─ Within budget? ─► Proceed
   │
   ├─► 4. Live Base Mainnet Settlement (`vapi pay --network eip155:8453 --max <cap>`)
   │        └─ Settles EIP-3009 USDC authorization on Base & extracts tx hash
   │
   └─► 5. On-Chain BaseScan Verification (`eth_getTransactionReceipt` on Base Mainnet RPC)
            └─ Outputs structured `report.md` + `report.json` with clickable BaseScan links
```

---

## Reproduce in Under 5 Minutes

### Prerequisites
- **Node.js 20+** (zero npm packages required — uses native `fetch`, `node:test`, and `vapi-network` CLI)
- A Base Mainnet wallet configured via `vapi setup` funded with at least `$0.05` USDC on Base (for `--live` runs; `--dry-run` works with `$0.00`)

### 1. Clone & Run Unit Tests
```bash
git clone https://github.com/csndrdre/base-vapi-x402-agent.git
cd base-vapi-x402-agent
cp .env.example .env
npm test
```

### 2. Run Live Discovery + Real `402 PAYMENT-REQUIRED` Dry-Run (Free, Zero Spend)
Probes live vAPI Call endpoints on Base, decodes their real-time `PAYMENT-REQUIRED` Base USDC price quotes, and verifies budget guardrails without moving funds:
```bash
npm run dry-run
```

### 3. Run End-to-End Paid Base Mainnet x402 Execution (`--live`)
```bash
# Ensure your vAPI wallet is initialized & funded (`npx -y vapi-network@latest setup && vapi status`)
node src/cli.mjs analyze \
  --domain uniswap.org \
  --wallet 0xAe2FA2aFd29b4d080BcA71D19e956931be45d136 \
  --live \
  --max-spend-usd 0.05 \
  --max-per-call-usd 0.02 \
  --out ./reports
```

You can also target **any** paid Base x402 endpoint on vAPI Call directly (e.g., CoinGecko, Exa, Messari, Nansen, or any self-listed x402 resource):
```bash
node src/cli.mjs analyze \
  --endpoint "https://agent-toolbox-api.onrender.com/v1/tools/tls-inspect" \
  --domain base.org \
  --live \
  --max-spend-usd 0.02
```

### 4. Verify Any Base Settlement Transaction Directly on Base RPC
```bash
node src/cli.mjs verify-tx --hash 0xYOUR_BASE_TX_HASH
```

---

## Why This Matters for Autonomous Base Agents
- **Pre-Flight Quote Verification:** Never signs blind — decodes live `PAYMENT-REQUIRED` headers first and checks `eip155:8453` canonical Native USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`).
- **Dual-Layer Spend Caps:** Enforces integer micro-USDC caps both inside `BudgetController` AND via `vapi pay --max`.
- **Zero External Dependencies:** Clean pure ESM (`src/budget.mjs`, `src/x402.mjs`, `src/vapi.mjs`, `src/agent.mjs`, `src/cli.mjs`) with full `node:test` coverage.

## License
MIT — see [LICENSE](./LICENSE).
