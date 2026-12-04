// 폐건물 CQB 훈련장과 앞마당. 모든 형태는 상자·원기둥으로 코드에서 만든다.
// 좌표: y 위, 건물은 x[-12,12] z[-16,0], 정면(z=0)이 마당(+z) 쪽. 실내 바닥 높이 FL = 0.7 m.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { splitGeometry } from './chunk.js';
import { WearTool, WEAR, hash, vnoise, noise3 } from './wear.js';
import { bcMaterial, envUniforms } from './materials.js';
import { setLightSlots, volUniforms, skyGain } from './lightbake.js';
import { mulberry32 } from './rng.js';
import { TreeTool, setTreeTime } from './trees.js';
import { BackdropTool } from './backdrop.js';
import { BulletTrace } from './bullettrace.js';

export const FL = 0.7;
const CA = FL + 2.8;   // 일반 천장
const CH = FL + 4.6;   // 창고 홀 천장
const DOOR_H = FL + 2.05;
const _sv = new THREE.Vector3(), _sp = new THREE.Vector3();
const BLDG = { x0: -12, z0: -16, x1: 12, z1: 0 };
// 놓인 것의 형상(잔해 조각·낙엽 뭉치·마당 흰 점 묶음, 2026-12-03): 놓인 것은 종류마다 틀 하나(상자, 원기둥, 텍스처 창 하나)에서 찍혀 나와
//  판정 크기에서 같은 것의 되풀이로 읽혔다. 아래 둘은 레벨의 놓인 것이 함께 쓰는 형상이다.
// 깨진 덩어리: 크기에 맞춘 국소 좌표(-1~1)에서 평면 두세 개로 모서리를 쳐내 깨진 면을 만들고(밑면을 향한 평면은 없어 바닥에 앉는다),
//  잡음으로 덩어리마다 다른 울퉁불퉁함을 준다. 부스러기 더미(drift)와 파손된 개구부 밑 조각(rubble)이 함께 쓴다.
//  이전 더미 조각은 대부분 가장 긴 변이 10 cm 아래라 형상 도구를 건너뛰어 반듯한 상자였다('똑같은 회색 정육면체', A/B 128)
function fragWarp(h, seed) {
  const R = (k) => hash(seed, k, 313), cuts = [];
  for (let i = 0, nc = 2 + Math.floor(R(0) * 2); i < nc; i++) {
    // 옆으로 치는 평면이 대부분이다(위를 향한 평면이 많으면 덩어리가 납작한 판이 됐다). 조금 아래를 향하면 밑 모서리가 깎여 들린 실루엣이 된다
    const az = R(1 + i) * 6.283, el = -0.15 + R(4 + i) * 0.95;
    cuts.push([Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el), 0.45 + R(7 + i) * 0.4]);
  }
  const k3 = R(11) * 40;
  return (x, y, z) => {
    let u = x / h[0], v = y / h[1], w = z / h[2];
    for (const [nx, ny, nz, d] of cuts) { const s = nx * u + ny * v + nz * w - d; if (s > 0) { u -= nx * s; v -= ny * s; w -= nz * s; } }
    const k = 1 + 0.32 * (noise3(u * 1.2 + k3, v * 1.2, w * 1.2) - 0.5), kv = 1 + 0.4 * (noise3(u * 1.5, w * 1.5 + 3.1, k3) - 0.5);
    return [u * k * h[0], v * kv * h[1], w * (2 - k) * h[2]];
  };
}
// 바닥에 눕힌 판자: 길이를 따라 휘고(가운데가 뜨거나 처진다) 비틀리며 옆으로도 조금 굽는다. 매끈한 직육면체 막대로 읽혔다(A/B 127·129)
function boardWarp(h, seed) {
  const R = (k) => hash(seed, k, 571), bow = (R(0) - 0.35) * 0.03, tw = (R(1) - 0.5) * 0.3, side = (R(2) - 0.5) * 0.03;
  return (x, y, z) => { const t = z / h[2]; return [x + side * t * t, y + bow * (1 - t * t) + tw * x * t, z]; };
}
// 재질 키 → 닳는 방식(wear.js의 WEAR). 여기에 없는 재질(땅, 고무, 종이 등)은 반듯한 상자 그대로 둔다
const WEAR_KEYS = {
  block: 'masonry', concrete: 'masonry', jersey: 'masonry', plaster: 'plaster', ceiling: 'plaster',
  plywood: 'wood', plywoodB: 'wood', plywoodC: 'wood', pallet: 'wood', deskTop: 'wood', doorPaint: 'wood',
  metalDark: 'metal', metalGalv: 'metal', locker: 'metal', roofMetal: 'metal', contBlue: 'metal', contRust: 'metal', steelGrate: 'metal', acUnit: 'metal',
  cardboard: 'soft', cardboardB: 'soft', cardboardC: 'soft', fabricChair: 'soft',
  gravel: 'ground', skirt: 'wood',
};

// 실내 면의 반사율 표(선형, 텍스처 평균 × 색, 셰이더의 때·젖음·아래 띠를 입히기 전). 실제 재료의 측정 범위 안의 값이다.
//  낡은 연회녹색 칠 회벽 0.40~0.55(셰이더가 아래 1.2 m를 녹색 띠 ×0.65로 칠한다), 먼지 앉은 실내 콘크리트 바닥 0.25~0.35,
//  체크무늬 비닐 바닥 0.3~0.4, 소나무 합판 0.3~0.45(바랜 것은 더 어둡다). 콘크리트 블록(0.27)과 천장 타일(0.53)은 텍스처 그대로 범위 안이다.
// 2026-11-15 실내 세션 전에는 텍스처의 색을 눈으로 정해 회벽 0.28, 바닥 0.17~0.20, 합판 0.18~0.24로 실제의 절반쯤이었다.
// 그래서 총과 장갑(반사율 3~7%, 실측 범위)이 둘레의 벽과 바닥보다 덜 어둡게 찍혀 실내에서 회색 석고처럼 떴다. 반사광 굽기는 이미 실내 면을 0.42로 셈한다
//  실내 소품: 바랜 팔레트 나무 0.2~0.3, 나무결 상판 0.2~0.4, 칠한 문틀(바랜 회청색) 0.2~0.3, 골판지 0.3~0.4(젖거나 때 묻은 것은 0.15~0.25)
const ALBEDO = {
  plaster: 0.44, concrete: 0.27, linoleum: 0.32, plywood: 0.34, plywoodB: 0.34, plywoodC: 0.28,
  pallet: 0.24, deskTop: 0.26, doorPaint: 0.22, cardboard: 0.32, cardboardB: 0.24, cardboardC: 0.17,
};
const SRGB_LIN = Array.from({ length: 256 }, (_, v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
// 반사율 텍스처(캔버스)의 선형 휘도 평균
function texAlbedo(img) {
  const d = img.getContext('2d').getImageData(0, 0, img.width, img.height).data;
  let s = 0, n = 0;
  for (let i = 0; i < img.width * img.height; i += 7) { s += 0.2126 * SRGB_LIN[d[i * 4]] + 0.7152 * SRGB_LIN[d[i * 4 + 1]] + 0.0722 * SRGB_LIN[d[i * 4 + 2]]; n++; }
  return s / n;
}

// 상자 (월드 좌표 UV, tile = 텍스처 1장이 덮는 미터)
function boxGeometry(min, max, tile, matrix) {
  const pos = [], nor = [], uv = [], idx = [];
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  const faces = [
    // normal, 4 corners
    [[1, 0, 0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], (p) => [-p[2], p[1]]],
    [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], (p) => [p[2], p[1]]],
    [[0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], (p) => [p[0], -p[2]]],
    [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], (p) => [p[0], p[2]]],
    [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], (p) => [p[0], p[1]]],
    [[0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], (p) => [-p[0], p[1]]],
  ];
  for (const [n, cs, uvf] of faces) {
    const b = pos.length / 3;
    for (const c of cs) { pos.push(...c); nor.push(...n); const t = uvf(c); uv.push(t[0] / tile, t[1] / tile); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  if (matrix) g.applyMatrix4(matrix);
  return g;
}

function cleanGeo(g) {
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'aWear', 'aCore'].includes(k)) g.deleteAttribute(k);
  // aWear: 닳은 자리 표시, aCore: 드러난 속의 경계까지 거리(형상 도구가 채운다). 한 재질의 형상을 합치려면 모든 형상에 같은 속성이 있어야 한다
  if (!g.attributes.aWear) g.setAttribute('aWear', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count), 1));
  if (!g.attributes.aCore) g.setAttribute('aCore', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count), 1));
  if (!g.index) { const n = g.attributes.position.count; const a = []; for (let i = 0; i < n; i++) a.push(i); g.setIndex(a); }
  return g;
}

// 볼록 다각형(꼭짓점마다 성분 목록)에서 f(점) ≥ 0인 쪽만 남긴다. 나머지 성분(법선, 텍스처 좌표)은 선형으로 잇는다
function clipPoly(poly, f) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q);
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push(p.map((v, j) => v + (q[j] - v) * t)); }
  }
  return out;
}

// 바닥에 놓여 조금씩 비뚤어지는 소품의 재질
const PROP_KEYS = ['locker', 'metalGalv', 'deskTop', 'cardboard', 'cardboardB', 'cardboardC', 'acUnit'];

// 무른 상자(종이 상자, 방석)가 눌린 모양: 윗면이 주저앉고 옆면이 불룩하다. h: 반치수, rnd(n): 0~1
// 개구부의 윤곽: 회벽의 끝(문과 창의 옆, 위, 아래)은 곧은 선이 아니라 군데군데 떨어져 나가 있다.
// 상자의 끝에서 W 안쪽의 점을 안으로 당기는 휨 함수를 돌려준다. 떨어진 깊이는 끝을 따라가는 좌표만의 함수라서 벽 두께 전체가 같이 잘리고,
// 두 겹 외벽에서는 그 자리로 뒤의 블록이 드러난다. s.erode: [{ ax(끝 면의 법선 축), side(±1), along(끝을 따라가는 축), lo, hi(그 축의 드러난 범위, 월드 좌표), fr(문틀이 있으면 얕게) }]
// 개구부마다 파손 정도가 다르다: 멀쩡함(0.15), 보통(0.6), 심함(1). 판정 시트 크기에서는 깊게 떨어진 덩어리만 읽혀서 심함이 절반을 넘게 했다. 개구부 양쪽의 벽이 같은 정도를 갖도록 개구부 위치(oc)와 벽의 선(ct)으로 정한다
function zoneSev(z, ct) { const hs = hash(Math.round(z.oc * 100), Math.round(ct * 100), 31); return hs < 0.15 ? 0.15 : hs < 0.45 ? 0.6 : 1; }
// 개구부의 윤곽: 회벽의 끝(문과 창의 옆, 위, 아래)이 파손돼 있다. 파손은 세 부분이다.
//  깊게 떨어진 덩어리(끝이 안으로 들어간다, 깨진 면은 벽 두께 방향으로 비스듬하다), 벽면의 껍질이 벗겨진 자리(1~2 cm),
//  그 두 곳에 드러난 속(core: 재질 셰이더가 블록 무늬로 칠한다). 떨어진 조각은 Level.rubble이 바닥에 둔다.
// 상자의 국소 좌표를 받아 옮기는 휨 함수를 돌려준다. s.erode: [{ ax(끝 면의 법선 축), side(±1), along(끝을 따라가는 축), lo, hi(그 축의 개구부 범위, 월드 좌표), fr(문틀이 있으면 얕게), oc(개구부 위치) }]
function erodeWarp(s) {
  const c = [0, 1, 2].map(a => (s.min[a] + s.max[a]) / 2), h = [0, 1, 2].map(a => (s.max[a] - s.min[a]) / 2), CL = 0.42;
  const zones = s.erode.map((z) => {
    const t = 3 - z.ax - z.along, sev = zoneSev(z, c[t]);
    const d0 = (z.fr ? 0.085 : 0.2) * (0.45 + 0.55 * sev), W = Math.min(2.4 * d0 + 0.03, h[z.ax] * 0.9);
    const seed = hash(Math.round((c[z.ax] + z.side * h[z.ax]) * 100), Math.round(z.lo * 100) + z.ax * 7 + (z.side > 0 ? 3 : 0), Math.round(c[t] * 100)) * 1e9 | 0;
    return { ...z, t, sev, dmax: d0, W, seed, R: 0.08 + 0.35 * sev, nz: (Math.abs(seed) % 997) * 0.37 };
  });
  // 깊게 떨어진 덩어리: 깊이가 한 구간에서 거의 같고 구간 끝에서 갑자기 바뀐다. k는 깨진 면이 벽 두께 방향으로 기운 쪽
  const chunk = (z, sw) => {
    const tt = Math.min(1, (sw - z.lo) / 0.06, (z.hi - sw) / 0.06); if (tt <= 0) return [0, 0];
    let e = 0.002 + 0.005 * vnoise(z.seed, sw / 0.09), k = 0;
    const k0 = Math.floor(sw / CL);
    for (let j = k0 - 1; j <= k0 + 1; j++) {
      if (hash(z.seed, j, 1) > 0.06 + 0.3 * z.sev) continue;
      const D = z.dmax * (0.3 + 0.7 * hash(z.seed, j, 2) ** 1.5), ext = 0.05 + D * (0.5 + hash(z.seed, j, 3));
      // 덩어리의 두 끝은 길이가 다르고 비스듬히 깨진다(1~8 cm에 걸쳐 깊이가 준다). 끝에서 깊이가 한 번에 바뀌면 윤곽이 직각 홈의 되풀이가 됐다(규칙성과 반듯함)
      const dl = sw - (j + hash(z.seed, j, 4)) * CL, eL = ext * (0.6 + 0.8 * hash(z.seed, j, 8)), eR = ext * (0.6 + 0.8 * hash(z.seed, j, 9));
      const f = dl < 0 ? (eL + dl) / (0.01 + 0.07 * hash(z.seed, j, 6)) : (eR - dl) / (0.01 + 0.07 * hash(z.seed, j, 7));
      if (f > 0) { const v = D * Math.min(1, f) * (0.7 + 0.6 * vnoise(z.seed + 9, sw / 0.07)); if (v > e) { e = v; k = hash(z.seed, j, 5) < 0.5 ? -1 : 1; } }
    }
    return [e * tt, k];
  };
  // 회벽 껍질이 벗겨진 자리: 개구부 끝에서부터 안쪽으로 벗겨져 들어간다(끝에 붙어 있다. 벽 가운데 따로 떨어진 얼룩은 만들지 않는다).
  // 벗겨진 너비는 끝을 따라 달라지고 경계는 들쭉날쭉하다. fs는 벽면의 방향(앞뒤가 다르게 벗겨진다)
  // 경계까지의 부호 있는 거리(m, 안쪽이 +). 꼭짓점마다 켜고 끄지 않고 거리를 넘겨, 깊이와 색(재질 셰이더)이 화소마다 경계를 가른다.
  // 꼭짓점마다 켜고 끄면 경계가 형상 도구의 4~5 cm 격자를 따라 직각 계단이 됐다(critic 59 '직각 계단 모양의 회벽 경계', 규칙성과 반듯함)
  const spallF = (z, sw, d, fs) => {
    if (sw < z.lo - 0.06 || sw > z.hi + 0.25 * z.sev || d > z.R + 0.05) return -1;
    const reach = z.R * Math.min(1, Math.max(0, noise3(sw / 0.14, z.nz + fs * 5.3, 0.5) * 1.7 - 0.5 - 0.3 * (1 - z.sev)));
    if (reach <= 0.02) return Math.min(-0.04, reach - 0.06);
    return reach + 0.05 * (noise3(sw / 0.04, d / 0.04, z.nz + fs * 5.3 + 2.1) - 0.5) - d;
  };
  const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const warp = (x, y, z) => {
    const q = [x, y, z], p = [x, y, z];
    for (const zn of zones) {
      const dEnd = h[zn.ax] - zn.side * q[zn.ax], sw = q[zn.along] + c[zn.along];
      if (dEnd < zn.W) {
        const [e, k] = chunk(zn, sw);
        // 깨진 면은 벽 두께 방향으로 비스듬하다(한쪽 벽면이 더 많이 떨어져 나간다). 그래서 앞뒤의 윤곽이 다르다
        p[zn.ax] -= zn.side * e * (0.7 + 0.3 * k * q[zn.t] / h[zn.t]) * (1 - Math.max(0, dEnd) / zn.W);
      }
      if (Math.abs(q[zn.t]) > h[zn.t] - 1e-6) {
        const fs = q[zn.t] > 0 ? 1 : -1;
        const f = spallF(zn, sw, Math.max(0, dEnd), fs);
        // 단차는 얕게 둔다(4~6 mm). 1.2~2 cm 단차는 4~5 cm 격자에서 경사면이 되어, 빛을 받는 쪽에 경계를 따라 끊김 없는 밝은 띠를 그렸다.
        // 깨진 가장자리의 그늘과 빛은 재질 셰이더가 경계까지의 거리로 화소마다 그린다
        if (f > -0.012) p[zn.t] -= fs * (0.004 + 0.002 * vnoise(zn.seed + 13, sw / 0.07)) * sst(-0.012, 0.012, f);
      }
    }
    return p;
  };
  // 드러난 속: 깨진 단면(0.06)과 껍질이 벗겨진 자리(경계까지의 거리). 형상 도구가 aCore에 실어 재질 셰이더가 화소마다 경계를 긋는다
  warp.core = (x, y, z) => {
    const q = [x, y, z];
    let f = -1;
    for (const zn of zones) {
      const dEnd = h[zn.ax] - zn.side * q[zn.ax], sw = q[zn.along] + c[zn.along];
      if (dEnd < 0.004 && chunk(zn, sw)[0] > 0.014) return 0.06;
      if (Math.abs(q[zn.t]) > h[zn.t] - 1e-6) f = Math.max(f, spallF(zn, sw, Math.max(0, dEnd), q[zn.t] > 0 ? 1 : -1));
    }
    return f;
  };
  return warp;
}
function crushWarp(h, rnd) {
  const dip = Math.min(h[1] * 0.3, 0.012 + rnd(1) * 0.035), bulge = 0.006 + rnd(2) * 0.014, cx = (rnd(3) - 0.5) * 1.2, cz = (rnd(4) - 0.5) * 1.2;
  return (x, y, z) => {
    const u = x / h[0], v = z / h[2], t = (y / h[1] + 1) / 2, side = Math.sin(t * Math.PI) * bulge;
    return [x + u * side * (1 - v * v * 0.6), y - t * t * dip * Math.max(0, 1 - ((u - cx) ** 2 + (v - cz) ** 2) * 0.45), z + v * side * (1 - u * u * 0.6)];
  };
}

