import { drawNoForDate, history, isGame, parseQR, parseText, randomGame, rankOf, stats } from './lotto.js';

const $ = (id) => document.getElementById(id);
const NAMES = 'ABCDE';
const KEY = 'lotto-my-numbers';
const fmt = (n) => n.toLocaleString('ko-KR');
const day = (ymd) => ymd.split('-').map(Number).join('. ') + '.';

let draws = [];
let games = [[], [], [], [], []];
let cur = 0;
let shown = 0; // 회차 화면에 표시 중인 회차

/* 공통 조각 */
const color = (n) => `c${Math.min(5, Math.ceil(n / 10))}`;
const ball = (n, on = true) => `<span class="ball ${on ? color(n) : 'miss'}">${n}</span>`;
const badge = (r) => `<b class="badge r${r}">${r ? `${r}등` : '낙첨'}</b>`;
const balls = (nums) => `<div class="balls">${nums.map((n) => ball(n)).join('')}</div>`;
/** 당첨번호와 보너스. mine을 주면 맞은 번호만 색을 채운다. */
function drawBalls(d, mine) {
  const on = (n) => !mine || mine.includes(n);
  return `<div class="balls">${d.nums.map((n) => ball(n, on(n))).join('')}<span class="bonus">보너스 ${ball(d.bonus, on(d.bonus))}</span></div>`;
}
const prize = ([won, people]) => (people ? `${fmt(people)}명 당첨, 1인당 ${fmt(won)}원` : '당첨자 없음');

/* 내 번호 (이 기기에만 저장) */
function loadMine() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter(isGame) : [];
  } catch { return []; }
}
function saveMine(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; }
}
const isSaved = (g) => loadMine().some((m) => m.join() === g.join());

/* 번호판 */
function renderSlip() {
  const g = games[cur];
  $('tabs').innerHTML = games.map((x, i) =>
    `<button data-game="${i}" aria-pressed="${i === cur}" aria-label="${NAMES[i]} 게임, ${x.length}개 선택">${NAMES[i]}<small>${x.length}/6</small></button>`).join('');
  $('picked').textContent = g.length ? `${NAMES[cur]} 게임: ${g.join(', ')}` : `${NAMES[cur]} 게임에 넣을 번호 6개를 고르세요.`;
  for (const b of $('board').children) b.setAttribute('aria-pressed', g.includes(Number(b.dataset.n)));
}
const notice = (t = '') => { $('notice').textContent = t; };

function setGames(list) {
  games = Array.from({ length: 5 }, (_, i) => [...(list[i] ?? [])]);
  cur = 0;
  notice();
  renderSlip();
}

$('board').innerHTML = Array.from({ length: 45 }, (_, i) => `<button class="${color(i + 1)}" data-n="${i + 1}" aria-pressed="false">${i + 1}</button>`).join('');
$('board').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const n = Number(b.dataset.n), g = games[cur];
  if (g.includes(n)) g.splice(g.indexOf(n), 1);
  else if (g.length === 6) return notice('6개를 모두 골랐습니다. 바꾸려면 고른 번호를 다시 눌러 빼세요.');
  else { g.push(n); g.sort((a, b) => a - b); }
  notice();
  renderSlip();
});
$('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  cur = Number(b.dataset.game);
  notice();
  renderSlip();
  $('tabs').children[cur].focus();
});
$('clear').onclick = () => { games[cur] = []; notice(); renderSlip(); };
$('random').onclick = () => {
  if (!draws.length) return notice('당첨번호를 아직 불러오지 못했습니다.');
  games[cur] = randomGame(draws, () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32);
  notice();
  renderSlip();
};
$('typeform').onsubmit = (e) => {
  e.preventDefault();
  const { games: list, error } = parseText($('text').value);
  if (error) return notice(error);
  setGames(list);
  $('typing').open = false;
};

