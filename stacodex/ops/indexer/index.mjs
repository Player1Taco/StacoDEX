#!/usr/bin/env node
/**
 * StacoDEX leaderboard indexer
 * ----------------------------
 * Scans SwapWithFee events from the StacoRouter and writes an aggregated
 * leaderboard to apps/web/public/leaderboard.json. No database — state
 * (per-wallet aggregates + last scanned block) lives in state.json next to
 * this script, so a cron rerun only scans NEW blocks.
 *
 * Usage:
 *   ROUTER=0x... DEPLOY_BLOCK=123 RPC_URL=https://rpc.mainnet.chain.robinhood.com node index.mjs
 *
 * Env (all optional if contracts/deployments/4663.json exists):
 *   RPC_URL       default https://rpc.mainnet.chain.robinhood.com
 *   ROUTER        router address; falls back to deployments JSON
 *   WETH          WETH address;   falls back to deployments JSON
 *   DEPLOY_BLOCK  first block to scan; falls back to deployments JSON, else 0
 *   CHUNK         blocks per eth_getLogs call (default 5000 — Robinhood Chain
 *                 mints ~100ms blocks, so keep chunks modest)
 *   TOP           rows to publish (default 100)
 */
import { createPublicClient, http, parseAbiItem, formatUnits, getAddress } from "viem";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── config ──────────────────────────────────────────────────────────────────
const RPC_URL = process.env.RPC_URL || "https://rpc.mainnet.chain.robinhood.com";
const CHUNK = BigInt(process.env.CHUNK || 5000);
const TOP = Number(process.env.TOP || 100);

const deploymentsPath = join(__dirname, "../../contracts/deployments/4663.json");
let dep = {};
if (existsSync(deploymentsPath)) {
  try {
    dep = JSON.parse(readFileSync(deploymentsPath, "utf8"));
  } catch {
    /* ignore malformed deployments file */
  }
}

const ROUTER = process.env.ROUTER || dep.stacoRouter;
const WETH = (process.env.WETH || dep.weth || "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73").toLowerCase();
const DEPLOY_BLOCK = BigInt(process.env.DEPLOY_BLOCK ?? dep.block ?? 0);

if (!ROUTER) {
  console.error(
    "No router address. Set ROUTER env or deploy first (contracts/deployments/4663.json)."
  );
  process.exit(1);
}

const swapEvent = parseAbiItem(
  "event SwapWithFee(address indexed sender, address indexed tokenIn, address indexed tokenOut, address recipient, uint16 venueId, uint256 amountIn, uint256 amountOut, uint256 feeAmount)"
);

const client = createPublicClient({ transport: http(RPC_URL) });

// ── state (incremental) ─────────────────────────────────────────────────────
const statePath = join(__dirname, "state.json");
/** @type {{ lastBlock: string, totalSwaps: number, wallets: Record<string,{swaps:number, volumeWethWei:string, lastBlock:number}> }} */
let state = { lastBlock: "0", totalSwaps: 0, wallets: {} };
if (existsSync(statePath)) {
  try {
    state = JSON.parse(readFileSync(statePath, "utf8"));
  } catch {
    console.warn("state.json unreadable — rescanning from deploy block.");
  }
}

// ── scan ────────────────────────────────────────────────────────────────────
const latest = await client.getBlockNumber();
let from = BigInt(state.lastBlock) > 0n ? BigInt(state.lastBlock) + 1n : DEPLOY_BLOCK;
if (from > latest) {
  console.log(`Up to date (last scanned ${state.lastBlock}, chain head ${latest}).`);
  writeBoard(latest);
  process.exit(0);
}

console.log(`Scanning SwapWithFee: blocks ${from} → ${latest} (chunk ${CHUNK})`);
let scanned = 0;

while (from <= latest) {
  const to = from + CHUNK - 1n > latest ? latest : from + CHUNK - 1n;
  let logs;
  try {
    logs = await client.getLogs({
      address: ROUTER,
      event: swapEvent,
      fromBlock: from,
      toBlock: to,
    });
  } catch (e) {
    // RPC balked (range too wide / rate limit): halve the chunk and retry once.
    const half = (to - from) / 2n;
    if (half < 10n) throw e;
    console.warn(`getLogs failed for ${from}-${to}; retrying in halves.`);
    logs = [
      ...(await client.getLogs({ address: ROUTER, event: swapEvent, fromBlock: from, toBlock: from + half })),
      ...(await client.getLogs({ address: ROUTER, event: swapEvent, fromBlock: from + half + 1n, toBlock: to })),
    ];
  }

  for (const log of logs) {
    const { sender, tokenIn, tokenOut, amountIn, amountOut } = log.args;
    const key = getAddress(sender);
    const w = (state.wallets[key] ||= { swaps: 0, volumeWethWei: "0", lastBlock: 0 });
    w.swaps += 1;
    state.totalSwaps += 1;
    w.lastBlock = Number(log.blockNumber);

    // WETH-leg volume: count whichever side of the swap is WETH (gross in, or out).
    let add = 0n;
    if (tokenIn.toLowerCase() === WETH) add += amountIn;
    if (tokenOut.toLowerCase() === WETH) add += amountOut;
    if (add > 0n) w.volumeWethWei = (BigInt(w.volumeWethWei) + add).toString();
  }

  scanned += logs.length;
  state.lastBlock = to.toString();
  from = to + 1n;
}

console.log(`Ingested ${scanned} new swap events. Total tracked: ${state.totalSwaps}.`);
writeFileSync(statePath, JSON.stringify(state));
writeBoard(latest);

// ── output ──────────────────────────────────────────────────────────────────
function writeBoard(toBlock) {
  const rows = Object.entries(state.wallets)
    .map(([address, w]) => ({
      address,
      swaps: w.swaps,
      volumeWeth: formatUnits(BigInt(w.volumeWethWei), 18),
      lastBlock: w.lastBlock,
    }))
    .sort(
      (a, b) =>
        Number(b.volumeWeth) - Number(a.volumeWeth) || b.swaps - a.swaps
    )
    .slice(0, TOP);

  const board = {
    updatedAt: new Date().toISOString(),
    fromBlock: Number(DEPLOY_BLOCK),
    toBlock: Number(toBlock),
    totalSwaps: state.totalSwaps,
    rows,
  };

  const outPath = join(__dirname, "../../apps/web/public/leaderboard.json");
  writeFileSync(outPath, JSON.stringify(board, null, 2));
  console.log(`Wrote ${rows.length} rows → ${outPath}`);
}
