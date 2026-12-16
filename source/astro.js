// ===== 천문 계산 엔진 (tools/ref_astro.py 와 1:1, astropy로 검증) =====
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]); return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : a; },
  angle: (a, b) => { const c = V.dot(V.norm(a), V.norm(b)); return Math.acos(Math.max(-1, Math.min(1, c))) * R2D; },
};
// 3x3 행렬: 행 우선 배열 [[...],[...],[...]]
const M = {
  mv: (m, v) => [V.dot(m[0], v), V.dot(m[1], v), V.dot(m[2], v)],
  mm: (a, b) => a.map(r => [0, 1, 2].map(j => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j])),
  t: m => [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]],
  rotZ: a => { const c = Math.cos(a), s = Math.sin(a); return [[c, -s, 0], [s, c, 0], [0, 0, 1]]; },
};
const Astro = {
  norm360: x => ((x % 360) + 360) % 360,
  wrap180: x => { let r = ((x % 360) + 360) % 360; return r > 180 ? r - 360 : r; },
  jd: ms => ms / 86400000 + 2440587.5,
  gmst(jd) {
    const t = (jd - 2451545) / 36525;
    return Astro.norm360(280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * t * t - t * t * t / 38710000);
  },
  vecRaDec(ra, dec) { const r = ra * D2R, d = dec * D2R; return [Math.cos(d) * Math.cos(r), Math.cos(d) * Math.sin(r), Math.sin(d)]; },
  precession(jd) {
    const t = (jd - 2451545) / 36525;
    const zeta = (2306.2181 * t + 0.30188 * t * t + 0.017998 * t ** 3) / 3600 * D2R;
    const z = (2306.2181 * t + 1.09468 * t * t + 0.018203 * t ** 3) / 3600 * D2R;
    const th = (2004.3109 * t - 0.42665 * t * t - 0.041833 * t ** 3) / 3600 * D2R;
    const cz = Math.cos(zeta), sz = Math.sin(zeta), cZ = Math.cos(z), sZ = Math.sin(z), ct = Math.cos(th), st = Math.sin(th);
    return [[cZ * ct * cz - sZ * sz, -cZ * ct * sz - sZ * cz, -cZ * st],
            [sZ * ct * cz + cZ * sz, -sZ * ct * sz + cZ * cz, -sZ * st],
            [st * cz, -st * sz, ct]];
  },
  // 날짜 분점 적도 벡터 → ENU (x=동, y=북, z=천정)
  equToENU(lst, lat) {
    const l = lst * D2R, p = lat * D2R;
    const rz = [[Math.cos(l), Math.sin(l), 0], [-Math.sin(l), Math.cos(l), 0], [0, 0, 1]];
    const a = [[0, 1, 0], [-Math.sin(p), 0, Math.cos(p)], [Math.cos(p), 0, Math.sin(p)]];
    return M.mm(a, rz);
  },
  altAz(v) { const n = V.norm(v); return { alt: Math.asin(Math.max(-1, Math.min(1, n[2]))) * R2D, az: Astro.norm360(Math.atan2(n[0], n[1]) * R2D) }; },
  enu(alt, az) { const a = alt * D2R, z = az * D2R; return [Math.cos(a) * Math.sin(z), Math.cos(a) * Math.cos(z), Math.sin(a)]; },
  refraction(alt) { if (alt < -1) return 0; const h = Math.max(alt, -0.9); return 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * D2R) / 60; },
  refract(v) { const h = Astro.altAz(v); return Astro.enu(h.alt + Astro.refraction(h.alt), h.az); },
  topoAlt: (alt, distER) => alt - Math.asin(Math.cos(alt * D2R) / distER) * R2D,
};

