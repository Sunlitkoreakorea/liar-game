import * as C from './core.js?v=1';
import { WORDS } from './words.js?v=3';
import * as fx from './fx.js?v=8';
import { app, esc, setUrl, toast, copyLink, setFill, onceIn, bindHold, barHtml, openSettings, startShell } from './shell.js?v=8';

const COL = 'liar', MIN = 3, MAX = 30;
const CATS = Object.keys(WORDS);
const TRIES = 3, GOALS = [0, 5, 10, 15];
// 승점: 라이어가 안 잡히면 2, 잡혔지만 제시어를 맞히면 1. 시민이 이기면 라이어를 찍은 사람만 1
const PT = { hide: 2, escape: 1, hit: 1 };
const nameOfWord = w => w.split('/')[0];
const V3_KEY = 'liar-3d';
const EVENTS = ['liar-start', 'liar-vote', 'liar-caught', 'liar-wrong', 'liar-kill', 'liar-escape'];

const st = {
  me: null, R: null, code: '', secret: null, secretOff: null, hidden: null,
  key: '', ph: '', last: null, done: new Set(), recent: []
};
if (C.EMU) window.__st = st;
const once = onceIn(st.done);
let T3 = null, tLoad = null;   // 3D 원탁

const shell = startShell({
  col: COL, max: MAX, nameKey: 'liar-name',
  hero: `<div class="hero"><h1>라이어<br>게임</h1>
    <div class="deck" aria-hidden="true"><i></i><i></i><i class="r"></i></div></div>`,
  init: () => ({
    set: { cat: '랜덤', mode: 'normal', rounds: 1, tries: 3, goal: 0 },
    order: [], turn: 0, rounds: 1, clues: [], cat: '', caught: null, votes: {}, res: null,
    try: 1, tries: 3, misses: [], scores: {}
  }),
  signedIn: u => { st.me = u; },
  enter,
  onHome: () => { st.key = 'home'; fx.bgm(null); if (T3) T3.unmount(); }
});
shell.boot();

/* ---------- 방 ---------- */

function enter(code) {
  Object.assign(st, { code, key: '', hidden: null, secret: null, last: null });
  st.done.clear();
  setUrl(code);
  fx.fx.preload(EVENTS);
  st.R = C.watchRoom(COL, code, st.me, render, e => toast(C.errText(e)), () => leftRoom('방장이 내보냈습니다'));
  st.secretOff = C.onSnapshot(C.doc(C.db, COL, code, 'secret', st.me), s => {
    st.secret = s.exists() ? s.data() : null;
    render();
  }, () => {});
}

function leftRoom(msg = '') {
  if (st.secretOff) st.secretOff();
  st.secretOff = null;
  st.R = null;
  setUrl('');
  shell.home(msg, '');
}

const R = () => st.R;
const room = () => st.R && st.R.room;
const P = () => (st.R ? st.R.players : {});
const nameOf = u => (P()[u] ? P()[u].name : '나간 사람');
const isOut = u => !P()[u] || P()[u].out;
const amHost = () => !!st.R && st.R.isHost();
const inGame = () => (room().order || []).includes(st.me);
const mySecret = () => (st.secret && st.secret.g === room().g ? st.secret : null);

/* ---------- 그리기 ---------- */

const SCREENS = {
  lobby: [lobbyHtml, fillLobby], clue: [clueHtml, fillClue], vote: [voteHtml, fillVote],
  guess: [guessHtml, fillGuess], result: [resultHtml, fillResult]
};

function render() {
  if (!st.R) return;
  const r = room();
  if (!r) {
    if (st.key !== 'gone') { st.key = 'gone'; app.innerHTML = '<p class="dim pad">방을 불러오는 중</p>'; }
    return;
  }
  if (amHost()) direct(r);
  scenes(r);
  const scr = SCREENS[r.phase];
  if (!scr) return;
  const myTurn = r.phase === 'clue' && turnPlayer() === st.me;
  const caughtMe = r.phase === 'guess' && r.caught === st.me;
  const key = [r.phase, r.g, myTurn ? 'T' + r.turn : '', caughtMe ? 'C' : ''].join(':');
  if (key !== st.key) {
    st.key = key;
    // 단계가 바뀌면 맨 위부터 보이게
    const ph = `${r.phase}:${r.g}`;
    if (st.ph !== ph) { st.ph = ph; scrollTo(0, 0); }
    app.innerHTML = barHtml('라이어 게임', st.code) + scr[0](r);
    bindHold(16);
    mountTable();
    for (const [id, send] of [['clue', sendClue], ['guess', sendGuess]]) {
      const el = document.getElementById(id);
      if (el) { el.focus(); el.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) send(); }); }
    }
  }
  scr[1](r);
  feedTable(r);
}

