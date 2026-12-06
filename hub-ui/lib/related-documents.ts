import { readFile } from 'node:fs/promises';
import { readWorkspace } from './workspace-reader.ts';
import { resolveDocument } from './local-files.ts';
export type RelatedDoc = { title: string; path: string; group: string; date: string | null; basis: string; tier: 'core' | 'mention' };
export function matchDocument(title: string, file: string, content: string, ticker: string, name: string): { basis: string; tier: 'core' | 'mention' } | null {
  if (!ticker.trim()) return null;
  const contains = (text: string, term: string) => {
    if (!term) return false;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return /[\u3400-\u9fff]/.test(term) ? text.includes(term) : new RegExp(`(^|[^a-zA-Z0-9])${escaped}(?=$|[^a-zA-Z0-9])`, 'i').test(text);
  };
  const front = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || '';
  const tags = front.match(/^(?:ticker|tickers|symbol|symbols):[^\n]*(?:\n[ \t]+-[^\n]*)*/gm)?.join('\n') || '';
  if (contains(tags, ticker)) return { basis: '标的标签匹配', tier: 'core' };
  const names = [ticker, name].filter((item) => item.length >= 2);
  if (names.some((term) => contains(`${title} ${file}`, term))) return { basis: '标题或路径匹配', tier: 'core' };
  if (names.some((term) => contains(content, term))) return { basis: '正文提及', tier: 'mention' };
  return null;
}
export async function relatedDocuments(root: string, ticker: string, name: string) {
  const snapshot = await readWorkspace(root);
  const docs: RelatedDoc[] = [];
  let skipped = 0;
  // Bounded concurrency and memory; document safety is checked independently of indexing.
  for (let i = 0; i < snapshot.latest.length; i += 16) {
    await Promise.all(snapshot.latest.slice(i, i + 16).map(async (item) => {
      try {
        const content = await readFile(await resolveDocument(root, item.path), 'utf8');
        const match = matchDocument(item.title, item.path, content, ticker, name);
        if (match) docs.push({ title: item.title, path: item.path, group: item.kind, date: item.updatedAt, ...match });
      } catch { skipped++; }
    }));
  }
  docs.sort((a,b) => Number(a.tier !== 'core') - Number(b.tier !== 'core') || (b.date || '').localeCompare(a.date || '') || a.path.localeCompare(b.path));
  return { docs, total: docs.length, skipped, note: '按标的标签、标题、路径和正文提及匹配；关联不代表支持判断，也不是涨跌原因。' };
}
