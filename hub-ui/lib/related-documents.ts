import { readFile } from 'node:fs/promises';
import { readWorkspace } from './workspace-reader.ts';
import { resolveDocument } from './local-files.ts';
import { linksEntity, readLinks, type HypothesisInfo } from './links.ts';
import { tickerKey } from './ticker.ts';

export type RelatedDoc = { title: string; path: string; group: string; date: string | null; basis: string; tier: 'core' | 'mention' };

/** 一篇材料和某只股票的关系：顶部关联字段写了它 → 核心；标题或路径提到 → 核心；只在正文提到 → 提及。 */
export function matchDocument(title: string, file: string, content: string, ticker: string, name: string): { basis: string; tier: 'core' | 'mention' } | null {
  if (!ticker.trim()) return null;
  if (linksEntity(readLinks(content), ticker)) return { basis: '关联字段', tier: 'core' };
  const contains = (text: string, term: string) => {
    if (!term) return false;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return /[\u3400-\u9fff]/.test(term) ? text.includes(term) : new RegExp(`(^|[^a-zA-Z0-9])${escaped}(?=$|[^a-zA-Z0-9])`, 'i').test(text);
  };
  const names = [ticker, name].filter((item) => item.length >= 2);
  if (names.some((term) => contains(`${title} ${file}`, term))) return { basis: '标题或路径匹配', tier: 'core' };
  if (names.some((term) => contains(content, term))) return { basis: '正文提及', tier: 'mention' };
  return null;
}

/**
 * 公司视图用的材料：关联材料，加上顶部关联字段写了这只股票的假设（带确定性）。
 * 假设只认关联字段，正文提到不算，免得把别人的确定性挂到这家公司上。
 */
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
  const key = tickerKey(ticker);
  const hypotheses: HypothesisInfo[] = snapshot.hypotheses.filter((h) => h.entities.some((e) => tickerKey(e) === key));
  return { docs, hypotheses, total: docs.length, skipped, note: '按关联字段、标题、路径和正文提及匹配；关联不代表支持判断，也不是涨跌原因。' };
}
