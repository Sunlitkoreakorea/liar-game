import * as C from './core.js?v=2';
import { WORDS } from './words.js?v=3';
import * as fx from './fx.js?v=8';
import { app, esc, setUrl, toast, copyLink, setFill, onceIn, bindHold, barHtml, openSettings, startShell } from './shell.js?v=9';

const COL = 'liar', MIN = 3, MAX = 30, MAXG = 8;
const CATS = Object.keys(WORDS);
const TRIES = 3, GOALS = [0, 5, 10, 15];
// 승점: 라이어가 안 잡히면 2, 잡혔지만 제시어를 맞히면 1. 시민이 이기면 라이어를 찍은 사람만 1
const PT = { hide: 2, escape: 1, hit: 1 };
const nameOfWord = w => w.split('/')[0];
const V3_KEY = 'liar-3d';
const EVENTS = ['liar-start', 'liar-vote', 'liar-caught', 'liar-wrong', 'liar-kill', 'liar-escape'];

const st = {
  me: null, R: null, code: '', secret: null, secretOff: null, hidden: null,
  key: '', ph: '', last: null, done: new Set(), recent: [], look: null, need: ''
};
if (C.EMU) window.__st = st;
const once = onceIn(st.done);
let T3 = null, tLoad = null;   // 3D 원탁

const shell = startShell({
  col: COL, max: MAX, nameKey: 'liar-name',
  hero: `<div class="hero"><h1>라이어<br>게임</h1>
    <div class="deck" aria-hidden="true"><i></i><i></i><i class="r"></i></div></div>`,
  init: () => ({
    set: { cat: '랜덤', mode: 'normal', rounds: 1, tries: 3, goal: 0, groups: 1 },
    order: [], turn: 0, rounds: 1, clues: [], cat: '', caught: null, votes: {}, res: null,
    try: 1, tries: 3, misses: [], scores: {}, gs: null
  }),
  signedIn: u => { st.me = u; },
  enter,
  onHome: () => { st.key = 'home'; fx.bgm(null); if (T3) T3.unmount(); }
});
shell.boot();

/* ---------- 방 ---------- */

