import * as C from './core.js?v=1';
import { WORDS } from './words.js?v=2';
import * as fx from './fx.js?v=4';
const { fx: FX } = fx;

const { esc } = C;
const COL = 'liar', MIN = 3, MAX = 12;
const CATS = Object.keys(WORDS);
const app = document.getElementById('app');

const st = {
  me: null, R: null, code: '', secret: null, secretOff: null, hidden: null,
  key: '', done: new Set(), err: '', recent: []
};

const params = new URLSearchParams(location.search);
if (C.EMU) window.__st = st;
const NAME_KEY = 'liar-name';

/* ---------- 시작 ---------- */

boot();

async function boot() {
  app.innerHTML = '<p class="dim pad">연결 중</p>';
  try {
    st.me = await C.signIn();
  } catch (e) {
    return home(C.errText(e));
  }
  const code = (params.get('r') || '').toUpperCase();
  if (C.CODE_RE.test(code)) {
    try {
      const seat = await C.hasSeat(COL, code, st.me);
      if (seat) {
        await C.joinRoom(COL, code, st.me, seat.name, MAX);
        return enter(code);
      }
    } catch (e) { /* 방이 없어졌으면 첫 화면으로 */ }
  }
  home('', code);
}

function setUrl(code) {
  const q = new URLSearchParams(location.search);
  if (code) q.set('r', code); else q.delete('r');
  const s = q.toString().replace(/emu=(&|$)/, 'emu$1');
  history.replaceState(null, '', location.pathname + (s ? '?' + s : ''));
}

function inviteLink() {
  return location.origin + location.pathname + '?r=' + st.code + (C.EMU ? '&emu' : '');
}

/* ---------- 첫 화면 ---------- */

function home(err = '', code = '') {
  st.key = 'home';
  const name = localStorage.getItem(NAME_KEY) || '';
  app.innerHTML = `
    <section class="home">
      <div class="hero"><h1>라이어<br>게임</h1>
        <div class="deck" aria-hidden="true"><i></i><i></i><i class="r"></i></div></div>
      <label class="field"><span>이름</span>
        <input id="name" maxlength="12" autocomplete="off" value="${esc(name)}"></label>
      <div class="join">
        <input id="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false"
          placeholder="방 코드" value="${esc(code)}">
        <button class="btn" data-act="join">입장</button>
      </div>
      <button class="btn line" data-act="create">방 만들기</button>
      <p class="err" id="err">${esc(err)}</p>
    </section>`;
  const codeIn = document.getElementById('code');
  codeIn.addEventListener('input', () => {
    const v = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (v !== codeIn.value) codeIn.value = v;
  });
  codeIn.addEventListener('keydown', e => { if (e.key === 'Enter') doJoin(); });
  document.getElementById('name').focus();
}

function readName() {
  const n = document.getElementById('name').value.trim().replace(/\s+/g, ' ');
  if (!n) { showErr('이름을 적어 주세요'); return null; }
  localStorage.setItem(NAME_KEY, n);
  return n;
}
function showErr(t) { const e = document.getElementById('err'); if (e) e.textContent = t; }

let homeBusy = false;
async function doCreate() {
  if (homeBusy || !st.me) return;
  const name = readName(); if (!name) return;
  homeBusy = true; showErr('');
  try {
    const code = await C.createRoom(COL, st.me, name, {
      set: { cat: '랜덤', mode: 'normal', rounds: 1 },
      order: [], turn: 0, rounds: 1, clues: [], cat: '', caught: null, votes: {}, res: null
    });
    enter(code);
  } catch (e) { showErr(C.errText(e)); }
  homeBusy = false;
}

async function doJoin() {
  if (homeBusy || !st.me) return;
  const name = readName(); if (!name) return;
  const code = document.getElementById('code').value.trim().toUpperCase();
  if (!C.CODE_RE.test(code)) return showErr('방 코드 4자리를 확인해 주세요');
  homeBusy = true; showErr('');
  try {
    await C.joinRoom(COL, code, st.me, name, MAX);
    enter(code);
  } catch (e) { showErr(C.errText(e)); }
  homeBusy = false;
}

