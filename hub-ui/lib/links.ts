import { tickerKey } from './ticker.ts';

// 读研究、假设、证据文件顶部的关联字段。规则写在 system/integrations/object-model.md「关联字段」。
// 看板只读这些字段，现场拼出公司视图；不另存一份公司状态。

export type Links = { entities: string[]; hypotheses: string[]; research: string[] };
export type CertaintyChange = { from: number; to: number; date: string };
export type HypothesisInfo = {
  id: string; title: string; path: string; status: string;
  certainty: number | null; change: CertaintyChange | null; entities: string[];
};

/** 文件顶部 --- 之间的内容；没有就是空串。 */
export function frontmatter(source: string): string {
  return source.replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || '';
}

const unquote = (value: string) => value.trim().replace(/^['"]|['"]$/g, '').trim();

/** 读一个字段：单值、行内列表 [a, b]、或下一行起的 - a 列表，都返回字符串数组。 */
export function field(front: string, key: string): string[] {
  const lines = front.split(/\r?\n/);
  const index = lines.findIndex((line) => new RegExp(`^${key}:`).test(line));
  if (index < 0) return [];
  const rest = lines[index].slice(key.length + 1).replace(/\s+#.*$/, '').trim();
  if (rest.startsWith('[')) return rest.replace(/^\[|\]$/g, '').split(',').map(unquote).filter(Boolean);
  if (rest) return [unquote(rest)].filter(Boolean);
  const items: string[] = [];
  for (const line of lines.slice(index + 1)) {
    const m = line.match(/^\s+-\s*(.*)$/);
    if (!m) break;
    const value = unquote(m[1].replace(/\s+#.*$/, ''));
    if (value) items.push(value);
  }
  return items;
}

/** 关联字段。linked_entities 是正式写法；ticker / tickers / symbol / symbols 是旧写法，照样认。 */
export function readLinks(source: string): Links {
  const front = frontmatter(source);
  const entities = ['linked_entities', 'ticker', 'tickers', 'symbol', 'symbols'].flatMap((key) => field(front, key));
  return {
    entities: [...new Set(entities)],
    hypotheses: [...new Set(['linked_hypotheses', 'hypothesis_id'].flatMap((key) => field(front, key)).map((id) => id.toUpperCase()))],
    research: [...new Set(field(front, 'linked_research'))],
  };
}

export function linksEntity(links: Links, ticker: string): boolean {
  const key = tickerKey(ticker);
  return links.entities.some((item) => tickerKey(item) === key);
}

/** 80、80.0、"80"、"80%" 都读成 80；读不出来是 null。 */
export function parseCertainty(value: string | undefined): number | null {
  if (!value) return null;
  const n = Number(value.trim().replace(/%$/, '').trim());
  return Number.isFinite(n) && value.trim() !== '' ? n : null;
}

/** 从正文「确定性变化日志」表格取最近一次变化：上一行的确定性 → 最后一行。表格不在或只有一行就返回 null。 */
export function lastCertaintyChange(source: string): CertaintyChange | null {
  const section = source.split(/^##\s+确定性变化日志\s*$/m)[1];
  if (!section) return null;
  const rows = section.split(/^##\s/m)[0].split(/\r?\n/)
    .filter((line) => line.trim().startsWith('|'))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
    .filter((cells) => /^\d{4}-\d{2}-\d{2}$/.test(cells[0] || ''))
    .map((cells) => ({ date: cells[0], value: parseCertainty(cells[1]) }))
    .filter((row): row is { date: string; value: number } => row.value != null);
  if (rows.length < 2) return null;
  const [prev, last] = rows.slice(-2);
  return prev.value === last.value ? null : { from: prev.value, to: last.value, date: last.date };
}

/** 假设编号：先认顶部 id，再认文件名开头的 H 数字。 */
export function hypothesisId(source: string, file: string): string {
  const id = field(frontmatter(source), 'id')[0];
  if (id) return id.toUpperCase();
  const base = file.split(/[\\/]/).pop() || file;
  return (base.match(/^(H\d+)/i)?.[1] || base.replace(/\.md$/, '')).toUpperCase();
}

export function readHypothesis(source: string, file: string, title: string): HypothesisInfo {
  const front = frontmatter(source);
  return {
    id: hypothesisId(source, file), title, path: file,
    status: field(front, 'status')[0] || '',
    certainty: parseCertainty(field(front, 'certainty')[0]),
    change: lastCertaintyChange(source),
    entities: readLinks(source).entities,
  };
}
