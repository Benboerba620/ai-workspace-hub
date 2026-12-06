import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readWorkspace } from '../lib/workspace-reader.ts';
import { resolveDocument } from '../lib/local-files.ts';

void test('all research files remain visible even after sixteen newer reports', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'hub-reader-')));
  try {
    await mkdir(path.join(root, 'output/research'), { recursive: true });
    for (let n = 0; n < 20; n++) await writeFile(path.join(root, `output/research/${n}.md`), `# Research ${n}\n\nEvidence pending.`);
    const snapshot = await readWorkspace(root);
    assert.equal(snapshot.counts.research, 20);
    assert.equal(snapshot.latest.length, 20);
    assert.equal(snapshot.dataSources[0].status, 'optional');
  } finally { await rm(root, { recursive: true, force: true }); }
});

void test('handoff keeps pending status and reports corrupt queues instead of empty success', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'hub-queue-')));
  try {
    await mkdir(path.join(root, 'output/pod2wiki'), { recursive: true });
    const file = path.join(root, 'output/pod2wiki/agent-handoff.json');
    await writeFile(file, JSON.stringify({ tasks: { one: { title: 'Episode', status: 'pending_agent', raw_path: 'wiki/raw/one.md' } } }));
    const snapshot = await readWorkspace(root);
    assert.equal(snapshot.handoff.tasks[0].status, 'pending_agent');
    assert.equal(snapshot.handoff.tasks[0].rawPath, path.join('wiki', 'raw', 'one.md'));
    await writeFile(file, '{invalid');
    assert.ok((await readWorkspace(root)).handoff.error);
  } finally { await rm(root, { recursive: true, force: true }); }
});

void test('document reader rejects traversal, absolute paths, secret files and escaping symlinks', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'hub-files-')));
  const outside = await mkdtemp(path.join(os.tmpdir(), 'hub-outside-'));
  try {
    await writeFile(path.join(root, 'safe.md'), '# Safe');
    await writeFile(path.join(root, '.env'), 'SECRET=test');
    await writeFile(path.join(outside, 'private.md'), '# Private');
    assert.equal(await resolveDocument(root, 'safe.md'), path.join(root, 'safe.md'));
    await assert.rejects(resolveDocument(root, '../private.md'));
    await assert.rejects(resolveDocument(root, path.join(root, 'safe.md')));
    await assert.rejects(resolveDocument(root, '.env'));
    if (process.platform !== 'win32') {
      await symlink(path.join(outside, 'private.md'), path.join(root, 'link.md'));
      await assert.rejects(resolveDocument(root, 'link.md'));
    }
  } finally { await rm(root, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); }
});