/* ---------- 방 ---------- */

function enter(code) {
  st.code = code;
  st.key = '';
  st.hidden = null;
  st.secret = null;
  st.lastPh = null;
  st.done.clear();
  setUrl(code);
  st.R = C.watchRoom(COL, code, st.me, onChange, e => toast(C.errText(e)), () => leftRoom('방에서 내보내졌습니다'));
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
  home(msg, '');
}

function onChange() {
  render();
  direct();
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

function render() {
  if (!st.R) return;
  const r = room();
  if (!r) {
    if (st.key !== 'gone') { st.key = 'gone'; app.innerHTML = '<p class="dim pad">방을 불러오는 중</p>'; }
    return;
  }
  // 투표가 끝나거나 정답이 나오면 모두의 화면에 장면이 나온다
  const L = st.lastPh;
  const from = L && L.code === st.code && (L.g === r.g || L.phase === 'lobby') ? L.phase : null;
  if (from && from !== r.phase) cutscene(r, from);
  st.lastPh = { code: st.code, g: r.g, phase: r.phase };
  fx.bgm(r.phase === 'result' ? null : 'liar');
  if (!st.pre) { st.pre = true; FX.preload(['liar-start', 'liar-vote', 'liar-caught', 'liar-wrong', 'liar-kill', 'liar-escape']); }
  const myTurn = r.phase === 'clue' && turnPlayer() === st.me;
  const caughtMe = r.phase === 'guess' && r.caught === st.me;
  const key = [r.phase, r.g, myTurn ? 'T' + r.turn : '', caughtMe ? 'C' : ''].join(':');
  if (key !== st.key) {
    st.key = key;
    // 단계가 바뀌면 맨 위부터 보이게
    const ph = `${r.phase}:${r.g}:${r.d || 0}`;
    if (st.ph !== ph) { st.ph = ph; scrollTo(0, 0); }
    app.innerHTML = bar() + ({ lobby: lobbyHtml, clue: clueHtml, vote: voteHtml, guess: guessHtml, result: resultHtml }[r.phase] || (() => ''))(r);
    bindHold();
    const ci = document.getElementById('clue');
    if (ci) { ci.focus(); ci.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) sendClue(); }); }
    const gi = document.getElementById('guess');
    if (gi) { gi.focus(); gi.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) sendGuess(); }); }
  }
  fill(r);
}

function bar() {
  return `<header class="bar">
    <span class="brand">라이어 게임</span>
    <button class="chip ghost${FX.sound() ? ' on' : ''}" data-act="sound" aria-pressed="${FX.sound()}">소리</button>
    <button class="chip ghost${FX.scenes() ? ' on' : ''}" data-act="scene" aria-pressed="${FX.scenes()}">연출</button>
    <button class="chip" data-act="copy" title="초대 링크 복사">${esc(st.code)}</button>
    <button class="chip ghost" data-act="leave">나가기</button>
  </header>`;
}

function setFill(name, html) {
  const el = app.querySelector(`[data-fill="${name}"]`);
  if (el && el.__html !== html) { el.innerHTML = html; el.__html = html; }
}

function fill(r) {
  const f = { lobby: fillLobby, clue: fillClue, vote: fillVote, guess: fillGuess, result: fillResult }[r.phase];
  if (f) f(r);
}

/* 대기실 */

function lobbyHtml() {
  return `<section class="lobby">
    <div class="bigcode"><span>${esc(st.code)}</span><button class="chip" data-act="copy">초대 링크 복사</button></div>
    <h2 class="label" data-fill="count"></h2>
    <ul class="people" data-fill="people"></ul>
    <div data-fill="settings"></div>
    <div class="foot" data-fill="start"></div>
  </section>`;
}