// 두 칸 배치: PC에서는 오른쪽에 기록이 붙고, 휴대폰에서는 아래로 이어진다
const cols = (cls, main, side) => `<section class="${cls} cols"><div class="main">${main}</div><aside class="side">${side}</aside></section>`;

/* 대기실 */

function lobbyHtml() {
  return cols('lobby', `
    <div class="bigcode"><span>${esc(st.code)}</span><button class="chip" data-act="copy">초대 링크 복사</button></div>
    <h2 class="label" data-fill="count"></h2>
    <ul class="people" data-fill="people"></ul>`, `
    <div data-fill="settings"></div>
    <div class="foot" data-fill="start"></div>`);
}

const triesOf = s => s.tries || TRIES;
const goalOf = s => s.goal || 0;
const scoreOf = (r, u) => (r.scores && r.scores[u]) || 0;

// 방 설정. 모두에게 똑같이 보이고 방장만 누를 수 있다
function setHtml(s, can) {
  const off = can ? '' : 'disabled';
  const opt = (k, v, label, on) => `<button class="opt${on ? ' on' : ''}" data-act="set" data-k="${k}" data-v="${esc(v)}" ${off}>${esc(label)}</button>`;
  const step = (k, label, v, hi) => `<div><h2 class="label">${label}</h2><div class="stepper">
      <button data-act="step" data-k="${k}" data-d="-1" data-hi="${hi}" ${v <= 1 ? 'disabled' : off} aria-label="${label} 줄이기">−</button><b>${v}</b><button data-act="step" data-k="${k}" data-d="1" data-hi="${hi}" ${v >= hi ? 'disabled' : off} aria-label="${label} 늘리기">+</button></div></div>`;
  return `<div class="${can ? '' : 'locked'}">
    <div class="setting"><h2 class="label">주제</h2><div class="opts">
      ${['랜덤', ...CATS].map(c => opt('cat', c, c, s.cat === c)).join('')}</div></div>
    <div class="setting"><h2 class="label">모드</h2><div class="opts">
      ${opt('mode', 'normal', '일반', s.mode === 'normal')}${opt('mode', 'fool', '바보', s.mode === 'fool')}</div></div>
    <div class="setting pair">
      ${step('rounds', '설명 바퀴 수', s.rounds, 3)}
      ${step('tries', '투표 기회', triesOf(s), 5)}</div>
    <div class="setting"><h2 class="label">승점제</h2><div class="opts">
      ${GOALS.map(g => opt('goal', g, g ? `${g}점` : '끔', goalOf(s) === g)).join('')}</div>
      ${goalOf(s) ? `<p class="pts">안 잡힌 라이어 ${PT.hide}, 잡혀도 제시어를 맞힌 라이어 ${PT.escape}, 시민이 이기면 라이어를 찍은 사람 ${PT.hit}</p>` : ''}</div>
  </div>`;
}

function fillLobby(r) {
  const act = R().active();
  setFill('count', `참가자 ${act.length}`);
  setFill('people', act.map(u => `<li>
      <span class="nm">${esc(nameOf(u))}</span>
      ${u === r.host ? '<span class="tag">방장</span>' : ''}
      ${u === st.me ? '<span class="tag dim">나</span>' : ''}
      ${goalOf(r.set) ? `<span class="pt">${scoreOf(r, u)}점</span>` : ''}
      ${amHost() && u !== st.me ? `<button class="kick" data-act="kick" data-u="${u}" aria-label="내보내기">×</button>` : ''}
    </li>`).join(''));
  const s = r.set, host = amHost();
  setFill('settings', setHtml(s, host));
  setFill('start', host
    ? `<button class="btn" data-act="start" ${act.length < MIN ? 'disabled' : ''}>${act.length < MIN ? `${MIN}명부터 시작` : '시작'}</button>`
    : '<p class="dim center">대기 중</p>');
}

/* 제시어 카드: 누르고 있는 동안만 보인다 */

function cardHtml() {
  if (!inGame()) return '<div class="card spect"><span>관전 중</span></div>';
  return `<div class="card" data-hold tabindex="0">
    <div class="inner">
      <div class="back"><span>길게 눌러 확인</span></div>
      <div class="face" data-fill="face"></div>
    </div>
  </div>`;
}

function faceHtml() {
  const s = mySecret();
  if (!s) return '<span class="dim">받는 중</span>';
  if (s.word === null) return `<span class="liar">라이어</span><small>주제 ${esc(s.cat)}</small>`;
  return `<span class="word${s.word.length > 8 ? ' long' : ''}">${esc(s.word)}</span><small>주제 ${esc(s.cat)}</small>`;
}

