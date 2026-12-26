/**
 * Autonomous Base Intelligence & Security Agent powered by vAPI Call (x402 on Base Mainnet).
 *
 * Pipeline stages:
 *   1. Discover live x402 endpoints on Base Mainnet via `vapi search`
 *   2. Probe each target's live `402 PAYMENT-REQUIRED` quote before signing anything
 *   3. Enforce hard micro-USDC per-call & per-run spend guardrails (BudgetController)
 *   4. In `--live` mode: execute real Base USDC x402 calls via `vapi pay` and verify tx receipts on Base RPC
 *   5. In `--dry-run` mode: log exact live 402 price quotes & verify zero-spend planning cleanly
 *   6. Emit a structured Markdown + JSON due-diligence report with full spend & BaseScan audit trail
 */

import { BudgetController, microToUsd } from "./budget.mjs";
import { probeX402Quote, verifyBaseTxReceipt } from "./x402.mjs";
import { extractTxHash, payX402Call, searchVapiCatalog } from "./vapi.mjs";

export function buildDefaultPipeline({ domain, wallet, endpointUrl = null }) {
  if (endpointUrl) {
    return [
      {
        id: "custom_x402_call",
        title: "Custom vAPI Call x402 Endpoint",
        url: endpointUrl,
        method: "POST",
        body: { domain, address: wallet, url: `https://${domain}` },
      },
    ];
  }

  return [
    {
      id: "tls_and_headers",
      title: "Live TLS Certificate & Security Audit",
      url: "https://agent-toolbox-api.onrender.com/v1/tools/tls-inspect",
      method: "POST",
      body: { host: domain },
    },
    {
      id: "base_wallet_balance",
      title: "Base Mainnet Native ETH + USDC Balance Check",
      url: "https://agent-data-forge-api.onrender.com/v1/tools/evm-wallet-balance",
      method: "POST",
      body: { address: wallet, chain: "base" },
    },
    {
      id: "ai_crawler_policy",
      title: "Robots.txt, Sitemap & AI-Crawler Governance Check",
      url: "https://agent-data-forge-api.onrender.com/v1/tools/robots-sitemap-inspect",
      method: "POST",
      body: { url: `https://${domain}` },
    },
  ];
}

