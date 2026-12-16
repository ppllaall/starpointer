{
const APP_VERSION = '12-17 v19 (오늘 밤·격자·목성 위성·아이피스 보기·별 호핑)';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toFixed(d);
const COMPASS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
const compass = az => COMPASS[Math.floor((Astro.norm360(az) + 22.5) / 45) % 8];

// ---------- 설정 ----------
const DEF = { focal: 600, aperture: 90, eps: [{ f: 25, a: 52, on: true }, { f: 10, a: 52, on: true }], mount: 'top', mirror: false,
  red: true, cons: true, meridian: true, gridAltAz: false, gridEq: false, equator: false, ecliptic: false, epMirror: true, hopFov: 5, labels: true, mag: 6.5, sound: true, vol: 0.6, voice: 'drop', manual: false, lat: 37.5665, lon: 126.978 };
let S = { ...DEF };
try { const raw = localStorage.getItem('sp.settings.v1'); if (raw) S = { ...DEF, ...JSON.parse(raw) }; } catch (e) {}
const save = () => { try { localStorage.setItem('sp.settings.v1', JSON.stringify(S)); } catch (e) {} };
if ((S.sv || 0) < 2) { S.voice = 'drop'; S.sv = 2; save(); }
if (S.sv < 3) { S.mag = Math.max(S.mag, 6.5); S.sv = 3; save(); }
if (S.meridian === undefined) { S.meridian = true; save(); }   // 기본 소리를 별방울로 맞춤
const tDefault = () => S.mount === 'top' ? [0, 1, 0] : [0, 0, -1];
const isFree = () => S.mount === 'free';
const trueFov = ep => ep.a / (S.focal / ep.f);
const widestFov = () => Math.max(0.3, ...S.eps.filter(e => e.on).map(trueFov), 0);

// ---------- 카탈로그 ----------
// stars: [ra, dec, mag, bv, hip, ko, en, bayer]
const STARS = DATA.stars.map(a => ({ j: Astro.vecRaDec(a[0], a[1]), mag: a[2], bv: a[3], label: a[5] || a[6] || '', e: [0, 0, 1] }));
const OBJS = [];
for (const b of BODIES) OBJS.push({ id: 'body-' + b.id, kind: 'body', body: b.id, ko: b.ko, en: b.en, mag: b.mag, detail: b.id === 'sun' ? '태양 필터 필수' : '' });
DATA.stars.forEach((a, i) => {
  if (a[5] || a[6] || a[2] <= 3.5) OBJS.push({ id: 'HIP' + a[4], kind: 'star', ko: a[5] || '', en: a[6] || a[7] || '', mag: a[2], star: i,
    detail: (a[7] ? a[7] + ' · ' : '') + fmt(a[2]) + '등급' });
});
const DSOS = DATA.dsos.map(d => ({ id: d[0], j: Astro.vecRaDec(d[5], d[6]), e: [0, 0, 1] }));
DATA.dsos.forEach((d, i) => OBJS.push({ id: d[0], kind: 'dso', dso: i, ko: /^M\d/.test(d[0]) ? d[0] + ' ' + (d[3] || d[4]) : d[3], en: d[2] || '', mag: d[7],
  detail: d[4] + (d[1] ? ' · ' + d[1] : '') + ' · ' + fmt(d[7]) + '등급' + (d[8] ? ' · ' + d[8] + '′' : '') }));
const CONS = DATA.cons.map(c => ({ id: c[0], ko: c[2], j: Astro.vecRaDec(c[3], c[4]), e: [0, 0, 1],
  segs: c[5].map(seg => seg.map(p => ({ j: Astro.vecRaDec(p[0], p[1]), e: [0, 0, 1] }))) }));
DATA.cons.forEach((c, i) => OBJS.push({ id: 'CON-' + c[0], kind: 'con', con: i, ko: c[2], en: c[1], mag: 3, detail: '별자리 중심' }));
const BYID = Object.fromEntries(OBJS.map(o => [o.id, o]));
// 6~8등급 어두운 별 (바이너리: ra u16, dec i16, mag u8, bv i8)
const FAINT = (() => { const bin = atob(DATA.faint), n = bin.length / 6 | 0, j = new Float32Array(n * 3), e = new Float32Array(n * 3), mag = new Float32Array(n), bv = new Float32Array(n);
  const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const dv = new DataView(u8.buffer);
  for (let i = 0; i < n; i++) { const o = i * 6, ra = dv.getUint16(o, true) / 65535 * 360, dec = dv.getInt16(o + 2, true) / 32767 * 90;
    const v = Astro.vecRaDec(ra, dec); j[i * 3] = v[0]; j[i * 3 + 1] = v[1]; j[i * 3 + 2] = v[2]; mag[i] = dv.getUint8(o + 4) / 50 + 4; bv[i] = dv.getInt8(o + 5) / 60; }
  return { n, j, e, mag, bv }; })();

// ---------- 상태 ----------
const st = { lat: S.lat, lon: S.lon, locSrc: '기본값(서울)', gps: null, J2E: null, H: null, bodies: {}, bodyT: 0,
  sensorOn: false, lastEvt: 0, compass: false, absolute: false, offset: null, R: null, syncs: [], sol: null,
  tube: [0, 1, 0], smooth: null, manual: { alt: 35, az: 180 }, fov: 40, target: null, sunOK: false, zone: 0,
  chimed: false, lastPip: 0, tour: null, tourOn: false, ep: -1, epPrevFov: 40, hopOn: false, hop: null };
st.sol = { b: 0, t: tDefault(), rms: null };

function objENU(o) {
  if (!o) return null;
  if (o.kind === 'body') return st.bodies[o.body] ? st.bodies[o.body].e : null;
  if (o.kind === 'star') return STARS[o.star].e;
  if (o.kind === 'dso') return DSOS[o.dso].e;
  if (o.kind === 'con') return CONS[o.con].e;
  return null;
}

// ---------- 시간: 실시간 또는 빨리 감기 ----------
const clock = { real: Date.now(), sim: Date.now(), speed: 1 };
const simNow = () => clock.sim + (Date.now() - clock.real) * clock.speed;
const setClock = (sim, speed) => { clock.sim = sim; clock.real = Date.now(); clock.speed = speed; st.bodyT = 0; computeSky(); };
const isLive = () => clock.speed === 1 && Math.abs(simNow() - Date.now()) < 60000;
function computeSky() {
  if (S.manual) { st.lat = S.lat; st.lon = S.lon; st.locSrc = '수동 입력'; }
  else if (st.gps) { st.lat = st.gps.lat; st.lon = st.gps.lon; st.locSrc = 'GPS'; }
  else { st.lat = S.lat; st.lon = S.lon; st.locSrc = 'GPS 대기 중 · 수동값'; }
  const now = simNow(), jd = Astro.jd(now);
  st.H = Astro.equToENU(Astro.norm360(Astro.gmst(jd) + st.lon), st.lat);
  st.J2E = M.mm(st.H, Astro.precession(jd));
  for (const s of STARS) s.e = Astro.refract(M.mv(st.J2E, s.j));
  for (const d of DSOS) d.e = Astro.refract(M.mv(st.J2E, d.j));
  { const J = st.J2E, F = FAINT; for (let i = 0; i < F.n; i++) { const x = F.j[i * 3], y = F.j[i * 3 + 1], z = F.j[i * 3 + 2];
      F.e[i * 3] = J[0][0] * x + J[0][1] * y + J[0][2] * z; F.e[i * 3 + 1] = J[1][0] * x + J[1][1] * y + J[1][2] * z; F.e[i * 3 + 2] = J[2][0] * x + J[2][1] * y + J[2][2] * z; } }
  for (const c of CONS) { c.e = M.mv(st.J2E, c.j); for (const seg of c.segs) for (const p of seg) p.e = Astro.refract(M.mv(st.J2E, p.j)); }
  if (Math.abs(now - st.bodyT) > 10000 || !st.bodies.sun || st.bodyLat !== st.lat) {
    st.bodyRaw = {};
    for (const b of BODIES) st.bodyRaw[b.id] = bodyPos(b.id, jd);
    st.bodyT = now; st.bodyLat = st.lat;
  }
  for (const b of BODIES) {
    const p = st.bodyRaw[b.id]; let v = M.mv(st.H, p.equ);
    if (b.id === 'moon') { const h = Astro.altAz(v); v = Astro.enu(Astro.topoAlt(h.alt, p.dist), h.az); }
    st.bodies[b.id] = { e: Astro.refract(v) };
  }
  st.moonIllum = (1 - V.dot(V.norm(st.bodyRaw.moon.equ), V.norm(st.bodyRaw.sun.equ))) / 2;
}

// ---------- 센서 ----------
function onOrient(e) {
  if (e.alpha == null || e.beta == null || e.gamma == null) return;
  const abs = e.type === 'deviceorientationabsolute' || (e.absolute === true && typeof e.webkitCompassHeading !== 'number');
  if (abs) st.absolute = true;
  if (st.absolute && e.type !== 'deviceorientationabsolute' && !e.absolute) return;
  const R0 = orientationMatrix(e.alpha, e.beta, e.gamma);
  if (!st.absolute) {
    const ch = e.webkitCompassHeading, acc = e.webkitCompassAccuracy;
    if (typeof ch === 'number' && !(acc < 0)) {
      st.compass = true;
      if (!st.syncs.length) {
        let h = null;
        if (Math.abs(e.beta) < 35 && Math.abs(e.gamma) < 35) h = Math.atan2(R0[0][1], R0[1][1]) * R2D;                     // 눕혀진 폰: 윗변 방향
        else if (e.beta > 55 && e.beta < 125 && Math.abs(e.gamma) < 35) h = Math.atan2(-R0[0][2], -R0[1][2]) * R2D;   // 세운 폰: 후면 카메라 방향
        if (h !== null) {
          const off = Astro.wrap180(h - ch);
          st.offset = st.offset == null ? off : st.offset + 0.08 * Astro.wrap180(off - st.offset);
        }
      }
    }
  }
  const off = st.absolute ? 0 : (st.offset || 0);
  st.R = M.mm(M.rotZ(off * D2R), R0);
  const raw = Sync.predict(st.R, st.sol.b, st.sol.t);
  if (st.smooth) {
    const a = V.angle(st.smooth, raw) > 5 ? 0.6 : 0.25;
    st.smooth = V.norm(V.add(V.mul(st.smooth, 1 - a), V.mul(raw, a)));
  } else st.smooth = raw;
  st.tube = st.smooth;
  st.lastEvt = performance.now();
}

async function startSensor() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') { noteMsg = '동작 센서 권한이 거부됐어요. 설정 → 앱 → Safari → 동작 및 방향 접근을 켜고, 페이지를 다시 여세요.'; return false; }
    }
  } catch (err) { noteMsg = '센서 권한 요청 실패 (https:// 주소에서 열어야 해요)'; return false; }
  if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', onOrient);
  window.addEventListener('deviceorientation', onOrient);
  st.sensorOn = true;
  return true;
}

function startGPS() {
  if (!navigator.geolocation) return;
  navigator.geolocation.watchPosition(p => { st.gps = { lat: p.coords.latitude, lon: p.coords.longitude }; computeSky(); },
    () => {}, { enableHighAccuracy: false, maximumAge: 600000, timeout: 30000 });
}

let wake = null;
async function keepAwake() { try { if (navigator.wakeLock && document.visibilityState === 'visible') wake = await navigator.wakeLock.request('screen'); } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });

