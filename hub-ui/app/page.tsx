import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, BookOpen, Home, Settings2, RefreshCw, Search, ArrowUpRight, ShieldCheck, FolderOpen, CircleAlert } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { ReaderImage } from '@/components/reader-image';
import { localReference } from '@/lib/document-links';
import type { WorkspaceSnapshot } from '@/lib/workspace-reader';
import type { CockpitSummary } from '@/lib/cockpit-client';
import type { MarketRow, MarketSnapshot } from '@/lib/market-reader';

type View = 'overview' | 'market' | 'materials' | 'settings';
type Doc = { title: string; path: string; group: string; date: string | null; status?: string; basis?: string; tier?: string };
type Library = { total: number; docs: Doc[] };
const NAV = [{ id: 'overview', title: '总览', icon: Home }, { id: 'market', title: '行情', icon: Activity }, { id: 'materials', title: '材料', icon: BookOpen }, { id: 'settings', title: '设置', icon: Settings2 }] as const;
const LABELS: Record<string, string> = { '一手资料': '来源材料', research: '研究', hypothesis: '假设', evidence: '证据', wiki: '知识库', 'daily-watch': '日报', podcast: '播客', 'trade-review': '复盘' };
const pct = (value: number | null | undefined) => value == null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
const num = (value: number | null | undefined) => value == null ? '—' : value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const date = (value: string | null | undefined) => value ? value.replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : '日期未提供';
const color = (value: number | null | undefined) => value == null || value === 0 ? '' : value > 0 ? 'quote-up' : 'quote-down';
async function get<T>(route: string): Promise<T> {
  const response = await fetch(route, { cache: 'no-store' });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || '读取失败');
  return value as T;
}
function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="hub-muted">暂无走势</span>;
  const min = Math.min(...values), range = Math.max(...values) - min || 1;
  const points = values.map((value, i) => `${i / (values.length - 1) * 110},${30 - (value - min) / range * 26}`).join(' ');
  return <svg width="110" height="34" viewBox="0 0 110 34" aria-label={`${values.length} 个历史价格点`} className={color(values[values.length - 1] - values[0])}><polyline fill="none" stroke="currentColor" strokeWidth="1.8" points={points} /></svg>;
}
export default function HomePage() {
  const [selectedTicker, setSelectedTicker] = useState<{ticker: string; name: string} | null>(null);
  const [related, setRelated] = useState<{ docs: Doc[]; total: number; note: string; skipped: number } | null>(null);
  const [relatedError, setRelatedError] = useState('');
  const relatedRequest = useRef(0);
  const [readerHistory, setReaderHistory] = useState<Array<{doc: Doc; scroll: number}>>([]);
  const readerBody = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>('overview');
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [cockpit, setCockpit] = useState<CockpitSummary | null>(null);
  const [market, setMarket] = useState<MarketSnapshot | null>(null);
  const [library, setLibrary] = useState<Library>({ total: 0, docs: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [libraryError, setLibraryError] = useState('');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  const [visibleCount, setVisibleCount] = useState(60);
  const [windowKey, setWindowKey] = useState('1D');
  const [marketTab, setMarketTab] = useState('board');
  const [tickerQuery, setTickerQuery] = useState('');
  const [workspaceInput, setWorkspaceInput] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [switching, setSwitching] = useState(false);
  const [reader, setReader] = useState<Doc | null>(null);
  const [content, setContent] = useState('');
  const [readerError, setReaderError] = useState('');
  const [reading, setReading] = useState(false);
  const libraryRequest = useRef(0);
  const readerRequest = useRef(0);
  const remote = Boolean(cockpit?.baseUrl);
  const demo = !remote && workspace?.mode.demoMode;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [nextWorkspace, nextCockpit, nextMarket] = await Promise.all([
        get<WorkspaceSnapshot>('/api/workspace'), get<CockpitSummary>('/api/cockpit-summary'), get<MarketSnapshot>('/api/market'),
      ]);
      setWorkspace(nextWorkspace); setCockpit(nextCockpit); setMarket(nextMarket); setError('');
    } catch { setError('本次读取失败，已显示的内容可能过期。请检查本地服务后刷新。'); }
    finally { setLoading(false); }
  }, []);
  const refreshLibrary = useCallback(async (keyword: string) => {
    const id = ++libraryRequest.current;
    try {
      const result = await get<Library>(`/api/library?q=${encodeURIComponent(keyword)}`);
      if (id === libraryRequest.current) { setLibrary(result); setLibraryError(''); }
    } catch {
      if (id === libraryRequest.current) { setLibrary({ total: 0, docs: [] }); setLibraryError('材料列表读取失败，请刷新重试。'); }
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
  const openDoc = async (doc: Doc, restoreScroll = 0, hash = '') => {
    const id = ++readerRequest.current;
    setReader(doc); setContent(''); setReaderError(''); setReading(true);
    try {
      const result = await get<{content: string}>(`${remote ? '/api/cockpit-file' : '/api/file'}?path=${encodeURIComponent(doc.path)}`);
      if (id === readerRequest.current) {
        setContent(result.content);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (id !== readerRequest.current || !readerBody.current) return;
          readerBody.current.scrollTop = restoreScroll;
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
  const openRelated = async (stock: {ticker: string; name: string}) => {
    const id = ++relatedRequest.current;
    setSelectedTicker(stock); setRelated(null); setRelatedError(''); setReaderHistory([]);
    try {
      const result = await get<{docs: Doc[]; total: number; note: string; skipped: number}>(`/api/related?ticker=${encodeURIComponent(stock.ticker)}&name=${encodeURIComponent(stock.name)}`);
      if (id === relatedRequest.current) setRelated(result);
    } catch { if (id === relatedRequest.current) setRelatedError('关联材料读取失败，请关闭后重试。'); }
  };
  const followDocumentLink = (href: string) => {
    if (!reader) return;
    const target = localReference(reader.path, href);
    if (!target || !/\.md$/i.test(target.path)) return;
    setReaderHistory([...readerHistory, {doc: reader, scroll: readerBody.current?.scrollTop || 0}]);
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
      setReader(null); setSelectedTicker(null); relatedRequest.current++; setReaderHistory([]); setQuery(''); setGroup('all'); setLibrary({total: 0, docs: []});
      await Promise.all([refresh(), refreshLibrary('')]);
    } catch (reason) { setSettingsError(reason instanceof Error ? reason.message : '连接失败'); }
    finally { setSwitching(false); }
  };
  const docs = library.docs.filter((doc) => group === 'all' || doc.group === group);
  const rows = (market?.rows || []).filter((row) => `${row.ticker} ${row.name}`.toLowerCase().includes(tickerQuery.toLowerCase())).filter((row) => marketTab !== 'holdings' || (remote ? (cockpit?.portfolio?.positions || []).some((p) => p.ticker === row.ticker) : (workspace?.portfolio.holdings || []).some((p) => (p.ticker || p.symbol) === row.ticker)));
  const renderDocs = (items: Doc[]) => <div className="hub-reading-list">{items.map((doc) => <button key={doc.path} onClick={() => { setReaderHistory([]); void openDoc(doc); }}><span className="hub-doc-category">{LABELS[doc.group] || doc.group}</span><div><strong>{doc.title}</strong>{doc.basis && <span className={`hub-match-basis ${doc.tier === 'core' ? 'is-core' : ''}`}>{doc.basis}</span>}<small>{doc.status === '待 Agent 整理' ? '原始材料 · 尚未整理' : doc.status || doc.path}</small></div><time>{doc.date?.slice(0,10) || '日期未知'}</time><ArrowUpRight size={16}/></button>)}{!items.length && <div className="hub-read-empty">{libraryError || (loading ? '正在读取材料…' : '没有符合条件的材料')}</div>}</div>;
  const renderBoard = (items: MarketRow[]) => <div className="hub-board-scroll"><table className="hub-board"><thead><tr><th>标的</th><th>价格（原币）</th><th>{windowKey} 涨跌</th><th>历史走势</th><th>距 MA20</th><th>距 MA60</th><th>仓位</th><th>日期 / 来源</th></tr></thead><tbody>{items.map((row) => <tr key={row.ticker}><td><button className="hub-ticker-link" onClick={() => void openRelated(row)} aria-label={`查看 ${row.name} 关联材料`}><strong>{row.name}</strong><small>{row.ticker} ↗</small></button></td><td>{num(row.price)}</td><td className={color(row.changes[windowKey])}>{pct(row.changes[windowKey])}</td><td><Spark values={row.spark}/></td><td>{pct(row.ma20)}</td><td>{pct(row.ma60)}</td><td>{row.weight == null ? '—' : `${row.weight.toFixed(1)}%`}</td><td><small>{date(row.asOf)}</small><small>{row.source || '来源未提供'}</small></td></tr>)}</tbody></table>{!items.length && <div className="hub-read-empty">{market?.error || (loading ? '正在读取行情…' : '暂无符合条件的行情记录')}</div>}</div>;
  const periodButtons = <div className="hub-segment" aria-label="涨跌周期">{['1D','5D','1M','3M'].map((key) => <button key={key} aria-pressed={windowKey === key} onClick={() => setWindowKey(key)}>{key}</button>)}</div>;
  const allRefresh = () => { void refresh(); void refreshLibrary(query); };
  return <main className="hub-shell">
    <aside className="hub-sidebar"><div className="hub-brand"><div className="hub-logo">H</div><div className="hub-brand-copy"><strong>Workspace Hub</strong><span>行情与材料</span></div></div><nav className="hub-navigation" aria-label="主要导航">{NAV.map(({id,title,icon:Icon}) => <button key={id} aria-label={title} title={title} aria-current={view === id ? 'page' : undefined} className={view === id ? 'is-active' : ''} onClick={() => setView(id)}><Icon/><span>{title}</span></button>)}</nav><div className="hub-sidebar-foot"><ShieldCheck size={16}/> 只读查看</div></aside>
    <section className="hub-workspace">
      {demo && <div className="hub-demo-banner"><CircleAlert/><strong>演示模式</strong><span>行情、持仓和材料均为虚构示例</span></div>}
      {remote && <div className={cockpit?.connected ? 'hub-live-banner' : 'hub-demo-banner'}><ShieldCheck/><strong>{cockpit?.connected ? '已连接现有驾驶舱' : '驾驶舱连接失败'}</strong><span>{cockpit?.connected ? '只读展示行情与输出材料' : '未用演示内容替代真实数据'}</span></div>}
      <header className="hub-topbar"><div><p className="hub-eyebrow">{view === 'materials' ? '阅读输出' : '本地投研看板'}</p><h1>{NAV.find((item) => item.id === view)?.title}</h1><span className="hub-view-description">{view === 'overview' ? '看看市场，再读最近的材料。' : view === 'market' ? '价格、涨跌、趋势与仓位；按每只标的的日期核对。' : view === 'materials' ? '日报、研究、播客和复盘，集中阅读。' : '选择读取来源。'}</span></div><Button variant="outline" onClick={allRefresh} disabled={loading}><RefreshCw className={loading ? 'animate-spin' : ''}/>刷新</Button></header>
      {error && <p className="hub-settings-error" role="alert">{error}</p>}
      {(view === 'overview' || view === 'market') && <>
        {remote && <div className="hub-summary-grid"><div><span>总资产 · CNY</span><strong>{num(cockpit?.portfolio?.navCny)}</strong></div><div><span>现金比例</span><strong>{cockpit?.portfolio?.cashPct == null ? '—' : `${cockpit.portfolio.cashPct.toFixed(1)}%`}</strong></div><div><span>本月表现</span><strong className={color(cockpit?.portfolio?.monthlyPct)}>{pct(cockpit?.portfolio?.monthlyPct)}</strong></div><div><span>持仓数量</span><strong>{cockpit?.portfolio?.openCount ?? '—'}</strong></div></div>}
        {!!market?.benchmarks.length && <div className="hub-index-strip">{market.benchmarks.map((item) => <div key={item.ticker}><span>{item.name}</span><strong>{num(item.price)}</strong><em className={color(item.changes[windowKey])}>{pct(item.changes[windowKey])}</em><small>{item.asOf || '日期未知'}</small></div>)}</div>}
        <section className="hub-panel"><div className="hub-panel-head"><div><p>{demo ? '虚构行情样例' : '已有行情快照'}</p><h2>{view === 'overview' ? '盘面速览' : '行情与持仓'}</h2></div>{periodButtons}</div>
          {view === 'market' && <div className="hub-reading-toolbar"><div className="hub-segment"><button aria-pressed={marketTab === 'board'} onClick={() => setMarketTab('board')}>持仓与关注</button><button aria-pressed={marketTab === 'holdings'} onClick={() => setMarketTab('holdings')}>仅持仓</button></div><Input aria-label="搜索标的" placeholder="搜索名称或代码" value={tickerQuery} onChange={(e) => setTickerQuery(e.target.value)}/></div>}
          {view === 'market' && marketTab === 'holdings' && <div className="hub-board-scroll"><table className="hub-board"><thead><tr><th>持仓</th>{remote ? <><th>仓位</th><th>持仓浮盈</th><th>距止损</th></> : <><th>数量</th><th>账本成本价</th><th>关联假设</th></>}</tr></thead><tbody>{remote ? cockpit?.portfolio?.positions.map((row) => <tr key={row.ticker}><td><button className="hub-ticker-link" onClick={() => void openRelated(row)} aria-label={`查看 ${row.name} 关联材料`}><strong>{row.name}</strong><small>{row.ticker} ↗</small></button></td><td>{row.weightPct == null ? '—' : `${row.weightPct.toFixed(1)}%`}</td><td className={color(row.pnlPct)}>{pct(row.pnlPct)}</td><td>{pct(row.stopDistancePct)}</td></tr>) : workspace?.portfolio.holdings.map((row, i) => <tr key={row.ticker || i}><td><button className="hub-ticker-link" aria-label={`查看 ${row.name || row.ticker || row.symbol || '标的'} 关联材料`} onClick={() => void openRelated({ticker: row.ticker || row.symbol, name: row.name || row.ticker || row.symbol})}><strong>{row.name || row.ticker || row.symbol}</strong><small>{row.ticker || row.symbol} ↗</small></button></td><td>{row.quantity || row.shares || '—'}</td><td>{row.avg_cost || row.average_cost || '—'}</td><td>{row.hypothesis_id || row.hypothesis || '—'}</td></tr>)}</tbody></table><p className="hub-settings-note">持仓读取自已有账本；成本价与行情价格分别展示。</p></div>}
          {market?.error && !!market.rows.length && <p className="hub-settings-error">{market.error}</p>}
          {renderBoard(view === 'overview' ? rows.slice(0,6) : rows)}<div className="hub-reading-foot"><span>行情生成：{date(market?.generatedAt)} · 历史快照，非实时交易行情</span>{view === 'overview' && <Button variant="ghost" onClick={() => setView('market')}>查看全部行情 <ArrowUpRight/></Button>}</div>
        </section>
      </>}
      {view === 'overview' && <section className="hub-panel hub-reading-section"><div className="hub-panel-head"><div><p>最近输出</p><h2>最近材料</h2></div><Button variant="ghost" onClick={() => setView('materials')}>全部材料 <ArrowUpRight/></Button></div>{renderDocs(library.docs.slice(0,8))}</section>}
      {view === 'materials' && <section className="hub-panel"><div className="hub-reading-toolbar"><Search size={18}/><Input aria-label="搜索材料" placeholder="搜索标题或文件路径" value={query} onChange={(e) => { setQuery(e.target.value); setVisibleCount(60); }}/><select aria-label="材料分类" value={group} onChange={(e) => { setGroup(e.target.value); setVisibleCount(60); }}><option value="all">全部分类</option>{Array.from(new Set(library.docs.map((doc) => doc.group))).map((key) => <option key={key} value={key}>{LABELS[key] || key}</option>)}</select><span>{docs.length} 篇</span></div>{renderDocs(docs.slice(0, visibleCount))}{docs.length > visibleCount && <div className="hub-reading-foot"><span>已显示 {visibleCount} / {docs.length} 篇</span><Button variant="outline" onClick={() => setVisibleCount(visibleCount + 60)}>查看更多</Button></div>}{library.total > library.docs.length && <p className="hub-settings-note">匹配 {library.total} 篇，当前显示前 {library.docs.length} 篇。输入关键词缩小范围。</p>}</section>}
      {view === 'settings' && <section className="hub-panel hub-settings-panel"><h2>读取来源</h2><code className="hub-root-path">{remote ? cockpit?.baseUrl : workspace?.rootPath || '读取中…'}</code>{!remote && <><label htmlFor="workspace-path">工作区完整路径</label><Input id="workspace-path" value={workspaceInput} onChange={(e) => setWorkspaceInput(e.target.value)} placeholder="粘贴 Hub 工作区路径"/><div className="hub-settings-actions"><Button disabled={switching || !workspaceInput} onClick={() => void switchWorkspace()}>连接工作区</Button><Button variant="outline" disabled={switching} onClick={() => void switchWorkspace(true)}>恢复演示</Button></div></>}{settingsError && <p className="hub-settings-error" role="alert">{settingsError}</p>}<p>刷新只重新读取已有数据，每 30 秒更新一次。行情抓取、研究和材料生成继续在原有工作流完成。</p><p>本次目录选择不会写入业务文件，服务重启后恢复默认。</p>{remote && <Button variant="outline" onClick={() => window.open(cockpit?.baseUrl, '_blank', 'noopener,noreferrer')}>打开现有驾驶舱 <ArrowUpRight/></Button>}</section>}
    </section>
    <Dialog open={Boolean(selectedTicker) && !reader} onOpenChange={(open) => { if (!open) { relatedRequest.current++; setSelectedTicker(null); } }}><DialogContent className="hub-file-dialog sm:max-w-3xl"><DialogHeader><DialogTitle>{selectedTicker?.name} · 关联材料</DialogTitle><DialogDescription>{selectedTicker?.ticker} · 相关内容不等于涨跌原因</DialogDescription></DialogHeader><div className="hub-file-dialog-body"><div className="hub-stock-snapshot">{(() => { const row = market?.rows.find((item) => item.ticker === selectedTicker?.ticker); return row ? <><span>价格（原币）<strong>{num(row.price)}</strong></span><span>{windowKey} 涨跌<strong className={color(row.changes[windowKey])}>{pct(row.changes[windowKey])}</strong></span><span>行情日期<strong>{date(row.asOf)}</strong></span></> : <p>该标的暂无行情快照</p>; })()}</div>{relatedError ? <p role="alert">{relatedError}</p> : !related ? <p>正在查找关联材料…</p> : <><p className="hub-related-note">{related.note}</p>{related.skipped > 0 && <p className="hub-image-error">有 {related.skipped} 篇材料未能读取，本次关联范围不完整。</p>}<h3 className="hub-related-heading">重点关联 · {related.docs.filter((doc) => doc.tier === 'core').length} 篇</h3>{renderDocs(related.docs.filter((doc) => doc.tier === 'core'))}<details className="hub-related-mentions" key={selectedTicker?.ticker}><summary>正文提及 · {related.docs.filter((doc) => doc.tier !== 'core').length} 篇（展开查看）</summary>{renderDocs(related.docs.filter((doc) => doc.tier !== 'core'))}</details></>}</div></DialogContent></Dialog>
    <Dialog open={Boolean(reader)} onOpenChange={(open) => { if (!open) { readerRequest.current++; setReader(null); setReaderHistory([]); } }}><DialogContent className="hub-file-dialog sm:max-w-3xl"><DialogHeader><DialogTitle>{reader?.title}</DialogTitle><DialogDescription>{reader?.path}</DialogDescription></DialogHeader><div className="hub-reader-toolbar">{readerHistory.length > 0 && <Button variant="outline" onClick={backDocument}>← 返回上一篇</Button>}{selectedTicker && <span>从 {selectedTicker.name} 的关联材料进入</span>}</div><div className="hub-file-dialog-body" ref={readerBody}>{reading ? <p>正在读取…</p> : readerError ? <p role="alert">{readerError}</p> : <article className="hub-markdown-preview"><Markdown remarkPlugins={[remarkGfm]} skipHtml components={{a: ({href,children}) => {
      if (/^https?:\/\//i.test(href || '')) return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
      const target = reader && localReference(reader.path, href || '');
      return target && /\.md$/i.test(target.path) ? <a href={href} onClick={(event) => { event.preventDefault(); followDocumentLink(href || ''); }}>{children}</a> : <span title="链接格式暂不支持">{children}</span>;
    }, img: ({src,alt}) => <ReaderImage key={`${reader?.path}-${src}`} document={reader?.path || ''} source={typeof src === 'string' ? src : ''} alt={alt || ''}/>, p: ({children}) => <div className="hub-reader-paragraph">{children}</div>}}>{content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')}</Markdown></article>}</div>{!remote && workspace?.mode.obsidianVault && <Button variant="outline" onClick={() => window.open(`obsidian://open?path=${encodeURIComponent(`${workspace.rootPath}/${reader?.path}`)}`, '_blank')}><FolderOpen/>在 Obsidian 打开</Button>}</DialogContent></Dialog>
  </main>;
}
