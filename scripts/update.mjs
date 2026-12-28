// 동행복권에서 전체 회차를 받아 검증한 뒤 site/data/draws.json을 갱신한다.
// 동행복권에서 받지 못하거나 데이터가 이상하면 예비 자료를 쓰고, 둘 다 안 되면 기존 파일을 두고 실패한다.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { drawDate, expectedLatest, isGame } from '../site/lotto.js';

const OFFICIAL = 'https://www.dhlottery.co.kr/lt645/selectPstLt645Info.do?srchLtEpsd=all';
const BACKUP = 'https://raw.githubusercontent.com/smok95/lotto/main/results/all.json';
const FILE = new URL('../site/data/draws.json', import.meta.url);

const count = (v) => Number.isSafeInteger(v) && v >= 0;

export function fromOfficial(body) {
  return (body?.data?.list ?? []).map((r) => ({
    no: r.ltEpsd,
    date: String(r.ltRflYmd).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'),
    nums: [1, 2, 3, 4, 5, 6].map((i) => r[`tm${i}WnNo`]).sort((a, b) => a - b),
    bonus: r.bnsWnNo,
    // 당첨자가 없는 등수에 금액만 적힌 회차가 있어 0으로 맞춘다
    ranks: [1, 2, 3, 4, 5].map((i) => (r[`rnk${i}WnNope`] === 0 ? [0, 0] : [r[`rnk${i}WnAmt`], r[`rnk${i}WnNope`]])),
  })).sort((a, b) => a.no - b.no);
}

export function fromBackup(raw) {
  return raw.map((r) => ({
    no: r.draw_no,
    date: String(r.date).slice(0, 10),
    nums: [...r.numbers].sort((a, b) => a - b),
    bonus: r.bonus_no,
    ranks: Array.from({ length: 5 }, (_, i) => [r.divisions?.[i]?.prize ?? 0, r.divisions?.[i]?.winners ?? 0]),
  }));
}

export function validate(draws) {
  if (!draws.length) throw new Error('자료가 비어 있습니다');
  // 추첨 직후에는 번호만 있고 당첨금이 비어 있다. 채워질 때까지 마지막 회차를 보류한다.
  if (draws.at(-1).ranks.slice(2).some(([p, w]) => !p || !w)) {
    console.log(`${draws.at(-1).no}회 당첨금이 아직 없어 이번에는 넣지 않습니다.`);
    draws.pop();
  }
  draws.forEach((d, i) => {
    const fail = (why) => { throw new Error(`${d.no}회 데이터 이상: ${why}`); };
    if (d.no !== i + 1) fail(`${i + 1}회가 있어야 할 자리입니다`);
    if (d.date !== drawDate(d.no)) fail(`추첨일 ${d.date}`);
    if (!isGame(d.nums)) fail(`당첨번호 ${d.nums}`);
    if (!isGame([...d.nums.slice(0, 5), d.bonus]) || d.nums.includes(d.bonus)) fail(`보너스 ${d.bonus}`);
    if (!d.ranks.flat().every(count)) fail('당첨금 또는 당첨자 수');
    if (d.ranks.some(([p, w]) => !p !== !w)) fail('당첨금과 당첨자 수가 서로 맞지 않습니다');
    if (d.ranks.slice(2).some(([, w]) => !w)) fail('3~5등 정보가 없습니다');
  });
  return draws;
}

/** 이미 저장된 회차가 사라지거나 번호가 바뀌면 원본이 잘못된 것으로 본다. */
export function checkAgainst(old, next) {
  if (next.length < old.length) throw new Error(`회차가 줄었습니다: ${old.length} → ${next.length}`);
  for (const [i, o] of old.entries()) {
    if (o.nums.join() !== next[i].nums.join() || o.bonus !== next[i].bonus) throw new Error(`${o.no}회 당첨번호가 기존과 다릅니다`);
  }
}

export const serialize = (draws) => `[\n${draws.map((d) => JSON.stringify(d)).join(',\n')}\n]\n`;

/** 실패하면 waits(초)만큼 쉬었다가 다시 시도한다. 마지막까지 실패하면 그 오류를 던진다. */
export async function retry(fn, waits, sleep = (s) => new Promise((ok) => setTimeout(ok, s * 1000))) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= waits.length) throw e;
      console.log(`${i + 1}번째 시도 실패(${e.cause?.code ?? e.message}), ${waits[i]}초 뒤 다시 시도합니다.`);
      await sleep(waits[i]);
    }
  }
}

export async function main(waits = [15, 45, 90]) {
  const before = await readFile(FILE, 'utf8').catch((e) => { if (e.code === 'ENOENT') return '[]'; throw e; });
  if (process.argv.includes('--check-latest')) {
    const have = JSON.parse(before).length, want = expectedLatest();
    if (have < want) throw new Error(`${want}회 결과가 나왔어야 하는데 ${have}회까지만 있습니다`);
    return console.log(`최신입니다: ${have}회`);
  }
  const old = JSON.parse(before);
  const get = async (url, parse) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(40000) });
    if (!res.ok) throw new Error(`응답 ${res.status}`);
    const draws = validate(parse(await res.json()));
    return draws;
  };
  let draws;
  try {
    draws = await retry(async () => {
      const d = await get(OFFICIAL, fromOfficial);
      checkAgainst(old, d);
      return d;
    }, waits);
    console.log('출처: 동행복권');
  } catch (e) {
    console.log(`::warning::동행복권에서 받지 못해 예비 자료를 씁니다: ${e.message}`);
    draws = await get(BACKUP, fromBackup);
    // 예비 자료는 늦게 올라올 때가 있다. 나와야 할 회차를 이미 갖고 있으면 문제가 아니다.
    if (draws.length < old.length && old.length >= expectedLatest()) {
      return console.log(`변경 없음: ${old.length}회 (예비 자료는 아직 ${draws.length}회)`);
    }
    checkAgainst(old, draws);
    console.log('출처: 예비 자료');
  }
  const after = serialize(draws);
  if (after === before) return console.log(`변경 없음: ${draws.length}회`);
  await writeFile(FILE, after);
  console.log(`갱신: ${draws.length}회 (${draws.at(-1).date})`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
