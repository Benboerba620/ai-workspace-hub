import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { normalizeRun, readValueSignals, tickerKey } from '../lib/value-reversion.ts';

void test('ticker keys match hub and value-reversion spellings', () => {
  assert.equal(tickerKey('0700.HK'), tickerKey('00700.HK'));
  assert.equal(tickerKey('hk00700'), '700.HK');
  assert.equal(tickerKey('601857.SS'), '601857.SH');
  assert.equal(tickerKey('sz000333'), '000333.SZ');
  assert.equal(tickerKey('AAPL'), 'AAPL');
});

const run = {
  mode: 'live', as_of: '2026-12-05', scope: 'universe', universe_size: 2, snapshot: { as_of: '2026-12-05' },
  funnel: [{ step: 'valuation', title: '估值够低', entered: 2, passed: 1 }],
  finalists: ['00700.HK'],
  stocks: [
    { symbol: '00700.HK', name: '甲', market: 'HK', rank: 1, score: 80, percentile: 5, recommend: true, roic: { roic: 20 },
      steps: { valuation: { metrics: { views: { pe_ttm: { value: 12 }, pb: { value: 3 } } } } } },
    { symbol: '600036.SH', name: '乙', market: 'A', roic: null, steps: {} },
  ],
};

void test('run is summarised without inventing missing values', () => {
  const data = normalizeRun(run, 8765);
  assert.equal(data.finalists.length, 1);
  assert.equal(data.finalists[0].key, '700.HK');
  assert.equal(data.finalists[0].pe, 12);
  assert.equal(data.finalists[0].url, 'http://127.0.0.1:8765/#/stock/00700.HK');
  assert.equal(data.points.length, 1); // 没有 ROIC 的不画点
  assert.equal(data.snapshotDate, '2026-12-05');
  assert.equal(normalizeRun(run, null).finalists[0].url, null);
});

void test('missing project and missing results are reported, not filled', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'avr-'));
  const none = await readValueSignals(root, '');
  assert.equal(none.installed, false);
  assert.equal(none.finalists.length, 0);
  const dir = path.join(root, 'tools', 'value-reversion');
  await mkdir(path.join(dir, 'config'), { recursive: true });
  await writeFile(path.join(dir, 'config', 'settings.yaml'), 'server:\n  host: 127.0.0.1\n  port: 8766\n');
  const empty = await readValueSignals(root, '');
  assert.equal(empty.installed, true);
  assert.match(empty.error ?? '', /还没有结果/);
  await mkdir(path.join(dir, 'data', 'out'), { recursive: true });
  await writeFile(path.join(dir, 'data', 'out', 'run.json'), JSON.stringify(run));
  const full = await readValueSignals(root, '');
  assert.equal(full.dashboardUrl, 'http://127.0.0.1:8766');
  assert.equal(full.finalists.length, 1);
});
