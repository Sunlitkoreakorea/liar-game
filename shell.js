// 라이어 게임과 마피아가 같이 쓰는 화면 틀: 첫 화면, 방 만들기와 입장, 초대 링크, 알림, 카드 누르기, 설정.
import * as C from './core.js?v=1';
import { fx } from './fx.js?v=7';

export const app = document.getElementById('app');
export const { esc } = C;

/* 주소창의 방 코드 */

export function setUrl(code) {
  const q = new URLSearchParams(location.search);
  if (code) q.set('r', code); else q.delete('r');
  const s = q.toString().replace(/emu=(&|$)/, 'emu$1');
  history.replaceState(null, '', location.pathname + (s ? '?' + s : ''));
}

export const inviteLink = code => location.origin + location.pathname + '?r=' + code + (C.EMU ? '&emu' : '');

/* 알림 한 줄 */

let toastT;
export function toast(t) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = t;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), 2600);
}

export async function copyLink(b, code) {
  const link = inviteLink(code);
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

/* 바뀐 곳만 다시 그리기 */

export function setFill(name, html) {
  const el = app.querySelector(`[data-fill="${name}"]`);
  if (el && el.__html !== html) { el.innerHTML = html; el.__html = html; }
}

// 같은 일을 두 번 하지 않도록 키마다 한 번만 실행한다. 실패하면 다시 할 수 있게 키를 지운다.
export function onceIn(done) {
  return (key, fn) => {
    if (done.has(key)) return;
    done.add(key);
    Promise.resolve().then(fn).catch(e => { done.delete(key); toast(C.errText(e)); });
  };
}

/* 누르고 있는 동안만 보이는 카드. 누른 채 움직이면 따라 기운다. */

export function bindHold(tilt = 16) {
  const c = app.querySelector('[data-hold]');
  if (!c) return;
  const on = e => { e.preventDefault(); c.classList.add('open'); };
  const off = () => { c.classList.remove('open'); c.style.removeProperty('--rx'); c.style.removeProperty('--ry'); };
  c.addEventListener('pointerdown', on);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => c.addEventListener(ev, off));
  c.addEventListener('pointermove', e => {
    const b = c.getBoundingClientRect();
    c.style.setProperty('--ry', `${((e.clientX - b.left) / b.width - 0.5) * tilt}deg`);
    c.style.setProperty('--rx', `${-((e.clientY - b.top) / b.height - 0.5) * tilt}deg`);
  });
  c.addEventListener('contextmenu', e => e.preventDefault());
  c.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); c.classList.add('open'); } });
  c.addEventListener('keyup', off);
  c.addEventListener('blur', off);
}

/* 위 줄 */

export function barHtml(brand, code) {
  return `<header class="bar">
    <span class="brand">${brand}</span>
    <button class="chip ghost" data-act="settings">설정</button>
    <button class="chip" data-act="copy" title="초대 링크 복사">${esc(code)}</button>
    <button class="chip ghost" data-act="leave">나가기</button>
  </header>`;
}

/* 설정. 이 기기에만 적용된다 */

let sheet = null;
export function closeSettings() { if (sheet) { sheet.remove(); sheet = null; } }

// more: 그 게임에만 있는 스위치 [{ key, label, on(), flip() }], room: 방 설정 화면(HTML)
export function openSettings(more = [], room = '') {
  closeSettings();
  const sw = (k, label, on) => `<div class="row"><span>${label}</span><button class="switch${on ? ' on' : ''}" data-s="${k}" role="switch" aria-checked="${on}" aria-label="${label}"><i></i></button></div>`;
  const vol = (k, label) => `<label class="row"><span>${label}</span><input type="range" min="0" max="100" step="5" value="${fx.vol(k)}" data-v="${k}"></label>`;
  sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.innerHTML = `<div class="panel" role="dialog" aria-label="설정">
    <div class="sheet-h"><h2>설정</h2><button class="chip" data-s="close">닫기</button></div>
    <div class="rows">
      ${sw('sound', '소리', fx.sound())}
      ${vol('music', '배경 음악')}
      ${vol('sfx', '효과음')}
      ${vol('voice', '진행자 목소리')}
      <div class="row"><span data-song></span><button class="chip" data-s="next">다음 곡</button></div>
      ${sw('scene', '연출 영상', fx.scenes())}
      ${more.map(m => sw(m.key, m.label, m.on())).join('')}
    </div>
    ${room ? `<h2 class="label">방 설정</h2>${room}` : ''}
  </div>`;
  const song = () => { if (sheet) sheet.querySelector('[data-song]').textContent = fx.song() || '음악 멈춤'; };
  song();
  fx.onSong(song);
  sheet.addEventListener('input', e => { if (e.target.dataset.v) fx.setVol(e.target.dataset.v, Number(e.target.value)); });
  sheet.addEventListener('click', e => {
    if (e.target === sheet) return closeSettings();
    const b = e.target.closest('[data-s]');
    if (!b) return;
    const k = b.dataset.s;
    if (k === 'close') return closeSettings();
    if (k === 'next') return fx.nextSong();
    const m = more.find(x => x.key === k);
    const on = m ? m.flip() : fx.toggle(k);
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on);
  });
  document.body.appendChild(sheet);
  sheet.querySelector('[data-s="close"]').focus();
}
addEventListener('keydown', e => { if (e.key === 'Escape') closeSettings(); });

