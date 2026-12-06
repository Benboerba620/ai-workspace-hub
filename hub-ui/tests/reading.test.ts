import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, writeFile, symlink, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { localReference } from '../lib/document-links.ts';
import { matchDocument } from '../lib/related-documents.ts';
import { resolveImage } from '../lib/local-files.ts';

void test('relative links resolve within workspace, including encoded names and fragments', () => {
  assert.deepEqual(localReference('output/research/demo.md', '../../hypothesis/H1.md#证据'), { path: 'hypothesis/H1.md', hash: '证据' });
  assert.deepEqual(localReference('wiki/a.md', './%E6%9D%90%E6%96%99%20A.md'), { path: 'wiki/材料 A.md', hash: '' });
  assert.deepEqual(localReference('wiki/a.md', '#背景'), { path: 'wiki/a.md', hash: '背景' });
  for (const ref of ['../../private.md', '%2e%2e/%2e%2e/private.md', 'file:///private.md', '//external/a.md', 'https://example.com', '../.hidden/a.md', '..\\private.md']) {
    assert.equal(localReference('wiki/a.md', ref), null, ref);
  }
});

void test('related documents distinguish explicit labels from mentions and avoid substring tickers', () => {
  assert.equal(matchDocument('Origin', 'wiki/origin.md', 'ORIGIN', 'RIG', 'Transocean'), null);
  assert.equal(matchDocument('Update', 'wiki/a.md', 'Discuss RIG today.', 'RIG', 'Transocean')?.tier, 'mention');
  assert.equal(matchDocument('RIG quarterly review', 'wiki/a.md', '', 'RIG', 'Transocean')?.tier, 'core');
  assert.equal(matchDocument('公司', 'wiki/a.md', '---\ntickers:\n  - 1138.HK\n  - INTC\n---\n', '1138.HK', '中远海能')?.basis, '标的标签匹配');
  assert.equal(matchDocument('公司', 'wiki/a.md', '---\nticker: DEMO\n---\n', 'DEMO', '示例公司')?.basis, '标的标签匹配');
  assert.equal(matchDocument('行业', 'wiki/a.md', '中远海能公司', '1138.HK', '中远海能')?.tier, 'mention');
});

void test('image resolver rejects unsupported formats, hidden paths and symlink escapes', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'hub-images-')));
  const outside = await mkdtemp(path.join(os.tmpdir(), 'hub-image-outside-'));
  try {
    await writeFile(path.join(root, 'plot.png'), 'fixture');
    await writeFile(path.join(root, 'script.svg'), '<svg/>');
    await writeFile(path.join(outside, 'private.png'), 'private');
    assert.equal((await resolveImage(root, 'plot.png')).mime, 'image/png');
    for (const ref of ['../private.png', 'script.svg', '.env', path.join(root, 'plot.png')]) await assert.rejects(resolveImage(root, ref));
    if (process.platform !== 'win32') {
      await symlink(path.join(outside, 'private.png'), path.join(root, 'link.png'));
      await assert.rejects(resolveImage(root, 'link.png'));
    }
  } finally { await rm(root, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); }
});
