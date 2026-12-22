// 화면과 무관한 계산만 모은 파일. 브라우저, 업데이트 스크립트, 테스트가 함께 쓴다.
// 회차 형식: { no, date: 'YYYY-MM-DD', nums: [6개 오름차순], bonus, ranks: [[1인당 당첨금, 당첨자 수] × 5] }

const FIRST_DRAW = Date.UTC(2002, 11, 7);
const DAY = 86400000;

export const drawDate = (no) => new Date(FIRST_DRAW + (no - 1) * 7 * DAY).toISOString().slice(0, 10);

/** 해당 날짜에 산 용지가 추첨되는 회차 (그날 또는 그 뒤 첫 토요일) */
export const drawNoForDate = (ymd) => Math.max(1, Math.ceil((Date.parse(ymd) - FIRST_DRAW) / (7 * DAY)) + 1);

/** 지금 시점에 결과가 나와 있어야 하는 최신 회차. 추첨 당일은 한국 시간 21시 30분부터 센다. */
export const expectedLatest = (now = Date.now()) =>
  Math.floor((now + 9 * 3600000 - 21.5 * 3600000 - FIRST_DRAW) / (7 * DAY)) + 1;

export const isGame = (g) =>
  Array.isArray(g) && g.length === 6 && new Set(g).size === 6 && g.every((n) => Number.isInteger(n) && n >= 1 && n <= 45);

/** 등수 1~5, 낙첨은 0 */
export function rankOf(game, draw) {
  const hit = game.filter((n) => draw.nums.includes(n)).length;
  if (hit === 6) return 1;
  if (hit === 5) return game.includes(draw.bonus) ? 2 : 3;
  return hit === 4 ? 4 : hit === 3 ? 5 : 0;
}

/** 전 회차와 비교. byRank[1..5]는 최신 회차부터 담긴다. best가 0이면 당첨 이력 없음 */
export function history(game, draws) {
  const byRank = [null, [], [], [], [], []];
  for (let i = draws.length - 1; i >= 0; i--) {
    const r = rankOf(game, draws[i]);
    if (r) byRank[r].push(draws[i]);
  }
  return { byRank, best: [1, 2, 3, 4, 5].find((r) => byRank[r].length) ?? 0 };
}

/** 직접 입력한 글을 게임으로 변환. 한 줄에 한 게임, 한 줄로 이어 쓰면 6개씩 끊는다. */
export function parseText(text) {
  const lines = text.split(/\n/).map((l) => (l.match(/\d+/g) ?? []).map(Number)).filter((l) => l.length);
  if (!lines.length) return { games: [], error: '번호를 입력하세요. 예: 3 12 19 27 33 41' };
  const games = [];
  for (const [i, line] of lines.entries()) {
    const at = lines.length > 1 ? `${i + 1}번째 줄: ` : '';
    const bad = line.find((n) => n < 1 || n > 45);
    if (bad !== undefined) return { games: [], error: `${at}${bad}은(는) 쓸 수 없습니다. 1부터 45까지만 입력하세요.` };
    if (line.length % 6) return { games: [], error: `${at}번호가 ${line.length}개입니다. 한 게임에 6개씩 입력하세요.` };
    for (let k = 0; k < line.length; k += 6) {
      const g = line.slice(k, k + 6);
      if (!isGame(g)) return { games: [], error: `${at}같은 번호가 두 번 들어 있습니다.` };
      games.push(g.sort((a, b) => a - b));
    }
  }
  if (games.length > 5) return { games: [], error: `한 번에 5게임까지 넣을 수 있습니다. 지금은 ${games.length}게임입니다.` };
  return { games, error: null };
}

/** 용지 QR 주소(...?v=1255q040814232731m...)에서 회차와 번호를 꺼낸다. 로또 용지가 아니면 null */
export function parseQR(text) {
  const m = /[?&]v=(\d{4})((?:[a-z]\d+)+)/i.exec(text);
  if (!m) return null;
  const games = [...m[2].matchAll(/[a-z](\d{12})/gi)]
    .map((g) => g[1].match(/\d\d/g).map(Number).sort((a, b) => a - b))
    .filter(isGame);
  return games.length ? { no: Number(m[1]), games: games.slice(0, 5) } : null;
}

/** 무작위 6개. 1등에 나온 조합은 다시 뽑는다. */
export function randomGame(draws, rand = Math.random) {
  const won = new Set(draws.map((d) => d.nums.join()));
  for (;;) {
    const pool = Array.from({ length: 45 }, (_, i) => i + 1);
    const g = Array.from({ length: 6 }, () => pool.splice(Math.floor(rand() * pool.length), 1)[0]).sort((a, b) => a - b);
    if (!won.has(g.join())) return g;
  }
}

/** 번호별 출현 횟수와 마지막 출현 뒤 지난 회차 수. last를 주면 최근 회차만 센다. */
export function stats(draws, last = 0) {
  const span = last ? draws.slice(-last) : draws;
  const latest = draws.at(-1).no;
  return Array.from({ length: 45 }, (_, i) => {
    const n = i + 1;
    const seen = draws.findLast((d) => d.nums.includes(n));
    return { n, count: span.filter((d) => d.nums.includes(n)).length, gap: seen ? latest - seen.no : latest };
  });
}
