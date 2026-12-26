import assert from "node:assert/strict";
import test from "node:test";

import { runAgentPipeline } from "../src/agent.mjs";
import { BudgetController } from "../src/budget.mjs";
import { decodePaymentRequired } from "../src/x402.mjs";
import { extractTxHash } from "../src/vapi.mjs";

test("BudgetController enforces strict per-call and cumulative micro-USDC spend caps", () => {
  const b = new BudgetController({ maxSpendUsd: 0.015, maxPerCallUsd: 0.01 });

  // $0.005 allowed
  assert.equal(b.canAfford(5_000, "https://api.example/a").allowed, true);
  b.recordSpend({ resourceUrl: "https://api.example/a", amountMicro: 5_000, txHash: "0x" + "a".repeat(64) });

  // $0.012 exceeds per-call cap ($0.01)
  const tooExpensive = b.canAfford(12_000, "https://api.example/b");
  assert.equal(tooExpensive.allowed, false);
  assert.match(tooExpensive.reason, /per-call cap/);

  // $0.01 allowed ($0.005 + $0.01 = $0.015)
  assert.equal(b.canAfford(10_000, "https://api.example/c").allowed, true);
  b.recordSpend({ resourceUrl: "https://api.example/c", amountMicro: 10_000 });

  // Next $0.001 exceeds cumulative cap ($0.015)
  const overRun = b.canAfford(1_000, "https://api.example/d");
  assert.equal(overRun.allowed, false);
  assert.match(overRun.reason, /exceed run budget/);
});

test("decodePaymentRequired parses x402 v2 base64 PAYMENT-REQUIRED header and selects Base USDC", () => {
  const payload = {
    x402Version: 2,
    resource: { url: "https://api.example/v1/tool", description: "Audit endpoint" },
    accepts: [
      { network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", amount: "5000", asset: "EPjF...", payTo: "SolAddr" },
      {
        network: "eip155:8453",
        scheme: "exact",
        amount: "5000",
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: "0xAe2FA2aFd29b4d080BcA71D19e956931be45d136",
      },
    ],
  };
  const header = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
  const quote = decodePaymentRequired(header);
  assert.ok(quote);
  assert.equal(quote.network, "eip155:8453");
  assert.equal(quote.amountMicro, 5000);
  assert.equal(quote.amountUsd, 0.005);
  assert.equal(quote.payTo, "0xAe2FA2aFd29b4d080BcA71D19e956931be45d136");
});

test("runAgentPipeline executes live payment flow, verifies Base tx receipt, and blocks over-budget step", async () => {
  const fakeTx = "0x" + "1".repeat(64);
  let callIndex = 0;

  const { report, markdown } = await runAgentPipeline({
    domain: "uniswap.org",
    wallet: "0xAe2FA2aFd29b4d080BcA71D19e956931be45d136",
    live: true,
    maxSpendUsd: 0.008, // Allows 1st $0.005 call, blocks 2nd $0.005 call!
    maxPerCallUsd: 0.01,
    deps: {
      searchVapiCatalog: async () => ({ results: [{ id: "agent-toolbox", name: "Agent Toolbox", status: "listed" }] }),
      probeX402Quote: async (url) => ({
        requiresPayment: true,
        httpStatus: 402,
        quote: {
          network: "eip155:8453",
          amountMicro: 5_000,
          amountUsd: 0.005,
          payTo: "0xAe2FA2aFd29b4d080BcA71D19e956931be45d136",
          resourceUrl: url,
        },
      }),
      payX402Call: async () => {
        callIndex += 1;
        return { settlement: { txHash: fakeTx }, response: { ok: true, step: callIndex } };
      },
      verifyBaseTxReceipt: async (hash) => ({ verified: true, txHash: hash, blockNumber: 25000001 }),
    },
  });

  assert.equal(callIndex, 1);
  assert.equal(report.budget.settledCalls, 1);
  assert.equal(report.budget.spentUsd, 0.005);
  assert.equal(report.steps[0].status, "settled");
  assert.equal(report.steps[0].receiptVerified, true);
  assert.equal(report.steps[1].status, "blocked_by_budget");
  assert.match(markdown, /basescan\.org\/tx\/0x1111/);
});

test("extractTxHash finds 64-hex Base tx hash from nested vapi pay output", () => {
  const h = "0x" + "ab".repeat(32);
  assert.equal(extractTxHash({ receipt: { settlementTxHash: h } }), h);
  assert.equal(extractTxHash({ raw: `settled at ${h}` }), h);
  assert.equal(extractTxHash({ ok: false }), null);
});