// ---------- 소리: 실제 악기처럼 때리는 소리(배음 + 타격 잡음 + 약한 방 울림) ----------
const VOICES = [['drop', '별방울 (칼림바 톡톡, 추천)'], ['radar', '후진 레이더 삐삐 (1130Hz 삼각파)'], ['vess', '하이브리드 후진 외부음풍 (우웅 우웅, 흉내)'], ['car', '주차 경고음풍 (뚜뚜뚜, 흉내)'], ['marimba', '마림바 (나무 건반 톡톡)'], ['wood', '우드블록 (똑똑)'], ['bell', '작은 종 (딩딩)'], ['custom', '내 소리 파일 (녹음한 후진음 등)']];
const VOICE_F = { drop: 440, radar: 1130, vess: 500, car: 830, marimba: 440, wood: 820, bell: 660, custom: 1 };
// 사용자 소리 파일: IndexedDB에 원본 저장, 재생용 AudioBuffer는 메모리에
let customRaw = null, customBuf = null;
function idb(mode, fn) {
  return new Promise((res, rej) => {
    try {
      const r = indexedDB.open('byeolgil', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { const tx = r.result.transaction('kv', mode), q = fn(tx.objectStore('kv')); tx.oncomplete = () => res(q && q.result); tx.onerror = () => rej(tx.error); };
      r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
}
// 앞쪽 무음을 자르고 최대 1.2초, 끝은 부드럽게 줄임
function trimBuffer(a, src) {
  const ch = src.getChannelData(0); let peak = 0;
  for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  let st0 = 0; while (st0 < ch.length && Math.abs(ch[st0]) < peak * 0.03) st0++;
  const n = Math.max(1, Math.min(ch.length - st0, Math.floor(src.sampleRate * 1.2)));
  const out = a.createBuffer(1, n, src.sampleRate), d = out.getChannelData(0), fade = Math.floor(src.sampleRate * 0.03);
  for (let i = 0; i < n; i++) { let v = 0; for (let c = 0; c < src.numberOfChannels; c++) v += src.getChannelData(c)[st0 + i]; d[i] = v / src.numberOfChannels / (peak || 1) * 0.8 * (i > n - fade ? (n - i) / fade : 1); }
  return out;
}
async function decodeCustom() {
  if (!customRaw || !actx) return;
  try { customBuf = trimBuffer(actx, await actx.decodeAudioData(customRaw.slice(0))); } catch (e) { customBuf = null; noteMsg = '소리 파일을 읽을 수 없어요 (mp3·m4a·wav를 써주세요)'; setTimeout(() => { noteMsg = ''; }, 5000); }
}
idb('readonly', o => o.get('customSound')).then(v => { if (v) { customRaw = v; decodeCustom(); } }).catch(() => {});
function playSample(a, dest, t0, len, vel, rate = 1) {
  if (!customBuf) return false;
  const src = a.createBufferSource(), g = a.createGain(), dur = Math.min(customBuf.duration / rate, 0.12 + 0.6 * len);
  src.buffer = customBuf; src.playbackRate.value = rate;
  g.gain.setValueAtTime(vel, t0); g.gain.setValueAtTime(vel, t0 + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(g); g.connect(dest); src.start(t0); src.stop(t0 + dur + 0.02);
  return true;
}
function makeIR(a) {
  const len = Math.floor(a.sampleRate * 1.3), ir = a.createBuffer(2, len, a.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.5); }
  return ir;
}
function buildChain(a) {
  const input = a.createGain(), dry = a.createGain(), wet = a.createGain(), conv = a.createConvolver(), lp = a.createBiquadFilter();
  conv.buffer = makeIR(a); dry.gain.value = 0.9; wet.gain.value = 0.18; lp.type = 'lowpass'; lp.frequency.value = 7000;
  input.connect(dry); dry.connect(lp); input.connect(conv); conv.connect(wet); wet.connect(lp); lp.connect(a.destination);
  return input;
}
function partial(a, dest, f, t0, peak, decay) {
  const o = a.createOscillator(), g = a.createGain();
  o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
  o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + decay + 0.05);
}
function noiseHit(a, dest, t0, freq, q, peak, dur) {
  const len = Math.max(1, Math.floor(a.sampleRate * dur)), b = a.createBuffer(1, len, a.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = peak;
  src.connect(f); f.connect(g); g.connect(dest); src.start(t0);
}
// len: 울림 길이 배율(빠르게 반복할 때 짧게), vel: 세기
function strike(a, dest, kind, f, t0, len = 1, vel = 1) {
  if (kind === 'custom') { if (playSample(a, dest, t0, len, vel, f)) return; kind = 'marimba'; f = VOICE_F.marimba; }
  if (kind === 'drop') {   // 칼림바처럼 부드럽게 퉁기는 소리
    partial(a, dest, f, t0, 0.5 * vel, 0.08 + 0.3 * len); partial(a, dest, f * 2, t0, 0.07 * vel, 0.05 + 0.1 * len);
    partial(a, dest, f * 4.2, t0, 0.025 * vel, 0.04); noiseHit(a, dest, t0, 3000, 1, 0.025 * vel, 0.005);
    return;
  }
  if (kind === 'radar') {   // 일반 후진 경고음: 1130Hz 삼각파 삐-
    const o = a.createOscillator(), g = a.createGain(), hold = 0.04 + 0.12 * Math.min(1, len);
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.45 * vel, t0 + 0.004);
    g.gain.setValueAtTime(0.45 * vel, t0 + 0.004 + hold); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.004 + hold + 0.012);
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + hold + 0.05);
    return;
  }
  if (kind === 'vess') {   // 차 밖 보행자 경고음 흉내: 살짝 어긋난 화음 + 바람 같은 잡음이 부풀었다 사라지는 '우웅'
    const dur = 0.12 + 0.3 * Math.min(1, len), atk = Math.min(0.06, dur * 0.3);
    const g = a.createGain(), lp = a.createBiquadFilter(), trem = a.createOscillator(), tg = a.createGain();
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t0); lp.frequency.linearRampToValueAtTime(2200, t0 + atk); lp.frequency.linearRampToValueAtTime(1100, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.5 * vel, t0 + atk);
    g.gain.setValueAtTime(0.5 * vel, t0 + dur * 0.55); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    trem.frequency.value = 28; tg.gain.value = 0.08; trem.connect(tg); tg.connect(g.gain);
    [[1, 0.5, 'sawtooth'], [1.004, 0.35, 'sawtooth'], [1.5, 0.22, 'triangle'], [2, 0.12, 'sine']].forEach(([m, v, type]) => {
      const o = a.createOscillator(), og = a.createGain(); o.type = type;
      o.frequency.setValueAtTime(f * m * 0.97, t0); o.frequency.linearRampToValueAtTime(f * m, t0 + atk);
      og.gain.value = v * 1.0; o.connect(og); og.connect(lp); o.start(t0); o.stop(t0 + dur + 0.05);
    });
    noiseHit(a, lp, t0, 1400, 0.8, 0.08 * vel, dur);
    lp.connect(g); g.connect(dest); trem.start(t0); trem.stop(t0 + dur + 0.05);
    return;
  }
  if (kind === 'car') {   // 차 실내 주차 경고음 흉내: 부드럽게 켜지고 잠깐 유지 후 꺼지는 둥근 삼각파
    const o = a.createOscillator(), o2 = a.createOscillator(), g = a.createGain(), g2 = a.createGain(), lp = a.createBiquadFilter();
    const hold = 0.05 + 0.05 * Math.min(1, len), rel = 0.06;
    o.type = 'triangle'; o.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 2.0; g2.gain.value = 0.12;
    lp.type = 'lowpass'; lp.frequency.value = 2400; lp.Q.value = 0.5;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.55 * vel, t0 + 0.012);
    g.gain.setValueAtTime(0.55 * vel, t0 + 0.012 + hold); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.012 + hold + rel);
    o.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(dest);
    const end = t0 + 0.012 + hold + rel + 0.03; o.start(t0); o2.start(t0); o.stop(end); o2.stop(end);
    return;
  }
  if (kind === 'wood') {
    partial(a, dest, f, t0, 0.5 * vel, 0.05 * len + 0.03); partial(a, dest, f * 1.52, t0, 0.22 * vel, 0.03 * len + 0.02);
    noiseHit(a, dest, t0, f * 1.4, 5, 0.7 * vel, 0.018);
  } else if (kind === 'bell') {
    partial(a, dest, f, t0, 0.42 * vel, 0.7 * len); partial(a, dest, f * 2.76, t0, 0.16 * vel, 0.28 * len);
    partial(a, dest, f * 5.4, t0, 0.06 * vel, 0.12 * len); noiseHit(a, dest, t0, 5000, 2, 0.05 * vel, 0.006);
  } else {
    partial(a, dest, f, t0, 0.6 * vel, 0.45 * len); partial(a, dest, f * 3.93, t0, 0.15 * vel, 0.08 * len);
    partial(a, dest, f * 9.2, t0, 0.04 * vel, 0.03 * len); noiseHit(a, dest, t0, 2200, 1.4, 0.14 * vel, 0.012);
  }
}
let actx = null, master = null;
function audio() {
  try {
    if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); master = actx.createGain(); master.connect(buildChain(actx)); decodeCustom(); }
    master.gain.value = S.vol;
    if (actx.state === 'suspended') actx.resume();
    return actx;
  } catch (e) { return null; }
}
const voice = () => VOICE_F[S.voice] ? S.voice : 'drop';
const SND = window.__snd = { pip: 0, chime: 0 };
const pip = (iv = 1000) => { if (!S.sound || !audio()) return; SND.pip++;
  const k = voice(); strike(actx, master, k, VOICE_F[k], actx.currentTime, Math.max(0.3, Math.min(1, iv / 600)), iv < 300 ? 0.85 : 1); };
function chimeAt(a, dest, kind, t) {
  if (kind === 'drop') { [880, 1108.73, 1318.51].forEach((f, i) => strike(a, dest, 'drop', f, t + i * 0.09, 2.2, 0.9)); return; }
  if (kind === 'custom' && customBuf) { strike(a, dest, kind, 1.26, t, 2, 1); strike(a, dest, kind, 1.68, t + 0.16, 2.6, 1); return; }
  const f = VOICE_F[kind === 'custom' ? 'marimba' : kind]; const k = kind === 'custom' ? 'marimba' : kind;
  strike(a, dest, k, f * 1.5, t, 2, 1); strike(a, dest, k, f * 2.25, t + 0.13, 2.6, 1); }
const chime = () => { if (!S.sound || !audio()) return; SND.chime++; chimeAt(actx, master, voice(), actx.currentTime); };
// 다가가는 흐름 전체를 들려주는 순서 (초)
const PREVIEW = [0, 0.7, 1.3, 1.8, 2.2, 2.5, 2.74, 2.93, 3.07, 3.19];
function schedulePreview(a, dest, kind, t) {
  PREVIEW.forEach((d, i) => strike(a, dest, kind, VOICE_F[kind], t + d, i < 5 ? 1 : 0.4, i < 5 ? 1 : 0.85));
  chimeAt(a, dest, kind, t + 3.5);
}
function previewSound(kind = voice()) { if (!audio()) return; schedulePreview(actx, master, kind, actx.currentTime + 0.05); }
async function renderPreview(kind) {   // 테스트·파일 저장용 오프라인 렌더
  const a = new OfflineAudioContext(2, 44100 * 7.5, 44100), g = a.createGain(); g.gain.value = 0.8; g.connect(buildChain(a));
  schedulePreview(a, g, kind, 0.05); const buf = await a.startRendering(); return Array.from(buf.getChannelData(0));
}

const BEEP_START = 45;   // 이 각도보다 멀면 조용, 안으로 들어오면 띠… 시작
function proximitySound(sep, half, alt) {
  if (!S.sound || alt <= 0 || sep >= BEEP_START) { st.chimed = false; return; }
  if (sep <= half) { if (!st.chimed) { chime(); st.chimed = true; } return; }   // 시야 안: 띠링 한 번, 그다음은 조용
  if (st.chimed && sep <= half * 1.4) return;                                   // 시야 경계에서 흔들려도 다시 울리지 않음
  st.chimed = false;
  const now = performance.now(), t = Math.max(0, Math.min(1, sep / BEEP_START));
  const interval = 110 + Math.pow(t, 1.3) * 600;       // 멀면 약 0.7초, 가까울수록 0.11초까지 빨라짐
  if (now - st.lastPip > interval) { pip(interval); st.lastPip = now; }
}
// ---------- 싱크 ----------
function addSync(o) {
  if (!isLive()) { ask('싱크할 수 없어요', '시간 이동 중에는 싱크할 수 없어요. 시간 패널에서 \'지금\'으로 돌아온 뒤 해주세요.', '확인', () => {}); return true; }
  const s = objENU(o); if (!s || !st.R) return false;
  st.syncs.push({ R: st.R.map(r => r.slice()), s: s.slice(), name: o.ko || o.en || o.id });
  if (st.syncs.length > 4) st.syncs.shift();
  st.sol = Sync.solve(st.syncs, tDefault(), isFree());
  st.smooth = null;
  return true;
}
function resetSync() { st.syncs = []; st.sol = { b: 0, t: tDefault(), rms: null }; st.smooth = null; }

// ---------- 투영 ----------
function makeProj(center, fov, w, h) {
  const c = V.norm(center);
  let u = V.sub([0, 0, 1], V.mul(c, c[2]));
  if (V.len(u) < 1e-4) u = V.sub([0, 1, 0], V.mul(c, c[1]));
  u = V.norm(u);
  const r = V.norm(V.cross(c, u));
  const scale = (w / 2) / (2 * Math.tan(Math.max(0.5, fov) / 2 * D2R / 2));
  const diag = Math.hypot(w, h) / 2;
  const cosLim = Math.cos(Math.min(2 * Math.atan(diag / scale / 2) * 1.05, Math.PI * 0.9));
  const mir = mirrorNow() ? -1 : 1;
  return {
    c, u, r, scale, cx: w / 2, cy: h / 2,
    p(v) { const d = V.dot(v, c); if (d < cosLim) return null; const k = 2 / (1 + d);
      return [w / 2 + mir * k * V.dot(v, r) * scale, h / 2 - k * V.dot(v, u) * scale]; },
    rad: a => scale * 2 * Math.tan(a * D2R / 2),
    dir(v) { const dx = mir * V.dot(v, r), dy = -V.dot(v, u), l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; },
  };
}

// ---------- 하늘 배경: 시간대별 하늘색 + 은하수 + 지평선 아래 땅 ----------
let MW = null, MWW = 0, MWH = 0;
{ const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0); MW = g.getImageData(0, 0, c.width, c.height).data; MWW = c.width; MWH = c.height; bgKey = ''; };
  im.src = DATA.mw; }
// 지평선 실루엣: 낮은 산 + 나무 무리 (0.25° 간격, 단위: 도)
const SIL = new Float32Array(1440);
{ let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const base = new Float32Array(1440);
  for (let i = 0; i < 1440; i++) { const a = i / 4 * D2R; base[i] = Math.max(0.25, 1.0 + 0.7 * Math.sin(2 * a + 0.7) + 0.4 * Math.sin(5 * a + 2.1) + 0.2 * Math.sin(11 * a + 0.3) + 0.08 * Math.sin(31 * a)); }
  SIL.set(base);
  for (let c = 0; c < 34; c++) { const center = rnd() * 1440, cnt = 2 + Math.floor(rnd() * 10);
    for (let t = 0; t < cnt; t++) { const pos = center + (rnd() - 0.5) * 36, w = 1.5 + rnd() * 4.5, h = 0.6 + rnd() * 2.4, conifer = rnd() < 0.45;
      for (let k = -Math.ceil(w); k <= Math.ceil(w); k++) { const u = Math.abs(k) / w; if (u > 1) continue; const i = ((Math.round(pos) + k) % 1440 + 1440) % 1440;
        const prof = conifer ? Math.pow(1 - u, 1.2) : Math.sqrt(1 - u * u) * (0.85 + 0.15 * rnd()); SIL[i] = Math.max(SIL[i], base[i] + h * prof); } } } }
const silAt = az => { const x = Astro.norm360(az) * 4, i = Math.floor(x), f = x - i; return SIL[i % 1440] * (1 - f) + SIL[(i + 1) % 1440] * f; };
const ridge = silAt;
const hidden = e => e[2] < 0.08 && Math.asin(e[2]) * R2D < silAt(Math.atan2(e[0], e[1]) * R2D);
const lerp = (a, b, t) => a + (b - a) * t;
const SKY = [ // [태양고도, 천정색, 지평선색]
  [-90, [3, 6, 14], [14, 19, 34]], [-18, [3, 6, 14], [14, 19, 34]], [-12, [8, 15, 36], [42, 46, 72]],
  [-6, [16, 32, 74], [100, 86, 116]], [0, [42, 84, 152], [215, 146, 112]], [6, [62, 122, 210], [172, 206, 240]], [90, [62, 122, 210], [172, 206, 240]]];
