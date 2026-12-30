// 방 만들기, 입장, 방장 넘기기, 서버 시각 맞추기. 라이어 게임과 마피아 게임이 같은 파일을 쓴다.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth, signInAnonymously, connectAuthEmulator, setPersistence,
  browserLocalPersistence, browserSessionPersistence
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  initializeFirestore, connectFirestoreEmulator, doc, collection, getDoc, getDocs, setDoc,
  updateDoc, deleteDoc, onSnapshot, runTransaction, serverTimestamp, writeBatch,
  query, orderBy, limitToLast, addDoc, arrayUnion, increment
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

export {
  doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, onSnapshot,
  runTransaction, serverTimestamp, writeBatch, query, orderBy, limitToLast, addDoc, arrayUnion, increment
};

const qs = new URLSearchParams(location.search);
export const EMU = qs.has('emu');

const CFG = EMU
  ? { apiKey: 'demo-key', authDomain: 'demo-party.firebaseapp.com', projectId: 'demo-party' }
  : {
      apiKey: 'AIzaSyAoOsrrqFrtjBGLxplsEfmf4XIVkDDsJfc',
      authDomain: 'final-planner-4f551.firebaseapp.com',
      projectId: 'final-planner-4f551'
    };

const app = initializeApp(CFG);
export const auth = getAuth(app);
export const db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
if (EMU) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

export async function signIn() {
  // 시험 모드에선 탭마다 다른 사람이 되도록 세션 저장소를 쓴다.
  await setPersistence(auth, EMU ? browserSessionPersistence : browserLocalPersistence);
  await auth.authStateReady();
  if (!auth.currentUser) await signInAnonymously(auth);
  return auth.currentUser.uid;
}

