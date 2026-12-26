/**
 * Penny-exact micro-USDC (6-decimal integer) budget guardrail for autonomous x402 agents.
 * Prevents runaway spend loops by validating every 402 price quote BEFORE signing a payment.
 */

export const USDC_DECIMALS = 6;
export const MICRO_PER_USD = 1_000_000;

export function usdToMicro(usd) {
  const num = Number(usd);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`Invalid USD amount: ${usd}`);
  }
  return Math.round(num * MICRO_PER_USD);
}

export function microToUsd(micro) {
  return (Number(micro) / MICRO_PER_USD).toFixed(6).replace(/0+$/, "").replace(/\.$/, ".00");
}

export class BudgetController {
  constructor({ maxSpendUsd = 0.05, maxPerCallUsd = 0.02 } = {}) {
    this.maxSpendMicro = usdToMicro(maxSpendUsd);
    this.maxPerCallMicro = usdToMicro(maxPerCallUsd);
    this.spentMicro = 0;
    this.ledger = [];
  }

  get remainingMicro() {
    return Math.max(0, this.maxSpendMicro - this.spentMicro);
  }

  canAfford(amountMicro, resourceUrl = "") {
    const cost = Math.max(0, Math.round(Number(amountMicro) || 0));
    if (cost > this.maxPerCallMicro) {
      return {
        allowed: false,
        reason: `Quote $${microToUsd(cost)} exceeds per-call cap $${microToUsd(this.maxPerCallMicro)} for ${resourceUrl}`,
      };
    }
    if (this.spentMicro + cost > this.maxSpendMicro) {
      return {
        allowed: false,
        reason: `Quote $${microToUsd(cost)} would exceed run budget $${microToUsd(this.maxSpendMicro)} (remaining $${microToUsd(this.remainingMicro)})`,
      };
    }
    return { allowed: true, costMicro: cost };
  }

  recordSpend({ resourceUrl, amountMicro, txHash = null, network = "eip155:8453", status = "settled" }) {
    const cost = Math.max(0, Math.round(Number(amountMicro) || 0));
    if (status === "settled") {
      this.spentMicro += cost;
    }
    const entry = {
      timestamp: new Date().toISOString(),
      resourceUrl,
      amountMicro: cost,
      amountUsd: Number((cost / MICRO_PER_USD).toFixed(6)),
      network,
      txHash,
      basescanUrl: txHash ? `https://basescan.org/tx/${txHash}` : null,
      status,
    };
    this.ledger.push(entry);
    return entry;
  }

  summary() {
    return {
      maxSpendUsd: Number((this.maxSpendMicro / MICRO_PER_USD).toFixed(6)),
      maxPerCallUsd: Number((this.maxPerCallMicro / MICRO_PER_USD).toFixed(6)),
      spentUsd: Number((this.spentMicro / MICRO_PER_USD).toFixed(6)),
      remainingUsd: Number((this.remainingMicro / MICRO_PER_USD).toFixed(6)),
      settledCalls: this.ledger.filter((e) => e.status === "settled").length,
      dryRunQuotes: this.ledger.filter((e) => e.status === "dry_run_quoted").length,
      entries: this.ledger,
    };
  }
}
