#!/usr/bin/env node
/**
 * CLI entrypoint for `base-vapi-x402-agent`.
 *
 * Commands:
 *   discover [--query security] [--limit 10]
 *   analyze  --domain <host> --wallet <0x...> [--endpoint <url>] [--dry-run | --live] [--max-spend-usd 0.05] [--max-per-call-usd 0.02] [--out ./reports]
 *   verify-tx --hash <0x...>
 */

import fs from "node:fs";
import path from "node:path";

import { runAgentPipeline } from "./agent.mjs";
import { searchVapiCatalog } from "./vapi.mjs";
import { verifyBaseTxReceipt } from "./x402.mjs";

function parseArgs(argv) {
  const cmd = argv[0] && !argv[0].startsWith("--") ? argv[0] : "help";
  const opts = {};
  for (let i = cmd === "help" ? 0 : 1; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith("--")) continue;
    const key = tok.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      opts[key] = true;
    } else {
      opts[key] = next;
      i++;
    }
  }
  return { cmd, opts };
}

function printUsage() {
  console.log(`
base-vapi-x402-agent — Autonomous Base AI Agent powered by vAPI Call (x402)

Usage:
  node src/cli.mjs discover [--query security] [--limit 5]
  node src/cli.mjs analyze  --domain uniswap.org --wallet 0x... [--dry-run | --live] [--max-spend-usd 0.05] [--max-per-call-usd 0.02] [--endpoint <url>] [--out ./reports]
  node src/cli.mjs verify-tx --hash 0x...
`);
}

async function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));

  if (cmd === "help" || opts.help) {
    printUsage();
    return;
  }

  if (cmd === "discover") {
    const res = await searchVapiCatalog({
      query: String(opts.query || ""),
      network: "eip155:8453",
      limit: Number(opts.limit || 10),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === "verify-tx") {
    const hash = String(opts.hash || "");
    const res = await verifyBaseTxReceipt(hash);
    console.log(JSON.stringify(res, null, 2));
    process.exitCode = res.verified ? 0 : 1;
    return;
  }

  if (cmd === "analyze") {
    const live = Boolean(opts.live) && !Boolean(opts["dry-run"]);
    const domain = String(opts.domain || "uniswap.org");
    const wallet = String(opts.wallet || "0xAe2FA2aFd29b4d080BcA71D19e956931be45d136");
    const maxSpendUsd = Number(opts["max-spend-usd"] || process.env.AGENT_MAX_SPEND_USD || 0.05);
    const maxPerCallUsd = Number(opts["max-per-call-usd"] || process.env.AGENT_MAX_PER_CALL_USD || 0.02);
    const endpointUrl = typeof opts.endpoint === "string" ? opts.endpoint : null;
    const outDir = typeof opts.out === "string" ? opts.out : null;

    const { report, markdown } = await runAgentPipeline({
      domain,
      wallet,
      endpointUrl,
      live,
      maxSpendUsd,
      maxPerCallUsd,
      account: String(opts.account || process.env.VAPI_ACCOUNT || "main"),
      discoverQuery: String(opts.query || "security"),
      onProgress: (msg) => console.error(msg),
    });

    if (outDir) {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, "report.md"), markdown, "utf8");
      fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2), "utf8");
      console.error(`Saved report.md & report.json to ${outDir}`);
    }

    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log("\n" + markdown);
    }
    return;
  }

  printUsage();
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