/* 조회 */
function resultHtml(g, name) {
  const { byRank, best } = history(g, draws);
  const verdict = best === 1 ? `1등에 당첨된 적이 있습니다`
    : best ? `1등은 없고, 최고 ${best}등입니다` : '5등 안에 든 적이 없습니다';
  const total = byRank.slice(1).reduce((s, l) => s + l.length, 0);
  const rows = [1, 2, 3, 4, 5].map((r) => {
    const list = byRank[r];
    if (!list.length) return `<div class="rank none"><span class="badge">${r}등</span><span>없음</span></div>`;
    return `<details class="rank"${r === best ? ' open' : ''}><summary>${badge(r)}<b>${list.length}번</b></summary><ul class="hits">${list.map((d) =>
      `<li><div class="row"><b>${d.no}회</b><span>${day(d.date)}</span></div>${drawBalls(d, g)}<div>${r}등 ${prize(d.ranks[r - 1])}</div></li>`).join('')}</ul></details>`;
  }).join('');
  const saved = isSaved(g);
  return `<article class="result card"><div class="top"><h3>${name}</h3><button class="btn small${saved ? '' : ' accent'}" data-save="${g.join()}" ${saved ? 'disabled' : ''}>${saved ? '저장됨' : '내 번호에 저장'}</button></div>
    ${balls(g)}<p class="verdict">${verdict}</p><p class="sub">${fmt(draws.length)}회 추첨 중 ${total}번 5등 이상에 들었습니다.</p><div class="ranks">${rows}</div></article>`;
}

function ticketHtml(no, list) {
  const d = draws[no - 1];
  if (!d) return `<div class="ticket card"><p>${no}회 용지</p><p class="verdict">아직 추첨 전이거나 결과가 없습니다</p><p>아래는 지난 회차 기록입니다.</p></div>`;
  const ranks = list.map((g) => rankOf(g, d));
  const wins = ranks.filter(Boolean);
  const sum = wins.reduce((s, r) => s + d.ranks[r - 1][0], 0);
  const verdict = !wins.length ? '아쉽지만 낙첨입니다'
    : wins.length === 1 ? `${wins[0]}등 당첨! ${fmt(sum)}원` : `최고 ${Math.min(...wins)}등! ${wins.length}게임 총 ${fmt(sum)}원`;
  return `<div class="ticket card ${wins.length ? `win r${Math.min(...wins)}` : 'lose'}"><p>${no}회 용지 결과</p><p class="verdict">${verdict}</p><ul>${ranks.map((r, i) =>
    `<li${r ? ' class="hit"' : ''}><span>${NAMES[i]} 게임</span><span>${r ? `${badge(r)} ${fmt(d.ranks[r - 1][0])}원` : '낙첨'}</span></li>`).join('')}</ul></div>`;
}

function search(ticketNo) {
  if (!draws.length) return notice('당첨번호를 아직 불러오지 못했습니다.');
  const half = games.findIndex((g) => g.length && g.length < 6);
  if (half >= 0) {
    cur = half;
    renderSlip();
    return notice(`${NAMES[half]} 게임에 번호가 ${6 - games[half].length}개 더 필요합니다.`);
  }
  const full = games.map((g, i) => [g, i]).filter(([g]) => g.length);
  if (!full.length) return notice('조회할 번호 6개를 먼저 고르세요.');
  notice();
  $('results').innerHTML = (ticketNo ? ticketHtml(ticketNo, full.map(([g]) => g)) : '') + full.map(([g, i]) => resultHtml(g, `${NAMES[i]} 게임`)).join('');
  $('results').focus({ preventScroll: true });
  $('results').scrollIntoView();
}
$('go').onclick = () => search();
$('results').addEventListener('click', (e) => {
  const b = e.target.closest('[data-save]');
  if (!b) return;
  const g = b.dataset.save.split(',').map(Number);
  if (!isSaved(g) && !saveMine([...loadMine(), g])) { b.textContent = '저장할 수 없음'; return; }
  b.textContent = '저장됨';
  b.classList.remove('accent');
  b.disabled = true;
});

