import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMarket } from '../lib/market-reader.ts';
void test('market preserves zero changes, missing periods, dates and source without inventing returns', () => {
  const data = normalizeMarket({ meta: { fetched_at: '2026-09-30T08:00:00Z' }, quotes: [{ ticker: 'TEST', price: 20, change_pct: 0, tradeDate: '2026-09-29', source: 'fixture' }] });
  assert.equal(data.rows[0].changes['1D'], 0);
  assert.equal(data.rows[0].changes['1M'], null);
  assert.equal(data.rows[0].asOf, '2026-09-29');
  assert.equal(data.rows[0].source, 'fixture');
  assert.equal(data.generatedAt, '2026-09-30T08:00:00Z');
});
void test('failed market rows do not expose apparently valid prices or changes', () => {
  const data = normalizeMarket({ rows: [{ ticker: 'TEST', ok: false, price: 20, chg_1D: 5, spark: [1,2] }] });
  assert.equal(data.rows[0].price, null);
  assert.equal(data.rows[0].changes['1D'], null);
  assert.deepEqual(data.rows[0].spark, []);
  assert.throws(() => normalizeMarket({ unexpected: [] }));
});
void test('daily report snapshot (changesPercentage) shows the 1D change', () => {
  const data = normalizeMarket({ quotes: [{ ticker: '600519.SH', name: '贵州茅台', price: 1502, changesPercentage: -2.01, tradeDate: '2026-12-08 16:11 北京时间', source: 'eastmoney' }] });
  assert.equal(data.rows[0].changes['1D'], -2.01);
  assert.equal(data.rows[0].changes['5D'], null);
  assert.equal(data.rows[0].source, 'eastmoney');
});
