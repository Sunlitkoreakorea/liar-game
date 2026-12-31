// 원탁에 둘러앉은 사람들. 이름과 말풍선은 캔버스 위에 따로 얹어서 무엇에도 가리지 않는다.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';

const SHIRT = [0xc8452f, 0x2f6f8f, 0xd9a03a, 0x4f7d4a, 0x7a5a94, 0xd77f5a, 0x3b4a6b, 0x9a3f5c, 0x5f8f8a, 0xb8863b, 0x6b7a3a, 0x8a5a44];
const HAIR = [0x241c18, 0x3a2a20, 0x5a3b26, 0x1c1c22, 0x6e4a2c, 0x2e2420];
const SKIN = [0xf0c9a4, 0xe6b88f, 0xf4d4b4, 0xd9a67c];
const INK = '#141414';
const TOP = 0.8;                                  // 탁자 높이
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, flatShading: true, ...extra });
const mesh = (geo, m, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => {
  const x = new THREE.Mesh(geo, m);
  x.position.set(...p); x.rotation.set(...r); x.scale.set(...s);
  x.castShadow = true;
  return x;
};

const BOX = new THREE.BoxGeometry(1, 1, 1);
const BALL = new THREE.IcosahedronGeometry(1, 2);
const DOME = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.52);
const BODY = new THREE.CylinderGeometry(0.2, 0.25, 0.5, 9);
const LIMB = new THREE.CylinderGeometry(0.066, 0.058, 1, 7);
const SEAT = new THREE.CylinderGeometry(0.27, 0.24, 0.08, 12);
const LEG = new THREE.CylinderGeometry(0.05, 0.05, 0.42, 6);
const eyeM = new THREE.MeshBasicMaterial({ color: 0x1a1512 });
const mouthM = new THREE.MeshBasicMaterial({ color: 0x7a2f28 });
const cardM = mat(0xd22f1c);
const woodM = mat(0x6d4a30);

function makeHair(k, m) {
  const g = new THREE.Group();
  g.add(mesh(DOME, m, [0, 0.03, -0.025], [-0.28, 0, 0], [0.226, 0.225, 0.226]));
  if (k === 1) {                                  // 단발
    g.add(mesh(BOX, m, [0, -0.06, -0.15], [0, 0, 0], [0.38, 0.3, 0.12]));
    [-1, 1].forEach(s => g.add(mesh(BOX, m, [s * 0.195, -0.05, -0.04], [0, 0, 0], [0.06, 0.28, 0.2])));
  } else if (k === 2) {                           // 묶은 머리
    g.add(mesh(BALL, m, [0, 0.2, -0.16], [0, 0, 0], [0.1, 0.1, 0.1]));
  } else if (k === 3) {                           // 앞머리
    g.add(mesh(BOX, m, [0, 0.13, 0.165], [-0.25, 0, 0], [0.32, 0.1, 0.07]));
  } else if (k === 4) {                           // 긴 머리
    g.add(mesh(BOX, m, [0, -0.17, -0.17], [0.08, 0, 0], [0.36, 0.52, 0.1]));
  }
  return g;
}

function makePerson(i) {
  const own = [];
  const M = (c, e) => { const m = mat(c, e); own.push(m); return m; };
  const shirt = M(SHIRT[i % SHIRT.length]), skin = M(SKIN[(i * 3) % SKIN.length]), hair = M(HAIR[(i * 5) % HAIR.length]), pants = M(0x2b2c33);
  const g = new THREE.Group();
  // 의자
  g.add(mesh(SEAT, woodM, [0, 0.44, -0.02]));
  [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.13], [0.15, 0.13]].forEach(([x, z]) => g.add(mesh(LEG, woodM, [x, 0.21, z])));
  // 다리
  [-1, 1].forEach(s => {
    g.add(mesh(LIMB, pants, [s * 0.11, 0.53, 0.17], [Math.PI / 2, 0, 0], [1.25, 0.4, 1.25]));
    g.add(mesh(LIMB, pants, [s * 0.11, 0.28, 0.36], [0, 0, 0], [1.05, 0.5, 1.05]));
    g.add(mesh(BOX, eyeM, [s * 0.11, 0.04, 0.41], [0, 0, 0], [0.11, 0.08, 0.22]));
  });
  // 윗몸: 허리를 축으로 기운다
  const up = new THREE.Group(); up.position.y = 0.5;
  up.add(mesh(BODY, shirt, [0, 0.26, 0], [0, 0, 0], [1, 1, 0.78]));
  up.add(mesh(LIMB, skin, [0, 0.54, 0], [0, 0, 0], [1, 0.1, 1]));
  const head = new THREE.Group(); head.position.set(0, 0.75, 0.01);
  head.add(mesh(BALL, skin, [0, 0, 0], [0, 0, 0], [0.2, 0.215, 0.2]));
  head.add(makeHair(i % 5, hair));
  const eyes = [-0.075, 0.075].map(x => mesh(BALL, eyeM, [x, 0.01, 0.182], [0, 0, 0], [0.022, 0.03, 0.02]));
  const mouth = mesh(BOX, mouthM, [0, -0.09, 0.176], [0.2, 0, 0], [0.075, 0.016, 0.03]);
  head.add(...eyes, mouth);
  up.add(head);
  const arms = [-1, 1].map(s => {
    const a = new THREE.Group(); a.position.set(s * 0.235, 0.44, 0.02);
    a.add(mesh(LIMB, shirt, [0, -0.15, 0], [0, 0, 0], [1.1, 0.32, 1.1]));
    const fore = new THREE.Group(); fore.position.y = -0.3;
    fore.add(mesh(LIMB, skin, [0, -0.11, 0], [0, 0, 0], [0.9, 0.24, 0.9]));
    fore.add(mesh(BALL, skin, [0, -0.25, 0], [0, 0, 0], [0.066, 0.066, 0.066]));
    a.add(fore); up.add(a);
    return { a, fore, s };
  });
  const card = mesh(BOX, cardM, [0, -0.36, 0.02], [0, 0, 0], [0.15, 0.21, 0.015]);
  card.visible = false; arms[1].fore.add(card);
  g.add(up);
  return { g, up, head, eyes, mouth, arms, card, own, look: 0, raise: 0, lean: 0, slump: 0, talkTo: 0, seed: i * 1.7 };
}