export async function runAgentPipeline({
  domain = "uniswap.org",
  wallet = "0xAe2FA2aFd29b4d080BcA71D19e956931be45d136",
  endpointUrl = null,
  live = false,
  maxSpendUsd = 0.05,
  maxPerCallUsd = 0.02,
  account = process.env.VAPI_ACCOUNT || "main",
  discoverQuery = "security",
  onProgress = () => {},
  deps = {},
} = {}) {
  const probeFn = deps.probeX402Quote || probeX402Quote;
  const payFn = deps.payX402Call || payX402Call;
  const searchFn = deps.searchVapiCatalog || searchVapiCatalog;
  const verifyTxFn = deps.verifyBaseTxReceipt || verifyBaseTxReceipt;

  const budget = new BudgetController({ maxSpendUsd, maxPerCallUsd });
  const startedAt = new Date().toISOString();

  // Stage 1: Live vAPI Call catalog discovery on Base
  onProgress(`[1/4] Discovering live Base x402 APIs on vAPI Network (query="${discoverQuery}")...`);
  let discoveredCount = 0;
  let sampleListings = [];
  try {
    const searchRes = await searchFn({ query: discoverQuery, network: "eip155:8453", limit: 5 });
    const items = searchRes?.items || searchRes?.results || searchRes?.listings || [];
    discoveredCount = Array.isArray(items) ? items.length : 0;
    sampleListings = (Array.isArray(items) ? items : []).slice(0, 5).map((it) => {
      const facts = Array.isArray(it.card?.facts) ? it.card.facts : [];
      const priceFact = facts.find((f) => String(f.label || "").toLowerCase() === "price")?.value || "";
      const href = it.action?.href ? `https://api.vapinetwork.ai${it.action.href}` : it.url || it.card?.byline || "";
      return {
        id: it.ref || it.id || it.slug || "",
        name: it.card?.title || it.name || it.title || it.ref || "",
        url: href,
        price: priceFact,
        status: it.verification || it.status || "listed",
      };
    });
  } catch (err) {
    onProgress(`  (catalog discovery note: ${err.message})`);
  }

  // Stage 2 & 3: Quote -> Budget Check -> Live x402 Settlement (or Dry-Run)
  const steps = buildDefaultPipeline({ domain, wallet, endpointUrl });
  const results = [];

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    onProgress(`[2/4] Step ${i + 1}/${steps.length}: Probing live 402 quote for ${step.title} (${step.url})...`);

    const probe = await probeFn(step.url, { method: step.method, body: step.body });
    if (!probe.requiresPayment) {
      results.push({
        id: step.id,
        title: step.title,
        url: step.url,
        status: "free_or_unlocked",
        httpStatus: probe.httpStatus,
        quoteUsd: 0,
        txHash: null,
        output: probe.data,
      });
      continue;
    }

    const quote = probe.quote;
    if (!quote) {
      results.push({
        id: step.id,
        title: step.title,
        url: step.url,
        status: "unparseable_402",
        httpStatus: 402,
        quoteUsd: null,
        txHash: null,
        error: "402 response did not contain a parseable x402 PAYMENT-REQUIRED quote",
      });
      continue;
    }

    const check = budget.canAfford(quote.amountMicro, step.url);
    if (!check.allowed) {
      onProgress(`  [BLOCKED BY BUDGET GUARDRAIL] ${check.reason}`);
      budget.recordSpend({
        resourceUrl: step.url,
        amountMicro: quote.amountMicro,
        network: quote.network,
        status: "blocked_by_budget",
      });
      results.push({
        id: step.id,
        title: step.title,
        url: step.url,
        status: "blocked_by_budget",
        quoteUsd: quote.amountUsd,
        reason: check.reason,
        txHash: null,
      });
      continue;
    }

    if (!live) {
      onProgress(`  [DRY-RUN] Verified Base x402 quote: $${microToUsd(quote.amountMicro)} USDC -> payTo ${quote.payTo}`);
      budget.recordSpend({
        resourceUrl: step.url,
        amountMicro: quote.amountMicro,
        network: quote.network,
        status: "dry_run_quoted",
      });
      results.push({
        id: step.id,
        title: step.title,
        url: step.url,
        status: "dry_run_quoted",
        quoteUsd: quote.amountUsd,
        network: quote.network,
        payTo: quote.payTo,
        txHash: null,
      });
      continue;
    }

    // Live Mode: Execute real paid x402 call settled in Base Mainnet USDC via vAPI CLI
    onProgress(`[3/4] Paying $${microToUsd(quote.amountMicro)} Base USDC via \`vapi pay\` for ${step.title}...`);
    const payRes = await payFn({
      target: step.url,
      method: step.method,
      body: step.body,
      maxUsd: maxPerCallUsd,
      network: "eip155:8453",
      account,
    });

    const txHash = extractTxHash(payRes);
    let receiptCheck = null;
    if (txHash) {
      onProgress(`  [ON-CHAIN] Settlement tx: https://basescan.org/tx/${txHash}`);
      try {
        receiptCheck = await verifyTxFn(txHash);
      } catch {
        receiptCheck = null;
      }
    }

    budget.recordSpend({
      resourceUrl: step.url,
      amountMicro: quote.amountMicro,
      network: quote.network,
      txHash,
      status: "settled",
    });

    results.push({
      id: step.id,
      title: step.title,
      url: step.url,
      status: "settled",
      quoteUsd: quote.amountUsd,
      network: quote.network,
      payTo: quote.payTo,
      txHash,
      basescanUrl: txHash ? `https://basescan.org/tx/${txHash}` : null,
      receiptVerified: receiptCheck?.verified ?? null,
      output: payRes?.response ?? payRes?.body ?? payRes?.data ?? payRes,
    });
  }

  onProgress("[4/4] Building structured executive report & spend audit...");
  const report = {
    agent: "base-vapi-x402-agent",
    version: "1.0.0",
    mode: live ? "live_base_x402" : "dry_run",
    target: { domain, wallet },
    startedAt,
    completedAt: new Date().toISOString(),
    discovery: { query: discoverQuery, matchedCount: discoveredCount, samples: sampleListings },
    budget: budget.summary(),
    steps: results,
  };

  return {
    report,
    markdown: formatMarkdownReport(report),
  };
}

export function formatMarkdownReport(report) {
  const lines = [
    `# Base Intelligence & Security Report — \`${report.target.domain}\``,
    "",
    `- **Agent:** \`${report.agent}\` v${report.version}`,
    `- **Execution Mode:** \`${report.mode}\``,
    `- **Target Wallet (Base):** \`${report.target.wallet}\``,
    `- **Completed (UTC):** ${report.completedAt}`,
    `- **Spend Guardrail:** Spent **$${report.budget.spentUsd} USDC** / Max **$${report.budget.maxSpendUsd} USDC** (Per-call cap: $${report.budget.maxPerCallUsd})`,
    "",
    "## Executed x402 Pipeline Steps",
    "",
    "| Step | Status | Quote (USDC) | BaseScan Settlement Tx |",
    "| :--- | :--- | ---: | :--- |",
  ];

  for (const s of report.steps) {
    const txCell = s.basescanUrl ? `[${s.txHash.slice(0, 12)}...](${s.basescanUrl})` : "—";
    const quoteCell = s.quoteUsd !== null && s.quoteUsd !== undefined ? `$${s.quoteUsd}` : "—";
    lines.push(`| ${s.title} | \`${s.status}\` | ${quoteCell} | ${txCell} |`);
  }

  if (report.discovery.samples.length > 0) {
    lines.push("", "## Live vAPI Call Catalog Discovery (Base `eip155:8453`)", "");
    for (const item of report.discovery.samples) {
      const priceTag = item.price ? ` · ${item.price}` : "";
      lines.push(`- **${item.name || item.id}** (\`${item.status}\`${priceTag}) — ${item.url || item.id}`);
    }
  }

  return lines.join("\n") + "\n";
}