function skyPalette(sunAlt) {
  let i = 0; while (i < SKY.length - 2 && sunAlt > SKY[i + 1][0]) i++;
  const [a0, z0, h0] = SKY[i], [a1, z1, h1] = SKY[i + 1], t = Math.max(0, Math.min(1, (sunAlt - a0) / (a1 - a0)));
  return { zen: z0.map((v, k) => lerp(v, z1[k], t)), hor: h0.map((v, k) => lerp(v, h1[k], t)) };
}
const bgCv = document.createElement('canvas'), bgCtx = bgCv.getContext('2d');
let bgKey = '', bgImg = null, bgTime = 0;
function drawBackground(pr) {
  const bw = Math.ceil(W / 3), bh = Math.ceil(Hh / 3);
  const key = [bw, bh, pr.c.map(v => v.toFixed(4)).join(), st.fov.toFixed(2), S.red, mirrorNow(), MW ? 1 : 0].join('|');
  const now = performance.now();
  if (key !== bgKey || now - bgTime > (clock.speed === 1 ? 3000 : 120)) {
    bgKey = key; bgTime = now;
    if (bgCv.width !== bw || bgCv.height !== bh) { bgCv.width = bw; bgCv.height = bh; bgImg = null; }
    bgImg = bgImg || bgCtx.createImageData(bw, bh);
    const px = bgImg.data, sunE = st.bodies.sun ? st.bodies.sun.e : [0, 0, -1], sunAlt = Math.asin(sunE[2]) * R2D;
    const pal = skyPalette(sunAlt), glow = Math.max(0, 1 - Math.abs(sunAlt + 2) / 10) * 0.7;
    const moonE = st.bodies.moon ? st.bodies.moon.e : [0, 0, -1], moonUp = moonE[2] > 0 ? Math.min(1, moonE[2] * 3) * (st.moonIllum || 0) : 0;
    const mwK = Math.max(0, Math.min(1, (-sunAlt - 10) / 8)) * (1 - 0.65 * moonUp) * 0.42;
    st.gnd = sunAlt > 0 ? [40, 50, 36] : sunAlt > -12 ? [8 + (sunAlt + 12) * 2.6, 10 + (sunAlt + 12) * 3.3, 9 + (sunAlt + 12) * 2.25] : [7, 9, 8];
    const J = st.J2E, mir = mirrorNow() ? -1 : 1, C = pr.c, R = pr.r, U = pr.u, sx = W / bw, sy = Hh / bh;
    let o = 0;
    for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++, o += 4) {
      const X = mir * ((i + 0.5) * sx - pr.cx) / pr.scale, Y = (pr.cy - (j + 0.5) * sy) / pr.scale, rho = Math.hypot(X, Y);
      let d;
      if (rho < 1e-9) d = C; else { const c = 2 * Math.atan(rho / 2), cs = Math.cos(c), sn = Math.sin(c) / rho;
        d = [cs * C[0] + sn * (X * R[0] + Y * U[0]), cs * C[1] + sn * (X * R[1] + Y * U[1]), cs * C[2] + sn * (X * R[2] + Y * U[2])]; }
      const alt = Math.asin(Math.max(-1, Math.min(1, d[2]))) * R2D;
      let r, g, b;
      { const f = Math.exp(-Math.max(0, alt) / 14);
        r = lerp(pal.zen[0], pal.hor[0], f); g = lerp(pal.zen[1], pal.hor[1], f); b = lerp(pal.zen[2], pal.hor[2], f);
        if (glow > 0) { const cosA = d[0] * sunE[0] + d[1] * sunE[1] + d[2] * sunE[2], gl = glow * Math.exp(-(1 - cosA) * 4) * (0.4 + f);
          r += 255 * gl * 0.55; g += 160 * gl * 0.55; b += 90 * gl * 0.55; }
        if (MW && mwK > 0 && alt > -2) {
          const jx = J[0][0] * d[0] + J[1][0] * d[1] + J[2][0] * d[2], jy = J[0][1] * d[0] + J[1][1] * d[1] + J[2][1] * d[2], jz = J[0][2] * d[0] + J[1][2] * d[1] + J[2][2] * d[2];
          const ra = Astro.norm360(Math.atan2(jy, jx) * R2D), dec = Math.asin(Math.max(-1, Math.min(1, jz))) * R2D;
          const ti = (Math.min(MWH - 1, ((90 - dec) / 180 * MWH) | 0) * MWW + Math.min(MWW - 1, (ra / 360 * MWW) | 0)) * 4;
          const ext = Math.pow(Math.max(0, Math.min(1, alt / 25)), 0.8), k2 = mwK * ext * 1.25;
          const sat = v => 255 * (1 - Math.exp(-v / 160));   // 밝은 곳이 하얗게 날아가지 않게
          r += sat(MW[ti] * k2 * 1.6) * 0.62; g += sat(MW[ti + 1] * k2 * 1.6) * 0.62; b += sat(MW[ti + 2] * k2 * 1.6) * 0.62;
        }
      }
      if (S.red) { const L = (0.3 * r + 0.59 * g + 0.11 * b) * 0.9; r = L; g = L * 0.1; b = L * 0.07; }
      px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = 255;
    }
    bgCtx.putImageData(bgImg, 0, 0);
  }
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bgCv, 0, 0, W, Hh);
}

// ---------- 격자선 ----------
const niceStep = (x, opts) => opts.find(v => v >= x) || opts[opts.length - 1];
function strokeCurve(pr, vecs) {
  let prev = null;
  for (const v of vecs) { const q = pr.p(v); if (q && prev && Math.abs(q[0] - prev[0]) + Math.abs(q[1] - prev[1]) < W * 0.6) ctx.lineTo(q[0], q[1]); else if (q) ctx.moveTo(q[0], q[1]); prev = q; }
}
function gridLabel(pr, v, text, color) { const q = pr.p(v); if (q && onScr(q, -12) && !hidden(v)) { ctx.fillStyle = color; ctx.fillText(text, q[0] + 3, q[1] - 3); } }
function drawGrids(pr) {
  const fine = Math.min(2, st.fov / 40), C = center(), ch = Astro.altAz(C);
  ctx.save(); ctx.lineWidth = 0.8; ctx.font = '10px -apple-system,sans-serif'; ctx.textAlign = 'left';
  const red = S.red;
  if (S.gridAltAz) {
    const col = red ? 'rgba(200,60,40,.45)' : 'rgba(140,200,140,.38)', lab = red ? 'rgba(255,90,70,.8)' : 'rgba(170,225,170,.85)';
    const sa = niceStep(st.fov / 6, [1, 2, 5, 10, 15, 30]), sz = niceStep(st.fov / 5, [1, 2, 5, 10, 15, 30, 45]);
    ctx.strokeStyle = col; ctx.beginPath();
    for (let a = sa; a < 90; a += sa) { const vs = []; for (let z = 0; z <= 360; z += fine) vs.push(Astro.enu(a, z)); strokeCurve(pr, vs); }
    for (let z = 0; z < 360; z += sz) { const vs = []; for (let a = 0; a <= 90; a += fine) vs.push(Astro.enu(a, z)); strokeCurve(pr, vs); }
    ctx.stroke();
    for (let a = sa; a < 90; a += sa) gridLabel(pr, Astro.enu(a, ch.az), `${a}°`, lab);
    for (let z = 0; z < 360; z += sz) gridLabel(pr, Astro.enu(Math.max(2, Math.min(80, ch.alt)), z), `${z}°`, lab);
  }
  if (S.gridEq || S.equator) {
    const col = red ? 'rgba(220,70,50,.42)' : 'rgba(110,160,255,.38)', lab = red ? 'rgba(255,100,80,.8)' : 'rgba(150,190,255,.9)';
    const eqv = (ra, dec) => M.mv(st.H, Astro.vecRaDec(ra, dec));
    const cj = M.mv(M.t(st.H), C), cra = Astro.norm360(Math.atan2(cj[1], cj[0]) * R2D), cdec = Math.asin(Math.max(-1, Math.min(1, cj[2]))) * R2D;
    if (S.gridEq) {
      const sd = niceStep(st.fov / 6, [1, 2, 5, 10, 15, 30]), sr = niceStep(st.fov / 5 / 15, [1 / 6, 0.5, 1, 2, 3]) * 15;
      ctx.strokeStyle = col; ctx.beginPath();
      for (let d = -90 + sd; d < 90; d += sd) { if (Math.abs(d) < 1e-6 && S.equator) continue; const vs = []; for (let r = 0; r <= 360; r += fine) vs.push(eqv(r, d)); strokeCurve(pr, vs); }
      for (let r = 0; r < 360; r += sr) { const vs = []; for (let d = -89; d <= 89; d += fine) vs.push(eqv(r, d)); strokeCurve(pr, vs); }
      ctx.stroke();
      for (let d = -90 + sd; d < 90; d += sd) gridLabel(pr, eqv(cra, d), `${d > 0 ? '+' : ''}${d}°`, lab);
      for (let r = 0; r < 360; r += sr) { const h = r / 15, hh = Math.floor(h + 1e-6), mm = Math.round((h - hh) * 60); gridLabel(pr, eqv(r, Math.max(-80, Math.min(80, cdec))), mm ? `${hh}h${mm}m` : `${hh}h`, lab); }
    }
    if (S.equator) { ctx.strokeStyle = red ? 'rgba(255,80,60,.7)' : 'rgba(120,170,255,.75)'; ctx.lineWidth = 1.3; ctx.beginPath();
      const vs = []; for (let r = 0; r <= 360; r += fine) vs.push(eqv(r, 0)); strokeCurve(pr, vs); ctx.stroke(); ctx.lineWidth = 0.8;
      gridLabel(pr, eqv(cra, 0), '천구 적도', lab); }
  }
  if (S.ecliptic) {
    const T = (Astro.jd(simNow()) - 2451545) / 36525, eps = (23.4393 - 0.013 * T) * D2R;
    ctx.strokeStyle = red ? 'rgba(255,120,60,.7)' : 'rgba(255,200,90,.7)'; ctx.lineWidth = 1.3; ctx.beginPath();
    const ev = l => { const x = Math.cos(l * D2R), y = Math.sin(l * D2R); return M.mv(st.H, [x, y * Math.cos(eps), y * Math.sin(eps)]); };
    const vs = []; for (let l = 0; l <= 360; l += fine) vs.push(ev(l)); strokeCurve(pr, vs); ctx.stroke();
    let best = null; for (let l = 0; l < 360; l += 5) { const v = ev(l), q = pr.p(v); if (q && onScr(q, -20) && (!best || Math.abs(q[1] - Hh * 0.45) < best[0])) best = [Math.abs(q[1] - Hh * 0.45), v]; }
    if (best) gridLabel(pr, best[1], '황도', red ? 'rgba(255,140,80,.9)' : 'rgba(255,210,110,.95)');
  }
  ctx.restore();
}

