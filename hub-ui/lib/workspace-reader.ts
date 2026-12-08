import { readdir, readFile, stat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { readHypothesis, type HypothesisInfo } from './links.ts';

export type WorkspaceItem = {
  kind: 'research' | 'hypothesis' | 'evidence' | 'wiki' | 'daily-watch' | 'podcast' | 'ai-signal' | 'trade-review';
  title: string;
  path: string;
  absolutePath: string;
  status: string;
  summary: string;
  updatedAt: string;
};

export type WorkspaceSnapshot = {
  generatedAt: string;
  rootName: string;
  rootPath: string;
  mode: {
    coreReady: boolean;
    coreChecks: number;
    coreChecksTotal: number;
    enhancedConfigured: boolean;
    obsidianVault: boolean;
    readingHubInstalled: boolean;
    demoMode: boolean;
  };
  handoff: { tasks: Array<{ id: string; title: string; status: string; rawPath: string | null }>; error: string | null };
  counts: Record<WorkspaceItem['kind'], number>;
  latest: WorkspaceItem[];
  /** 每条假设的编号、当前确定性（只认文件顶部）、最近一次确定性变化和关联股票。 */
  hypotheses: HypothesisInfo[];
  queue: Array<{ id: string; type: string; object: string; action: string; status: string }>;
  active: Array<{ date: string; title: string; status: string; detail: string }>;
  dataSources: Array<{ name: string; status: 'ready' | 'optional' | 'unconfigured'; note: string }>;
  portfolio: {
    holdingCount: number;
    tradeCount: number;
    reviewCount: number;
    holdings: Array<Record<string, string>>;
    trades: Array<Record<string, string>>;
    reviewTargets: Array<{
      ticker: string;
      name: string;
      tradeCount: number;
      dateFrom: string;
      dateTo: string;
      hypothesisIds: string[];
    }>;
  };
};

const CONTENT_DIRS: Array<{ kind: WorkspaceItem['kind']; relative: string }> = [
  { kind: 'research', relative: 'output/research' },
  { kind: 'hypothesis', relative: 'hypothesis' },
  { kind: 'evidence', relative: 'evidence' },
  { kind: 'wiki', relative: 'wiki' },
  { kind: 'daily-watch', relative: 'output/daily-watch' },
  { kind: 'podcast', relative: 'output/pod2wiki' },
  { kind: 'ai-signal', relative: 'output/ai-signal' },
  { kind: 'trade-review', relative: 'portfolio/journal' },
];

const CORE_FILES = [
  'AGENTS.md',
  'workspace/workspace-config.md',
  'workspace/meta/active-context.md',
  'workspace/review-queue.md',
  'wiki/_schema.md',
  'system/scripts/check_workspace.py',
];

async function exists(target: string) {
  try { await stat(target); return true; } catch { return false; }
}

async function collectMarkdownFiles(directory: string): Promise<string[]> {
  if (!(await exists(directory))) return [];
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectMarkdownFiles(target);
    if (!entry.isFile() || !entry.name.endsWith('.md')) return [];
    if (entry.name === 'README.md' || entry.name.startsWith('_')) return [];
    if (path.basename(directory) === 'wiki' && ['false-beliefs.md', 'rules.md'].includes(entry.name)) return [];
    return [target];
  }));
  return nested.flat();
}