// 천장 판 하나를 0.6 m 타일로 나눈다. 타일마다 처진 깊이와 기울기가 달라서 등 가까이에서 타일 사이에 턱과 밝기 차이가 생긴다
function ceilingTiles(s, holes) {
  const T = 0.6, y = s.min[1], pos = [], nor = [], uv = [], idx = [], gone = [];
  for (let i = Math.floor(s.min[0] / T); i * T < s.max[0]; i++) for (let k = Math.floor(s.min[2] / T); k * T < s.max[2]; k++) {
    const xa = Math.max(s.min[0], i * T), xb = Math.min(s.max[0], (i + 1) * T), za = Math.max(s.min[2], k * T), zb = Math.min(s.max[2], (k + 1) * T);
    if (xb - xa < 0.02 || zb - za < 0.02) continue;
    // 빠진 타일: 정해 둔 자리와, 여든 장에 하나꼴로 더. 빠진 칸은 위의 어두운 속이 보인다
    if (holes && holes.has(i + ',' + k)) continue;
    if (xb - xa > 0.55 && zb - za > 0.55 && hash(i, k, 47) < 0.012) { gone.push([i, k]); continue; }
    const sag = -(0.002 + hash(i, k, 41) ** 2 * 0.014), tx = (hash(i, k, 42) - 0.5) * 0.03, tz = (hash(i, k, 43) - 0.5) * 0.03;
    const xc = (i + 0.5) * T, zc = (k + 0.5) * T, nl = Math.hypot(tx, 1, tz), b = pos.length / 3;
    const loose = hash(i, k, 44) < 0.035 ? Math.floor(hash(i, k, 45) * 4) : -1, drop = 0.05 + hash(i, k, 46) * 0.09;   // 서른 장에 하나는 한쪽 모서리가 빠져 걸려 있다
    [[xa, za], [xb, za], [xb, zb], [xa, zb]].forEach(([x, z], ci) => { pos.push(x, y + sag + tx * (x - xc) + tz * (z - zc) - (ci === loose ? drop : 0), z); nor.push(tx / nl, -1 / nl, tz / nl); uv.push(x / s.tile, z / s.tile); });
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  // 타일 위의 몸통(옆면과 윗면). 타일 틈으로 보이는 면은 타일보다 3 cm 위에 둔다
  const body = boxGeometry([s.min[0], y + 0.03, s.min[2]], s.max, s.tile), n0 = pos.length / 3, bp = body.attributes.position, bn = body.attributes.normal, bu = body.attributes.uv;
  for (let i = 0; i < bp.count; i++) { pos.push(bp.getX(i), bp.getY(i), bp.getZ(i)); nor.push(bn.getX(i), bn.getY(i), bn.getZ(i)); uv.push(bu.getX(i), bu.getY(i)); }
  for (let i = 0; i < body.index.count; i++) idx.push(n0 + body.index.getX(i));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.userData.gone = gone;
  return g;
}

export class Level {
  constructor(tex, seed, quality) {
    this.tex = tex;
    this.rng = mulberry32(seed * 13 + 5);
    this.quality = quality;
    this.group = new THREE.Group();
    this.boxes = [];          // 충돌·사격용 AABB {min:[..], max:[..], mat, cover}
    this.hills = [];          // 디딜 수 있는 흙더미의 높이 함수 {x, z, R2, f(x, z)} (groundHeight가 상자와 함께 본다)
    this.buckets = new Map(); // 재질 키 → geometry[]
    this.mats = {};
    this.lights = [];
    this.fixtures = [];
    this.specs = [];          // 상자 목록. 형상은 finish()에서 형상 도구(wear.js)로 한꺼번에 만든다
    this.casterGeos = [];     // 빛을 가리는 형상(반듯한 상자와 그 밖의 도형)
    this.occ = [];            // 빛 굽기용: 반사광을 막는 큰 형상(축 정렬 상자 {min,max} 또는 회전 상자 {m,h})
    this.lightBaked = false;
    this.nodes = [];
    this.puddles = [];
    this.decalSpots = [];
    this.makeMaterials();
    this.build();
    // finish()는 불러오는 쪽(main.js)이 부른다. 단계마다 화면에 돌려주어 로딩 화면이 멈추지 않게 한다(로딩 시간 묶음, 검사 (로2))
  }

  makeMaterials() {
    const t = this.tex;
    const M = (k, p, o) => (this.mats[k] = bcMaterial(p, o));
    M('concrete', { map: t.concrete, normalMap: t.concreteN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.concreteR, roughness: 1, color: 0xffffff });
    M('plaster', { map: t.plaster, normalMap: t.plasterN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.plasterR, roughness: 1 }, { damp: 1 });
    M('ceiling', { map: t.ceiling, normalMap: t.ceilingN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.ceilingR, roughness: 1 }, { grime: 0.5 });
    M('block', { map: t.block, normalMap: t.blockN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.blockR, roughness: 1 }, { damp: 0.7 });
    M('asphalt', { map: t.asphalt, normalMap: t.asphaltN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.asphaltR, roughness: 1, color: 0xeee4d8, envMapIntensity: 0.2 });
    M('gravel', { map: t.gravel, normalMap: t.gravelN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.gravelR, roughness: 1, color: 0xf2eadc, envMapIntensity: 0.2 });
    M('contBlue', { map: t.corrugated, normalMap: t.corrugatedN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.corrugatedR, color: 0x5f7486, roughness: 1, metalness: 0.3 }, { grime: 0.6, rust: 1 });
    M('contRust', { map: t.corrugated, normalMap: t.corrugatedN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.corrugatedR, color: 0x8a4e36, roughness: 1, metalness: 0.3 }, { grime: 0.6, rust: 1 });
    M('roofMetal', { map: t.corrugated, normalMap: t.corrugatedN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.corrugatedR, color: 0x6a6e70, roughness: 1, metalness: 0.4 }, { grime: 0.4 });
    M('plywood', { map: t.plywood, normalMap: t.plywoodN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.plywoodR, roughness: 1 }, { grime: 0.6, weather: 1 });
    M('plywoodB', { map: t.plywoodB, normalMap: t.plywoodBN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.plywoodBR, roughness: 1 }, { grime: 0.6, weather: 1 });
    M('plywoodC', { map: t.plywoodC, normalMap: t.plywoodCN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.plywoodCR, roughness: 1 }, { grime: 0.6, weather: 1 });
    M('pallet', { map: t.plywood, normalMap: t.plywoodN, normalScale: new THREE.Vector2(1.4, 1.4), roughnessMap: t.plywoodR, color: 0xd6e6ff, roughness: 1 }, { grime: 0.8, weather: 1 });
    M('linoleum', { map: t.linoleum, normalMap: t.linoleumN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.linoleumR, roughness: 1 }, { grime: 0.8 });
    M('cardboard', { map: t.cardboard, normalMap: t.cardboardN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.cardboardR, roughness: 1 }, { grime: 0.3 });
    M('cardboardB', { map: t.cardboard, normalMap: t.cardboardN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.cardboardR, color: 0xc4b8a4, roughness: 1 }, { grime: 0.5 });
    M('cardboardC', { map: t.cardboard, normalMap: t.cardboardN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.cardboardR, color: 0x9c9284, roughness: 1 }, { grime: 0.7 });
    M('locker', { map: t.locker, normalMap: t.lockerN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.lockerR, roughness: 1, metalness: 0.35 }, { grime: 0.4 });
    M('metalDark', { color: 0x55574f, roughness: 0.55, metalness: 0.45 }, { grime: 0.5 });
    M('metalGalv', { color: 0x8c8f8e, roughness: 0.5, metalness: 0.7 }, { grime: 0.5 });
    M('steelGrate', { color: 0x5a5b58, roughness: 0.6, metalness: 0.7 }, { grime: 0.7 });
    M('rubber', { color: 0x1a1a1a, roughness: 0.9 }, { grime: 0.2 });
    M('skirt', { color: 0x4a4a44, roughness: 0.7 }, { grime: 0.8 });
    M('cable', { color: 0x161616, roughness: 0.5 }, { grime: 0.2 });
    M('sign', { map: t.sign, roughness: 0.6 }, { grime: 0.4 });
    M('acUnit', { color: 0xb8b6ac, roughness: 0.6, metalness: 0.2 }, { grime: 1 });
    this.mats.weeds = bcMaterial({ map: t.weeds, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 }, { grime: 0.3 });
    this.mats.sheet = bcMaterial({ color: 0xc8ccc8, transparent: true, opacity: 0.45, side: THREE.DoubleSide, roughness: 0.3, depthWrite: false }, { grime: 0.5 });
    M('bottle', { color: 0x5b6e4e, roughness: 0.15, metalness: 0.1, envMapIntensity: 1.2 }, { grime: 0.3 });
    M('drumBlue', { color: 0x2f4a6b, roughness: 0.6, metalness: 0.3 }, { grime: 0.8 });
    M('drumRed', { color: 0x7a2c22, roughness: 0.6, metalness: 0.3 }, { grime: 0.8 });
    M('jersey', { map: t.concrete, normalMap: t.concreteN, normalScale: new THREE.Vector2(1.3, 1.3), roughnessMap: t.concreteR, color: 0xc8c4b8, roughness: 1 });
    // 문 칠: 합판 무늬(노란 나무, 채널 비 0.44:0.33:0.20) 위의 바랜 회청록 칠이다. 반사율 표로 세기를 올린 뒤 0x7a8a8c에서는 나무의 노란 기가 남아
    // 채도 0.39의 노란 올리브 결판으로 읽혔다(A/B 45·46 판정 2명). 칠의 색이 되도록 곱하는 색을 정했다(결과 약 0.20:0.23:0.23, 채도 0.13)
    M('doorPaint', { map: t.plywood, normalMap: t.plywoodN, normalScale: new THREE.Vector2(0.6, 0.6), color: 0x748cb0, roughness: 0.7 }, { grime: 0.7 });
    M('deskTop', { map: t.plywood, normalMap: t.plywoodN, normalScale: new THREE.Vector2(0.5, 0.5), color: 0xe8f2ff, roughness: 0.6 }, { grime: 0.5 });
    M('fabricChair', { map: t.fabric, color: 0x6a6e78, roughness: 1 }, { grime: 0.5 });
    M('trash', { color: 0x161616, roughness: 0.35, metalness: 0.0 }, { grime: 0.2 });
    M('paper', { map: t.paper, roughness: 1, side: THREE.DoubleSide }, { grime: 0.3 });
    // 담장 밖 건물(backdrop.js). 볼륨 밖이라 빛 굽기의 그늘은 없다. 빗물 줄(damp)은 이 건물 높이에 맞지 않아 끈다
    M('bgConcrete', { map: t.concrete, normalMap: t.concreteN, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: t.concreteR, color: 0xc8c3b8, roughness: 1 }, { grime: 1 });
    M('bgPlaster', { map: t.block, normalMap: t.blockN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.blockR, color: 0xd6d0c2, roughness: 1 }, { grime: 1 });
    M('bgPaintB', { map: t.block, normalMap: t.blockN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.blockR, color: 0xa39c8c, roughness: 1 }, { grime: 1 });
    M('bgClad', { map: t.corrugated, normalMap: t.corrugatedN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.corrugatedR, color: 0x7f887d, roughness: 1, metalness: 0.3 }, { grime: 0.8 });
    M('bgRoof', { map: t.corrugated, normalMap: t.corrugatedN, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.corrugatedR, color: 0x6b6862, roughness: 1, metalness: 0.35 }, { grime: 0.8 });
    M('bgGlass', { color: 0x1d2123, roughness: 0.12, metalness: 0.0, envMapIntensity: 1.0 }, { grime: 0.4 });
    M('bgVoid', { color: 0x0b0b0a, roughness: 1 }, { grime: 0 });
    M('grass', { map: t.gravel, normalMap: t.gravelN, normalScale: new THREE.Vector2(1, 1), color: 0x7d8466, roughness: 1 }, { grime: 1, ao: 0 });
    M('cone', { color: 0xb8541f, roughness: 0.7 }, { grime: 0.8 });
    // 버려진 양동이: 햇빛에 바랜 주황, 회청, 흰 플라스틱(쌓임 지도의 먼지와 때를 함께 받는다)
    M('bucketA', { color: 0x8c5e3e, roughness: 0.85 }, { grime: 1 });
    M('bucketB', { color: 0x4b5660, roughness: 0.85 }, { grime: 1 });
    M('bucketC', { color: 0x74716a, roughness: 0.9 }, { grime: 1 });   // 흰 플라스틱도 바래고 때가 앉아 회색이다(0x8f8c84는 어두운 구석에서 새하얗게 남았다, A/B 129)
    this.mats.chain = bcMaterial({ map: t.chainlink, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.6, color: 0x9a9a96 }, { grime: 0 });
    // 관의 휘도는 하늘 밝기에 묶는다(기준: 하늘 2.5배일 때 3.5). 실제 형광등 관은 흐린 하늘보다 밝다. 방을 밝히는 빛은 점광원이 따로 맡는다
    this.mats.tube = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xeef3ff, emissiveIntensity: 3.5 * skyGain / 2.5 });
    this.mats.tubeDead = bcMaterial({ color: 0x9a9a9a, roughness: 0.4 }, { grime: 0 });
    this.mats.puddle = bcMaterial({ color: 0x17191a, roughness: 0.05, metalness: 0.0, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 0.8 }, { grime: 0 });
    this.mats.stain = bcMaterial({ map: t.stain, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 }, { grime: 0 });
    this.mats.crack = bcMaterial({ map: t.crack, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, { grime: 0 });
    // 반사율 표(ALBEDO)에 있는 재질은 텍스처 평균 × 색의 휘도를 재서 색의 세기로 표의 값에 맞춘다(텍스처의 무늬와 대비, 색의 색상은 그대로)
    for (const [k, a] of Object.entries(ALBEDO)) {
      const m = this.mats[k]; if (!m) continue;
      const img = m.map && m.map.image, tex = img && img.getContext ? texAlbedo(img) : 1;
      const c = m.color, lum = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) * tex;
      if (lum > 1e-4) c.multiplyScalar(a / lum);
    }
  }

  // ---- 기본 도형 ----
  add(matKey, geo, caster = true) { cleanGeo(geo); if (!this.buckets.has(matKey)) this.buckets.set(matKey, []); this.buckets.get(matKey).push(geo); if (caster) this.casterGeos.push({ key: matKey, geo }); }
  // 흙더미(흙더미·차양 묶음, 2026-12-05): 높이 함수 f(x, z) 하나를 그림과 디딤이 함께 쓴다. 그림은 가운데에서 바깥으로 나가는 고리 격자이고
  //  (꼭짓점을 이웃 삼각형이 나눠 써서 이음매가 없다), 디딤은 hills에 넣어 groundHeight가 본다(사람과 봇이 걸어 오르고, 탄피가 그 위에 멈춘다).
  //  바닥 윤곽은 방향마다 반지름이 0.75~1.1배로 고르지 않고 한쪽으로 1~1.6배 길쭉하다. 가장자리는 땅에 묻히듯 기울기 0으로 잦아들고 꼭대기는 둥글다.
  //  높이는 크기의 0.26~0.38배(0.21~0.84 m). 혹(20~60 cm)과 자잘한 굴곡(5~10 cm)은 월드 좌표 잡음이다. UV는 마당 땅과 같은 위에서 내려 비춘 좌표다
  hill(cx, y0, cz, s, seed) {
    const R = (k) => hash(seed, k, 977);
    const H = s * (0.26 + 0.12 * R(0)), ang = R(1) * Math.PI, el = 1 + R(2) * 0.6, ca = Math.cos(ang), sa = Math.sin(ang);
    const ph = [R(3) * 6.283, R(4) * 6.283, R(5) * 6.283], ox = R(6) * 50, oz = R(7) * 50;
    const rim = (th) => s * (0.88 + 0.1 * Math.sin(2 * th + ph[0]) + 0.07 * Math.sin(3 * th + ph[1]) + 0.04 * Math.sin(5 * th + ph[2]));
    const base = y0 - 0.03;
    const f = (wx, wz) => {
      const dx = wx - cx, dz = wz - cz, u = (dx * ca + dz * sa) / el, v = -dx * sa + dz * ca;
      const rho = Math.hypot(u, v) / rim(Math.atan2(v, u)); if (rho >= 1) return base;
      const k = 1 - rho * rho;
      const lump = (noise3(wx * 1.7 + ox, 0.5, wz * 1.7 + oz) - 0.5) * 0.45 + (noise3(wx * 6 + oz, 1.5, wz * 6 + ox) - 0.5) * 0.16;
      return base + H * Math.pow(k, 1.35) * (1 + lump * Math.min(1, k * 2));
    };
    const NR = 10, NA = 36, pos = [cx, f(cx, cz), cz], uv = [cx / 3, cz / 3], idx = [];
    for (let i = 1; i <= NR; i++) {
      const rr = Math.pow(i / NR, 0.85);
      for (let j = 0; j < NA; j++) {
        const th = j / NA * Math.PI * 2, rm = rim(th) * rr * (i === NR ? 1.01 : 1), u = Math.cos(th) * rm * el, v = Math.sin(th) * rm;
        const wx = cx + u * ca - v * sa, wz = cz + u * sa + v * ca;
        pos.push(wx, i === NR ? base : f(wx, wz), wz); uv.push(wx / 3, wz / 3);
      }
    }
    const at = (i, j) => (i === 0 ? 0 : 1 + (i - 1) * NA + (j % NA));
    for (let j = 0; j < NA; j++) idx.push(0, at(1, j + 1), at(1, j));
    for (let i = 1; i < NR; i++) for (let j = 0; j < NA; j++) { const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j), d = at(i + 1, j + 1); idx.push(a, b, d, a, d, c); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.computeVertexNormals();
    this.add('gravel', g);
    const Rm = s * 1.1 * el + 0.05;
    this.hills.push({ x: cx, z: cz, R2: Rm * Rm, f });
  }
  box(matKey, min, max, { tile = 2, collide = true, mat = 'concrete', cover = false, visual = true } = {}) {
    this.tuck(matKey, min, max);
    if (visual) { this.specs.push({ key: matKey, min: [...min], max: [...max], tile }); this.occ.push({ min: [...min], max: [...max] }); }
    if (collide) this.boxes.push({ min: [...min], max: [...max], mat, cover });
  }
  // 바깥벽 겉면까지 뻗은 상자(칸막이벽과 안쪽 회벽의 끝, 걸레받이, 바닥판, 천장판, 지붕, 지붕보)는 바깥 블록 벽(두께 0.15 m) 안에서 끝낸다.
  // 겉면에서 끝나면 그 끝면이 블록 겉면과 같은 평면에 놓이고, 형상 도구가 두 면을 따로 굴곡지게 해 번갈아 드러난다.
  // 칸막이벽의 끝은 바깥벽에 흰 세로 띠로, 바닥판은 아랫단의 얼룩으로 보였다(규칙성과 반듯함, 2026-11-26). 겉면보다 튀어나온 문틀과 창턱은 그대로 둔다
  tuck(key, min, max) {
    if (key === 'block' || key.startsWith('bg') || min[1] < -0.01 || min[1] > CH + 0.5) return;
    const TK = 0.15, e = 0.012, P = [[0, -12, 12], [2, -16, 0]];
    for (const [a, lo, hi] of P) {
      const o = 2 - a, inO = min[o] > P.find((q) => q[0] === o)[1] - e && max[o] < P.find((q) => q[0] === o)[2] + e;
      if (!inO || max[a] - min[a] < 0.2) continue;
      if (Math.abs(min[a] - lo) < e) min[a] = lo + TK;
      if (Math.abs(max[a] - hi) < e) max[a] = hi - TK;
    }
  }
  collider(min, max, mat = 'concrete') { this.boxes.push({ min, max, mat }); }
  // 회전된 상자: 시각은 정확히, 충돌은 감싸는 AABB
  // frag: 깨진 덩어리로 만든다(씨앗). board: 휜 판자로 만든다(씨앗). shade: 덩어리 전체의 밝기 차이(형상 도구의 aWear)
  obox(matKey, center, size, rotY, { tile = 2, collide = true, mat = 'metal', rotX = 0, rotZ = 0, round = 0, frag = 0, board = 0, shade = 0 } = {}) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...center), new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ)), new THREE.Vector3(1, 1, 1));
    const h = size.map(s => s / 2);
    this.occ.push({ m, h });
    this.specs.push({ key: matKey, m, h, tile, round, uvo: matKey === 'ceiling' ? 0.3 : 0, frag, board, shade });
    // 이전에는 둥근 상자의 꼭짓점 900개마다 난수를 두 번씩 썼다. 형상 도구로 바꾼 뒤에도 같은 횟수를 써서 그 뒤의 무작위 배치가 달라지지 않게 한다
    if (round > 0) for (let i = 0; i < 1800; i++) this.rng();
    if (collide) {
      // 기울어진 얇은 판(지붕, 경사판): 감싸는 상자 하나는 판의 낮은 끝부터 높은 끝까지를 통째로 막는다. 그래서 차양 같은 판은 충돌을 끈 채 그림만 두었고
      //  몸이 지붕을 지나갔다(흙더미·차양 묶음, 2026-12-05). 판을 기울기 방향으로 0.25 m 띠로 잘라 띠마다 감싸는 상자를 둔다(띠 하나의 두께는 판 두께 + 띠 폭 × 기울기)
      const ax = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)].map((v, i) => ({ i: i * 2, dy: Math.abs(v.applyMatrix4(new THREE.Matrix4().extractRotation(m)).y) }));
      const sl = ax[0].dy > ax[1].dy ? ax[0] : ax[1], thin = Math.min(...h) === h[1] && h[1] < 0.08;
      const n = thin && (rotX !== 0 || rotZ !== 0) && sl.dy > 0.03 ? Math.ceil(size[sl.i] / 0.25) : 1;
      for (let k = 0; k < n; k++) {
        const lo = [-h[0], -h[1], -h[2]], hi = [...h];
        if (n > 1) { lo[sl.i] = -h[sl.i] + size[sl.i] * k / n; hi[sl.i] = -h[sl.i] + size[sl.i] * (k + 1) / n; }
        const bb = new THREE.Box3().setFromBufferAttribute(boxGeometry(lo, hi, tile, m).attributes.position);
        // rot: 기울거나 돌아간 상자. 충돌 상자(축에 나란한 경계 상자)가 실제 윗면보다 넓다
        this.boxes.push({ min: bb.min.toArray(), max: bb.max.toArray(), mat, rot: Math.abs(Math.sin(2 * rotY)) > 0.02 || rotX !== 0 || rotZ !== 0 });
      }
    }
  }
  cyl(matKey, center, r, h, { seg = 14, collide = true, mat = 'metal', rotX = 0, rotZ = 0, r2 } = {}) {
    const g = new THREE.CylinderGeometry(r2 ?? r, r, h, seg);
    const cm = new THREE.Matrix4().compose(new THREE.Vector3(...center), new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, 0, rotZ)), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(cm);
    this.add(matKey, g);
    this.occ.push({ m: cm, h: [r * 0.85, h / 2, r * 0.85] });
    if (collide) { const bb = new THREE.Box3().setFromBufferAttribute(g.attributes.position); this.boxes.push({ min: bb.min.toArray(), max: bb.max.toArray(), mat, rot: true }); }
  }
  // 플라스틱 양동이(잔해 조각 묶음, 2026-12-03): 아래가 좁은 통, 안쪽 벽과 바닥, 위 테두리 턱, 손잡이 고리, 한두 군데 찌그러짐.
  //  이전에는 테두리 없는 12각 원기둥이라 어두운 구석에서 '새하얀 기본 도형'으로 읽혔다(A/B 129). 높이 0.36 m, 위 지름 0.32 m. 자리와 충돌은 cyl과 같다
  pail(matKey, center, seed, { collide = true, rotX = 0, rotZ = 0 } = {}) {
    const R = (k) => hash(seed, k, 433), H = 0.36, y0 = -H / 2;
    const prof = [[0.001, 0], [0.122, 0], [0.13, 0.008], [0.147, 0.32], [0.153, 0.326], [0.162, 0.33], [0.163, 0.358], [0.155, 0.36], [0.147, 0.352], [0.141, 0.33], [0.123, 0.016], [0.001, 0.016]]
      .map(([r, y]) => new THREE.Vector2(r, y + y0));
    const g = new THREE.LatheGeometry(prof, 18);
    // 찌그러짐: 통 벽이 한두 군데 안으로 눌려 있다(테두리는 덜 눌린다)
    const dents = [0, 1].slice(0, 1 + (R(0) < 0.5 ? 1 : 0)).map((i) => [R(1 + i) * 6.283, y0 + 0.08 + R(3 + i) * 0.2, 0.015 + R(5 + i) * 0.03]);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), rr = Math.hypot(x, z); if (rr < 0.01) continue;
      const a = Math.atan2(z, x); let d = 0;
      for (const [a0, yc, amt] of dents) { let da = Math.abs(a - a0); da = Math.min(da, 6.283 - da); d += amt * Math.exp(-(da * da) / 0.12 - ((y - yc) * (y - yc)) / 0.006) * (y > y0 + 0.33 ? 0.3 : 1); }
      const k = Math.max(0.6, 1 - d / rr); p.setXYZ(i, x * k, y, z * k);
    }
    g.computeVertexNormals();
    // 손잡이: 테두리 귀에 걸린 철사 고리. 한쪽으로 넘어가 있다
    const hd = new THREE.TorusGeometry(0.158, 0.0035, 4, 14, Math.PI);
    hd.rotateY(Math.PI / 2); hd.rotateZ((0.3 + R(8) * 1.0) * (R(9) < 0.5 ? 1 : -1));   // 두 귀를 잇는 축(z)으로 넘어간다 hd.translate(0, y0 + 0.345, 0);
    const m = mergeGeometries([g.toNonIndexed(), hd.toNonIndexed()]);
    const ry = R(10) * 6.283;
    const cm = new THREE.Matrix4().compose(new THREE.Vector3(...center), new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, ry, rotZ)), new THREE.Vector3(1, 1, 1));
    m.applyMatrix4(cm);
    this.add(matKey, m);
    this.occ.push({ m: cm, h: [0.15 * 0.85, H / 2, 0.15 * 0.85] });
    if (collide) { const bb = new THREE.Box3().setFromBufferAttribute(m.attributes.position); this.boxes.push({ min: bb.min.toArray(), max: bb.max.toArray(), mat: 'plastic', rot: true }); }
  }

  // z 방향에 수직인 벽(x로 뻗음). openings: {c, w, b, t}
  wallZ(z0, z1, x0, x1, y0, y1, openings, matKey, frameMat = 'metalDark') {
    const ops = [...openings].sort((a, b) => a.c - b.c);
    this.crackSite(2, z0, z1, x0, x1, y0, y1, ops, matKey, frameMat);
    this.passage(2, (z0 + z1) / 2, y0, ops);
    // 회벽은 개구부에 닿은 끝이 어디인지 형상 도구에 알려 준다(그 끝의 윤곽이 떨어져 나간다)
    // 회벽은 개구부에 닿은 끝이 어디인지 형상 도구에 알려 준다(그 끝이 파손된다). 바깥 블록 벽에도 넣어 봤지만 미장 무늬에 묻혀 보이지 않고 삼각형만 23만 개 늘었다
    const er = (zone) => { if (matKey === 'plaster') { const sp = this.specs[this.specs.length - 1]; (sp.erode = sp.erode || []).push(zone); } };
    let x = x0, prev = null;
    for (const o of ops) {
      const ox0 = o.c - o.w / 2, ox1 = o.c + o.w / 2, fr = !!(frameMat && !o.noFrame);
      if (ox0 > x) { this.box(matKey, [x, y0, z0], [ox0, y1, z1], { tile: 3, mat: 'concrete' }); er({ ax: 0, side: 1, along: 1, lo: o.b, hi: o.t, fr, oc: o.c }); if (prev) er({ ax: 0, side: -1, along: 1, lo: prev.b, hi: prev.t, fr: prev.fr, oc: prev.c }); }
      if (o.b > y0) { this.box(matKey, [ox0, y0, z0], [ox1, o.b, z1], { tile: 3, mat: 'concrete' }); er({ ax: 1, side: 1, along: 0, lo: ox0, hi: ox1, fr, oc: o.c }); }
      if (o.t < y1) { this.box(matKey, [ox0, o.t, z0], [ox1, y1, z1], { tile: 3, mat: 'concrete' }); er({ ax: 1, side: -1, along: 0, lo: ox0, hi: ox1, fr, oc: o.c }); }
      if (frameMat && !o.noFrame) {
        const f = 0.07, pr = 0.025;
        this.box(frameMat, [ox0 - 0.02, o.b, z0 - pr], [ox0 + f - 0.02, o.t + 0.02, z1 + pr], { collide: false });
        this.box(frameMat, [ox1 - f + 0.02, o.b, z0 - pr], [ox1 + 0.02, o.t + 0.02, z1 + pr], { collide: false });
        this.box(frameMat, [ox0 - 0.02, o.t - f + 0.02, z0 - pr], [ox1 + 0.02, o.t + 0.02, z1 + pr], { collide: false });
        if (o.b > y0 + 0.2) this.box(frameMat, [ox0 - 0.03, o.b - 0.03, z0 - 0.06], [ox1 + 0.03, o.b + 0.01, z1 + 0.06], { collide: false });
      }
      x = Math.max(x, ox1); prev = { b: o.b, t: o.t, fr, c: o.c };
    }
    if (x1 > x) { this.box(matKey, [x, y0, z0], [x1, y1, z1], { tile: 3, mat: 'concrete' }); if (prev) er({ ax: 0, side: -1, along: 1, lo: prev.b, hi: prev.t, fr: prev.fr, oc: prev.c }); }
    if (matKey === 'plaster' && Math.abs(y0 - FL) < 0.01) {
      let xs = x0;
      for (const o of ops) { const a = o.c - o.w / 2; if (a > xs + 0.05) this.skirtZ(z0, z1, xs, a); xs = Math.max(xs, o.c + o.w / 2); }
      if (x1 > xs + 0.05) this.skirtZ(z0, z1, xs, x1);
    }
  }
  // 개구부 모서리의 균열 자리(규칙성과 반듯함, 2026-11-26): 벽 두께 축(th), 두 면의 자리(lo, hi), 벽을 따른 범위(a0, a1), 높이 범위, 개구부들.
  // 실제 벽의 균열은 문과 창의 모서리에서 비스듬히 뻗는다(하중이 모서리에 몰린다). 데칼은 finish의 crackDecals가 만든다
  crackSite(th, lo, hi, a0, a1, y0, y1, ops, matKey, frameMat) {
    if ((matKey !== 'plaster' && matKey !== 'block') || !ops.length) return;
    (this.crackSites ||= []).push({ th, lo, hi, a0, a1, y0, y1, key: matKey, ops: ops.map((o) => ({ c: o.c, w: o.w, b: o.b, t: o.t, fr: !!(frameMat && !o.noFrame) })) });
  }
  // 통로(2026-11-29 레벨 표면의 낡음): 사람이 드나드는 개구부(문, 턱 높이 1.7 m 이하이고 높이 0.6 m 넘는 창)의 벽 두께 가운데 선분.
  // 놓는 도구는 이 앞뒤에 부딪히는 것을 두지 않는다(창 아래 밑동에 놓인 블록에 서서 넘던 몸이 걸려 튕겼다, check 파쿠르 (f))
  passage(th, m, y0, ops) {
    for (const o of ops) if (o.b - y0 <= 1.7 && o.t - o.b >= 0.6) (this.passSegs ||= []).push(th === 0 ? [m, o.c - o.w / 2, m, o.c + o.w / 2] : [o.c - o.w / 2, m, o.c + o.w / 2, m]);
  }
  skirtZ(z0, z1, xa, xb) { this.box('skirt', [xa, FL, z0 - 0.014], [xb, FL + 0.1, z0], { collide: false, tile: 1 }); this.box('skirt', [xa, FL, z1], [xb, FL + 0.1, z1 + 0.014], { collide: false, tile: 1 }); }
  skirtX(x0, x1, za, zb) { this.box('skirt', [x0 - 0.014, FL, za], [x0, FL + 0.1, zb], { collide: false, tile: 1 }); this.box('skirt', [x1, FL, za], [x1 + 0.014, FL + 0.1, zb], { collide: false, tile: 1 }); }
  // x 방향에 수직인 벽(z로 뻗음)
  wallX(x0, x1, z0, z1, y0, y1, openings, matKey, frameMat = 'metalDark') {
    const ops = [...openings].sort((a, b) => a.c - b.c);
    this.crackSite(0, x0, x1, z0, z1, y0, y1, ops, matKey, frameMat);
    this.passage(0, (x0 + x1) / 2, y0, ops);
    // 회벽은 개구부에 닿은 끝이 어디인지 형상 도구에 알려 준다(그 끝이 파손된다). 바깥 블록 벽에도 넣어 봤지만 미장 무늬에 묻혀 보이지 않고 삼각형만 23만 개 늘었다
    const er = (zone) => { if (matKey === 'plaster') { const sp = this.specs[this.specs.length - 1]; (sp.erode = sp.erode || []).push(zone); } };
    let z = z0, prev = null;
    for (const o of ops) {
      const oz0 = o.c - o.w / 2, oz1 = o.c + o.w / 2, fr = !!(frameMat && !o.noFrame);
      if (oz0 > z) { this.box(matKey, [x0, y0, z], [x1, y1, oz0], { tile: 3, mat: 'concrete' }); er({ ax: 2, side: 1, along: 1, lo: o.b, hi: o.t, fr, oc: o.c }); if (prev) er({ ax: 2, side: -1, along: 1, lo: prev.b, hi: prev.t, fr: prev.fr, oc: prev.c }); }
      if (o.b > y0) { this.box(matKey, [x0, y0, oz0], [x1, o.b, oz1], { tile: 3, mat: 'concrete' }); er({ ax: 1, side: 1, along: 2, lo: oz0, hi: oz1, fr, oc: o.c }); }
      if (o.t < y1) { this.box(matKey, [x0, o.t, oz0], [x1, y1, oz1], { tile: 3, mat: 'concrete' }); er({ ax: 1, side: -1, along: 2, lo: oz0, hi: oz1, fr, oc: o.c }); }
      if (frameMat && !o.noFrame) {
        const f = 0.07, pr = 0.025;
        this.box(frameMat, [x0 - pr, o.b, oz0 - 0.02], [x1 + pr, o.t + 0.02, oz0 + f - 0.02], { collide: false });
        this.box(frameMat, [x0 - pr, o.b, oz1 - f + 0.02], [x1 + pr, o.t + 0.02, oz1 + 0.02], { collide: false });
        this.box(frameMat, [x0 - pr, o.t - f + 0.02, oz0 - 0.02], [x1 + pr, o.t + 0.02, oz1 + 0.02], { collide: false });
        if (o.b > y0 + 0.2) this.box(frameMat, [x0 - 0.06, o.b - 0.03, oz0 - 0.03], [x1 + 0.06, o.b + 0.01, oz1 + 0.03], { collide: false });
      }
      z = Math.max(z, oz1); prev = { b: o.b, t: o.t, fr, c: o.c };
    }
    if (z1 > z) { this.box(matKey, [x0, y0, z], [x1, y1, z1], { tile: 3, mat: 'concrete' }); if (prev) er({ ax: 2, side: -1, along: 1, lo: prev.b, hi: prev.t, fr: prev.fr, oc: prev.c }); }
    if (matKey === 'plaster' && Math.abs(y0 - FL) < 0.01) {
      let zs = z0;
      for (const o of ops) { const a = o.c - o.w / 2; if (a > zs + 0.05) this.skirtX(x0, x1, zs, a); zs = Math.max(zs, o.c + o.w / 2); }
      if (z1 > zs + 0.05) this.skirtX(x0, x1, zs, z1);
    }
  }
  // 바깥(블록)·안(회반죽) 두 겹 외벽
  extWallZ(zOut, dir, x0, x1, y1, ops) {
    // dir: 바깥쪽이 +z면 +1
    const t = 0.15;
    (this.extOps ||= []).push(...ops.map(o => ({ ax: 'z', at: zOut, dir, c: o.c, w: o.w, b: o.b })));   // 바깥에서 잎이 들어오는 자리
    const zo0 = dir > 0 ? zOut - t : zOut, zo1 = dir > 0 ? zOut : zOut + t;
    const zi0 = dir > 0 ? zOut - 2 * t : zOut + t, zi1 = dir > 0 ? zOut - t : zOut + 2 * t;
    this.wallZ(zo0, zo1, x0, x1, 0, y1, ops, 'block');
    this.wallZ(zi0, zi1, x0, x1, FL, Math.min(y1, ops.ceil ?? y1), ops.map(o => ({ ...o, b: Math.max(o.b, FL), noFrame: true })), 'plaster', null);
  }
  extWallX(xOut, dir, z0, z1, y1, ops, yIn1) {
    const t = 0.15;
    (this.extOps ||= []).push(...ops.map(o => ({ ax: 'x', at: xOut, dir, c: o.c, w: o.w, b: o.b })));
    const xo0 = dir > 0 ? xOut - t : xOut, xo1 = dir > 0 ? xOut : xOut + t;
    const xi0 = dir > 0 ? xOut - 2 * t : xOut + t, xi1 = dir > 0 ? xOut - t : xOut + 2 * t;
    this.wallX(xo0, xo1, z0, z1, 0, y1, ops, 'block');
    this.wallX(xi0, xi1, z0, z1, FL, yIn1 ?? y1, ops.map(o => ({ ...o, b: Math.max(o.b, FL), noFrame: true })), 'plaster', null);
  }
  fluorescent(x, z, y, { dead = false, flicker = false, along = 'x', color = 0xe4ecff, intensity = 13 } = {}) {
    const L = 1.25;
    const sx = along === 'x' ? L : 0.22, sz = along === 'x' ? 0.22 : L;
    this.box('metalGalv', [x - sx / 2, y - 0.07, z - sz / 2], [x + sx / 2, y, z + sz / 2], { collide: false });
    const tube = new THREE.Mesh(new THREE.BoxGeometry(along === 'x' ? L * 0.94 : 0.05, 0.035, along === 'x' ? 0.05 : L * 0.94), dead ? this.mats.tubeDead : this.mats.tube);
    tube.position.set(x, y - 0.085, z);
    this.group.add(tube);
    const tube2 = tube.clone(); tube2.position.x += along === 'x' ? 0 : 0.07; tube2.position.z += along === 'x' ? 0.07 : 0; tube2.position.x -= along === 'x' ? 0 : 0.035; tube2.position.z -= along === 'x' ? 0.035 : 0; this.group.add(tube2);
    if (!dead) {
      const light = new THREE.PointLight(color, intensity, 9.5, 1.6);
      light.position.set(x, y - 0.25, z);
      this.group.add(light);
      this.lights.push(light);
      this.fixtures.push({ light, tube, tube2, base: intensity, flicker, phase: this.rng() * 100, along, chan: this.fixtures.length });
    }
  }

  build() {
    const r = this.rng;
    const W = (x0, z0, x1, z1) => ({ x0, z0, x1, z1 });

    // ===== 지면 =====
    this.box('gravel', [-24, -0.5, -20], [24, 0, 30], { tile: 3, mat: 'gravel' });
    this.box('asphalt', [-5, -0.5, 0], [5, 0.02, 30.5], { tile: 5, mat: 'asphalt' });
    this.box('asphalt', [-14, -0.5, 0], [14, 0.02, 7], { tile: 5, mat: 'asphalt' });
    // 담장 밖
    this.box('grass', [-140, -0.6, -140], [140, -0.05, -20], { tile: 3, collide: false });
    this.box('grass', [-140, -0.6, 30.5], [140, -0.05, 140], { tile: 3, collide: false });
    this.box('grass', [-140, -0.6, -20], [-24, -0.05, 30.5], { tile: 3, collide: false });
    this.box('grass', [24, -0.6, -20], [140, -0.05, 30.5], { tile: 3, collide: false });
    this.box('asphalt', [-140, -0.55, 33], [140, -0.04, 41], { tile: 5, collide: false });

    // ===== 건물 바닥, 천장, 지붕 =====
    this.collider([-12, -0.5, -16], [12, FL, 0], 'concrete');
    this.box('concrete', [-12, 0, -16], [-3, FL, 0], { collide: false, tile: 3 });
    this.box('linoleum', [-3, 0, -5], [4, FL, 0], { collide: false, tile: 2.4 });
    this.box('concrete', [4, 0, -5], [12, FL, 0], { collide: false, tile: 3 });
    this.box('concrete', [-3, 0, -16], [12, FL, -5], { collide: false, tile: 3 });
    this.box('ceiling', [-12, CA, -6.6], [12, CA + 0.4, 0], { tile: 2.4, mat: 'concrete' });
    this.box('ceiling', [4.5, CA, -16], [12, CA + 0.4, -6.6], { tile: 2.4, mat: 'concrete' });
    this.box('roofMetal', [-12, CH, -16], [4.5, CH + 0.4, -6.6], { tile: 2.4, mat: 'metal' });
    // 홀 철골 보와 배관
    for (let z = -15; z <= -7; z += 2.7) this.box('metalDark', [-12, CH - 0.35, z - 0.08], [4.5, CH, z + 0.08], { collide: false });
    this.box('metalGalv', [-11.6, CH - 0.7, -15.4], [4.2, CH - 0.6, -15.3], { collide: false });
    this.cyl('metalGalv', [-4, CA - 0.18, -5.8], 0.06, 24, { collide: false, rotZ: Math.PI / 2 });
    this.cyl('metalDark', [-4, CA - 0.12, -6.2], 0.03, 24, { collide: false, rotZ: Math.PI / 2 });

    // ===== 외벽 =====
    const win = (c, w = 1.4, b = FL + 0.9, t = FL + 2.1) => ({ c, w, b, t });
    const door = (c, w = 1.0) => ({ c, w, b: FL, t: DOOR_H });
    // 정면 (z=0, 바깥 +z)
    this.extWallZ(0, 1, -12, 12, 3.9, [win(-10.5), door(-7.5), win(-4.6), win(-1.2), win(2.2), { c: 8, w: 3.0, b: FL, t: FL + 2.5 }]);
    // 뒷면 (z=-16, 바깥 -z)
    this.extWallZ(-16, -1, -12, 12, CH + 0.4, [win(-9, 1.8, FL + 2.6, FL + 3.8), win(-5, 1.8, FL + 2.6, FL + 3.8), win(-1, 1.8, FL + 2.6, FL + 3.8), win(8, 1.2, FL + 1.6, FL + 2.4)]);
    // 서쪽 (x=-12, 바깥 -x)
    this.extWallX(-12, -1, -6.6, 0, 3.9, [win(-2.5)]);
    this.extWallX(-12, -1, -16, -6.6, CH + 0.4, [win(-9.5, 1.8, FL + 1.0, FL + 2.4), win(-13, 1.8, FL + 1.0, FL + 2.4)]);
    // 동쪽 (x=12, 바깥 +x)
    this.extWallX(12, 1, -16, 0, 3.9, [win(-2.5), door(-5.8), win(-12, 1.2, FL + 1.0, FL + 2.0)]);
    // 홀 위쪽(로커룸 지붕 위로 드러난 벽)
    this.box('block', [4.5, CA + 0.4, -16], [4.65, CH + 0.4, -6.6], { tile: 2, mat: 'concrete' });
    this.box('block', [-12, CA + 0.4, -6.75], [4.65, CH + 0.4, -6.6], { tile: 2, mat: 'concrete' });

    // ===== 내벽 =====
    const it = 0.075;
    this.wallX(-3 - it, -3 + it, -5, 0, FL, CA, [door(-3.6, 0.9)], 'plaster');
    this.wallX(4 - it, 4 + it, -5, 0, FL, CA, [], 'plaster');
    this.wallZ(-5 - it, -5 + it, -12, 12, FL, CA, [door(-9, 1.6), door(0.5, 0.9), door(8, 0.9)], 'plaster');
    this.wallZ(-6.6 - it, -6.6 + it, -12, 4.5, FL, CH, [door(-8, 1.8), door(0, 0.9)], 'plaster');
    this.wallZ(-6.6 - it, -6.6 + it, 4.5, 12, FL, CA, [door(8, 0.9)], 'plaster');
    this.wallX(4.5 - it, 4.5 + it, -16, -6.6, FL, CH, [door(-11, 0.9)], 'plaster');

    // 문짝 (열려서 벽에 붙어 있음)
    const leaf = (x, z, along, len, sign) => {
      if (along === 'x') this.box('doorPaint', [x, FL + 0.01, z], [x + len * sign, FL + 2.02, z + 0.045 * (sign)], { tile: 2, mat: 'wood' });
      else this.box('doorPaint', [x, FL + 0.01, z], [x + 0.045 * sign, FL + 2.02, z + len * sign], { tile: 2, mat: 'wood' });
    };
    // 정문: 경첩 x=-8, 안쪽으로 90° 열려 정면 벽 안쪽에 붙음
    this.box('doorPaint', [-8.98, FL + 0.01, -0.36], [-8.0, FL + 2.02, -0.31], { tile: 2, mat: 'wood' });
    this.box('doorPaint', [0.95, FL + 0.01, -4.92], [1.0, FL + 2.02, -4.0], { tile: 2, mat: 'wood' });
    this.box('doorPaint', [8.45, FL + 0.01, -6.53], [8.5, FL + 2.02, -5.62], { tile: 2, mat: 'wood' });
    this.box('doorPaint', [11.55, FL + 0.01, -6.3], [11.6, FL + 2.02, -7.2], { tile: 2, mat: 'wood', collide: false });
    // 셔터: 반쯤 올라간 롤러 셔터
    this.box('roofMetal', [6.5, FL + 2.0, 0.0], [9.5, FL + 2.5, 0.08], { tile: 2.4, mat: 'metal' });
    this.cyl('metalDark', [8, FL + 2.75, 0.18], 0.22, 3.2, { rotZ: Math.PI / 2, mat: 'metal' });

    // ===== 정문 계단과 하역장 =====
    this.box('concrete', [-8.8, 0, 0], [-6.2, FL, 1.3], { tile: 2, mat: 'concrete' });
    for (let i = 0; i < 3; i++) this.box('concrete', [-8.8, 0, 1.3 + i * 0.3], [-6.2, FL - 0.175 * (i + 1), 1.6 + i * 0.3], { tile: 2, mat: 'concrete' });
    // 난간
    this.cyl('metalGalv', [-8.75, 1.15, 1.6], 0.025, 1.5, { rotX: 0.55, collide: false });
    this.cyl('metalGalv', [-8.75, 0.55, 2.2], 0.025, 1.0, { collide: false });
    this.cyl('metalGalv', [-8.75, FL + 0.5, 0.1], 0.025, 1.0, { collide: false });
    // 하역장 (강판)
    this.box('steelGrate', [5, 0, 0], [11, FL, 3.2], { tile: 1.2, mat: 'metal' });
    this.box('rubber', [5.5, 0.15, 3.2], [6.2, 0.6, 3.32], { collide: false });
    this.box('rubber', [9.8, 0.15, 3.2], [10.5, 0.6, 3.32], { collide: false });
    for (let i = 0; i < 4; i++) this.box('steelGrate', [5 - 0.28 * (4 - i), 0, 1.0], [5 - 0.28 * (3 - i), 0.175 * (i + 1), 2.6], { tile: 1, mat: 'metal' });

    // ===== 마당 소품 =====
    // 컨테이너 (6.06 × 2.44 × 2.59)
    this.container([-16, 0, 6], 0, 'contBlue');
    this.container([-17.5, 0, 14], 0.06, 'contRust');
    this.container([16.5, 0, 15], Math.PI / 2 + 0.03, 'contBlue');
    this.container([-17.5, 2.59, 14.2], 0.02, 'contBlue', false);
    // 콘크리트 방호벽
    for (const [x, z, a] of [[-3, 12, 0.1], [2.5, 12.5, -0.05], [9, 9, 1.4], [-9, 16, 0.3], [6.5, 20, 0.0], [-20, -8, 1.57]]) this.jersey(x, z, a);
    // 팔레트 더미
    for (const [x, z, n, a] of [[-10, 9, 5, 0.2], [12, 6, 3, -0.3], [-14, -1.2, 7, 0.0], [10, 22, 4, 0.5], [18, -10, 6, 0.1], [3, -18, 4, 1.2]]) this.palletStack(x, 0, z, n, a);
    // 드럼통, 타이어, 콘, 쓰레기봉투
    for (const [x, z, c] of [[13, 4.2, 'drumBlue'], [13.7, 4.6, 'drumRed'], [13.3, 5.0, 'drumBlue'], [-13.6, -14, 'drumRed'], [-13.2, -14.8, 'drumRed'], [18.5, -3, 'drumBlue']]) this.cyl(c, [x, 0.45, z], 0.29, 0.9, { mat: 'metal' });
    for (const [x, z] of [[-6, 22], [-6.4, 22.3], [15, -16]]) this.tire(x, 0.11, z, r() * 3);
    for (const [x, z] of [[-4.6, 25], [4.6, 25], [-4.6, 6.5], [1, 7.5]]) this.cyl('cone', [x, 0.36, z], 0.03, 0.7, { r2: 0.03, mat: 'plastic', collide: false }), this.cyl('cone', [x, 0.36, z], 0.17, 0.7, { r2: 0.02, mat: 'plastic' });
    for (const [x, z, s] of [[-11.5, 1.2, 0.4], [-11.0, 1.6, 0.33], [11.5, -0.6 + 4.3, 0.36]]) this.trashBag(x, z, s);
    // 가로등 기둥
    for (const [x, z] of [[-8, 18], [8, 4]]) { this.cyl('metalGalv', [x, 3.5, z], 0.08, 7, { mat: 'metal', r2: 0.06 }); this.box('metalDark', [x - 0.15, 6.9, z - 0.6], [x + 0.15, 7.05, z + 0.1], { collide: false }); }
    // 전신주와 전선(담장 밖)
    for (let i = 0; i < 6; i++) { const x = -60 + i * 25; this.cyl('pallet', [x, 4.5, 35], 0.14, 9, { collide: false, r2: 0.12 }); this.box('pallet', [x - 0.9, 8.3, 34.95], [x + 0.9, 8.42, 35.05], { collide: false }); }
    for (let i = 0; i < 5; i++) { const x = -47.5 + i * 25; for (const dx of [-0.8, 0, 0.8]) this.cyl('rubber', [x, 8.2, 35], 0.012, 25, { rotZ: Math.PI / 2, collide: false, seg: 4 }); }

    // 담장 (2.4 m 철망) + 기둥
    this.fence(-24, -20, 24, -20); this.fence(-24, -20, -24, 30); this.fence(24, -20, 24, 30);
    this.fence(-24, 30, -5, 30); this.fence(5, 30, 24, 30); this.fence(-5, 30.3, 5, 30.3);

    // 담장 밖 배경: 낮은 공장 건물, 나무 줄
    const bg = [[-60, -55, 30, 9, 20], [-20, -48, 26, 12, 14], [25, -52, 34, 8, 18], [65, -30, 20, 14, 40], [-70, 0, 18, 7, 50], [62, 20, 22, 10, 26], [-40, 70, 40, 11, 14], [30, 75, 30, 8, 16]];
    // 건물 도구(backdrop.js): 양식마다 벽 재질, 창 줄, 지붕선이 다르다
    const BD = new BackdropTool(this, 31337), styles = ['shed', 'office', 'factory', 'office', 'shed', 'block', 'shed', 'block'];
    bg.forEach(([x, z, w, h, d], i) => BD.building({ x, z, w, d, h, style: styles[i] }));
    BD.chimney(80, -8, 24);
    BD.wallRun(-62, 50, -26, 50, 2.3); BD.wallRun(44, -40, 44, 8, 2.2); BD.wallRun(-45, -36, 5, -36, 2.4);
    this.plantTrees(bg);

    // ===== 실내 =====
    // 형광등
    this.fluorescent(-7.5, -2.5, CA, { flicker: false });
    this.fluorescent(0.5, -2.5, CA, {});
    this.fluorescent(8, -2.0, CA, { flicker: true });
    this.fluorescent(-8, -5.8, CA, { along: 'x' });
    this.fluorescent(1, -5.8, CA, { dead: true });
    this.fluorescent(8, -5.8, CA, {});
    this.fluorescent(-6, -10, CH - 0.4, { intensity: 22 });
    this.fluorescent(0, -13.5, CH - 0.4, { intensity: 22 });
    this.fluorescent(-8, -14, CH - 0.4, { dead: true });
    this.fluorescent(8, -11, CA, { flicker: true });

    // 로비: 접수대, 의자, 게시판, 소화기
    this.box('deskTop', [-6.4, FL, -2.2], [-4.2, FL + 1.05, -1.6], { tile: 2, mat: 'wood', cover: true });
    this.box('deskTop', [-6.4, FL, -3.6], [-5.8, FL + 1.05, -2.2], { tile: 2, mat: 'wood', cover: true });
    this.chair(-11, -4.2, 0.4); this.chair(-10.3, -4.3, 0.1); this.chair(-5.2, -3.0, 2.8);
    this.box('cardboard', [-11.7, FL, -1.0], [-11.1, FL + 0.45, -0.4], { tile: 0.6, mat: 'cardboard' });
    this.box('cardboard', [-11.65, FL + 0.45, -0.95], [-11.15, FL + 0.8, -0.5], { tile: 0.6, mat: 'cardboard' });
    this.box('drumRed', [-3.25, FL + 0.5, -1.0], [-3.1, FL + 1.0, -0.85], { collide: false });
    this.box('plywood', [-11.84, FL + 1.1, -4.3], [-11.82, FL + 2.0, -3.0], { collide: false, tile: 2 });
    this.collider([-11.86, FL + 0.9, -4.3], [-11.8, FL + 2.1, -3.0], 'wood');   // 합판으로 막은 창은 지나갈 수 없다(파쿠르, 2026-11-14)
    // 사무실: 책상 두 개, 캐비닛, 종이
    this.desk(-1.4, -1.6, 0); this.desk(2.4, -3.2, Math.PI / 2 + 0.1);
    this.box('metalGalv', [3.3, FL, -4.85], [3.85, FL + 1.32, -4.25], { tile: 1, mat: 'metal', cover: true });
    this.box('metalGalv', [2.7, FL, -4.85], [3.25, FL + 1.32, -4.25], { tile: 1, mat: 'metal', cover: true });
    this.chair(-1.2, -2.5, 3.4); this.chair(1.6, -2.8, 1.3);
    for (let i = 0; i < 9; i++) this.paper(-2 + r() * 5.5, -0.8 - r() * 3.8, r() * 6);
    // 창고: 선반과 상자
    for (const z of [-4.3, -1.2]) this.shelf(6.2, z, 3.2);
    this.shelf(11.3, -2.6, 2.6, true);
    this.palletStack(9.5, FL, -3.8, 2, 0.1);
    for (const [x, z, c] of [[10.6, -0.9, 'drumBlue'], [11.2, -1.3, 'drumBlue']]) this.cyl(c, [x, FL + 0.45, z], 0.29, 0.9, { mat: 'metal' });
    // 복도: 사물함 몇 개, 쓰러진 의자
    this.box('locker', [-3, FL, -6.45], [-1.8, FL + 1.85, -6.0], { tile: 0.6, mat: 'metal' });
    this.box('cardboard', [5, FL, -6.5], [5.6, FL + 0.4, -6.0], { tile: 0.6, mat: 'cardboard' });
    // 홀: 기둥, 합판 훈련벽, 팔레트·나무상자 엄폐물, 드럼통
    for (const x of [-8, -4, 0]) for (const z of [-9.8, -12.9]) this.box('concrete', [x - 0.2, FL, z - 0.2], [x + 0.2, CH, z + 0.2], { tile: 2, mat: 'concrete' });
    this.box('plywood', [-10.8, FL, -11.0], [-8.4, FL + 2.4, -10.95], { tile: 2.44, mat: 'wood', cover: true });
    this.box('plywoodB', [-6.5, FL, -14.6], [-6.45, FL + 2.4, -12.2], { tile: 2.44, mat: 'wood', cover: true });
    this.box('plywood', [-3.0, FL, -8.6], [-0.6, FL + 2.4, -8.55], { tile: 2.44, mat: 'wood', cover: true });
    this.box('plywoodC', [1.2, FL, -13.0], [3.6, FL + 2.4, -12.95], { tile: 2.44, mat: 'wood', cover: true });
    this.box('metalDark', [-10.8, FL, -11.1], [-10.7, FL + 2.4, -10.85], { collide: false });
    this.palletStack(-2.4, FL, -11.5, 6, 0.3);
    this.palletStack(2.6, FL, -9.6, 4, -0.2);
    this.crate(-9.5, -14.6, 1.0, 0.1); this.crate(-9.3, -13.4, 0.8, -0.3); this.crate(-0.5, -15.0, 1.1, 0.05);
    this.crate(-5.2, -8.0, 0.9, 0.4);
    for (const [x, z, c] of [[3.7, -15.3, 'drumRed'], [3.1, -15.4, 'drumBlue'], [-11.3, -7.4, 'drumBlue']]) this.cyl(c, [x, FL + 0.45, z], 0.29, 0.9, { mat: 'metal' });
    this.tire(-4.0, FL + 0.11, -14.5, 0.5); this.tire(-3.9, FL + 0.33, -14.45, 1.4);
    // 로커룸: 사물함 줄, 벤치
    for (let i = 0; i < 8; i++) this.box('locker', [11.4, FL, -15.6 + i * 0.6], [11.85, FL + 1.85, -15.02 + i * 0.6], { tile: 0.6, mat: 'metal', cover: true });
    for (let i = 0; i < 5; i++) this.box('locker', [4.65, FL, -10.0 + i * 0.6], [5.1, FL + 1.85, -9.42 + i * 0.6], { tile: 0.6, mat: 'metal' });
    this.box('pallet', [7.4, FL + 0.42, -14.5], [7.75, FL + 0.47, -11.5], { tile: 2, mat: 'wood' });
    this.box('metalDark', [7.45, FL, -14.3], [7.7, FL + 0.42, -14.2], { collide: false });
    this.box('metalDark', [7.45, FL, -11.8], [7.7, FL + 0.42, -11.7], { collide: false });
    this.box('locker', [8.6, FL, -8.1], [9.2, FL + 1.85, -7.6], { tile: 0.6, mat: 'metal', cover: true }, 0);

    // 바닥 얼룩·물웅덩이
    for (const [x, z, s] of [[-2, 3, 2.4], [3.5, 10, 3.2], [-1, 18, 2.2], [8, 26, 2.8], [-12, 3.5, 2.0], [14, 8, 2.6], [-3.5, 15.5, 1.6]]) this.puddle(x, 0.022, z, s);
    for (const [x, z, s] of [[-6, -12, 3], [2, -10.5, 2.4], [8.5, -2.5, 2]]) this.puddle(x, FL + 0.003, z, s, true);
    for (let i = 0; i < 26; i++) {
      const inside = i < 16;
      const x = inside ? -11 + r() * 22 : -20 + r() * 40, z = inside ? -15.5 + r() * 15 : r() * 26;
      this.stain(x, (inside ? FL : 0.021) + 0.002 + i * 0.0001, z, 0.8 + r() * 2.2, r() * 6);
    }
  }

  container([x, y, z], rot, mat, collide = true) {
    const W = 6.06, H = 2.59, D = 2.44;
    this.obox(mat, [x, y + H / 2, z], [D, H, W], rot, { tile: 2.44, collide, mat: 'metal' });
    // 모서리 기둥
    const c = Math.cos(rot), s = Math.sin(rot);
    for (const [dx, dz] of [[-D / 2, -W / 2], [D / 2, -W / 2], [-D / 2, W / 2], [D / 2, W / 2]]) {
      const px = x + dx * c + dz * s, pz = z - dx * s + dz * c;
      this.obox('metalDark', [px, y + H / 2, pz], [0.16, H + 0.02, 0.16], rot, { collide: false });
    }
  }
  jersey(x, z, a) {
    this.obox('jersey', [x, 0.2, z], [0.6, 0.4, 3.0], a, { tile: 2, mat: 'concrete' });
    this.obox('jersey', [x, 0.6, z], [0.3, 0.4, 3.0], a, { tile: 2, mat: 'concrete' });
    this.obox('jersey', [x, 0.86, z], [0.2, 0.12, 3.0], a, { tile: 2, collide: false });
  }
  palletStack(x, y, z, n, a) {
    for (let i = 0; i < n; i++) {
      const jx = (this.rng() - 0.5) * 0.12, jz = (this.rng() - 0.5) * 0.12, ja = (this.rng() - 0.5) * 0.12;
      const yy = y + i * 0.144;
      // 위판 7장, 받침 3줄
      for (let k = -3; k <= 3; k++) {
        const ox = Math.sin(a + ja) * k * 0.165, oz = Math.cos(a + ja) * k * 0.165;
        this.obox('pallet', [x + jx + ox, yy + 0.133, z + jz + oz], [1.2, 0.022, 0.1], a + ja, { tile: 1.2, collide: false });
      }
      for (const k of [-1, 0, 1]) {
        const ox = Math.cos(a + ja) * k * 0.52, oz = -Math.sin(a + ja) * k * 0.52;
        this.obox('pallet', [x + jx + ox, yy + 0.06, z + jz + oz], [0.1, 0.1, 1.0], a + ja, { tile: 1.2, collide: false });
      }
    }
    const h = n * 0.144;
    this.obox('pallet', [x, y + h / 2, z], [1.2, h, 1.0], a, { tile: 1.2, mat: 'wood' });
    this.specs.pop(); // 충돌용 상자만 남기고 겉면은 판재로
    this.boxes[this.boxes.length - 1].cover = h > 0.8;
  }
  crate(x, z, s, a) { this.obox(['plywood', 'plywoodB', 'plywoodC'][Math.floor(this.rng() * 3)], [x, FL + s / 2, z], [s, s, s], a, { tile: 1.2, mat: 'wood', round: 0.025 }); this.boxes[this.boxes.length - 1].cover = true; }
  tire(x, y, z, a) {
    const g = new THREE.TorusGeometry(0.3, 0.11, 8, 16); g.rotateX(Math.PI / 2); g.rotateY(a); g.translate(x, y, z);
    this.add('rubber', g); this.boxes.push({ min: [x - 0.42, y - 0.11, z - 0.42], max: [x + 0.42, y + 0.11, z + 0.42], mat: 'rubber' });
  }
  trashBag(x, z, s) {
    const g = new THREE.SphereGeometry(s, 9, 7);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const n = 0.8 + this.rng() * 0.35; p.setXYZ(i, p.getX(i) * n, Math.max(p.getY(i) * n * 0.8, -s * 0.35), p.getZ(i) * n); }
    g.computeVertexNormals(); g.translate(x, s * 0.35, z);
    this.add('trash', g);
    this.boxes.push({ min: [x - s, 0, z - s], max: [x + s, s * 1.1, z + s], mat: 'cloth' });
  }
  chair(x, z, a) {
    const y = FL;
    this.obox('fabricChair', [x, y + 0.46, z], [0.46, 0.06, 0.46], a, { tile: 1, collide: false });
    const bx = x + Math.sin(a) * 0.22, bz = z + Math.cos(a) * 0.22;
    this.obox('fabricChair', [bx, y + 0.75, bz], [0.44, 0.5, 0.05], a, { tile: 1, collide: false });
    this.cyl('metalDark', [x, y + 0.22, z], 0.025, 0.44, { collide: false });
    this.obox('metalDark', [x, y + 0.03, z], [0.55, 0.03, 0.06], a, { collide: false });
    this.obox('metalDark', [x, y + 0.03, z], [0.06, 0.03, 0.55], a, { collide: false });
    this.boxes.push({ min: [x - 0.3, y, z - 0.3], max: [x + 0.3, y + 0.95, z + 0.3], mat: 'cloth' });
  }
  desk(x, z, a) {
    const y = FL;
    this.obox('deskTop', [x, y + 0.74, z], [1.4, 0.035, 0.7], a, { tile: 1.4, collide: false });
    const c = Math.cos(a), s = Math.sin(a);
    for (const [dx, dz] of [[-0.66, -0.31], [0.66, -0.31], [-0.66, 0.31], [0.66, 0.31]]) this.cyl('metalDark', [x + dx * c + dz * s, y + 0.37, z - dx * s + dz * c], 0.02, 0.74, { collide: false });
    this.obox('metalGalv', [x + 0.4 * c, y + 0.36, z - 0.4 * s], [0.42, 0.66, 0.6], a, { tile: 1, collide: false });
    this.boxes.push(...[(() => { const bb = new THREE.Box3(); bb.setFromCenterAndSize(new THREE.Vector3(x, y + 0.38, z), new THREE.Vector3(Math.abs(1.4 * c) + Math.abs(0.7 * s), 0.76, Math.abs(1.4 * s) + Math.abs(0.7 * c))); return { min: bb.min.toArray(), max: bb.max.toArray(), mat: 'wood', cover: false }; })()]);
    // 모니터, 서류 더미
    this.obox('rubber', [x - 0.2 * c, y + 0.95, z + 0.2 * s], [0.5, 0.36, 0.05], a + 0.2, { collide: false });
    this.obox('paper', [x + 0.25 * c, y + 0.78, z - 0.1 * s], [0.3, 0.05, 0.22], a + 0.4, { collide: false, tile: 0.3 });
  }
  shelf(x, z, len, alongZ = false) {
    const d = 0.6, y = FL;
    const sx = alongZ ? d : len, sz = alongZ ? len : d;
    for (const h of [0.1, 0.8, 1.5, 2.1]) this.box('metalGalv', [x - sx / 2, y + h, z - sz / 2], [x + sx / 2, y + h + 0.03, z + sz / 2], { collide: false });
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.box('metalDark', [x + dx * sx / 2 - 0.03, y, z + dz * sz / 2 - 0.03], [x + dx * sx / 2 + 0.03, y + 2.2, z + dz * sz / 2 + 0.03], { collide: false });
    this.boxes.push({ min: [x - sx / 2, y, z - sz / 2], max: [x + sx / 2, y + 2.2, z + sz / 2], mat: 'metal', cover: true });
    // 상자들
    for (const h of [0.13, 0.83, 1.53]) {
      let p = -len / 2 + 0.1;
      while (p < len / 2 - 0.5) {
        const w = 0.35 + this.rng() * 0.3, hh = 0.25 + this.rng() * 0.35;
        if (this.rng() < 0.75) {
          const cx = alongZ ? x : x + p + w / 2, cz = alongZ ? z + p + w / 2 : z;
          this.obox(['cardboard', 'cardboardB', 'cardboardC'][Math.floor(this.rng() * 3)], [cx, y + h + hh / 2, cz], [alongZ ? 0.45 : w, hh, alongZ ? w : 0.45], (this.rng() - 0.5) * 0.15, { tile: 0.6, collide: false, round: 0.02 });
        }
        p += w + 0.05;
      }
    }
  }
  paper(x, z, a) { this.obox('paper', [x, FL + 0.002, z], [0.21, 0.001, 0.297], a, { tile: 0.3, collide: false }); }
  // 바닥의 종이: 바람과 발에 밀려 밑동과 구석으로 간다(레벨 표면의 낡음, 2026-11-29). 놓은 자리와 난수는 그대로 두고(뒤의 배치가 바뀌지 않게),
  //  열 장 중 일곱 장을 가장 가까운 밑동 쪽으로 그 거리의 55~100%만큼 민다. 책상 위의 종이와 벽의 게시물은 그대로다
  driftPapers() {
    for (const s of this.specs) {
      if (s.key !== 'paper' || !s.m) continue;
      const e = s.m.elements, x = e[12], z = e[14];
      if (Math.abs(e[13] - FL - 0.002) > 0.003) continue;
      const hx = Math.round(x * 1000), hz = Math.round(z * 1000);
      if (hash(hx, hz, 913) < 0.3) continue;
      const a = this.accAt(x, z), g = this.accDir(x, z);
      const slide = Math.max(0, a.d - 0.16) * (0.55 + 0.45 * hash(hx, hz, 917));
      if (slide <= 0) continue;
      e[12] = x + g[0] * slide; e[14] = z + g[1] * slide;
    }
  }
  puddle(x, y, z, s, inside = false) {
    const g = new THREE.CircleGeometry(1, 40);
    const p = g.attributes.position;
    const ph = [this.rng() * 6, this.rng() * 6, this.rng() * 6];
    for (let i = 1; i < p.count; i++) { const a = Math.atan2(p.getY(i), p.getX(i)); const k = 0.85 + 0.12 * Math.sin(a * 2 + ph[0]) + 0.08 * Math.sin(a * 3 + ph[1]) + 0.05 * Math.sin(a * 5 + ph[2]); p.setXY(i, p.getX(i) * k * s * 0.5, p.getY(i) * k * s * 0.35); }
    g.rotateX(-Math.PI / 2); g.rotateY(this.rng() * 3); g.translate(x, y, z);
    const m = new THREE.Mesh(g, this.mats.puddle); m.renderOrder = 1;
    this.group.add(m);
    this.puddles.push({ x, z, r: s * 0.35, inside });
  }
  stain(x, y, z, s, a) {
    const g = new THREE.PlaneGeometry(s, s * (0.6 + this.rng() * 0.6)); g.rotateX(-Math.PI / 2); g.rotateY(a); g.translate(x, y, z);
    const m = new THREE.Mesh(g, this.mats.stain); m.renderOrder = 1; this.group.add(m);
  }
  fence(x0, z0, x1, z1) {
    const len = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(x1 - x0, z1 - z0);
    const g = new THREE.PlaneGeometry(len, 2.4);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 0.12, uv.getY(i) * 2.4 / 0.12);
    g.rotateY(a + Math.PI / 2); g.translate((x0 + x1) / 2, 1.2, (z0 + z1) / 2);
    this.group.add(new THREE.Mesh(g, this.mats.chain));
    const n = Math.ceil(len / 3);
    for (let i = 0; i <= n; i++) { const t = i / n; this.cyl('metalGalv', [x0 + (x1 - x0) * t, 1.25, z0 + (z1 - z0) * t], 0.035, 2.5, { collide: false, seg: 6 }); }
    this.cyl('metalGalv', [(x0 + x1) / 2, 2.42, (z0 + z1) / 2], 0.02, len, { collide: false, seg: 5, rotZ: Math.abs(x1 - x0) > 0.1 ? Math.PI / 2 : 0, rotX: Math.abs(z1 - z0) > 0.1 ? Math.PI / 2 : 0 });
    this.boxes.push({ min: [Math.min(x0, x1) - 0.05, 0, Math.min(z0, z1) - 0.05], max: [Math.max(x0, x1) + 0.05, 2.4, Math.max(z0, z1) + 0.05], mat: 'fence', thin: true });
  }

  // 벽의 잡다한 것들: 전선관, 콘센트, 스위치, 게시물, 분전함, 소화기
  wallClutter() {
    const r = this.rng;
    const conduitZ = (z, x0, x1, side) => { this.cyl('metalGalv', [(x0 + x1) / 2, CA - 0.25, z + side * 0.03], 0.012, x1 - x0, { rotZ: Math.PI / 2, collide: false, seg: 6 }); };
    const conduitX = (x, z0, z1, side) => { this.cyl('metalGalv', [x + side * 0.03, CA - 0.25, (z0 + z1) / 2], 0.012, z1 - z0, { rotX: Math.PI / 2, collide: false, seg: 6 }); };
    const dropZ = (x, z, side, y1) => { this.cyl('metalGalv', [x, (CA - 0.25 + y1) / 2, z + side * 0.03], 0.011, CA - 0.25 - y1, { collide: false, seg: 6 }); this.box('metalGalv', [x - 0.045, y1 - 0.06, z + (side > 0 ? 0 : -0.04)], [x + 0.045, y1 + 0.06, z + (side > 0 ? 0.04 : 0)], { collide: false }); };
    const dropX = (x, z, side, y1) => { this.cyl('metalGalv', [x + side * 0.03, (CA - 0.25 + y1) / 2, z], 0.011, CA - 0.25 - y1, { collide: false, seg: 6 }); this.box('metalGalv', [x + (side > 0 ? 0 : -0.04), y1 - 0.06, z - 0.045], [x + (side > 0 ? 0.04 : 0), y1 + 0.06, z + 0.045], { collide: false }); };
    // 복도 북쪽 벽(z=-5, 복도 쪽 면은 z=-5.075)
    conduitZ(-5.075, -11.8, 11.8, -1);
    for (const x of [-10.4, -4.6, -1.2, 3.5, 9.6]) dropZ(x, -5.075, -1, FL + 1.2);
    for (const x of [-7.2, 2.2, 6.3]) dropZ(x, -5.075, -1, FL + 0.3);
    // 복도 분전함
    this.box('metalGalv', [-1.9, FL + 1.2, -6.53], [-1.3, FL + 1.95, -6.44], { collide: false });
    this.box('metalDark', [-1.88, FL + 1.22, -6.441], [-1.32, FL + 1.93, -6.438], { collide: false });
    // 로비·사무실·창고
    conduitX(-11.7, -4.8, -0.4, 1); dropX(-11.7, -1.8, 1, FL + 1.25);
    conduitZ(-0.3, -2.8, 3.8, -1); dropZ(-2.2, -0.3, -1, FL + 0.3); dropZ(3.0, -0.3, -1, FL + 1.2);
    conduitX(11.7, -4.8, -0.4, -1); dropX(11.7, -3.5, -1, FL + 1.2);
    // 화이트보드(사무실), 게시판(로비)
    this.box('paper', [3.92, FL + 1.0, -4.2], [3.925, FL + 2.0, -2.6], { collide: false, tile: 1.6 });
    this.box('metalGalv', [3.9, FL + 0.97, -4.23], [3.925, FL + 1.0, -2.57], { collide: false });
    // 게시물: 벽에 붙은 종이 몇 장(살짝 기울어짐)
    const notes = [[-11.83, -3.4, 'x'], [-11.83, -3.15, 'x'], [-3.08, -1.8, 'x'], [-6.0, -5.08, 'z'], [-5.6, -5.08, 'z'], [4.42, -9.0, 'x'], [-11.83, -12.0, 'x'], [-1.0, -6.52, 'z']];
    for (const [a, b, ax] of notes) {
      const y = FL + 1.35 + r() * 0.3;
      if (ax === 'x') this.obox('paper', [a, y, b], [0.003, 0.297, 0.21], 0, { collide: false, tile: 0.3, rotX: (r() - 0.5) * 0.15 });
      else this.obox('paper', [a, y, b], [0.21, 0.297, 0.003], 0, { collide: false, tile: 0.3, rotZ: (r() - 0.5) * 0.15 });
    }
    // 소화기 (벽 고리)
    for (const [x, z] of [[-11.6, -5.4], [4.35, -7.2], [11.6, -8.0]]) { this.cyl('drumRed', [x, FL + 0.55, z], 0.08, 0.5, { collide: false, seg: 10 }); this.cyl('rubber', [x, FL + 0.85, z], 0.03, 0.1, { collide: false, seg: 6 }); }
    // 바닥을 가로지르는 전선, 천장에서 늘어진 전선
    const cable = (pts, r = 0.008) => { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))); this.add('cable', new THREE.TubeGeometry(c, 40, r, 5, false)); };
    for (let i = 0; i < 7; i++) {
      const x0 = -11 + r() * 22, z0 = -15 + r() * 14, a = r() * 6.28, L2 = 2 + r() * 5;
      const pts = []; for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push([x0 + Math.cos(a) * L2 * t + Math.sin(t * 7 + i) * 0.25, FL + 0.008, z0 + Math.sin(a) * L2 * t + Math.cos(t * 5 + i) * 0.25]); }
      cable(pts);
    }
    for (const [x, z] of [[-9.9, -3.3], [1.5, -1.5], [-4.5, -5.7], [7.5, -13.8]]) cable([[x, CA, z], [x + 0.1, CA - 0.5, z + 0.05], [x + 0.25, CA - 0.9 - r() * 0.4, z - 0.05], [x + 0.32, CA - 0.75, z + 0.1]], 0.006);
    for (let i = 0; i < 14; i++) { const x = -11 + r() * 22, z = -15 + r() * 14; this.cyl('bottle', [x, FL + 0.035, z], 0.032, 0.24, { collide: false, seg: 8, rotX: Math.PI / 2, rotZ: r() * 6 }); }
    for (let i = 0; i < 24; i++) this.paper(-11.5 + r() * 23, -15.5 + r() * 15, r() * 6);
    // 바닥 쓰레기: 깨진 타일 조각, 캔, 전선
    for (let i = 0; i < 40; i++) {
      const inside = i < 28;
      const x = inside ? -11.5 + r() * 23 : -15 + r() * 30, z = inside ? -15.5 + r() * 15.2 : 1 + r() * 20;
      const y = (inside ? FL : 0.02) + 0.006;
      if (r() < 0.5) this.obox(inside ? 'ceiling' : 'concrete', [x, y, z], [0.06 + r() * 0.2, 0.012, 0.05 + r() * 0.15], r() * 6, { collide: false, tile: 0.6 });
      else this.cyl('metalGalv', [x, y + 0.025, z], 0.03, 0.11, { collide: false, seg: 8, rotX: Math.PI / 2, rotZ: r() * 6 });
    }
  }

  missingTiles() {
    // 빠진 천장 타일 몇 장 (검은 구멍 + 비스듬히 걸린 타일)
    const spots = [[-9.9, -3.3], [1.5, -1.5], [-4.5, -5.7], [9.3, -3.9], [7.5, -13.8], [-0.3, -3.9]];
    for (const [x, z] of spots) {
      const ti = Math.floor(x / 0.6), tk = Math.floor(z / 0.6), gx = (ti + 0.5) * 0.6, gz = (tk + 0.5) * 0.6;
      (this.tileHoles = this.tileHoles || new Set()).add(ti + ',' + tk);
      this.box('trash', [gx - 0.29, CA + 0.012, gz - 0.29], [gx + 0.29, CA + 0.025, gz + 0.29], { collide: false });
      if (this.rng() < 0.5) this.obox('ceiling', [gx + 0.1, CA - 0.2, gz], [0.58, 0.015, 0.58], 0.1, { collide: false, tile: 2.4, rotX: 0.6, rotZ: 0.2 });
    }
  }

  exteriorDetails() {
    const r = this.rng;
    // 외벽 위 갓돌(살짝 돌출), 홈통, 배수관
    this.box('concrete', [-12.1, 3.9, -0.08], [12.1, 4.0, 0.1], { collide: false, tile: 2 });
    this.box('concrete', [11.9, 3.9, -16.05], [12.1, 4.0, 0.1], { collide: false, tile: 2 });
    this.box('concrete', [-12.1, 3.9, -6.6], [-11.9, 4.0, 0.1], { collide: false, tile: 2 });
    this.box('concrete', [-12.1, CH + 0.4, -16.1], [-11.9, CH + 0.5, -6.6], { collide: false, tile: 2 });
    this.box('concrete', [-12.1, CH + 0.4, -16.1], [4.7, CH + 0.5, -15.9], { collide: false, tile: 2 });
    this.box('metalGalv', [-12.0, 3.72, 0.1], [12.0, 3.82, 0.22], { collide: false });
    for (const [x, z] of [[-11.75, 0.16], [11.75, 0.16], [3.4, 0.16]]) {
      this.cyl('metalGalv', [x, 1.9, z], 0.045, 3.6, { collide: false, seg: 10 });
      this.cyl('metalGalv', [x, 0.1, z + 0.12], 0.045, 0.3, { collide: false, seg: 10, rotX: 0.9 });
      for (const y of [0.9, 2.1, 3.2]) this.box('metalDark', [x - 0.06, y, z - 0.07], [x + 0.06, y + 0.03, z - 0.02], { collide: false });
      this.stain(x, 0.023, z + 0.5, 1.1, r() * 3);
    }
    for (const [x, z] of [[12.16, -15.6], [-12.16, -15.6]]) this.cyl('metalGalv', [x, 2.0, z], 0.045, 3.8, { collide: false, seg: 10 });
    // 옥상: 실외기, 환기구, 안테나, 낮은 파라펫 구간
    this.box('acUnit', [1.0, 3.9, -3.4], [2.3, 4.75, -2.4], { collide: false, tile: 1 });
    this.box('acUnit', [-8.6, 3.9, -4.0], [-7.6, 4.5, -3.2], { collide: false, tile: 1 });
    for (const [x, z, h] of [[-3.5, -1.8, 0.7], [6.2, -3.0, 0.9], [-10.5, -5.0, 0.5]]) this.cyl('metalGalv', [x, 3.9 + h / 2, z], 0.09, h, { collide: false, seg: 10 }), this.cyl('metalGalv', [x, 3.9 + h + 0.04, z], 0.15, 0.08, { collide: false, seg: 10 });
    this.cyl('metalDark', [9.5, 5.4, -1.0], 0.02, 3.0, { collide: false, seg: 5 });
    this.box('block', [4.0, 3.9, -0.3], [7.5, 4.25, 0.0], { collide: false, tile: 2 });
    this.box('block', [-12.0, 3.9, -0.3], [-9.0, 4.15, 0.0], { collide: false, tile: 2 });
    // 실외기(동쪽 벽) + 냉매관
    for (const z of [-9.0, -10.2]) {
      this.box('acUnit', [12.05, 0.0, z - 0.42], [12.4, 0.65, z + 0.42], { mat: 'metal', tile: 1 });
      this.cyl('metalDark', [12.42, 0.36, z], 0.24, 0.02, { collide: false, rotZ: Math.PI / 2, seg: 18 });
      this.cyl('rubber', [12.08, 1.2, z - 0.3], 0.018, 1.3, { collide: false, seg: 6 });
    }
    // 정면: 계량기함, 외벽 전선, 외벽등, 안내판
    this.box('acUnit', [-5.9, 1.2, 0.0], [-5.4, 1.75, 0.18], { collide: false, tile: 1 });
    this.box('metalDark', [-5.85, 1.25, 0.18], [-5.45, 1.7, 0.185], { collide: false });
    this.cyl('rubber', [-5.65, 2.7, 0.08], 0.012, 1.9, { collide: false, seg: 6 });
    this.cyl('rubber', [-2.0, 3.55, 0.06], 0.01, 7.3, { collide: false, seg: 5, rotZ: Math.PI / 2 });
    for (const x of [-7.5, 8]) { this.box('metalDark', [x - 0.12, 3.25, 0.0], [x + 0.12, 3.45, 0.16], { collide: false }); this.box('tubeDead', [x - 0.09, 3.23, 0.03], [x + 0.09, 3.25, 0.15], { collide: false }); }
    { const sg = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8), this.mats.sign); sg.position.set(-2.9, 1.95, 0.03); sg.rotation.z = 0.012; this.group.add(sg);
      this.box('metalDark', [-3.72, 1.53, 0.0], [-2.08, 1.56, 0.03], { collide: false }); }
    // 창: 일부는 합판으로 막고, 일부는 비닐이 찢겨 걸려 있고, 일부는 방범창
    this.box('plywoodC', [-11.25, FL + 0.95, 0.006], [-9.75, FL + 1.75, 0.036], { collide: false, tile: 2.44 });   // 벽 겉면에 못으로 박아 겉면에서 조금 뜬다
    for (let i = 0; i < 6; i++) this.cyl('metalDark', [-5.2 + i * 0.24, FL + 1.5, 0.05], 0.009, 1.2, { collide: false, seg: 5 });
    this.box('metalDark', [-5.35, FL + 0.95, 0.03], [-3.85, FL + 0.98, 0.07], { collide: false });
    this.box('metalDark', [-5.35, FL + 2.02, 0.03], [-3.85, FL + 2.05, 0.07], { collide: false });
    // 막힌 창(합판, 방범창)은 몸이 지나갈 수 없다. 창살은 철망처럼 얇은 상자라 탄은 대부분 사이로 지나간다(파쿠르를 넣으며 더했다, 2026-11-14)
    this.collider([-11.25, FL + 0.9, 0.0], [-9.75, FL + 2.1, 0.03], 'wood');
    this.boxes.push({ min: [-5.35, FL + 0.9, 0.02], max: [-3.85, FL + 2.1, 0.08], mat: 'fence', thin: true });
    { const g = new THREE.PlaneGeometry(1.3, 1.0, 6, 4); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 7 + p.getY(i) * 3) * 0.04); g.translate(2.2, FL + 1.45, 0.04); const m = new THREE.Mesh(g, this.mats.sheet); this.group.add(m); }
    // 서쪽 옆 차양(골판 지붕이 기울어진 헛간)
    this.obox('roofMetal', [-14.0, 2.55, -10.5], [4.2, 0.05, 6.4], 0, { tile: 2.4, rotZ: 0.18 });   // 기울기 방향 띠로 막는다(obox). 낮은 처마 2.2 m는 손으로 오를 높이(2.0 m)보다 높다
    for (const z of [-13.5, -10.5, -7.5]) this.cyl('metalDark', [-15.9, 1.1, z], 0.05, 2.2, { seg: 8, mat: 'metal' });
    this.palletStack(-14.5, 0, -12.6, 3, 0.4);
    this.cyl('drumBlue', [-15.2, 0.45, -8.4], 0.29, 0.9, { mat: 'metal' });
    this.tire(-13.6, 0.11, -8.2, 1.0);
    // 잡초: 벽 밑, 담장 밑, 갈라진 틈
    const tufts = [];
    const tuft = (x, z, s) => { for (const a of [0, Math.PI / 2]) { const g = new THREE.PlaneGeometry(0.5 * s, 0.4 * s); g.translate(0, 0.2 * s, 0); g.rotateY(a + r()); g.translate(x, 0.0, z); tufts.push(g); } };
    for (let i = 0; i < 70; i++) tuft(-11.8 + r() * 23.6, 0.35 + r() * 0.25, 0.6 + r() * 0.8);
    for (let i = 0; i < 40; i++) tuft(12.3 + r() * 0.4, -15.5 + r() * 15, 0.6 + r() * 0.9);
    for (let i = 0; i < 40; i++) tuft(-12.3 - r() * 0.4, -15.5 + r() * 15, 0.6 + r() * 0.9);
    for (let i = 0; i < 120; i++) { const e = r(); const x = e < 0.33 ? -23.7 + r() * 0.4 : e < 0.66 ? 23.4 + r() * 0.4 : -23 + r() * 46, z = e < 0.66 ? -19 + r() * 48 : -19.7 + r() * 0.4; tuft(x, z, 0.8 + r() * 1.2); }
    for (let i = 0; i < 50; i++) tuft(-20 + r() * 40, 7.5 + r() * 20, 0.4 + r() * 0.5);
    const m = new THREE.Mesh(mergeGeometries(tufts), this.mats.weeds); this.group.add(m);
  }

  // ---- 나무와 낙엽(1단계 ④, trees.js) ----
  // 배치 규칙: 먼 숲 띠(침엽수와 잎 진 활엽수, 자작나무), 담장 바로 밖의 큰 나무, 담장 안 가장자리와 건물 밑동에 저절로 자란 어린나무와 덤불.
  // 버려진 부지에서는 사람이 다니지 않는 가장자리부터 식물이 들어온다. 난수는 따로 쓴다(레벨의 난수 횟수를 바꾸지 않는다)
  plantTrees(bg) {
    const T = this.trees = new TreeTool(4242, this.quality), r = mulberry32(77);
    T.blocked = (p) => p.x > BLDG.x0 - 0.01 && p.x < BLDG.x1 + 0.01 && p.z > BLDG.z0 - 0.01 && p.z < BLDG.z1 + 0.01 && p.y > 0.03 && p.y < CH + 0.45;
    const pad = 3;
    const free = (x, z) => !bg.some(([bx, bz, w, , d]) => Math.abs(x - bx) < w / 2 + pad && Math.abs(z - bz) < d / 2 + pad) && !(z > 32 && z < 42) && !T.trees.some(t => Math.hypot(t.x - x, t.z - z) < 2.2);
    // 먼 숲 띠: 무리 지어 서고 무리마다 종이 섞인다
    const clusters = Array.from({ length: 14 }, (_, i) => { const a = i / 14 * Math.PI * 2 + r() * 0.3, d = 44 + r() * 50; return [Math.cos(a) * d * 1.15, Math.sin(a) * d + 5, r()]; });
    for (let i = 0, n = 0; i < 400 && n < 120; i++) {
      const c = clusters[i % clusters.length];
      const x = c[0] + (r() - 0.5) * 26, z = c[1] + (r() - 0.5) * 20;
      if (Math.abs(x) < 34 && z > -30 && z < 46) continue;
      if (!free(x, z)) continue;
      const u = r(), kind = u < (0.25 + c[2] * 0.3) ? 'conifer' : u < 0.7 ? 'birch' : 'broadleaf';
      T.tree(kind, x, -0.05, z, 0.85 + r() * 0.35); n++;
    }
    // 담장 바로 밖: 큰 나무(마당에서 크게 보인다)
    const near = [[-28.5, -6, 'broadleaf'], [-31, 4, 'birch'], [-27.5, 16, 'birch'], [-32, 25, 'broadleaf'], [28, -12, 'birch'], [31, 0, 'broadleaf'], [27.5, 11, 'birch'], [30.5, 22, 'birch'],
      [-18, 45, 'broadleaf'], [-6, 47, 'birch'], [12, 44.5, 'birch'], [22, 48, 'broadleaf'], [-15, -24.5, 'birch'], [-4, -27, 'broadleaf'], [9, -24, 'birch'], [19, -26, 'broadleaf'], [-25, -23, 'birch']];
    for (const [x, z, k] of near) if (free(x, z)) T.tree(k, x + (r() - 0.5), -0.05, z + (r() - 0.5), 0.9 + r() * 0.25);
    // 담장 밖 덤불: 담장을 따라 띄엄띄엄
    for (let i = 0; i < 70; i++) {
      const e = r(), t = r();
      const [x, z] = e < 0.3 ? [-24.8 - r() * 2.5, -20 + t * 50] : e < 0.6 ? [24.8 + r() * 2.5, -20 + t * 50] : e < 0.8 ? [-24 + t * 48, 31 + r() * 1.5] : [-24 + t * 48, -20.8 - r() * 3];
      if (free(x, z)) T.tree(r() < 0.8 ? 'shrub' : 'sapling', x, -0.05, z, 0.8 + r() * 0.6);
    }
    // 담장 안: 가장자리와 모서리의 어린나무, 담장과 건물 밑동의 덤불(문과 출입구 앞은 비운다)
    const inside = [[-22.9, 28.4, 'sapling'], [-23.1, 9.5, 'sapling'], [-22.6, 20.5, 'shrub'], [22.8, 27.6, 'sapling'], [23.0, -3.5, 'sapling'], [22.4, -18.6, 'sapling'], [-22.3, -18.4, 'sapling'],
      [-12, 28.9, 'sapling'], [9, 29.1, 'sapling'], [16, 28.8, 'shrub'], [-18.5, 29.0, 'shrub'], [23.2, 7.5, 'shrub'], [23.0, 18, 'shrub'], [-23.0, -2.5, 'shrub'], [-23.2, 2.5, 'shrub'],
      [-11.7, 0.75, 'shrub'], [11.6, 0.8, 'shrub'], [12.7, -5.5, 'shrub'], [12.6, -13.5, 'sapling'], [-12.6, -1.2, 'shrub'], [17.5, -19.2, 'shrub'], [-8, -19.3, 'shrub'], [3.5, -19.4, 'shrub']];
    for (const [x, z, k] of inside) T.tree(k, x, this.groundHeight(x, z, 0, 0, 0.1), z, k === 'sapling' ? 0.8 + r() * 0.5 : 0.7 + r() * 0.5);
    for (let i = 0; i < 40; i++) {
      const e = r(), t = r();
      const [x, z] = e < 0.3 ? [-23.4 + r() * 0.8, -19 + t * 48] : e < 0.6 ? [23.4 - r() * 0.8, -19 + t * 48] : e < 0.85 ? [-23 + t * 46, 29.3 + r() * 0.5] : [-23 + t * 46, -19.4 + r() * 0.5];
      if (Math.abs(x) < 6 && z > 28) continue;   // 정문 앞
      if (T.trees.some(q => Math.hypot(q.x - x, q.z - z) < 1.6)) continue;
      T.tree('shrub', x, this.groundHeight(x, z, 0, 0, 0.1), z, 0.5 + r() * 0.6);
    }
  }

  // 낙엽: 나무에서 떨어져 바람에 밀려 막힌 면(벽, 담장, 컨테이너, 방호벽) 앞과 모서리에 쌓인다. 나무 밑과 담장 밖 풀밭은 고르게 덮인다
  scatterLitter() {
    const T = this.trees, r = mulberry32(5150);
    const walls = this.boxes.filter(b => b.max[1] > 0.4 && b.min[1] < 0.3 && (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]) < 400);
    const wallF = (x, z) => { let best = 9; for (const b of walls) { const dx = Math.max(b.min[0] - x, 0, x - b.max[0]), dz = Math.max(b.min[2] - z, 0, z - b.max[2]); const d = Math.hypot(dx, dz); if (d < best) best = d; } return best > 1.1 ? 0 : 1 - best / 1.1; };
    const treeF = (x, z) => { let s = 0; for (const t of T.trees) { if (t.kind === 'conifer') continue; const k = t.kind === 'shrub' ? 1.2 : t.r * 1.6; const dx = x - t.x - 1.5, dz = z - t.z; s += Math.exp(-(dx * dx + dz * dz) / (2 * k * k)) * (t.kind === 'shrub' ? 0.5 : 1); } return Math.min(1, s); };
    // 낮은 면(하역장, 현관 계단, 팔레트 더미 따위)의 윗면: 그 자리에 떨어진 잎은 그 면 위에 놓고 면의 테두리에서 자른다(규칙성과 반듯함, 2026-11-26).
    // 이전에는 지면 높이(0.1 m 이하)에만 놓아, 하역장과 계단 위의 잎은 그 안에 묻혀 놓인 것 정리 단계에서 버려졌다(높은 면이 늘 깨끗했다).
    // 기울거나 돌아간 것(방호벽)과 원기둥, 둥근 것(타이어, 쓰레기 봉투, 모래주머니)은 충돌 상자가 실제 윗면보다 넓어 뺀다. 받치는 면 위에서는 그보다 솟은 것(벽, 위 단의 챌판) 가까이에 모인다
    const tops = this.boxes.filter(b => !b.thin && !b.rot && b.mat !== 'rubber' && b.mat !== 'cloth' && b.max[1] > 0.12 && b.max[1] <= 1.6 && b.max[0] - b.min[0] > 0.25 && b.max[2] - b.min[2] > 0.25 && (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]) <= 40);
    const supportAt = (x, z) => { let best = null; for (const b of tops) if (x > b.min[0] + 0.02 && x < b.max[0] - 0.02 && z > b.min[2] + 0.02 && z < b.max[2] - 0.02 && (!best || b.max[1] > best.max[1])) best = b; return best; };
    const riseF = (x, z, y) => { let best = 9; for (const b of this.boxes) { if (b.thin || b.max[1] < y + 0.15 || b.min[1] > y + 0.05) continue; const dx = Math.max(b.min[0] - x, 0, x - b.max[0]), dz = Math.max(b.min[2] - z, 0, z - b.max[2]); best = Math.min(best, Math.hypot(dx, dz)); } return best > 1.1 ? 0 : 1 - best / 1.1; };
    const step = this.quality === 'low' ? 1.0 : 0.7;
    for (let x = -60; x < 60; x += step) for (let z = -50; z < 70; z += step) {
      const px = x + (r() - 0.5) * step, pz = z + (r() - 0.5) * step;
      const inYard = Math.abs(px) < 24 && pz > -20 && pz < 30.3;
      if (this.insideBuilding(px, pz)) continue;
      if (!inYard && Math.hypot(px, pz - 5) > 48) continue;
      if (pz > 33 && pz < 41) continue;   // 도로(차가 다녀 쓸려 나간다)
      const tf = treeF(px, pz), wf = inYard ? wallF(px, pz) : 0;
      // 밀도 p: 0.15 아래는 몇 장이 흩어진 판, 위로 갈수록 겹쳐 깔린 판이 많아진다
      const p = inYard ? 0.07 + 0.75 * wf * (0.5 + tf) + 0.6 * tf : 0.35 + 0.65 * tf;
      if (r() > Math.min(1, p * 1.4)) continue;
      let y = inYard ? this.groundHeight(px, pz, 0, 0, 0.1) : -0.05, sup = null;
      if (inYard) { const b = supportAt(px, pz); if (b && b.max[1] > y + 0.1 && hash(Math.round(px * 100), Math.round(pz * 100), 77) < 0.15 + 0.7 * riseF(px, pz, b.max[1])) { sup = b; y = b.max[1]; } }
      const dense = r() < (p - 0.2) * 1.6;
      const sz = (dense ? 0.6 + r() * 0.5 : 0.45 + r() * 0.35) + wf * 0.25;
      T.leafPatch(px, y, pz, sup ? sz * 0.6 : sz, r() < 0.3, dense, sup ? [sup.min[0], sup.min[2], sup.max[0], sup.max[2]] : null);
    }
    // 건물 안: 열린 문과 깨진 창으로 바람에 실려 들어온 잎. 건물 바닥 전체에 같은 규칙을 쓴다.
    // - 개구부에서 멀어질수록 준다(문 4 m, 창 1.5 m). 벽 너머로는 거의 가지 못한다(문을 돌아가야 한다).
    // - 바닥을 굴러 다니다 벽, 가구 밑동, 모서리에 멈춰 모인다
    const ops = (this.extOps || []).map((o) => {
      const door = o.b < FL + 0.1, inw = -o.dir;
      return { x: o.ax === 'z' ? o.c : o.at + inw * 0.35, z: o.ax === 'z' ? o.at + inw * 0.35 : o.c, L: door ? 4.0 : 1.5, s: (door ? 1.0 : 0.5) * Math.min(2, o.w) };
    });
    const solid = this.boxes.filter(b => b.max[1] > FL + 0.25 && b.min[1] < FL + 0.3 && b.max[0] > -13 && b.min[0] < 13 && b.max[2] > -17 && b.min[2] < 1);
    const thin = solid.filter(b => b.max[1] > FL + 1.2 && Math.min(b.max[0] - b.min[0], b.max[2] - b.min[2]) < 0.5);   // 벽
    const cross = (x0, z0, x1, z1) => {   // 선분이 벽 상자를 지나는가(2D 슬랩)
      for (const b of thin) {
        let t0 = 0, t1 = 1; const dx = x1 - x0, dz = z1 - z0;
        const sl = (p, d, lo, hi) => { if (Math.abs(d) < 1e-9) return p >= lo && p <= hi; let a = (lo - p) / d, c = (hi - p) / d; if (a > c) [a, c] = [c, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, c); return t0 <= t1; };
        if (sl(x0, dx, b.min[0], b.max[0]) && sl(z0, dz, b.min[2], b.max[2])) return true;
      }
      return false;
    };
    const near = (x, z) => { let best = 9; for (const b of solid) { const dx = Math.max(b.min[0] - x, 0, x - b.max[0]), dz = Math.max(b.min[2] - z, 0, z - b.max[2]); best = Math.min(best, Math.hypot(dx, dz)); } return best > 0.6 ? 0 : 1 - best / 0.6; };
    const st = this.quality === 'low' ? 0.85 : 0.55;
    for (let x = -12; x < 12; x += st) for (let z = -16; z < 0; z += st) {
      const px = x + (r() - 0.5) * st, pz = z + (r() - 0.5) * st;
      if (!this.insideBuilding(px, pz)) continue;
      let p = 0, pn = 0, pt = 0;
      for (const o of ops) {
        const d = Math.hypot(px - o.x, pz - o.z);
        // 바람에 실려 온 잎(짧고 진하다)과, 신발에 묻어 들어와 문을 지나 복도와 방 안쪽까지 퍼진 잎(길고 옅다. 문으로 다니므로 벽에 막히지 않는다)
        const cr = d < o.L * 3 && cross(o.x, o.z, px, pz);
        if (d < o.L * 3) p += o.s * Math.exp(-d / o.L) * (cr ? 0.12 : 1);
        if (o.L > 2) p += 0.6 * o.s * Math.exp(-d / 11);
        // 문 바로 안쪽(1.5 m 남짓)에는 바람이 부채꼴로 잎을 깐다. 벽이 없어도 트인 바닥에 남는다.
        //  두껍게 쌓인 판(빽빽한 칸)은 문턱 바로 안(pt, 0.6 m 남짓)까지만 간다. 그 너머는 낱잎이 흩어진 성긴 판이다
        if (o.L > 2 && !cr) { pn += o.s * Math.exp(-d / 1.5); pt += o.s * Math.exp(-d / 0.6); }
      }
      if (p < 0.03) continue;
      // 바닥을 굴러 다니던 잎은 밑동과 구석에 멈춘다(쌓임 지도의 E). 트인 바닥 가운데는 드물다(레벨 표면의 낡음, 2026-11-29. 이전 0.35 + 1.1·wf로는
      //  신발에 묻어 들어온 잎이 방 한가운데까지 같은 크기의 판으로 고르게 흩어졌다)
      const ac = this.accAt(px, pz), wf = Math.max(near(px, pz), Math.min(1, ac.e / 0.5));
      // 트인 바닥 0.18, 문 바로 안쪽(바람 부채꼴 pn)은 0.45까지. 트인 바닥의 판은 늘 성긴 칸이다(p < 0.35).
      //  잔해 조각 묶음(2026-12-03)에서 트인 바닥을 0.1로 줄여 봤다. 방 한가운데의 '같은 크기 덩어리'는 줄었지만 문 앞 쓰러진 몸 둘레(A/B 136, 28)와
      //  가까이 본 사무실 바닥(A/B 138, 13)이 '깨끗한 타일'로 읽혀 되돌렸다. 같은 덩어리 인상은 수가 아니라 판의 모양(낙엽 텍스처 8칸, 판마다 칸·크기·색조)으로 없앤다
      p = Math.min(1, p) * (0.18 + 0.27 * Math.min(1, pn) + 1.5 * wf);
      if (r() > Math.min(0.9, p)) continue;
      const y = this.groundHeight(px, pz, FL, 0, 0.1);
      if (Math.abs(y - FL) > 0.05) continue;
      // 빽빽한 판은 잎이 멈춰 쌓이는 자리(밑동·구석 wf, 문턱 pt)에만. 트인 바닥 한가운데의 두꺼운 판은
      //  '바닥에 찍힌 판이 줄지어 반복'으로 읽혔다(A/B 139: 03 복도 한가운데, 07 문 앞 방바닥, 13 사무실 바닥). 난수는 예전처럼 한 번 쓴다
      const dense = r() < (p - 0.35) * 1.3 * Math.min(1, 2 * (wf + Math.min(1, pt)));
      T.leafPatch(px, y, pz, dense ? 0.4 + r() * 0.3 : 0.28 + r() * 0.3, r() < 0.4, dense, null, wf + Math.min(1, pt) < 0.3);
    }
  }

  // 쓰던 물건이 흩어진 밀도: 마당과 실내 바닥(레벨 표면의 낡음, 2026-11-29부터 쌓임 지도로 자리를 고른다)
  //  레벨의 난수 흐름(this.rng)은 뒤의 배치(바깥 세부, 빠진 천장판, 벽의 물건)와 함께 쓴다. 놓는 규칙을 바꾸면 그 뒤가 통째로 달라져
  //  A/B에서 고친 것과 상관없는 배치 변화가 함께 판정된다(규칙성과 반듯함 A/B 110의 단서). 그래서 옛 배치를 형상 없이 한 번 돌려
  //  난수를 기준선과 같은 만큼 쓰고(충돌 상자는 그동안만 두었다가 걷는다), 새 배치는 지역 난수로 짓는다
  clutter() {
    const nb = this.boxes.length, ns = this.specs.length, no = this.occ.length;
    this.clutterBoxes0 = nb;
    this.add = () => {};
    try { this.clutterLegacy(); } finally { delete this.add; }
    this.boxes.length = nb; this.specs.length = ns; this.occ.length = no;
    const keep = this.rng; this.rng = mulberry32(90731);
    try { this.clutterAccum(); } finally { this.rng = keep; }
  }

  // 놓인 것은 원인의 자리에 모인다: 굴러간 것과 쓸려 간 것은 벽과 물건 밑동, 구석에 멈추고(쌓임 지도의 E), 트인 바닥 가운데는 드물다.
  //  이전 배치는 고른 난수로 뽑고 밑동 0.35 m 안을 버려, 잔해와 깡통이 빈 바닥 가운데에 고르게 놓였다
  clutterAccum() {
    const r = this.rng, log = this.looseLog = [];
    this.planksLean = 0;
    const free = (x, z, y0, rad) => { for (const b of this.boxes) { if (b.max[1] < y0 + 0.05 || b.min[1] > y0 + 1.5) continue; if (x > b.min[0] - rad && x < b.max[0] + rad && z > b.min[2] - rad && z < b.max[2] + rad) return false; } return true; };
    // 받을 확률: 밑동(e 0.5)과 구석(e 0.75)에서 1, 트인 바닥에서 바닥값 w0. 문턱 둘레는 조금 더한다
    const edge = (w0, wt = 0) => (a) => Math.min(1, w0 + (1 - w0) * Math.min(1, Math.max(0, (a.e - 0.06) / 0.4)) + wt * a.t);
    // 통로: 개구부 선분에서 1.4 m 안(선분 양 끝 0.4 m 너머까지)에는 부딪히는 것(블록, 양동이, 모래주머니)을 두지 않는다
    const pass = this.passSegs || [], BLOCK = new Set(['cinder', 'bucket', 'sandbag']);
    const inPass = (x, z) => { for (const [ax, az, bx, bz] of pass) { const ex = bx - ax, ez = bz - az, L = Math.hypot(ex, ez) || 1, ux = ex / L, uz = ez / L, u = (x - ax) * ux + (z - az) * uz; if (u > -0.4 && u < L + 0.4 && Math.abs((x - ax) * uz - (z - az) * ux) < 1.4) return true; } return false; };
    const place = (count, area, y0, rad, w, kind, fn) => {
      let n = 0, tries = 0;
      while (n < count && tries < count * 80) {
        tries++;
        const x = area[0] + r() * (area[2] - area[0]), z = area[1] + r() * (area[3] - area[1]);
        if (y0 > 0.1 ? !this.insideBuilding(x, z) : this.insideBuilding(x, z)) continue;
        if (Math.abs(x) < 4.2 && z > 7 && y0 === 0) continue;
        if (!free(x, z, y0, rad)) continue;
        if (BLOCK.has(kind) && inPass(x, z)) continue;
        if (r() > w(this.accAt(x, z))) continue;
        const p = fn(x, z, y0); if (p !== false) log.push({ kind, x: p ? p[0] : x, z: p ? p[1] : z, y: y0 }); n++;   // 옮겨 놓은 것은 옮긴 자리를 돌려준다(false는 놓지 않은 것)
      }
    };
    const yard = [-22.5, -18.5, 22.5, 28.5], inside = [-11.6, -15.6, 11.6, -0.4];
    const cinder = (x, z, y) => { const a = r() * 6; this.obox('jersey', [x, y + 0.1, z], [0.39, 0.19, 0.19], a, { tile: 0.6, mat: 'concrete', round: 0.012 }); if (r() < 0.4) this.obox('jersey', [x + 0.05, y + 0.29, z], [0.39, 0.19, 0.19], a + (r() - 0.5) * 0.5, { tile: 0.6, collide: false, round: 0.012 }); };
    // 판재: 2.5 m 안의 벽까지 옮겨 위 끝을 기대 세우거나(7~17도, 앞에 1.1 m 넘게 트인 자리에서만. 좁은 복도에서는 사람이 지나는 길을 막는다), 밑동까지 밀려 벽과 나란히 눕는다. 이전에는 방향만 벽에 맞추고 자리는 그대로라
    // 트인 바닥 한가운데에 매끈한 막대처럼 놓였다. 기댈 벽은 판재 끝보다 높고 너비 전체에 걸쳐 있어야 한다(창 밑, 낮은 가구, 문 둘레에는 기대지 않는다)
    const tallAt = (px, pz, y, top) => this.boxes.find(b => !b.rot && px > b.min[0] && px < b.max[0] && pz > b.min[2] && pz < b.max[2] && b.min[1] < y + 0.3 && b.max[1] > top);
    const plank = (x, z, y) => {
      const a = this.accAt(x, z), g = this.accDir(x, z), key = r() < 0.5 ? 'pallet' : 'plywoodB', w = 0.1 + r() * 0.15;
      if (a.d < 2.5 && a.t < 0.25 && r() < 0.7) {
        const L = 1.1 + r() * 1.2, th = 0.12 + r() * 0.18, s = L * Math.sin(th), c = L * Math.cos(th);
        let t = 0; for (; t < 2.6; t += 0.02) if (tallAt(x + g[0] * t, z + g[1] * t, y, y + 0.12)) break;
        if (t < 2.6) {
          // 들어선 면을 1 mm까지 좁혀 찾고, 판재는 그 면의 법선(G)에 맞춘다. 거리 지도의 기울기는 구석에서 비스듬해 판재 모서리가 벽에 묻혔다
          let lo = Math.max(0, t - 0.02), hi = t;
          for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (tallAt(x + g[0] * m, z + g[1] * m, y, y + 0.12)) hi = m; else lo = m; }
          const ex = x + g[0] * hi, ez = z + g[1] * hi, hb = tallAt(ex, ez, y, y + 0.12);
          const m0 = Math.min(ex - hb.min[0], hb.max[0] - ex, ez - hb.min[2], hb.max[2] - ez);
          const G = m0 === ex - hb.min[0] ? [1, 0] : m0 === hb.max[0] - ex ? [-1, 0] : m0 === ez - hb.min[2] ? [0, 1] : [0, -1];
          const wx = G[0] ? (G[0] > 0 ? hb.min[0] : hb.max[0]) : ex, wz = G[1] ? (G[1] > 0 ? hb.min[2] : hb.max[2]) : ez;
          const Tx = -G[1], Tz = G[0], top = y + c + 0.05, e = w / 2 + 0.05;
          const back = s / 2 + 0.011 * Math.cos(th) + 0.006 + 0.004;   // 판재 윗끝의 뒷모서리(두께 반, 둥근 모서리)가 벽면에서 4 mm 떨어진다
          const fx = wx - G[0] * (s + 0.03), fz = wz - G[1] * (s + 0.03);
          if (tallAt(wx + G[0] * 0.03 + Tx * e, wz + G[1] * 0.03 + Tz * e, y, top) && tallAt(wx + G[0] * 0.03 - Tx * e, wz + G[1] * 0.03 - Tz * e, y, top)
            && !this.accAt(fx, fz).o && this.accAt(fx - G[0] * 0.8, fz - G[1] * 0.8).d > 0.3 && this.accAt(wx - G[0] * 0.1, wz - G[1] * 0.1).t < 0.3) {
            this.obox(key, [wx - G[0] * back, y + c / 2 + 0.004, wz - G[1] * back], [0.022, L, w], Math.atan2(G[1], -G[0]), { tile: 1.2, collide: false, rotZ: th, round: 0.006 });
            this.planksLean++; return [wx - G[0] * s / 2, wz - G[1] * s / 2];
          }
        }
      }
      // 눕힌 판재는 밑동까지 밀린다. 2.5 m 안에 벽이 없거나 밀린 자리에 놓을 수 없으면 놓지 않는다. 이전에는 밑동 1.5 m 밖과
      //  밀린 자리가 막힌 판재가 트인 바닥 한가운데에 남아, 사격 장면 전경에서 '끝이 주황색인 매끈한 긴 막대'로 읽혔다(A/B 127·129).
      //  난수는 예전과 같은 횟수를 쓴다(놓지 않을 때도 둥근 상자가 쓰던 만큼 버린다). 그래야 뒤의 배치가 바뀌지 않는다
      const L = 1.2 + r() * 1.8, ang = Math.atan2(g[0], g[1]) + Math.PI / 2 + (r() - 0.5) * 0.3;
      if (a.d < 1.5) r();
      const sl = Math.max(0, a.d - w / 2 - 0.05), bx = x + g[0] * sl, bz = z + g[1] * sl;
      const ux = Math.sin(ang) * L / 2, uz = Math.cos(ang) * L / 2;
      const rz = (r() - 0.5) * 0.06;
      if (a.d >= 2.5 || this.accAt(bx + ux, bz + uz).o || this.accAt(bx - ux, bz - uz).o) { for (let i = 0; i < 1800; i++) r(); return false; }
      // 바닥에 오래 놓인 판자는 먼지와 물때를 쓴다. 맨 나무색이면 총구 화염에 노란 띠로 떠올랐다(p3, 20-fire-pistol)
      const bh = (k) => hash(Math.round(bx * 1000), Math.round(bz * 1000), k);
      this.obox(key, [bx, y + 0.012, bz], [w, 0.022, L], ang, { tile: 1.2, collide: false, rotZ: rz, round: 0.006, board: 1 + Math.floor(bh(8) * 1e6), shade: -0.2 - 0.3 * bh(9) });
      return [bx, bz];
    };
    // 양동이: 바래고 때 묻은 플라스틱(주황, 회청, 흰색). 깨끗한 원색 고깔·드럼 재질은 판정 크기에서 '새 게임 소품'으로 읽혔다(A/B 126 판정 셋의 공통 격차)
    // 형상은 pail(테두리 턱, 손잡이, 찌그러짐)이다. 난수는 예전과 같은 횟수를 쓴다
    const bucket = (x, z, y) => { const fall = r() < 0.4, k = r(); this.pail(k < 0.4 ? 'bucketA' : k < 0.75 ? 'bucketB' : 'bucketC', [x, y + (fall ? 0.155 : 0.18), z], 1 + Math.floor(hash(Math.round(x * 1000), Math.round(z * 1000), 9) * 1e6), { collide: !fall, rotX: fall ? Math.PI / 2 : 0, rotZ: fall ? r() * 6 : 0 }); };
    const sandbag = (x, z, y) => { for (let i = 0; i < 3 + Math.floor(r() * 4); i++) { const g = new THREE.SphereGeometry(0.3, 8, 6); g.scale(1, 0.32, 0.55); g.rotateY(r() * 6); g.translate(x + (r() - 0.5) * 0.8, y + 0.08 + Math.floor(i / 3) * 0.16, z + (r() - 0.5) * 0.5); this.add('fabricChair', g); } this.boxes.push({ min: [x - 0.55, y, z - 0.4], max: [x + 0.55, y + 0.35, z + 0.4], mat: 'cloth' }); };
    // 흙더미: 쏟아 부은 흙과 자갈(hill). 이전에는 반구를 납작하게 눌러 꼭짓점마다 난수로 흔들어, 구의 이음매(경도 0°와 360°, 꼭대기의 겹친 점)가
    //  따로 움직여 꼭대기에서 퍼지는 검은 틈이 났고, 구의 UV라 자갈 무늬가 꼭대기로 모이며 늘어났다. 충돌도 없어 몸이 통과했다(사용자 플레이 2026-12-05).
    //  난수는 예전과 같은 횟수(크기 1 + 꼭짓점 91)를 써서 뒤의 배치가 바뀌지 않게 한다
    const mound = (x, z, y) => { const s = 0.8 + r() * 1.4; for (let i = 0; i < 91; i++) r(); this.hill(x, y, z, s, 1 + Math.floor(hash(Math.round(x * 1000), Math.round(z * 1000), 21) * 1e6)); };
    const tarp = (x, z, y) => { const g = new THREE.PlaneGeometry(1.4 + r(), 1.0 + r(), 8, 6); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.abs(Math.sin(p.getX(i) * 4 + p.getY(i) * 3)) * 0.08 + r() * 0.03); g.rotateX(-Math.PI / 2); g.rotateY(r() * 6); g.translate(x, y + 0.02, z); this.add('drumBlue', g); };
    const rebar = (x, z, y) => { for (let i = 0; i < 4; i++) this.cyl('metalDark', [x + (r() - 0.5) * 0.3, y + 0.02, z + (r() - 0.5) * 0.3], 0.008, 1.5 + r() * 2, { collide: false, seg: 4, rotX: Math.PI / 2, rotZ: r() * 0.3 }); };
    const can = (x, z, y) => this.cyl('metalGalv', [x, y + 0.035, z], 0.033, 0.12, { collide: false, seg: 8, rotX: Math.PI / 2, rotZ: r() * 6 });
    const brokenChair = (x, z, y) => { this.obox('fabricChair', [x, y + 0.2, z], [0.46, 0.06, 0.46], r() * 6, { tile: 1, collide: false, rotX: 1.3 }); this.cyl('metalDark', [x + 0.3, y + 0.05, z], 0.025, 0.5, { collide: false, rotZ: Math.PI / 2 }); };
    const cardboardSheet = (x, z, y) => this.obox('cardboardC', [x, y + 0.004, z], [0.6 + r() * 0.5, 0.006, 0.4 + r() * 0.4], r() * 6, { tile: 0.6, collide: false });
    // 부스러기 더미: 밑동에 기대어 벽을 따라 길게 쌓인다. 더미마다 조각 수(6~46), 길이(0.4~2.4 m)·너비, 구성(회벽 조각, 천장판, 콘크리트, 나무 쪼가리,
    //  마당에서는 블록과 자갈)이 다르다. 이전 더미는 늘 같은 9조각(천장판·콘크리트 반반)이라 같은 무더기로 되풀이되어 보였다.
    //  조각은 대부분 3~12 cm다. 1~3 cm가 대부분이던 첫 판(A/B 126)은 판정 크기(가로 650화소)에서 1화소 아래라 더미가 보이지 않았다
    const drift = (x, z, y) => {
      const a = this.accAt(x, z), g = this.accDir(x, z), tx = -g[1], tz = g[0];
      const slide = Math.max(0, a.d - 0.04), bx = x + g[0] * slide, bz = z + g[1] * slide;   // 밑동까지 밀린 자리
      const n = 6 + Math.floor(r() ** 1.5 * 40), L = 0.4 + r() * 2.0, Wd = 0.12 + r() * 0.4;
      const keys = y > 0.1 ? ['plaster', 'ceiling', 'concrete', 'pallet'] : ['concrete', 'block', 'gravel', 'pallet'];
      const wts = [r(), r() * 0.8, r() * 0.8, r() * 0.9], tot = wts.reduce((s, v) => s + v, 0);
      for (let i = 0; i < n; i++) {
        const u = (r() - 0.5) * L * (0.6 + 0.4 * r()), v = 0.02 + r() ** 1.8 * Wd;   // 밑동에서 멀어질수록 드물다
        const px = bx + tx * u - g[0] * v, pz = bz + tz * u - g[1] * v;
        if (this.accAt(px, pz).o || (y > 0.1) !== this.insideBuilding(px, pz)) continue;
        let q = r() * tot, kk = 0; while (kk < 3 && q > wts[kk]) { q -= wts[kk]; kk++; }
        const s = 0.02 + 0.12 * r() ** 1.7, plate = keys[kk] === 'plaster' || keys[kk] === 'ceiling', stick = keys[kk] === 'pallet';
        const hs = stick ? [s * 0.35 + 0.008, Math.max(0.006, s * 0.18), s * (2.5 + 3 * r())]
          : plate ? [s * (1.2 + r()), Math.max(0.004, s * 0.12), s * (0.8 + r())] : [s * (0.8 + 0.6 * r()), s * (0.5 + 0.5 * r()), s * (0.7 + 0.6 * r())];
        const tilt = stick ? 0.15 : plate ? 0.25 : 0.8;
        // 조각마다 깨진 덩어리 형상과 밝기(젖은 것, 마른 것, 먼지 앉은 것)가 다르다. 난수 흐름을 바꾸지 않게 자리로 만든 해시를 쓴다
        const hx = Math.round(px * 1000), hz = Math.round(pz * 1000);
        this.obox(keys[kk], [px, y + hs[1] * 0.45, pz], hs, r() * 6, { collide: false, tile: 0.6, rotX: (r() - 0.5) * tilt, rotZ: (r() - 0.5) * tilt, frag: 1 + Math.floor(hash(hx, hz, 5) * 1e6), shade: -0.3 + 0.5 * hash(hx, hz, 6) });
      }
      return [bx, bz];
    };
    // 구석 무더기: 구석(둘러싸인 정도 0.55 넘는 자리. 구석에서 5~10 cm 안)에 판재 몇 장을 기대고, 앞에 판자를 엇갈려 쌓는다. 쓸어 모으거나 치워 둔 것이 구석에 몰린다(레퍼런스의 판재 더미)
    const heap = (x, z, y) => {
      const a = this.accAt(x, z), g = this.accDir(x, z), tx = -g[1], tz = g[0];
      const sl = Math.max(0, a.d - 0.22), bx = x + g[0] * sl, bz = z + g[1] * sl;
      for (let i = 0, m = 1 + Math.floor(r() * 3); i < m; i++) plank(bx + tx * (r() - 0.5) * 0.8, bz + tz * (r() - 0.5) * 0.8, y);
      for (let i = 0, m = 2 + Math.floor(r() * 4); i < m; i++) {
        const u = (r() - 0.5) * 0.9, v = r() * 0.55, px = bx + tx * u - g[0] * v, pz = bz + tz * u - g[1] * v;
        if (this.accAt(px, pz).o) continue;
        const ang = Math.atan2(g[0], g[1]) + Math.PI / 2 + (r() - 0.5) * 1.8, Lb = 0.5 + r() * 1.3;
        const ux = Math.sin(ang) * Lb / 2, uz = Math.cos(ang) * Lb / 2;
        if (this.accAt(px + ux, pz + uz).o || this.accAt(px - ux, pz - uz).o) continue;
        this.obox(r() < 0.6 ? 'pallet' : 'plywoodB', [px, y + 0.014 + i * 0.02, pz], [0.07 + r() * 0.16, 0.02, Lb], ang, { tile: 1.2, collide: false, rotX: (r() - 0.5) * 0.1, rotZ: (r() - 0.5) * 0.1, board: 1 + Math.floor(hash(Math.round(px * 1000), Math.round(pz * 1000), 10) * 1e6) });
      }
      return [bx, bz];
    };
    const edgeJunk = edge(0.05, 0.3), edgeMid = edge(0.25, 0.2), any = () => 1, corner = (a) => (a.e > 0.55 ? 1 : 0);
    place(26, yard, 0, 0.25, edgeMid, 'cinder', cinder); place(16, yard, 0, 0.2, edgeMid, 'plank', plank); place(9, yard, 0, 0.2, edgeMid, 'bucket', bucket); place(6, yard, 0, 0.35, edgeMid, 'sandbag', sandbag);
    place(7, yard, 0, 0.35, any, 'mound', mound); place(4, yard, 0, 0.35, any, 'tarp', tarp); place(4, yard, 0, 0.1, edgeJunk, 'rebar', rebar); place(30, yard, 0, 0.05, edgeJunk, 'can', can);
    place(20, yard, 0, 0.06, edge(0.02, 0.2), 'drift', drift); place(4, yard, 0, 0.04, corner, 'heap', heap);
    place(14, inside, FL, 0.12, edgeMid, 'plank', plank); place(8, inside, FL, 0.18, edgeMid, 'bucket', bucket); place(10, inside, FL, 0.1, edgeMid, 'sheet', cardboardSheet); place(32, inside, FL, 0.06, edge(0.02, 0.2), 'drift', drift); place(7, inside, FL, 0.04, corner, 'heap', heap);
    place(4, inside, FL, 0.35, any, 'chair', brokenChair); place(20, inside, FL, 0.05, edgeJunk, 'can', can); place(8, inside, FL, 0.25, edgeMid, 'cinder', cinder);
  }

  // 옛 배치(2026-11-28까지). clutter()가 난수 흐름을 지키려고 형상 없이 한 번 돌린다
  clutterLegacy() {
    const r = this.rng;
    const free = (x, z, y0, rad) => { for (const b of this.boxes) { if (b.max[1] < y0 + 0.05 || b.min[1] > y0 + 1.5) continue; if (x > b.min[0] - rad && x < b.max[0] + rad && z > b.min[2] - rad && z < b.max[2] + rad) return false; } return true; };
    const place = (count, area, y0, fn) => { let n = 0, tries = 0; while (n < count && tries < count * 20) { tries++; const x = area[0] + r() * (area[2] - area[0]), z = area[1] + r() * (area[3] - area[1]); if (!free(x, z, y0, 0.35)) continue; if (Math.abs(x) < 4.2 && z > 7 && y0 === 0) continue; fn(x, z, y0); n++; } };
    const yard = [-22.5, -18.5, 22.5, 28.5], inside = [-11.6, -15.6, 11.6, -0.4];
    const cinder = (x, z, y) => { const a = r() * 6; this.obox('jersey', [x, y + 0.1, z], [0.39, 0.19, 0.19], a, { tile: 0.6, mat: 'concrete', round: 0.012 }); if (r() < 0.4) this.obox('jersey', [x + 0.05, y + 0.29, z], [0.39, 0.19, 0.19], a + (r() - 0.5) * 0.5, { tile: 0.6, collide: false, round: 0.012 }); };
    const plank = (x, z, y) => this.obox(r() < 0.5 ? 'pallet' : 'plywoodB', [x, y + 0.012, z], [0.1 + r() * 0.15, 0.022, 1.2 + r() * 1.8], r() * 6, { tile: 1.2, collide: false, rotZ: (r() - 0.5) * 0.06, round: 0.006 });
    const bucket = (x, z, y) => { const fall = r() < 0.4; this.cyl(r() < 0.5 ? 'cone' : 'drumBlue', [x, y + (fall ? 0.14 : 0.18), z], 0.15, 0.36, { r2: 0.13, seg: 12, collide: !fall, mat: 'plastic', rotX: fall ? Math.PI / 2 : 0, rotZ: fall ? r() * 6 : 0 }); };
    const sandbag = (x, z, y) => { for (let i = 0; i < 3 + Math.floor(r() * 4); i++) { const g = new THREE.SphereGeometry(0.3, 8, 6); g.scale(1, 0.32, 0.55); g.rotateY(r() * 6); g.translate(x + (r() - 0.5) * 0.8, y + 0.08 + Math.floor(i / 3) * 0.16, z + (r() - 0.5) * 0.5); this.add('fabricChair', g); } this.boxes.push({ min: [x - 0.55, y, z - 0.4], max: [x + 0.55, y + 0.35, z + 0.4], mat: 'cloth' }); };
    const mound = (x, z, y) => { const s = 0.8 + r() * 1.4; const g = new THREE.SphereGeometry(s, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.8 + r() * 0.35; p.setXYZ(i, p.getX(i) * k, p.getY(i) * 0.32 * k, p.getZ(i) * k); } g.computeVertexNormals(); g.translate(x, y - 0.03, z); this.add('gravel', g); };
    const tarp = (x, z, y) => { const g = new THREE.PlaneGeometry(1.4 + r(), 1.0 + r(), 8, 6); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.abs(Math.sin(p.getX(i) * 4 + p.getY(i) * 3)) * 0.08 + r() * 0.03); g.rotateX(-Math.PI / 2); g.rotateY(r() * 6); g.translate(x, y + 0.02, z); this.add('drumBlue', g); };
    const rebar = (x, z, y) => { for (let i = 0; i < 4; i++) this.cyl('metalDark', [x + (r() - 0.5) * 0.3, y + 0.02, z + (r() - 0.5) * 0.3], 0.008, 1.5 + r() * 2, { collide: false, seg: 4, rotX: Math.PI / 2, rotZ: r() * 0.3 }); };
    const can = (x, z, y) => this.cyl('metalGalv', [x, y + 0.035, z], 0.033, 0.12, { collide: false, seg: 8, rotX: Math.PI / 2, rotZ: r() * 6 });
    const brokenChair = (x, z, y) => { this.obox('fabricChair', [x, y + 0.2, z], [0.46, 0.06, 0.46], r() * 6, { tile: 1, collide: false, rotX: 1.3 }); this.cyl('metalDark', [x + 0.3, y + 0.05, z], 0.025, 0.5, { collide: false, rotZ: Math.PI / 2 }); };
    const cardboardSheet = (x, z, y) => this.obox('cardboardC', [x, y + 0.004, z], [0.6 + r() * 0.5, 0.006, 0.4 + r() * 0.4], r() * 6, { tile: 0.6, collide: false });
    const debrisPile = (x, z, y) => { for (let i = 0; i < 9; i++) this.obox(r() < 0.5 ? 'ceiling' : 'concrete', [x + (r() - 0.5) * 0.7, y + 0.02 + r() * 0.05, z + (r() - 0.5) * 0.7], [0.06 + r() * 0.25, 0.02 + r() * 0.05, 0.05 + r() * 0.2], r() * 6, { collide: false, tile: 0.6, rotX: (r() - 0.5) * 0.6, rotZ: (r() - 0.5) * 0.6 }); };
    place(26, yard, 0, cinder); place(16, yard, 0, plank); place(9, yard, 0, bucket); place(6, yard, 0, sandbag);
    place(7, yard, 0, mound); place(4, yard, 0, tarp); place(4, yard, 0, rebar); place(30, yard, 0, can);
    place(14, inside, FL, plank); place(8, inside, FL, bucket); place(10, inside, FL, cardboardSheet); place(12, inside, FL, debrisPile);
    place(4, inside, FL, brokenChair); place(20, inside, FL, can); place(8, inside, FL, cinder);
  }

  // 막힌 것 질의(규칙성과 반듯함, 2026-11-26): 레벨의 충돌 상자(벽, 담장 기둥, 하역장, 가구)를 1 m 칸에 나눠 두고,
  // xz 범위와 높이 y에 걸치는 상자를 돌려준다. 놓는 도구가 모두 이것 하나로 막힌 곳을 본다. 철망(얇은 것)과 땅·바닥판처럼 넓은 판은 뺀다
  blockQuery() {
    if (this._bq) return this._bq;
    const G = new Map(), K = (i, j) => (i + 2048) * 4096 + (j + 2048);
    for (const b of this.boxes) {
      if (b.thin || b.max[1] - b.min[1] < 0.05 || (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]) > 400) continue;
      for (let i = Math.floor(b.min[0]); i <= Math.floor(b.max[0]); i++) for (let j = Math.floor(b.min[2]); j <= Math.floor(b.max[2]); j++) {
        const k = K(i, j); if (!G.has(k)) G.set(k, []); G.get(k).push(b);
      }
    }
    this._bq = (x0, z0, x1, z1, y) => {
      const out = new Set();
      for (let i = Math.floor(x0); i <= Math.floor(x1); i++) for (let j = Math.floor(z0); j <= Math.floor(z1); j++) for (const b of G.get(K(i, j)) || []) {
        if (b.min[1] <= y && b.max[1] >= y && b.min[0] < x1 && b.max[0] > x0 && b.min[2] < z1 && b.max[2] > z0) out.add(b);
      }
      return out;
    };
    return this._bq;
  }

  // 놓인 것 정리(규칙성과 반듯함, 2026-11-26): 바닥 데칼(얼룩, 웅덩이), 낙엽, 종이, 전선은 각자 난수로 자리를 정한다.
  // 레벨을 다 지은 뒤 한 번에 막힌 것과 대조해, 막힌 것 안에 든 삼각형은 버리고 막힌 것의 옆면을 가로지르는 삼각형은 그 면에서 자른다.
  // 놓는 자리와 난수는 그대로라 다른 배치는 바뀌지 않는다. 이 단계가 없을 때 실내 낙엽 카드가 바깥벽을 뚫고 나와 벽 아랫단에 점선 같은 자국을 그렸다
  // flat: 바닥에 눕는 것(낙엽, 종이, 얼룩, 웅덩이). 잘린 조각이 받치는 것(바닥판, 상자 윗면, 땅) 위에 있지 않으면 버린다.
  // 어느 쪽을 남길지는 삼각형 무게중심이 정하는데, 실내 낙엽 부채꼴의 가는 삼각형은 중심이 벽 밖에 걸려 바깥 조각이 0.7 m 높이에 떠 있었다(뷰 06의 검은 줄)
  settleGeo(geo, flat = false) {
    const bq = this.blockQuery();
    const g = geo.index ? geo.toNonIndexed() : geo;
    const names = Object.keys(g.attributes), A = names.map((n) => g.attributes[n]), sz = A.map((a) => a.itemSize);
    const off = []; let w = 0; for (const s of sz) { off.push(w); w += s; }
    const po = off[names.indexOf('position')], P = g.attributes.position, out = names.map(() => []);
    let changed = false;
    for (let t = 0; t + 2 < P.count; t += 3) {
      let poly = [0, 1, 2].map((k) => { const v = []; A.forEach((a, ai) => { for (let c = 0; c < sz[ai]; c++) v.push(a.array[(t + k) * sz[ai] + c]); }); return v; });
      const xs = poly.map((v) => v[po]), ys = poly.map((v) => v[po + 1]), zs = poly.map((v) => v[po + 2]);
      const cx = (xs[0] + xs[1] + xs[2]) / 3, cy = (ys[0] + ys[1] + ys[2]) / 3 + 0.03, cz = (zs[0] + zs[1] + zs[2]) / 3;
      let cut = false;
      for (const b of bq(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), cy)) {
        const d = [b.min[0] - cx, cx - b.max[0], b.min[2] - cz, cz - b.max[2]], m = Math.max(...d);
        changed = true;
        if (m <= 0.005) { poly = []; break; }
        const k = d.indexOf(m), ax = po + (k < 2 ? 0 : 2), sg = k % 2 ? 1 : -1, pl = [b.min[0], b.max[0], b.min[2], b.max[2]][k];
        poly = clipPoly(poly, (q) => sg * (q[ax] - pl) - 0.003); cut = true;
        if (poly.length < 3) { poly = []; break; }
      }
      if (flat && cut && poly.length >= 3) {
        const e1 = [xs[1] - xs[0], ys[1] - ys[0], zs[1] - zs[0]], e2 = [xs[2] - xs[0], ys[2] - ys[0], zs[2] - zs[0]];
        const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
        if (Math.abs(ny) > 0.7 * Math.hypot(nx, ny, nz)) {
          const px = poly.reduce((a, v) => a + v[po], 0) / poly.length, py = poly.reduce((a, v) => a + v[po + 1], 0) / poly.length, pz = poly.reduce((a, v) => a + v[po + 2], 0) / poly.length;
          if (py - this.groundHeight(px, pz, py, 0, 0.05) > 0.12) poly = [];
        }
      }
      for (let k = 1; k + 1 < poly.length; k++) for (const v of [poly[0], poly[k], poly[k + 1]]) A.forEach((a, ai) => { for (let c = 0; c < sz[ai]; c++) out[ai].push(v[off[ai] + c]); });
    }
    if (!changed) return 0;
    names.forEach((n, ai) => geo.setAttribute(n, new THREE.BufferAttribute(new Float32Array(out[ai]), sz[ai])));
    // 같은 재질 칸의 다른 형상과 합칠 수 있게 색인을 둔다(합치는 형상은 모두 색인이 있거나 모두 없어야 한다)
    const nv = out[0].length / sz[0]; geo.setIndex(Array.from({ length: nv }, (_, i) => i));
    if (geo.attributes.normal) geo.attributes.normal.needsUpdate = true;
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    return 1;
  }
  settleLoose() {
    let n = 0;
    for (const k of ['paper', 'cable']) for (const geo of this.buckets.get(k) || []) n += this.settleGeo(geo, k === 'paper');
    // 낙엽은 나무 도구가, 얼룩과 웅덩이와 잡초는 레벨이 따로 메시로 둔다. 잡초와 전선은 서 있거나 걸려 있어 받침을 보지 않는다
    const loose = new Set([this.mats.stain, this.mats.puddle, this.mats.weeds]);
    for (const o of this.group.children) if (o.isMesh && (loose.has(o.material) || o.name === 'treeLitter')) n += this.settleGeo(o.geometry, o.material !== this.mats.weeds);
    return n;
  }

  // 개구부 모서리의 균열 데칼(규칙성과 반듯함, 2026-11-26). 모서리마다 있는 것은 아니고(위 모서리 65%, 창 아래 모서리 45%), 크기와 모양(아틀라스 칸 넷)은 자리의 해시로 정한다.
  // 시작점은 문틀 밖(문틀이 없는 회벽은 떨어져 나간 가장자리 밖)이다. 벽 끝, 천장과 바닥, 이웃 개구부를 넘지 않게 줄이고,
  // 가려진 면(외벽 두 겹 사이)은 면 앞의 점이 막힌 것 안에 드는지로 뺀다. 면의 굴곡(회벽 ±9 mm, 블록 ±4 mm)에 묻히지 않게 회벽은 10 mm, 블록은 7 mm 띄운다
  crackDecals() {
    const bq = this.blockQuery(), pos = [], nor = [], uv = [], idx = [];
    for (const s of this.crackSites || []) {
      const th = s.th, al = th === 2 ? 0 : 2, lift = s.key === 'plaster' ? 0.010 : 0.007;
      for (const [pl, sg] of [[s.lo, -1], [s.hi, 1]]) for (const o of s.ops) {
        const oa0 = o.c - o.w / 2, oa1 = o.c + o.w / 2;
        const corners = [[oa0, o.t, -1, 1], [oa1, o.t, 1, 1]];
        if (o.b > s.y0 + 0.2) corners.push([oa0, o.b, -1, -1], [oa1, o.b, 1, -1]);
        for (const [ca, cy, da, dy] of corners) {
          const hk = (n) => hash(Math.round(ca * 97) + 5000, Math.round(cy * 89) + Math.round(pl * 61) * 7 + (sg > 0 ? 3 : 0), 600 + n);
          if (hk(0) > (dy > 0 ? 0.65 : 0.45)) continue;
          const off = o.fr ? 0.06 : 0.13, sa = ca + da * off, sy = cy + dy * off * 0.5;
          let size = 0.45 + 0.65 * hk(1);
          const fits = (z) => {
            const ra = [Math.min(sa, sa + da * z), Math.max(sa, sa + da * z)], ry = [Math.min(sy, sy + dy * z), Math.max(sy, sy + dy * z)];
            if (ra[0] < s.a0 + 0.03 || ra[1] > s.a1 - 0.03 || ry[0] < Math.max(s.y0, FL) + 0.05 || ry[1] > s.y1 - 0.03) return false;
            return !s.ops.some((q) => q !== o && ra[0] < q.c + q.w / 2 + 0.03 && ra[1] > q.c - q.w / 2 - 0.03 && ry[0] < q.t + 0.03 && ry[1] > q.b - 0.03);
          };
          while (size >= 0.25 && !fits(size)) size *= 0.85;
          if (size < 0.25) continue;
          // 가려진 면이면 뺀다: 면 앞 3 cm, 균열 쪽으로 10 cm 들어간 점
          const tp = [0, 0, 0]; tp[th] = pl + sg * 0.03; tp[al] = sa + da * 0.1;
          if (bq(tp[0] - 0.001, tp[2] - 0.001, tp[0] + 0.001, tp[2] + 0.001, sy + dy * 0.1).size) continue;
          const k = Math.floor(hk(2) * 4), u0 = (k % 2) * 0.5, v0 = k < 2 ? 0.5 : 0;
          const V = (a, y) => { const w = [0, 0, 0]; w[th] = pl + sg * lift; w[al] = a; w[1] = y; return w; };
          const P = [V(sa, sy), V(sa + da * size, sy), V(sa + da * size, sy + dy * size), V(sa, sy + dy * size)];
          const U = [[u0, v0], [u0 + 0.5, v0], [u0 + 0.5, v0 + 0.5], [u0, v0 + 0.5]];
          const e1 = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], e2 = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
          const nth = (e1[(th + 1) % 3] * e2[(th + 2) % 3] - e1[(th + 2) % 3] * e2[(th + 1) % 3]) * sg;
          const n0 = pos.length / 3, N = [0, 0, 0]; N[th] = sg;
          for (let q = 0; q < 4; q++) { pos.push(...P[q]); nor.push(...N); uv.push(...U[q]); }
          if (nth > 0) idx.push(n0, n0 + 1, n0 + 2, n0, n0 + 2, n0 + 3); else idx.push(n0, n0 + 2, n0 + 1, n0, n0 + 3, n0 + 2);
        }
      }
    }
    this.crackCount = pos.length / 12;
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.add('crack', g, false);
  }

  // 낮은 상자의 윗면 높이 지도: 재질 셰이더가 하역장, 계단, 방호벽 옆면에 윗모서리에서 흘러내린 줄을 그릴 때 그 면의 윗모서리 높이를 읽는다.
  // 높이 1.6 m 이하, 넓이 40 m² 이하의 충돌 상자 윗면을 5 cm 칸에 굽는다(마당 전체, 0~1.6 m를 0~255로)
  bakeTops() {
    const X0 = -26, Z0 = -22, C = 0.05, NX = 1040, NZ = 1080, H = new Uint8Array(NX * NZ);
    for (const b of this.boxes) {
      if (b.thin || b.max[1] > 1.6 || b.max[1] < 0.03 || (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]) > 40) continue;   // 건물 바닥판처럼 넓은 판은 뺀다: 바깥벽 밑동에 같은 높이에서 시작하는 줄이 둘레 전체에 생긴다
      const v = Math.round(b.max[1] / 1.6 * 255);
      const i0 = Math.max(0, Math.ceil((b.min[0] - X0) / C - 0.5)), i1 = Math.min(NX - 1, Math.floor((b.max[0] - X0) / C - 0.5));
      const j0 = Math.max(0, Math.ceil((b.min[2] - Z0) / C - 0.5)), j1 = Math.min(NZ - 1, Math.floor((b.max[2] - Z0) / C - 0.5));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (H[j * NX + i] < v) H[j * NX + i] = v;
    }
    const tx = new THREE.DataTexture(H, NX, NZ, THREE.RedFormat); tx.needsUpdate = true;
    envUniforms.uSupH.value = tx; envUniforms.uSupB.value.set(X0, Z0, 1 / (NX * C), 1 / (NZ * C));
  }

  // 쌓임 지도(레벨 표면의 낡음, 2026-11-29): 먼지와 부스러기가 모이는 자리. 바닥 평면 5 cm 칸(bakeTops와 같은 격자).
  //  굴러간 것은 벽과 물건 밑동에 멈추고, 쓸려 간 것은 구석에 쌓이며, 바깥 흙은 문을 지나 문턱 둘레에 묻어 들어온다.
  //  이전에는 놓는 도구가 밑동 0.35 m 안을 일부러 피해 고른 난수로 놓았고, 바닥 셰이더는 밑동과 구석을 몰라 '고른 바탕 위에 흩은 덩어리'로 읽혔다(critic 66~68).
  //  O 막힘(그 칸의 바닥에 선 것: 벽, 물건, 낮은 단), D 밑동까지의 거리(m), E 둘러싸인 정도(12방향으로 0.6 m 안의 밑동을 찾아 가까이 막힌 방향이 많을수록 크다.
  //  트인 바닥 0, 곧은 벽 밑 약 0.5, 구석 약 0.75), T 문턱(문 개구부에서 0.7 m마다 1/e).
  //  재질 셰이더(uAccM: r E, g D/1.275 m, b T)가 바닥의 먼지막·잔 부스러기·문턱의 흙과 밑동의 때 띠를 그리고, 놓는 도구(clutter, 실내 낙엽, 바닥의 종이)가 같은 값으로 자리를 고른다
  bakeAccum() {
    const X0 = -26, Z0 = -22, C = 0.05, NX = 1040, NZ = 1080, N = NX * NZ;
    const O = new Uint8Array(N);
    for (const b of this.boxes) {
      if ((b.max[0] - b.min[0]) * (b.max[2] - b.min[2]) > 400) continue;   // 땅과 넓은 판
      const fy = this.insideBuilding((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2) ? FL : 0;
      if (b.min[1] > fy + 0.12 || b.max[1] < fy + 0.12) continue;          // 그 자리 바닥에 서서 12 cm 넘게 솟은 것만
      const i0 = Math.max(0, Math.floor((b.min[0] - X0) / C)), i1 = Math.min(NX - 1, Math.floor((b.max[0] - X0) / C));
      const j0 = Math.max(0, Math.floor((b.min[2] - Z0) / C)), j1 = Math.min(NZ - 1, Math.floor((b.max[2] - Z0) / C));
      for (let j = j0; j <= j1; j++) O.fill(1, j * NX + i0, j * NX + i1 + 1);
    }
    // 거리 변환(앞뒤 두 번 훑기, 이웃 1과 √2. 칸 단위)
    const D = new Float32Array(N), S2 = Math.SQRT2;
    for (let k = 0; k < N; k++) D[k] = O[k] ? 0 : 1e6;
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i; let d = D[k];
      if (i > 0) d = Math.min(d, D[k - 1] + 1);
      if (j > 0) { d = Math.min(d, D[k - NX] + 1); if (i > 0) d = Math.min(d, D[k - NX - 1] + S2); if (i < NX - 1) d = Math.min(d, D[k - NX + 1] + S2); }
      D[k] = d;
    }
    for (let j = NZ - 1; j >= 0; j--) for (let i = NX - 1; i >= 0; i--) {
      const k = j * NX + i; let d = D[k];
      if (i < NX - 1) d = Math.min(d, D[k + 1] + 1);
      if (j < NZ - 1) { d = Math.min(d, D[k + NX] + 1); if (i < NX - 1) d = Math.min(d, D[k + NX + 1] + S2); if (i > 0) d = Math.min(d, D[k + NX - 1] + S2); }
      D[k] = d;
    }
    // 둘러싸인 정도: 밑동 0.6 m 안의 칸만 12방향으로 훑는다
    const E = new Uint8Array(N), R = 12, NR = 12, off = [];
    for (let a = 0; a < NR; a++) { const c = Math.cos(a * Math.PI * 2 / NR), s = Math.sin(a * Math.PI * 2 / NR); for (let t = 1; t <= R; t++) off.push(Math.round(c * t), Math.round(s * t)); }
    for (let j = R; j < NZ - R; j++) for (let i = R; i < NX - R; i++) {
      const k = j * NX + i; if (O[k] || D[k] > R) continue;
      let sum = 0;
      for (let a = 0; a < NR; a++) for (let t = 1; t <= R; t++) { const q = (a * R + t - 1) * 2; if (O[k + off[q + 1] * NX + off[q]]) { sum += 1 - (t - 1) / R; break; } }
      E[k] = Math.round(sum / NR * 255);
    }
    // 막힌 칸의 가장자리에는 이웃한 트인 칸의 값을 넣는다(두 칸 깊이). 셰이더가 벽면 바로 앞을 쌍선형으로 읽을 때 막힌 칸의 0과 섞여 밑동의 값이 반으로 줄었다
    for (let pass = 0; pass < 2; pass++) {
      const src = E.slice();
      for (let j = 1; j < NZ - 1; j++) for (let i = 1; i < NX - 1; i++) {
        const k = j * NX + i; if (!O[k] || src[k]) continue;
        const m = Math.max(src[k - 1], src[k + 1], src[k - NX], src[k + NX]); if (m) E[k] = m;
      }
    }
    // 문턱: 바닥에 닿은 개구부(문). 바깥벽은 안쪽 회벽의 개구부가 문턱 높이(FL)에서 시작한다
    const T = new Uint8Array(N), doors = [];
    for (const s of this.crackSites || []) for (const o of s.ops) if (o.b <= s.y0 + 0.05) {
      const m = (s.lo + s.hi) / 2;
      doors.push(s.th === 0 ? [m, o.c - o.w / 2, m, o.c + o.w / 2] : [o.c - o.w / 2, m, o.c + o.w / 2, m]);
    }
    for (const [ax, az, bx, bz] of doors) {
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - 2.5 - X0) / C)), i1 = Math.min(NX - 1, Math.floor((Math.max(ax, bx) + 2.5 - X0) / C));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - 2.5 - Z0) / C)), j1 = Math.min(NZ - 1, Math.floor((Math.max(az, bz) + 2.5 - Z0) / C));
      const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = X0 + (i + 0.5) * C, z = Z0 + (j + 0.5) * C, u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
        const v = Math.round(255 * Math.exp(-Math.hypot(x - ax - ex * u, z - az - ez * u) / 0.7)), k = j * NX + i;
        if (v > T[k]) T[k] = v;
      }
    }
    const A = new Uint8Array(N * 4);
    for (let k = 0; k < N; k++) { A[k * 4] = E[k]; A[k * 4 + 1] = Math.min(255, Math.round(D[k] * C / 1.275 * 255)); A[k * 4 + 2] = T[k]; A[k * 4 + 3] = O[k] ? 255 : 0; }
    const tx = new THREE.DataTexture(A, NX, NZ, THREE.RGBAFormat); tx.magFilter = THREE.LinearFilter; tx.minFilter = THREE.LinearFilter; tx.needsUpdate = true;
    envUniforms.uAccM.value = tx; envUniforms.uSupB.value.set(X0, Z0, 1 / (NX * C), 1 / (NZ * C));
    this.accum = { X0, Z0, C, NX, NZ, O, D, E, T, doors: doors.length };
  }
  // 쌓임 지도 읽기: e 둘러싸인 정도(0~1), d 밑동까지의 거리(m), t 문턱(0~1), o 막힘
  accAt(x, z) {
    const a = this.accum; if (!a) return { e: 0, d: 9, t: 0, o: 0 };
    const i = Math.floor((x - a.X0) / a.C), j = Math.floor((z - a.Z0) / a.C);
    if (i < 1 || j < 1 || i >= a.NX - 1 || j >= a.NZ - 1) return { e: 0, d: 9, t: 0, o: 0 };
    const k = j * a.NX + i;
    return { e: a.E[k] / 255, d: a.D[k] * a.C, t: a.T[k] / 255, o: a.O[k] };
  }
  // 가장 가까운 밑동 쪽 단위 벡터(거리의 기울기를 거슬러). 트인 곳에서도 가장 가까운 밑동을 가리킨다
  accDir(x, z) {
    const a = this.accum; if (!a) return [1, 0];
    const i = Math.floor((x - a.X0) / a.C), j = Math.floor((z - a.Z0) / a.C);
    if (i < 1 || j < 1 || i >= a.NX - 1 || j >= a.NZ - 1) return [1, 0];
    const k = j * a.NX + i, gx = a.D[k - 1] - a.D[k + 1], gz = a.D[k - a.NX] - a.D[k + a.NX], l = Math.hypot(gx, gz);
    return l > 1e-6 ? [gx / l, gz / l] : [1, 0];
  }

  // y(진행 0~1): 단계 사이에 부르는 함수. 화면을 한 번 그리게 하는 약속을 돌려주면 그동안 진행률과 문구가 바뀐다
  async finish(y = () => {}) {
    // 바깥벽 창턱을 재질 셰이더에 알린다(창턱 밑 빗물 줄)
    { const U = envUniforms.uSill.value; let n = 0; for (const o of this.extOps || []) { if (o.b < FL + 0.1 || n >= U.length) continue; U[n++].set(o.at + (o.ax === 'z' ? 1000 : 0), o.c - o.w / 2, o.c + o.w / 2, o.b); } for (; n < U.length; n++) U[n].set(0, 0, 0, -99); }
    // 단계별 시간(ms): 로딩이 길어지면 어디서 늘었는지 본다(window.__bc.game().level.finishMs)
    const fm = this.finishMs = {}; let ft = performance.now();
    const lap = (k) => { const t = performance.now(); fm[k] = Math.round(t - ft); ft = t; };
    this.bakeAccum(); lap('accum');
    this.driftPapers();
    this.clutter();
    this.exteriorDetails();
    this.missingTiles();
    this.wallClutter(); lap('clutter'); await y(0.15);
    this.buildBoxes(); lap('buildBoxes'); await y(0.45);
    this.scatterLitter(); lap('litter');
    for (const m of this.trees.meshes()) this.group.add(m);
    lap('trees'); await y(0.55);
    this.settleLoose(); lap('settle');
    this.bakeTops(); lap('bakeTops');
    this.crackDecals(); lap('cracks'); await y(0.65);
    { const tc = this.trees.casterGeometry(); if (tc) this.casterGeos.push({ key: 'treeBark', geo: tc }); }
    for (const [k, list] of this.buckets) {
      if (!list.length) continue;
      // 재질마다 하나로 합치고, 삼각형이 많은 덩어리는 공간으로 나눈다(chunk.js). 화면에 걸리지 않는 쪽은 컬링으로 빠진다
      for (const part of splitGeometry(mergeGeometries(list, false))) {
        const mesh = new THREE.Mesh(part, this.mats[k]);
        mesh.name = k;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
      }
    }
    this.buckets.clear(); lap('merge'); await y(0.8);
    // 빛을 가리는 메시(빛 굽기용): 형상 도구를 거치지 않은 반듯한 상자와 그 밖의 도형. 멀리 있는 것은 형광등을 가릴 일이 없다
    const posOnly = (g) => { const n = new THREE.BufferGeometry(); n.setAttribute('position', g.attributes.position); n.setIndex(g.index); return n; };
    const far = ['treeBark', 'grass'];
    this.casters = [new THREE.Mesh(mergeGeometries(this.casterGeos.map(c => posOnly(c.geo)), false))];
    this.nearCasters = [new THREE.Mesh(mergeGeometries(this.casterGeos.filter(c => !far.includes(c.key) && !c.key.startsWith('bg')).map(c => posOnly(c.geo)), false))];
    this.casterGeos = null;
    // 탄의 길: 보이는 삼각형의 BVH(bullettrace.js)
    this.trace = new BulletTrace(this.group); lap('casters+trace'); await y(0.9);
    // 품질 낮음: 형광등 일부 끔(광원 수를 줄임)
    this.buildNav();
    this.buildSpots(); lap('nav');
  }

  // ---- 형상 도구 적용 ----
  // 상자 하나가 어떤 방식으로 닳는지. null이면 반듯한 상자 그대로 둔다
  wearKind(s) {
    const kind = WEAR_KEYS[s.key]; if (!kind) return null;
    const size = s.m ? s.h.map(v => v * 2) : [0, 1, 2].map(a => s.max[a] - s.min[a]);
    const c = s.m ? [s.m.elements[12], s.m.elements[13], s.m.elements[14]] : [0, 1, 2].map(a => (s.min[a] + s.max[a]) / 2);
    const mn = Math.min(...size), mx = Math.max(...size);
    if (kind === 'ground') return mx > 8 && Math.abs(c[0]) < 27 && c[2] > -23 && c[2] < 33 ? { kind, lite: false } : null;   // 마당의 땅과 포장
    if (mx < 0.1 || mn < 0.004) return null;                            // 종이, 캔 같은 잔것
    if (Math.abs(c[0]) > 27 || c[2] < -23 || c[2] > 33) return null;    // 담장 밖
    if (s.key === 'ceiling' && mx > 1.2) return null;                   // 천장 판 전체
    return { kind, lite: mn < 0.035 || mx < 0.45 };
  }
  // 넓고 얇은 판은 규격 크기(1.22 m)로 나눠 이음을 두고 판마다 조금씩 휘게 한다. 길고 가는 석재(갓돌)는 토막으로 나눈다
  splitSpec(s, kind) {
    if (s.m) return [s];
    const size = [0, 1, 2].map(a => s.max[a] - s.min[a]);
    // 개구부에 닿아 파손되는 회벽: 파손이 있는 끝 0.7 m를 따로 떼어 촘촘한 격자로 만든다(벽 전체를 촘촘하게 하면 삼각형이 너무 많다).
    // 조각 사이의 이음 면은 만들지 않고, 형상 도구는 원래 상자의 나머지를 막힌 것으로 본다(parentBox)
    if (s.erode && s.erode.length) {
      const ends = s.erode.filter(z => z.ax !== 1);
      if (!ends.length) return [s];
      const ax = ends[0].ax, SW = 0.7, zl = ends.find(z => z.side < 0), zh = ends.find(z => z.side > 0);
      const cuts = [s.min[ax]];
      if (zl && size[ax] > SW * 1.6) cuts.push(s.min[ax] + SW);
      if (zh && size[ax] > SW * 1.6) cuts.push(s.max[ax] - SW);
      cuts.push(s.max[ax]);
      if (cuts.length === 2) return [s];
      const out = [];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const min = [...s.min], max = [...s.max]; min[ax] = cuts[i]; max[ax] = cuts[i + 1];
        const er = s.erode.filter(z => (z.side < 0 && i === 0) || (z.side > 0 && i === cuts.length - 2));
        const skip = []; if (i > 0) skip.push([ax, -1]); if (i < cuts.length - 2) skip.push([ax, 1]);
        out.push({ ...s, min, max, erode: er, skip, parentBox: { min: s.min, max: s.max } });
      }
      return out;
    }
    const hsh = (i, k) => { let n = Math.imul((Math.round(s.min[0] * 97) * 31 + Math.round(s.min[2] * 89) * 17 + Math.round(s.min[1] * 83) + i * 7919 + k * 104729) | 0, 0x9e3779b1); n ^= n >>> 15; n = Math.imul(n, 0x85ebca6b); n ^= n >>> 13; return (n >>> 0) / 4294967296; };
    const piece = (min, max, rx, ry, rz, off, extra) => {
      const c = new THREE.Vector3((min[0] + max[0]) / 2 + off[0], (min[1] + max[1]) / 2 + off[1], (min[2] + max[2]) / 2 + off[2]);
      const m = new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
      return { ...s, min: undefined, max: undefined, m, h: [0, 1, 2].map(a => (max[a] - min[a]) / 2), ...extra };
    };
    // 바닥에 놓인 소품(사물함, 캐비닛, 접수대, 종이 상자, 실외기)은 줄 맞춰 반듯하게 놓여 있지 않다. 조금씩 돌아가고 기울어 있다
    const onFloor = Math.abs(s.min[1] - FL) < 0.03 || Math.abs(s.min[1]) < 0.03;
    if (onFloor && PROP_KEYS.includes(s.key) && size[1] >= 0.2 && size[1] <= 2.3 && Math.min(size[0], size[2]) >= 0.25 && Math.max(size[0], size[2]) <= 2.6) {
      const k = kind === 'soft' ? 2.2 : 1;
      return [piece(s.min, s.max, (hsh(0, 22) - 0.5) * 0.018 * k, (hsh(0, 21) - 0.5) * 0.07, (hsh(0, 23) - 0.5) * 0.018 * k, [0, 0, 0], kind === 'soft' ? { warp: crushWarp(size.map(v => v / 2), (n) => hsh(0, 30 + n)) } : {})];
    }
    const t = size[0] < size[2] ? 0 : 2, u = 2 - t;   // 얇은 축과 가로축
    // 문짝: 벽에 딱 붙어 있지 않고 조금 벌어져 있고, 경첩이 늘어져 한쪽으로 처져 있다
    if (s.key === 'doorPaint' && size[t] <= 0.07 && size[1] >= 1.6) {
      const ajar = (0.03 + hsh(0, 51) * 0.09) * (hsh(0, 52) < 0.5 ? -1 : 1), droop = (hsh(0, 53) - 0.5) * 0.03;
      return [piece(s.min, s.max, t === 0 ? droop : 0, ajar, t === 2 ? droop : 0, [0, -0.004, 0], {})];
    }
    if (kind === 'wood' && size[t] <= 0.07 && size[1] >= 1.0 && size[u] >= 1.3) {
      const n = Math.ceil(size[u] / 1.22), out = [];
      for (let i = 0; i < n; i++) {
        const min = [...s.min], max = [...s.max];
        min[u] = s.min[u] + size[u] * i / n + (i ? 0.004 : 0); max[u] = s.min[u] + size[u] * (i + 1) / n - (i < n - 1 ? 0.004 : 0);
        const bow = (hsh(i, 1) < 0.5 ? -1 : 1) * (0.012 + hsh(i, 1) * 0.02), ph = hsh(i, 2) * 6, hu = (max[u] - min[u]) / 2, hy = size[1] / 2;
        const off = [0, 0, 0]; off[t] = (hsh(i, 3) - 0.5) * 0.008;
        const lean = (hsh(i, 4) - 0.5) * 0.036, yaw = (hsh(i, 5) - 0.5) * 0.024;
        // 판이 휜다: 가운데가 불룩하고, 묶이지 않은 위쪽으로 갈수록 더 벌어진다
        const warp = (x, y, z) => { const p = [x, y, z]; p[t] += bow * Math.cos(p[u] / hu * 1.5708) * (0.75 + 0.25 * Math.sin(y / hy * 1.3 + ph)) + bow * 0.25 * (y / hy + 1); return p; };
        out.push(piece(min, max, t === 2 ? lean : 0, yaw, t === 0 ? lean : 0, off, { warp }));
      }
      return out;
    }
    const long = size[0] > size[2] ? 0 : 2, w = 2 - long;
    // 걸레받이처럼 길고 얇은 띠: 토막으로 나뉘어 있고, 여섯 토막에 하나는 떨어져 나갔고, 가끔 한쪽이 벽에서 들떠 있다
    if (s.key === 'skirt' && size[long] >= 1.2) {
      const out = []; let a = s.min[long], i = 0;
      while (a < s.max[long] - 0.05) {
        const b = a + Math.min(s.max[long] - a, 1.3 + hsh(i, 61) * 1.4), e = hsh(i, 62);
        const min = [...s.min], max = [...s.max]; min[long] = a + 0.003; max[long] = b - 0.003;
        if (e > 0.17) { const loose = e > 0.86 ? (hsh(i, 63) - 0.5) * 0.1 : 0; out.push(piece(min, max, 0, loose, 0, [0, 0, 0], {})); }
        a = b; i++;
      }
      return out;
    }
    if (kind === 'metal' && size[long] >= 4 && size[1] <= 0.15 && size[w] <= 0.15) {
      const out = []; let a = s.min[long], i = 0;
      while (a < s.max[long] - 0.05) {
        const b = a + Math.min(s.max[long] - a, 2.4 + hsh(i, 41) * 1.1), hl = (b - a) / 2;
        const min = [...s.min], max = [...s.max]; min[long] = a + 0.004; max[long] = b - 0.004;
        const sag = 0.015 + hsh(i, 42) * 0.045, droop = hsh(i, 43) < 0.22 ? (0.07 + hsh(i, 44) * 0.15) * (hsh(i, 45) < 0.5 ? -1 : 1) : (hsh(i, 46) - 0.5) * 0.02;
        // 가운데가 처진다. 고정이 풀린 토막은 한쪽 끝을 축으로 늘어진다(끝이 내려간 만큼 중심을 내린다)
        const warp = (x, y, z) => { const t = (long === 0 ? x : z) / hl; return [x, y - sag * (1 - t * t), z]; };
        out.push(piece(min, max, long === 2 ? droop : 0, 0, long === 0 ? droop : 0, [0, -Math.abs(Math.sin(droop)) * hl, 0], { warp }));
        a = b; i++;
      }
      return out;
    }
    if (kind === 'masonry' && size[long] >= 4 && size[1] <= 0.4 && size[w] <= 0.4) {
      const out = []; let a = s.min[long], i = 0;
      while (a < s.max[long] - 0.05) {
        const b = a + Math.min(s.max[long] - a, 0.85 + hsh(i, 1) * 0.5), e = hsh(i, 2);
        const min = [...s.min], max = [...s.max]; min[long] = a + 0.002; max[long] = b - 0.002;
        if (e > 0.1) {   // 열 토막에 하나는 빠져 있다
          const loose = e > 0.78;   // 다섯 토막에 하나는 들떠서 비뚤다
          const off = [0, (hsh(i, 3) - 0.5) * 0.012 + (loose ? 0.01 + hsh(i, 7) * 0.03 : 0), 0]; off[w] = (hsh(i, 4) - 0.5) * (loose ? 0.12 : 0.012);
          const tilt = (hsh(i, 5) - 0.5) * (loose ? 0.22 : 0.02), yaw = (hsh(i, 6) - 0.5) * (loose ? 0.14 : 0.01);
          out.push(piece(min, max, long === 2 ? tilt * 0.3 : tilt, yaw, long === 0 ? tilt * 0.3 : tilt, off, {}));
        } else (this.fallen = this.fallen || []).push({ min, max, long, w, seed: Math.round(min[long] * 100) * 7 + Math.round(min[w] * 100) });
        a = b; i++;
      }
      return out;
    }
    return [s];
  }
  buildBoxes() {
    const tool = new WearTool({ high: 1, medium: 1.5, low: 2.4 }[this.quality] || 1);
    for (const s of this.specs) s.self = tool.addSolid(s);
    const stat = {};   // 재질별 삼각형 수(살펴보기용)
    const low = this.quality === 'low';
    this.wornStat = {};   // 재질별 [닳음 표시가 있는 꼭짓점, 전체 꼭짓점] (살펴보기용)
    for (const s of this.specs) {
      const plain = cleanGeo(s.m ? boxGeometry(s.h.map(v => -v), s.h, s.tile, s.m) : boxGeometry(s.min, s.max, s.tile));
      this.casterGeos.push({ key: s.key, geo: plain });
      // 천장 판: 타일마다 처지고 기운 정도가 다르다
      if (s.key === 'ceiling' && !s.m && Math.max(s.max[0] - s.min[0], s.max[2] - s.min[2]) > 1.2) {
        const cg = ceilingTiles(s, this.tileHoles); this.add(s.key, cg, false);
        for (const [i, k] of cg.userData.gone) {
          const gx = (i + 0.5) * 0.6, gz = (k + 0.5) * 0.6, hs = (n) => hash(i * 31 + k, n, 77);
          this.add('trash', boxGeometry([gx - 0.29, s.min[1] + 0.012, gz - 0.29], [gx + 0.29, s.min[1] + 0.025, gz + 0.29], 2), false);
          const hanging = hs(13) < 0.3;
          if (hanging) {
            // 한쪽 변에 걸려 늘어진 타일: 걸린 변을 축으로 50~85° 돌아 있다
            const a = 0.9 + hs(14) * 0.6, ax = hs(15) < 0.5, sg = hs(16) < 0.5 ? -1 : 1, d = 0.29 * (1 - Math.cos(a));
            const m = new THREE.Matrix4().compose(new THREE.Vector3(gx + (ax ? 0 : sg * d), s.min[1] - 0.29 * Math.sin(a), gz + (ax ? sg * d : 0)), new THREE.Quaternion().setFromEuler(new THREE.Euler(ax ? -sg * a : 0, 0, ax ? 0 : sg * a)), new THREE.Vector3(1, 1, 1));
            // 뒷면(원래 윗면)은 먼지 낀 섬유판이라 어둡고, 앞면도 물이 새서 떨어진 타일이라 얼룩져 있다. 빛 굽기에 넣어 벽과 천장에 그림자를 드리운다
            this.add('ceiling', tool.build({ key: 'ceiling', m, h: [0.29, 0.008, 0.29], tile: 2.4, lite: true, uvo: 0.3, wearAdd: (x, y) => (y > 0 ? -0.95 : -0.4) }, WEAR.plaster), true);
          }
          // 떨어진 타일은 그 밑 바닥에 두 조각으로 깨져 있다(가구 위로 떨어진 것은 두지 않는다)
          if (tool.solid(gx, FL + 0.3, gz, -1) || tool.solid(gx, FL + 1.0, gz, -1)) continue;
          for (let q = hanging ? 1 : 0; q < 2; q++) {
            const hz = hanging ? 0.05 + hs(1) * 0.04 : (q ? 0.1 + hs(1) * 0.05 : 0.15 + hs(2) * 0.04), px = gx + (hs(3 + q) - 0.5) * 0.5, pz = gz + (hs(5 + q) - 0.5) * 0.5;
            if (tool.solid(px, FL + 0.3, pz, -1)) continue;
            const m = new THREE.Matrix4().compose(new THREE.Vector3(px, FL + 0.011 + q * 0.004, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler((hs(7 + q) - 0.5) * 0.05, hs(9 + q) * 6.28, (hs(11 + q) - 0.5) * 0.05)), new THREE.Vector3(1, 1, 1));
            this.add('ceiling', tool.build({ key: 'ceiling', m, h: [0.29, 0.008, hz], tile: 2.4, lite: true, uvo: 0.3 }, WEAR.plaster), false);
          }
        }
        continue;
      }
      // 벽과 기둥의 밑동: 바닥과 만나는 선을 따라 흙과 먼지가 쌓여 있다(건물 안은 먼지, 밖은 흙과 자갈)
      //  땅(0 m 아래)이나 실내 바닥(FL)에 선 상자만이다. 이전에는 문과 창 위의 벽(상인방)에도 붙어 문 높이 공중에 흙 턱이 떠 있었다(검사 (충1), 2026-12-05)
      if (!s.m && (s.key === 'plaster' || s.key === 'block' || s.key === 'concrete') && s.max[1] - s.min[1] >= 0.8 && Math.abs((s.min[0] + s.max[0]) / 2) < 27 && (s.min[1] < 0.05 || Math.abs(s.min[1] - FL) < 0.05)) {
        const inside = this.insideBuilding((s.min[0] + s.max[0]) / 2, (s.min[2] + s.max[2]) / 2) && s.min[1] > 0.3;
        const fg = tool.fillet(s, inside ? { hMax: 0.09, tile: 3, dark: 0.8 } : { hMax: 0.2, tile: 3, dark: 0.45 });
        if (fg) this.add(inside ? 'concrete' : 'gravel', fg, false);
      }
      // 놓인 조각: 크기와 상관없이 깨진 덩어리로 만든다(품질 낮음은 반듯한 상자). 이전에는 10 cm 아래 조각이 형상 도구를 건너뛰었다
      if (s.frag) {
        if (low) { this.add(s.key, plain, false); continue; }
        const t0 = tool.tris, kind = WEAR_KEYS[s.key] === 'wood' ? 'wood' : WEAR_KEYS[s.key] === 'plaster' ? 'plaster' : 'masonry';
        this.add(s.key, tool.build({ ...s, lite: true, warp: fragWarp(s.h, s.frag) }, WEAR[kind]), false);
        stat.frag = (stat.frag || 0) + tool.tris - t0; continue;
      }
      const w = this.wearKind(s);
      // 품질 낮음: 작은 것과 얇은 것은 반듯한 상자 그대로 두고, 나머지도 모서리만 깎는다(이 빠짐, 면의 굴곡 없음). 땅의 굴곡은 남긴다
      if (!w || (low && w.lite)) { this.add(s.key, plain, false); continue; }
      const t0 = tool.tris;
      for (const piece of this.splitSpec(s, w.kind)) {
        piece.lite = w.lite || (low && w.kind !== 'ground');
        if (s.key === 'contBlue' || s.key === 'contRust') piece.reliefK = 3; else if (s.key === 'locker') piece.reliefK = 1.6;
        if (piece.erode && piece.erode.length && !low && !piece.m && !piece.warp) { const ew = erodeWarp(piece); piece.warp = ew; piece.coreAt = ew.core; }
        // 방호벽: 상자 셋을 쌓은 계단 모양이 아니라 아래가 넓고 위로 갈수록 좁아지는 비탈면이다(아래 상자 0.6 → 0.34 m, 가운데 상자 0.34 → 0.24 m)
        if (s.key === 'jersey' && piece.m && piece.h[2] >= 1 && !piece.warp && !low) {
          const hx = piece.h[0], hy = piece.h[1];
          if (hx > 0.25) piece.warp = (x, y, z) => [x * (1 - 0.43 * (y / hy * 0.5 + 0.5)), y, z];
          else if (hx > 0.12) piece.warp = (x, y, z) => [x * (1.14 - 0.34 * (y / hy * 0.5 + 0.5)), y, z];
        }
        // 선반 위의 종이 상자처럼 돌려 놓은 무른 상자도 눌려 있다
        // 바닥에 눕힌 판자는 휘고 비틀린다. 휨이 보이도록 길이 방향을 나눈다(lite는 한 칸이다)
        if (s.board && !low && piece.m) { piece.warp = boardWarp(piece.h, s.board); piece.lite = false; }
        if (w.kind === 'soft' && !piece.warp && !w.lite && piece.m) { const e = piece.m.elements, sd = Math.round(e[12] * 131 + e[13] * 71 + e[14] * 37); piece.warp = crushWarp(piece.h, (n) => hash(sd, n, 9)); }
        const wg = tool.build(piece, WEAR[w.kind]); this.add(s.key, wg, false);
        const wa = wg.attributes.aWear.array, wk = wg.attributes.aCore.array; let wn = 0, wc = 0; for (let i = 0; i < wa.length; i++) { if (Math.abs(wa[i]) > 0.2) wn++; if (wk[i] > 10) wc++; }
        const ws = (this.wornStat[s.key] = this.wornStat[s.key] || [0, 0, 0]); ws[0] += wn; ws[1] += wa.length; ws[2] += wc;
      }
      if (s.erode && s.erode.length && !low) this.rubble(s, tool);
      stat[s.key] = (stat[s.key] || 0) + tool.tris - t0;
    }
    // 빠진 갓돌: 벽 바깥 땅에 떨어져 있다(반은 두 동강)
    for (const f of (low ? [] : this.fallen || [])) {
      const r = (k) => hash(f.seed, k, 57), cw = (f.min[f.w] + f.max[f.w]) / 2, cl = (f.min[f.long] + f.max[f.long]) / 2;
      const q = [0, 0, 0]; q[f.long] = cl; q[f.w] = cw + 0.8; const out = !this.insideBuilding(q[0], q[2]) ? 1 : -1;
      const len = f.max[f.long] - f.min[f.long], hy = (f.max[1] - f.min[1]) / 2, hw = (f.max[f.w] - f.min[f.w]) / 2, n = r(1) < 0.5 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const p = [0, 0, 0]; p[f.long] = cl + (r(2 + i) - 0.5) * 1.2; p[f.w] = cw + out * (0.45 + r(4 + i) * 0.9);
        if (tool.solid(p[0], 0.06, p[2], -1) && tool.solid(p[0], 0.25, p[2], -1)) continue;
        const hh = [len / 2 / n * (0.85 + 0.1 * r(6 + i)), hy, hw]; if (f.long === 2) { const tmp = hh[0]; hh[0] = hh[2]; hh[2] = tmp; }
        const m = new THREE.Matrix4().compose(new THREE.Vector3(p[0], 0.02 + hy * 0.9, p[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler((r(8 + i) - 0.5) * 0.25, r(10 + i) * 6.28, (r(12 + i) - 0.5) * 0.25)), new THREE.Vector3(1, 1, 1));
        this.add('concrete', tool.build({ key: 'concrete', m, h: hh, tile: 2 }, WEAR.masonry), false);
      }
    }
    this.wearTris = tool.tris; this.wearStat = stat;
  }
  // 떨어진 것: 파손된 개구부 밑 바닥에 회벽 조각과 블록 부스러기가 흩어져 있다(파손이 보통 이상인 개구부만)
  rubble(s, tool) {
    const c = [0, 1, 2].map(a => (s.min[a] + s.max[a]) / 2), h = [0, 1, 2].map(a => (s.max[a] - s.min[a]) / 2);
    for (const z of s.erode) {
      const t = 3 - z.ax - z.along, sev = zoneSev(z, c[t]); if (sev < 0.5) continue;
      const sd = (hash(Math.round(z.oc * 100), Math.round(c[t] * 100), z.ax * 7 + (z.side > 0 ? 1 : 0)) * 1e9) | 0, n = Math.round(2 + 5 * sev * hash(sd, 0, 1));
      for (let i = 0; i < n; i++) {
        const r = (k) => hash(sd, i, k), p = [0, 0, 0];
        if (z.ax !== 1) { p[z.ax] = c[z.ax] + z.side * (h[z.ax] + r(1) * 0.3 - 0.22); p[t] = c[t] + (r(2) < 0.5 ? -1 : 1) * (h[t] + 0.03 + r(3) ** 1.5 * 0.4); }
        else { p[z.along] = z.lo + 0.1 + r(1) * Math.max(0, z.hi - z.lo - 0.2); p[t] = c[t] + (r(2) - 0.5) * 2 * (h[t] + 0.3); }
        const y0 = this.insideBuilding(p[0], p[2]) ? FL : 0.02;   // 건물 안은 바닥, 밖은 땅
        if (tool.solid(p[0], y0 + 0.03, p[2], -1) || !tool.solid(p[0], y0 - 0.03, p[2], -1)) continue;
        const plate = r(4) < 0.45;   // 회벽 조각(얇고 넓다) 또는 블록 부스러기
        const hh = plate ? [0.03 + r(5) * 0.06, 0.004 + r(6) * 0.004, 0.025 + r(7) * 0.05] : [0.015 + r(5) * 0.04, 0.012 + r(6) * 0.022, 0.015 + r(7) * 0.035];
        const m = new THREE.Matrix4().compose(new THREE.Vector3(p[0], y0 + hh[1] * 0.8, p[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler((r(8) - 0.5) * (plate ? 0.15 : 0.6), r(9) * 6.28, (r(10) - 0.5) * (plate ? 0.15 : 0.6))), new THREE.Vector3(1, 1, 1));
        // 깨진 덩어리 형상은 부스러기 더미의 조각과 같은 도구(fragWarp)로 만든다
        this.add(plate ? 'plaster' : 'concrete', tool.build({ key: plate ? 'plaster' : 'concrete', m, h: hh, tile: 0.6, lite: true, warp: fragWarp(hh, sd * 7 + i), shade: -0.45 * r(11) }, plate ? WEAR.plaster : WEAR.masonry), false);
      }
    }
  }

  // 빛 굽기에 넘길 형광등 목록
  bakeLights() { return this.fixtures.map(f => ({ pos: f.light.position.clone(), along: f.along, intensity: f.base, chan: f.chan })); }

  setQuality(q) {
    this.fixtures.forEach((f, i) => { f.light.visible = q === 'high' || (q === 'medium' ? i % 3 !== 2 : i % 2 === 0); });
    // 켜진 형광등이 셰이더의 점광원 자리에 놓이는 순서대로 가시도 채널을 연결한다. 품질 '낮음'에서는 가시도 조회를 끈다
    const on = this.fixtures.filter(f => f.light.visible);
    setLightSlots(on.map(f => f.chan), on.map(f => f.along));
    volUniforms.uLmOn.value = this.lightBaked && q !== 'low' ? 1 : 0;
  }

  update(t, dt) {
    setTreeTime(t);
    for (const f of this.fixtures) {
      if (!f.flicker) continue;
      const k = Math.sin(t * 61 + f.phase) * Math.sin(t * 3.1 + f.phase * 2);
      const off = (Math.sin(t * 0.7 + f.phase) > 0.82 && k > 0.2) ? 0.08 : 1;
      f.light.intensity = f.base * off * (0.93 + 0.07 * Math.sin(t * 120));
      f.tube.material = off < 1 ? this.mats.tubeDead : this.mats.tube;
      f.tube2.material = f.tube.material;
    }
  }

  // ===== 질의 =====
  insideBuilding(x, z) { return x > BLDG.x0 && x < BLDG.x1 && z > BLDG.z0 && z < BLDG.z1; }
  zoneAt(x, z) {
    if (!this.insideBuilding(x, z)) return 'outdoor';
    if (z > -5) return 'room';
    if (z > -6.6) return 'corridor';
    if (x < 4.5) return 'hall';
    return 'room';
  }
  floorMaterial(x, y, z) {
    for (const p of this.puddles) if (Math.hypot(x - p.x, z - p.z) < p.r && Math.abs(y - (p.inside ? FL : 0)) < 0.2) return 'water';
    if (x > 3.8 && x < 11 && z > 0 && z < 3.2) return 'metal';
    if (this.insideBuilding(x, z)) return (x > -3 && x < 4 && z > -5) ? 'tile' : 'concrete';
    if ((x > -5 && x < 5) || (z > 0 && z < 7 && Math.abs(x) < 14)) return 'concrete';
    return 'gravel';
  }

  // 발 아래 지면 높이 (발 높이 y에서 stepUp 이내로 올라설 수 있는 가장 높은 면)
  groundHeight(x, z, y, r = 0.18, stepUp = 0.42) {
    let best = -0.5;
    for (const b of this.boxes) {
      if (b.thin) continue;
      if (x < b.min[0] - r || x > b.max[0] + r || z < b.min[2] - r || z > b.max[2] + r) continue;
      // 중심이 상자 위에 있거나, 반경 안에서 걸침
      const top = b.max[1];
      if (top <= y + stepUp && top > best) {
        const inX = x >= b.min[0] - r * 0.5 && x <= b.max[0] + r * 0.5, inZ = z >= b.min[2] - r * 0.5 && z <= b.max[2] + r * 0.5;
        if (inX && inZ) best = top;
      }
    }
    for (const h of this.hills) {
      const dx = x - h.x, dz = z - h.z; if (dx * dx + dz * dz > h.R2) continue;
      const top = h.f(x, z); if (top <= y + stepUp && top > best) best = top;
    }
    return best;
  }

  // 머리 위 천장: 발 높이 y의 몸(반경 r)이 서 있는 자리에서, 허리(y + 0.5) 위에 아랫면이 있는 상자 가운데 가장 낮은 아랫면(없으면 Infinity)
  ceilingHeight(x, z, y, r = 0.3) {
    let c = Infinity;
    for (const b of this.boxes) {
      if (b.thin || b.min[1] <= y + 0.5 || b.min[1] >= c) continue;
      const cx = Math.max(b.min[0], Math.min(x, b.max[0])), cz = Math.max(b.min[2], Math.min(z, b.max[2]));
      if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r * r) c = b.min[1];
    }
    return c;
  }

  // 원기둥(반경 r, 발 높이 y, 키 h)을 상자들 밖으로 밀어낸다
  collide(pos, r, y, h, stepUp = 0.42) {
    for (let iter = 0; iter < 2; iter++) {
      for (const b of this.boxes) {
        if (b.max[1] <= y + stepUp || b.min[1] >= y + h) continue;
        const cx = Math.max(b.min[0], Math.min(pos.x, b.max[0]));
        const cz = Math.max(b.min[2], Math.min(pos.z, b.max[2]));
        const dx = pos.x - cx, dz = pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2), push = (r - d) / d;
          pos.x += dx * push; pos.z += dz * push;
        } else {
          // 중심이 상자 안: 가장 얕은 축으로 밀기
          const ex = [pos.x - b.min[0] + r, b.max[0] - pos.x + r, pos.z - b.min[2] + r, b.max[2] - pos.z + r];
          const m = Math.min(...ex);
          if (m === ex[0]) pos.x = b.min[0] - r; else if (m === ex[1]) pos.x = b.max[0] + r; else if (m === ex[2]) pos.z = b.min[2] - r; else pos.z = b.max[2] + r;
        }
      }
    }
  }

  // 광선과 상자들의 첫 교차
  raycast(o, d, maxDist = 200, skipThin = false, onlyThin = false) {
    let best = maxDist, hit = null, nAxis = 0, nSign = 0;
    const inv = [1 / d.x, 1 / d.y, 1 / d.z], oo = [o.x, o.y, o.z];
    for (const b of this.boxes) {
      if (skipThin && b.thin) continue;
      if (onlyThin && !b.thin) continue;
      let tmin = 0, tmax = best, ax = -1, sg = 0;
      let ok = true;
      for (let a = 0; a < 3; a++) {
        let t1 = (b.min[a] - oo[a]) * inv[a], t2 = (b.max[a] - oo[a]) * inv[a];
        let s = -1;
        if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
        if (t1 > tmin) { tmin = t1; ax = a; sg = s; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) { ok = false; break; }
      }
      if (ok && ax >= 0 && tmin < best) {
        if (b.thin && ((Math.floor((o.x + d.x * tmin) * 8) + Math.floor((o.y + d.y * tmin) * 8)) % 3 !== 0)) continue; // 철망은 대부분 통과
        best = tmin; hit = b; nAxis = ax; nSign = sg;
      }
    }
    if (!hit) return null;
    const n = new THREE.Vector3(); n.setComponent(nAxis, nSign);
    return { dist: best, point: new THREE.Vector3(o.x + d.x * best, o.y + d.y * best, o.z + d.z * best), normal: n, mat: hit.mat, box: hit };
  }

  // 탄이 지나가는 길. 사격(플레이어와 봇)과 검사 (q)가 쓴다. skipThin이면 철망을 무시한다
  // 보이는 형상(BVH)에서 멈추고, 철망은 그물코에 걸린 만큼만 막는다(철망은 그림이 알파 텍스처라 상자로 둔다)
  bulletRay(o, d, maxDist = 200, skipThin = false) {
    if (!this.trace) return this.raycast(o, d, maxDist, skipThin);
    const a = this.trace.ray(o, d, maxDist);
    const b = skipThin ? null : this.raycast(o, d, a ? a.dist : maxDist, false, true);
    return b || a;
  }

  lineClear(a, b) {
    const d = new THREE.Vector3().subVectors(b, a);
    const L = d.length(); if (L < 1e-4) return true;
    d.divideScalar(L);
    const h = this.raycast(a, d, L, true);
    return !h;
  }

  // ===== 봇의 판단에 쓰는 보이는 형상 시야(3단계 ①) =====
  // 탄과 같은 보이는 삼각형(BVH)으로 a에서 b가 트였는가. 잎, 철망, 유리처럼 탄이 지나가는 것은 시야도 지나간다
  sightClear(a, b) {
    const d = _sv.subVectors(b, a), l = d.length();
    if (l < 1e-3) return true;
    d.divideScalar(l);
    return !this.trace.ray(a, d, l - 0.04);
  }
  // 눈에서 사람 몸(발 자리 p, 앉은 정도 c)의 다섯 점(머리, 가슴, 배, 양어깨)이 모두 가렸는가. 엄폐 판단과 검사 (t)가 같은 몸을 본다
  bodyHidden(eye, p, c = 0) {
    const sx = -(p.z - eye.z), sz = p.x - eye.x, sl = Math.hypot(sx, sz) || 1, ox = sx / sl * 0.2, oz = sz / sl * 0.2;
    const pts = [[0, 1.62 - 0.5 * c, 0], [0, 1.25 - 0.4 * c, 0], [ox, 1.38 - 0.45 * c, oz], [-ox, 1.38 - 0.45 * c, -oz], [0, 0.95 - 0.3 * c, 0]];
    for (const [x, y, z] of pts) if (this.sightClear(eye, _sp.set(p.x + x, p.y + y, p.z + z))) return false;
    return true;
  }
  // 사람이 설 수 있는 자리 전부(0.75 m 격자). 엄폐 후보다. 길목 점 90개만 후보로 쓰던 것을 바꿨다
  buildSpots() {
    const out = [], q = new THREE.Vector3();
    for (let x = -24; x <= 24; x += 0.75) for (let z = -22; z <= 30; z += 0.75) {
      let y;
      if (this.insideBuilding(x, z)) y = FL;
      else { y = this.groundHeight(x, z, 1.0, 0.1, 0.3); if (y <= -0.4) continue; }
      q.set(x, y, z); this.collide(q, 0.3, y, 1.7);
      if (Math.hypot(q.x - x, q.z - z) > 0.01) continue;
      out.push({ i: out.length, x, y, z, node: undefined, nb: null, ix: Math.round((x + 24) / 0.75), iz: Math.round((z + 22) / 0.75) });
    }
    this.spots = out;
    this.spotAt = new Map(out.map((p) => [p.ix * 1000 + p.iz, p]));
  }
  nearestSpot(x, z, y) {
    const ix = Math.round((x + 24) / 0.75), iz = Math.round((z + 22) / 0.75);
    let best = null, bd = Infinity;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const p = this.spotAt.get((ix + a) * 1000 + iz + b); if (!p) continue;
      const d = Math.hypot(p.x - x, p.z - z) + Math.abs(p.y - y) * 3;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  // 가까운 자리가 2칸 안에 없으면 고리를 넓혀 maxR칸(0.75 m 단위)까지 찾는다. 벽 속이나 울타리 밖의 점을 갈 수 있는 자리로 옮길 때 쓴다(3단계 ②)
  nearestSpotWide(x, z, y, maxR = 10) {
    const near = this.nearestSpot(x, z, y); if (near) return near;
    const ix = Math.round((x + 24) / 0.75), iz = Math.round((z + 22) / 0.75);
    for (let R = 3; R <= maxR; R++) {
      let best = null, bd = Infinity;
      for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
        if (Math.max(Math.abs(a), Math.abs(b)) !== R) continue;
        const p = this.spotAt.get((ix + a) * 1000 + iz + b); if (!p) continue;
        const d = Math.hypot(p.x - x, p.z - z) + Math.abs(p.y - y) * 3;
        if (d < bd) { bd = d; best = p; }
      }
      if (best) return best;
    }
    return null;
  }
  // 격자 이웃(8방향). 높이 차가 0.42 m 이하이고 무릎 높이에서 막히지 않은 곳. 처음 물을 때 정한다
  spotLinks(p) {
    if (p.nb) return p.nb;
    p.nb = [];
    const A = new THREE.Vector3(), B = new THREE.Vector3();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      if (!a && !b) continue;
      const q = this.spotAt.get((p.ix + a) * 1000 + p.iz + b); if (!q) continue;
      // 계단: 격자 간격(0.75 m)에 계단 두 칸이 들어가므로, 높이 차가 0.42 m를 넘으면 가운데 땅이 양쪽과 0.42 m 안에 있어야 한다
      const dy = Math.abs(q.y - p.y);
      if (dy > 0.84) continue;
      if (dy > 0.42) { const m = this.groundHeight((p.x + q.x) / 2, (p.z + q.z) / 2, Math.max(p.y, q.y) + 0.3, 0.1, 0.42); if (Math.abs(m - p.y) > 0.42 || Math.abs(m - q.y) > 0.42) continue; }
      if (a && b && !(this.spotAt.get((p.ix + a) * 1000 + p.iz) && this.spotAt.get(p.ix * 1000 + p.iz + b))) continue;
      A.set(p.x, p.y + 0.5, p.z); B.set(q.x, q.y + 0.5, q.z);
      if (!this.lineClear(A, B)) continue;
      p.nb.push([q, Math.hypot(q.x - p.x, q.z - p.z)]);
    }
    return p.nb;
  }
  // 격자 위의 A*. cost(자리) → 그 자리를 지나는 1 m당 추가 비용. 꺾이는 곳만 남긴 길을 돌려준다(없으면 null)
  spotPath(from, to, cost, maxExpand = 9000) {
    const S = this.spots, n = S.length;
    if (!this._g || this._g.length !== n) { this._g = new Float32Array(n); this._came = new Int32Array(n); this._stamp = new Int32Array(n); this._st = 0; }
    const G = this._g, came = this._came, st = this._stamp, tag = ++this._st;
    const h = (p) => Math.hypot(p.x - to.x, p.z - to.z);
    const heap = [];   // [f, 자리 번호]
    const push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const pk = (k - 1) >> 1; if (heap[pk][0] <= heap[k][0]) break; [heap[pk], heap[k]] = [heap[k], heap[pk]]; k = pk; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    st[from.i] = tag; G[from.i] = 0; came[from.i] = -1; push(h(from), from.i);
    let expand = 0;
    while (heap.length) {
      const [f, i] = pop(); const p = S[i];
      if (f > G[i] + h(p) + 1e-4) continue;
      if (p === to) {
        const out = []; for (let k = i; k >= 0; k = came[k]) out.unshift(S[k]);
        // 꺾이는 곳만 남긴다
        const keep = [out[0]];
        for (let k = 1; k < out.length - 1; k++) { const a = out[k - 1], b = out[k], c = out[k + 1]; if (b.ix - a.ix !== c.ix - b.ix || b.iz - a.iz !== c.iz - b.iz) keep.push(b); }
        if (out.length > 1) keep.push(out[out.length - 1]);
        return keep;
      }
      if (++expand > maxExpand) return null;
      const ci = cost(p);
      for (const [q, d] of this.spotLinks(p)) {
        const ng = G[i] + d * (1 + (ci + cost(q)) * 0.5);
        if (st[q.i] !== tag || ng < G[q.i]) { st[q.i] = tag; G[q.i] = ng; came[q.i] = i; push(ng + h(q), q.i); }
      }
    }
    return null;
  }
  // 자리에서 곧게 걸어 닿는 가까운 길목 점(없으면 null). 처음 물을 때 정한다
  spotNode(s) {
    if (s.node !== undefined) return s.node;
    const near = this.nodes.map((n) => [Math.hypot(n.x - s.x, n.z - s.z) + Math.abs(n.y - s.y) * 3, n]).filter((e) => e[0] < 12).sort((a, b) => a[0] - b[0]).slice(0, 5);
    s.node = null;
    for (const [, n] of near) if (this.walkable(n, s)) { s.node = n; break; }
    return s.node;
  }

  // ===== 이동 경로 그래프 =====
  buildNav() {
    const pts = [
      // 마당
      [0, 24], [0, 16], [0, 8], [-8, 8], [-7.5, 3.6], [-7.5, 0.8], [-12, 12], [-16, 10.5], [-13, 3.0], [-20, 4], [-20, -4], [-20, -14], [-12, -18], [0, -18], [10, -18], [18, -14],
      [8, 12], [16, 20], [16, 6], [3.3, 1.8], [6, 1.6], [8, 1.0], [14, 3.5], [18, -2], [16, -6], [12.9, -5.8], [-20, 22], [-10, 24], [10, 26], [20, 10],
      // 로비
      [-7.5, -0.9], [-10, -2.5], [-5, -3.0], [-9, -4.3], [-3.7, -3.6], [-2.3, -3.6],
      // 사무실
      [0.5, -4.2], [0.5, -2.4], [-1.8, -3.3], [2.8, -1.2], [-0.5, -0.7],
      // 창고
      [8, -4.3], [8, -2.6], [5.5, -2.8], [10, -0.8], [8, -0.4],
      // 복도
      [-11, -5.8], [-9, -5.8], [-6, -5.8], [-3, -5.8], [0, -5.8], [3, -5.8], [6, -5.8], [8, -5.8], [11, -5.8],
      // 홀
      [-8, -7.4], [0, -7.4], [-10, -8.6], [-6, -9.5], [-2, -9.6], [2, -8.0], [-10, -12.2], [-6, -11.4], [-2, -13.6], [2, -11.4], [-8.2, -15.0], [-4.4, -15.0], [1.0, -14.6], [3.7, -11], [-11, -15.2], [-1.5, -7.6],
      // 로커룸
      [8, -7.4], [8, -9.5], [5.3, -11], [6.2, -14.6], [9.8, -13], [10, -9.2], [6.2, -12.3],
    ];
    this.nodes = pts.map(([x, z], i) => {
      const y = this.groundHeight(x, z, 3.0, 0.05, 0.0) ;
      return { i, x, z, y: Math.max(0, y > 3 ? 0 : y), links: [] };
    });
    // 실제 바닥 높이 다시 계산(위에서 내려다보는 대신 바닥 후보 중 건물 바닥/지면)
    for (const n of this.nodes) n.y = this.insideBuilding(n.x, n.z) ? FL : this.groundHeight(n.x, n.z, 0.8, 0.05, 0.3);
    const tmp = new THREE.Vector3();
    for (let i = 0; i < this.nodes.length; i++) for (let j = i + 1; j < this.nodes.length; j++) {
      const a = this.nodes[i], b = this.nodes[j];
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d > 11) continue;
      if (this.walkable(a, b)) { a.links.push([j, d]); b.links.push([i, d]); }
    }
  }
  walkable(a, b) {
    // 무릎·가슴 높이 두 줄과 양옆 오프셋으로 막힘 확인
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
    const px = -dz / L * 0.28, pz = dx / L * 0.28;
    for (const off of [-1, 0, 1]) for (const h of [0.55, 1.3]) {
      const A = new THREE.Vector3(a.x + px * off, a.y + h, a.z + pz * off), B = new THREE.Vector3(b.x + px * off, b.y + h, b.z + pz * off);
      if (!this.lineClear(A, B)) return false;
    }
    return true;
  }
  nearestNode(x, z, y = null, needClear = true) {
    let best = null, bd = Infinity;
    for (const n of this.nodes) {
      const d = Math.hypot(n.x - x, n.z - z) + (y !== null ? Math.abs(n.y - y) * 3 : 0);
      if (d < bd) {
        if (needClear && !this.lineClear(new THREE.Vector3(x, (y ?? n.y) + 0.9, z), new THREE.Vector3(n.x, n.y + 0.9, n.z))) continue;
        bd = d; best = n;
      }
    }
    return best;
  }
  path(fromNode, toNode, avoid = null) {
    // A*; avoid(node, 앞 node, 거리) → 그 길 조각의 추가 비용
    const N = this.nodes, open = new Set([fromNode.i]), g = new Map([[fromNode.i, 0]]), came = new Map(), f = new Map([[fromNode.i, 0]]);
    const h = (n) => Math.hypot(n.x - toNode.x, n.z - toNode.z);
    while (open.size) {
      let cur = null, cf = Infinity;
      for (const i of open) { const v = f.get(i); if (v < cf) { cf = v; cur = i; } }
      if (cur === toNode.i) { const out = [N[cur]]; while (came.has(cur)) { cur = came.get(cur); out.unshift(N[cur]); } return out; }
      open.delete(cur);
      for (const [j, d] of N[cur].links) {
        const ng = g.get(cur) + d + (avoid ? avoid(N[j], N[cur], d) : 0);
        if (ng < (g.get(j) ?? Infinity)) { came.set(j, cur); g.set(j, ng); f.set(j, ng + h(N[j])); open.add(j); }
      }
    }
    return null;
  }
}