function enter(code) {
  Object.assign(st, { code, key: '', hidden: null, secret: null, last: null, look: null, need: '' });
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
/* 조를 나누면 방의 phase는 'play'이고, 조마다 gs[번호]에 차례, 말, 투표, 결과가 따로 있다.
   화면과 진행 코드는 한 조만 보이게 겹쳐 놓은 view를 쓰므로 조가 하나일 때와 똑같이 돈다. */
const raw = () => st.R && st.R.room;
const grouped = r => !!r && r.phase === 'play' && !!r.gs;
const keys = r => (grouped(r) ? Object.keys(r.gs).sort() : []);
const view = (r, k) => (r && k !== null && r.gs && r.gs[k] ? { ...r, ...r.gs[k], k } : r);
const mineK = r => keys(r).find(k => r.gs[k].order.includes(st.me)) ?? null;
const shownK = r => (!grouped(r) ? null : st.look !== null && r.gs[st.look] ? st.look : mineK(r) ?? keys(r)[0]);
const room = () => view(raw(), shownK(raw()));
const allDone = r => !r.gs || r.phase === 'lobby' || r.k === undefined || Object.values(r.gs).every(x => x.phase === 'result');
// 한 조의 값만 고친다. 점수는 방 전체가 같이 쓴다
const put = (k, o) => C.updateDoc(R().ref(), k === undefined || k === null ? o
  : Object.fromEntries(Object.entries(o).map(([f, v]) => [f.startsWith('scores') ? f : `gs.${k}.${f}`, v])));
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

// 다른 조를 보고 있어도 내가 할 일이 생기면 내 조로 돌아온다
function comeBack() {
  const o = raw(), k = grouped(o) ? mineK(o) : null;
  if (k === null) { if (!grouped(o)) st.look = null; return; }
  const m = view(o, k);
  const need = m.phase === 'vote' ? `v${tryOf(m)}` : m.phase === 'guess' && m.caught === st.me ? 'g' : turnPlayer(m) === st.me ? `t${m.turn}` : m.phase === 'result' ? 'r' : '';
  const id = `${m.g}:${need}`;
  if (st.need !== id) { st.need = id; if (need) st.look = null; }
}

function render() {
  if (!st.R) return;
  comeBack();
  const r = room();
  if (!r) {
    if (st.key !== 'gone') { st.key = 'gone'; app.innerHTML = '<p class="dim pad">방을 불러오는 중</p>'; }
    return;
  }
  if (amHost() && R().ready) keys(raw()).length ? keys(raw()).forEach(k => direct(view(raw(), k))) : direct(r);
  scenes(view(raw(), grouped(raw()) ? mineK(raw()) ?? shownK(raw()) : null));
  const scr = SCREENS[r.phase];
  if (!scr) return;
  const myTurn = r.phase === 'clue' && turnPlayer() === st.me;
  const caughtMe = r.phase === 'guess' && r.caught === st.me;
  const key = [r.phase, r.g, r.k ?? '', myTurn ? 'T' + r.turn : '', caughtMe ? 'C' : ''].join(':');
  if (key !== st.key) {
    st.key = key;
    // 단계가 바뀌면 맨 위부터 보이게
    const ph = `${r.phase}:${r.g}:${r.k ?? ''}`;
    if (st.ph !== ph) { st.ph = ph; scrollTo(0, 0); }
    const old = app.querySelector('#chat'), draft = old ? old.value : '', typing = !!old && old === document.activeElement;
    app.innerHTML = barHtml('라이어 게임', st.code) + (grouped(raw()) ? '<nav class="gps" data-fill="gps" aria-label="조"></nav>' : '') + scr[0](r);
    bindHold(16);
    mountTable();
    for (const [id, send] of [['clue', sendClue], ['guess', sendGuess]]) {
      const el = document.getElementById(id);
      // 채팅을 쓰던 중이면 커서를 옮기지 않는다. 쓰던 말이 설명으로 나가면 안 된다
      if (el) { if (!typing) el.focus(); el.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) send(); }); }
    }
    const box = app.querySelector('#chat');
    if (box) {
      box.value = draft;
      if (typing) box.focus();
      box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) sendChat(); });
    }
  }
  scr[1](r);
  fillGroups();
  fillChat(r);
  feedTable(r);
}

// 조 목록. 방장, 관전자, 먼저 끝난 조는 다른 조를 눌러 볼 수 있다
const canLook = o => amHost() || mineK(o) === null || o.gs[mineK(o)].phase === 'result';
function fillGroups() {
  const o = raw();
  if (!grouped(o)) return;
  const at = shownK(o), my = mineK(o), can = canLook(o);
  setFill('gps', keys(o).map(k => {
    const g = view(o, k), vs = voters(g);
    const s = g.phase === 'clue' ? `설명 ${Math.min(g.turn, g.order.length * g.rounds)}/${g.order.length * g.rounds}`
      : g.phase === 'vote' ? `투표 ${vs.filter(u => votedNow(g, u)).length}/${vs.length}`
      : g.phase === 'guess' ? '정답 맞히는 중' : g.res && g.res.win === 'liar' ? '라이어 승리' : '시민 승리';
    return `<button class="gp${k === at ? ' on' : ''}" data-act="look" data-k="${k}" ${can || k === my ? '' : 'disabled'}><b>${Number(k) + 1}조</b>${k === my ? ' <em>나</em>' : ''}<small>${s}</small></button>`;
  }).join(''));
}

// 두 칸 배치: PC에서는 오른쪽에 기록이 붙고, 휴대폰에서는 아래로 이어진다
const cols = (cls, main, side) => `<section class="${cls} cols"><div class="main">${main}</div><aside class="side">${side}</aside></section>`;