function parseFrontmatter(source: string) {
  const fields: Record<string, string> = {};
  if (!source.startsWith('---\n')) return fields;
  const end = source.indexOf('\n---', 4);
  if (end < 0) return fields;
  for (const line of source.slice(4, end).split('\n')) {
    const match = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!match) continue;
    fields[match[1]] = match[2].replace(/^['"]|['"]$/g, '').trim();
  }
  return fields;
}

function firstHeading(source: string) {
  return source.match(/^#\s+(.+)$/m)?.[1]?.trim() || '';
}

function firstUsefulParagraph(source: string) {
  const body = source.startsWith('---\n') ? source.replace(/^---\n[\s\S]*?\n---\n?/, '') : source;
  return (body.split(/\n\s*\n/)
    .map((part) => part.replace(/^#+\s+.*$/gm, '').replace(/<!--[\s\S]*?-->/g, '').trim())
    .find((part) => part && !part.startsWith('|') && !part.startsWith('```')) || '').slice(0, 140);
}

async function readItem(workspaceRoot: string, filePath: string, kind: WorkspaceItem['kind']): Promise<WorkspaceItem> {
  const [source, info] = await Promise.all([readFile(filePath, 'utf8'), stat(filePath)]);
  const fields = parseFrontmatter(source);
  return {
    kind,
    title: fields.title || firstHeading(source) || path.basename(filePath, '.md'),
    path: path.relative(workspaceRoot, filePath).split(path.sep).join('/'),
    absolutePath: filePath,
    status: fields.summary_status === 'pending_agent' ? '待 Agent 整理' : fields.summary_status === 'completed_agent' ? 'Agent 已整理' : fields.status || fields.review_status || '未标注',
    summary: fields.summary || firstUsefulParagraph(source),
    updatedAt: info.mtime.toISOString(),
  };
}

async function parseReviewQueue(workspaceRoot: string) {
  const queuePath = path.join(workspaceRoot, 'workspace/review-queue.md');
  if (!(await exists(queuePath))) return [];
  const source = await readFile(queuePath, 'utf8');
  return source.split('\n')
    .filter((line) => /^\|\s*[^-\s][^|]*\|/.test(line))
    .map((line) => line.split('|').slice(1, -1).map((part) => part.trim()))
    .filter((cells) => cells.length >= 7 && cells[0] !== 'ID' && cells[6] === 'pending')
    .map((cells) => ({ id: cells[0], type: cells[1], object: cells[2], action: cells[3], status: cells[6] }));
}

async function parseActiveContext(workspaceRoot: string) {
  const activePath = path.join(workspaceRoot, 'workspace/meta/active-context.md');
  if (!(await exists(activePath))) return [];
  const source = await readFile(activePath, 'utf8');
  return source.split('\n')
    .map((line) => line.match(/^- \*\*(\d{4}-\d{2}-\d{2})：(.+?)（(.+?)）\*\*\s*->\s*(.+)$/))
    .filter((match): match is RegExpMatchArray => Boolean(match) && match?.[1] !== 'YYYY-MM-DD')
    .map((match) => ({ date: match[1], title: match[2], status: match[3], detail: match[4] }))
    .slice(-6).reverse();
}

async function configuredKeys(workspaceRoot: string) {
  const configDir = path.join(workspaceRoot, 'config');
  if (!(await exists(configDir))) return new Set<string>();
  const entries = await readdir(configDir, { withFileTypes: true });
  const found = new Set<string>();
  for (const entry of entries.filter((item) => item.isFile() && item.name.endsWith('.env'))) {
    const source = await readFile(path.join(configDir, entry.name), 'utf8');
    for (const line of source.split('\n')) {
      const match = line.match(/^([A-Z][A-Z0-9_]*)=(.+)$/);
      if (!match) continue;
      const value = match[2].trim();
      if (!value || /^(your_|replace|changeme|xxx)/i.test(value)) continue;
      found.add(match[1]);
    }
  }
  return found;
}

function parseCsvLine(line: string) {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') { current += '"'; index += 1; }
      else quoted = !quoted;
    } else if (character === ',' && !quoted) {
      cells.push(current.trim());
      current = '';
    } else current += character;
  }
  cells.push(current.trim());
  return cells;
}

async function readCsvRows(filePath: string) {
  if (!(await exists(filePath))) return [];
  const source = (await readFile(filePath, 'utf8')).replace(/^\uFEFF/, '');
  const lines = source.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return Object.fromEntries(headers.map((header, index) => [header, values[index] || '']));
  });
}

function csvValue(row: Record<string, string>, keys: string[]) {
  const normalized = Object.fromEntries(Object.entries(row).map(([key, value]) => [key.toLowerCase(), value]));
  return keys.map((key) => normalized[key]).find(Boolean) || '';
}

function buildReviewTargets(trades: Array<Record<string, string>>, holdings: Array<Record<string, string>>) {
  const grouped = new Map<string, Array<Record<string, string>>>();
  for (const trade of trades) {
    const ticker = csvValue(trade, ['ticker', 'symbol']).toUpperCase();
    if (!ticker) continue;
    grouped.set(ticker, [...(grouped.get(ticker) || []), trade]);
  }
  return [...grouped.entries()].map(([ticker, rows]) => {
    const dates = rows.map((row) => csvValue(row, ['date', 'time', 'created_at'])).filter(Boolean).sort();
    const holding = holdings.find((row) => csvValue(row, ['ticker', 'symbol']).toUpperCase() === ticker);
    const hypothesisIds = new Set<string>();
    for (const row of rows) {
      for (const match of csvValue(row, ['reasoning', 'reason', 'thesis']).matchAll(/\bH\d[A-Z0-9_-]*\b/gi)) {
        hypothesisIds.add(match[0].toUpperCase());
      }
    }
    for (const id of csvValue(holding || {}, ['hypothesis_id', 'hypothesis', 'linked_hypothesis']).split(/[;,\s]+/)) {
      if (/^H\d[A-Z0-9_-]*$/i.test(id)) hypothesisIds.add(id.toUpperCase());
    }
    return {
      ticker,
      name: csvValue(holding || {}, ['name']) || ticker,
      tradeCount: rows.length,
      dateFrom: dates[0] || '未知',
      dateTo: dates.at(-1) || '未知',
      hypothesisIds: [...hypothesisIds],
    };
  }).sort((left, right) => right.dateTo.localeCompare(left.dateTo));
}

