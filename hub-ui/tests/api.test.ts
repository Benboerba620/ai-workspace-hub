import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { mkdtemp, realpath, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

void test('built UI serves APIs, switches workspace, and enforces local read-only defaults', async () => {
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '31991'], {
    env: { ...process.env, HUB_WORKSPACE_ROOT: '', HUB_COCKPIT_URL: '', HUB_ENABLE_WRITE_ACTIONS: '' }, stdio: 'pipe',
  });
  let log = '';
  server.stdout.on('data', (chunk) => { log += String(chunk); });
  server.stderr.on('data', (chunk) => { log += String(chunk); });
  const base = 'http://127.0.0.1:31991';
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'hub-api-')));
  const post = (route: string, body: unknown) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch(base)).ok) { ready = true; break; } } catch { /* service starting */ }
      if (server.exitCode !== null) break;
      await setTimeout(100);
    }
    assert.ok(ready, log);
    assert.match(await (await fetch(base)).text(), /<div id="root">/);
    let snapshot = await (await fetch(base + '/api/workspace')).json();
    assert.equal(snapshot.mode.demoMode, true);
    assert.equal(snapshot.handoff.tasks.length, 1);
    const market = await (await fetch(base + '/api/market')).json();
    assert.equal(market.rows[0].ticker, 'DEMO');
    const library = await (await fetch(base + '/api/library?q=需求')).json();
    assert.ok(library.docs.length > 0);
    assert.equal((await fetch(base + '/api/claude-runtime')).status, 404);
    assert.equal((await fetch(base + '/api/trade-review')).status, 404);
    assert.equal((await (await fetch(base + '/api/cockpit-summary')).json()).connected, false);
    assert.equal((await post('/api/workspace', {})).status, 405);
    assert.equal((await post('/api/trade-review', { action: 'run', confirmed: true })).status, 404);
    assert.equal((await fetch(base + '/api/settings', { method: 'POST', body: '{}' })).status, 415);
    assert.equal((await fetch(base + '/api/settings', { method: 'POST', headers: { Origin: 'http://outside.example', 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
    assert.equal((await fetch(base + '/api/file?path=..%2FREADME.md')).ok, false);
    assert.equal((await fetch(base + '/api/file?path=wiki%2Fraw%2Fdemo.md')).status, 200);
    const related = await (await fetch(base + '/api/related?ticker=DEMO&name=示例公司')).json();
    assert.ok(related.docs.some((doc: { path: string; tier: string }) => doc.path === 'hypothesis/H1.md' && doc.tier === 'core'));
    const assetUrl = base + '/api/asset?doc=output%2Fresearch%2Fdemo.md&ref=';
    const asset = await fetch(assetUrl + encodeURIComponent('../../assets/demo-trend.png'));
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get('content-type'), 'image/png');
    assert.equal(asset.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await fetch(assetUrl + encodeURIComponent('../../../private.png'))).ok, false);
    assert.equal((await fetch(assetUrl + encodeURIComponent('../../workspace/workspace-config.md'))).ok, false);
    assert.equal((await post('/api/asset', {})).status, 405);
    assert.equal((await fetch(base + '/api/related?ticker=DEMO', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    await mkdir(path.join(root, 'workspace'), { recursive: true });
    await writeFile(path.join(root, 'workspace/workspace-config.md'), '# Workspace');
    assert.equal((await post('/api/settings', { path: root })).status, 200);
    snapshot = await (await fetch(base + '/api/workspace')).json();
    assert.equal(snapshot.rootPath, root);
    assert.equal(snapshot.mode.demoMode, false);
    assert.equal((await post('/api/settings', { path: '/does-not-exist' })).status, 400);
    assert.equal((await (await fetch(base + '/api/workspace')).json()).rootPath, root);
    assert.equal((await post('/api/settings', { demo: true })).status, 200);
  } finally {
    server.kill();
    await rm(root, { recursive: true, force: true });
  }
});
