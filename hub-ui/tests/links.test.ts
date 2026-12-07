import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { field, lastCertaintyChange, parseCertainty, readHypothesis, readLinks } from '../lib/links.ts';
import { matchDocument, relatedDocuments } from '../lib/related-documents.ts';

const HYP = `---
id: H3
type: hypothesis
certainty: "70%"
status: active
linked_entities:
  - 00700.HK   # 腾讯
  - IFX.DE
linked_research: [R20261201-01]
---
# H3: 游戏版号常态化

## 确定性变化日志

| 日期 | 确定性 | 变化 | 触发事件 |
|------|--------|------|----------|
| 2026-10-01 | 80% | 新建 | 假设建立 |
| 2026-12-01 | 70% | -10 | 版号数量下降 |

## 证据时间线
| 2026-12-02 | 99% | 不该被读到 | x |
`;

void test('reads inline, block and legacy link fields', () => {
  assert.deepEqual(field('a: [x, "y"]', 'a'), ['x', 'y']);
  assert.deepEqual(readLinks(HYP).entities, ['00700.HK', 'IFX.DE']);
  assert.deepEqual(readLinks(HYP).research, ['R20261201-01']);
  assert.deepEqual(readLinks('---\nticker: DEMO\n---\n').entities, ['DEMO']);
  assert.deepEqual(readLinks('no front matter').entities, []);
});

void test('linked_entities matches across ticker spellings', () => {
  assert.equal(matchDocument('x', 'output/research/r.md', HYP, '0700.HK', '腾讯控股')?.basis, '关联字段');
  assert.equal(matchDocument('x', 'output/research/r.md', HYP, 'IFX.DE', 'Infineon')?.tier, 'core');
  assert.equal(matchDocument('x', 'output/research/r.md', HYP, '600104.SS', '上汽集团'), null);
});

void test('certainty reads frontmatter and the change log only', () => {
  assert.equal(parseCertainty('80'), 80);
  assert.equal(parseCertainty('80%'), 80);
  assert.equal(parseCertainty('高'), null);
  assert.deepEqual(lastCertaintyChange(HYP), { from: 80, to: 70, date: '2026-12-01' });
  assert.equal(lastCertaintyChange('# 没有日志'), null);
  const h = readHypothesis(HYP, 'hypothesis/H3-games.md', 'H3');
  assert.equal(h.id, 'H3');
  assert.equal(h.certainty, 70);
  assert.equal(readHypothesis('---\nstatus: open\n---\n', 'hypothesis/H1.md', 'H1').id, 'H1');
  assert.equal(readHypothesis('---\nstatus: open\n---\n', 'hypothesis/H1.md', 'H1').certainty, null);
});

void test('company view lists only hypotheses that link the stock', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hub-links-'));
  await mkdir(path.join(root, 'hypothesis'));
  await mkdir(path.join(root, 'output/research'), { recursive: true });
  await writeFile(path.join(root, 'hypothesis/H3-games.md'), HYP);
  await writeFile(path.join(root, 'hypothesis/H4-other.md'), '---\nid: H4\ncertainty: 50\n---\n# H4\n正文提到 0700.HK 但没挂关联。\n');
  await writeFile(path.join(root, 'output/research/r.md'), '---\nid: R20261201-01\nlinked_entities: [0700.HK]\n---\n# 腾讯研究\n');
  const result = await relatedDocuments(root, '0700.HK', '腾讯控股');
  assert.deepEqual(result.hypotheses.map((h) => h.id), ['H3']);
  assert.equal(result.docs.find((d) => d.path === 'output/research/r.md')?.tier, 'core');
  assert.equal(result.docs.find((d) => d.path.endsWith('H4-other.md'))?.tier, 'mention');
});
