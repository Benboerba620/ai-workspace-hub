import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { tickerKey } from './ticker.ts';

export { tickerKey };

// 读取策略可视化 strategy-visualizer（A/H 股价值回归看板）已经算好的结果，给「信号」页用。
// 只读 data/out/run.json 和 config/settings.yaml 的端口，不运行它、不改它的文件。
// 项目位置：环境变量 HUB_AVR_DIR；没设就找工作区里的 tools/value-reversion（打包版 Hub 安装在这里）。

export type ValueStock = {
  symbol: string; key: string; name: string; market: string; industry: string;
  rank: number | null; score: number | null; percentile: number | null;
  pe: number | null; pb: number | null; roic: number | null; recommend: boolean;
  reason: string | null; url: string | null;
};
export type ValuePoint = { symbol: string; name: string; pe: number | null; pb: number | null; roic: number; passed: boolean };
export type ValueSignals = {
  installed: boolean; error: string | null; dir: string | null;
  asOf: string | null; generatedAt: string | null; scope: string | null; snapshotDate: string | null; demo: boolean;
  universeSize: number | null; funnel: Array<{ title: string; entered: number; passed: number }>;
  finalists: ValueStock[]; points: ValuePoint[]; dashboardUrl: string | null;
};

type Row = Record<string, unknown>;
const record = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const num = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const str = (value: unknown) => typeof value === 'string' && value ? value : null;

const empty = (installed: boolean, error: string | null, dir: string | null): ValueSignals => ({
  installed, error, dir, asOf: null, generatedAt: null, scope: null, snapshotDate: null, demo: false,
  universeSize: null, funnel: [], finalists: [], points: [], dashboardUrl: null,
});

export function locate(workspaceRoot: string, env = process.env.HUB_AVR_DIR): string {
  return env ? path.resolve(env) : path.join(workspaceRoot, 'tools', 'value-reversion');
}

export function normalizeRun(value: unknown, port: number | null): Omit<ValueSignals, 'installed' | 'error' | 'dir'> {
  const run = record(value);
  const base = port ? `http://127.0.0.1:${port}` : null;
  const stocks = Array.isArray(run.stocks) ? run.stocks.map(record) : [];
  const metric = (s: Row, name: string) => num(record(record(record(record(record(s.steps).valuation).metrics).views)[name]).value);
  const finalSet = new Set((Array.isArray(run.finalists) ? run.finalists : []).filter((x): x is string => typeof x === 'string'));
  const finalists = stocks.filter((s) => finalSet.has(String(s.symbol))).map((s): ValueStock => {
    const symbol = String(s.symbol);
    const reason = record(s.reason);
    return {
      symbol, key: tickerKey(symbol), name: str(s.name) || symbol, market: str(s.market) || '', industry: str(s.industry) || '',
      rank: num(s.rank), score: num(s.score), percentile: num(s.percentile), pe: metric(s, 'pe_ttm'), pb: metric(s, 'pb'),
      roic: num(record(s.roic).roic), recommend: s.recommend === true,
      reason: str(reason.verdict) || str(reason.kind) || null,
      url: base ? `${base}/#/stock/${encodeURIComponent(symbol)}` : null,
    };
  }).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
  const points = stocks.flatMap((s): ValuePoint[] => {
    const roic = num(record(s.roic).roic);
    return roic == null ? [] : [{ symbol: String(s.symbol), name: str(s.name) || String(s.symbol), pe: metric(s, 'pe_ttm'), pb: metric(s, 'pb'), roic, passed: finalSet.has(String(s.symbol)) }];
  });
  const funnel = (Array.isArray(run.funnel) ? run.funnel.map(record) : []).map((f) => ({ title: str(f.title) || str(f.step) || '', entered: num(f.entered) ?? 0, passed: num(f.passed) ?? 0 }));
  return {
    asOf: str(run.as_of), generatedAt: str(run.generated_at), scope: str(run.scope), snapshotDate: str(record(run.snapshot).as_of),
    demo: run.mode === 'demo', universeSize: num(run.universe_size), funnel, finalists, points, dashboardUrl: base,
  };
}

export async function readValueSignals(workspaceRoot: string, env = process.env.HUB_AVR_DIR): Promise<ValueSignals> {
  const dir = locate(workspaceRoot, env);
  let base: string;
  try { base = await realpath(dir); } catch { return empty(false, null, dir); }
  let port: number | null = null;
  try {
    const settings = await readFile(path.join(base, 'config', 'settings.yaml'), 'utf8');
    const m = settings.match(/^server:[\s\S]*?^\s+port:\s*(\d+)/m);
    port = m ? Number(m[1]) : null;
  } catch { /* 没有配置就不给看板链接 */ }
  try {
    const file = await realpath(path.join(base, 'data', 'out', 'run.json'));
    if (!file.startsWith(base + path.sep)) throw new Error('结果文件不在项目内');
    return { installed: true, error: null, dir: base, ...normalizeRun(JSON.parse(await readFile(file, 'utf8')), port) };
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    return empty(true, missing ? '价值回归已安装，但还没有结果。在它的文件夹里运行 ./avr.sh snapshot 或 ./avr.sh run。' : '价值回归的结果文件读不了，请在它的文件夹里重新运行 ./avr.sh run。', base);
  }
}