/* 원탁: 나는 앞쪽 가운데, 나머지는 둘레에 앉는다. 3D를 못 쓰면 납작한 자리표를 대신 보여준다 */

const v3 = () => localStorage.getItem(V3_KEY) !== 'off';

function tableHtml(r) {
  return `<div class="table3d${v3() ? ' wait' : ''}" data-table>
    <div class="felt"><span>${esc(r.cat)}</span></div>
    <div class="seats" data-fill="seats"></div>
  </div>`;
}

function flip3d() {
  localStorage.setItem(V3_KEY, v3() ? 'off' : 'on');
  st.key = '';
  render();
  return v3();
}

async function mountTable() {
  if (!v3() || !app.querySelector('[data-table]')) { if (T3) T3.unmount(); return; }
  if (!tLoad) tLoad = import('./people.js?v=2').then(m => m.createPeople()).catch(e => { console.error('people', e); return null; });
  const t = await tLoad;
  const slot = app.querySelector('[data-table]');
  if (!slot || !v3()) return;
  if (!t) { slot.classList.remove('wait'); return; }
  T3 = t;
  if (C.EMU) window.__t = t;
  slot.classList.replace('wait', 'has3d');
  T3.mount(slot);
  feedTable(room());
}

function feedTable(r) {
  if (!T3 || !r || !app.querySelector('.has3d')) return;
  const c = lastClue(r);
  T3.update({
    topic: r.cat,
    people: r.order.map(u => ({ u, name: nameOf(u), me: u === st.me, out: !!isOut(u), voted: r.phase === 'vote' && !!votedNow(r, u) })),
    speaker: turnPlayer(),
    said: c && c.t !== null ? { u: c.u, t: c.t, k: `${r.g}:${r.clues.length}` } : null
  });
}

function seatsHtml(r, mode) {
  const n = r.order.length;
  const me = Math.max(0, r.order.indexOf(st.me));
  const last = lastClue(r);
  const speaking = mode === 'clue' ? turnPlayer() : null;
  return r.order.map((u, i) => {
    const a = Math.PI / 2 + ((i - me) / n) * Math.PI * 2;
    const x = 50 + 41 * Math.cos(a), y = 47 + 37 * Math.sin(a);
    const depth = (Math.sin(a) + 1) / 2;
    const below = Math.sin(a) < -0.2;   // 뒤쪽 자리는 말풍선을 아래(테이블 쪽)로
    const side = x < 32 ? ' l' : x > 68 ? ' r' : '';   // 양끝 자리는 말풍선을 안쪽으로
    let bub = '';
    if (last && last.u === u && last.t !== null) bub = `<span class="bub${below ? ' down' : ''}${side}">${esc(last.t)}</span>`;
    else if (speaking === u && !(last && last.u === u)) bub = `<span class="bub dots${below ? ' down' : ''}"><i></i><i></i><i></i></span>`;
    const voted = mode === 'vote' && votedNow(r, u);
    const nm = nameOf(u);
    return `<div class="seat${speaking === u ? ' now' : ''}${u === st.me ? ' me' : ''}${isOut(u) ? ' out' : ''}" data-seat="${u}"
      style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;--s:${((0.74 + depth * 0.26) * Math.max(0.62, Math.min(1, 14 / n))).toFixed(2)};z-index:${bub ? 99 : Math.round(depth * 50) + 1}">
      <span class="av">${esc([...nm][0] || '?')}</span><span class="nm">${esc(nm)}</span>${voted ? '<span class="vc"></span>' : ''}${bub}</div>`;
  }).join('');
}

