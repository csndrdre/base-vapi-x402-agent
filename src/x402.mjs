/**
 * x402 v2 Protocol Inspector & Base Mainnet On-Chain Receipt Verifier.
 * Probes live paid endpoints, decodes `PAYMENT-REQUIRED` base64 JSON headers,
 * selects the canonical Base Mainnet (eip155:8453) Native USDC quote, and verifies
 * settlement transactions directly on Base Mainnet JSON-RPC.
 */

export const BASE_NETWORK_ID = "eip155:8453";
export const BASE_USDC_ADDRESS = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

/**
 * Decode an x402 v2 PAYMENT-REQUIRED header (standard base64 or base64url JSON)
 * or fallback to an x402 JSON body.
 */
export function decodePaymentRequired(headerValue, fallbackBody = null) {
  let payload = null;
  if (typeof headerValue === "string" && headerValue.trim()) {
    const clean = headerValue.trim().replace(/-/g, "+").replace(/_/g, "/");
    const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
    try {
      payload = JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
    } catch {
      try {
        payload = JSON.parse(headerValue);
      } catch {
        payload = null;
      }
    }
  }
  if (!payload && fallbackBody && typeof fallbackBody === "object") {
    payload = fallbackBody.x402 || fallbackBody.how_to_unlock?.x402 || fallbackBody;
  }
  if (!payload || !Array.isArray(payload.accepts)) {
    return null;
  }

  const baseOption =
    payload.accepts.find(
      (a) =>
        String(a.network || "").toLowerCase() === BASE_NETWORK_ID ||
        String(a.network || "").toLowerCase() === "base",
    ) || payload.accepts[0];

  if (!baseOption) return null;

  const amountMicro = Number(baseOption.amount ?? baseOption.maxAmountRequired ?? 0);
  return {
    x402Version: payload.x402Version ?? 2,
    resourceUrl: payload.resource?.url || baseOption.resource || "",
    description: payload.resource?.description || baseOption.description || "",
    network: String(baseOption.network || BASE_NETWORK_ID),
    asset: String(baseOption.asset || BASE_USDC_ADDRESS),
    payTo: String(baseOption.payTo || ""),
    amountMicro,
    amountUsd: Number((amountMicro / 1_000_000).toFixed(6)),
    scheme: String(baseOption.scheme || "exact"),
    raw: payload,
  };
}

/**
 * Send an unauthenticated probe to a live x402 endpoint to inspect its real-time
 * Base USDC price quote before any payment is signed.
 */
export async function probeX402Quote(url, { method = "POST", body = {}, fetchFn = fetch } = {}) {
  const resp = await fetchFn(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "base-vapi-x402-agent/1.0",
    },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });

  const prHeader = resp.headers.get("payment-required") || resp.headers.get("x-payment-required");
  let jsonBody = null;
  try {
    jsonBody = await resp.json();
  } catch {
    jsonBody = null;
  }

  if (resp.status !== 402) {
    return {
      requiresPayment: false,
      httpStatus: resp.status,
      quote: null,
      data: jsonBody,
    };
  }

  const quote = decodePaymentRequired(prHeader, jsonBody);
  return {
    requiresPayment: true,
    httpStatus: 402,
    quote,
    data: jsonBody,
  };
}

/**
 * Verify a Base Mainnet settlement transaction hash directly against public Base RPC.
 */
export async function verifyBaseTxReceipt(txHash, { rpcUrl = process.env.BASE_RPC_URL || "https://mainnet.base.org", fetchFn = fetch } = {}) {
  if (!/^0x[a-fA-F0-9]{64}$/.test(String(txHash || ""))) {
    return { verified: false, reason: "Invalid 32-byte EVM transaction hash" };
  }
  const resp = await fetchFn(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "eth_getTransactionReceipt",
      params: [txHash],
    }),
  });
  const json = await resp.json();
  const receipt = json?.result;
  if (!receipt) {
    return { verified: false, reason: "Transaction receipt not indexed yet on Base Mainnet" };
  }
  return {
    verified: receipt.status === "0x1",
    txHash,
    blockNumber: parseInt(receipt.blockNumber, 16),
    from: receipt.from,
    to: receipt.to,
    basescanUrl: `https://basescan.org/tx/${txHash}`,
  };
}