/* 내 번호 */
function renderMine() {
  const list = loadMine();
  if (!list.length) {
    $('minelist').innerHTML = '<div class="empty card"><p>저장한 번호가 없습니다. 번호를 조회한 뒤 저장하면 새 회차가 나올 때마다 결과를 여기서 볼 수 있습니다.</p><button class="btn main" data-goto="search">번호 조회하기</button></div>';
    return;
  }
  const d = draws.at(-1);
  if (!d) { $('minelist').innerHTML = '<p>당첨번호를 불러오지 못했습니다.</p>'; return; }
  $('minelist').innerHTML = `<div class="sheet card"><div class="row"><b>최신 ${d.no}회</b><span>${day(d.date)}</span></div>${drawBalls(d)}</div>` + list.map((g, i) => {
    const r = rankOf(g, d), { best, byRank } = history(g, draws);
    return `<article class="result card">${drawBallsMine(g, d)}<p class="verdict">${d.no}회 ${badge(r)}${r ? ` ${fmt(d.ranks[r - 1][0])}원` : ''}</p>
      <p class="sub">${best ? `역대 최고 ${best}등, ${byRank[best].length}번` : '5등 안에 든 적 없음'}</p>
      <div class="tools"><button class="btn" data-look="${i}">전체 기록 보기</button><button class="btn danger" data-del="${i}">삭제</button></div></article>`;
  }).join('') + '<p class="hint" style="margin-top:14px">번호는 이 기기의 브라우저에만 저장됩니다.</p>';
}
const drawBallsMine = (g, d) => `<div class="balls">${g.map((n) => ball(n, d.nums.includes(n) || (n === d.bonus && rankOf(g, d) === 2))).join('')}</div>`;
$('minelist').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const list = loadMine();
  if (b.dataset.goto) return show('search');
  if (b.dataset.look) { setGames([list[b.dataset.look]]); show('search'); return search(); }
  if (b.dataset.del && confirm(`${list[b.dataset.del].join(', ')} 번호를 삭제할까요?`)) {
    list.splice(b.dataset.del, 1);
    saveMine(list);
    renderMine();
  }
});

/* 회차 */
function renderDraw(no) {
  if (!draws.length) { $('drawview').innerHTML = '<p>당첨번호를 불러오지 못했습니다.</p>'; return; }
  shown = Math.min(Math.max(1, no), draws.length);
  const d = draws[shown - 1];
  $('drawno').value = shown;
  $('drawdate').value = d.date;
  $('prev').disabled = shown === 1;
  $('next').disabled = shown === draws.length;
  $('drawview').innerHTML = `<div class="sheet card"><div class="row"><h3>${d.no}회</h3><span>${day(d.date)}</span></div>${drawBalls(d)}
    <table><thead><tr><th>등수</th><th>당첨자</th><th>1인당 당첨금</th></tr></thead><tbody>${d.ranks.map(([won, people], i) =>
      `<tr><td>${badge(i + 1)}</td><td>${people ? `${fmt(people)}명` : '없음'}</td><td>${people ? `${fmt(won)}원` : '이월'}</td></tr>`).join('')}</tbody></table></div>`;
}
$('drawno').onchange = (e) => renderDraw(Math.trunc(Number(e.target.value)) || shown);
$('drawdate').onchange = (e) => { if (e.target.value) renderDraw(drawNoForDate(e.target.value)); };
$('prev').onclick = () => renderDraw(shown - 1);
$('next').onclick = () => renderDraw(shown + 1);

/* 통계 */
function renderStats() {
  if (!draws.length) return;
  const key = $('sort').value;
  const list = stats(draws, Number($('span').value));
  const max = Math.max(...list.map((x) => x.count));
  if (key !== 'n') list.sort((a, b) => b[key] - a[key] || a.n - b.n);
  $('statrows').innerHTML = list.map((x) =>
    `<tr><td>${ball(x.n)}</td><td><div class="bar"><div><i style="width:${(x.count / max) * 100}%"></i></div>${x.count}번</div></td><td>${x.gap ? `${x.gap}회 전` : '최신 회차'}</td></tr>`).join('');
}
$('span').onchange = $('sort').onchange = renderStats;