function fillLobby(r) {
  const act = R().active();
  setFill('count', `참가자 ${act.length}`);
  setFill('people', act.map(u => `<li>
      <span class="nm">${esc(nameOf(u))}</span>
      ${u === r.host ? '<span class="tag">방장</span>' : ''}
      ${u === st.me ? '<span class="tag dim">나</span>' : ''}
      ${amHost() && u !== st.me ? `<button class="kick" data-act="kick" data-u="${u}" aria-label="내보내기">×</button>` : ''}
    </li>`).join(''));
  const s = r.set, host = amHost();
  const opt = (k, v, label, on) => host
    ? `<button class="opt${on ? ' on' : ''}" data-act="set" data-k="${k}" data-v="${esc(v)}">${esc(label)}</button>`
    : (on ? `<span class="opt on ro">${esc(label)}</span>` : '');
  setFill('settings', `
    <div class="setting"><h2 class="label">주제</h2><div class="opts">
      ${['랜덤', ...CATS].map(c => opt('cat', c, c, s.cat === c)).join('')}</div></div>
    <div class="setting"><h2 class="label">모드</h2><div class="opts">
      ${opt('mode', 'normal', '일반', s.mode === 'normal')}${opt('mode', 'fool', '바보', s.mode === 'fool')}</div></div>
    <div class="setting"><h2 class="label">설명 바퀴 수</h2>
      ${host ? `<div class="stepper"><button data-act="rounds" data-d="-1" ${s.rounds <= 1 ? 'disabled' : ''}>−</button><b>${s.rounds}</b><button data-act="rounds" data-d="1" ${s.rounds >= 3 ? 'disabled' : ''}>+</button></div>`
             : `<span class="opt on ro">${s.rounds}</span>`}</div>`);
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

function faceHtml(r) {
  const s = mySecret();
  if (!s) return '<span class="dim">받는 중</span>';
  if (s.word === null) return `<span class="liar">라이어</span><small>주제 ${esc(s.cat)}</small>`;
  return `<span class="word">${esc(s.word)}</span><small>주제 ${esc(s.cat)}</small>`;
}

function bindHold() {
  const c = app.querySelector('[data-hold]');
  if (!c) return;
  const on = e => { e.preventDefault(); c.classList.add('open'); };
  const off = () => { c.classList.remove('open'); c.style.removeProperty('--rx'); c.style.removeProperty('--ry'); };
  c.addEventListener('pointerdown', on);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => c.addEventListener(ev, off));
  // 누른 채 움직이면 카드가 따라 기운다
  c.addEventListener('pointermove', e => {
    const b = c.getBoundingClientRect();
    c.style.setProperty('--ry', `${((e.clientX - b.left) / b.width - 0.5) * 16}deg`);
    c.style.setProperty('--rx', `${-((e.clientY - b.top) / b.height - 0.5) * 16}deg`);
  });
  c.addEventListener('contextmenu', e => e.preventDefault());
  c.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); c.classList.add('open'); } });
  c.addEventListener('keyup', off);
  c.addEventListener('blur', off);
}

/* 원형 테이블: 나는 앞쪽 가운데, 나머지는 둘레에 앉는다 */

function tableHtml(r, fillName) {
  return `<div class="table3d">
    <div class="felt"><span>${esc(r.cat)}</span></div>
    <div class="seats" data-fill="${fillName}"></div>
  </div>`;
}