export async function readWorkspace(workspaceRoot: string): Promise<WorkspaceSnapshot> {
  const coreResults = await Promise.all(CORE_FILES.map((relative) => exists(path.join(workspaceRoot, relative))));
  const keys = await configuredKeys(workspaceRoot);
  const grouped = await Promise.all(CONTENT_DIRS.map(async ({ kind, relative }) => {
    const discovered = await collectMarkdownFiles(path.join(workspaceRoot, relative));
    const files = kind === 'research'
      ? discovered.filter((file) => !file.includes(`${path.sep}preflight${path.sep}`))
      : discovered;
    return { kind, items: await Promise.all(files.map((file) => readItem(workspaceRoot, file, kind))) };
  }));
  const hypothesisItems = grouped.find((group) => group.kind === 'hypothesis')?.items || [];
  const hypotheses = await Promise.all(hypothesisItems.map(async (item) => readHypothesis(await readFile(item.absolutePath, 'utf8'), item.path, item.title)));
  const allItems = grouped.flatMap((group) => group.items);
  const counts = Object.fromEntries(grouped.map((group) => [group.kind, group.items.length])) as WorkspaceSnapshot['counts'];
  const hasAnyEnhanced = ['TUSHARE_TOKEN', 'FMP_API_KEY', 'FINNHUB_API_KEY', 'EOD_API_KEY', 'LLM_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY'].some((key) => keys.has(key));
  const holdings = await readCsvRows(path.join(workspaceRoot, 'portfolio/holdings.csv'));
  const trades = await readCsvRows(path.join(workspaceRoot, 'portfolio/trades.csv'));
  const reviewCount = grouped.find((group) => group.kind === 'trade-review')?.items.length || 0;

  return {
    generatedAt: new Date().toISOString(),
    rootName: path.basename(workspaceRoot),
    rootPath: workspaceRoot,
    mode: {
      coreReady: coreResults.every(Boolean),
      coreChecks: coreResults.filter(Boolean).length,
      coreChecksTotal: coreResults.length,
      enhancedConfigured: hasAnyEnhanced,
      obsidianVault: await exists(path.join(workspaceRoot, '.obsidian')),
      readingHubInstalled: (await exists(path.join(workspaceRoot, 'reading-hub.md'))) && (await exists(path.join(workspaceRoot, 'reading-hub.base'))),
      demoMode: await exists(path.join(workspaceRoot, '.hub-demo')),
    },
    handoff: await readHandoff(workspaceRoot),
    counts,
    latest: allItems.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
    hypotheses,
    queue: await parseReviewQueue(workspaceRoot),
    active: await parseActiveContext(workspaceRoot),
    dataSources: [
      { name: 'Nasdaq', status: 'optional', note: '美股基础行情 · 无 Key · 本页未测试连接' },
      { name: '东方财富', status: 'optional', note: 'A 股、港股最新价 · 无 Key · 本页未测试连接' },
      { name: 'Tushare', status: keys.has('TUSHARE_TOKEN') ? 'ready' : 'unconfigured', note: 'A 股日线' },
      { name: 'FMP', status: keys.has('FMP_API_KEY') ? 'ready' : 'unconfigured', note: '美股与财务数据' },
      { name: 'yfinance', status: keys.has('ENABLE_YFINANCE') ? 'ready' : 'optional', note: '个人研究备用' },
      { name: 'Podcast LLM', status: ['LLM_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY'].some((key) => keys.has(key)) ? 'ready' : 'unconfigured', note: '仅后台摘要需要 Key；交互整理可交给当前 Agent' },
    ],
    portfolio: {
      holdingCount: holdings.length,
      tradeCount: trades.length,
      reviewCount,
      holdings: holdings.slice(-30).reverse(),
      trades: trades.slice(-30).reverse(),
      reviewTargets: buildReviewTargets(trades, holdings),
    },
  };
}

async function readHandoff(root: string): Promise<WorkspaceSnapshot['handoff']> {
  const queueFile = path.join(root, 'output/pod2wiki/agent-handoff.json');
  try {
    const base = await realpath(root);
    const resolved = await realpath(queueFile);
    if (!resolved.startsWith(base + path.sep)) throw new Error('队列路径不在工作区内');
    const queue = JSON.parse(await readFile(resolved, 'utf8'));
    if (!queue.tasks || typeof queue.tasks !== 'object' || Array.isArray(queue.tasks)) throw new Error('队列格式无效');
    const tasks = Object.entries(queue.tasks).map(([id, value]) => {
      const item = value as Record<string, unknown>;
      if (!item || typeof item !== 'object' || typeof item.title !== 'string' || typeof item.status !== 'string') throw new Error('队列任务格式无效');
      const relativeRaw = typeof item.raw_path === 'string' ? path.relative(root, path.resolve(root, item.raw_path)) : '';
      const raw = relativeRaw ? path.resolve(base, relativeRaw) : '';
      return { id, title: item.title, status: item.status, rawPath: raw.startsWith(base + path.sep) ? path.relative(base, raw) : null };
    });
    return { tasks, error: null };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { tasks: [], error: null };
    return { tasks: [], error: error instanceof Error ? error.message : '无法读取待处理队列' };
  }
}