/* 채팅: 말은 보낸 사람의 players 문서(say)에 최근 것만 담는다. 조를 나누면 같은 조끼리만 보인다.
   라이어가 제시어를 맞히는 동안에는 답이 새지 않게 닫는다 */

const KEEP = 20;
const chatHtml = () => `<div class="talk"><h2 class="label">채팅</h2><div class="chat">
    <div class="log" data-log></div>
    <div class="send"><input id="chat" maxlength="200" autocomplete="off" placeholder="메시지"><button data-act="send">보내기</button></div>
  </div></div>`;

function fillChat(r) {
  const log = app.querySelector('[data-log]');
  if (!log) return;
  const list = Object.entries(P()).flatMap(([u, p]) => (Array.isArray(p.say) ? p.say : []).map(m => ({ ...m, u })))
    .filter(m => r.phase === 'lobby' || (m.g === r.g && m.k === (r.k ?? null)))
    .sort((a, b) => a.at - b.at || (a.u < b.u ? -1 : 1));
  const html = list.map(m => `<p class="${m.u === st.me ? 'mine' : ''}"><b>${esc(nameOf(m.u))}</b>${esc(m.t)}</p>`).join('') || '<p class="dim">조용합니다</p>';
  if (log.__html === html) return;
  const near = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  const last = list[list.length - 1];
  log.innerHTML = html;
  if (near || log.__html === undefined || (last && last.u === st.me)) log.scrollTop = log.scrollHeight;
  log.__html = html;
}

async function sendChat() {
  const inp = app.querySelector('#chat'), r = room();
  if (!inp || !r) return;
  const t = inp.value.trim().slice(0, 200);
  if (!t) return;
  inp.value = '';
  const mine = P()[st.me], say = [...((mine && mine.say) || []), { t, at: Math.round(R().now()), g: r.g, k: r.k ?? null }].slice(-KEEP);
  try {
    await C.updateDoc(R().ref('players', st.me), { say });
  } catch (e) {
    const box = app.querySelector('#chat');
    if (box && !box.value) box.value = t;
    toast(C.errText(e));
  }
}

/* 대기실 */

function lobbyHtml() {
  return cols('lobby', `
    <div class="bigcode"><span>${esc(st.code)}</span><button class="chip" data-act="copy">초대 링크 복사</button></div>
    <h2 class="label" data-fill="count"></h2>
    <ul class="people" data-fill="people"></ul>
    ${chatHtml()}`, `
    <div data-fill="settings"></div>
    <div class="foot" data-fill="start"></div>`);
}

const triesOf = s => s.tries || TRIES;
const goalOf = s => s.goal || 0;
const groupsOf = s => s.groups || 1;
const scoreOf = (r, u) => (r.scores && r.scores[u]) || 0;