function seatsHtml(r, mode) {
  const n = r.order.length;
  const me = Math.max(0, r.order.indexOf(st.me));
  const last = mode === 'clue' && r.clues.length ? r.clues[r.clues.length - 1] : null;
  const speaking = mode === 'clue' ? turnPlayer() : null;
  return r.order.map((u, i) => {
    const a = Math.PI / 2 + ((i - me) / n) * Math.PI * 2;
    const x = 50 + 41 * Math.cos(a), y = 47 + 37 * Math.sin(a);
    const depth = (Math.sin(a) + 1) / 2;
    const below = Math.sin(a) < -0.2;   // 뒤쪽 자리는 말풍선을 아래(테이블 쪽)로
    let bub = '';
    if (last && last.u === u && last.t !== null) bub = `<span class="bub${below ? ' down' : ''}">${esc(last.t)}</span>`;
    else if (speaking === u && !(last && last.u === u)) bub = `<span class="bub dots${below ? ' down' : ''}"><i></i><i></i><i></i></span>`;
    const voted = mode === 'vote' && votedNow(r, u);
    const nm = nameOf(u);
    return `<div class="seat${speaking === u ? ' now' : ''}${u === st.me ? ' me' : ''}${isOut(u) ? ' out' : ''}" data-seat="${u}"
      style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;--s:${(0.74 + depth * 0.26).toFixed(2)};z-index:${Math.round(depth * 50) + 1}">
      <span class="av">${esc([...nm][0] || '?')}</span><span class="nm">${esc(nm)}</span>${voted ? '<span class="vc"></span>' : ''}${bub}</div>`;
  }).join('');
}