function makeTag() {
  const el = document.createElement('div'); el.className = 'ptag';
  return el;
}

export function createPeople() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const root = document.createElement('div'); root.className = 'pstage';
  const canvas = renderer.domElement; canvas.setAttribute('aria-hidden', 'true');
  const layer = document.createElement('div'); layer.className = 'players';
  root.append(canvas, layer);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.3);
  sun.position.set(-3, 8, 5); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.02;
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb9a88c, 1.7), sun);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.ShadowMaterial({ opacity: 0.2 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

  // 탁자. 상판에 주제를 적는다
  const table = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.98, 0.09, 48), woodM);
  rim.position.y = TOP - 0.05; rim.castShadow = rim.receiveShadow = true;
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const felt = new THREE.Mesh(new THREE.CircleGeometry(0.93, 48), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
  felt.rotation.x = -Math.PI / 2; felt.position.y = TOP + 0.002; felt.receiveShadow = true;
  table.add(rim, felt);
  const pole = mesh(new THREE.CylinderGeometry(0.16, 0.3, TOP - 0.1, 12), woodM, [0, (TOP - 0.1) / 2, 0]);
  scene.add(table, pole);
  let topic = null;
  function paint(t) {
    if (t === topic) return;
    topic = t;
    const c = cv.getContext('2d');
    c.fillStyle = '#232220'; c.fillRect(0, 0, 512, 512);
    c.strokeStyle = '#3d3a34'; c.lineWidth = 5; c.beginPath(); c.arc(256, 256, 226, 0, Math.PI * 2); c.stroke();
    let px = 92; const font = () => { c.font = `800 ${px}px "Pretendard Variable", Pretendard, system-ui, sans-serif`; };
    font(); while (c.measureText(t).width > 330 && px > 30) { px -= 4; font(); }
    c.fillStyle = '#b5ae9f'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, 256, 262);
    tex.needsUpdate = true;
  }
  if (document.fonts) document.fonts.ready.then(() => { const t = topic; if (t !== null) { topic = null; paint(t); } });

  const folk = new Map();
  let order = [], speaker = null, said = null, slot = null, ro = null, raf = 0, last = 0, W = 0, H = 0, R = 1.5;
  const bub = document.createElement('div');      // 말풍선은 하나. 언제나 맨 위
  bub.className = 'pbub'; bub.hidden = true;
  layer.appendChild(bub);

  function layout() {
    const n = order.length;
    const rt = Math.max(0.95, Math.min(n, 12) * 0.235 + Math.max(0, n - 12) * 0.06);   // 12명을 넘으면 촘촘히 앉힌다
    R = rt + 0.36;
    layer.classList.toggle('many', n > 16);
    table.scale.set(rt, 1, rt); floor.scale.setScalar(R + 1.4);
    Object.assign(sun.shadow.camera, { left: -R - 1, right: R + 1, top: R + 1.6, bottom: -R - 1, near: 1, far: 20 });
    sun.shadow.camera.updateProjectionMatrix();
    const me = Math.max(0, order.findIndex(u => folk.get(u).me));
    order.forEach((u, i) => {
      const f = folk.get(u), a = Math.PI / 2 + ((i - me) / n) * Math.PI * 2;
      f.g.position.set(Math.cos(a) * R, 0, Math.sin(a) * R);
      f.g.lookAt(0, 0, 0);
      f.ang = Math.atan2(-Math.cos(a), -Math.sin(a));
      f.up2 = n > 16 && Math.sin(a) < -0.55 && i % 2 === 1;   // 뒷줄은 이름표를 한 칸씩 엇갈린다
    });
    fit();
  }

  // 모두의 머리와 이름표, 뒷줄 말풍선 자리까지 들어오게 카메라 거리를 맞춘다
  const v = new THREE.Vector3();
  function fit() {
    if (!W || !H || !order.length) return;
    camera.aspect = W / H; camera.updateProjectionMatrix();
    const head = Math.min(92, H * 0.27), el = 0.64;
    const look = new THREE.Vector3();
    const box = d => {
      camera.position.set(0, look.y + Math.sin(el) * d, look.z + Math.cos(el) * d);
      camera.lookAt(look); camera.updateMatrixWorld();
      let x = 0, t = Infinity, b = -Infinity;
      folk.forEach(f => {
        for (const [dx, y, o] of [[0, 1.52, 1], [0.36, 0.9, 1], [-0.36, 0.9, 1], [0, 0, 1 + 0.26 / R]]) {
          v.set(f.g.position.x * o + dx, y, f.g.position.z * o).project(camera);
          x = Math.max(x, Math.abs(v.x) * W / 2);
          const sy = (1 - v.y) * H / 2; t = Math.min(t, sy); b = Math.max(b, sy);
        }
      });
      return { x, t, b };
    };
    let d = 6;
    look.set(0, 0.6, 0);
    for (let k = 0; k < 14; k++) {
      const q = box(d);
      const s = Math.max(q.x / (W / 2 - 14), (q.b - q.t) / (H - head - 8));
      d *= 1 + (s - 1) * 0.8;
      const q2 = box(d);
      // 위에는 말풍선 자리를 남기고 세로로 맞춘다
      const mid = (q2.t + q2.b) / 2, want = head + (H - head - 8) / 2;
      const per = 2 * d * Math.tan(camera.fov * Math.PI / 360) / H;
      look.y += (want - mid) * per / Math.cos(el);
    }
    box(d);
  }

  function update(s) {
    const ids = s.people.map(p => p.u);
    let changed = ids.length !== order.length || ids.some((u, i) => u !== order[i]);
    for (const [u, f] of folk) if (!ids.includes(u)) { scene.remove(f.g); f.tag.remove(); f.own.forEach(m => m.dispose()); folk.delete(u); }
    s.people.forEach((p, i) => {
      let f = folk.get(p.u);
      if (!f) { f = makePerson(i); f.tag = makeTag(); folk.set(p.u, f); scene.add(f.g); layer.appendChild(f.tag); changed = true; }
      if (f.me !== p.me) changed = true;
      f.me = p.me; f.voted = p.voted; f.card.visible = p.voted;
      if (f.out !== p.out) { f.out = p.out; f.own.forEach(m => { m.transparent = p.out; m.opacity = p.out ? 0.35 : 1; m.needsUpdate = true; }); }
      const label = `${p.rank || 0}:${p.name}`;
      if (f.label !== label) {
        f.label = label;
        f.tag.textContent = p.name;
        if (p.rank) { const b = document.createElement('b'); b.className = `rk${p.rank === 1 ? ' top' : ''}`; b.textContent = `${p.rank}위`; f.tag.prepend(b); }
      }
      f.tag.dataset.seat = p.u;
      f.tag.className = `ptag${p.me ? ' me' : ''}${p.u === s.speaker ? ' now' : ''}${p.out ? ' out' : ''}${p.voted ? ' voted' : ''}`;
    });
    order = ids; speaker = s.speaker;
    paint(s.topic || '');
    const key = s.said ? `${s.said.k}:${s.said.u}` : null;
    if (key !== (said && said.key)) {
      said = s.said ? { ...s.said, key } : null;
      bub.hidden = !said;
      if (said) {
        bub.textContent = said.t;
        bub.classList.remove('pop'); void bub.offsetWidth; bub.classList.add('pop');
        const f = folk.get(said.u);
        if (f && !s.old) f.talkTo = performance.now() + Math.min(3200, 900 + said.t.length * 110);
      }
    }
    if (changed) layout();
    if (slot) draw(performance.now(), 0);
  }

  const toward = (a, b, k) => a + (b - a) * k;
  function draw(now, dt) {
    const t = still ? 0 : now / 1000, k = dt ? 1 - Math.exp(-dt * 7) : 1;
    const eye = said && folk.has(said.u) && now < folk.get(said.u).talkTo ? said.u : (speaker || (said && said.u));
    folk.forEach((f, u) => {
      const talk = !still && now < f.talkTo, turn = u === speaker;
      // 말하는 사람 쪽으로 고개를 돌린다
      let look = Math.sin(t * 0.5 + f.seed * 3) * 0.16;
      const e = eye && eye !== u ? folk.get(eye) : null;
      if (e) {
        let a = Math.atan2(e.g.position.x - f.g.position.x, e.g.position.z - f.g.position.z) - f.ang;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        look = Math.max(-1.1, Math.min(1.1, a));
      }
      f.look = toward(f.look, f.out ? 0 : look, k * 0.6);
      f.lean = toward(f.lean, talk ? 0.16 : turn ? 0.08 : 0, k);
      f.raise = toward(f.raise, f.voted && !f.out ? 1 : 0, k);
      f.slump = toward(f.slump, f.out ? 1 : 0, k);
      const br = Math.sin(t * 1.7 + f.seed) * 0.012;
      f.up.rotation.x = f.lean + f.slump * 0.75 + br;
      f.head.rotation.set(f.slump * 0.5 + (talk ? Math.sin(t * 9) * 0.07 : turn ? Math.sin(t * 2.2) * 0.05 : 0), f.look, turn && !talk ? 0.09 : 0);
      f.mouth.scale.y = talk ? 0.02 + Math.abs(Math.sin(t * 13)) * 0.06 : 0.016;
      const blink = !still && (t + f.seed) % 3.7 < 0.13 ? 0.1 : 1;
      f.eyes.forEach(x => { x.scale.y = 0.03 * blink; });
      f.arms.forEach(({ a, fore, s }) => {
        // 두 손은 탁자 위. 말할 때는 한 손을 흔들고, 투표하면 카드를 든다
        const g = talk && s > 0 ? 1 : 0, r = s > 0 ? f.raise : 0;
        a.rotation.x = toward(toward(-0.75, -1.05 + Math.sin(t * 8) * 0.16, g), -2.75, r) - f.lean * 0.6;
        a.rotation.z = s * toward(0.16, 0.04, r);
        fore.rotation.x = toward(toward(-0.68, -1.25 + Math.sin(t * 8 + 1) * 0.3, g), -0.12, r);
        fore.rotation.z = -s * 0.5 * (1 - r) * (1 - g);
      });
      if (f.card.visible) f.card.rotation.x = 0.1;
    });
    renderer.render(scene, camera);
    place();
  }

  // 이름표와 말풍선 자리
  function place() {
    folk.forEach(f => {
      f.head.getWorldPosition(v); v.y += 0.27;
      v.project(camera);
      f.x = (v.x + 1) * W / 2; f.y = (1 - v.y) * H / 2 - (f.up2 ? f.tag.offsetHeight : 0);
      const w = f.tag.offsetWidth / 2, x = Math.max(w, Math.min(W - w, f.x));
      f.tag.style.transform = `translate(${x.toFixed(1)}px,${f.y.toFixed(1)}px) translate(-50%,-100%)`;
      f.tag.style.zIndex = Math.max(1, Math.round(f.y));
    });
    const f = said && folk.get(said.u);
    bub.hidden = !f;
    if (!f) return;
    const w = bub.offsetWidth / 2, h = bub.offsetHeight, th = f.tag.offsetHeight;
    const x = Math.max(w, Math.min(W - w, f.x)), y = f.y - th - 9;
    // 위로 넘치면 화면 안으로 내린다
    bub.style.transform = `translate(${x.toFixed(1)}px,${Math.max(h - 6, y).toFixed(1)}px) translate(-50%,-100%)`;
    bub.style.setProperty('--tail', `${Math.max(14, Math.min(2 * w - 14, f.x - x + w)).toFixed(1)}px`);
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!slot || !root.isConnected || document.hidden) { last = now; return; }
    if (now - last < 30) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    draw(now, dt);
  }

  function resize() {
    if (!slot) return;
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h || (w === W && h === H)) return;
    W = w; H = h; renderer.setSize(w, h, false); fit(); draw(performance.now(), 0);
  }

  return {
    mount(el) {
      if (slot === el && root.parentNode === el) return;
      slot = el; el.appendChild(root);
      if (ro) ro.disconnect();
      ro = new ResizeObserver(resize); ro.observe(root);
      resize();
      if (!raf) raf = requestAnimationFrame(frame);
    },
    unmount() {
      if (ro) ro.disconnect();
      ro = null; slot = null; root.remove();
      cancelAnimationFrame(raf); raf = 0;
    },
    update,
    // 화면에서 그 사람 가슴께 위치 (투표 카드가 날아가는 곳)
    at(u) {
      const f = folk.get(u); if (!f || !slot) return null;
      const b = root.getBoundingClientRect();
      return { x: b.left + f.x, y: b.top + f.y + 24 };
    }
  };
}