// 땅: 화면 열마다 하늘/땅 경계를 찾아 선명하게 채움
function invDir(pr, x, y) {
  const X = (mirrorNow() ? -1 : 1) * (x - pr.cx) / pr.scale, Y = (pr.cy - y) / pr.scale, rho = Math.hypot(X, Y);
  if (rho < 1e-9) return pr.c;
  const c = 2 * Math.atan(rho / 2), cs = Math.cos(c), sn = Math.sin(c) / rho, C = pr.c, R = pr.r, U = pr.u;
  return [cs * C[0] + sn * (X * R[0] + Y * U[0]), cs * C[1] + sn * (X * R[1] + Y * U[1]), cs * C[2] + sn * (X * R[2] + Y * U[2])];
}
const isGround = d => { const alt = Math.asin(Math.max(-1, Math.min(1, d[2]))) * R2D; return alt < 0 || (alt < 4.5 && alt < silAt(Math.atan2(d[0], d[1]) * R2D)); };
function drawGround(pr) {
  const step = 2, ys = []; let any = false, minY = Hh;
  for (let x = 0; x <= W + step; x += step) {
    let y;
    if (!isGround(invDir(pr, x, Hh))) y = Hh + 2;
    else if (isGround(invDir(pr, x, 0))) y = -2;
    else { let lo = 0, hi = Hh; for (let k = 0; k < 13; k++) { const mid = (lo + hi) / 2; if (isGround(invDir(pr, x, mid))) hi = mid; else lo = mid; } y = hi; }
    ys.push([x, y]); if (y < Hh) { any = true; minY = Math.min(minY, y); }
  }
  if (!any) return;
  const g0 = st.gnd || [7, 9, 8], col = (k, a = 1) => S.red ? `rgba(${Math.round(g0[0] * 1.6 * k)},0,0,${a})` : `rgba(${Math.round(g0[0] * k)},${Math.round(g0[1] * k)},${Math.round(g0[2] * k)},${a})`;
  const gr = ctx.createLinearGradient(0, minY, 0, Hh); gr.addColorStop(0, col(1.25)); gr.addColorStop(1, col(0.45));
  ctx.beginPath(); ctx.moveTo(-2, Hh + 2); for (const [x, y] of ys) ctx.lineTo(x, y); ctx.lineTo(W + 2, Hh + 2); ctx.closePath();
  ctx.fillStyle = gr; ctx.fill();
}
// 별 스프라이트: 가운데가 밝고 주변이 부드럽게 퍼지는 별빛
const SPR = {};
function sprite(rgb) {
  const key = rgb.join(); if (SPR[key]) return SPR[key];
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  const [r, gg, b] = rgb;
  gr.addColorStop(0, `rgba(255,255,255,1)`); gr.addColorStop(0.07, `rgba(${r},${gg},${b},1)`); gr.addColorStop(0.18, `rgba(${r},${gg},${b},.45)`);
  gr.addColorStop(0.4, `rgba(${r},${gg},${b},.12)`); gr.addColorStop(1, `rgba(${r},${gg},${b},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return (SPR[key] = c);
}
function bvRGB(bv) {
  if (S.red) return [255, 50, 35];
  const t = Math.max(-0.4, Math.min(2, bv));
  if (t < 0) return [165, 195, 255]; if (t < 0.4) return [200 + t * 120, 220 + t * 40, 255];
  if (t < 0.9) return [255, 236 - (t - 0.4) * 40, 225 - (t - 0.4) * 120]; return [255, 212 - (t - 0.9) * 60, 160 - (t - 0.9) * 70];
}
const bvKey = bv => S.red ? 0 : Math.round(Math.max(-0.4, Math.min(2, bv)) * 5) / 5;

// 달 위상 그리기: 태양 쪽이 밝게
function drawMoon(pr, q, r, P) {
  const m = st.bodies.moon.e, s = st.bodies.sun.e, cosE = V.dot(V.norm(m), V.norm(s)), k = (1 - cosE) / 2;
  st.moonIllum = k;
  const step = V.norm(V.add(m, V.mul(V.sub(s, V.mul(m, V.dot(s, m))), 0.02))), q2 = pr.p(step);
  const th = q2 ? Math.atan2(q2[1] - q[1], q2[0] - q[0]) : 0;
  ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(th);
  ctx.fillStyle = S.red ? 'rgba(60,8,6,.9)' : 'rgba(60,62,70,.9)'; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
  ctx.fillStyle = S.red ? P.sub : '#e8e6dc'; ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
  ctx.ellipse(0, 0, Math.max(0.01, r * Math.abs(1 - 2 * k)), r, 0, Math.PI / 2, -Math.PI / 2, k < 0.5);
  ctx.fill(); ctx.restore();
}

// ---------- 그리기 ----------
const cv = $('#sky'), ctx = cv.getContext('2d');
let W = 0, Hh = 0, DPR = 1;
function resize() { DPR = Math.min(window.devicePixelRatio || 1, 2); W = innerWidth; Hh = innerHeight; cv.width = W * DPR; cv.height = Hh * DPR; }
addEventListener('resize', resize); resize();

function pal() {
  return S.red
    ? { bg: '#000', ink: '#ff4433', sub: '#b3261c', dim: '#5a110c', con: '#5c1009', hor: '#8a1a0e', acc: '#ff6a4a', tgt: '#ff8a66', ground: 'rgba(60,0,0,.35)' }
    : { bg: '#060a14', ink: '#e9eefb', sub: '#9aa7c2', dim: '#4a5674', con: '#2c4878', hor: '#4fbf73', acc: '#7cc4ff', tgt: '#ffd34d', ground: 'rgba(20,40,25,.35)' };
}
function starColor(bv, b, P) {
  if (S.red) return `rgba(255,${Math.round(60 * b)},${Math.round(40 * b)},${b})`;
  const t = Math.max(-0.4, Math.min(2, bv));
  let r, g, bl;
  if (t < 0) { r = 170; g = 200; bl = 255; } else if (t < 0.5) { r = 215 + t * 70; g = 228; bl = 255 - t * 70; }
  else if (t < 1) { r = 255; g = 240 - (t - 0.5) * 80; bl = 215 - (t - 0.5) * 150; } else { r = 255; g = 200 - (t - 1) * 60; bl = 140 - (t - 1) * 70; }
  return `rgba(${r | 0},${g | 0},${Math.max(0, bl) | 0},${b})`;
}
const mirrorNow = () => st.ep >= 0 ? S.epMirror : S.mirror;
const epList = () => S.eps.filter(e => e.on).sort((a, b) => b.f - a.f);
const usingSensor = () => st.sensorOn && performance.now() - st.lastEvt < 2000;
const center = () => usingSensor() ? st.tube : Astro.enu(st.manual.alt, st.manual.az);
const onScr = (p, m = 0) => p && p[0] >= -m && p[1] >= -m && p[0] <= W + m && p[1] <= Hh + m;

function draw() {
  const P = pal(), C = center(), pr = makeProj(C, st.fov, W, Hh);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawBackground(pr);
  ctx.textBaseline = 'middle';
  const sunAltNow = st.bodies.sun ? Math.asin(st.bodies.sun.e[2]) * R2D : -90;
  const starFade = sunAltNow > -3 ? 0.3 : sunAltNow > -12 ? lerp(1, 0.3, (sunAltNow + 12) / 9) : 1;
  // 별자리 선
  if (S.cons && st.ep < 0) {
    ctx.strokeStyle = P.con; ctx.lineWidth = 0.8; ctx.globalAlpha = 0.75; ctx.beginPath();
    for (const c of CONS) for (const seg of c.segs) {
      let prev = null;
      for (const pt of seg) { const q = pt.e[2] > -0.01 ? pr.p(pt.e) : null;
        if (prev && q && Math.abs(prev[0] - q[0]) + Math.abs(prev[1] - q[1]) < W) { ctx.moveTo(prev[0], prev[1]); ctx.lineTo(q[0], q[1]); }
        prev = q; }
    }
    ctx.stroke(); ctx.globalAlpha = 1;
    if (S.labels && st.fov > 15) {
      ctx.font = '12px -apple-system,sans-serif'; ctx.fillStyle = P.con; ctx.textAlign = 'center';
      for (const c of CONS) { if (c.e[2] < 0.03) continue; const q = pr.p(c.e); if (onScr(q)) ctx.fillText(c.ko, q[0], q[1]); }
    }
  }
  // 격자선
  if (st.ep < 0) drawGrids(pr);
  // 자오선: 북 → 천정 → 남
  if (S.meridian && st.ep < 0) {
    ctx.save(); ctx.strokeStyle = S.red ? 'rgba(255,70,50,.55)' : 'rgba(120,200,255,.55)'; ctx.lineWidth = 1; ctx.setLineDash([6, 5]); ctx.beginPath();
    let prev = null, lab = null;
    for (let k = 0; k <= 180; k += 0.5) {
      const v = k <= 90 ? Astro.enu(k, 0) : Astro.enu(180 - k, 180), q = pr.p(v);
      if (q && prev && Math.abs(q[0] - prev[0]) + Math.abs(q[1] - prev[1]) < W) ctx.lineTo(q[0], q[1]); else if (q) ctx.moveTo(q[0], q[1]);
      if (q && onScr(q, -30) && k > 3 && k < 177 && (!lab || Math.abs(q[1] - Hh * 0.6) < Math.abs(lab[1] - Hh * 0.6))) lab = q;
      prev = q;
    }
    ctx.stroke(); ctx.restore();
    if (lab && S.labels) { ctx.font = '11px -apple-system,sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = S.red ? 'rgba(255,70,50,.75)' : 'rgba(140,210,255,.8)'; ctx.fillText('자오선', lab[0] + 5, lab[1]); }
  }
  // 별
  const lim = st.ep >= 0 ? 8 : Math.min(8, S.mag + Math.max(0, (60 - st.fov) / 60) * 2.2);
  const labLim = st.fov > 60 ? 1.6 : st.fov > 25 ? 2.4 : 3.3, zk = Math.max(0.85, Math.min(1.7, Math.pow(60 / st.fov, 0.22)));
  let labels = 0;
  // 어두운 별: 작은 점
  if (lim > 6) {
    const F = FAINT, c = pr.c, cl = Math.cos(Math.min(Math.PI * 0.6, st.fov * 0.9 * D2R));
    ctx.fillStyle = S.red ? 'rgb(255,60,40)' : 'rgb(225,232,255)';
    for (let i = 0; i < F.n; i++) {
      const m = F.mag[i]; if (m > lim) continue;
      const x = F.e[i * 3], y = F.e[i * 3 + 1], z = F.e[i * 3 + 2]; if (x * c[0] + y * c[1] + z * c[2] < cl || z < 0) continue;
      const q = pr.p([x, y, z]); if (!q || q[0] < 0 || q[1] < 0 || q[0] > W || q[1] > Hh) continue;
      const a = Math.min(0.9, 0.18 + 0.75 * Math.pow(10, -0.4 * (m - lim + 1.2))) * starFade; if (a < 0.05) continue;
      ctx.globalAlpha = a; const sz = m < lim - 1 ? 1.6 : 1.2; ctx.fillRect(q[0] - sz / 2, q[1] - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
  }
  ctx.font = '12px -apple-system,sans-serif'; ctx.textAlign = 'left';
  for (const s of STARS) {
    if (s.mag > lim) break;
    const q = pr.p(s.e); if (!onScr(q, 20) || hidden(s.e)) continue;
    const flux = Math.pow(10, -0.4 * (s.mag - Math.min(lim, 6.5)));
    const size = Math.max(3, Math.min(56, 3.4 * Math.pow(flux, 0.33) * zk));
    const a = Math.max(0.2, Math.min(1, 0.3 + 0.7 * Math.pow(flux, 0.35))) * starFade;
    ctx.globalAlpha = a; ctx.drawImage(sprite(bvRGB(bvKey(s.bv))), q[0] - size / 2, q[1] - size / 2, size, size); ctx.globalAlpha = 1;
    if (S.labels && st.ep < 0 && s.label && s.mag <= labLim && labels < 45) { ctx.fillStyle = P.sub; ctx.fillText(s.label, q[0] + Math.max(5, size * 0.22) + 2, q[1]); labels++; }
  }
  // 메시에
  if (st.fov <= 100) {
    ctx.strokeStyle = P.acc; ctx.fillStyle = P.acc; ctx.lineWidth = 1; ctx.font = '11px -apple-system,sans-serif';
    for (const d of DSOS) { const q = pr.p(d.e); if (!onScr(q) || hidden(d.e)) continue;
      ctx.beginPath(); ctx.ellipse(q[0], q[1], 5, 4, 0, 0, 7); ctx.stroke(); if (S.labels && st.fov <= 60) ctx.fillText(/^M\d/.test(d.id) ? d.id : (d.id === 'NGC869' ? '이중성단' : '옷걸이'), q[0] + 7, q[1]); }
  }
  // 태양계
  ctx.font = '600 13px -apple-system,sans-serif';
  for (const b of BODIES) {
    const bp = st.bodies[b.id]; if (!bp) continue; const q = pr.p(bp.e); if (!onScr(q, 10) || hidden(bp.e)) continue;
    const r = (b.id === 'sun' || b.id === 'moon') ? Math.max(6, pr.rad(0.26)) : 4.5;
    if (b.id === 'moon') drawMoon(pr, q, r, P);
    else { ctx.fillStyle = b.id === 'sun' ? (S.red ? P.ink : '#ffd23a') : P.tgt; ctx.beginPath(); ctx.arc(q[0], q[1], r, 0, 7); ctx.fill(); }
    ctx.fillStyle = P.tgt; ctx.fillText(b.ko, q[0] + r + 4, q[1]);
  }
  if (st.fov <= 8) { const jm = jupiterMoonVecs(); if (jm && !hidden(st.bodies.jupiter.e)) {
    const jq = pr.p(st.bodies.jupiter.e);
    if (jq && onScr(jq, 200)) {
      const rpx = Math.max(4.5, pr.rad(jm.rj * R2D)); ctx.fillStyle = S.red ? P.sub : '#e9d8b6'; ctx.beginPath(); ctx.arc(jq[0], jq[1], rpx, 0, 7); ctx.fill();
      ctx.font = '11px -apple-system,sans-serif'; ctx.textAlign = 'center';
      jm.list.forEach((m, i) => { if (m.behind && Math.abs(m.X) < 1) return; const q = pr.p(m.e); if (!q) return;
        ctx.fillStyle = S.red ? P.ink : '#f2f0ff'; ctx.beginPath(); ctx.arc(q[0], q[1], 1.8, 0, 7); ctx.fill();
        if (st.fov <= 3) { ctx.fillStyle = S.red ? P.sub : 'rgba(220,225,255,.85)'; ctx.fillText(m.name, q[0], q[1] + (i % 2 ? 12 : -9)); } });
    } } }
  drawGround(pr);
  ctx.font = '700 13px -apple-system,sans-serif'; ctx.fillStyle = S.red ? P.sub : 'rgba(230,235,250,.75)'; ctx.textAlign = 'center';
  COMPASS.forEach((n, i) => { const q = pr.p(Astro.enu(-3, i * 45)); if (onScr(q)) ctx.fillText(n, q[0], q[1]); });
  // 아이피스 원 + 십자선
  ctx.strokeStyle = P.ink; ctx.fillStyle = P.ink; ctx.lineWidth = 1.2; ctx.textAlign = 'center'; ctx.font = '11px -apple-system,sans-serif';
  ctx.textBaseline = 'bottom';
  for (const ep of S.eps) { if (!ep.on || st.ep >= 0) continue;
    const r = pr.rad(trueFov(ep) / 2); if (r < 4 || r > Math.max(W, Hh)) continue;
    ctx.globalAlpha = 0.8; ctx.beginPath(); ctx.arc(pr.cx, pr.cy, r, 0, 7); ctx.stroke();
    if (r > 22) ctx.fillText(`${ep.f}mm ${Math.round(S.focal / ep.f)}×`, pr.cx, pr.cy - r - 2); ctx.globalAlpha = 1; }
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1.5; ctx.beginPath();
  [[-14, 0, -4, 0], [4, 0, 14, 0], [0, -14, 0, -4], [0, 4, 0, 14]].forEach(([a, b, c, d]) => { ctx.moveTo(pr.cx + a, pr.cy + b); ctx.lineTo(pr.cx + c, pr.cy + d); });
  ctx.stroke();
  // 목표
  const tv = objENU(st.target);
  if (tv) {
    const name = dispName(st.target), q = pr.p(tv), inset = 34;
    ctx.fillStyle = P.tgt; ctx.strokeStyle = P.tgt; ctx.font = '700 14px -apple-system,sans-serif'; ctx.textAlign = 'center';
    if (q && q[0] > inset && q[1] > inset && q[0] < W - inset && q[1] < Hh - inset) {
      ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q[0], q[1], 13, 0, 7); ctx.stroke();
      ctx.textBaseline = 'top'; ctx.fillText(name, q[0], q[1] + 16); ctx.textBaseline = 'middle';
    } else {
      const [dx, dy] = pr.dir(tv), hw = W / 2 - inset, hh = Hh / 2 - inset;
      const k = Math.min(hw / Math.max(Math.abs(dx), 1e-6), hh / Math.max(Math.abs(dy), 1e-6));
      const tx = pr.cx + dx * k, ty = pr.cy + dy * k, a = Math.atan2(dy, dx);
      ctx.beginPath(); ctx.moveTo(tx, ty);
      ctx.lineTo(tx - 22 * Math.cos(a - 0.45), ty - 22 * Math.sin(a - 0.45));
      ctx.lineTo(tx - 22 * Math.cos(a + 0.45), ty - 22 * Math.sin(a + 0.45)); ctx.closePath(); ctx.fill();
      ctx.fillText(name, tx - 40 * Math.cos(a), ty - 40 * Math.sin(a));
    }
  }
  if (st.hopOn && st.hop && st.hop.forId === (st.target && st.target.id)) drawHop(pr, P);
  if (st.ep >= 0) drawEyepieceMask(pr, P);
}

function drawEyepieceMask(pr, P) {
  const ep = epList()[st.ep]; if (!ep) return;
  const r = pr.rad(trueFov(ep) / 2);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, Hh); ctx.arc(pr.cx, pr.cy, r, 0, Math.PI * 2, true);
  ctx.fillStyle = 'rgba(0,0,0,.97)'; ctx.fill('evenodd');
  ctx.strokeStyle = S.red ? 'rgba(255,70,50,.6)' : 'rgba(200,210,235,.45)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(pr.cx, pr.cy, r, 0, 7); ctx.stroke();
  ctx.fillStyle = S.red ? P.ink : 'rgba(220,228,255,.9)'; ctx.font = '600 14px -apple-system,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillText(`${ep.f}mm 아이피스 · ${Math.round(S.focal / ep.f)}배 · 실시야 ${fmt(trueFov(ep), 2)}°`, pr.cx, pr.cy + r + 12);
  ctx.font = '12px -apple-system,sans-serif'; ctx.fillStyle = S.red ? P.sub : 'rgba(180,190,215,.8)';
  ctx.fillText(S.epMirror ? '천정미러를 쓴 것처럼 좌우 반전된 모습' : '좌우 반전 없음', pr.cx, pr.cy + r + 32);
  ctx.textBaseline = 'middle'; ctx.restore();
}

// ---------- 별 호핑 ----------
function computeHop(o) {
  const T = objENU(o); if (!T) return { err: '목표 위치를 알 수 없어요.' };
  if (Astro.altAz(T).alt < 0) return { err: '목표가 지평선 아래에 있어요.' };
  const hop = Math.max(1, S.hopFov * 0.85);
  let A = null;
  for (let i = 0; i < STARS.length; i++) { const s2 = STARS[i]; if (s2.mag > 3.0) break; if (s2.e[2] < 0.05 || hidden(s2.e)) continue;
    const d = V.angle(s2.e, T); if (d < 0.2 || d > 45) continue; const sc = d + s2.mag * 2.5; if (!A || sc < A.sc) A = { i, sc, d }; }
  if (!A) return { err: '근처에 기준으로 쓸 밝은 별(3등급보다 밝은 별)이 없어요.' };
  const nodes = [A.i], AT = A.d, slack = Math.max(6, AT * 0.3), Ae = STARS[A.i].e;
  if (AT > hop) for (let i = 0; i < STARS.length; i++) { const s2 = STARS[i]; if (s2.mag > 6.0) break; if (i === A.i || s2.e[2] < 0.02 || hidden(s2.e)) continue;
    if (V.angle(s2.e, Ae) + V.angle(s2.e, T) <= AT + slack) nodes.push(i); }
  const n = nodes.length, vec = k => k === n ? T : STARS[nodes[k]].e, magK = k => k === n ? 4 : STARS[nodes[k]].mag;
  const dist = new Float64Array(n + 1).fill(Infinity), prev = new Int32Array(n + 1).fill(-1), done = new Uint8Array(n + 1); dist[0] = 0;
  for (;;) {
    let u = -1, bd = Infinity; for (let k = 0; k <= n; k++) if (!done[k] && dist[k] < bd) { bd = dist[k]; u = k; }
    if (u < 0 || u === n) break; done[u] = 1;
    for (let k = 1; k <= n; k++) { if (done[k]) continue; const d = V.angle(vec(u), vec(k)); if (d > hop) continue;
      const w = d + 0.8 + Math.max(0, magK(k) - 4) * 0.6; if (dist[u] + w < dist[k]) { dist[k] = dist[u] + w; prev[k] = u; } }
  }
  if (!isFinite(dist[n])) return { err: `한 번에 ${fmt(hop)}° 안쪽으로 이어지는 별 길을 찾지 못했어요. 설정에서 호핑 시야를 넓혀 보세요.` };
  const path = []; for (let k = prev[n]; k >= 0; k = prev[k]) path.unshift(nodes[k]);
  return { forId: o.id, path };
}
function hopSteps(h, o) {
  const pts = h.path.map(i => ({ e: STARS[i].e, i })).concat([{ e: objENU(o), target: true }]);
  return pts.map((p, k) => {
    const nm = p.target ? dispName(o) : (() => { const a = DATA.stars[p.i]; return (a[5] || a[6] || a[7] || `HIP ${a[4]}`) + ` (${fmt(a[2])}등급)`; })();
    if (k === 0) return `${nm}에서 시작 — 저배율 시야 정중앙에 맞추세요`;
    const a1 = Astro.altAz(pts[k - 1].e), a2 = Astro.altAz(p.e), dz = Astro.wrap180(a2.az - a1.az) * Math.cos(a1.alt * D2R), da = a2.alt - a1.alt;
    const dir = [Math.abs(dz) >= 0.15 ? `${dz >= 0 ? '오른쪽' : '왼쪽'} ${fmt(Math.abs(dz))}°` : '', Math.abs(da) >= 0.15 ? `${da >= 0 ? '위' : '아래'} ${fmt(Math.abs(da))}°` : ''].filter(Boolean).join(', ');
    return `${dir || '바로 옆'} → ${p.target ? '🎯 ' : ''}${nm}`;
  });
}
function drawHop(pr, P) {
  const pts = st.hop.path.map(i => STARS[i].e).concat([objENU(st.target)]);
  ctx.save(); ctx.strokeStyle = S.red ? 'rgba(255,120,90,.85)' : 'rgba(255,215,90,.85)'; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]); ctx.beginPath();
  let prev = null; for (const v of pts) { const q = pr.p(v); if (q && prev) ctx.lineTo(q[0], q[1]); else if (q) ctx.moveTo(q[0], q[1]); prev = q; }
  ctx.stroke(); ctx.setLineDash([]);
  ctx.font = '700 11px -apple-system,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  pts.slice(0, -1).forEach((v, k) => { const q = pr.p(v); if (!q || !onScr(q, 10)) return;
    ctx.fillStyle = S.red ? 'rgba(120,0,0,.9)' : 'rgba(60,45,0,.9)'; ctx.beginPath(); ctx.arc(q[0] + 11, q[1] - 11, 8, 0, 7); ctx.fill();
    ctx.fillStyle = S.red ? P.ink : '#ffe28a'; ctx.fillText(String(k + 1), q[0] + 11, q[1] - 11); });
  ctx.restore();
}
function toggleHop() {
  if (!st.target) return;
  if (st.hopOn) { st.hopOn = false; return; }
  const h = computeHop(st.target);
  if (h.err) { ask('별 호핑', h.err, '확인', () => {}); return; }
  st.hop = h; st.hopOn = true;
  const steps = hopSteps(h, st.target);
  choose('별 호핑 경로', `<p class="idesc">밝은 별에서 시작해서 한 번에 ${fmt(S.hopFov * 0.85)}° 안쪽씩 옮겨 가는 길이에요. 지도에 노란 점선과 번호로 표시돼요.</p><ol class="hops">${steps.map(t => `<li>${esc(t)}</li>`).join('')}</ol>`, [['지도에서 보기', () => {}]], true);
}

// ---------- HUD / 안내 ----------
const dispName = o => o ? (o.ko || o.en || o.id) : '';
const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
function setNote(t) { setText($('#note'), t); }
let noteMsg = '';

function updateHUD() {
  const C = center(), h = Astro.altAz(C);
  setText($('#pos'), `고도 ${fmt(h.alt)}° · 방위 ${fmt(h.az)}° ${compass(h.az)}`);
  setText($('#fovt'), `시야 ${st.fov < 10 ? fmt(st.fov) : Math.round(st.fov)}°`);
  let best = null;
  for (const s of STARS) { if (s.mag > 4.5) break; if (!s.label) continue; const a = V.angle(C, s.e); if (a < 8 && (!best || a < best[0])) best = [a, s.label]; }
  setText($('#near'), best ? `${best[1]} 근처 (${fmt(best[0])}°)` : '');
  setText($('#syncst'), !st.syncs.length ? '싱크 안 됨' : st.sol.rms != null ? `싱크 ${st.syncs.length}회 · 오차 ${fmt(st.sol.rms, 2)}°` : `싱크 ${st.syncs.length}회`);
  let note = noteMsg;
  if (!note && !isLive()) note = '시간 이동 중이에요 — 실제 하늘과 달라요. 관측할 땐 시간 패널에서 \'지금\'을 누르세요';
  if (!note) {
    if (!st.sensorOn) note = '둘러보기 모드: 드래그로 이동, 두 손가락으로 확대';
    else if (!usingSensor()) note = '센서 신호 없음 — HTTPS 주소인지, 동작 권한을 허용했는지 확인하세요';
    else if (!st.absolute && !st.compass) note = '나침반 정보 없음 — 싱크를 먼저 해주세요';
    else if (isFree() && st.syncs.length < 2) note = `어댑터(임의 장착) 모드: 서로 먼 별 2개로 싱크해야 방향이 맞아요 (${st.syncs.length}/2)`;
    else if (!st.syncs.length) note = '정확도를 높이려면 아는 별로 싱크하세요';
  }
  setNote(note);
  // 안내
  const g = $('#guide'), tv = objENU(st.target);
  if (!tv) { g.hidden = true; st.zone = 0; }
  else {
    g.hidden = false;
    const th = Astro.altAz(tv), dAz = Astro.wrap180(th.az - h.az), dAlt = th.alt - h.alt, sep = V.angle(C, tv), half = widestFov() / 2;
    const zone = sep <= half * 0.3 ? 4 : sep <= half ? 3 : sep <= 5 ? 2 : 1;
    proximitySound(sep, half, th.alt);
    st.zone = zone;
    setText($('#gname'), dispName(st.target));
    const dir = $('#gdir'), zEl = $('#gzone');
    if (th.alt < 0) {
      setText(dir, '지금은 지평선 아래'); setText(zEl, `고도 ${fmt(th.alt)}°`); zEl.className = 'zone';
    } else {
      setText(dir, `${dAz >= 0 ? '→ 오른쪽' : '← 왼쪽'} ${fmt(Math.abs(dAz))}°   ${dAlt >= 0 ? '↑ 위로' : '↓ 아래로'} ${fmt(Math.abs(dAlt))}°`);
      setText(zEl, zone === 4 ? '중앙에 들어왔어요' : zone === 3 ? `저배율 시야 안 · ${fmt(sep, 2)}° 남음` : zone === 2 ? `거의 다 왔어요 · ${fmt(sep)}° 남음` : `남은 각도 ${fmt(sep)}°` + (th.alt < 15 ? ' · 고도 낮음' : ''));
      zEl.className = 'zone' + (zone >= 3 ? ' ok' : '');
    }
    $('#gsync').hidden = !(sep < 5 && th.alt > 0 && usingSensor());
    $('#ghop').classList.toggle('on', st.hopOn); $('#ghop').hidden = th.alt < 0;
    const tb = $('#tbar'); tb.hidden = !st.tourOn;
    const tip = TIP[st.target.id];
    setText($('#gtip'), tip ? `${tip[1]} · 추천 ${tip[2]}` : '');
    if (st.tourOn) setText($('#tPos'), `투어 ${st.tour.i + 1}/${st.tour.list.length}`);
  }
  // 태양 경고
  const sun = st.bodies.sun ? st.bodies.sun.e : null;
  $('#sun').hidden = !(sun && !st.sunOK && Astro.altAz(sun).alt > -1 && V.angle(C, sun) < 15 && (usingSensor() || st.target));
}

let lastSky = 0;
function loop() {
  const t = performance.now();
  if (t - lastSky > (clock.speed === 1 ? 200 : 33)) { computeSky(); lastSky = t; }
  draw(); updateHUD(); updateClock(); requestAnimationFrame(loop);
}
function updateClock() {
  const d = new Date(simNow()), hh = String(d.getHours()).padStart(2, '0'), mm = String(d.getMinutes()).padStart(2, '0');
  const live = isLive(), diffH = (simNow() - Date.now()) / 3600000;
  const md = `${d.getMonth() + 1}/${d.getDate()}`;
  setText($('#clockT'), live ? `지금 ${hh}:${mm}` : `${md} ${hh}:${mm}${clock.speed !== 1 ? ` · ${clock.speed === 0 ? '정지' : clock.speed + '배속'}` : ''}${Math.abs(diffH) >= 0.02 ? ` (${diffH > 0 ? '+' : ''}${fmt(diffH)}시간)` : ''}`);
  $('#clockT').classList.toggle('warn', !live);
}

// ---------- 모달 ----------
function choose(title, body, opts, html = false) {   // opts: [[라벨, 동작], ...]
  $('#mT').textContent = title; if (html) $('#mP').innerHTML = body; else $('#mP').textContent = body;
  const acts = $('#modal .acts'); acts.innerHTML = '';
  opts.forEach(([label, fn], i) => { const bt = document.createElement('button'); bt.textContent = label; if (i === 0) bt.className = 'main';
    bt.onclick = () => { $('#modal').hidden = true; restoreModal(); fn(); }; acts.appendChild(bt); });
  const no = document.createElement('button'); no.textContent = '취소'; no.onclick = () => { $('#modal').hidden = true; restoreModal(); }; acts.appendChild(no);
  $('#modal').hidden = false;
}
function restoreModal() { $('#modal .acts').innerHTML = '<button class="main" id="mOk"></button><button id="mNo">취소</button>'; }
function ask(title, body, ok, onOk) {
  $('#mT').textContent = title; $('#mP').textContent = body; $('#mOk').textContent = ok;
  $('#modal').hidden = false;
  $('#mOk').onclick = () => { $('#modal').hidden = true; onOk(); };
  $('#mNo').onclick = () => { $('#modal').hidden = true; };
}

function setTarget(o) {
  if (o.kind === 'body' && o.body === 'sun' && !st.sunOK) {
    ask('태양을 목표로 설정', '대물렌즈 앞에 전용 태양 필터를 단단히 장착하지 않으면 한순간에 실명할 수 있어요. 파인더도 반드시 가리세요.',
      '태양 필터를 장착했어요', () => { st.sunOK = true; st.target = o; st.zone = 0; st.chimed = false; });
    return;
  }
  st.target = o; st.zone = 0; st.chimed = false; st.lastPip = 0; st.hopOn = false;
  if (!st.tour || st.tour.list[st.tour.i] !== o.id) st.tourOn = false;
}

// ---------- 시트: 찾기 ----------
const FILTERS = [['tonight', '추천'], ['all', '전체'], ['body', '태양계'], ['star', '별'], ['dso', '딥스카이'], ['con', '별자리']];
let filt = 'tonight';
function openSheet(id) { document.querySelectorAll('.sheet').forEach(s => s.hidden = s.id !== id); }
function closeSheets() { document.querySelectorAll('.sheet').forEach(s => s.hidden = true); }
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeSheets));

function altLabel(v) {
  if (!v) return '';
  const h = Astro.altAz(v);
  return h.alt < 0 ? `<span class="dim">지평선 아래</span>` : `고도 ${Math.round(h.alt)}°<br><span class="dim">${compass(h.az)} ${Math.round(h.az)}°</span>`;
}
function renderSearch() {
  $('#chips').innerHTML = FILTERS.map(([k, n]) => `<button class="chip" data-f="${k}" aria-pressed="${k === filt}">${n}</button>`).join('');
  const q = $('#q').value.trim().toLowerCase(), q2 = q.replace(/\s/g, '');
  let list = OBJS;
  if (q) list = list.filter(o => { const hay = `${o.id} ${o.ko} ${o.en} ${o.detail}`.toLowerCase(); return hay.includes(q) || hay.replace(/\s/g, '').includes(q2); });
  if (filt === 'tonight' && !q) list = list.filter(o => o.kind === 'body' ? o.body !== 'sun' : o.kind === 'dso' ? true : o.kind === 'star' ? o.mag < 1.6 : false);
  else if (filt !== 'all' && filt !== 'tonight') list = list.filter(o => o.kind === filt);
  let rows = list.map(o => ({ o, v: objENU(o) })).map(r => ({ ...r, alt: r.v ? Astro.altAz(r.v).alt : -90 }));
  if (filt === 'tonight' && !q) { rows = rows.filter(r => r.alt > 15); rows.sort((a, b) => (a.o.kind === 'body' ? 0 : 1) - (b.o.kind === 'body' ? 0 : 1) || a.o.mag - b.o.mag); }
  else rows.sort((a, b) => ((b.alt > 0) - (a.alt > 0)) || a.o.mag - b.o.mag);
  $('#sTitle').textContent = filt === 'tonight' && !q ? '지금 볼 만한 천체' : '천체 찾기';
  const kindName = { body: '태양계', star: '별', dso: '딥스카이', con: '별자리' };
  $('#results').innerHTML = rows.slice(0, 200).map(r => `<button class="row" data-id="${esc(r.o.id)}"><span><b>${esc(dispName(r.o))}</b><small>${esc([kindName[r.o.kind], r.o.en && r.o.en !== r.o.ko ? r.o.en : '', r.o.detail].filter(Boolean).join(' · '))}</small></span><span class="r num">${altLabel(r.v)}</span></button>`).join('')
    || '<p style="color:var(--sub)">찾는 천체가 없어요.</p>';
}
$('#chips').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { filt = b.dataset.f; renderSearch(); } });
$('#q').addEventListener('input', renderSearch);
$('#results').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (!b) return; closeSheets(); setTarget(BYID[b.dataset.id]); });

// ---------- 시트: 싱크 ----------
function renderSync() {
  const C = center();
  $('#syncInfo').innerHTML = (st.syncs.length
    ? `<p class="num"><b>싱크 ${st.syncs.length}회</b>${st.sol.rms != null ? ` · 평균 오차 ${fmt(st.sol.rms, 2)}°` : ''} · 방위 보정 ${st.sol.b >= 0 ? '+' : ''}${fmt(st.sol.b)}°</p><p style="color:var(--sub);font-size:14px">${esc(st.syncs.map(s => s.name).join(' → '))}</p><button class="btn danger" id="syncReset">싱크 초기화</button>`
    : '<p><b>아직 싱크 안 됨</b></p>')
    + (usingSensor() ? '' : '<p style="color:var(--warn)">센서가 켜져 있어야 싱크할 수 있어요.</p>');
  const cands = OBJS.filter(o => (o.kind === 'star' && o.mag <= 3.5) || (o.kind === 'body' && o.body !== 'sun'))
    .map(o => ({ o, v: objENU(o) })).filter(r => r.v && Astro.altAz(r.v).alt > 8)
    .map(r => ({ ...r, d: V.angle(C, r.v) })).sort((a, b) => a.d - b.d);
  $('#syncList').innerHTML = cands.map(r => { const h = Astro.altAz(r.v);
    return `<button class="row" data-id="${esc(r.o.id)}"><span><b>${esc(dispName(r.o))}</b><small>${esc(r.o.detail)}</small></span><span class="r num">${fmt(r.d)}° 떨어짐<br><span class="dim">고도 ${Math.round(h.alt)}° ${compass(h.az)}</span></span></button>`; }).join('');
  const rs = $('#syncReset'); if (rs) rs.onclick = () => { resetSync(); renderSync(); };
}
$('#syncList').addEventListener('click', e => {
  const b = e.target.closest('[data-id]'); if (!b) return; const o = BYID[b.dataset.id];
  ask(`${dispName(o)} 싱크`, '경통을 움직이지 말고, 아이피스 정중앙에 정확히 맞춘 상태에서 누르세요.', '시야 정중앙에 있어요', () => {
    if (addSync(o)) closeSheets(); else ask('싱크할 수 없어요', '센서 신호가 없어요. 센서로 시작했는지 확인하세요.', '확인', () => {});
  });
});

// ---------- 시트: 설정 ----------
function renderSet() {
  const n = (k, label, step = 'any') => `<div class="set"><span>${label}</span><input type="number" inputmode="decimal" step="${step}" data-k="${k}" value="${S[k]}"></div>`;
  const c = (k, label) => `<div class="set"><span>${label}</span><input type="checkbox" data-k="${k}" ${S[k] ? 'checked' : ''}></div>`;
  $('#setBody').innerHTML = `
    <h3>망원경</h3>${n('focal', '초점거리 (mm)')}${n('aperture', '구경 (mm)')}
    <div class="set"><span>구경비 · 최대 유효 배율</span><span class="num" style="color:var(--sub)">f/${fmt(S.focal / S.aperture)} · 약 ${Math.round(S.aperture * 2)}×</span></div>
    <h3>아이피스 (켜진 것만 지도에 원으로 표시)</h3>
    ${S.eps.map((e, i) => `<div class="ep"><input type="checkbox" data-ep="${i}" data-f="on" ${e.on ? 'checked' : ''} aria-label="표시"><label>초점거리 mm<input type="number" inputmode="decimal" data-ep="${i}" data-f="f" value="${e.f}"></label><label>겉보기 시야 °<input type="number" inputmode="decimal" data-ep="${i}" data-f="a" value="${e.a}"></label><button class="x" data-del="${i}" aria-label="삭제">×</button><div class="info num">${Math.round(S.focal / e.f)}× · 실시야 ${fmt(trueFov(e), 2)}°</div></div>`).join('')}
    <button class="btn" id="epAdd">아이피스 추가</button>
    <h3>장착 · 센서</h3>
    <div class="set"><span>폰 장착 방식</span><span></span></div>
    <div class="set"><label><input type="radio" name="mount" value="top" ${S.mount === 'top' ? 'checked' : ''}> 폰 윗변 = 경통이 보는 방향 (기본)</label></div>
    <div class="set"><label><input type="radio" name="mount" value="back" ${S.mount === 'back' ? 'checked' : ''}> 세워서 (후면 카메라 → 대물렌즈)</label></div>
    <div class="set"><label><input type="radio" name="mount" value="free" ${S.mount === 'free' ? 'checked' : ''}> 어댑터 등 아무 각도 (싱크 2회로 자동 결정)</label></div>
    ${c('mirror', '좌우 반전 (지도 전체)')}${c('epMirror', '아이피스 보기에서 좌우 반전 (천정미러)')}
    <h3>화면</h3>${c('red', '적색 야간 모드')}${c('cons', '별자리 선')}${c('meridian', '자오선 (북-천정-남)')}${c('gridAltAz', '고도·방위 격자')}${c('gridEq', '적경·적위 격자')}${c('equator', '천구 적도')}${c('ecliptic', '황도')}${c('labels', '이름 표시')}${c('sound', '근접 소리 (45° 안부터 톡톡, 시야에 들어오면 띠리링 한 번)')}
    <div class="set"><span>소리 크기</span><input type="range" min="0.1" max="1" step="0.1" data-k="vol" value="${S.vol}"></div>
    <div class="set"><span>소리 종류</span><span></span></div>
    ${VOICES.map(([k, n]) => `<div class="set"><label><input type="radio" name="voice" value="${k}" ${voice() === k ? 'checked' : ''}> ${n}</label><button class="chip" data-hear="${k}">듣기</button></div>`).join('')}
    <div class="set"><span style="font-size:14px;color:var(--sub)">${customRaw ? '내 소리 파일 저장됨' : '아직 넣은 소리 파일 없음'}</span><label class="chip" style="display:inline-flex;align-items:center">파일 고르기<input type="file" id="sndFile" accept="audio/*" hidden></label></div>
    <p style="color:var(--sub);font-size:13px">차 후진음을 폰으로 녹음하거나(음성 메모 앱) 받은 파일을 고르세요. 한 번 울리는 소리 하나만 짧게 잘라 넣으면 가장 좋아요. 시야에 들어오면 같은 소리가 높은 음으로 두 번 울려요.</p>
    <p style="color:var(--sub);font-size:13px">아이폰 무음 스위치가 켜져 있으면 안 들릴 수 있어요.</p>
    <div class="set"><span>별 등급 한계 <b class="num" id="magv">${fmt(S.mag)}</b></span><input type="range" min="4" max="8" step="0.5" data-k="mag" value="${S.mag}"></div>
    <h3>별 호핑</h3>${n('hopFov', '한 번에 옮길 시야 (°) — 파인더 시야 정도')}
    <h3>위치</h3>${c('manual', '위치 직접 입력')}${n('lat', '위도')}${n('lon', '경도')}
    <div class="set"><span>현재 사용 중</span><span class="num" style="color:var(--sub)">${fmt(st.lat, 4)}, ${fmt(st.lon, 4)} · ${esc(st.locSrc)}</span></div>
    <h3>사용 방법</h3>
    <p><b>1. 폰 고정</b> — 폰 윗변(노치 쪽)이 경통이 보는 방향과 나란하게. 폰이 옆으로 돌아가 있어도 괜찮고, 약간 틀어진 건 싱크가 보정해요. 윗변을 나란히 맞추기 어려우면 장착 방식을 '아무 각도'로 바꾸고 별 2개로 싱크하세요.</p>
    <p><b>천정미러를 돌리면</b> — 폰 방향이 바뀌니 싱크를 초기화하고 다시 하세요. '좌우 반전'을 켜면 지도가 아이피스 상처럼 뒤집히지만, 화살표 방향도 같이 뒤집혀 보이니 평소엔 꺼 두세요.</p>
    <p><b>2. 나침반 보정</b> — 폰을 8자로 몇 번 흔들기. 금속 삼각대·차 근처는 피하기.</p>
    <p><b>3. 싱크</b> — 아는 밝은 별을 저배율 시야 중앙에 맞추고 싱크. 서로 먼 별 2~3개면 가장 정확해요.</p>
    <p><b>4. 찾기</b> — 천체를 고르면 아래에 돌릴 방향이 나와요. 시야에 들어오면 소리가 나요. 저배율로 중앙에 맞춘 뒤 고배율로 바꾸세요.</p>
    <p><b>5. 화면 회전 잠금</b> — 제어 센터에서 세로 고정을 켜 두세요.</p>
    <p style="color:var(--warn)"><b>태양</b> — 전용 필터 없이 절대 보지 마세요. 경통이 태양 15° 안으로 가면 경고가 떠요.</p>
    <p style="color:var(--sub);font-size:13px">별·별자리·메시에 데이터: d3-celestial (BSD 라이선스). 위치 계산은 astropy와 비교해 수 분각 이내로 검증.</p>
    <p style="color:var(--sub);font-size:13px">앱 버전: ${APP_VERSION}</p>`;
}
$('#setBody').addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.k) {
    const k = t.dataset.k;
    if (t.type === 'checkbox') S[k] = t.checked; else { const v = parseFloat(t.value); if (!isFinite(v)) return; S[k] = v; }
    if (k === 'mag') $('#magv').textContent = fmt(S.mag);
    if (k === 'vol' && master) master.gain.value = S.vol;
    if (k === 'red') document.body.classList.toggle('red', S.red);
    if (['manual', 'lat', 'lon'].includes(k)) computeSky();
  } else if (t.dataset.ep) {
    const e2 = S.eps[+t.dataset.ep]; if (!e2) return;
    if (t.dataset.f === 'on') e2.on = t.checked; else { const v = parseFloat(t.value); if (!isFinite(v) || v <= 0) return; e2[t.dataset.f] = v; }
  } else if (t.name === 'mount') { S.mount = t.value; resetSync(); }
  else if (t.name === 'voice') { S.voice = t.value; previewSound(t.value); }
  save();
});
$('#setBody').addEventListener('change', async e => {
  if (e.target.id === 'sndFile' && e.target.files[0]) {
    customRaw = await e.target.files[0].arrayBuffer();
    try { await idb('readwrite', o => o.put(customRaw, 'customSound')); } catch (err) {}
    S.voice = 'custom'; save(); audio(); await decodeCustom(); renderSet(); if (customBuf) previewSound('custom'); return;
  } if (e.target.dataset.ep || ['focal', 'aperture'].includes(e.target.dataset.k)) renderSet(); });
$('#setBody').addEventListener('click', e => {
  if (e.target.id === 'epAdd') { S.eps.push({ f: 20, a: 52, on: true }); save(); renderSet(); }
  const h = e.target.closest('[data-hear]'); if (h) previewSound(h.dataset.hear);
  const d = e.target.closest('[data-del]'); if (d) { S.eps.splice(+d.dataset.del, 1); save(); renderSet(); }
});

// ---------- 투어 ----------
// [id, 무엇이 보이는지, 추천 아이피스]  (90mm f/6.7 기준)
const TOUR = [
  ['body-moon', '명암 경계선(밝은 곳과 어두운 곳 사이)의 크레이터가 가장 입체적이에요', '25mm → 10mm'],
  ['body-jupiter', '줄무늬 2개와 갈릴레이 위성 4개가 일렬로 보여요', '10mm'],
  ['body-saturn', '고리가 또렷하고, 가장 밝은 위성 타이탄도 보여요', '10mm'],
  ['body-mars', '붉은 원반, 시상이 좋으면 극관과 어두운 무늬', '10mm'],
  ['body-venus', '달처럼 차고 기우는 위상이 보여요', '10mm'],
  ['body-uranus', '작은 청록빛 원반 — 별과 달리 퍼져 보여요', '10mm'],
  ['HIP95947', '금색과 파란색 별 한 쌍, 색 대비가 가장 예쁜 이중성', '25mm'],
  ['HIP65378', '옆에 알코르, 저배율에서도 미자르가 둘로 갈라져요', '25mm → 10mm'],
  ['HIP9640', '주황색과 파란색 별의 이중성', '10mm'],
  ['HIP91919', '별 2개가 각각 또 둘로 갈라지는 4중성 (고배율, 어려움)', '25mm → 10mm'],
  ['HIP50583', '노란 두 별이 붙어 있는 이중성', '10mm'],
  ['HIP8832', '똑같이 흰 두 별이 나란한 이중성', '25mm'],
  ['HIP36850', '하얀 두 별이 가깝게 붙은 이중성', '10mm'],
  ['HIP24436', '밝은 리겔 옆 아주 작은 동반성 — 시상 좋을 때', '10mm'],
  ['M45', '시야를 가득 채우는 푸른 별무리', '25mm'],
  ['M42', '새 날개 모양 성운과 가운데 트라페지움 4중성', '25mm → 10mm'],
  ['M31', '길쭉하고 뿌연 빛, 옆에 위성은하 M32·M110', '25mm'],
  ['NGC869', '두 성단이 나란히 — 저배율로 함께 보기', '25mm'],
  ['M13', '공 모양 구상성단, 가장자리가 오돌토돌하게', '10mm'],
  ['M44', '벌집처럼 흩어진 큰 산개성단', '25mm'],
  ['M35', '별이 가득한 큰 산개성단', '25mm'],
  ['M36', '작고 촘촘한 성단 (M37·M38과 한 줄)', '25mm'],
  ['M37', '마차부자리 성단 중 별이 가장 많아요', '25mm'],
  ['M38', '십자 모양 별 배열', '25mm'],
  ['M41', '시리우스 아래쪽의 밝은 산개성단', '25mm'],
  ['M47', '밝은 별이 듬성듬성한 성단', '25mm'],
  ['M11', 'V자 모양의 빽빽한 성단', '25mm → 10mm'],
  ['Cr399', '옷걸이 모양 별 배열', '25mm'],
  ['M57', '작은 도넛 모양 — 고배율로', '10mm'],
  ['M27', '아령(사과 심) 모양 성운', '25mm'],
  ['M8', '성운 속 성단, 어두운 띠가 가로질러요', '25mm'],
  ['M22', '크고 밝은 구상성단', '25mm → 10mm'],
  ['M7', '맨눈으로도 보이는 큰 성단', '25mm'],
  ['M6', '나비 모양 성단', '25mm'],
  ['M3', '밝고 둥근 구상성단', '10mm'],
  ['M5', '중심이 밝은 구상성단', '10mm'],
  ['M92', 'M13 옆의 작은 구상성단', '10mm'],
  ['M15', '중심이 진한 구상성단', '10mm'],
  ['M81', '타원형 M81과 가는 막대 M82가 한 시야에', '25mm'],
  ['M33', '크고 희미해요 — 어두운 하늘에서만', '25mm'],
  ['M51', '희미한 빛 두 개 — 어두운 하늘 필요', '25mm'],
];
const TIP = Object.fromEntries(TOUR.map(t => [t[0], t]));
let SEEN = {};
try { SEEN = JSON.parse(localStorage.getItem('sp.seen.v1') || '{}'); } catch (e) {}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const markSeen = id => { SEEN[id] = today(); try { localStorage.setItem('sp.seen.v1', JSON.stringify(SEEN)); } catch (e) {} };
// 시간각(도): 클수록 서쪽으로 많이 넘어가 곧 지는 천체
const hourAngle = e => { const p = st.lat * D2R; return Math.atan2(-e[0], -Math.sin(p) * e[1] + Math.cos(p) * e[2]) * R2D; };

function buildTour() {
  const moon = st.bodies.moon.e, moonUp = Astro.altAz(moon).alt > 0;
  const items = TOUR.map(([id, tip, ep]) => {
    const o = BYID[id]; const e = o && objENU(o); if (!e) return null;
    const h = Astro.altAz(e);
    return { id, o, tip, ep, alt: h.alt, az: h.az, ha: hourAngle(e), moonClose: moonUp && o.kind === 'dso' && V.angle(e, moon) < 25 };
  }).filter(r => r && r.alt > (r.o.kind === 'body' ? 8 : 20));
  items.sort((a, b) => b.ha - a.ha);
  return items;
}
function tourGo(i) {
  if (!st.tour || i < 0 || i >= st.tour.list.length) return;
  st.tour.i = i; setTarget(BYID[st.tour.list[i]]); st.tourOn = true;
  if (st.fov > 20) setFov(Math.max(4, widestFov() * 5));
}
function renderTour() {
  const items = buildTour(), sunAlt = Astro.altAz(st.bodies.sun.e).alt;
  const moonH = Astro.altAz(st.bodies.moon.e);
  let head = '';
  if (sunAlt > -12) head += `<p style="color:var(--warn)">아직 하늘이 밝아요 (태양 고도 ${fmt(sunAlt)}°). 달·행성·밝은 이중성부터 보세요.</p>`;
  if (moonH.alt > 0) head += `<p style="color:var(--sub);font-size:14px">달이 떠 있어요 (고도 ${Math.round(moonH.alt)}°). 달 가까운 희미한 천체에는 '달빛' 표시가 붙어요.</p>`;
  const seenN = items.filter(r => SEEN[r.id] === today()).length;
  const resume = st.tour && st.tour.list.length ? `<button class="btn" id="tResume">이어서 하기 (${st.tour.i + 1}/${st.tour.list.length})</button> ` : '';
  $('#tourHead').innerHTML = tonightHTML() + head + `<p>지금 보이는 추천 대상 <b>${items.length}개</b>, 곧 지는 것(서쪽)부터 순서대로예요.${seenN ? ` 오늘 ${seenN}개 봤어요.` : ''}</p>` +
    `${resume}<button class="btn" id="tStart" style="background:var(--ink);color:var(--bg)">처음부터 투어 시작</button>`;
  $('#tourList').innerHTML = items.map((r, i) => `<button class="row" data-ti="${i}"><span><b>${i + 1}. ${esc(dispName(r.o))}${SEEN[r.id] ? ' <span style="color:var(--good)">✓</span>' : ''}${r.moonClose ? ' <span class="badge">달빛</span>' : ''}</b><small>${esc(r.tip)} · ${esc(r.ep)}</small></span><span class="r num">고도 ${Math.round(r.alt)}°<br><span class="dim">${compass(r.az)}</span></span></button>`).join('')
    || '<p style="color:var(--sub)">지금 높이 떠 있는 추천 대상이 없어요.</p>';
  st.tourDraft = items.map(r => r.id);
  const go = i => { st.tour = { list: st.tourDraft.slice(), i: 0 }; closeSheets(); tourGo(i); };
  $('#tStart').onclick = () => go(0);
  const rs = $('#tResume'); if (rs) rs.onclick = () => { closeSheets(); tourGo(st.tour.i); };
  $('#tourList').onclick = e => { const b = e.target.closest('[data-ti]'); if (b) go(+b.dataset.ti); };
}
$('#tPrev').onclick = () => { if (st.tour) tourGo(st.tour.i - 1); };
$('#tNext').onclick = () => {
  if (!st.tour) return; markSeen(st.tour.list[st.tour.i]);
  if (st.tour.i + 1 < st.tour.list.length) tourGo(st.tour.i + 1);
  else { const n = st.tour.list.filter(id => SEEN[id] === today()).length; st.tourOn = false; st.target = null;
    ask('투어 끝!', `오늘 추천 대상 ${n}개를 봤어요.`, '확인', () => {}); }
};

// ---------- 시간 패널 ----------
const SPEEDS = [[0, '정지'], [1, '실시간'], [60, '60배'], [600, '600배'], [3600, '3600배']];
function renderTime() {
  $('#tpSpeeds').innerHTML = SPEEDS.map(([v, n]) => `<button class="chip" data-sp="${v}" aria-pressed="${clock.speed === v}">${n}</button>`).join('');
}
$('#clockT').onclick = () => { renderTime(); $('#timePanel').hidden = !$('#timePanel').hidden; };
$('#tpSpeeds').onclick = e => { const b = e.target.closest('[data-sp]'); if (!b) return; setClock(simNow(), +b.dataset.sp); renderTime(); };
$('#timePanel').addEventListener('click', e => {
  const b = e.target.closest('[data-dt]'); if (b) { setClock(simNow() + (+b.dataset.dt) * 60000, clock.speed); renderTime(); }
  if (e.target.id === 'tpNow') { setClock(Date.now(), 1); renderTime(); }
  if (e.target.id === 'tpClose') $('#timePanel').hidden = true;
});

// ---------- 버튼 ----------
const setFov = v => { st.fov = Math.max(0.3, Math.min(140, v)); if (st.ep >= 0) { st.ep = -1; updateEpBtn(); } };
$('#bSearch').onclick = () => { $('#q').value = ''; filt = 'tonight'; renderSearch(); openSheet('shSearch'); };
$('#bSync').onclick = () => { renderSync(); openSheet('shSync'); };
$('#bIn').onclick = () => setFov(st.fov / 2);
$('#bOut').onclick = () => setFov(st.fov * 2);
function updateEpBtn() { const l = epList(); $('#bFindL').textContent = st.ep >= 0 && l[st.ep] ? `${l[st.ep].f}mm` : '아이피스'; $('#bFind').classList.toggle('on', st.ep >= 0); }
$('#bFind').onclick = () => {
  const l = epList(); if (!l.length) return;
  if (st.ep < 0) { st.epPrevFov = st.fov; st.ep = 0; } else st.ep++;
  if (st.ep >= l.length) { st.ep = -1; st.fov = st.epPrevFov; } else st.fov = trueFov(l[st.ep]) * 1.18;
  bgKey = ''; updateEpBtn();
};
$('#bSet').onclick = () => { renderSet(); openSheet('shSet'); };
$('#bTour').onclick = () => { renderTour(); openSheet('shTour'); };
$('#gclose').onclick = () => { st.target = null; st.tourOn = false; };
$('#gname').onclick = () => { if (st.target) showInfo(st.target, true); };
$('#ghop').onclick = toggleHop;
$('#gsync').onclick = () => { const o = st.target; if (!o) return;
  ask(`${dispName(o)}로 싱크`, '아이피스로 보면서 목표를 정확히 중앙에 맞춘 뒤 누르세요. 다음 목표부터 더 정확해져요.', '지금 시야 정중앙에 있어요', () => addSync(o)); };
$('#sunOk').onclick = () => { st.sunOK = true; };

// ---------- 뜨고 지는 시각 ----------
const hhmm = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const durTxt = ms => { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)}시간 ${m % 60}분`; };
const targetOf = o => o.kind === 'body' ? { body: o.body } : { j: o.kind === 'star' ? STARS[o.star].j : o.kind === 'dso' ? DSOS[o.dso].j : CONS[o.con].j };
const h0Of = o => o.kind === 'body' ? (o.body === 'sun' ? -0.833 : o.body === 'moon' ? 0.125 : -0.567) : -0.567;
function tonightWindow() { const now = new Date(simNow()), d = new Date(now); d.setHours(12, 0, 0, 0); if (now.getHours() < 6) d.setDate(d.getDate() - 1); return [d.getTime(), d.getTime() + 86400000]; }
let tonightCache = null;
function tonight() {
  const [t0, t1] = tonightWindow(), key = [t0, st.lat.toFixed(2), st.lon.toFixed(2)].join();
  if (tonightCache && tonightCache.key === key) return tonightCache;
  const sunF = altitudeFn({ body: 'sun' }, st.lat, st.lon), moonF = altitudeFn({ body: 'moon' }, st.lat, st.lon);
  const ev = h0 => { const c = crossings(sunF, h0, t0, t1); return { down: (c.find(e => !e.up) || {}).t, up: (c.find(e => e.up) || {}).t }; };
  const r = { key, t0, t1, set: ev(-0.833), civ: ev(-6), nau: ev(-12), ast: ev(-18), moon: crossings(moonF, 0.125, t0, t1), sunF, moonF };
  const mid = (r.ast.down && r.ast.up) ? (r.ast.down + r.ast.up) / 2 : t0 + 43200000, jd = Astro.jd(mid);
  const ill = jdx => { const m = bodyPos('moon', jdx), s2 = bodyPos('sun', jdx); return (1 - V.dot(V.norm(m.equ), V.norm(s2.equ))) / 2; };
  r.illum = ill(jd); r.waxing = ill(jd + 1) > r.illum;
  // 달 없는 어두운 시간
  if (r.ast.down && r.ast.up) { let dark = 0, from = null, to = null; for (let t = r.ast.down; t < r.ast.up; t += 300000) { if (moonF(t) < 0.125) { dark += 300000; if (from === null) from = t; to = t + 300000; } } r.dark = { ms: dark, from: from === null ? null : Math.max(from, r.ast.down), to: to === null ? null : Math.min(to, r.ast.up) }; if (r.dark.from !== null) r.dark.ms = Math.max(0, Math.min(dark, r.dark.to - r.dark.from)); }
  tonightCache = r; return r;
}
function tonightHTML() {
  const r = tonight(), d = new Date(r.t0), d2 = new Date(r.t1), date = `${d.getMonth() + 1}/${d.getDate()} 밤 → ${d2.getMonth() + 1}/${d2.getDate()} 새벽`;
  const row = (k, v) => `<div class="tnr"><span>${k}</span><b class="num">${v || '—'}</b></div>`;
  const moonEv = r.moon.map(e => `${e.up ? '뜸' : '짐'} ${hhmm(e.t)}`).join(' · ') || (r.moonF(r.t0) > 0 ? '밤새 떠 있음' : '오늘 밤 안 뜸');
  // 12시 → 다음날 12시 막대: 낮/박명/밤 + 달 떠 있는 구간
  const N = 96, seg = [];
  for (let i = 0; i < N; i++) { const t = r.t0 + (i + 0.5) * 86400000 / N, a = r.sunF(t), m = r.moonF(t) > 0.125;
    seg.push(`<i style="background:${a > -0.83 ? 'var(--tl-day)' : a > -6 ? 'var(--tl-civ)' : a > -12 ? 'var(--tl-nau)' : a > -18 ? 'var(--tl-ast)' : 'var(--tl-night)'}">${m ? '<u></u>' : ''}</i>`); }
  const nowX = Math.max(0, Math.min(100, (simNow() - r.t0) / 864000));
  return `<div class="tonight"><div class="tnh"><b>오늘 밤 하늘 · ${date}</b><span class="num">달 ${Math.round(r.illum * 100)}% ${r.waxing ? '차는 중' : '기우는 중'}</span></div>
    <div class="tbar">${seg.join('')}<em style="left:${nowX}%"></em></div><div class="tlab num"><span>12시</span><span>18시</span><span>0시</span><span>6시</span><span>12시</span></div>
    ${row('일몰 → 천문박명 끝 (진짜 어두워짐)', r.set.down && r.ast.down ? `${hhmm(r.set.down)} → ${hhmm(r.ast.down)}` : '')}
    ${row('천문박명 시작 → 일출', r.ast.up && r.set.up ? `${hhmm(r.ast.up)} → ${hhmm(r.set.up)}` : '')}
    ${row('달', moonEv)}
    ${row('달 없는 어두운 시간', r.dark && r.dark.ms > 0 ? `${hhmm(r.dark.from)} ~ ${hhmm(r.dark.to)} (${durTxt(r.dark.ms)})` : '없음 (달빛 영향)')}
    <div class="tleg"><span><i style="background:var(--tl-civ)"></i>시민박명</span><span><i style="background:var(--tl-nau)"></i>항해박명</span><span><i style="background:var(--tl-ast)"></i>천문박명</span><span><i style="background:var(--tl-night)"></i>밤</span><span><u></u>달</span></div></div>`;
}
// 천체 하루 고도 그래프 + 뜨고 지는 시각
function riseSetInfo(o) {
  const f = altitudeFn(targetOf(o), st.lat, st.lon), now = simNow(), h0 = h0Of(o);
  const c = crossings(f, h0, now, now + 86400000, 10), rise = c.find(e => e.up), set = c.find(e => !e.up);
  const cul = culmination(f, now, now + 86400000);
  const rows = [];
  if (!c.length) rows.push(['오늘', f(now) > h0 ? '하루 종일 떠 있어요 (지지 않아요)' : '오늘은 뜨지 않아요']);
  else { if (rise) rows.push(['뜨는 시각', hhmm(rise.t)]); if (set) rows.push(['지는 시각', hhmm(set.t)]); }
  rows.push(['가장 높을 때', `${hhmm(cul.t)} · 고도 ${fmt(cul.alt)}°`]);
  // 그래프: 오늘 밤 창(12시~12시)
  const r = tonight(), Wd = 300, Hd = 86, pts = [];
  for (let i = 0; i <= 96; i++) { const t = r.t0 + i * 900000; pts.push(`${(i / 96 * Wd).toFixed(1)},${(Hd - Math.max(-10, Math.min(90, f(t))) / 90 * (Hd - 8) - 8 + 8).toFixed(1)}`); }
  const xOf = t => ((t - r.t0) / 86400000 * Wd).toFixed(1);
  const night = r.ast.down && r.ast.up ? `<rect x="${xOf(r.ast.down)}" y="0" width="${(xOf(r.ast.up) - xOf(r.ast.down)).toFixed(1)}" height="${Hd}" class="gn"/>` : '';
  const nowX = (simNow() - r.t0) / 86400000 * Wd;
  const g = `<svg class="altg" viewBox="0 0 ${Wd} ${Hd + 14}" preserveAspectRatio="none">${night}
    <line x1="0" x2="${Wd}" y1="${Hd - 8 + 8 - 0}" y2="${Hd}" class="g0"/>${[30, 60].map(a => `<line x1="0" x2="${Wd}" y1="${(Hd - a / 90 * (Hd - 8)).toFixed(1)}" y2="${(Hd - a / 90 * (Hd - 8)).toFixed(1)}" class="gg"/><text x="2" y="${(Hd - a / 90 * (Hd - 8) - 2).toFixed(1)}" class="gt">${a}°</text>`).join('')}
    <polyline points="${pts.join(' ')}" class="gl"/>${nowX >= 0 && nowX <= Wd ? `<line x1="${nowX.toFixed(1)}" x2="${nowX.toFixed(1)}" y1="0" y2="${Hd}" class="gnow"/>` : ''}
    ${['12시', '18시', '0시', '6시', '12시'].map((t, i) => `<text x="${(i / 4 * Wd + (i === 0 ? 2 : i === 4 ? -22 : -10)).toFixed(1)}" y="${Hd + 12}" class="gt">${t}</text>`).join('')}</svg>`;
  return { rows, graph: g };
}

// ---------- 목성 위성 ----------
function jupiterMoonVecs() {
  const jv = st.bodies.jupiter && st.bodies.jupiter.e, raw = st.bodyRaw && st.bodyRaw.jupiter; if (!jv || !raw) return null;
  const ncp = M.mv(st.H, [0, 0, 1]), east = V.norm(V.cross(ncp, jv)), north = V.norm(V.cross(jv, east));
  const rj = 71492 / (raw.dist * 1.496e8);   // 목성 반지름(라디안)
  return { rj, list: jupiterMoons(Astro.jd(simNow())).map(m => ({ ...m, e: V.norm(V.add(jv, V.add(V.mul(east, -m.X * rj), V.mul(north, m.Y * rj)))) })) };
}
function jupiterDiagram() {
  const ms = jupiterMoons(Astro.jd(simNow())), W2 = 300, cx = W2 / 2, k = W2 / 2 / 30;
  const dots = ms.map((m, i) => { const x = cx + m.X * k, y = 26 - m.Y * k; const hide = m.behind && Math.abs(m.X) < 1;
    return hide ? '' : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" class="jm"/><text x="${x.toFixed(1)}" y="${i % 2 ? 48 : 14}" class="gt" text-anchor="middle">${m.name}</text>`; }).join('');
  return `<div class="isub" style="margin-top:4px">갈릴레이 위성 배치 (맨눈·파인더 기준, 왼쪽이 동쪽)</div>
    <svg class="jdg" viewBox="0 0 ${W2} 54"><line x1="0" x2="${W2}" y1="26" y2="26" class="gg"/><circle cx="${cx}" cy="26" r="${k}" class="jp"/>${dots}</svg>
    <div style="font-size:12px;color:var(--sub);margin:-4px 0 10px">천정미러로 보면 좌우가 뒤집혀 보여요. 가려진 위성은 목성 뒤에 있는 거예요.</div>`;
}

// ---------- 천체 정보 ----------
const CON_KO = DATA.cons.map(c => c[2]);
const TYPE_DESC = {
  '산개성단': '같은 가스 구름에서 함께 태어난 젊은 별 수십~수백 개가 느슨하게 모인 성단이에요.',
  '구상성단': '수십만 개의 아주 오래된 별이 공처럼 빽빽하게 모인 성단이에요. 우리 은하 둘레를 돌고 있어요.',
  '행성상성운': '태양 같은 별이 일생의 마지막에 바깥 가스를 벗겨내 만든 껍질이에요. 행성과는 관계없어요.',
  '발광성운': '새 별이 태어나는 가스 구름이 근처 뜨거운 별의 빛을 받아 스스로 빛나는 성운이에요.',
  '반사성운': '먼지 구름이 근처 별빛을 반사해서 푸르스름하게 보이는 성운이에요.',
  '초신성 잔해': '무거운 별이 초신성으로 폭발한 뒤 퍼져 나가는 잔해예요.',
  '나선은하': '우리 은하 밖에 있는 또 다른 은하로, 나선팔을 가진 원반 모양이에요. 수천억 개의 별이 모여 있어요.',
  '타원은하': '우리 은하 밖의 은하로, 나선팔 없이 둥글거나 길쭉한 모양이에요. 주로 늙은 별로 이루어져 있어요.',
  '불규칙은하': '우리 은하 밖의 은하로, 일정한 모양이 없어요.',
  '별무리': '서로 관계는 없지만 하늘에서 모여 보이는 별 무리예요.',
};
const BODY_DESC = {
  sun: '태양계의 중심 별이에요. 전용 태양 필터 없이 망원경·파인더로 절대 보면 안 돼요.',
  moon: '지구의 위성이에요. 명암 경계선 근처의 크레이터와 산맥이 그림자 때문에 가장 입체적으로 보여요.',
  mercury: '태양에 가장 가까운 행성이에요. 해 뜨기 전이나 해 진 직후 낮은 하늘에서만 잠깐 보이고, 작은 위상이 보여요.',
  venus: '가장 밝게 빛나는 행성이에요. 두꺼운 구름 때문에 무늬는 안 보이지만 달처럼 차고 기우는 위상이 보여요.',
  mars: '붉은 행성이에요. 지구에 가까워지는 시기에 크게 보이고, 극관과 어두운 무늬가 보일 수 있어요.',
  jupiter: '태양계에서 가장 큰 행성이에요. 90mm로 구름 띠와 갈릴레이 위성 4개(이오·유로파·가니메데·칼리스토)가 보여요.',
  saturn: '고리를 가진 행성이에요. 90mm로 고리와 가장 큰 위성 타이탄이 보여요.',
  uranus: '청록빛의 작은 원반으로 보이는 얼음 거대 행성이에요.',
  neptune: '태양계에서 가장 바깥 행성이에요. 90mm로는 푸른빛 별처럼 보여요.',
};
const hms = ra => { const t = Math.round(ra / 15 * 600), hh = Math.floor(t / 600) % 24, m = (t % 600) / 10; return `${hh}h ${m.toFixed(1)}m`; };
const dms = dec => { const sg = dec < 0 ? '−' : '+', t = Math.round(Math.abs(dec) * 60), d = Math.floor(t / 60), m = t % 60; return `${sg}${d}° ${String(m).padStart(2, '0')}′`; };
function starColorDesc(bv) {
  if (bv < 0) return '청백색 — 아주 뜨거운 별';
  if (bv < 0.3) return '흰색 — 뜨거운 별';
  if (bv < 0.6) return '노란빛 흰색';
  if (bv < 1.0) return '노란색 — 태양과 비슷한 온도';
  if (bv < 1.5) return '주황색 — 태양보다 차가운 별';
  return '붉은 주황색 — 차갑고 큰 거성인 경우가 많아요';
}
function seeIn90(mag, sizeArcmin) {
  if (mag <= 5) return '쉽게 보여요';
  if (mag <= 7) return sizeArcmin > 20 ? '보여요 — 넓게 퍼져 있어 어두운 하늘에서 더 좋아요' : '잘 보여요';
  if (mag <= 8.5) return '보이지만 희미해요 — 어두운 하늘이 좋아요';
  if (mag <= 9.5) return '어려워요 — 아주 어두운 하늘에서 눈을 옆으로 돌려 보세요';
  return '90mm로는 매우 어려워요';
}
function objInfo(o) {
  const v = objENU(o), h = v ? Astro.altAz(v) : null, rows = [], tip = TIP[o.id];
  let title = dispName(o), sub = '', desc = '';
  const pos = h ? (h.alt < 0 ? `지평선 아래 (고도 ${fmt(h.alt)}°)` : `고도 ${fmt(h.alt)}° · ${compass(h.az)} ${Math.round(h.az)}°`) : '';
  if (o.kind === 'star') {
    const a = DATA.stars[o.star], con = a[8] >= 0 ? CON_KO[a[8]] : '';
    sub = [a[7] ? a[7] : '', con].filter(Boolean).join(' · ');
    if (a[5] && a[6] && a[6] !== a[5]) title = `${a[5]} (${a[6]})`;
    rows.push(['밝기', `${fmt(a[2])}등급${o.star < 30 ? ` · 밤하늘에서 ${o.star + 1}번째로 밝은 별` : ''}`]);
    rows.push(['색', starColorDesc(a[3])]);
    rows.push(['목록 번호', [`HIP ${a[4]}`, a[9] ? `HD ${a[9]}` : ''].filter(Boolean).join(' · ')]);
    rows.push(['적경·적위 (J2000)', `${hms(a[0])} · ${dms(a[1])}`]);
    desc = tip ? tip[1] + ` (추천 ${tip[2]})` : (a[2] <= 2 ? '맨눈으로도 쉽게 보이는 밝은 별이라 싱크용으로 좋아요.' : '');
  } else if (o.kind === 'dso') {
    const d = DATA.dsos[o.dso], con = d[9] >= 0 ? CON_KO[d[9]] : '', size = parseFloat(String(d[8]).split('x')[0]) || 0;
    title = /^M\d/.test(d[0]) ? `${d[0]} ${d[3] || d[4]}` : d[3];
    sub = [/^M\d/.test(d[0]) ? d[1] : '', d[2] && d[2] !== d[3] ? d[2] : '', d[4], con].filter(Boolean).join(' · ');
    desc = TYPE_DESC[d[4]] || '';
    rows.push(['밝기', `${fmt(d[7])}등급`]);
    if (d[8]) rows.push(['크기', `${d[8]}′ (보름달은 약 30′)`]);
    rows.push(['90mm로 보기', seeIn90(d[7], size)]);
    rows.push(['추천 아이피스', tip ? tip[2] : (size >= 15 ? '25mm (저배율)' : '25mm로 찾고 10mm로 확대')]);
    rows.push(['적경·적위 (J2000)', `${hms(d[5])} · ${dms(d[6])}`]);
    if (tip) desc += ' ' + tip[1] + '.';
  } else if (o.kind === 'body') {
    desc = BODY_DESC[o.body] || ''; sub = '태양계';
    const raw = st.bodyRaw && st.bodyRaw[o.body];
    if (o.body === 'moon') {
      rows.push(['위상', `${Math.round((st.moonIllum || 0) * 100)}% 밝음`]);
      if (raw) rows.push(['지구에서 거리', `약 ${Math.round(raw.dist * 6378).toLocaleString()} km`]);
    } else if (raw) {
      const km = raw.dist * 1.496e8;
      rows.push(['지구에서 거리', `${fmt(raw.dist, 2)} AU (약 ${km >= 1e8 ? fmt(km / 1e8, 2) + '억' : Math.round(km / 1e4).toLocaleString() + '만'} km)`]);
      if (o.body !== 'sun' && st.bodies.sun) rows.push(['태양과 떨어진 각도', `${Math.round(V.angle(v, st.bodies.sun.e))}°`]);
    }
    if (tip) rows.push(['추천 아이피스', tip[2]]);
  } else if (o.kind === 'con') {
    sub = o.en; desc = '별자리 중심 위치예요.';
  }
  if (pos) rows.unshift(['지금 위치', pos]);
  let graph = '';
  if (o.kind !== 'con') { const rs = riseSetInfo(o); rows.splice(1, 0, ...rs.rows); graph = rs.graph; }
  let extra = '';
  if (o.kind === 'body' && o.body === 'jupiter') extra = jupiterDiagram();
  return { title, sub, desc, rows, graph, extra };
}
function infoHTML(inf) {
  return (inf.sub ? `<div class="isub">${esc(inf.sub)}</div>` : '') + (inf.desc ? `<p class="idesc">${esc(inf.desc)}</p>` : '') +
    `<dl class="irows">${inf.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` + (inf.extra || '') + (inf.graph ? `<div class="isub" style="margin-top:4px">오늘 밤 고도 변화 (어두운 띠: 천문박명이 끝난 진짜 밤)</div>${inf.graph}` : '');
}

// ---------- 지도에서 천체 누르기 ----------
function pickAt(x, y) {
  const pr = makeProj(center(), st.fov, W, Hh); let best = null;
  const consider = (o, e, bonus = 0) => { if (!e || hidden(e)) return; const q = pr.p(e); if (!q) return;
    const d = Math.hypot(q[0] - x, q[1] - y) - bonus; if (d < 30 && (!best || d < best.d)) best = { o, d }; };
  for (const b of BODIES) consider(BYID['body-' + b.id], st.bodies[b.id] && st.bodies[b.id].e, 6);
  const lim = Math.min(8, S.mag + Math.max(0, (60 - st.fov) / 60) * 2.2);
  STARS.forEach((s2, i) => { if (s2.mag > lim) return; const a = DATA.stars[i];
    const o = BYID['HIP' + a[4]] || { id: 'HIP' + a[4], kind: 'star', star: i, ko: '', en: a[7] || ('HIP ' + a[4]), mag: a[2], detail: (a[7] ? a[7] + ' · ' : '') + fmt(a[2]) + '등급' };
    consider(o, s2.e, Math.max(0, 3 - s2.mag)); });
  DSOS.forEach((d, i) => consider(BYID[d.id], d.e, 2));
  return best && best.o;
}
function onTap(x, y) {
  const o = pickAt(x, y); if (!o) return; showInfo(o);
}
function showInfo(o, isTarget = false) {
  const inf = objInfo(o);
  const opts = isTarget ? [] : [['목표로 설정', () => setTarget(o)]];
  if (o.kind !== 'con' && !(o.kind === 'body' && o.body === 'sun')) opts.push(['이 천체로 싱크 (시야 정중앙에 맞췄을 때)', () => { if (!addSync(o)) ask('싱크할 수 없어요', '센서 신호가 없어요. 센서로 시작했는지 확인하세요.', '확인', () => {}); }]);
  choose(inf.title, infoHTML(inf), opts, true);
}

// ---------- 제스처 (둘러보기 모드 드래그, 두 손가락 확대) ----------
const ptrs = new Map(); let pinch = null, drag = null;
let tapStart = null;
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); tapStart = ptrs.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), fov: st.fov }; drag = null; }
  else if (ptrs.size === 1) drag = { x: e.clientX, y: e.clientY, alt: st.manual.alt, az: st.manual.az }; });