// JPL 근사 궤도요소 (1800–2050): a, e, i, L, ϖ, Ω 와 세기당 변화율
const ELEMENTS = {
  mercury: [[0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
  venus: [[0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255], [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418]],
  earth: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0]],
  mars: [[1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
  jupiter: [[5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
  saturn: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
  uranus: [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503], [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
  neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
};
const BODIES = [
  { id: 'sun', ko: '태양', en: 'Sun', mag: -26.7 }, { id: 'moon', ko: '달', en: 'Moon', mag: -12 },
  { id: 'mercury', ko: '수성', en: 'Mercury', mag: 0 }, { id: 'venus', ko: '금성', en: 'Venus', mag: -4.2 },
  { id: 'mars', ko: '화성', en: 'Mars', mag: 0.5 }, { id: 'jupiter', ko: '목성', en: 'Jupiter', mag: -2.3 },
  { id: 'saturn', ko: '토성', en: 'Saturn', mag: 0.6 }, { id: 'uranus', ko: '천왕성', en: 'Uranus', mag: 5.7 },
  { id: 'neptune', ko: '해왕성', en: 'Neptune', mag: 7.8 },
];
const EPS0 = 23.43928 * D2R;
const eclToEqu = (v, eps) => [v[0], v[1] * Math.cos(eps) - v[2] * Math.sin(eps), v[1] * Math.sin(eps) + v[2] * Math.cos(eps)];

function helio(name, jd) {
  const t = (jd - 2451545) / 36525, [e0, r] = ELEMENTS[name];
  const [a, e, i0, L, wb, O0] = e0.map((x, k) => x + r[k] * t);
  const w = (wb - O0) * D2R, O = O0 * D2R, i = i0 * D2R;
  let m = Astro.norm360(L - wb); if (m > 180) m -= 360;
  const mr = m * D2R; let E = mr + e * Math.sin(mr);
  for (let k = 0; k < 12; k++) { const dE = (E - e * Math.sin(E) - mr) / (1 - e * Math.cos(E)); E -= dE; if (Math.abs(dE) < 1e-12) break; }
  const xp = a * (Math.cos(E) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(i), si = Math.sin(i);
  return [(cw * cO - sw * sO * ci) * xp + (-sw * cO - cw * sO * ci) * yp,
          (cw * sO + sw * cO * ci) * xp + (-sw * sO + cw * cO * ci) * yp,
          (sw * si) * xp + (cw * si) * yp];
}

function moonPos(jd) {
  const d = jd - 2451543.5, sin = x => Math.sin(x * D2R), cos = x => Math.cos(x * D2R);
  const N = Astro.norm360(125.1228 - 0.0529538083 * d) * D2R, inc = 5.1454 * D2R;
  const w = Astro.norm360(318.0634 + 0.1643573223 * d) * D2R, a = 60.2666, e = 0.0549;
  const Mr = Astro.norm360(115.3654 + 13.0649929509 * d) * D2R;
  let E = Mr + e * Math.sin(Mr) * (1 + e * Math.cos(Mr));
  for (let k = 0; k < 10; k++) E = E - (E - e * Math.sin(E) - Mr) / (1 - e * Math.cos(E));
  const xv = a * (Math.cos(E) - e), yv = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const v = Math.atan2(yv, xv); let r = Math.hypot(xv, yv);
  const xh = r * (Math.cos(N) * Math.cos(v + w) - Math.sin(N) * Math.sin(v + w) * Math.cos(inc));
  const yh = r * (Math.sin(N) * Math.cos(v + w) + Math.cos(N) * Math.sin(v + w) * Math.cos(inc));
  const zh = r * (Math.sin(v + w) * Math.sin(inc));
  let lon = Math.atan2(yh, xh) * R2D, lat = Math.atan2(zh, Math.hypot(xh, yh)) * R2D;
  const Ms = Astro.norm360(356.0470 + 0.9856002585 * d), ws = 282.9404 + 4.70935e-5 * d, Ls = Ms + ws;
  const Mm = Mr * R2D, Lm = Mm + w * R2D + N * R2D, D = Lm - Ls, F = Lm - N * R2D;
  lon += -1.274 * sin(Mm - 2 * D) + 0.658 * sin(2 * D) - 0.186 * sin(Ms) - 0.059 * sin(2 * Mm - 2 * D)
    - 0.057 * sin(Mm - 2 * D + Ms) + 0.053 * sin(Mm + 2 * D) + 0.046 * sin(2 * D - Ms) + 0.041 * sin(Mm - Ms)
    - 0.035 * sin(D) - 0.031 * sin(Mm + Ms) - 0.015 * sin(2 * F - 2 * D) + 0.011 * sin(Mm - 4 * D);
  lat += -0.173 * sin(F - 2 * D) - 0.055 * sin(Mm - F - 2 * D) - 0.046 * sin(Mm + F - 2 * D) + 0.033 * sin(F + 2 * D) + 0.017 * sin(2 * Mm + F);
  r += -0.58 * cos(Mm - 2 * D) - 0.46 * cos(2 * D);
  const eps = (23.4393 - 3.563e-7 * d) * D2R;
  return { equ: eclToEqu([cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat)], eps), dist: r };
}

// 지심, 날짜 분점 적도 단위벡터 + 거리
function bodyPos(id, jd) {
  if (id === 'moon') return moonPos(jd);
  const earth = helio('earth', jd);
  let g;
  if (id === 'sun') g = V.mul(earth, -1);
  else {
    g = V.sub(helio(id, jd), earth);
    g = V.sub(helio(id, jd - V.len(g) * 0.0057755183), earth);
  }
  return { equ: V.norm(M.mv(Astro.precession(jd), eclToEqu(g, EPS0))), dist: V.len(g) };
}

// ===== 싱크(정렬) 해법 =====
// 각 싱크: R = 기기→ENU 회전행렬(센서 값), s = 실제 천체의 ENU 방향
// 모델: 보이는 방향 = Rz(-b) · R · t   (b: 나침반 방위 오차, t: 기기좌표의 경통 축)
const Sync = {
  oneSync(R, s, tDefault) {
    const meas = M.mv(R, tDefault);
    const b = Astro.wrap180((Math.atan2(meas[1], meas[0]) - Math.atan2(s[1], s[0])) * R2D);
    return { b, t: V.norm(M.mv(M.t(R), M.mv(M.rotZ(b * D2R), s))), rms: null };
  },
  axisFor(list, b) {
    const rz = M.rotZ(b * D2R); let sum = [0, 0, 0];
    for (const p of list) sum = V.add(sum, M.mv(M.t(p.R), M.mv(rz, p.s)));
    return V.norm(sum);
  },
  cost(list, b, t) {
    const rz = M.rotZ(b * D2R); let c = 0;
    for (const p of list) { const a = V.angle(M.mv(p.R, t), M.mv(rz, p.s)); c += a * a; }
    return c;
  },
  // free=true: 폰을 임의 방향으로 붙인 경우(어댑터 등). 경통 축을 싱크만으로 결정
  solve(list, tDefault, free = false) {
    if (!list.length) return { b: 0, t: tDefault, rms: null };
    let first;
    if (free) first = { b: 0, t: V.norm(M.mv(M.t(list[0].R), list[0].s)), rms: null };
    else first = Sync.oneSync(list[0].R, list[0].s, tDefault);
    if (list.length === 1) return first;
    const span = free ? 180 : 40, step = free ? 1 : 0.25;
    let best = { c: Infinity, b: first.b };
    for (let b = first.b - span; b < first.b + span; b += step) { const c = Sync.cost(list, b, Sync.axisFor(list, b)); if (c < best.c) best = { c, b }; }
    const b0 = best.b;
    for (let b = b0 - step; b <= b0 + step; b += 0.01) { const c = Sync.cost(list, b, Sync.axisFor(list, b)); if (c < best.c) best = { c, b }; }
    return { b: Astro.wrap180(best.b), t: Sync.axisFor(list, best.b), rms: Math.sqrt(best.c / list.length) };
  },
  predict(R, b, t) { return V.norm(M.mv(M.rotZ(-b * D2R), M.mv(R, t))); },
};

// W3C DeviceOrientation 회전행렬: 기기좌표 → 지구좌표(ENU, alpha가 절대값일 때)
function orientationMatrix(alpha, beta, gamma) {
  const a = alpha * D2R, b = beta * D2R, g = gamma * D2R;
  const cX = Math.cos(b), cY = Math.cos(g), cZ = Math.cos(a), sX = Math.sin(b), sY = Math.sin(g), sZ = Math.sin(a);
  return [[cZ * cY - sZ * sX * sY, -cX * sZ, cY * sZ * sX + cZ * sY],
          [cY * sZ + cZ * sX * sY, cZ * cX, sZ * sY - cZ * cY * sX],
          [-cX * sY, sX, cX * cY]];
}

if (typeof module !== 'undefined') module.exports = { D2R, R2D, V, M, Astro, ELEMENTS, BODIES, helio, moonPos, bodyPos, Sync, orientationMatrix };
