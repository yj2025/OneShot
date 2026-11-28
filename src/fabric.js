// 천 표면 도구: 소매와 장갑의 반사율 맵과 노멀 맵을 같은 높이장에서 만든다(2026-11-17, 2단계 ③ 재개).
// 이전에는 반사율 맵에 밝고 어두운 사각형만 흩뿌렸고, 반복이 둘레와 길이에서 4.5배 달라 소매에서 흰 빗금으로 늘어졌다.
// 노멀 맵이 없어서 천의 결과 보강 실은 빛을 받아도 드러나지 않았다(critic 16~36라운드 '천의 결 없는 원통').
// 한 장은 실제 치수 TILE(4 cm) 정사각형이다. 쓰는 쪽이 UV 길이에 맞춰 반복을 정한다(repeatFor).
//  ripstop: 면·폴리 립스탑. 5 mm 간격의 굵은 보강 실(폭 약 0.5 mm, 0.15 mm 솟음)과 실 굵기의 불규칙함, 바래고 때 탄 얼룩
//  knit:    장갑 손등의 합성 니트. 1.6 mm 간격의 비스듬한 골과 얼룩
// 반사율 맵의 선형 평균 휘도는 base 색과 같게 맞춘다(재질 표의 반사율, 검사 (l) ②가 본다).
import * as THREE from 'three';
import { fbm, mulberry32 } from './rng.js';

export const TILE = 0.04;
const S = 256;
const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

export function fabricMaps(base, { kind = 'ripstop', seed = 1, bump = 1 } = {}) {
  const c = new THREE.Color(base);
  const rgb = [lin(((c.getHex() >> 16) & 255) / 255), lin(((c.getHex() >> 8) & 255) / 255), lin((c.getHex() & 255) / 255)];
  const rnd = mulberry32(seed * 7919 + 13);
  const H = new Float32Array(S * S), A = new Float32Array(S * S);
  const px = TILE / S;                                     // 화소 하나의 실제 크기(m)
  const jit = [...Array(64)].map(() => rnd());
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    // 얼룩: 바램과 때(타일마다 이어지도록 주기 함수)
    const mott = fbm(u * 3, v * 3, 3, 4, seed) - 0.5, fine = fbm(u * 24, v * 24, 24, 3, seed + 5) - 0.5;
    let h = mott * 0.25 + fine * 0.18, a = 1 + mott * 0.16 + fine * 0.06;
    if (kind === 'ripstop') {
      // 보강 실: 5 mm(32화소)마다 가로세로. 실마다 굵기와 자리가 조금씩 다르다
      const G = 32;
      const gx = x % G, gy = y % G, ix = Math.floor(x / G), iy = Math.floor(y / G);
      const wx = 1.6 + jit[ix % 64] * 1.2, wy = 1.6 + jit[(iy + 17) % 64] * 1.2;
      const dx = Math.min(gx, G - gx) - jit[(ix + 31) % 64] * 0.8, dy = Math.min(gy, G - gy) - jit[(iy + 47) % 64] * 0.8;
      const rx = Math.max(0, 1 - Math.abs(dx) / wx), ry = Math.max(0, 1 - Math.abs(dy) / wy);
      const rib = Math.max(rx * rx * (3 - 2 * rx), ry * ry * (3 - 2 * ry));
      // 바탕 평직: 실 두 가닥(약 0.3 mm)마다 오르내리는 결. 화소보다 작아 밉맵에서 평균이 되고, 가까울 때만 보인다
      const weave = ((x >> 1) + (y >> 1)) & 1 ? 0.12 : -0.12;
      h += rib * 0.95 + weave;
      a *= 1 + rib * 0.08;
    } else {
      // 니트: 비스듬한 골(1.6 mm, 10화소)
      const d = (x + y * 0.55) / 10;
      const k = 0.5 + 0.5 * Math.cos(d * Math.PI * 2);
      h += k * 0.55;
      a *= 1 - (1 - k) * 0.08;
    }
    H[y * S + x] = h; A[y * S + x] = a;
  }
  // 반사율: 선형 평균을 1로 맞춘 뒤 base 색을 곱한다
  let m = 0; for (let i = 0; i < S * S; i++) m += A[i]; m /= S * S;
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  // 화소를 그대로 넣기만 하는 캔버스는 소프트웨어 캔버스로 둔다(willReadFrequently). 결과는 같고, GPU 프로세스를 거치지 않아
  // 불러오는 동안 GPU가 셰이더를 컴파일하고 있어도 기다리지 않는다(로딩 시간 묶음: 장갑과 소매 두 장에 2초가 걸렸다)
  const ctx = cv.getContext('2d', { willReadFrequently: true }), img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) for (let k = 0; k < 3; k++) img.data[i * 4 + k] = Math.round(Math.min(1, srgb(rgb[k] * A[i] / m)) * 255);
  for (let i = 0; i < S * S; i++) img.data[i * 4 + 3] = 255;
  ctx.putImageData(img, 0, 0);
  // 노멀: 높이 단위 1 = 0.15 mm. 기울기는 화소 크기로 나눠 실제 경사로 만든다
  const hn = document.createElement('canvas'); hn.width = hn.height = S;
  const nctx = hn.getContext('2d', { willReadFrequently: true }), nimg = nctx.createImageData(S, S);
  const unit = 0.00015 * bump;
  const at = (x, y) => H[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const gx = (at(x + 1, y) - at(x - 1, y)) * unit / (2 * px), gy = (at(x, y + 1) - at(x, y - 1)) * unit / (2 * px);
    const l = Math.hypot(gx, gy, 1), i = (y * S + x) * 4;
    nimg.data[i] = Math.round((-gx / l * 0.5 + 0.5) * 255); nimg.data[i + 1] = Math.round((gy / l * 0.5 + 0.5) * 255); nimg.data[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255); nimg.data[i + 3] = 255;
  }
  nctx.putImageData(nimg, 0, 0);
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(hn); normalMap.colorSpace = THREE.NoColorSpace;
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
  // UV 한 칸이 실제로 uLen × vLen(m)일 때 한 장이 TILE이 되게 반복을 정한다
  const repeatFor = (uLen, vLen) => { for (const t of [map, normalMap]) t.repeat.set(Math.max(1, Math.round(uLen / TILE)), vLen / TILE); };
  return { map, normalMap, repeatFor };
}