cv.addEventListener('pointermove', e => { if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && ptrs.size >= 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d > 10) setFov(pinch.fov * pinch.d / d); }
  else if (drag && !usingSensor()) { const dpp = st.fov / Math.max(W, 1); let dx = e.clientX - drag.x; if (mirrorNow()) dx = -dx;
    const cosA = Math.max(0.2, Math.cos(drag.alt * D2R));
    st.manual = { alt: Math.max(-30, Math.min(90, drag.alt + (e.clientY - drag.y) * dpp)), az: Astro.norm360(drag.az - dx * dpp / cosA) }; } });
const up = e => {
  if (e.type === 'pointerup' && tapStart && ptrs.size === 1 && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 8 && performance.now() - tapStart.t < 400) {
    if (!usingSensor() && drag) st.manual = { alt: drag.alt, az: drag.az };
    onTap(e.clientX, e.clientY);
  }
  ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; if (!ptrs.size) { drag = null; tapStart = null; } };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
document.addEventListener('gesturestart', e => e.preventDefault());

// ---------- 시작 ----------
document.body.classList.toggle('red', S.red);
computeSky();
requestAnimationFrame(loop);
const begin = () => { $('#start').hidden = true; startGPS(); keepAwake();
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  if (audio()) { const b = actx.createBuffer(1, 1, 22050), src = actx.createBufferSource(); src.buffer = b; src.connect(actx.destination); src.start(0); } };
$('#goSensor').onclick = async () => { begin(); await startSensor(); };
$('#goManual').onclick = () => { begin(); };
if (location.protocol !== 'https:' && !/^(localhost|127\.)/.test(location.hostname)) $('#startNote').textContent = '⚠️ 센서와 GPS는 https:// 주소에서만 동작해요. GitHub Pages 같은 곳에 올려서 여세요.';
let framed = false; try { framed = window.top !== window.self; } catch (e) { framed = true; }
if (framed) { $('#startNote').textContent = 'Claude 미리보기 안에서는 동작 센서와 GPS가 막혀 있어서 "센서 없이 둘러보기"만 돼요. 실제 관측은 GitHub Pages 주소로 여세요.'; $('#goSensor').hidden = true; }
if ('serviceWorker' in navigator && location.protocol === 'https:' && !framed) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__sp = { showInfo, tonight, computeHop, hopSteps, jupiterMoonVecs, draw: () => draw(), st, S, OBJS, BYID, setTarget, addSync, onOrient, computeSky, objENU, renderPreview };
}
