// 사건 영상, 효과음, 진행자 목소리, 배경 음악. 라이어 게임과 마피아가 같이 쓴다.
// 영상은 소리 없이 재생하고, 소리는 Web Audio로 따로 낸다(휴대폰에서도 첫 탭 뒤엔 언제든 나게).

const HIT = {"liar-start":{"hit":18,"styles":[2],"n":1},"liar-vote":{"hit":66,"styles":[0],"n":1},"liar-caught":{"hit":30,"styles":[0,1,2],"n":3},"liar-wrong":{"hit":36,"styles":[0,1,2],"n":3},"liar-kill":{"hit":30,"styles":[0,1,2],"n":3},"liar-escape":{"hit":40,"styles":[0,1,2],"n":3},"mafia-start":{"hit":30,"styles":[2],"n":1},"mafia-night":{"hit":22,"styles":[2],"n":1},"mafia-calm":{"hit":28,"styles":[2],"n":1},"mafia-killed":{"hit":24,"styles":[0,1,2],"n":3},"mafia-exec":{"hit":40,"styles":[0,1,2],"n":3},"mafia-mwin":{"hit":20,"styles":[0,1,2],"n":3},"mafia-cwin":{"hit":20,"styles":[0,1,2],"n":3},"mafia-clown":{"hit":16,"styles":[0,1,2],"n":3}};
const base = new URL('./fx/', import.meta.url).href;
const get = k => localStorage.getItem(k) !== 'off';

let ctx = null, master = null, musicGain = null;
const buffers = new Map(), blobs = new Map();
let music = null, musicName = null;
const queue = [];
let playing = null, onIdle = null;

export const fx = {
  sound: () => get('pfx-sound'),
  scenes: () => get('pfx-scene'),
  toggle(k) {
    const key = k === 'sound' ? 'pfx-sound' : 'pfx-scene';
    localStorage.setItem(key, get(key) ? 'off' : 'on');
    if (k === 'sound') { applyMute(); if (fx.sound()) unlock(); }
    if (k === 'scene' && !fx.scenes()) skip(true);
    return get(key);
  },
  busy: () => !!playing || queue.length > 0,
  onIdle(fn) { onIdle = fn; },
  preload,
  play,
  voice,
  bgm,
  pick
};

function applyMute() { if (master) master.gain.value = fx.sound() ? 1 : 0; }

function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.connect(ctx.destination);
    musicGain = ctx.createGain(); musicGain.gain.value = 0.55; musicGain.connect(master);
    applyMute();
  }
  if (ctx.state === 'suspended') ctx.resume();
  if (musicName && !music) bgm(musicName);
}
addEventListener('pointerdown', unlock, { capture: true });
addEventListener('keydown', unlock, { capture: true });

async function audio(path) {
  if (buffers.has(path)) return buffers.get(path);
  const p = (async () => {
    const res = await fetch(base + path);
    if (!res.ok) throw new Error(path);
    const ab = await res.arrayBuffer();
    if (!ctx) unlockSilently();
    return await ctx.decodeAudioData(ab);
  })();
  buffers.set(path, p);
  p.catch(() => buffers.delete(path));
  return p;
}
function unlockSilently() {
  const AC = window.AudioContext || window.webkitAudioContext;
  ctx = new AC();
  master = ctx.createGain(); master.connect(ctx.destination);
  musicGain = ctx.createGain(); musicGain.gain.value = 0.55; musicGain.connect(master);
  applyMute();
}

async function video(name) {
  if (blobs.has(name)) return blobs.get(name);
  const p = fetch(`${base}v/${name}.mp4`).then(r => { if (!r.ok) throw new Error(name); return r.blob(); }).then(b => URL.createObjectURL(b));
  blobs.set(name, p);
  p.catch(() => blobs.delete(name));
  return p;
}