/* 첫 화면과 입장 */

// game: { col, max, nameKey, hero, init(), signedIn(uid), enter(code), onHome() }
export function startShell(game) {
  let me = null, busy = false;

  function home(err = '', code = '') {
    if (game.onHome) game.onHome();
    const name = localStorage.getItem(game.nameKey) || '';
    app.innerHTML = `
      <section class="home">
        ${game.hero}
        <label class="field"><span>이름</span>
          <input id="name" maxlength="12" autocomplete="off" value="${esc(name)}"></label>
        <div class="join">
          <input id="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false"
            placeholder="방 코드" value="${esc(code)}">
          <button class="btn" data-act="join">입장</button>
        </div>
        <button class="btn line" data-act="create">방 만들기</button>
        <p class="err" id="err">${esc(err)}</p>
        <a class="credit" href="credits.html">음악 Blue Dot Sessions, CC BY-NC 4.0</a>
      </section>`;
    const nameIn = document.getElementById('name'), codeIn = document.getElementById('code');
    codeIn.addEventListener('input', () => {
      const v = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (v !== codeIn.value) codeIn.value = v;
    });
    codeIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) doJoin(); });
    nameIn.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      if (codeIn.value.trim()) doJoin(); else doCreate();
    });
    app.querySelector('[data-act="join"]').addEventListener('click', doJoin);
    app.querySelector('[data-act="create"]').addEventListener('click', doCreate);
    nameIn.focus();
  }

  const showErr = t => { const e = document.getElementById('err'); if (e) e.textContent = t; };

  function readName() {
    const n = document.getElementById('name').value.trim().replace(/\s+/g, ' ');
    if (!n) { showErr('이름을 적어 주세요'); return null; }
    localStorage.setItem(game.nameKey, n);
    return n;
  }

  async function doCreate() {
    if (busy || !me) return;
    const name = readName(); if (!name) return;
    busy = true; showErr('');
    try { game.enter(await C.createRoom(game.col, me, name, game.init())); } catch (e) { showErr(C.errText(e)); }
    busy = false;
  }

  async function doJoin() {
    if (busy || !me) return;
    const name = readName(); if (!name) return;
    const code = document.getElementById('code').value.trim().toUpperCase();
    if (!C.CODE_RE.test(code)) return showErr('방 코드 4자리를 확인해 주세요');
    busy = true; showErr('');
    try {
      await C.joinRoom(game.col, code, me, name, game.max);
      game.enter(code);
    } catch (e) { showErr(C.errText(e)); }
    busy = false;
  }

  // 주소에 방 코드가 있고 이미 자리가 있으면 바로 들어간다
  async function boot() {
    app.innerHTML = '<p class="dim pad">연결 중</p>';
    try { me = await C.signIn(); } catch (e) { home(C.errText(e)); return null; }
    game.signedIn(me);
    const code = (new URLSearchParams(location.search).get('r') || '').toUpperCase();
    if (C.CODE_RE.test(code)) {
      try {
        const seat = await C.hasSeat(game.col, code, me);
        if (seat) {
          await C.joinRoom(game.col, code, me, seat.name, game.max);
          game.enter(code);
          return me;
        }
      } catch { /* 방이 없어졌으면 첫 화면으로 */ }
    }
    home('', code);
    return me;
  }

  return { boot, home, me: () => me };
}