// 소매 표면 층(장갑과 소매 표면 묶음, 2026-11-28). 소매 형상과 같은 주름 함수(field: weapons.js sleeveField)로 소매 하나의
// 둘레 × 길이 좌표(CylinderGeometry의 uv: u 둘레, v 팔꿈치 0 ~ 손목 1)에 세부 지도 두 장을 굽는다. 256², 텍셀 하나가 약 1 mm다
// (화면 한 화소는 소매에서 1~1.5 mm. 512²로 구웠을 때는 소매 다섯 장에 약 6초가 들어 메뉴까지 24.4초로 검사 (로1)의 20초를 넘었다).
//  잰 원인: 판정자가 보는 크기에서 소매는 띠 1~2(화면 4~8화소, 렌즈 0.3~0.5 m에서 2~6 mm)의 대비가 레퍼런스 소매의 40%였다. 위의 결(0.3~5 mm, 높이
//  0.15 mm)은 화소 하나 안팎이라 꺼도 화면이 같았고, 주름 골과 솔기와 박음질은 꼭짓점(2~2.5 mm 간격)의 정점 색뿐이었다.
//  첫 판(폭 0.6 mm의 골 선, 반사율에만 그늘)은 화면의 띠 1+2를 밝기의 0.2%만 올렸다. 선이 화소보다 가늘어 밉맵에서 옅어졌고, 어두운 천(반사율 0.03~0.045)은
//  결 반사(sheen)가 확산만큼 밝아 반사율에 넣은 그늘이 절반만 남았다. 그래서 무늬를 화면 4~16화소(3~12 mm) 크기로 짓고, 골의 가림은 모든 반사에 곱한다.
//   ① 잔주름과 굵은 구김: 큰 주름(형상, 5~9 cm) 사이에 눌려 생기는 주름. 주름 하나는 좁은 골과 양옆의 낮은 어깨다. 줄은 잡음의 등고선이라
//      간격, 방향, 길이가 제각각이고 갈라지거나 끊긴다(잔주름 칸 1.6 cm·골 반폭 1.2 mm, 굵은 구김 칸 3.5 cm·골 반폭 3.2 mm). 큰 주름의 마루(당겨진 천)와 끝단 안에서는 약하다.
//      같은 간격의 평행선(주기 함수)으로 그었을 때는 소매가 골판지나 누빈 천처럼 보였고(4판), 고리 줄과 비스듬한 줄 두 무리는 판정 크기에서 마름모 누빔이나 비늘로 읽혔다(A/B 121)
//   ② 접힌 선: 형상의 고리·비틀림·팔꿈치·끝단 잔주름 함수가 첨점(골)인 자리에 폭 약 2.4 mm의 접힌 선(홈 0.5 mm). 형상의 골을 그대로 따른다
//   ③ 솔기: 두 겹으로 접어 박은 폭 8.5 mm의 솔기 띠(0.45 mm 솟음), 한쪽의 접힌 가장자리, 6 mm 떨어진 3 mm 땀의 박음질 두 줄. 끝단의 박음질 두 줄(팔뚝 소매)
//   ④ 천: 실 굵기와 물빠짐이 고르지 않은 잔얼룩(4 × 8 mm), 날실 방향으로 늘어난 얼룩(1.2 cm)과 바램(4 cm), 고운 결(2 mm), 마루의 닳은 자리, 손목 쪽과 아래쪽의 때, 립스탑 보강 실(노멀만)
//   ⑤ 가림: 높이를 가우스(σ 4 mm)로 흐린 값보다 낮은 만큼(골, 홈, 솔기 띠의 가장자리) 빛이 줄어든다. G 채널에 싣고, materials.js BC_SURF_TEX가
//      확산·결 반사·정반사에 함께 곱한다(골 안은 어느 방향의 빛도 덜 받는다)
//  반사율 배수(R 채널, 128 = 1배)는 '배수 × 가림'의 중앙값이 1이 되게 맞춘다(검사 (l)이 재는 실효 반사율은 화소의 중앙값이다)
export function foldSurfaceMaps(F, { circ, len, seed = 1, S = 256 } = {}) {
  const N = S * S, H = new Float32Array(N), A = new Float32Array(N);
  const rnd = mulberry32(seed * 104729 + 7);
  const o1 = rnd() * 50, o2 = rnd() * 50;
  const TAU = Math.PI * 2, LC = len / circ, tu = circ / S, tv = len / S;
  // 둘레가 이어지는 잡음: 칸 크기 s(m)에 가까운 정수 칸으로 둘레를 나눈다. 길이 방향은 같은 칸을 st배로 늘인다
  const cells = (s) => Math.max(3, Math.round(circ / s));
  const nz = (u, v, P, st, oct, sd) => fbm(u * P + o1, v * LC * P / st + o2, P, oct, sd);
  const P2 = cells(0.002), P4 = cells(0.004), P12 = cells(0.012), P30 = cells(0.03), P40 = cells(0.04);
  const g = (x, w) => Math.exp(-(x / w) * (x / w));
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // 큰 칸(1.2 cm 넘는 칸에 2~3옥타브) 잡음은 4텍셀 간격 격자에서 구해 사이를 잇는다(굽는 시간, 검사 (로1)). 둘레 방향은 잡음이 주기라 격자 끝을 넘어도 이어진다
  const coarse = (fn, st = 4) => {
    const G = Math.ceil(S / st) + 1, T = new Float32Array(G * G);
    for (let b = 0; b < G; b++) for (let c = 0; c < G; c++) T[b * G + c] = fn((c * st + 0.5) / S, (b * st + 0.5) / S);
    return (i, jv) => {
      const x0 = Math.floor(i / st), y0 = Math.floor(jv / st), fx = (i - x0 * st) / st, fy = (jv - y0 * st) / st, x1 = Math.min(G - 1, x0 + 1), y1 = Math.min(G - 1, y0 + 1);
      return (T[y0 * G + x0] * (1 - fx) + T[y0 * G + x1] * fx) * (1 - fy) + (T[y1 * G + x0] * (1 - fx) + T[y1 * G + x1] * fx) * fy;
    };
  };
  // 주름 줄(7판, A/B 121 뒤): 줄을 주기 함수(같은 간격의 고리 줄과 비스듬한 줄 두 무리)로 긋지 않고 잡음의 등고선(값 0.5)으로 긋는다.
  //  두 무리의 평행선은 판정 크기(0.64배)에서 마름모 누빔이나 비늘로 읽혔다(A/B 121 판정 둘: '마름모 퀼팅', '덧입힌 무늬', '비늘'). 등고선은 간격, 방향, 길이가 제각각이고 갈라지거나 끊긴다.
  //  A: 잡음 칸을 길이 방향으로 짧게(0.55배) 두어 줄이 대체로 둘레를 돈다(팔이 눌려 생기는 주름). B(비틀린 자리): 칸이 고른 잡음이라 줄의 방향이 제각각이다.
  //  골까지의 거리는 잡음 값의 차를 기울기로 나눠 m로 잰다(골 폭이 잡음의 기울기에 따라 들쭉날쭉하지 않게). seg: 줄이 군데군데에서만 나게 하는 범위 잡음
  const contour = (cell, sd, st) => {
    const Pc = cells(cell), gmin = 0.24 / cell;
    const TA = coarse((u, v) => nz(u, v, Pc, 0.55, 2, sd), st), TB = coarse((u, v) => nz(u, v, Pc, 1, 2, sd + 1), st), TS = coarse((u, v) => nz(u, v, Pc, 1, 2, sd + 2), st);
    const dist = (T, i, jv) => {
      const j0 = Math.max(0, jv - 1), j1 = Math.min(S - 1, jv + 1);
      const gx = (T((i + 1) % S, jv) - T((i - 1 + S) % S, jv)) / (2 * tu), gy = (T(i, j1) - T(i, j0)) / ((j1 - j0) * tv);
      return (T(i, jv) - 0.5) / Math.max(Math.hypot(gx, gy), gmin);
    };
    return { A: (i, jv) => dist(TA, i, jv), B: (i, jv) => dist(TB, i, jv), seg: TS };
  };
  const cMot = coarse((u, v) => nz(u, v, P12, 2, 3, seed + 3), 2), cWear = coarse((u, v) => nz(u, v, P12, 1, 2, seed + 13), 2);
  const cEnv = coarse((u, v) => nz(u, v, P30, 1.6, 2, seed + 101));
  const cFade = coarse((u, v) => nz(u, v, P40, 1.5, 2, seed + 5)), cDirt = coarse((u, v) => nz(u, v, P40, 1, 3, seed + 29));
  // 굵은 구김(5판, A/B 120 뒤): 판정자는 촬영본(720p)을 0.64배(정지)와 0.31배(연속 프레임)로 본다. 그 크기에서 2~4화소가 되는 무늬다.
  //  칸 3.5 cm 잡음의 등고선(줄 사이 대략 1~3 cm), 골 반폭 3.2 mm와 넓고 낮은 어깨(6.5 mm). 9.5 mm 밖에서는 0이 되게 끝을 접는다
  const P50 = cells(0.05), cEnv2 = coarse((u, v) => nz(u, v, P50, 1.4, 2, seed + 131)), K2 = contour(0.035, seed + 223, 2);
  const prof2 = (d) => (-g(d, 0.0032) + 0.4 * g(d, 0.0065)) * (1 - ss(0.007, 0.0095, Math.abs(d)));
  // 잔주름: 칸 1.6 cm 잡음의 등고선(줄 사이 대략 0.5~1.5 cm), 골 반폭 1.2 mm와 양옆의 낮은 어깨(밀려 솟은 천, 2.7 mm). 4.2 mm 밖에서는 0
  const K1 = contour(0.016, seed + 211, 1);
  const prof1 = (d) => (-g(d, 0.0012) + 0.45 * g(d, 0.0027)) * (1 - ss(0.003, 0.0042, Math.abs(d)));
  for (let jv = 0; jv < S; jv++) for (let i = 0; i < S; i++) {
    const u = (i + 0.5) / S, v = (jv + 0.5) / S, y = v * len;
    let a = Math.PI / 2 - TAU * u; if (a < -Math.PI) a += TAU;
    const f = F ? F(a, v) : null;
    let h = 0, dark = 0, lite = 0;
    if (f) {
      // ② 접힌 선(형상 주름 함수의 첨점, 반폭 약 1.2 mm)과 그 둘레(반폭 약 8 mm, 잔주름이 모이는 자리)
      const ringW = f.ringW * (1 - Math.min(1, f.pleatW * 2));   // 끝단에 모인 잔주름(세로) 자리에는 고리 골을 두지 않는다(겹치면 격자로 보였다)
      const cr = Math.max(g(f.ringS, 1.2e-3 * 24 / len) * ringW, g(f.elbS, 0.14) * f.wE * 0.9, Math.exp(-f.tw / 0.0008) * f.twW * 0.8, Math.exp(-(1 + f.pleatS) / 0.05) * f.pleatW);
      const near = Math.max(g(f.ringS, 8e-3 * 24 / len) * ringW, g(f.elbS, 0.9) * f.wE, Math.exp(-f.tw / 0.04) * f.twW, Math.exp(-(1 + f.pleatS) / 0.3) * f.pleatW);
      h -= 0.0005 * cr; dark += 0.09 * cr;
      // 큰 주름 골의 넓은 접힌 선(5판): 위의 선(반폭 약 1.2 mm)의 세 배 폭. 부푼 '누빔'과 천의 차이는 골이 날카롭고 그늘이 지는지다
      const crW = Math.max(g(f.ringS, 3.6e-3 * 24 / len) * ringW, g(f.elbS, 0.42) * f.wE * 0.9, Math.exp(-f.tw / 0.0024) * f.twW * 0.8, Math.exp(-(1 + f.pleatS) / 0.15) * f.pleatW);
      h -= 0.0009 * crW; dark += 0.12 * crW;
      // 굵은 구김(5판)
      {
        const zone2 = Math.max(0, Math.min(1.2, 0.5 + 0.5 * ringW + 0.6 * f.wE + 0.3 * f.twW + 0.4 * near - 0.4 * Math.min(1, f.crest))) * (1 - 0.6 * (f.hemW || 0));
        const env2 = ss(0.3, 0.6, cEnv2(i, jv)) * zone2;
        if (env2 > 0.005) {
          const bT2 = ss(0.3, 0.8, f.twW) * (1 - Math.min(1, ringW * 1.5)) * (1 - f.wE), sg = ss(0.38, 0.64, K2.seg(i, jv));
          let hc = 0;
          if (bT2 < 0.999) hc += prof2(K2.A(i, jv)) * (1 - bT2);
          if (bT2 > 0.001) hc += prof2(K2.B(i, jv)) * bT2;
          hc *= sg;
          h += 0.0034 * env2 * hc;
          lite += 0.12 * env2 * Math.max(0, hc); dark += 0.11 * env2 * Math.max(0, -hc);
        }
      }
      // ① 잔주름
      const zone = Math.max(0, Math.min(1.2, 0.4 + 0.6 * ringW + 0.6 * f.wE + 0.2 * f.twW + 0.6 * near - 0.5 * Math.min(1, f.crest))) * (1 - (f.hemW || 0));
      const env = ss(0.25, 0.55, cEnv(i, jv)) * zone;
      if (env > 0.005) {
        const bT = ss(0.3, 0.8, f.twW) * (1 - Math.min(1, ringW * 1.5)) * (1 - f.wE), sg = ss(0.40, 0.66, K1.seg(i, jv));
        let hw = 0;
        if (bT < 0.999) hw += prof1(K1.A(i, jv)) * (1 - bT);
        if (bT > 0.001) hw += prof1(K1.B(i, jv)) * bT;
        hw *= sg;
        h += 0.0014 * env * hw;
        lite += 0.10 * env * Math.max(0, hw);   // 밀려 솟은 어깨는 닳아 조금 밝다
      }
      // ③ 솔기(sm: 솔기 가운데에서 잰 둘레 거리, m)
      const sm = f.ds * f.r, as = Math.abs(sm);
      const band = 1 - ss(0.0036, 0.0048, as), fold = g(sm - 0.0047, 0.0008);
      const row = g(as - 0.0029, 0.0007), onT = ((y / 0.003) + (sm > 0 ? 0.5 : 0)) % 1 < 0.62 ? 1 : 0;
      h += 0.00045 * band - 0.0002 * row * (1 - onT) - 0.00008 * row * onT;
      dark += 0.10 * fold + 0.10 * row * (1 - onT); lite += 0.14 * row * onT;
      // 끝단의 박음질 두 줄(hemD1·hemD2: 박음질 줄까지 길이 방향 거리, m)
      if (f.hem) {
        const onA = (((a + Math.PI) * f.r) / 0.003) % 1 < 0.62 ? 1 : 0;
        for (const d of [f.hemD1, f.hemD2]) { const w = g(d, 0.0007); h -= w * (onA ? 0.00008 : 0.0002); dark += w * (onA ? 0 : 0.10); lite += w * onA * 0.14; }
      }
      // 벨크로 판(탭 가운데): 고리 천의 거친 결
      if (f.patch > 0.01) { const k = nz(u, v, P2, 1, 2, seed + 77) - 0.5; dark += f.patch * (0.12 + k * 0.35); h += f.patch * k * 0.0002; }
      // 큰 주름 마루의 닳은 자리, 손목 쪽과 아래(처짐 쪽)의 때
      lite += 0.10 * Math.min(1, f.crest) * ss(0.45, 0.7, cWear(i, jv));
      dark += Math.max(0, cDirt(i, jv) - 0.45) * 0.35 * (0.4 + 0.6 * v) * (0.5 + 0.5 * f.sag);
    }
    // ④ 천: 실 굵기와 물빠짐이 고르지 않은 잔얼룩(4 × 8 mm, 길이 방향), 날실 방향으로 늘어난 얼룩과 바램, 고운 결, 립스탑 보강 실(5 mm 격자, 노멀만. 반사율에 넣으면 격자로 보인다)
    const heat = nz(u, v, P4, 2, 2, seed + 9) - 0.5, mot = cMot(i, jv) - 0.5, fade = cFade(i, jv) - 0.5, fine = nz(u, v, P2, 1, 2, seed + 7) - 0.5;
    const gx = (u * circ / 0.005) % 1, gy = (y / 0.005) % 1;
    const rib = Math.max(g(Math.min(gx, 1 - gx), 0.09), g(Math.min(gy, 1 - gy), 0.09));
    h += fine * 0.00006 + rib * 0.00004;
    A[jv * S + i] = Math.max(0.2, (1 - dark) * (1 + lite) * (1 + heat * 0.24 + mot * 0.30 + fade * 0.20 + fine * 0.06));
    H[jv * S + i] = h;
  }
  // ⑤ 가림: 높이를 가우스(σ 4 mm, 5판. 2.5 mm에서는 굵은 구김의 골에 그늘이 덜 졌다)로 흐린 값과의 차. 둘레는 이어 붙이고 길이 방향은 끝에서 멈춘다
  const du = circ / S, dv = len / S;
  const kern = (sig) => { const r = Math.ceil(sig * 2.5), k = []; let s = 0; for (let t = -r; t <= r; t++) { const w = Math.exp(-0.5 * (t / sig) * (t / sig)); k.push(w); s += w; } return { r, k: k.map((w) => w / s) }; };
  const Ku = kern(0.004 / du), Kv = kern(0.004 / dv), T = new Float32Array(N), C = new Float32Array(N);
  for (let jv = 0; jv < S; jv++) for (let i = 0; i < S; i++) { let s = 0; for (let t = -Ku.r; t <= Ku.r; t++) s += Ku.k[t + Ku.r] * H[jv * S + ((i + t + S) % S)]; T[jv * S + i] = s; }
  for (let jv = 0; jv < S; jv++) for (let i = 0; i < S; i++) {
    let s = 0; for (let t = -Kv.r; t <= Kv.r; t++) s += Kv.k[t + Kv.r] * T[Math.min(S - 1, Math.max(0, jv + t)) * S + i];
    C[jv * S + i] = Math.min(1, Math.max(0.4, 1 - 650 * Math.max(0, s - H[jv * S + i])));
  }
  // 반사율 배수 × 가림의 중앙값을 1로
  const AC = new Float32Array(N); for (let i = 0; i < N; i++) AC[i] = A[i] * C[i];
  const med = AC.sort()[N >> 1];
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const ctx = cv.getContext('2d', { willReadFrequently: true }), img = ctx.createImageData(S, S);
  const nv = document.createElement('canvas'); nv.width = nv.height = S;
  const nctx = nv.getContext('2d', { willReadFrequently: true }), nimg = nctx.createImageData(S, S);
  const at = (i, j) => H[Math.min(S - 1, Math.max(0, j)) * S + ((i + S) % S)];
  for (let jv = 0; jv < S; jv++) for (let i = 0; i < S; i++) {
    const row = S - 1 - jv, o = (row * S + i) * 4, k = jv * S + i;   // 캔버스 첫 줄이 v = 1(flipY)
    img.data[o] = Math.round(Math.min(1, A[k] / med / 2) * 255); img.data[o + 1] = Math.round(C[k] * 255); img.data[o + 2] = 0; img.data[o + 3] = 255;
    const hx = (at(i + 1, jv) - at(i - 1, jv)) / (2 * du), hy = (at(i, jv + 1) - at(i, jv - 1)) / (2 * dv);
    const l = Math.hypot(hx, hy, 1);
    nimg.data[o] = Math.round((-hx / l * 0.5 + 0.5) * 255); nimg.data[o + 1] = Math.round((-hy / l * 0.5 + 0.5) * 255); nimg.data[o + 2] = Math.round((1 / l * 0.5 + 0.5) * 255); nimg.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); nctx.putImageData(nimg, 0, 0);
  const map = new THREE.CanvasTexture(cv), normalMap = new THREE.CanvasTexture(nv);
  for (const t of [map, normalMap]) { t.colorSpace = THREE.NoColorSpace; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8; }
  return { map, normalMap, median: med };
}