// 같은 방의 모두가 같은 영상을 보게 방 코드와 판 번호로 고른다
export function pick(ev, seed) {
  const n = HIT[ev]?.n || 1;
  let h = 2166136261;
  for (const c of `${seed}:${ev}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return `${ev}-${HIT[ev].styles[(h >>> 0) % n]}`;
}

function preload(events) {
  const idle = window.requestIdleCallback || (f => setTimeout(f, 300));
  idle(async () => {
    for (const ev of events) {
      if (!HIT[ev]) continue;
      for (const s of HIT[ev].styles) await video(`${ev}-${s}`).catch(() => {});
      await audio(`sfx/${ev}.mp3`).catch(() => {});
    }
  });
}

function playBuf(buf, when = 0, gain = 1) {
  if (!ctx || !buf) return null;
  const s = ctx.createBufferSource(); s.buffer = buf;
  const g = ctx.createGain(); g.gain.value = gain;
  s.connect(g); g.connect(master);
  s.start(ctx.currentTime + when);
  return s;
}

export async function voice(line, delay = 0) {
  try { const b = await audio(`voice/${line}.mp3`); playBuf(b, delay, 1); } catch {}
}

export async function bgm(name) {
  if (name === musicName && (music || !ctx)) return;
  musicName = name;
  if (!ctx) return;
  const old = music; music = null;
  if (old) {
    old.g.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
    setTimeout(() => { try { old.s.stop(); } catch {} }, 2000);
  }
  if (!name) return;
  try {
    const b = await audio(`bgm/${name}.mp3`);
    if (musicName !== name || music) return;
    const s = ctx.createBufferSource(); s.buffer = b; s.loop = true;
    const g = ctx.createGain(); g.gain.value = 0;
    s.connect(g); g.connect(musicGain); s.start();
    g.gain.setTargetAtTime(1, ctx.currentTime, 0.8);
    music = { s, g, name };
  } catch {}
}

function duck(on) {
  if (!ctx || !musicGain) return;
  musicGain.gain.setTargetAtTime(on ? 0.12 : 0.55, ctx.currentTime, on ? 0.08 : 0.6);
}

// item: { ev, seed, title, sub, line, after }
export function play(item) {
  if (!fx.scenes()) { if (item.line) voice(item.line); if (item.after) voice(item.after, 2.2); return; }
  queue.push(item);
  if (!playing) next();
}

function skip(all) {
  if (all) queue.length = 0;
  if (playing) playing.end();
}

async function next() {
  const item = queue.shift();
  if (!item) { playing = null; duck(false); if (onIdle) onIdle(); return; }
  const name = pick(item.ev, item.seed);
  const hit = HIT[item.ev].hit / 30;
  const el = document.createElement('div');
  el.className = 'pfx';
  el.innerHTML = `<video muted playsinline preload="auto"></video>
    <div class="pfx-t"><b></b><span></span></div>`;
  el.querySelector('b').textContent = item.title || '';
  el.querySelector('span').textContent = item.sub || '';
  if (item.tone) el.dataset.tone = item.tone;
  const v = el.querySelector('video');
  let done = false, timer = 0;
  const srcs = [];
  const end = () => {
    if (done) return; done = true;
    clearTimeout(timer);
    srcs.forEach(s => { try { s.stop(); } catch {} });
    el.classList.add('out');
    setTimeout(() => { el.remove(); next(); }, 260);
  };
  playing = { end };
  el.addEventListener('pointerdown', end);
  document.body.appendChild(el);
  duck(true);
  let url = null;
  try { url = await Promise.race([video(name), new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 2500))]); } catch {}
  if (done) return;
  if (url) {
    v.src = url;
    v.addEventListener('ended', end);
    v.play().catch(() => {});
  } else el.classList.add('novideo');
  el.classList.add('in');
  setTimeout(() => el.classList.add('hit'), hit * 1000);
  try { const b = await audio(`sfx/${item.ev}.mp3`); if (!done) srcs.push(playBuf(b, 0, 0.9)); } catch {}
  if (item.line) audio(`voice/${item.line}.mp3`).then(b => { if (!done) srcs.push(playBuf(b, Math.max(0, hit - 0.15), 1)); }).catch(() => {});
  if (item.after) voice(item.after, 3.4);
  timer = setTimeout(end, url ? 4500 : 2600);
}

const css = document.createElement('style');
css.textContent = `
.pfx{position:fixed;inset:0;z-index:50;background:#000;display:grid;place-items:center;opacity:0;transition:opacity .18s;cursor:pointer;touch-action:manipulation}
.pfx.in{opacity:1}.pfx.out{opacity:0;transition:opacity .25s}
.pfx video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.pfx.novideo{background:radial-gradient(circle,#3a0d0d,#000 70%)}
.pfx-t{position:relative;display:grid;gap:6px;justify-items:center;text-align:center;padding:14px 28px;max-width:92vw;
  background:rgba(0,0,0,.62);color:#fff;transform:scale(1.6);opacity:0;transition:transform .32s cubic-bezier(.2,1.6,.4,1),opacity .12s}
.pfx.hit .pfx-t{transform:none;opacity:1}
.pfx-t b{font-size:clamp(34px,11vw,64px);font-weight:900;letter-spacing:-.02em;line-height:1.05;word-break:keep-all}
.pfx-t span{font-size:clamp(15px,4.4vw,20px);font-weight:600;opacity:.9;word-break:keep-all}
.pfx-t span:empty,.pfx-t b:empty{display:none}
.pfx-t:has(b:empty):has(span:empty){display:none}
@media (prefers-reduced-motion:reduce){.pfx-t{transition:none;transform:none}}`;
document.head.appendChild(css);
