import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { machines } from '../src/data/machines.ts';
import { estimate, normalizeCount, parseCounts, rate } from '../src/lib/bonus.ts';
const catalog = JSON.parse(readFileSync(new URL('./fixtures/catalog.json', import.meta.url)));
test('アプリの対象機種・表示順と全設定のBB、RB、合算、ぶどうが一致する', () => {
  assert.deepEqual(
    machines.map(({ model, odds }) => ({ model, odds })),
    catalog.map(({ model, odds }) => ({ model, odds })),
  );
  assert.equal(new Set(machines.map((m) => m.slug)).size, machines.length);
});
test('カウンターは全角数字・桁区切りに対応し、小数や負数を別の整数にしない', () => {
  for (const raw of ['4,000', '４，０００', '４00０']) assert.equal(normalizeCount(raw), '4000');
  for (const raw of ['1,23', '-1', '1.5', '1e2', '1 2', 'BB3', '五']) assert.equal(normalizeCount(raw), null);
  assert.equal(normalizeCount(''), '');
});
const legacy = ['bonus', 'grape', 'interval'].flatMap((key) =>
  JSON.parse(readFileSync(new URL('./fixtures/' + key + '.json', import.meta.url))),
);
const cases = catalog.flatMap(({ model, cases }) => cases.map((c) => ({ model, ...c })));
// アプリの途中開始ケースは開始時BB・RBが既知。既知のぶどう尤度を除き、
// 超幾何分布で区間内のボーナス回数を重み付けした二項確率に置き換えて比較する。
function marginalize(odds, [games, big, reg, grapes], [start, startBig, startReg], expected) {
  const logChoose = (n, k) => {
    let result = 0;
    for (let i = 1; i <= k; i++) result += Math.log((n - i + 1) / i);
    return result;
  };
  const bonuses = big + reg,
    interval = games - start;
  const weights = odds.map(([b, r, , g], i) => {
    const p = 1 / g / (1 - 1 / b - 1 / r);
    const logGrapes = (n) => logChoose(n, grapes) + grapes * Math.log(p) + (n - grapes) * Math.log1p(-p);
    const known = logGrapes(interval - bonuses + startBig + startReg);
    let factor = 0;
    for (let k = 0; k <= Math.min(interval - grapes, bonuses); k++) {
      if (bonuses - k > start) continue;
      const logWeight = logChoose(interval, k) + logChoose(start, bonuses - k) - logChoose(games, bonuses);
      factor += Math.exp(logWeight + logGrapes(interval - k) - known);
    }
    return expected[i] * factor;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((x) => (100 * x) / total);
}
for (const { model, counts, start, expected } of [...legacy, ...cases]) {
  test(model + ' ' + counts.join('/') + (start ? ' 開始 ' + start.join('/') : ''), () => {
    const parsed = parseCounts(counts.map(String), counts.length === 4 ? String(start?.[0] ?? 0) : undefined);
    assert.ok(parsed.values, parsed.error);
    const { odds } = machines.find((m) => m.model === model);
    const reference = start ? marginalize(odds, counts, start, expected) : expected;
    const result = estimate(odds, parsed.values, parsed.startGames);
    assert.equal(result.length, 6);
    assert.ok(Math.abs(result.reduce((a, b) => a + b) - 100) < 1e-9);
    result.forEach((v, i) => assert.ok(Math.abs(v - reference[i]) < 1e-6));
  });
}
test('入力と確率表示', () => {
  for (const invalid of [
    ['', '0', '0'],
    ['0', '0', '0'],
    ['1', '1', '1'],
    ['20', '-1', '0'],
    ['1e3', '1', '0'],
    ['22', '1.2', '0'],
    ['100000', '0', '0'],
    ['5200', '1000', '1'],
    ['12', '', '2'],
  ])
    assert.ok(parseCounts(invalid).error);
  assert.deepEqual(parseCounts(['４０００', '１６', '１２']).values, [4000, 16, 12]);
  assert.equal(rate(4000, 28), '1/142.9');
  assert.equal(rate(4000, 0), '未出現');
});

import { display, expectedSetting, sectors, compareRate } from '../src/lib/display.ts';
test('期待設定と円グラフは同じ分布を使う', () => {
  assert.equal(expectedSetting([0, 50, 0, 0, 0, 50]), 4);
  const d = display(machines[0].odds, [4000, 16, 12]);
  assert.equal(d.mean, '3.2');
  assert.equal(
    d.sectors.findIndex((s) => s.high),
    2,
  );
  for (const data of [[100, 0, 0, 0, 0, 0], [50, 0, 50, 0, 0, 0], Array(6).fill(100 / 6)]) {
    const chart = sectors(data);
    assert.equal(chart.filter((s) => s.high).length, data[0] === 100 ? 1 : 0);
    chart.forEach((s, i) => {
      assert.doesNotMatch(s.d, /NaN|Infinity/);
      assert.equal(!!s.d, data[i] > 0);
    });
  }
});
test('単項目の設定目安はアプリの境界値と同じ', () => {
  const { odds } = machines[0];
  assert.equal(compareRate(odds, 0, 4000, 0).label, '設定1未満');
  assert.equal(compareRate(odds, 0, 2731, 10).label, '設定1〜2');
  assert.equal(compareRate(odds, 1, 2000, 10).label, '設定6以上');
});

test('ぶどうの空欄・0回・全角・入力上限', () => {
  const base = ['4000', '16', '12'];
  const { odds } = machines[0];
  const blank = parseCounts([...base, '  ']).values;
  const fromZero = (grape) => parseCounts([...base, grape], '0');
  const zero = fromZero('０').values;
  assert.deepEqual(blank, [4000, 16, 12]);
  assert.deepEqual(zero, [4000, 16, 12, 0]);
  assert.notDeepEqual(estimate(odds, blank), estimate(odds, zero));
  assert.equal(display(odds, blank).rates[3].rate, '未計測');
  assert.equal(display(odds, zero).rates[3].rate, '未出現');
  assert.equal(display(odds, fromZero('６８０').values).rates[3].rate, '1/5.88');
  for (const n of ['-1', '100000', '1.2', '3973', '1e2']) assert.equal(fromZero(n).index, 4);
  assert.equal(fromZero('3972').values[3], 3972);
});

test('開始ゲーム数だけでぶどうの分母を求め、台全体と計測区間の上限を別々に検証する', () => {
  const counts = ['3000', '11', '9', '170'];
  for (const start of [undefined, '-1', '3001', '2999', '2900', 'abc'])
    assert.ok(parseCounts(counts, start).error);
  assert.equal(parseCounts(counts, '').startGames, 0);
  assert.ok(parseCounts(['3000', '11', '9', '1'], '2999').values);
  assert.ok(parseCounts(['3000', '11', '9', '2981'], '1').error);
  assert.deepEqual(parseCounts(['3000', '11', '9', '0'], '3000').values, [3000, 11, 9]);
  const parsed = parseCounts(counts, '２０００');
  const d = display(machines[0].odds, parsed.values, parsed.startGames);
  assert.deepEqual(
    d.rates.map((v) => v.rate),
    ['1/272.7', '1/333.3', '1/150.0', '1/5.88'],
  );
});

test('全ボーナスが計測前の可能性、全て計測後の可能性、最大桁数を扱える', () => {
  const { odds } = machines[0];
  for (const [counts, start] of [
    [[5, 2, 1, 2], 3],
    [[5, 2, 1, 1], 1],
    [[99999, 999, 999, 8100], 50000],
    [[99999, 999, 999, 0], 1],
  ]) {
    const percentages = estimate(odds, counts, start);
    assert.ok(percentages.every(Number.isFinite));
    assert.ok(Math.abs(percentages.reduce((a, b) => a + b, 0) - 100) < 1e-9);
  }
});
