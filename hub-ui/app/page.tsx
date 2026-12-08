import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ReaderImage } from '@/components/reader-image';
import { localReference } from '@/lib/document-links';
import type { WorkspaceSnapshot } from '@/lib/workspace-reader';
import type { CockpitSummary } from '@/lib/cockpit-client';
import type { MarketRow, MarketSnapshot } from '@/lib/market-reader';
import type { ValueSignals, ValueStock } from '@/lib/value-reversion';
import { tickerKey } from '@/lib/ticker';
import type { HypothesisInfo } from '@/lib/links';

// 页面结构和视觉：Gemini（Antigravity）2026-12-06 设计稿；数据读取沿用原有只读接口。
type View = 'overview' | 'signals' | 'market' | 'reading' | 'settings';
type Doc = { title: string; path: string; group: string; date: string | null; status?: string; basis?: string; tier?: string };
type Library = { total: number; docs: Doc[] };
type Related = { docs: Doc[]; total: number; note: string; skipped: number; hypotheses?: HypothesisInfo[] };

const ICONS: Record<View, ReactElement> = {
  overview: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20h14V9.5" /></svg>,
  signals: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="M12 3v3" /><path d="M12 18v3" /></svg>,
  market: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8" /><path d="M17 7h4v4" /></svg>,
  reading: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22z" /><path d="M8 7h8" /><path d="M8 11h6" /></svg>,
  settings: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></svg>,
};
const NAV: Array<{ id: View; title: string }> = [
  { id: 'overview', title: '总览' }, { id: 'signals', title: '信号' }, { id: 'market', title: '市场' }, { id: 'reading', title: '阅读' }, { id: 'settings', title: '设置' },
];
const GUIDE_LINES = [
  '研究一家公司，同时帮我建立第一版研究偏好。公司是：____；我现在关注它是因为：____。',
  '帮我改股票池：删掉____，加上____。',
  '生成今天的行情日报。',
  '生成今天的 AI 一线日报。',
  '把 inbox 里的新材料整理进 wiki。',
  '看看现在该做什么。',
];
const LABELS: Record<string, string> = { '一手资料': '来源材料', research: '研究', hypothesis: '假设', evidence: '证据', wiki: '知识库', 'daily-watch': '日报', podcast: '播客', 'ai-signal': 'AI 信号', 'trade-review': '复盘' };
const CAT_CLASS: Record<string, string> = { research: 'cat-research', hypothesis: 'cat-thesis', evidence: 'cat-evidence', wiki: 'cat-wiki', 'daily-watch': 'cat-daily', podcast: 'cat-podcast', 'ai-signal': 'cat-podcast' };
const pct = (value: number | null | undefined, digits = 2) => value == null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`;
const num = (value: number | null | undefined, digits = 2) => value == null ? '—' : value.toLocaleString('zh-CN', { maximumFractionDigits: digits });
const date = (value: string | null | undefined) => value ? value.replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : '日期未提供';
const pctl = (value: number | null | undefined) => value == null ? '—' : `${value < 10 ? value.toFixed(1) : value.toFixed(0)}%`;
const tone = (value: number | null | undefined) => value == null || value === 0 ? '' : value > 0 ? 'up' : 'down';
// 假设的确定性：当前值只认假设文件顶部；变化取自正文「确定性变化日志」最后两行。下调要醒目
const Certainty = ({ h }: { h: HypothesisInfo }) => <span className="cert">
  <span className="num">{h.certainty == null ? '确定性未填' : `确定性 ${h.certainty}%`}</span>
  {h.change && <span className={h.change.to < h.change.from ? 'cert-down num' : 'cert-up num'} title={`确定性变化日志 ${h.change.date}`}>{h.change.to < h.change.from ? '↓ 下调' : '↑ 上调'} {h.change.from}→{h.change.to}% · {h.change.date}</span>}
</span>;
const researchPrompt = (s: ValueStock, asOf: string | null | undefined) =>
  `按 system/skills/research.md 研究 ${s.name}（${s.symbol}）。线索：价值回归 ${asOf || ''} 筛选结果第 ${s.rank ?? '—'} 名，估值分位 ${pctl(s.percentile)}，ROIC ${s.roic == null ? '—' : `${s.roic.toFixed(1)}%`}，行业 ${s.industry || '未知'}。研究文件顶部 linked_entities 写 ${s.symbol}，这样 Hub 看板能把它挂到这家公司下。`;

async function get<T>(route: string): Promise<T> {
  const response = await fetch(route, { cache: 'no-store' });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || '读取失败');
  return value as T;
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="muted">暂无走势</span>;
  const w = 74, h = 22, pad = 2;
  const min = Math.min(...values), span = Math.max(...values) - min || 1;
  const points = values.map((v, i) => `${(pad + i / (values.length - 1) * (w - pad * 2)).toFixed(1)},${(h - pad - (v - min) / span * (h - pad * 2)).toFixed(1)}`).join(' ');
  const up = values[values.length - 1] >= values[0];
  return <svg className="spark" viewBox={`0 0 ${w} ${h}`} aria-label={`${values.length} 个历史价格点`}><polyline fill="none" stroke={up ? 'var(--up)' : 'var(--down)'} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" points={points} /></svg>;
}

function Scatter({ data }: { data: ValueSignals }) {
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const pts = data.points.filter((p) => p.pe != null && p.pe > 0) as Array<{ symbol: string; name: string; pe: number; roic: number; passed: boolean }>;
  if (pts.length < 3) return <p className="muted">有 PE 和 ROIC 的股票太少，画不了图。</p>;
  const W = 460, H = 236, pad = { top: 26, right: 16, bottom: 32, left: 40 };
  const pw = W - pad.left - pad.right, ph = H - pad.top - pad.bottom;
  const peMin = 3, peMax = 80;
  const roics = pts.map((p) => p.roic);
  const rMin = Math.min(0, Math.floor(Math.min(...roics) / 10) * 10), rMax = Math.max(20, Math.ceil(Math.max(...roics) / 10) * 10);
  const clampPe = (v: number) => Math.min(peMax, Math.max(peMin, v));
  const x = (pe: number) => pad.left + (Math.log10(clampPe(pe)) - Math.log10(peMin)) / (Math.log10(peMax) - Math.log10(peMin)) * pw;
  const y = (r: number) => pad.top + ph - (Math.min(rMax, Math.max(rMin, r)) - rMin) / (rMax - rMin) * ph;
  const median = (vals: number[]) => { const s = [...vals].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const splitPe = median(pts.map((p) => p.pe)), splitRoic = median(roics);
  const yTicks = Array.from({ length: Math.round((rMax - rMin) / 10) + 1 }, (_, i) => rMin + i * 10);
  return <div className="chart-box" onMouseLeave={() => setTip(null)}>
    <svg className="scatter-svg" viewBox={`0 0 ${W} ${H}`}><title>{`PE 和 ROIC 散点图，${pts.length} 只股票，其中 ${pts.filter((p) => p.passed).length} 只通过筛选`}</title>
      {yTicks.map((t) => <g key={`y${t}`}><line x1={pad.left} y1={y(t)} x2={W - pad.right} y2={y(t)} stroke="var(--gridline)" /><text x={pad.left - 7} y={y(t) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--muted)">{t}%</text></g>)}
      {[5, 10, 20, 40].map((t) => <g key={`x${t}`}><line x1={x(t)} y1={pad.top} x2={x(t)} y2={H - pad.bottom} stroke="var(--gridline)" /><text x={x(t)} y={H - pad.bottom + 15} textAnchor="middle" fontSize="10.5" fill="var(--muted)">{t}x</text></g>)}
      <line x1={x(splitPe)} y1={pad.top} x2={x(splitPe)} y2={H - pad.bottom} stroke="var(--border)" strokeWidth="1.2" strokeDasharray="4 3" />
      <line x1={pad.left} y1={y(splitRoic)} x2={W - pad.right} y2={y(splitRoic)} stroke="var(--border)" strokeWidth="1.2" strokeDasharray="4 3" />
      <text x={pad.left} y={14} fontSize="11" fontWeight="600" fill="var(--cat-1)">↖ 便宜且优质</text>
      <text x={W - pad.right} y={14} textAnchor="end" fontSize="11" fill="var(--muted)">优质但偏贵 ↗</text>
      <text x={W - pad.right} y={H - 3} textAnchor="end" fontSize="10.5" fill="var(--muted)">PE（对数刻度）· 分界线取中位数</text>
      {pts.filter((p) => !p.passed).map((p) => <circle key={p.symbol} cx={x(p.pe)} cy={y(p.roic)} r="3" fill="var(--surface-1)" stroke="var(--muted)" strokeWidth="1" opacity="0.55" />)}
      {pts.filter((p) => p.passed).map((p) => <circle key={p.symbol} cx={x(p.pe)} cy={y(p.roic)} r="4.6" fill="var(--cat-1)" stroke="var(--surface-1)" strokeWidth="1.4" style={{ cursor: 'default' }}
        onMouseEnter={() => setTip({ x: x(p.pe) / W * 100, y: y(p.roic) / H * 100, text: `${p.name} · PE ${p.pe.toFixed(1)}x · ROIC ${p.roic.toFixed(1)}%` })} />)}
    </svg>
    {tip && <div className="scatter-tip show" style={{ left: `calc(${tip.x}% - 30px)`, top: `calc(${tip.y}% - 36px)` }}>{tip.text}</div>}
  </div>;
}

export default function HomePage() {
  const [view, setView] = useState<View>(() => (NAV.find((n) => `#/${n.id}` === location.hash)?.id) || 'overview');
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [cockpit, setCockpit] = useState<CockpitSummary | null>(null);
  const [market, setMarket] = useState<MarketSnapshot | null>(null);
  const [signals, setSignals] = useState<ValueSignals | null>(null);
  const [library, setLibrary] = useState<Library>({ total: 0, docs: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [libraryError, setLibraryError] = useState('');
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  const [visibleCount, setVisibleCount] = useState(60);
  const [windowKey, setWindowKey] = useState('1D');
  const [marketTab, setMarketTab] = useState<'all' | 'holdings' | 'watch'>('all');
  const [tickerQuery, setTickerQuery] = useState('');
  const [showAllSignals, setShowAllSignals] = useState(false);
  const [workspaceInput, setWorkspaceInput] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [switching, setSwitching] = useState(false);
  const [selectedTicker, setSelectedTicker] = useState<{ ticker: string; name: string } | null>(null);
  const [related, setRelated] = useState<Related | null>(null);
  const [relatedError, setRelatedError] = useState('');
  const [reader, setReader] = useState<Doc | null>(null);
  const [content, setContent] = useState('');
  const [readerError, setReaderError] = useState('');
  const [reading, setReading] = useState(false);
  const [readerHistory, setReaderHistory] = useState<Array<{ doc: Doc; scroll: number }>>([]);
  const [readerFrom, setReaderFrom] = useState<string | null>(null);
  const readerBody = useRef<HTMLDivElement>(null);
  const relatedRequest = useRef(0);
  const libraryRequest = useRef(0);
  const readerRequest = useRef(0);
  const remote = Boolean(cockpit?.baseUrl);
  const demo = !remote && workspace?.mode.demoMode;

  const go = (next: View) => { setView(next); if (location.hash !== `#/${next}`) history.pushState(null, '', `#/${next}`); window.scrollTo({ top: 0 }); };
  useEffect(() => {
    // 地址栏里的 #/页面 和浏览器的后退键都能切页
    const onHash = () => { const next = NAV.find((n) => `#/${n.id}` === location.hash)?.id; if (next) setView(next); };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onHash);
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('popstate', onHash); };
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [w, c, m, s] = await Promise.all([
        get<WorkspaceSnapshot>('/api/workspace'), get<CockpitSummary>('/api/cockpit-summary'), get<MarketSnapshot>('/api/market'), get<ValueSignals>('/api/signals'),
      ]);
      setWorkspace(w); setCockpit(c); setMarket(m); setSignals(s); setError('');
    } catch { setError('本次读取失败，已显示的内容可能过期。请检查本地服务后刷新。'); }
    finally { setLoading(false); }
  }, []);
  const refreshLibrary = useCallback(async (keyword: string) => {
    const id = ++libraryRequest.current;
    try {
      const result = await get<Library>(`/api/library?q=${encodeURIComponent(keyword)}`);
      if (id === libraryRequest.current) { setLibrary(result); setLibraryError(''); setLibraryLoaded(true); }
    } catch {
      if (id === libraryRequest.current) { setLibrary({ total: 0, docs: [] }); setLibraryError('材料列表读取失败，请刷新重试。'); setLibraryLoaded(true); }
    }
  }, []);
  useEffect(() => {
    // oxlint-disable-next-line react/react-compiler -- load local snapshots
    void refresh();
    const timer = setInterval(() => void refresh(), 30000);
    return () => clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    const timer = setTimeout(() => void refreshLibrary(query), 200);
    const poll = setInterval(() => void refreshLibrary(query), 30000);
    return () => { clearTimeout(timer); clearInterval(poll); };
  }, [query, refreshLibrary]);

  // 持仓和关注：本地工作区读账本，连接驾驶舱时读驾驶舱持仓；用统一代码对上价值回归的股票
  const holdingKeys = useMemo(() => new Set((remote ? (cockpit?.portfolio?.positions || []).map((p) => p.ticker) : (workspace?.portfolio.holdings || []).map((p) => p.ticker || p.symbol || '')).filter(Boolean).map(tickerKey)), [remote, cockpit, workspace]);
  const watchKeys = useMemo(() => new Set((market?.rows || []).map((r) => tickerKey(r.ticker)).filter((k) => !holdingKeys.has(k))), [market, holdingKeys]);
  const statusOf = (key: string) => holdingKeys.has(key) ? 'hold' : watchKeys.has(key) ? 'watch' : null;
  const hypothesisById = useMemo(() => new Map((workspace?.hypotheses || []).map((h) => [h.id, h])), [workspace]);
  const [copied, setCopied] = useState('');
  const copyPrompt = async (s: ValueStock) => {
    try { await navigator.clipboard.writeText(researchPrompt(s, signals?.asOf)); setCopied(s.symbol); }
    catch { setCopied(`fail:${s.symbol}`); }
  };
  const hasExample = !demo && (workspace?.hypotheses || []).some((h) => h.id === 'H0');
  const copyLine = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(`line:${text}`); }
    catch { setCopied(`fail:line:${text}`); }
  };
  const holdingHyp = (value: string) => {
    const ids = value.split(/[;,\s]+/).filter(Boolean);
    if (!ids.length) return <span className="muted">—</span>;
    return <span className="hyp-cells">{ids.map((id) => { const h = hypothesisById.get(id.toUpperCase()); return <span key={id} className="hyp-cell"><span className="num">{id}</span>{h ? <Certainty h={h} /> : <span className="muted">没找到这条假设</span>}</span>; })}</span>;
  };
  const statusPill = (key: string) => { const s = statusOf(key); return s === 'hold' ? <span className="pill pill-hold">持仓里有</span> : s === 'watch' ? <span className="pill pill-watch">关注中</span> : null; };

  const openDoc = async (doc: Doc, restoreScroll = 0, hash = '') => {
    const id = ++readerRequest.current;
    setReader(doc); setContent(''); setReaderError(''); setReading(true);
    try {
      const result = await get<{ content: string }>(`${remote ? '/api/cockpit-file' : '/api/file'}?path=${encodeURIComponent(doc.path)}`);
      if (id === readerRequest.current) {
        setContent(result.content);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (id !== readerRequest.current || !readerBody.current) return;
          window.scrollTo({ top: restoreScroll });
          if (hash) {
            const wanted = hash.toLowerCase().replace(/\s+/g, '-');
            const heading = [...readerBody.current.querySelectorAll('h1,h2,h3,h4,h5,h6')].find((el) => el.textContent?.trim().toLowerCase().replace(/\s+/g, '-') === wanted);
            heading?.scrollIntoView({ block: 'start' });
          }
        }));
      }
    } catch { if (id === readerRequest.current) setReaderError('这篇材料暂时无法读取。'); }
    finally { if (id === readerRequest.current) setReading(false); }
  };
  const openRelated = async (stock: { ticker: string; name: string }) => {
    const id = ++relatedRequest.current;
    setSelectedTicker(stock); setRelated(null); setRelatedError(''); setReaderHistory([]);
    try {
      const result = await get<Related>(`/api/related?ticker=${encodeURIComponent(stock.ticker)}&name=${encodeURIComponent(stock.name)}`);
      if (id === relatedRequest.current) setRelated(result);
    } catch { if (id === relatedRequest.current) setRelatedError('关联材料读取失败，请关闭后重试。'); }
  };
  const closeRelated = () => { relatedRequest.current++; setSelectedTicker(null); };
  useEffect(() => {
    if (!selectedTicker) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { relatedRequest.current++; setSelectedTicker(null); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedTicker]);
  const followDocumentLink = (href: string) => {
    if (!reader) return;
    const target = localReference(reader.path, href);
    if (!target || !/\.md$/i.test(target.path)) return;
    setReaderHistory([...readerHistory, { doc: reader, scroll: window.scrollY }]);
    const indexed = library.docs.find((doc) => doc.path === target.path);
    void openDoc(indexed || { title: target.path.split('/').at(-1) || target.path, path: target.path, group: '材料', date: null }, 0, target.hash);
  };
  const backDocument = () => {
    const previous = readerHistory.at(-1);
    if (!previous) return;
    setReaderHistory(readerHistory.slice(0, -1));
    void openDoc(previous.doc, previous.scroll);
  };
  const switchWorkspace = async (useDemo = false) => {
    setSwitching(true); setSettingsError('');
    try {
      const response = await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: workspaceInput, demo: useDemo }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '连接失败');
      setReader(null); closeRelated(); setReaderHistory([]); setQuery(''); setGroup('all'); setLibrary({ total: 0, docs: [] });
      await Promise.all([refresh(), refreshLibrary('')]);
    } catch (reason) { setSettingsError(reason instanceof Error ? reason.message : '连接失败'); }
    finally { setSwitching(false); }
  };
  const allRefresh = () => { void refresh(); void refreshLibrary(query); };

  const rows = (market?.rows || [])
    .filter((row) => `${row.ticker} ${row.name}`.toLowerCase().includes(tickerQuery.toLowerCase()))
    .filter((row) => marketTab === 'all' || (marketTab === 'holdings') === holdingKeys.has(tickerKey(row.ticker)));
  const holdingRows = (market?.rows || []).filter((row) => holdingKeys.has(tickerKey(row.ticker)));
  const overviewRows = (holdingRows.length ? holdingRows : market?.rows || []).slice(0, 6);
  const docs = library.docs.filter((doc) => group === 'all' || doc.group === group);
  const groups = Array.from(new Set(library.docs.map((doc) => doc.group)));
  const marketDate = market?.generatedAt?.slice(0, 10) || null;

  const topRow = (title: string, tag?: string | null, extra?: ReactElement) => <div className="top-row">
    <div className="page-title-wrap"><h1 className="page-title">{title}</h1>{tag && <span className="date-tag num">{tag}</span>}</div>
    <div className="top-actions">
      {demo && <output className="demo-banner"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 8v5" /><path d="M12 16h.01" /></svg><span>演示模式：行情、持仓和材料均为虚构示例</span></output>}
      {remote && <output className={cockpit?.connected ? 'live-banner' : 'demo-banner'}><span>{cockpit?.connected ? '已连接现有驾驶舱 · 只读' : '驾驶舱连接失败，未用演示内容替代'}</span></output>}
      {extra}
      <button className="btn" type="button" onClick={allRefresh} disabled={loading}><svg className={loading ? 'spin' : ''} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg><span>刷新</span></button>
    </div>
  </div>;

  // 公司视图：假设只列顶部关联字段写了这只股票的；其余材料按类型分组，已在假设里列出的不重复
  const relHyps = related?.hypotheses;
  const relHypPaths = new Set((relHyps || []).map((h) => h.path));
  const relCore = (related?.docs || []).filter((d) => d.tier === 'core' && !relHypPaths.has(d.path));
  // 打开材料一律到「阅读」页里读；从股票的关联材料打开时，阅读页顶部写明从哪只股票进来
  const open = (doc: Doc, fromTicker = false) => { setReaderHistory([]); setReaderFrom(fromTicker ? selectedTicker?.name || null : null); closeRelated(); go('reading'); void openDoc(doc); };
  const closeReader = () => { readerRequest.current++; setReader(null); setReaderHistory([]); setReaderFrom(null); };
  const docList = (items: Doc[], empty: string) => <div className="doc-list">
    {items.map((doc) => <button key={doc.path} type="button" className="doc-row" onClick={() => open(doc)}>
      <span className="doc-main"><span className="doc-head"><span className={`pill ${CAT_CLASS[doc.group] || 'cat-wiki'}`}>{LABELS[doc.group] || doc.group}</span><span className="doc-title">{doc.title}</span></span>
        <span className="doc-excerpt">{doc.status === '待 Agent 整理' ? '原始材料 · 尚未整理' : doc.status || doc.path}</span></span>
      <span className="material-date num">{doc.date?.slice(0, 10) || '日期未知'}</span>
    </button>)}
    {!items.length && <div className="empty-line muted">{empty}</div>}
  </div>;
  const relSection = (title: string, items: Doc[], empty: string) => <div><h4 className="rel-group-title"><span>{title}</span><span className="num muted">{items.length} 条</span></h4>{relList(items, empty)}</div>;
  const relList = (items: Doc[], empty: string) => <div className="rel-list">
    {items.map((doc) => <button key={doc.path} type="button" className="rel-item" onClick={() => open(doc, true)}>
      <span className="rel-item-top"><span className={`pill ${CAT_CLASS[doc.group] || 'cat-wiki'}`}>{LABELS[doc.group] || doc.group}</span><span className="muted num">{doc.date?.slice(0, 10) || '日期未知'}</span></span>
      <span className="rel-item-title">{doc.title}</span>
      {doc.basis && <span className="rel-reason">匹配依据：{doc.basis}</span>}
    </button>)}
    {!items.length && <div className="empty-line muted">{empty}</div>}
  </div>;

  const marketTable = (items: MarketRow[], compact = false) => <div className="table-wrap"><table>
    <thead><tr><th>名称 / 代码</th><th className="th-r">现价</th><th className="th-r">{compact ? '今日涨跌' : `${windowKey} 涨跌`}</th>{!compact && <th>走势</th>}{!compact && <th className="th-r">距 MA20</th>}{!compact && <th className="th-r">距 MA60</th>}<th className="th-r">仓位</th>{compact ? <th className="th-r">走势</th> : <th className="th-r">日期 / 来源</th>}</tr></thead>
    <tbody>{items.map((row) => { const change = row.changes[compact ? '1D' : windowKey]; return <tr key={row.ticker} className={`market-row ${selectedTicker?.ticker === row.ticker ? 'selected' : ''}`} onClick={() => void openRelated(row)} title="查看关联材料">
      <td className="name-cell" aria-label={`${row.name} ${row.ticker}`}><div className="stock-cell"><span className="stock-name">{row.name}</span><span className="stock-code num">{row.ticker}</span></div></td>
      <td className="td-r num">{num(row.price)}</td>
      <td className={`td-r num ${tone(change)}`}>{pct(change)}</td>
      {!compact && <td><Spark values={row.spark} /></td>}
      {!compact && <td className="td-r num">{pct(row.ma20)}</td>}
      {!compact && <td className="td-r num">{pct(row.ma60)}</td>}
      <td className="td-r num">{row.weight == null ? '—' : `${row.weight.toFixed(1)}%`}</td>
      {compact ? <td className="td-r spark-col" aria-label="近期走势"><Spark values={row.spark} /></td> : <td className="td-r src-col" aria-label={`${row.asOf || "日期未知"} ${row.source || "来源未提供"}`}><span className="src-meta"><span className="num">{row.asOf || '日期未知'}</span><span>{row.source || '来源未提供'}</span></span></td>}
    </tr>; })}</tbody>
  </table>{!items.length && <div className="empty-line muted">{market?.error || (loading ? '正在读取行情…' : '暂无符合条件的行情记录')}</div>}</div>;

  const signalEmpty = (s: ValueSignals | null) => <div className="empty-box">
    <span className="empty-demo-badge">{!s?.installed ? '还没装价值回归' : '还没有筛选结果'}</span>
    <h3>{!s?.installed ? '还没有读到「价值回归」' : '价值回归已安装，但还没有结果'}</h3>
    <p className="empty-copy">页面不会用假数据顶替。{!s?.installed
      ? <>价值回归是独立项目 <a href="https://github.com/Benboerba620/visual-stock" target="_blank" rel="noopener noreferrer">visual-stock</a>，在 A 股和港股里找估值处于自己 10 年低位、现金流过关的公司。</>
      : s?.error}</p>
    <ol className="empty-steps">
      {!s?.installed && <li>对你的 AI 说：「按 INSTALL-FOR-AI.md 的 Step 6.5，把价值回归装进工作区」。它会装在 <code>tools/value-reversion/</code>，自带一份 350 只股票的数据快照。</li>}
      {!s?.installed && <li>已经在别处装过的，启动看板时设环境变量 <code>HUB_AVR_DIR</code> 指向它的文件夹。</li>}
      <li>装好后在它的文件夹里运行 <code>./avr.sh run</code> 更新数据（约 5 分钟），回到这里点「刷新」。</li>
    </ol>
  </div>;

  const signalTable = (items: ValueStock[]) => <div className="table-wrap"><table>
    <thead><tr><th>排名</th><th>名称 / 代码</th><th>市场</th><th className="th-r">综合分</th><th>估值分位</th><th className="th-r">PE</th><th className="th-r">PB</th><th className="th-r">ROIC</th><th>行业</th><th>状态</th><th className="th-r">操作</th></tr></thead>
    <tbody>{items.map((s) => <tr key={s.symbol} className="market-row" onClick={() => void openRelated({ ticker: s.symbol, name: s.name })} title="查看这家公司的持仓、假设和研究">
      <td className="num muted">{s.rank ?? '—'}</td>
      <td className="name-cell" aria-label={`${s.name} ${s.symbol}`}><div className="stock-cell"><span className="stock-name">{s.name}</span><span className="stock-code num">{s.symbol}</span></div></td>
      <td><span className={`pill ${s.market === 'HK' ? 'pill-mkt-hk' : 'pill-mkt-a'}`}>{s.market === 'HK' ? '港' : 'A'}</span></td>
      <td className="td-r num"><strong>{num(s.score, 1)}</strong></td>
      <td className="pct-col" aria-label={`估值分位 ${pctl(s.percentile)}`}><div className="pct-cell num"><div className="pct-track"><div className="pct-fill" style={{ width: `${Math.max(s.percentile ?? 0, 6)}%` }} /></div><span>{pctl(s.percentile)}</span></div></td>
      <td className="td-r num">{s.pe == null ? '—' : s.pe <= 0 ? '亏损' : s.pe.toFixed(1)}</td>
      <td className="td-r num">{num(s.pb)}</td>
      <td className="td-r num">{s.roic == null ? '—' : `${s.roic.toFixed(1)}%`}</td>
      <td className="industry-cell" title={s.industry}>{s.industry.split('/').at(-1) || '—'}</td>
      <td>{statusPill(s.key) || <span className="muted">—</span>}</td>
      <td className="td-r"><span className="op-cell"><button type="button" className="link-btn" onClick={(e) => { e.stopPropagation(); void copyPrompt(s); }} title="复制一段研究指令，粘贴给 AI 执行">{copied === s.symbol ? '已复制 ✓' : copied === `fail:${s.symbol}` ? '复制失败' : '研究这只'}</button>{s.url ? <a className="link-btn" href={s.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>看详情 ↗</a> : <span className="muted" title="演示数据没有对应的价值回归看板">—</span>}</span></td>
    </tr>)}</tbody>
  </table></div>;

  const funnel = signals?.funnel || [];
  const funnelRows = signals?.universeSize ? [{ title: '股票池', count: signals.universeSize }, ...funnel.map((f) => ({ title: f.title, count: f.passed }))] : [];
  const finalists = signals?.finalists || [];
  const hasSignals = Boolean(signals?.installed && !signals.error);

  return <div className="app-shell">
    <aside className="sidebar" aria-label="主导航">
      <div className="brand"><div className="brand-mark" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg></div>
        <div><div className="brand-name">AI Workspace Hub</div><div className="brand-sub">个人投研看板</div></div></div>
      <nav className="nav-list">{NAV.map((n) => <button key={n.id} type="button" className={`nav-btn ${view === n.id ? 'active' : ''}`} aria-current={view === n.id ? 'page' : undefined} onClick={() => go(n.id)}>{ICONS[n.id]}<span>{n.title}</span></button>)}</nav>
      <div className="sidebar-footer"><span className="readonly-dot">只读查看</span><span className="num">hub-ui 0.2</span></div>
    </aside>

    <main className="main">
      {error && <p className="alert-line" role="alert">{error}</p>}

      {view === 'overview' && <section className="page active">
        {topRow('总览', marketDate && `行情 ${marketDate}`)}
        {remote && cockpit?.portfolio && <div className="summary-strip">
          <div><span>总资产 · CNY</span><strong className="num">{num(cockpit.portfolio.navCny, 0)}</strong></div>
          <div><span>现金比例</span><strong className="num">{cockpit.portfolio.cashPct == null ? '—' : `${cockpit.portfolio.cashPct.toFixed(1)}%`}</strong></div>
          <div><span>本月表现</span><strong className={`num ${tone(cockpit.portfolio.monthlyPct)}`}>{pct(cockpit.portfolio.monthlyPct)}</strong></div>
          <div><span>持仓数量</span><strong className="num">{cockpit.portfolio.openCount}</strong></div>
        </div>}
        <div className="grid-overview">
          <div className="card">
            <div className="card-head"><h2 className="card-title">{holdingKeys.size ? '持仓' : '行情'} <span className="card-sub">{holdingKeys.size ? `${holdingKeys.size} 只${holdingRows.length < holdingKeys.size ? `，其中 ${holdingKeys.size - holdingRows.length} 只没有行情快照，见市场页「持仓」` : ''}` : '没有持仓记录，先显示行情名单'}</span></h2><button className="link-btn" type="button" onClick={() => go('market')}>去市场页 →</button></div>
            {marketTable(overviewRows, true)}
          </div>
          <div className="card">
            <div className="card-head"><h2 className="card-title">本周信号 <span className="card-sub">价值回归{hasSignals ? ` · 通过 ${finalists.length} 只` : ''}</span></h2><button className="link-btn" type="button" onClick={() => go('signals')}>查看全部 →</button></div>
            {hasSignals ? <div className="mini-signal-list">{finalists.slice(0, 5).map((s) => <div className="mini-signal-item" key={s.symbol}>
              <div className="rank-num num">{s.rank ?? '—'}</div>
              <div className="mini-signal-main"><div className="mini-signal-top"><span className="stock-name">{s.name}</span><span className="stock-code num">{s.symbol}</span>{statusPill(s.key)}</div></div>
              <div className="mini-signal-metrics num">
                <div className="mini-metric"><strong>{pctl(s.percentile)}</strong><span>估值分位</span></div>
                <div className="mini-metric"><strong>{s.roic == null ? '—' : `${s.roic.toFixed(1)}%`}</strong><span>ROIC</span></div>
              </div>
            </div>)}{!finalists.length && <div className="empty-line muted">这次没有股票通过筛选。</div>}</div>
              : <div className="empty-line muted">{!signals?.installed ? '还没装价值回归。' : signals.error} <button className="link-btn" type="button" onClick={() => go('signals')}>怎么装 →</button></div>}
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h2 className="card-title">最近材料 <span className="card-sub">按更新时间倒序</span></h2><button className="link-btn" type="button" onClick={() => go('reading')}>全部材料 →</button></div>
          <div className="material-grid">{library.docs.slice(0, 6).map((doc) => <button type="button" className="material-item" key={doc.path} onClick={() => open(doc)}>
            <span className="material-left"><span className={`pill ${CAT_CLASS[doc.group] || 'cat-wiki'}`}>{LABELS[doc.group] || doc.group}</span><span className="material-title" title={doc.title}>{doc.title}</span></span>
            <span className="material-date num">{doc.date?.slice(5, 10) || ''}</span>
          </button>)}</div>
          {!library.docs.length && <div className="empty-line muted">{libraryError || (!libraryLoaded ? '正在读取材料…' : '还没有材料')}</div>}
        </div>
      </section>}

      {view === 'signals' && <section className="page active">
        {topRow('信号', signals?.asOf && `筛选数据 ${signals.asOf}`)}
        <div className="seg-bar" role="tablist" aria-label="信号来源"><button className="seg-btn active" role="tab" aria-selected="true" type="button">价值回归</button></div>
        {!hasSignals ? signalEmpty(signals) : <>
          <div className="signal-meta-bar">
            <div className="meta-chips"><span>A 股和港股里，估值处于自己 10 年低位、现金流过关的公司</span>
              {signals?.universeSize != null && <span className="pill pill-snap num">股票池 {signals.universeSize} 只</span>}
              {signals?.snapshotDate && <span className="pill pill-snap num" title="项目自带的数据快照，不是实时数据；在价值回归文件夹运行 ./avr.sh run 更新">数据快照 {signals.snapshotDate}</span>}
              {signals?.demo && <span className="pill pill-watch">虚构演示公司</span>}
            </div>
            {signals?.dashboardUrl && <a className="btn" href={signals.dashboardUrl} target="_blank" rel="noopener noreferrer" title="要先在价值回归文件夹运行 ./avr.sh 打开它的看板"><span>打开价值回归看板 ↗</span></a>}
          </div>
          <div className="grid-signal-mid">
            <div className="card">
              <div className="card-head"><h2 className="card-title">筛选漏斗 <span className="card-sub">{funnel.length} 步</span></h2>{signals?.universeSize ? <span className="card-sub num">通过率 {(finalists.length / signals.universeSize * 100).toFixed(1)}%</span> : null}</div>
              <div className="funnel-list">{funnelRows.map((f, i) => <div className="funnel-row" key={f.title}>
                <div className="funnel-top"><span className="funnel-label">{i === 0 ? f.title : `${i}. ${f.title}`}</span><span className="funnel-stat num"><strong>{f.count} 只</strong></span></div>
                <div className="funnel-track"><div className="funnel-fill" style={{ width: `${funnelRows[0].count ? f.count / funnelRows[0].count * 100 : 0}%`, opacity: Math.max(0.45, 1 - i * 0.14) }} /></div>
              </div>)}</div>
              <div className="funnel-summary"><span>每一步的门槛写在价值回归的 <code>config/rules.yaml</code>，它的看板「规则」页有大白话说明。</span></div>
            </div>
            <div className="card">
              <div className="card-head"><h2 className="card-title">估值与盈利 <span className="card-sub">PE 对 ROIC</span></h2><div className="chart-legend"><span className="legend-item"><span className="dot-solid" />通过筛选</span><span className="legend-item"><span className="dot-hollow" />其余股票</span></div></div>
              {signals && <Scatter data={signals} />}
            </div>
          </div>
          <div className="card">
            <div className="card-head"><h2 className="card-title">筛选结果 <span className="card-sub">通过 {finalists.length} 只，按综合分排名</span></h2></div>
            {signalTable(showAllSignals ? finalists : finalists.slice(0, 12))}
            {finalists.length > 12 && <div className="more-line"><button className="btn" type="button" onClick={() => setShowAllSignals(!showAllSignals)}>{showAllSignals ? '收起' : `展开其余 ${finalists.length - 12} 只`}</button></div>}
            <p className="foot-note muted">「持仓里有」「关注中」按本工作区的持仓账本和行情名单对代码。数据日期 {signals?.asOf}，不是实时数据。「看详情」和「打开价值回归看板」要先在价值回归文件夹运行 <code>./avr.sh</code> 打开它的看板。</p>
          </div>
        </>}
      </section>}

      {view === 'market' && <section className="page active">
        {topRow('市场', marketDate && `行情 ${marketDate}`)}
        {!!market?.benchmarks.length && <div className="summary-strip">{market.benchmarks.map((item) => <div key={item.ticker}><span>{item.name}</span><strong className="num">{num(item.price)}</strong><em className={`num ${tone(item.changes[windowKey])}`}>{pct(item.changes[windowKey])}</em></div>)}</div>}
        <div className="card">
          <div className="market-controls">
            <div className="seg-bar" role="tablist" aria-label="范围">{([['all', '全部'], ['holdings', '持仓'], ['watch', '关注']] as const).map(([k, t]) => <button key={k} className={`seg-btn ${marketTab === k ? 'active' : ''}`} type="button" aria-pressed={marketTab === k} onClick={() => setMarketTab(k)}>{t}</button>)}</div>
            <div className="seg-bar" aria-label="涨跌周期">{['1D', '5D', '1M', '3M'].map((k) => <button key={k} className={`seg-btn ${windowKey === k ? 'active' : ''}`} type="button" aria-pressed={windowKey === k} onClick={() => setWindowKey(k)}>{k}</button>)}</div>
            <div className="search-wrap compact"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg><input className="input-field search-input" aria-label="搜索标的" placeholder="搜索名称或代码" value={tickerQuery} onChange={(e) => setTickerQuery(e.target.value)} /></div>
          </div>
          {market?.error && !!market.rows.length && <p className="alert-line">{market.error}</p>}
          {marketTab === 'holdings' && <div className="table-wrap ledger"><table>
            <thead><tr><th>持仓</th>{remote ? <><th className="th-r">仓位</th><th className="th-r">持仓浮盈</th><th className="th-r">距止损</th></> : <><th className="th-r">数量</th><th className="th-r">账本成本价</th><th>关联假设</th></>}</tr></thead>
            <tbody>{remote ? (cockpit?.portfolio?.positions || []).map((p) => <tr key={p.ticker} className="market-row" onClick={() => void openRelated(p)}>
              <td className="name-cell" aria-label={`${p.name} ${p.ticker}`}><div className="stock-cell"><span className="stock-name">{p.name}</span><span className="stock-code num">{p.ticker}</span></div></td>
              <td className="td-r num">{p.weightPct == null ? '—' : `${p.weightPct.toFixed(1)}%`}</td><td className={`td-r num ${tone(p.pnlPct)}`}>{pct(p.pnlPct)}</td><td className="td-r num">{pct(p.stopDistancePct)}</td>
            </tr>) : (workspace?.portfolio.holdings || []).map((h, i) => { const t = h.ticker || h.symbol || ''; const n = h.name || t || '标的'; return <tr key={t || i} className="market-row" onClick={() => void openRelated({ ticker: t, name: n })}>
              <td className="name-cell" aria-label={`${n} ${t}`}><div className="stock-cell"><span className="stock-name">{n}</span><span className="stock-code num">{t}</span></div></td>
              <td className="td-r num">{h.quantity || h.shares || '—'}</td><td className="td-r num">{h.avg_cost || h.average_cost || '—'}</td><td>{holdingHyp(h.hypothesis_id || h.hypothesis || '')}</td>
            </tr>; })}</tbody>
          </table>{!(remote ? cockpit?.portfolio?.positions.length : workspace?.portfolio.holdings.length) && <div className="empty-line muted">没有持仓记录。</div>}
          <p className="foot-note muted">{remote ? '持仓来自现有驾驶舱。' : '持仓读取自 portfolio/holdings.csv；成本价是账本记的，和下面的行情价分开看。'}下面是这些持仓的行情快照。</p></div>}
          {marketTable(rows)}
          <p className="foot-note muted">行情生成：{date(market?.generatedAt)} · 历史快照，不是实时行情。点一行看这只股票的关联材料。</p>
        </div>
      </section>}

      {view === 'reading' && <section className="page active">
        {topRow('阅读')}
        <div className="reading-layout">
          <div className="card"><nav className="cat-nav" aria-label="材料分类">
            <button type="button" className={`cat-item ${group === 'all' ? 'active' : ''}`} onClick={() => { setGroup('all'); setVisibleCount(60); closeReader(); }}><span>全部</span><span className="cat-count num">{library.docs.length}</span></button>
            {groups.map((g) => <button type="button" key={g} className={`cat-item ${group === g ? 'active' : ''}`} onClick={() => { setGroup(g); setVisibleCount(60); closeReader(); }}><span>{LABELS[g] || g}</span><span className="cat-count num">{library.docs.filter((d) => d.group === g).length}</span></button>)}
          </nav></div>
          <div className="reading-col">
            {reader ? <div className="card md-reader" ref={readerBody}>
              <div className="md-topbar">
                <button className="btn" type="button" onClick={readerHistory.length ? backDocument : closeReader}>{readerHistory.length ? '← 返回上一篇' : '← 返回列表'}</button>
                <span className="md-meta"><span className={`pill ${CAT_CLASS[reader.group] || 'cat-wiki'}`}>{LABELS[reader.group] || reader.group}</span>{reader.date && <span className="num">{reader.date.slice(0, 10)}</span>}{readerFrom && <span>从 {readerFrom} 的关联材料进入</span>}</span>
                {!remote && workspace?.mode.obsidianVault && <button className="btn" type="button" onClick={() => window.open(`obsidian://open?path=${encodeURIComponent(`${workspace.rootPath}/${reader.path}`)}`, '_blank')}>在 Obsidian 打开</button>}
              </div>
              <h2 className="reader-title">{reader.title}</h2>
              <p className="path-line muted">{reader.path}</p>
              {reading ? <p className="muted">正在读取…</p> : readerError ? <p className="alert-line" role="alert">{readerError}</p> : <article className="md-article"><Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
                a: ({ href, children }) => {
                  if (/^https?:\/\//i.test(href || '')) return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
                  const target = localReference(reader.path, href || '');
                  return target && /\.md$/i.test(target.path) ? <a href={href} onClick={(event) => { event.preventDefault(); followDocumentLink(href || ''); }}>{children}</a> : <span title="链接格式暂不支持">{children}</span>;
                },
                img: ({ src, alt }) => <ReaderImage key={`${reader.path}-${src}`} document={reader.path} source={typeof src === 'string' ? src : ''} alt={alt || ''} />,
                p: ({ children }) => <div className="md-p">{children}</div>,
                table: ({ children }) => <div className="table-wrap"><table>{children}</table></div>,
              }}>{content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')}</Markdown></article>}
            </div> : <div className="card">
              <div className="search-wrap"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg><input className="input-field search-input" aria-label="搜索材料" placeholder="搜索标题或文件路径" value={query} onChange={(e) => { setQuery(e.target.value); setVisibleCount(60); }} /></div>
              {docList(docs.slice(0, visibleCount), libraryError || (!libraryLoaded ? '正在读取材料…' : '没有符合条件的材料'))}
              {docs.length > visibleCount && <div className="more-line"><span className="muted num">已显示 {visibleCount} / {docs.length} 篇</span><button className="btn" type="button" onClick={() => setVisibleCount(visibleCount + 60)}>查看更多</button></div>}
              <p className="foot-note muted num">{docs.length} 篇{library.total > library.docs.length ? `；匹配 ${library.total} 篇，当前显示前 ${library.docs.length} 篇，输入关键词缩小范围` : ''}</p>
            </div>}
          </div>
        </div>
      </section>}

      {view === 'settings' && <section className="page active">
        {topRow('设置')}
        <div className="settings-stack">
          <details className="card guide" open={!workspace?.hypotheses?.some((h) => h.id !== 'H0')}>
            <summary className="card-head"><h2 className="card-title">新手手册</h2><span className="card-sub">第一次用先看这里；点标题收起</span></summary>
            <h3 className="guide-title">四步上手</h3>
            <ol className="guide-steps">
              {hasExample ? <li><b>看例子。</b>安装时附带了一组宁德时代的完整例子（一份研究、一条假设 H0、四条证据），一份 AI 一线日报和一个播客进 wiki 的示例。到<button type="button" className="link-btn" onClick={() => go('reading')}>「阅读」页</button>点开看它们怎么互相链接。生成过一次行情日报后，在<button type="button" className="link-btn" onClick={() => go('market')}>「市场」页</button>点宁德时代，能看到这家公司的研究、假设和证据都挂在一起。</li>
                : <li><b>看例子。</b>{demo ? '现在是演示模式，各页的内容都是虚构的，只用来看界面。' : '这个工作区没有附带例子。'}用一键安装脚本装的工作区会附带一组宁德时代的完整例子（研究、假设 H0、四条证据）、一份 AI 一线日报和一个播客进 wiki 的示例，装好后用 hub.command / hub.bat 打开就能看到。</li>}
              <li><b>改股票池。</b>{hasExample ? '入门股票池有 A 股、港股、美股共 17 只，' : '股票池'}在工作区的 <code className="path-code">config/daily-watchlist-watchlist.md</code>。删掉不关心的，加上自己的，或者直接跟 AI 说下面第 2 句话。</li>
              <li><b>做第一份研究。</b>在工作区文件夹里打开你的 AI（Claude Code、Codex 等），复制下面第 1 句话发给它。研究写进「阅读」页，判断写成假设，以后的新证据挂到假设下面。</li>
              <li><b>每天看一眼。</b>让 AI 生成行情日报和 AI 一线日报（第 3、4 句话），新内容会出现在「总览」和「阅读」页。看板每 30 秒自动重新读一次文件。</li>
            </ol>
            <h3 className="guide-title">每页干什么</h3>
            <div className="kv-row"><div><div className="kv-label">总览</div><div className="kv-desc">持仓、假设确定性、待确认的事、最近新增的材料</div></div><button type="button" className="btn" onClick={() => go('overview')}>去看</button></div>
            <div className="kv-row"><div><div className="kv-label">信号</div><div className="kv-desc">策略可视化（visual-stock）筛出的 A 股和港股：估值在自己 10 年低位、现金流过关的公司</div></div><button type="button" className="btn" onClick={() => go('signals')}>去看</button></div>
            <div className="kv-row"><div><div className="kv-label">市场</div><div className="kv-desc">股票池和持仓的行情；点一只股票看它的研究、假设和证据</div></div><button type="button" className="btn" onClick={() => go('market')}>去看</button></div>
            <div className="kv-row"><div><div className="kv-label">阅读</div><div className="kv-desc">研究、假设、证据、行情日报、播客、AI 一线日报，按时间排</div></div><button type="button" className="btn" onClick={() => go('reading')}>去看</button></div>
            <h3 className="guide-title">常用的话（点「复制」，发给你的 AI）</h3>
            {GUIDE_LINES.map((line, i) => <div className="kv-row" key={line}><div><div className="kv-label">{i + 1}. {line}</div></div><button type="button" className="btn" onClick={() => void copyLine(line)}>{copied === `line:${line}` ? '已复制' : copied === `fail:line:${line}` ? '复制失败，请手动选中' : '复制'}</button></div>)}
            <h3 className="guide-title">出问题怎么办</h3>
            <ul className="guide-steps">
              <li>页面顶部写着「演示模式」：看板没找到你的工作区。用安装文件夹里的 <code className="path-code">hub.command</code>（Windows：<code className="path-code">hub.bat</code>）打开，或在下面「切换工作区」粘贴工作区路径。</li>
              <li>「市场」页没有 A 股、港股行情：还没填 <code className="path-code">TUSHARE_TOKEN</code>。跟 AI 说「帮我配置 Tushare」，它会按工作区里的 DATA-SOURCES.md 带你做。美股不用 key。</li>
              <li>「信号」页是空的：还没装策略可视化。重新运行一键安装脚本会补装；不想装可以不管。</li>
              <li>别的问题：复制页面上的报错，加一句「看板出了这个问题，帮我修」发给 AI。</li>
            </ul>
          </details>
          <div className="card">
            <div className="card-head"><h2 className="card-title">读取来源</h2>{demo ? <span className="pill pill-warn">演示模式</span> : <span className="pill pill-ok">{remote ? '驾驶舱' : '本地工作区'}</span>}</div>
            <div className="kv-row"><div><div className="kv-label">当前位置</div><div className="kv-desc">看板只读取这里已有的文件</div></div><code className="path-code">{remote ? cockpit?.baseUrl : workspace?.rootPath || '读取中…'}</code></div>
            {!remote && <div className="kv-row"><div><div className="kv-label">切换工作区</div><div className="kv-desc">只在本次打开有效，服务重启后恢复默认，不写任何文件</div></div>
              <div className="input-row"><input className="input-field" id="workspace-path" aria-label="工作区完整路径" value={workspaceInput} onChange={(e) => setWorkspaceInput(e.target.value)} placeholder="粘贴 Hub 工作区的完整路径" />
                <button className="btn btn-primary" type="button" disabled={switching || !workspaceInput} onClick={() => void switchWorkspace()}>连接</button>
                <button className="btn" type="button" disabled={switching} onClick={() => void switchWorkspace(true)}>恢复演示</button></div></div>}
            {remote && <div className="kv-row"><div><div className="kv-label">现有驾驶舱</div><div className="kv-desc">已连接驾驶舱时不能切换本地目录，免得两边数据混在一起</div></div><a className="btn" href={cockpit?.baseUrl} target="_blank" rel="noopener noreferrer">打开 ↗</a></div>}
            {settingsError && <p className="alert-line" role="alert">{settingsError}</p>}
          </div>
          <div className="card">
            <div className="card-head"><h2 className="card-title">价值回归</h2><span className={`pill ${hasSignals ? 'pill-ok' : signals?.installed ? 'pill-warn' : 'pill-off'}`}>{hasSignals ? '已连接' : signals?.installed ? '没有结果' : '未安装'}</span></div>
            <div className="kv-row"><div><div className="kv-label">项目位置</div><div className="kv-desc">打包版装在工作区的 tools/value-reversion/；装在别处的，启动时设环境变量 HUB_AVR_DIR</div></div><code className="path-code">{signals?.dir || '—'}</code></div>
            <div className="kv-row"><div><div className="kv-label">结果</div><div className="kv-desc">{hasSignals ? '在价值回归文件夹运行 ./avr.sh run 更新，或 ./avr.sh daily --schedule 每个工作日自动更新' : !signals?.installed ? '「信号」页有安装说明' : signals?.error}</div></div><span className="num">{hasSignals ? `${signals?.asOf} · ${signals?.universeSize} 只 → ${finalists.length} 只` : '—'}</span></div>
          </div>
          <div className="card">
            <div className="card-head"><h2 className="card-title">数据源</h2><span className="card-sub">配了才用，没配不报错</span></div>
            {(workspace?.dataSources || []).map((s) => <div className="kv-row" key={s.name}><div><div className="kv-label">{s.name}</div><div className="kv-desc">{s.note}</div></div><span className={`pill ${s.status === 'ready' ? 'pill-ok' : s.status === 'optional' ? 'pill-warn' : 'pill-off'}`}>{s.status === 'ready' ? '已就绪' : s.status === 'optional' ? '可选' : '未配置'}</span></div>)}
          </div>
          <div className="readonly-note"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z" /><path d="m9 12 2 2 4-4" /></svg><span>本看板只读：不下单、不运行 AI、不抓行情、不改工作区文件。每 30 秒自动重新读一次文件。</span></div>
        </div>
      </section>}
    </main>

    <nav className="mobile-nav" aria-label="主导航">{NAV.map((n) => <button key={n.id} type="button" className={view === n.id ? 'active' : ''} onClick={() => go(n.id)}>{ICONS[n.id]}<span>{n.title}</span></button>)}</nav>

    {selectedTicker && <div className="drawer-backdrop open">
      <button type="button" className="drawer-dismiss" aria-label="关闭关联材料" onClick={closeRelated} />
      <aside className="drawer-panel" aria-label={`${selectedTicker.name} 关联材料`}>
        <div className="drawer-head">
          <div><h3 className="drawer-title">{selectedTicker.name} <span className="stock-code num">{selectedTicker.ticker}</span></h3>
            {(() => { const row = market?.rows.find((r) => r.ticker === selectedTicker.ticker); return row ? <div className="drawer-sub num">现价 {num(row.price)} · {windowKey} <span className={tone(row.changes[windowKey])}>{pct(row.changes[windowKey])}</span>{row.weight != null && ` · 仓位 ${row.weight.toFixed(1)}%`} · {row.asOf || '日期未知'}</div> : null; })()}</div>
          <button className="icon-btn" type="button" onClick={closeRelated} aria-label="关闭"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        </div>
        <div className="drawer-body">
          {(() => {
            const key = tickerKey(selectedTicker.ticker);
            if (remote) { const p = (cockpit?.portfolio?.positions || []).find((x) => tickerKey(x.ticker) === key); return p ? <div className="rel-item holding-hit"><span className="rel-item-top"><span className="pill pill-hold">持仓</span></span><span className="rel-reason num">仓位 {p.weightPct == null ? '—' : `${p.weightPct.toFixed(1)}%`} · 浮盈 {pct(p.pnlPct)} · 距止损 {pct(p.stopDistancePct)}</span></div> : null; }
            const h = (workspace?.portfolio.holdings || []).find((x) => tickerKey(x.ticker || x.symbol || '') === key);
            return h ? <div className="rel-item holding-hit"><span className="rel-item-top"><span className="pill pill-hold">持仓</span><span className="rel-reason">依据 {holdingHyp(h.hypothesis_id || h.hypothesis || '')}</span></span><span className="rel-reason num">数量 {h.quantity || h.shares || '—'} · 账本成本价 {h.avg_cost || h.average_cost || '—'}</span></div> : null;
          })()}
          {(() => { const v = finalists.find((s) => s.key === tickerKey(selectedTicker.ticker)); return v ? <div className="rel-item signal-hit"><span className="rel-item-top"><span className="pill pill-hold">价值回归 第 {v.rank} 名</span>{v.url && <a className="link-btn" href={v.url} target="_blank" rel="noopener noreferrer">看详情 ↗</a>}</span><span className="rel-reason">估值分位 {pctl(v.percentile)} · ROIC {v.roic == null ? '—' : `${v.roic.toFixed(1)}%`} · 数据日期 {signals?.asOf}</span></div> : null; })()}
          {relatedError ? <p className="alert-line" role="alert">{relatedError}</p> : !related ? <p className="muted">正在查找关联材料…</p> : <>
              {relHyps && <div><h4 className="rel-group-title"><span>假设</span><span className="num muted">{relHyps.length} 条</span></h4><div className="rel-list">
                {relHyps.map((h) => <button key={h.path} type="button" className="rel-item" onClick={() => open({ title: h.title, path: h.path, group: 'hypothesis', date: null }, true)}>
                  <span className="rel-item-top"><span className="pill cat-thesis">{h.id}</span>{h.status && <span className="muted">{h.status}</span>}</span>
                  <span className="rel-item-title">{h.title}</span><Certainty h={h} /></button>)}
                {!relHyps.length && <div className="empty-line muted">没有假设在顶部 linked_entities 写了这只股票</div>}
              </div></div>}
              {relSection('研究', relCore.filter((d) => d.group === 'research'), '没有')}
              {relSection('证据', relCore.filter((d) => d.group === 'evidence').slice(0, 8), '没有')}
              {relSection('其他关联', relCore.filter((d) => !['research', 'evidence'].includes(d.group)), '没有')}
              {relSection('正文提及', related.docs.filter((d) => d.tier !== 'core'), '没有')}
              <p className="rel-reason">{related.note}{related.skipped > 0 && ` 有 ${related.skipped} 篇材料没读成，这次关联范围不完整。`}</p>
            </>}
        </div>
      </aside>
    </div>}
  </div>;
}
