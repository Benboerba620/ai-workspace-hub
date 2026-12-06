import { normalizeMarket, type MarketSnapshot } from './market-reader.ts';
type JsonRecord = Record<string, unknown>;

export type CockpitDocument = {
  group: string;
  title: string;
  path: string;
  date: string | null;
};

export type CockpitPosition = {
  ticker: string;
  name: string;
  hypothesisId: string | null;
  weightPct: number | null;
  pnlPct: number | null;
  stopDistancePct: number | null;
  notePath: string | null;
};

export type CockpitTodo = {
  key: string;
  level: string;
  ticker: string | null;
  name: string | null;
  type: string;
  message: string;
  agingDays: number | null;
};

export type CockpitSummary = {
  connected: boolean;
  checkedAt: string;
  baseUrl: string;
  error?: string;
  health?: {
    pid: number | null;
    uptimeSeconds: number | null;
    sources: Array<{ name: string; updatedAt: string | null; ageHours: number | null; stale: boolean }>;
    staleSources: number;
  };
  counts?: {
    positions: number;
    watchlist: number;
    todos: number;
    hypotheses: number;
    integrityIssues: number;
    documents: number;
    research: number;
    podcasts: number;
  };
  portfolio?: {
    navCny: number | null;
    cashPct: number | null;
    monthlyPct: number | null;
    haltStatus: string | null;
    haltReason: string | null;
    openCount: number;
    positions: CockpitPosition[];
  };
  daily?: {
    date: string | null;
    isToday: boolean;
    path: string | null;
    title: string | null;
    signalStatus: string | null;
    signalStale: boolean;
    signalAgeHours: number | null;
    recentCount: number;
  };
  groups?: Record<string, number>;
  recentDocuments?: CockpitDocument[];
  todos?: CockpitTodo[];
  privacy?: string;
};

const DEFAULT_COCKPIT_URL = 'http://127.0.0.1:7788';

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {};
}

