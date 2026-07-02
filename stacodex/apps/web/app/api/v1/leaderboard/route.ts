import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";

export const dynamic = "force-dynamic";

type Row = {
  address: string;
  swaps: number;
  volumeWeth: string; // decimal string, WETH-leg volume
  lastBlock: number;
};

type Board = {
  updatedAt: string | null;
  fromBlock: number;
  toBlock: number;
  totalSwaps: number;
  rows: Row[];
};

const EMPTY: Board = {
  updatedAt: null,
  fromBlock: 0,
  toBlock: 0,
  totalSwaps: 0,
  rows: [],
};

/**
 * GET /api/v1/leaderboard
 * Reads public/leaderboard.json, which ops/indexer regenerates from
 * SwapWithFee events. No database, no backend — the board is a flat file a
 * cron job overwrites. Boring on purpose.
 */
export async function GET() {
  try {
    const p = path.join(process.cwd(), "public", "leaderboard.json");
    const raw = await fs.readFile(p, "utf8");
    const parsed = JSON.parse(raw) as Partial<Board>;
    return NextResponse.json({
      ...EMPTY,
      ...parsed,
      rows: Array.isArray(parsed.rows) ? parsed.rows : [],
    });
  } catch {
    return NextResponse.json(EMPTY);
  }
}