// 내 표가 내 자리에서 고른 사람 자리로 날아간다
function flyVote(to) {
  const from = app.querySelector(`[data-seat="${st.me}"] .av`), dest = app.querySelector(`[data-seat="${to}"] .av`);
  if (!from || !dest || !from.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const a = from.getBoundingClientRect(), b = dest.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'flycard';
  el.style.left = `${a.left + a.width / 2 - 14}px`;
  el.style.top = `${a.top + a.height / 2 - 19}px`;
  document.body.appendChild(el);
  const dx = b.left - a.left, dy = b.top - a.top;
  el.animate([
    { transform: 'translate(0,0) rotateX(0) rotateZ(0) scale(1)', opacity: 1 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 60}px) rotateX(180deg) rotateZ(200deg) scale(1.5)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) rotateX(360deg) rotateZ(380deg) scale(.6)`, opacity: 0 }
  ], { duration: 700, easing: 'cubic-bezier(.3,.7,.4,1)' }).onfinish = () => el.remove();
}

/* 설명 */

function turnPlayer() {
  const r = room();
  if (!r || r.phase !== 'clue' || !r.order.length) return null;
  return r.order[r.turn % r.order.length];
}

function clueHtml(r) {
  const mine = turnPlayer() === st.me;
  return `<section class="play">
    <div class="topline"><span>주제 <b>${esc(r.cat)}</b></span><span data-fill="round"></span></div>
    ${cardHtml()}
    ${tableHtml(r, 'table')}
    <ol class="turns" data-fill="turns"></ol>
    ${mine ? `<div class="say">
      <input id="clue" maxlength="40" autocomplete="off" placeholder="제시어 설명 한마디">
      <button class="btn" data-act="clue">말하기</button></div>` : ''}
    <div class="foot" data-fill="host"></div>
  </section>`;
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
  setFill('face', faceHtml(r));
  setFill('round', `${Math.min(r.rounds, Math.floor(r.turn / n) + 1)} / ${r.rounds} 바퀴`);
  setFill('turns', turnsHtml(r, true));
  setFill('table', seatsHtml(r, 'clue'));
  setFill('host', amHost() ? `<button class="btn line" data-act="skip">${esc(nameOf(turnPlayer()))} 차례 넘기기</button>` : '');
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
  return `<section class="play">
    <div class="topline"><span>라이어 투표</span><span data-fill="count"></span></div>
    ${cardHtml()}
    ${tableHtml(r, 'seats')}
    <div class="grid" data-fill="vote"></div>
    <h2 class="label">설명</h2>
    <ol class="turns" data-fill="turns"></ol>
    <div class="foot" data-fill="host"></div>
  </section>`;
}

function voters(r) { return r.order.filter(u => !isOut(u)); }
function votedNow(r, u) { const v = P()[u] && P()[u].vote; return v && v.g === r.g ? v.t : null; }

function fillVote(r) {
  const vs = voters(r);
  const done = vs.filter(u => votedNow(r, u)).length;
  setFill('face', faceHtml(r));
  setFill('count', `${done} / ${vs.length}`);
  const my = votedNow(r, st.me);
  const can = inGame() && !isOut(st.me);
  setFill('vote', r.order.filter(u => u !== st.me && !isOut(u)).map(u =>
    `<button class="pick${my === u ? ' on' : ''}" data-act="vote" data-u="${u}" ${can ? '' : 'disabled'}>${esc(nameOf(u))}</button>`).join(''));
  setFill('turns', turnsHtml(r, false));
  setFill('seats', seatsHtml(r, 'vote'));
  setFill('host', amHost() ? `<button class="btn line" data-act="closevote">투표 마감</button>` : '');
}

/* 정답 맞히기 */

function guessHtml(r) {
  if (r.caught === st.me) {
    return `<section class="play">
      <div class="verdict liarc">들켰습니다</div>
      <p class="sub">시민들의 제시어는?</p>
      <div class="say">
        <input id="guess" maxlength="20" autocomplete="off" placeholder="제시어">
        <button class="btn" data-act="guess">정답</button></div>
    </section>`;
  }
  return `<section class="play">
    <div class="verdict">${esc(nameOf(r.caught))}</div>
    <p class="sub">라이어가 맞습니다. 제시어를 맞히는 중</p>
    ${cardHtml()}
    <div class="foot" data-fill="host"></div>
  </section>`;
}

function fillGuess(r) {
  if (r.caught !== st.me) setFill('face', faceHtml(r));
  setFill('host', amHost() ? '<button class="btn line" data-act="noguess">답 없음으로 끝내기</button>' : '');
}

/* 사건 영상과 소리 */

function cutscene(r, from) {
  const x = r.res, seed = `${st.code}:${r.g}`;
  if (from === 'lobby' && r.phase === 'clue') return fx.play({ ev: 'liar-start', seed, title: r.cat, sub: '주제', line: 'liar-start' });
  if (from === 'clue' && r.phase === 'vote') return fx.play({ ev: 'liar-vote', seed, title: '투표', line: 'liar-vote' });
  if (from === 'vote' && r.phase === 'guess') return fx.play({ ev: 'liar-caught', seed, title: nameOf(r.caught), sub: '라이어', line: 'liar-caught' });
  if (from === 'vote' && r.phase === 'result' && x) {
    if (!x.pick) return fx.voice('liar-none');
    return fx.play({ ev: 'liar-wrong', seed, title: nameOf(x.pick), sub: '시민이었습니다', line: 'liar-wrong' });
  }
  if (from === 'guess' && r.phase === 'result' && x) {
    if (x.win === 'liar') return fx.play({ ev: 'liar-escape', seed, title: nameOf(x.liar), sub: `정답 ${x.word}`, line: 'liar-escape' });
    return fx.play({ ev: 'liar-kill', seed, title: nameOf(x.liar), sub: x.guess === null ? '답 없음' : `오답 ${x.guess}`, line: 'liar-kill' });
  }
}

/* 결과 */

function resultHtml() {
  return `<section class="play">
    <div data-fill="res"></div>
    <div class="foot" data-fill="host"></div>
  </section>`;
}

function fillResult(r) {
  const x = r.res;
  if (!x) return;
  const liarWin = x.win === 'liar';
  let why;
  if (x.guess !== undefined && x.pick === x.liar) why = x.guess === null ? '답을 내지 못함' : (liarWin ? '제시어를 맞힘' : '제시어를 틀림');
  else why = x.pick ? `${nameOf(x.pick)} 지목` : (x.tie ? '동점' : '투표 없음');
  const tally = {};
  Object.values(r.votes || {}).forEach(t => { tally[t] = (tally[t] || 0) + 1; });
  const from = u => r.order.filter(v => r.votes && r.votes[v] === u).map(v => esc(nameOf(v))).join(', ');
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
    <dl class="facts">
      <dt>라이어</dt><dd>${esc(nameOf(x.liar))}</dd>
      <dt>제시어</dt><dd>${esc(x.word)}</dd>
      ${x.fool ? `<dt>라이어 단어</dt><dd>${esc(x.fool)}</dd>` : ''}
      ${x.guess !== undefined && x.pick === x.liar ? `<dt>라이어의 답</dt><dd>${x.guess === null ? '없음' : esc(x.guess)}</dd>` : ''}
    </dl>
    <h2 class="label">투표</h2>
    <ul class="tally">${rows}</ul>
    <h2 class="label">설명</h2>
    <ol class="turns">${turnsHtml(r, false)}</ol>`);
  setFill('host', amHost() ? '<button class="btn" data-act="lobby">다음 판</button>' : '<p class="dim center">대기 중</p>');
}

