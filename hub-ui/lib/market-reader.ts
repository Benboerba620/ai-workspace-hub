import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';

export type MarketRow = {
  ticker: string; name: string; price: number | null; asOf: string | null; source: string | null;
  changes: Record<string, number | null>; spark: number[]; weight: number | null;
  pnl: number | null; ma20: number | null; ma60: number | null;
};
export type MarketSnapshot = { generatedAt: string | null; error: string | null; rows: MarketRow[]; benchmarks: MarketRow[] };
type Row = Record<string, unknown>;
const record = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const string = (value: unknown) => typeof value === 'string' && value ? value : null;

export function normalizeMarket(value: unknown): MarketSnapshot {
  const data = record(value);
  const parse = (value: unknown): MarketRow => {
    const row = record(value);
    const valid = row.ok !== false;
    return {
      ticker: string(row.ticker) || string(row.symbol) || '未知', name: string(row.name) || string(row.ticker) || string(row.symbol) || '未知',
      price: valid ? number(row.price) : null, asOf: string(row.as_of) || string(row.tradeDate), source: string(row.source),
      changes: Object.fromEntries(['1D', '5D', '1M', '3M'].map((key) => [key, valid ? number(row[`chg_${key}`] ?? (key === '1D' ? row.change_pct ?? row.changesPercentage : null)) : null])),
      spark: valid && Array.isArray(row.spark) ? row.spark.filter((item): item is number => typeof item === 'number' && Number.isFinite(item)) : [],
      weight: number(row.weight_pct), pnl: number(row.pnl_pct), ma20: valid ? number(row.ma20_dev) : null, ma60: valid ? number(row.ma60_dev) : null,
    };
  };
  const rows = data.rows ?? data.quotes;
  if (!Array.isArray(rows)) throw new Error('行情快照格式无效');
  return {
    generatedAt: string(data.generated_at) || string(record(data.meta).fetched_at),
    error: data.source_ok === false ? '行情源不可用，请核对下方日期' : null,
    rows: rows.map(parse), benchmarks: Object.values(record(data.benchmarks)).map(parse),
  };
}

export async function readMarket(root: string): Promise<MarketSnapshot> {
  try {
    const base = await realpath(root);
    const file = await realpath(path.join(base, 'output/daily-watch/market-data.json'));
    if (!file.startsWith(base + path.sep)) throw new Error('行情文件不在工作区内');
    return normalizeMarket(JSON.parse(await readFile(file, 'utf8')));
  } catch (error) {
    return { generatedAt: null, rows: [], benchmarks: [], error: (error as NodeJS.ErrnoException).code === 'ENOENT' ? '尚无行情快照。已生成的日报仍可在材料页阅读。' : '行情快照无法读取，请检查文件格式' };
  }
}
