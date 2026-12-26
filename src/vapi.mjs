/**
 * Thin, dependency-free wrapper around the official vAPI Network CLI (`vapi-network`).
 * Supports live x402 discovery (`vapi search`), endpoint inspection (`vapi inspect`),
 * pre-payment grading (`vapi check`), real Base Mainnet x402 settlement (`vapi pay`),
 * and receipt/wallet status lookups (`vapi status`, `vapi receipts`).
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function resolveVapiCommand() {
  if (process.env.VAPI_BIN) {
    return { cmd: process.env.VAPI_BIN, prefixArgs: [] };
  }
  if (process.platform === "win32") {
    return { cmd: process.env.ComSpec || "cmd.exe", prefixArgs: ["/d", "/s", "/c", "npx.cmd", "-y", "vapi-network@latest"] };
  }
  return { cmd: "npx", prefixArgs: ["-y", "vapi-network@latest"] };
}

export async function runVapiJson(args, { timeoutMs = 45_000 } = {}) {
  const { cmd, prefixArgs } = resolveVapiCommand();
  const fullArgs = [...prefixArgs, ...args, "--json"];
  try {
    const { stdout, stderr } = await execFileAsync(cmd, fullArgs, {
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
      env: process.env,
    });
    const text = (stdout || "").trim();
    if (!text) {
      throw new Error(`Empty JSON output from vapi ${args.join(" ")}: ${stderr || "no stderr"}`);
    }
    return JSON.parse(text);
  } catch (err) {
    const stdout = err?.stdout ? String(err.stdout).trim() : "";
    if (stdout.startsWith("{")) {
      try {
        return JSON.parse(stdout);
      } catch {
        // fall through
      }
    }
    throw new Error(`vapi ${args[0] || ""} failed: ${err?.message || String(err)}`);
  }
}

export async function getVapiStatus() {
  return runVapiJson(["status"]);
}

export async function searchVapiCatalog({
  query = "",
  network = "eip155:8453",
  kind = "api",
  limit = 10,
  includeUnverified = true,
} = {}) {
  const args = ["search"];
  if (query) args.push(query);
  if (kind) args.push("--kind", kind);
  args.push("--network", network, "--limit", String(limit));
  if (includeUnverified) args.push("--include-unverified");
  return runVapiJson(args);
}

export async function inspectVapiListing(listingId) {
  return runVapiJson(["inspect", listingId]);
}

export async function checkX402Endpoint(url, method = "POST") {
  return runVapiJson(["check", url, "--method", method]);
}

/**
 * Execute a REAL paid Base Mainnet x402 API call through vAPI Network.
 * Enforces `--max <maxUsd>` on the CLI side in addition to the agent's local BudgetController.
 */
export async function payX402Call({
  target,
  method = "POST",
  body = {},
  maxUsd = 0.02,
  network = "eip155:8453",
  account = process.env.VAPI_ACCOUNT || "main",
  timeoutSec = 60,
}) {
  const args = [
    "pay",
    target,
    "--method",
    method,
    "--network",
    network,
    "--max",
    String(maxUsd),
    "--timeout",
    String(timeoutSec),
    "--account",
    account,
  ];
  if (method.toUpperCase() !== "GET") {
    args.push("--body", JSON.stringify(body), "--content-type", "application/json");
  }
  return runVapiJson(args, { timeoutMs: (timeoutSec + 15) * 1000 });
}

export async function listVapiReceipts({ limit = 10, account = process.env.VAPI_ACCOUNT || "main" } = {}) {
  return runVapiJson(["receipts", "--limit", String(limit), "--account", account]);
}

/**
 * Extract a 0x... Base settlement transaction hash from a `vapi pay --json` response.
 */
export function extractTxHash(payResult) {
  if (!payResult || typeof payResult !== "object") return null;
  const serialized = JSON.stringify(payResult);
  const direct =
    payResult.txHash ||
    payResult.transactionHash ||
    payResult.settlement?.transaction ||
    payResult.settlement?.txHash ||
    payResult.receipt?.txHash ||
    payResult.receipt?.settlementTxHash;
  if (typeof direct === "string" && /^0x[a-fA-F0-9]{64}$/.test(direct)) {
    return direct;
  }
  const m = serialized.match(/0x[a-fA-F0-9]{64}/);
  return m ? m[0] : null;
}
