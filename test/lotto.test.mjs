import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../site/lotto.js';
import { validate, fromBackup, fromOfficial, checkAgainst, retry } from '../scripts/update.mjs';

const draws = JSON.parse(readFileSync(new URL('../site/data/draws.json', import.meta.url)));
const d1 = draws[0]; // 10 23 29 33 37 40 + 16

test('등수 판정', () => {
  assert.equal(L.rankOf([10, 23, 29, 33, 37, 40], d1), 1);
  assert.equal(L.rankOf([10, 16, 23, 29, 33, 37], d1), 2);
  assert.equal(L.rankOf([1, 10, 23, 29, 33, 37], d1), 3);
  assert.equal(L.rankOf([1, 10, 16, 23, 29, 33], d1), 4);
  assert.equal(L.rankOf([1, 2, 10, 16, 23, 29], d1), 5);
  assert.equal(L.rankOf([1, 2, 3, 10, 16, 23], d1), 0);
});
test('모든 1등 번호는 자기 회차에서 1등으로 나온다', () => {
  for (const d of draws) assert.ok(L.history(d.nums, draws).byRank[1].includes(d));
});
test('날짜와 회차', () => {
  assert.equal(L.drawNoForDate('2026-12-19'), 1255);
  assert.equal(L.drawNoForDate('2026-12-20'), 1256);
  assert.equal(L.drawNoForDate('2026-12-13'), 1255);
  assert.equal(L.drawNoForDate('2000-01-01'), 1);
  assert.equal(L.expectedLatest(Date.parse('2026-12-19T21:29:00+09:00')), 1254);
  assert.equal(L.expectedLatest(Date.parse('2026-12-19T21:31:00+09:00')), 1255);
});
test('직접 입력', () => {
  assert.deepEqual(L.parseText('41, 3 12 19 27 33').games, [[3, 12, 19, 27, 33, 41]]);
  assert.equal(L.parseText('1 2 3 4 5 6\n7 8 9 10 11 12').games.length, 2);
  assert.match(L.parseText('1 2 3 4 5 46').error, /46/);
  assert.match(L.parseText('1 2 3 4 5').error, /5개/);
  assert.match(L.parseText('1 1 2 3 4 5').error, /같은 번호/);
  assert.match(L.parseText('1 2 3 4 5 6\n'.repeat(6)).error, /5게임/);
  assert.ok(L.parseText('').error);
});
test('용지 QR', () => {
  const r = L.parseQR('http://m.dhlottery.co.kr/?v=1255q041416233145m010203040506n000000000000n000000000000n0000000000001234567890');
  assert.deepEqual(r, { no: 1255, games: [[4, 14, 16, 23, 31, 45], [1, 2, 3, 4, 5, 6]] });
  assert.equal(L.parseQR('https://example.com'), null);
});
test('추천 번호는 유효하고 1등 조합이 아니다', () => {
  const won = new Set(draws.map((d) => d.nums.join()));
  for (let i = 0; i < 500; i++) { const g = L.randomGame(draws); assert.ok(L.isGame(g) && !won.has(g.join())); }
});
test('통계 합계는 회차 × 6', () => {
  assert.equal(L.stats(draws).reduce((s, x) => s + x.count, 0), draws.length * 6);
  assert.equal(L.stats(draws, 20).reduce((s, x) => s + x.count, 0), 120);
});

const convert = (r) => validate(fromBackup(r));
const raw = () => draws.slice(0, 3).map((d) => ({
  draw_no: d.no, date: `${d.date}T00:00:00Z`, numbers: [...d.nums], bonus_no: d.bonus,
  divisions: d.ranks.map(([prize, winners]) => (winners ? { prize, winners } : {})),
}));
test('업데이트: 정상 데이터는 그대로 변환', () => assert.deepEqual(convert(raw()), draws.slice(0, 3)));
test('업데이트: 당첨금이 빈 최신 회차는 보류', () => {
  const r = raw(); r[2].divisions = [{}, {}, {}, {}, {}];
  assert.equal(convert(r).length, 2);
});
test('업데이트: 잘못된 데이터는 거부', () => {
  for (const spoil of [(r) => (r[1].numbers[0] = 99), (r) => (r[1].bonus_no = r[1].numbers[5]), (r) => (r[1].date = '2002-12-15'),
    (r) => r.splice(1, 1), (r) => (r[1].divisions[3] = {}), (r) => delete r[1].divisions[2].prize]) {
    const r = raw(); spoil(r); assert.throws(() => convert(r));
  }
  const changed = structuredClone(draws); changed[5].bonus = 1;
  assert.throws(() => checkAgainst(draws, changed));
  assert.throws(() => checkAgainst(draws, draws.slice(0, -1)));
});
test('업데이트: 동행복권 형식 변환', () => {
  const list = draws.slice(0, 3).reverse().map((d) => ({
    ltEpsd: d.no, ltRflYmd: d.date.replaceAll('-', ''), bnsWnNo: d.bonus,
    ...Object.fromEntries(d.nums.map((n, i) => [`tm${i + 1}WnNo`, n])),
    ...Object.fromEntries(d.ranks.flatMap(([p, w], i) => [[`rnk${i + 1}WnAmt`, p], [`rnk${i + 1}WnNope`, w]])),
  }));
  assert.deepEqual(validate(fromOfficial({ data: { list } })), draws.slice(0, 3));
  delete list[1].rnk4WnAmt;
  assert.throws(() => validate(fromOfficial({ data: { list } })));
  assert.throws(() => validate(fromOfficial({ data: { list: [] } })));
  assert.throws(() => validate(fromOfficial({ error: 'x' })));
});
test('업데이트: 접속이 끊기면 정해진 횟수만 다시 시도', async () => {
  const run = async (failures) => {
    let calls = 0; const slept = [];
    const result = await retry(async () => { if (++calls <= failures) throw new Error('끊김'); return '성공'; },
      [15, 45, 90], async (s) => slept.push(s)).catch((e) => e.message);
    return { result, calls, slept };
  };
  assert.deepEqual(await run(0), { result: '성공', calls: 1, slept: [] });
  assert.deepEqual(await run(2), { result: '성공', calls: 3, slept: [15, 45] });
  assert.deepEqual(await run(9), { result: '끊김', calls: 4, slept: [15, 45, 90] });
});