// 방 설정. 모두에게 똑같이 보이고 방장만 누를 수 있다
function setHtml(s, can, n = 0) {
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
    <div class="setting">${step('groups', '조 수', groupsOf(s), MAXG)}
      ${groupsOf(s) > 1 ? `<p class="pts">판마다 무작위로 나눔${n >= groupsOf(s) * MIN ? `, 한 조 ${[...new Set([Math.floor(n / groupsOf(s)), Math.ceil(n / groupsOf(s))])].join('~')}명` : ''}</p>` : ''}</div>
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
  setFill('settings', setHtml(s, host, act.length));
  const least = MIN * groupsOf(s);
  setFill('start', host
    ? `<button class="btn" data-act="start" ${act.length < least ? 'disabled' : ''}>${act.length < least ? `${least}명부터 시작` : '시작'}</button>`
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
  if (!tLoad) tLoad = import('./people.js?v=3').then(m => m.createPeople()).catch(e => { console.error('people', e); return null; });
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

// 승점제 순위. 1~3위와 지금 말하는 사람만 이름 앞에 붙인다. 동점이면 같은 순위, 0점은 순위 없음
function rankOf(r, u) {
  const mine = scoreOf(r, u);
  if (!goalOf(r.set) || !mine) return 0;
  const n = 1 + raw().order.filter(x => !isOut(x) && scoreOf(r, x) > mine).length;
  return n <= 3 || u === turnPlayer(r) ? n : 0;
}

function feedTable(r) {
  if (!T3 || !r || !app.querySelector('.has3d')) return;
  const c = lastClue(r);
  T3.update({
    topic: r.cat,
    people: r.order.map(u => ({ u, name: nameOf(u), rank: rankOf(r, u), me: u === st.me, out: !!isOut(u), voted: r.phase === 'vote' && !!votedNow(r, u) })),
    speaker: turnPlayer(),
    said: c && c.t !== null ? { u: c.u, t: c.t, k: `${r.g}:${r.k ?? ''}:${r.clues.length}` } : null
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
    const nm = nameOf(u), rk = rankOf(r, u);
    return `<div class="seat${speaking === u ? ' now' : ''}${u === st.me ? ' me' : ''}${isOut(u) ? ' out' : ''}" data-seat="${u}"
      style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;--s:${((0.74 + depth * 0.26) * Math.max(0.62, Math.min(1, 14 / n))).toFixed(2)};z-index:${bub ? 99 : Math.round(depth * 50) + 1}">
      <span class="av">${esc([...nm][0] || '?')}</span><span class="nm">${rk ? `<b class="rk${rk === 1 ? ' top' : ''}">${rk}위</b>` : ''}${esc(nm)}</span>${voted ? '<span class="vc"></span>' : ''}${bub}</div>`;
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

function turnPlayer(r = room()) {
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
    <div class="sc"><h2 class="label">설명</h2>
    <ol class="turns" data-fill="turns"></ol></div>
    ${chatHtml()}`);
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
  const now = app.querySelector('.turns li.now'), side = now && now.closest('.sc'), at = `${r.g}:${r.k ?? ''}:${r.turn}`;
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
    <div class="sc"><h2 class="label">설명</h2>
    <ol class="turns" data-fill="turns"></ol></div>
    ${chatHtml()}`);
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
  const from = L && L.code === st.code && ((L.g === r.g && L.k === r.k) || L.phase === 'lobby') ? L.phase : null;
  st.last = { code: st.code, g: r.g, phase: r.phase, k: r.k };
  if (!from || from === r.phase) return;
  const x = r.res, seed = `${st.code}:${r.g}${r.k ?? ''}${tryOf(r) > 1 ? ':' + tryOf(r) : ''}`;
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
    <div class="sc" data-fill="resside"></div>
    ${chatHtml()}`);
}

// 조를 나눴으면 모든 조가 끝난 뒤에 우승을 가린다
function champs(r) {
  if (r.k === undefined) return (r.res && r.res.final) || [];
  const goal = goalOf(r.set), sc = r.scores || {}, max = Math.max(0, ...Object.values(sc));
  return goal && allDone(r) && max >= goal ? Object.keys(sc).filter(u => sc[u] === max) : [];
}
const gains = r => (r.k === undefined ? (r.res && r.res.gain) || {} : Object.assign({}, ...Object.values(r.gs).map(x => (x.res && x.res.gain) || {})));

function fillResult(r) {
  const x = r.res;
  if (!x) return;
  const liarWin = x.win === 'liar', champ = champs(r), gain = gains(r);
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
    ${champ.length ? `<div class="champ"><small>우승</small><b>${champ.map(u => esc(nameOf(u))).join(', ')}</b></div>` : ''}
    <dl class="facts">
      <dt>라이어</dt><dd>${esc(nameOf(x.liar))}</dd>
      <dt>제시어</dt><dd>${esc(x.word)}</dd>
      ${x.fool ? `<dt>라이어 단어</dt><dd>${esc(x.fool)}</dd>` : ''}
      ${guessed ? `<dt>라이어의 답</dt><dd>${x.guess === null ? '없음' : esc(x.guess)}</dd>` : ''}
      ${r.tries > 1 ? ms.map((m, i) => `<dt>투표 ${i + 1}</dt><dd>${esc(miss(m))}</dd>`).join('') : ''}
    </dl>`);
  setFill('resside', `${x.gain ? `
    <h2 class="label">승점 <span>${x.goal}점까지</span></h2>
    <ul class="tally score">${(r.k === undefined ? r.order : raw().order).filter(u => !isOut(u) || scoreOf(r, u)).sort((a, b) => scoreOf(r, b) - scoreOf(r, a)).map(u => `<li>
      <span class="nm">${esc(nameOf(u))}${champ.includes(u) ? ' <b class="red">우승</b>' : ''}</span>
      <span class="dim">${gain[u] ? `+${gain[u]}` : ''}</span>
      <span class="n">${scoreOf(r, u)}</span></li>`).join('')}</ul>` : ''}
    <h2 class="label">${ms.length && r.tries > 1 ? '마지막 투표' : '투표'}</h2>
    <ul class="tally">${rows}</ul>
    <h2 class="label">설명</h2>
    <ol class="turns">${turnsHtml(r, false)}</ol>`);
  setFill('host', !allDone(r) ? '<p class="dim center">다른 조가 끝나기를 기다리는 중</p>'
    : amHost() ? '<button class="btn" data-act="lobby">' + (champ.length ? '새로 시작' : '다음 판') + '</button>' : '<p class="dim center">대기 중</p>');
}

/* ---------- 버튼 ---------- */

app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled || !st.R) return;
  const a = b.dataset.act;
  try {
    if (a === 'settings') { const r = room(); return openSettings([{ key: '3d', label: '3D 사람', on: v3, flip: flip3d }], r && r.phase !== 'lobby' ? setHtml(r.set, false, (raw().order || []).length) : ''); }
    if (a === 'copy') return await copyLink(b, st.code);
    if (a === 'leave') return await leave();
    if (a === 'send') return await sendChat();
    if (a === 'clue') return await sendClue();
    if (a === 'guess') return await sendGuess();
    if (a === 'vote') {
      const r = room();
      if (r.phase !== 'vote') return;
      if (votedNow(r, st.me) !== b.dataset.u) flyVote(b.dataset.u);
      return await C.updateDoc(R().ref('players', st.me), { vote: { g: r.g, n: tryOf(r), t: b.dataset.u } });
    }
    if (a === 'look') { if (canLook(raw()) || b.dataset.k === mineK(raw())) { st.look = b.dataset.k; render(); } return; }
    if (!amHost()) return;
    const r = room();
    if (a === 'kick') return await R().kick(b.dataset.u);
    if (a === 'set' && b.dataset.k === 'goal') {
      const g = Number(b.dataset.v);
      return await C.updateDoc(R().ref(), { 'set.goal': g, ...(g ? {} : { scores: {} }) });
    }
    if (a === 'set') return await C.updateDoc(R().ref(), { ['set.' + b.dataset.k]: b.dataset.v });
    if (a === 'step') {
      const k = b.dataset.k, v = k === 'tries' ? triesOf(r.set) : k === 'groups' ? groupsOf(r.set) : r.set.rounds;
      return await C.updateDoc(R().ref(), { ['set.' + k]: Math.max(1, Math.min(Number(b.dataset.hi), v + Number(b.dataset.d))) });
    }
    if (a === 'start') return await start();
    if (a === 'tovote' && allSaid(r)) return await toVote(r.g, r.turn, r.k);
    if (a === 'skip' && r.phase === 'clue' && turnPlayer()) { const u = turnPlayer(r); return once(`c${id(r)}:${r.turn}`, () => advance(u, null, r.k)); }
    if (a === 'closevote' && r.phase === 'vote') return once(`v${id(r)}:${tryOf(r)}`, () => closeVote(r.k));
    if (a === 'noguess' && r.phase === 'guess' && confirm('답 없이 끝낼까요?')) return once(`g${id(r)}`, () => finishGuess(null, r.k));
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

const id = r => `${r.g}${r.k === undefined ? '' : '_' + r.k}`;   // 판과 조
const at = k => view(raw(), k ?? null);

async function hidden(k) {
  const g = raw().g;
  if (!st.hidden || st.hidden.g !== g) {
    const s = await C.getDoc(R().ref('hidden', 'state'));
    st.hidden = s.exists() ? s.data() : null;
    if (!st.hidden || st.hidden.g !== g) throw new Error('게임 정보를 읽지 못했습니다');
  }
  return k === undefined ? st.hidden : st.hidden.gs[k];
}

// 방장 화면에서만: 차례, 투표, 정답이 들어오면 다음으로 넘긴다. 조가 여럿이면 조마다 부른다
function direct(r) {
  const ps = P(), k = r.k;
  if (allSaid(r)) {
    const c = r.clues[r.clues.length - 1], key = `w${id(r)}:${r.turn}`;
    once(key, () => { setTimeout(() => toVote(r.g, r.turn, k).catch(e => { st.done.delete(key); toast(C.errText(e)); }), c && c.t !== null ? READ + c.t.length * 60 : 800); });
  } else if (r.phase === 'clue') {
    const u = turnPlayer(r);
    const c = ps[u] && ps[u].clue;
    if (c && c.g === r.g && c.i === r.turn) once(`c${id(r)}:${r.turn}`, () => advance(u, c.t, k));
    else if (isOut(u)) once(`c${id(r)}:${r.turn}`, () => advance(u, null, k));
  } else if (r.phase === 'vote') {
    const vs = voters(r);
    // 모두 나간 조는 그대로 끝낸다
    if (vs.every(u => votedNow(r, u)) && (vs.length || k !== undefined)) once(`v${id(r)}:${tryOf(r)}`, () => closeVote(k));
  } else if (r.phase === 'guess') {
    const p = ps[r.caught];
    if (p && p.guess && p.guess.g === r.g) once(`g${id(r)}`, () => finishGuess(p.guess.w, k));
    else if (isOut(r.caught)) once(`g${id(r)}`, () => finishGuess(null, k));
  }
}

// 한 조의 주제, 제시어, 라이어, 차례를 정한다
function deal(set, ps) {
  const cat = set.cat === '랜덤' || !WORDS[set.cat] ? C.pick(CATS) : set.cat;
  const list = WORDS[cat].map(nameOfWord);
  const fresh = list.filter(w => !st.recent.includes(w));
  const word = C.pick(fresh.length ? fresh : list);
  st.recent = [word, ...st.recent].slice(0, 60);
  const liar = C.pick(ps);
  const fool = set.mode === 'fool' ? C.pick(list.filter(w => w !== word)) : null;
  return {
    secret: { liar, word, fool, cat },
    open: {
      phase: 'clue', order: C.shuffle(ps), turn: 0, rounds: set.rounds,
      clues: [], cat, caught: null, votes: {}, res: null,
      // 마지막 투표에도 후보가 둘은 남게 한다
      try: 1, tries: Math.min(triesOf(set), ps.length - 1), misses: []
    }
  };
}

async function start() {
  const r = raw();
  const ps = R().active(), n = groupsOf(r.set);
  if (r.phase !== 'lobby' || ps.length < MIN * n) return;
  const g = r.g + 1, mixed = C.shuffle(ps);
  const teams = Array.from({ length: n }, (_, i) => mixed.filter((_, j) => j % n === i));
  const dealt = teams.map(t => deal(r.set, t));
  const hid = n === 1 ? { g, ...dealt[0].secret } : { g, gs: Object.fromEntries(dealt.map((d, i) => [i, d.secret])) };
  const b = C.writeBatch(C.db);
  b.set(R().ref('hidden', 'state'), hid);
  teams.forEach((t, i) => t.forEach(u => {
    const { liar, word, fool, cat } = dealt[i].secret;
    b.set(R().ref('secret', u), { g, cat, word: u === liar ? fool : word });
  }));
  b.update(R().ref(), n === 1 ? { g, ...dealt[0].open, gs: null }
    : { g, phase: 'play', order: mixed, res: null, votes: {}, clues: [], misses: [], gs: Object.fromEntries(dealt.map((d, i) => [i, d.open])) });
  st.hidden = hid;
  st.look = null;
  await b.commit();
}

async function advance(u, t, k) {
  const r = at(k);
  if (r.phase !== 'clue' || turnPlayer(r) !== u) return;
  const turn = r.turn + 1;
  await put(k, { clues: [...r.clues, { u, t }], turn });
}

// 마지막 사람의 말을 읽을 시간을 준 뒤 투표로
const READ = 4500;
async function toVote(g, turn, k) {
  const r = at(k);
  if (!r || r.g !== g || r.turn !== turn || !allSaid(r) || !amHost()) return;
  await put(k, { phase: 'vote' });
}

async function closeVote(k) {
  const h = await hidden(k);
  const r = at(k);
  if (!r || r.phase !== 'vote') return;
  const votes = {}, tally = {};
  for (const u of voters(r)) {
    const t = votedNow(r, u);
    if (t && r.order.includes(t)) { votes[u] = t; tally[t] = (tally[t] || 0) + 1; }
  }
  const max = Math.max(0, ...Object.values(tally));
  const top = Object.keys(tally).filter(u => tally[u] === max);
  const pick = max > 0 && top.length === 1 ? top[0] : null;
  if (pick === h.liar && !isOut(h.liar)) return await put(k, { phase: 'guess', caught: h.liar, votes });
  const tie = max > 0 && top.length > 1;
  if (isOut(h.liar)) return await put(k, { votes, ...finish(r, h, votes, { pick, tie, left: true, win: 'citizen' }) });
  const misses = [...missed(r), { pick, tie }];
  if (tryOf(r) < (r.tries || 1)) {
    // 기회가 남았으면 한 바퀴 더 말하고 다시 투표
    return await put(k, { phase: 'clue', try: tryOf(r) + 1, rounds: r.rounds + 1, misses, votes: {} });
  }
  await put(k, { votes, misses, ...finish(r, h, votes, { pick, tie, win: 'liar' }) });
}

// 판을 끝내며 승점을 더한다
function finish(r, h, votes, res) {
  const out = { liar: h.liar, word: h.word, fool: h.fool, ...res };
  const goal = goalOf(r.set);
  if (!goal) return { phase: 'result', res: out };
  const gain = {};
  if (res.win === 'liar') gain[h.liar] = res.pick === h.liar ? PT.escape : PT.hide;
  else voters(r).filter(u => u !== h.liar).forEach(u => { gain[u] = votes[u] === h.liar ? PT.hit : 0; });
  if (r.k !== undefined) {
    // 조가 여럿이면 거의 같은 때에 끝날 수 있어 더할 값만 보낸다. 우승은 모두 끝난 뒤 champs()가 가린다
    const add = Object.fromEntries(Object.entries(gain).filter(([, n]) => n).map(([u, n]) => [`scores.${u}`, C.increment(n)]));
    return { phase: 'result', res: { ...out, gain, goal }, ...add };
  }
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

async function finishGuess(w, k) {
  const h = await hidden(k);
  const r = at(k);
  if (!r || r.phase !== 'guess') return;
  const same = (WORDS[h.cat] || []).find(x => nameOfWord(x) === h.word) || h.word;
  const hit = w !== null && [h.word, ...same.split('/')].some(x => norm(x) === norm(w));
  await put(k, finish(r, h, r.votes || {}, { pick: h.liar, tie: false, guess: w, win: hit ? 'liar' : 'citizen' }));
}

async function toLobby() {
  const b = C.writeBatch(C.db);
  Object.entries(P()).forEach(([u, p]) => { if (p.out) b.delete(R().ref('players', u)); });
  // 우승자가 나왔으면 점수를 처음부터
  const over = champs(room()).length > 0;
  b.update(R().ref(), { phase: 'lobby', ...(over ? { scores: {} } : {}) });
  await b.commit();
}