/* ---------- 버튼 ---------- */

app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const a = b.dataset.act;
  try {
    if (a === 'create') return await doCreate();
    if (a === 'join') return await doJoin();
    if (a === 'sound' || a === 'scene') {
      const on = FX.toggle(a);
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
      return;
    }
    if (a === 'copy') return await copyLink(b);
    if (a === 'leave') return await leave();
    if (a === 'clue') return await sendClue();
    if (a === 'vote') {
      const r = room();
      if (votedNow(r, st.me) !== b.dataset.u) flyVote(b.dataset.u);
      return await C.updateDoc(R().ref('players', st.me), { vote: { g: r.g, t: b.dataset.u } });
    }
    if (a === 'guess') return await sendGuess();
    if (!amHost()) return;
    if (a === 'kick') return await R().kick(b.dataset.u);
    if (a === 'set') return await C.updateDoc(R().ref(), { ['set.' + b.dataset.k]: b.dataset.v });
    if (a === 'rounds') {
      const v = Math.max(1, Math.min(3, room().set.rounds + Number(b.dataset.d)));
      return await C.updateDoc(R().ref(), { 'set.rounds': v });
    }
    if (a === 'start') return await start();
    if (a === 'skip') return await skipTurn();
    if (a === 'closevote') return closeVote();
    if (a === 'noguess') {
      const r = room();
      if (r.phase === 'guess' && confirm('답 없음으로 끝낼까요?')) once(`g${r.g}`, () => finishGuess(null));
      return;
    }
    if (a === 'lobby') return await toLobby();
  } catch (err) { toast(C.errText(err)); }
});

app.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.isComposing && e.target.id === 'name' && st.key === 'home') {
    const c = document.getElementById('code');
    if (c && c.value.trim()) doJoin(); else doCreate();
  }
});

async function copyLink(b) {
  const link = inviteLink();
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    prompt('초대 링크', link);
    return;
  }
  const t = b.textContent;
  b.textContent = '복사됨';
  setTimeout(() => { b.textContent = t; }, 1200);
}

async function leave() {
  const r = room();
  if (r && r.phase !== 'lobby' && inGame() && !confirm('게임에서 나갈까요?')) return;
  const cur = st.R;
  try { await cur.leave(); } catch (e) { cur.stop(); }
  leftRoom('');
}

let toastT;
function toast(t) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = t;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------- 방장 진행 ---------- */

async function hidden() {
  const r = room();
  if (st.hidden && st.hidden.g === r.g) return st.hidden;
  const s = await C.getDoc(R().ref('hidden', 'state'));
  st.hidden = s.exists() ? s.data() : null;
  return st.hidden && st.hidden.g === r.g ? st.hidden : null;
}