// I, O, 0, 1은 헷갈려서 뺀다. 32글자라 난수를 나눠도 치우치지 않는다.
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_RE = /^[A-HJ-NP-Z2-9]{4}$/;
export function newCode() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), x => ABC[x % 32]).join('');
}
export function randInt(n) {
  const lim = Math.floor(0x100000000 / n) * n;
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (a[0] >= lim);
  return a[0] % n;
}
export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export const pick = arr => arr[randInt(arr.length)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function errText(e) {
  const c = e && (e.code || e.message) || String(e);
  if (/admin-restricted|operation-not-allowed|ADMIN_ONLY/.test(c)) return 'Firebase 익명 로그인이 꺼져 있습니다';
  if (/permission-denied/.test(c)) return '권한이 없습니다';
  if (/unavailable|network/.test(c)) return '연결이 끊겼습니다';
  return c;
}

const ms = t => (t && typeof t.toMillis === 'function') ? t.toMillis() : 0;

export async function createRoom(col, me, name, init) {
  for (let i = 0; i < 10; i++) {
    const code = newCode();
    const ref = doc(db, col, code);
    try {
      await runTransaction(db, async t => {
        const s = await t.get(ref);
        if (s.exists()) throw new Error('TAKEN');
        t.set(ref, { host: me, hostSeen: serverTimestamp(), created: serverTimestamp(), g: 0, phase: 'lobby', ...init });
      });
    } catch (e) {
      if (e.message === 'TAKEN') continue;
      throw e;
    }
    await setDoc(doc(db, col, code, 'players', me), {
      name, joined: serverTimestamp(), ping: serverTimestamp(), out: false
    });
    return code;
  }
  throw new Error('방 코드를 만들지 못했습니다');
}

// 이미 들어와 있던 방이면 true, 처음이면 false
export async function joinRoom(col, code, me, name, maxPlayers) {
  const rs = await getDoc(doc(db, col, code));
  if (!rs.exists()) throw new Error('없는 방입니다');
  const pRef = doc(db, col, code, 'players', me);
  const ps = await getDoc(pRef);
  const all = await getDocs(collection(db, col, code, 'players'));
  const others = all.docs.filter(d => d.id !== me && !d.data().out);
  if (others.some(d => d.data().name === name)) throw new Error('같은 이름이 있습니다');
  if (!ps.exists() && others.length >= maxPlayers) throw new Error(`${maxPlayers}명까지 들어갈 수 있습니다`);
  if (ps.exists()) await updateDoc(pRef, { name, out: false, ping: serverTimestamp() });
  else await setDoc(pRef, { name, joined: serverTimestamp(), ping: serverTimestamp(), out: false });
  return ps.exists();
}

export async function hasSeat(col, code, me) {
  const ps = await getDoc(doc(db, col, code, 'players', me));
  return ps.exists() ? ps.data() : null;
}

// 방 하나를 지켜보는 연결. onChange는 방이나 사람 목록이 바뀔 때마다 불린다.
export function watchRoom(col, code, me, onChange, onError, onKicked) {
  const R = {
    col, code, me, room: null, players: {}, offset: 0, closed: false, ready: false,
    ref: (...p) => doc(db, col, code, ...p),
    now: () => Date.now() + R.offset
  };
  const roomRef = doc(db, col, code);
  const myRef = doc(db, col, code, 'players', me);
  const unsubs = [];
  let seenMs = -1, seenAt = Date.now(), claiming = false, hadSeat = false;
  let pingSent = 0;

  unsubs.push(onSnapshot(roomRef, s => {
    R.room = s.exists() ? s.data() : null;
    const hs = R.room ? ms(R.room.hostSeen) : 0;
    if (hs !== seenMs) { seenMs = hs; seenAt = Date.now(); }
    onChange('room');
  }, onError));

  // 서버에서 온 명단을 받기 전(ready가 false)에는 누가 나갔는지 판단하면 안 된다
  unsubs.push(onSnapshot(collection(db, col, code, 'players'), { includeMetadataChanges: true }, s => {
    const P = {};
    s.forEach(d => { P[d.id] = d.data(); });
    R.players = P;
    if (!s.metadata.fromCache) R.ready = true;
    const mine = P[me];
    if (mine) {
      hadSeat = true;
      if (pingSent && mine.ping && !s.metadata.hasPendingWrites) {
        const back = Date.now();
        R.offset = ms(mine.ping) - (pingSent + back) / 2;
        pingSent = 0;
      }
    } else if (hadSeat && !s.metadata.hasPendingWrites && !s.metadata.fromCache && !R.closed) {
      R.stop();
      onKicked();
      return;
    }
    onChange('players');
  }, onError));

  // 서버 시각과 내 시계 차이를 잰다
  pingSent = Date.now();
  updateDoc(myRef, { ping: serverTimestamp() }).catch(() => { pingSent = 0; });

  R.active = () => Object.entries(R.players)
    .filter(([, p]) => !p.out)
    .sort((a, b) => (ms(a[1].joined) - ms(b[1].joined)) || (a[0] < b[0] ? -1 : 1))
    .map(([u]) => u);

  R.isHost = () => !!R.room && R.room.host === me;

  const beat = setInterval(() => {
    if (R.isHost()) updateDoc(roomRef, { hostSeen: serverTimestamp() }).catch(() => {});
  }, 15000);

  // 방장 소식이 45초 넘게 없으면, 남은 사람 중 먼저 들어온 순서로 방장을 맡는다.
  // 앞 사람도 끊겨 있을 수 있어서 한 명마다 15초씩 더 기다렸다가 다음 사람이 맡는다
  const watch = setInterval(async () => {
    const r = R.room;
    if (!r || r.host === me || claiming) return;
    const turn = R.active().filter(u => u !== r.host).indexOf(me);
    if (turn < 0 || Date.now() - seenAt < 45000 + turn * 15000) return;
    claiming = true;
    try {
      await runTransaction(db, async t => {
        const s = await t.get(roomRef);
        const d = s.data();
        if (!d || d.host !== r.host || ms(d.hostSeen) !== seenMs) return;
        t.update(roomRef, { host: me, hostSeen: serverTimestamp() });
      });
    } catch (e) { /* 아직 덜 지났으면 규칙이 막는다. 다음에 다시 */ }
    claiming = false;
  }, 5000);

  R.stop = () => {
    R.closed = true;
    unsubs.forEach(u => u());
    clearInterval(beat);
    clearInterval(watch);
  };

  R.leave = async () => {
    const r = R.room;
    if (r && r.host === me) {
      const next = R.active().filter(u => u !== me)[0];
      if (next) await updateDoc(roomRef, { host: next, hostSeen: serverTimestamp() });
    }
    const playing = r && r.phase !== 'lobby' && (r.order || []).includes(me);
    R.closed = true;
    if (playing) await updateDoc(myRef, { out: true });
    else await deleteDoc(myRef);
    R.stop();
  };

  R.kick = u => deleteDoc(doc(db, col, code, 'players', u));

  return R;
}