function asArray(value: unknown) {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function validatedBaseUrl(source: string) {
  const url = new URL(source);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error('Cockpit 只允许连接本机 HTTP 服务');
  }
  url.pathname = '';
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

async function getJson(baseUrl: string, endpoint: string) {
  const response = await fetch(`${baseUrl}${endpoint}`, {
    method: 'GET',
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Cockpit ${endpoint} 返回 ${response.status}`);
  return await response.json() as unknown;
}

function groupCounts(library: JsonRecord): Record<string, number> {
  return Object.fromEntries(asArray(library.groups).map((entry) => {
    const row = asRecord(entry);
    return [asString(row.group) || '未分类', asNumber(row.n) || 0];
  }));
}

function recentDocuments(library: JsonRecord) {
  const sections = { ...asRecord(library.briefs), ...asRecord(library.recent) };
  const documents: CockpitDocument[] = [];
  for (const [group, rows] of Object.entries(sections)) {
    for (const entry of asArray(rows)) {
      const row = asRecord(entry);
      const path = asString(row.path);
      if (!path) continue;
      documents.push({
        group,
        title: asString(row.title) || path.split('/').at(-1)?.replace(/\.md$/i, '') || path,
        path,
        date: asString(row.date),
      });
    }
  }
  return documents.sort((left, right) => (right.date || '').localeCompare(left.date || '')).slice(0, 18);
}

export async function readCockpitSummary(source = process.env.HUB_COCKPIT_URL || DEFAULT_COCKPIT_URL): Promise<CockpitSummary> {
  let baseUrl = source;
  try {
    baseUrl = validatedBaseUrl(source);
    const [healthValue, stateValue, dailyValue, libraryValue] = await Promise.all([
      getJson(baseUrl, '/health'),
      getJson(baseUrl, '/api/state'),
      getJson(baseUrl, '/api/daily'),
      getJson(baseUrl, '/api/library?mode=recent&per=3'),
    ]);
    const health = asRecord(healthValue);
    const state = asRecord(stateValue);
    const daily = asRecord(dailyValue);
    const library = asRecord(libraryValue);
    const portfolio = asRecord(state.portfolio);
    const halt = asRecord(portfolio.halt);
    const report = asRecord(daily.report);
    const reportSummary = asRecord(report.summary);
    const signal = asRecord(daily.ai_signal);
    const groups = groupCounts(library);
    const sourceRows = Object.entries(asRecord(health.sources)).map(([name, value]) => {
      const row = asRecord(value);
      const ageHours = asNumber(row.age_h);
      return { name, updatedAt: asString(row.mtime), ageHours, stale: ageHours !== null && ageHours > 24 };
    });
    const positions = asArray(state.positions).map((value): CockpitPosition => {
      const row = asRecord(value);
      return {
        ticker: asString(row.ticker) || '未知',
        name: asString(row.name) || asString(row.ticker) || '未知',
        hypothesisId: asString(row.h_primary),
        weightPct: asNumber(row.wt_pct),
        pnlPct: asNumber(row.pnl_pct),
        stopDistancePct: asNumber(row.distance_pct),
        notePath: asString(row.note_path),
      };
    });
    const todos = asArray(state.todos).filter((value) => asRecord(value).done !== true).map((value): CockpitTodo => {
      const row = asRecord(value);
      return {
        key: asString(row.key) || 'unknown',
        level: asString(row.level) || 'info',
        ticker: asString(row.ticker),
        name: asString(row.name),
        type: asString(row.type) || '待办',
        message: asString(row.message) || '没有补充说明',
        agingDays: asNumber(row.aging_days),
      };
    });
    const integrityIssues = Object.values(asRecord(state.integrity)).reduce<number>((total, value) => total + asArray(value).length, 0);
    const documents = recentDocuments(library);
    const researchCount = (groups['研究项目'] || 0) + (groups['探索与结论'] || 0) + (groups['我自己写的'] || 0);
    const podcastCount = (groups['播客精读'] || 0) + (groups['播客情报'] || 0) + (groups['播客手记'] || 0);

    return {
      connected: true,
      checkedAt: new Date().toISOString(),
      baseUrl,
      health: {
        pid: asNumber(health.pid),
        uptimeSeconds: asNumber(health.uptime_s),
        sources: sourceRows,
        staleSources: sourceRows.filter((row) => row.stale).length,
      },
      counts: {
        positions: positions.length,
        watchlist: asArray(state.watchlist).length,
        todos: todos.length,
        hypotheses: asArray(state.lanes).length,
        integrityIssues,
        documents: Object.values(groups).reduce((total, value) => total + value, 0),
        research: researchCount,
        podcasts: podcastCount,
      },
      portfolio: {
        navCny: asNumber(portfolio.nav_cny),
        cashPct: asNumber(portfolio.cash_pct),
        monthlyPct: asNumber(portfolio.monthly_pct),
        haltStatus: asString(halt.status),
        haltReason: asString(halt.reason),
        openCount: asNumber(portfolio.open_count) || positions.length,
        positions,
      },
      daily: {
        date: asString(report.date),
        isToday: report.is_today === true,
        path: asString(report.path),
        title: asString(reportSummary.title),
        signalStatus: asString(signal.status),
        signalStale: signal.stale === true,
        signalAgeHours: asNumber(signal.stale_hours),
        recentCount: asArray(daily.recent).length,
      },
      groups,
      recentDocuments: documents,
      todos: todos.slice(0, 12),
      privacy: '仅调用 Cockpit 的只读 GET 接口；不读取密钥，不调用标记、派活、合并或刷新写接口。',
    };
  } catch (error) {
    return {
      connected: false,
      checkedAt: new Date().toISOString(),
      baseUrl,
      error: error instanceof Error ? error.message : 'Cockpit 暂不可用',
    };
  }
}

export async function readCockpitFile(relativePath: string, source = process.env.HUB_COCKPIT_URL || DEFAULT_COCKPIT_URL) {
  if (!relativePath || relativePath.length > 500 || pathIsUnsafe(relativePath) || !relativePath.toLowerCase().endsWith('.md')) {
    throw new Error('不允许读取该路径');
  }
  const baseUrl = validatedBaseUrl(source);
  const result = asRecord(await getJson(baseUrl, `/api/read?path=${encodeURIComponent(relativePath)}`));
  if (result.ok !== true || typeof result.content !== 'string') throw new Error('Cockpit 没有返回可读文档');
  return {
    path: relativePath,
    title: asString(result.title) || relativePath.split('/').at(-1) || relativePath,
    content: result.content.slice(0, 1_000_000),
  };
}

function pathIsUnsafe(relativePath: string) {
  return relativePath.startsWith('/') || relativePath.includes('\0') || relativePath.split(/[\\/]/).some((part) => part === '..');
}

export async function readCockpitMarket(source: string): Promise<MarketSnapshot> {
  try { return normalizeMarket(await getJson(validatedBaseUrl(source), '/api/board')); }
  catch { return { rows: [], benchmarks: [], generatedAt: null, error: '无法读取 Cockpit 盘面，未切换到演示行情' }; }
}
export async function readCockpitLibrary(source: string, query: string) {
  const data = asRecord(await getJson(validatedBaseUrl(source), `/api/library?limit=2000&q=${encodeURIComponent(query)}`));
  return { total: asNumber(data.total) || 0, docs: asArray(data.docs).map((value) => {
    const row = asRecord(value);
    return { title: asString(row.title) || '未命名', path: asString(row.path) || '', group: asString(row.group) || '材料', date: asString(row.date), status: '' };
  }) };
}

export async function readCockpitRelated(source: string, ticker: string) {
  const data = asRecord(await getJson(validatedBaseUrl(source), `/api/docs?key=${encodeURIComponent(ticker)}`));
  const docs = asArray(data.docs).map((value) => {
    const row = asRecord(value);
    return { title: asString(row.title) || '未命名', path: asString(row.path) || '', group: asString(row.group) || '材料', date: asString(row.date), tier: row.tier === 'core' ? 'core' : 'mention', basis: row.tier === 'core' ? '驾驶舱索引：标题、路径或明确关联' : '驾驶舱索引：正文提及' };
  });
  return { docs, total: docs.length, skipped: 0, note: '沿用现有驾驶舱资料索引；关联不代表支持判断，也不是涨跌原因。' };
}