// 내 표가 내 자리에서 고른 사람 자리로 날아간다
function flyVote(to) {
  const spot = u => {
    if (app.querySelector('.has3d')) return T3.at(u);
    const el = app.querySelector(`[data-seat="${u}"] .av`), q = el && el.getBoundingClientRect();
    return q && { x: q.left + q.width / 2, y: q.top + q.height / 2 };
  };
  const a = spot(st.me), b = spot(to);
  if (!a || !b || !document.body.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = document.createElement('div');
  el.className = 'flycard';
  el.style.left = `${a.x - 14}px`;
  el.style.top = `${a.y - 19}px`;
  document.body.appendChild(el);
  const dx = b.x - a.x, dy = b.y - a.y;
  el.animate([
    { transform: 'translate(0,0) rotateX(0) rotateZ(0) scale(1)', opacity: 1 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 60}px) rotateX(180deg) rotateZ(200deg) scale(1.5)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) rotateX(360deg) rotateZ(380deg) scale(.6)`, opacity: 0 }
  ], { duration: 700, easing: 'cubic-bezier(.3,.7,.4,1)' }).onfinish = () => el.remove();
}

/* 설명 */

const tryOf = r => r.try || 1;
const missed = r => r.misses || [];
const cleared = (r, u) => missed(r).some(m => m.pick === u);   // 지목됐지만 시민으로 밝혀진 사람
const chance = r => (r.tries > 1 ? `투표 기회 ${tryOf(r)} / ${r.tries}` : '');

// 방금 한 말. 투표가 빗나가 다시 돌 때는 새로 시작한다
function lastClue(r) {
  if (r.phase !== 'clue' || !r.clues.length) return null;
  if (tryOf(r) > 1 && r.turn === (r.rounds - 1) * r.order.length) return null;
  return r.clues[r.clues.length - 1];
}

// 모두 말했지만 마지막 말을 읽는 중
const allSaid = r => r.phase === 'clue' && r.turn >= r.order.length * r.rounds;

function turnPlayer() {
  const r = room();
  if (!r || r.phase !== 'clue' || !r.order.length || allSaid(r)) return null;
  return r.order[r.turn % r.order.length];
}

function clueHtml(r) {
  const mine = turnPlayer() === st.me;
  return cols('play', `
    <div class="topline"><span>주제 <b>${esc(r.cat)}</b></span><span data-fill="round"></span></div>
    ${cardHtml()}
    ${tableHtml(r)}
    ${mine ? `<div class="say">
      <input id="clue" maxlength="40" autocomplete="off" placeholder="제시어 설명 한마디">
      <button class="btn" data-act="clue">말하기</button></div>` : ''}
    <div class="foot" data-fill="host"></div>`, `
    <h2 class="label">설명</h2>
    <ol class="turns" data-fill="turns"></ol>`);
}

function turnsHtml(r, live) {
  const n = r.order.length;
  return r.order.map((u, idx) => {
    const cells = [];
    for (let k = 0; k < r.rounds; k++) {
      const i = k * n + idx;
      if (i < r.clues.length) {
        const c = r.clues[i];
        cells.push(c.t === null ? '<span class="clue skip">넘어감</span>' : `<span class="clue">${esc(c.t)}</span>`);
      } else if (live && i === r.turn) {
        cells.push('<span class="clue now">말하는 중</span>');
      }
    }
    const now = live && r.order[r.turn % n] === u && r.turn < n * r.rounds;
    return `<li class="${now ? 'now' : ''}${isOut(u) ? ' out' : ''}">
      <span class="no">${idx + 1}</span>
      <span class="nm">${esc(nameOf(u))}${u === st.me ? ' <em>나</em>' : ''}</span>
      <span class="clues">${cells.join('')}</span></li>`;
  }).join('');
}

function fillClue(r) {
  const n = r.order.length;
  setFill('face', faceHtml());
  setFill('round', tryOf(r) > 1 ? chance(r) : `${Math.min(r.rounds, Math.floor(r.turn / n) + 1)} / ${r.rounds} 바퀴`);
  setFill('turns', turnsHtml(r, true));
  // PC에서 목록이 길면 지금 말하는 사람이 보이게 따라간다
  const now = app.querySelector('.turns li.now'), side = now && now.closest('.side'), at = `${r.g}:${r.turn}`;
  if (side && st.turnAt !== at && side.scrollHeight > side.clientHeight) side.scrollTop += now.getBoundingClientRect().top - side.getBoundingClientRect().top - side.clientHeight / 2;
  st.turnAt = at;
  setFill('seats', seatsHtml(r, 'clue'));
  setFill('host', !amHost() ? '' : allSaid(r) ? '<button class="btn line" data-act="tovote">투표 시작</button>'
    : `<button class="btn line" data-act="skip">${esc(nameOf(turnPlayer()))} 차례 넘기기</button>`);
}

async function sendClue() {
  const el = document.getElementById('clue');
  const r = room();
  if (!el || !r) return;
  const t = el.value.trim().replace(/\s+/g, ' ');
  if (!t) return el.focus();
  if (turnPlayer() !== st.me) return;
  el.disabled = true;
  try {
    await C.updateDoc(R().ref('players', st.me), { clue: { g: r.g, i: r.turn, t: t.slice(0, 40) } });
  } catch (e) { el.disabled = false; toast(C.errText(e)); }
}

/* 투표 */

function voteHtml(r) {
  return cols('play', `
    <div class="topline"><span>라이어 투표${r.tries > 1 ? ` <b>${tryOf(r)} / ${r.tries}</b>` : ''}</span><span data-fill="count"></span></div>
    ${cardHtml()}
    ${tableHtml(r)}
    <div class="grid" data-fill="vote"></div>
    <div class="foot" data-fill="host"></div>`, `
    <h2 class="label">설명</h2>
    <ol class="turns" data-fill="turns"></ol>`);
}

const voters = r => r.order.filter(u => !isOut(u));
function votedNow(r, u) { const v = P()[u] && P()[u].vote; return v && v.g === r.g && (v.n || 1) === tryOf(r) ? v.t : null; }

function fillVote(r) {
  const vs = voters(r);
  setFill('face', faceHtml());
  setFill('count', `${vs.filter(u => votedNow(r, u)).length} / ${vs.length}`);
  const my = votedNow(r, st.me);
  const can = inGame() && !isOut(st.me);
  setFill('vote', r.order.filter(u => !isOut(u)).map(u =>
    `<button class="pick${my === u ? ' on' : ''}" data-act="vote" data-u="${u}" ${can && !cleared(r, u) ? '' : 'disabled'}>${esc(nameOf(u))}${cleared(r, u) ? ' <small>시민</small>' : u === st.me ? ' <small>나</small>' : ''}</button>`).join(''));
  setFill('turns', turnsHtml(r, false));
  setFill('seats', seatsHtml(r, 'vote'));
  setFill('host', amHost() ? '<button class="btn line" data-act="closevote">투표 마감</button>' : '');
}

/* 정답 맞히기 */

function guessHtml(r) {
  if (r.caught === st.me) {
    return `<section class="play narrow">
      <div class="verdict liarc">들켰습니다</div>
      <p class="sub">시민들의 제시어는?</p>
      <div class="say">
        <input id="guess" maxlength="20" autocomplete="off" placeholder="제시어">
        <button class="btn" data-act="guess">정답</button></div>
    </section>`;
  }
  return `<section class="play narrow">
    <div class="verdict">${esc(nameOf(r.caught))}</div>
    <p class="sub">라이어가 맞습니다. 제시어를 맞히는 중</p>
    ${cardHtml()}
    <div class="foot" data-fill="host"></div>
  </section>`;
}

function fillGuess(r) {
  if (r.caught !== st.me) setFill('face', faceHtml());
  setFill('host', amHost() ? '<button class="btn line" data-act="noguess">답 없이 끝내기</button>' : '');
}

/* 사건 영상과 소리 */

function scenes(r) {
  fx.bgm(r.phase === 'result' ? null : 'liar');
  // 게임을 시작하면 판 번호가 오르므로, 대기실에서 넘어온 경우는 판 번호가 달라도 같은 흐름으로 본다
  const L = st.last;
  const from = L && L.code === st.code && (L.g === r.g || L.phase === 'lobby') ? L.phase : null;
  st.last = { code: st.code, g: r.g, phase: r.phase };
  if (!from || from === r.phase) return;
  const x = r.res, seed = `${st.code}:${r.g}${tryOf(r) > 1 ? ':' + tryOf(r) : ''}`;
  const play = (ev, title, sub) => fx.play({ ev, seed, title, sub, line: ev });
  if (from === 'lobby' && r.phase === 'clue') return play('liar-start', r.cat, '주제');
  if (from === 'clue' && r.phase === 'vote') return play('liar-vote', '투표');
  if (from === 'vote' && r.phase === 'guess') return play('liar-caught', nameOf(r.caught), '라이어');
  if (from === 'vote' && r.phase === 'clue') {
    const m = missed(r)[missed(r).length - 1], left = `남은 기회 ${r.tries - tryOf(r) + 1}`;
    if (m && m.pick) return play('liar-wrong', nameOf(m.pick), `시민이었습니다. ${left}`);
    toast(`${m && m.tie ? '동점' : '투표 없음'}. ${left}`);
    return fx.voice('liar-none');
  }
  if (r.phase !== 'result' || !x) return;
  if (from === 'vote') return x.pick ? play('liar-wrong', nameOf(x.pick), '시민이었습니다') : fx.voice('liar-none');
  if (from === 'guess') {
    if (x.win === 'liar') return play('liar-escape', nameOf(x.liar), `정답 ${x.word}`);
    return play('liar-kill', nameOf(x.liar), x.guess === null ? '답 없음' : `오답 ${x.guess}`);
  }
}

/* 결과 */

function resultHtml() {
  return cols('play', `
    <div data-fill="res"></div>
    <div class="foot" data-fill="host"></div>`, `
    <div data-fill="resside"></div>`);
}

function fillResult(r) {
  const x = r.res;
  if (!x) return;
  const liarWin = x.win === 'liar';
  const guessed = x.guess !== undefined && x.pick === x.liar;
  const ms = missed(r), miss = m => (m.pick ? `${nameOf(m.pick)}, 시민` : m.tie ? '동점' : '투표 없음');
  const why = x.left ? '라이어가 나감' : guessed
    ? (x.guess === null ? '답을 내지 못함' : (liarWin ? '제시어를 맞힘' : '제시어를 틀림'))
    : ms.length > 1 ? `투표 ${ms.length}번 모두 빗나감` : (x.pick ? `${nameOf(x.pick)} 지목` : (x.tie ? '동점' : '투표 없음'));
  const votes = r.votes || {};
  const tally = {};
  Object.values(votes).forEach(t => { tally[t] = (tally[t] || 0) + 1; });
  const from = u => r.order.filter(v => votes[v] === u).map(v => esc(nameOf(v))).join(', ');
  const rows = r.order.slice().sort((a, b) => (tally[b] || 0) - (tally[a] || 0)).map(u => `<li>
      <span class="nm">${esc(nameOf(u))}${u === x.liar ? ' <b class="red">라이어</b>' : ''}</span>
      <span class="dim">${from(u)}</span>
      <span class="n">${tally[u] || 0}</span></li>`).join('');
  setFill('res', `
    <div class="reveal"><div class="inner">
      <div class="back"></div>
      <div class="face"><small>라이어</small><b>${esc(nameOf(x.liar))}</b></div>
    </div></div>
    <div class="verdict ${liarWin ? 'liarc' : ''}">${liarWin ? '라이어 승리' : '시민 승리'}</div>
    <p class="sub">${esc(why)}</p>
    ${x.final ? `<div class="champ"><small>우승</small><b>${x.final.map(u => esc(nameOf(u))).join(', ')}</b></div>` : ''}
    <dl class="facts">
      <dt>라이어</dt><dd>${esc(nameOf(x.liar))}</dd>
      <dt>제시어</dt><dd>${esc(x.word)}</dd>
      ${x.fool ? `<dt>라이어 단어</dt><dd>${esc(x.fool)}</dd>` : ''}
      ${guessed ? `<dt>라이어의 답</dt><dd>${x.guess === null ? '없음' : esc(x.guess)}</dd>` : ''}
      ${r.tries > 1 ? ms.map((m, i) => `<dt>투표 ${i + 1}</dt><dd>${esc(miss(m))}</dd>`).join('') : ''}
    </dl>`);
  const champ = x.final || [];
  setFill('resside', `${x.gain ? `
    <h2 class="label">승점 <span>${x.goal}점까지</span></h2>
    <ul class="tally score">${r.order.filter(u => !isOut(u) || scoreOf(r, u)).sort((a, b) => scoreOf(r, b) - scoreOf(r, a)).map(u => `<li>
      <span class="nm">${esc(nameOf(u))}${champ.includes(u) ? ' <b class="red">우승</b>' : ''}</span>
      <span class="dim">${x.gain[u] ? `+${x.gain[u]}` : ''}</span>
      <span class="n">${scoreOf(r, u)}</span></li>`).join('')}</ul>` : ''}
    <h2 class="label">${ms.length && r.tries > 1 ? '마지막 투표' : '투표'}</h2>
    <ul class="tally">${rows}</ul>
    <h2 class="label">설명</h2>
    <ol class="turns">${turnsHtml(r, false)}</ol>`);
  setFill('host', amHost() ? '<button class="btn" data-act="lobby">' + (x.final ? '새로 시작' : '다음 판') + '</button>' : '<p class="dim center">대기 중</p>');
}

/* ---------- 버튼 ---------- */

app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled || !st.R) return;
  const a = b.dataset.act;
  try {
    if (a === 'settings') { const r = room(); return openSettings([{ key: '3d', label: '3D 사람', on: v3, flip: flip3d }], r && r.phase !== 'lobby' ? setHtml(r.set, false) : ''); }
    if (a === 'copy') return await copyLink(b, st.code);
    if (a === 'leave') return await leave();
    if (a === 'clue') return await sendClue();
    if (a === 'guess') return await sendGuess();
    if (a === 'vote') {
      const r = room();
      if (r.phase !== 'vote') return;
      if (votedNow(r, st.me) !== b.dataset.u) flyVote(b.dataset.u);
      return await C.updateDoc(R().ref('players', st.me), { vote: { g: r.g, n: tryOf(r), t: b.dataset.u } });
    }
    if (!amHost()) return;
    const r = room();
    if (a === 'kick') return await R().kick(b.dataset.u);
    if (a === 'set' && b.dataset.k === 'goal') {
      const g = Number(b.dataset.v);
      return await C.updateDoc(R().ref(), { 'set.goal': g, ...(g ? {} : { scores: {} }) });
    }
    if (a === 'set') return await C.updateDoc(R().ref(), { ['set.' + b.dataset.k]: b.dataset.v });
    if (a === 'step') {
      const k = b.dataset.k, v = k === 'tries' ? triesOf(r.set) : r.set.rounds;
      return await C.updateDoc(R().ref(), { ['set.' + k]: Math.max(1, Math.min(Number(b.dataset.hi), v + Number(b.dataset.d))) });
    }
    if (a === 'start') return await start();
    if (a === 'tovote' && allSaid(r)) return await toVote(r.g, r.turn);
    if (a === 'skip' && r.phase === 'clue' && turnPlayer()) return once(`c${r.g}:${r.turn}`, () => advance(turnPlayer(), null));
    if (a === 'closevote' && r.phase === 'vote') return once(`v${r.g}:${tryOf(r)}`, closeVote);
    if (a === 'noguess' && r.phase === 'guess' && confirm('답 없이 끝낼까요?')) return once(`g${r.g}`, () => finishGuess(null));
    if (a === 'lobby') return await toLobby();
  } catch (err) { toast(C.errText(err)); }
});

async function leave() {
  const r = room();
  if (r && r.phase !== 'lobby' && r.phase !== 'result' && inGame() && !confirm('게임에서 나갈까요?')) return;
  const cur = st.R;
  try { await cur.leave(); } catch { cur.stop(); }
  leftRoom('');
}

/* ---------- 방장 진행 ---------- */

async function hidden() {
  const r = room();
  if (st.hidden && st.hidden.g === r.g) return st.hidden;
  const s = await C.getDoc(R().ref('hidden', 'state'));
  st.hidden = s.exists() ? s.data() : null;
  if (!st.hidden || st.hidden.g !== r.g) throw new Error('게임 정보를 읽지 못했습니다');
  return st.hidden;
}

// 방장 화면에서만: 차례, 투표, 정답이 들어오면 다음으로 넘긴다
function direct(r) {
  const ps = P();
  if (allSaid(r)) {
    const c = r.clues[r.clues.length - 1];
    once(`w${r.g}:${r.turn}`, () => { setTimeout(() => toVote(r.g, r.turn).catch(e => { st.done.delete(`w${r.g}:${r.turn}`); toast(C.errText(e)); }), c && c.t !== null ? READ + c.t.length * 60 : 800); });
  } else if (r.phase === 'clue') {
    const u = turnPlayer();
    const c = ps[u] && ps[u].clue;
    if (c && c.g === r.g && c.i === r.turn) once(`c${r.g}:${r.turn}`, () => advance(u, c.t));
    else if (isOut(u)) once(`c${r.g}:${r.turn}`, () => advance(u, null));
  } else if (r.phase === 'vote') {
    const vs = voters(r);
    if (vs.length && vs.every(u => votedNow(r, u))) once(`v${r.g}:${tryOf(r)}`, closeVote);
  } else if (r.phase === 'guess') {
    const p = ps[r.caught];
    if (p && p.guess && p.guess.g === r.g) once(`g${r.g}`, () => finishGuess(p.guess.w));
    else if (isOut(r.caught)) once(`g${r.g}`, () => finishGuess(null));
  }
}

async function start() {
  const r = room();
  const ps = R().active();
  if (r.phase !== 'lobby' || ps.length < MIN) return;
  const cat = r.set.cat === '랜덤' || !WORDS[r.set.cat] ? C.pick(CATS) : r.set.cat;
  const list = WORDS[cat].map(nameOfWord);
  const fresh = list.filter(w => !st.recent.includes(w));
  const word = C.pick(fresh.length ? fresh : list);
  st.recent = [word, ...st.recent].slice(0, 60);
  const liar = C.pick(ps);
  const fool = r.set.mode === 'fool' ? C.pick(list.filter(w => w !== word)) : null;
  const g = r.g + 1;
  const b = C.writeBatch(C.db);
  b.set(R().ref('hidden', 'state'), { g, liar, word, fool, cat });
  for (const u of ps) b.set(R().ref('secret', u), { g, cat, word: u === liar ? fool : word });
  b.update(R().ref(), {
    g, phase: 'clue', order: C.shuffle(ps), turn: 0, rounds: r.set.rounds,
    clues: [], cat, caught: null, votes: {}, res: null,
    // 마지막 투표에도 후보가 둘은 남게 한다
    try: 1, tries: Math.min(triesOf(r.set), ps.length - 1), misses: []
  });
  st.hidden = { g, liar, word, fool, cat };
  await b.commit();
}

async function advance(u, t) {
  const r = room();
  if (r.phase !== 'clue' || turnPlayer() !== u) return;
  const turn = r.turn + 1;
  await C.updateDoc(R().ref(), { clues: [...r.clues, { u, t }], turn });
}

// 마지막 사람의 말을 읽을 시간을 준 뒤 투표로
const READ = 4500;
async function toVote(g, turn) {
  const r = room();
  if (!r || r.g !== g || r.turn !== turn || !allSaid(r) || !amHost()) return;
  await C.updateDoc(R().ref(), { phase: 'vote' });
}

async function closeVote() {
  const r = room();
  if (r.phase !== 'vote') return;
  const h = await hidden();
  const votes = {}, tally = {};
  for (const u of voters(r)) {
    const t = votedNow(r, u);
    if (t && r.order.includes(t)) { votes[u] = t; tally[t] = (tally[t] || 0) + 1; }
  }
  const max = Math.max(0, ...Object.values(tally));
  const top = Object.keys(tally).filter(u => tally[u] === max);
  const pick = max > 0 && top.length === 1 ? top[0] : null;
  if (pick === h.liar && !isOut(h.liar)) return await C.updateDoc(R().ref(), { phase: 'guess', caught: h.liar, votes });
  const tie = max > 0 && top.length > 1;
  if (isOut(h.liar)) return await C.updateDoc(R().ref(), { votes, ...finish(r, h, votes, { pick, tie, left: true, win: 'citizen' }) });
  const misses = [...missed(r), { pick, tie }];
  if (tryOf(r) < (r.tries || 1)) {
    // 기회가 남았으면 한 바퀴 더 말하고 다시 투표
    return await C.updateDoc(R().ref(), { phase: 'clue', try: tryOf(r) + 1, rounds: r.rounds + 1, misses, votes: {} });
  }
  await C.updateDoc(R().ref(), { votes, misses, ...finish(r, h, votes, { pick, tie, win: 'liar' }) });
}

// 판을 끝내며 승점을 더한다
function finish(r, h, votes, res) {
  const out = { liar: h.liar, word: h.word, fool: h.fool, ...res };
  const goal = goalOf(r.set);
  if (!goal) return { phase: 'result', res: out };
  const gain = {};
  if (res.win === 'liar') gain[h.liar] = res.pick === h.liar ? PT.escape : PT.hide;
  else voters(r).filter(u => u !== h.liar).forEach(u => { gain[u] = votes[u] === h.liar ? PT.hit : 0; });
  const scores = { ...(r.scores || {}) };
  Object.entries(gain).forEach(([u, n]) => { scores[u] = (scores[u] || 0) + n; });
  const max = Math.max(0, ...Object.values(scores));
  Object.assign(out, { gain, goal });
  if (max >= goal) out.final = Object.keys(scores).filter(u => scores[u] === max);
  return { phase: 'result', res: out, scores };
}

async function sendGuess() {
  const el = document.getElementById('guess');
  const r = room();
  if (!el || !r || r.caught !== st.me) return;
  const w = el.value.trim().replace(/\s+/g, ' ').slice(0, 20);
  if (!w) return el.focus();
  el.disabled = true;
  try {
    await C.updateDoc(R().ref('players', st.me), { guess: { g: r.g, w } });
  } catch (e) { el.disabled = false; toast(C.errText(e)); }
}

// 띄어쓰기, 문장부호, 대소문자는 따지지 않는다
const norm = w => String(w).normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

async function finishGuess(w) {
  const r = room();
  if (r.phase !== 'guess') return;
  const h = await hidden();
  const same = (WORDS[h.cat] || []).find(x => nameOfWord(x) === h.word) || h.word;
  const hit = w !== null && [h.word, ...same.split('/')].some(x => norm(x) === norm(w));
  await C.updateDoc(R().ref(), finish(r, h, r.votes || {}, { pick: h.liar, tie: false, guess: w, win: hit ? 'liar' : 'citizen' }));
}

async function toLobby() {
  const b = C.writeBatch(C.db);
  Object.entries(P()).forEach(([u, p]) => { if (p.out) b.delete(R().ref('players', u)); });
  // 우승자가 나왔으면 점수를 처음부터
  const x = room().res;
  b.update(R().ref(), { phase: 'lobby', ...(x && x.final ? { scores: {} } : {}) });
  await b.commit();
}