// 같은 일을 두 번 하지 않도록 한 번만 실행
function once(key, fn) {
  if (st.done.has(key)) return;
  st.done.add(key);
  Promise.resolve().then(fn).catch(e => { st.done.delete(key); toast(C.errText(e)); });
}

function direct() {
  if (!amHost()) return;
  const r = room(), ps = P();
  if (r.phase === 'clue') {
    const u = turnPlayer();
    const c = ps[u] && ps[u].clue;
    if (c && c.g === r.g && c.i === r.turn) once(`c${r.g}:${r.turn}`, () => advance(u, c.t));
    else if (isOut(u)) once(`c${r.g}:${r.turn}`, () => advance(u, null));
  } else if (r.phase === 'vote') {
    const vs = voters(r);
    if (vs.length && vs.every(u => votedNow(r, u))) once(`v${r.g}`, closeVoteNow);
  } else if (r.phase === 'guess') {
    const p = ps[r.caught];
    if (p && p.guess && p.guess.g === r.g) once(`g${r.g}`, () => finishGuess(p.guess.w));
    else if (isOut(r.caught)) once(`g${r.g}`, () => finishGuess(null));
  }
}

async function start() {
  const r = room();
  const ps = R().active();
  if (ps.length < MIN) return;
  const cat = r.set.cat === '랜덤' || !WORDS[r.set.cat] ? C.pick(CATS) : r.set.cat;
  const list = WORDS[cat];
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
    clues: [], cat, caught: null, votes: {}, res: null
  });
  st.hidden = { g, liar, word, fool, cat };
  await b.commit();
}

async function advance(u, t) {
  const r = room();
  if (r.phase !== 'clue' || turnPlayer() !== u) return;
  const turn = r.turn + 1;
  const up = { clues: [...r.clues, { u, t }], turn };
  if (turn >= r.order.length * r.rounds) up.phase = 'vote';
  await C.updateDoc(R().ref(), up);
}

function skipTurn() {
  const r = room();
  if (r.phase !== 'clue') return;
  once(`c${r.g}:${r.turn}`, () => advance(turnPlayer(), null));
}

function closeVote() {
  const r = room();
  if (r.phase === 'vote') once(`v${r.g}`, closeVoteNow);
}

async function closeVoteNow() {
  const r = room(), h = await hidden();
  if (!h) throw new Error('게임 정보를 읽지 못했습니다');
  const votes = {}, tally = {};
  for (const u of voters(r)) {
    const t = votedNow(r, u);
    if (t && t !== u && r.order.includes(t)) { votes[u] = t; tally[t] = (tally[t] || 0) + 1; }
  }
  const max = Math.max(0, ...Object.values(tally));
  const top = Object.keys(tally).filter(u => tally[u] === max);
  const pick = max > 0 && top.length === 1 ? top[0] : null;
  if (pick === h.liar && !isOut(h.liar)) {
    await C.updateDoc(R().ref(), { phase: 'guess', caught: h.liar, votes });
  } else {
    await C.updateDoc(R().ref(), {
      phase: 'result', votes,
      res: { liar: h.liar, word: h.word, fool: h.fool, pick, tie: max > 0 && top.length > 1, win: pick === h.liar ? 'citizen' : 'liar' }
    });
  }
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
  const r = room(), h = await hidden();
  if (!h || r.phase !== 'guess') return;
  const hit = w !== null && norm(w) === norm(h.word);
  await C.updateDoc(R().ref(), {
    phase: 'result',
    res: { liar: h.liar, word: h.word, fool: h.fool, pick: h.liar, tie: false, guess: w, win: hit ? 'liar' : 'citizen' }
  });
}

async function toLobby() {
  const b = C.writeBatch(C.db);
  Object.entries(P()).forEach(([u, p]) => { if (p.out) b.delete(R().ref('players', u)); });
  b.update(R().ref(), { phase: 'lobby' });
  await b.commit();
}