/* QR 스캔 */
let stream = null;
let scanning = 0;
let jsqr = null;
const loadReader = () => (jsqr ??= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = 'vendor/jsQR.js';
  s.onload = () => ok(window.jsQR);
  s.onerror = () => { jsqr = null; s.remove(); no(new Error('reader')); };
  document.head.append(s);
}));
function readFrame(reader, src, w, h) {
  const k = Math.min(1, 1200 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, 0, 0, c.width, c.height);
  return reader(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data ?? null;
}
function useQR(text) {
  const t = parseQR(text);
  if (!t) { $('camstatus').textContent = '로또 용지의 QR이 아닙니다. 용지 오른쪽 위의 QR을 비춰 주세요.'; return false; }
  $('camera').close();
  setGames(t.games);
  search(t.no);
  return true;
}
function stopCamera() {
  scanning++;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  $('video').srcObject = null;
}
$('scan').onclick = async () => {
  const id = ++scanning;
  $('camstatus').textContent = '카메라를 켜는 중입니다.';
  $('camera').showModal();
  try {
    const reader = await loadReader();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('camera');
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
    if (id !== scanning) return s.getTracks().forEach((t) => t.stop());
    stream = s;
    const v = $('video');
    v.srcObject = s;
    await v.play();
    $('camstatus').textContent = '용지의 QR을 화면 가운데에 맞춰 주세요.';
    const tick = () => {
      if (id !== scanning) return;
      const text = v.videoWidth ? readFrame(reader, v, v.videoWidth, v.videoHeight) : null;
      if (text && useQR(text)) return;
      setTimeout(tick, 200);
    };
    tick();
  } catch (e) {
    if (id !== scanning) return;
    $('camstatus').textContent = e.message === 'reader'
      ? 'QR 판독기를 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 여세요.'
      : '카메라를 쓸 수 없습니다. 브라우저의 카메라 권한을 허용하거나 용지 사진을 골라 주세요.';
  }
};
$('photo').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const reader = await loadReader();
    const img = await createImageBitmap(file);
    const text = readFrame(reader, img, img.width, img.height);
    if (text) useQR(text);
    else $('camstatus').textContent = '사진에서 QR을 찾지 못했습니다. QR이 크고 선명하게 나온 사진을 골라 주세요.';
  } catch { $('camstatus').textContent = '이 사진은 읽을 수 없습니다. 다른 사진을 골라 주세요.'; }
};
$('camclose').onclick = () => $('camera').close();
$('camera').addEventListener('close', stopCamera);

/* 화면 전환 */
function show(view) {
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== view;
  for (const b of document.querySelectorAll('nav button')) {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (view === 'mine') renderMine();
  if (view === 'draws') renderDraw(shown || draws.length);
  if (view === 'stats') renderStats();
  scrollTo(0, 0);
}
document.querySelector('nav').addEventListener('click', (e) => { const v = e.target.dataset.view; if (v) show(v); });

/* 시작. 앱을 켜 둔 채 새 회차가 나와도 다시 볼 때 갱신한다. */
async function load() {
  try {
    const res = await fetch('data/draws.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    const next = await res.json();
    const isNew = next.length !== draws.length;
    draws = next;
    const d = draws.at(-1);
    $('latest').textContent = `1회부터 ${d.no}회(${day(d.date)})까지 비교합니다.`;
    $('drawno').max = d.no;
    if (isNew) {
      if (!$('mine').hidden) renderMine();
      if (!$('stats').hidden) renderStats();
      if (!$('draws').hidden) renderDraw(shown || d.no);
    }
  } catch {
    if (!draws.length) $('latest').textContent = '당첨번호를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침하세요.';
  }
}
renderSlip();
load();
let checked = Date.now();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - checked > 600000) { checked = Date.now(); load(); }
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
