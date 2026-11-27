// 천 관(소매)을 위치 기반 동역학(PBD)으로 늘어뜨리고 밀어 쌓아 주름이 저절로 생기게 한다(장갑 묶음, 2026-11-26)
// 이전 소매(weapons.js sleeveGeo)는 사인 함수로 고리·비틀림·처짐을 그렸다. 고리가 둘레를 같은 간격으로 돌아 '미쉐린, 타이어, 애벌레'로 읽혔고
// (critic 16~60, A/B 79~86), 고리 대신 무작위 호를 그린 시도(2026-11-23, 일곱 번)는 '칠한 빗금, 격자 무늬, 매끈한 관'으로 읽혔다.
// 주름을 그리는 대신 주름의 원인을 둔다: 팔보다 굵고 긴 천(남는 천), 중력, 두 끝(팔꿈치 쪽 끝과 장갑 소맷부리를 조인 끝)을 붙든 자리, 천 속의 팔.
// 좌표: 관의 축이 y(0 팔꿈치·어깨 쪽 끝, L 손목·팔꿈치 쪽 끝, m), 단면이 x-z. 중력은 grav 방향(관 좌표)이다
import { mulberry32 } from './rng.js';

// 한 덩어리씩 돌려주는 제너레이터(불러오기 화면이 멈추지 않게). 끝나면 { P, NA, NL, L }를 돌려준다
//  rRest(t): 천의 쉰 반지름(둘레 길이를 정한다), rBody(t): 천 속 팔의 반지름(천이 뚫고 들어가지 못한다)
//  excess: 축 길이보다 남는 천의 비, vary: 남는 천이 줄마다 다른 정도, cuffBunch: 손목 쪽 30%에 더 몰리는 정도
//  bend: 굽힘 굳기(높을수록 주름이 굵고 성기다), grav: 중력(관 좌표, g 단위. 천의 뻣뻣함 때문에 1보다 작게 둔다)
//  hold: 천이 팔에 걸려 길이 방향으로 미끄러지지 않는 정도(반복마다 처음 자리로 당기는 비). 0이면 남는 천이 한쪽 끝으로 몰려 가
//   팔뚝 윗면은 팽팽한 관이 되고 팔꿈치 쪽에만 구겨진 덩어리가 생겼다(살펴보기 b1, out/dev/glove3/g3.jpg)
//  값(2026-11-26 살펴보기 g4·g5): 남는 천 20%, 중력 0.2 g, hold 0.1. 0.5 g 중력에서는 윗면이 팔에 붙어 매끈한 관이었고(g1·g3), 남는 천 50%는 꽈배기처럼 감겼다
export function* simTube(o) {
  const { L, rRest, rBody, pinEnd = true, excess = 0.2, vary = 0.8, cuffBunch = 1.5, NA = 48, NL = 40, steps = 100, iters = 10,
    seed = 1, grav = [0, 0, -0.2], bend = 1.0, h = 0.0025, chunk = 25, hold = 0.1 } = o;
  const rng = mulberry32(Math.round(seed * 977 + 13));
  const N = NA * NL, Y0 = new Float64Array(N), P = new Float64Array(N * 3), Q = new Float64Array(N * 3), V = new Float64Array(N * 3), W = new Float64Array(N), RI = new Int32Array(N);
  const idx = (i, j) => i * NA + ((j % NA) + NA) % NA;
  for (let i = 0; i < NL; i++) {
    const t = i / (NL - 1), r = rRest(t);
    for (let j = 0; j < NA; j++) {
      const a = (j / NA) * Math.PI * 2, n = idx(i, j), k = n * 3, jit = 1 + (rng() - 0.5) * 0.03;
      P[k] = Math.cos(a) * r * jit; P[k + 1] = t * L; P[k + 2] = Math.sin(a) * r * jit;
      W[n] = i === 0 || (pinEnd && i === NL - 1) ? 0 : 1; RI[n] = i; Y0[n] = t * L;
    }
  }
  // 남는 천: 줄마다 다르게(매끈한 잡음. 같은 간격의 고리가 되지 않게), 손목 쪽 30%에 더 몰린다(장갑 소맷부리에 밀려 쌓인 천)
  const ph = [rng() * 6.28, rng() * 6.28, rng() * 6.28], ex = new Float64Array(NL);
  let exSum = 0;
  for (let i = 0; i < NL - 1; i++) {
    const t = (i + 0.5) / (NL - 1), nz = Math.sin(t * 9.1 + ph[0]) * 0.5 + Math.sin(t * 17.3 + ph[1]) * 0.3 + Math.sin(t * 29.7 + ph[2]) * 0.2;
    ex[i] = Math.max(0.1, 1 + vary * nz + cuffBunch * 2.4 * Math.max(0, t - 0.7) / 0.3); exSum += ex[i];
  }
  const alongI = (i) => (L / (NL - 1)) * (1 + excess * ex[i] * (NL - 1) / exSum);
  const CA = [], CR = [], CK = [];
  const add = (a, b, r, k) => { if (W[a] + W[b] === 0) return; CA.push(a, b); CR.push(r); CK.push(k); };
  for (let i = 0; i < NL; i++) {
    const circ = (2 * Math.PI * rRest(i / (NL - 1))) / NA;
    for (let j = 0; j < NA; j++) {
      add(idx(i, j), idx(i, j + 1), circ, 1);
      if (i + 1 < NL) {
        const c2 = (2 * Math.PI * rRest((i + 0.5) / (NL - 1))) / NA, al = alongI(i), dg = Math.hypot(al, c2);
        add(idx(i, j), idx(i + 1, j), al, 1);
        add(idx(i, j), idx(i + 1, j + 1), dg, 0.5); add(idx(i, j + 1), idx(i + 1, j), dg, 0.5);
      }
      if (i + 2 < NL) add(idx(i, j), idx(i + 2, j), alongI(i) + alongI(i + 1), bend);
      add(idx(i, j), idx(i, j + 2), circ * 2, bend);
    }
  }
  const nC = CR.length, cA = Int32Array.from(CA), cR = Float64Array.from(CR), cK = Float64Array.from(CK);
  const dt = 1 / 120, g = 9.8 * dt, damp = 0.985, last = NL - 1;
  for (let s = 0; s < steps; s++) {
    for (let n = 0; n < N; n++) {
      const k = n * 3;
      if (W[n] === 0) { Q[k] = P[k]; Q[k + 1] = P[k + 1]; Q[k + 2] = P[k + 2]; continue; }
      V[k] += grav[0] * g; V[k + 1] += grav[1] * g; V[k + 2] += grav[2] * g;
      Q[k] = P[k] + V[k] * dt; Q[k + 1] = P[k + 1] + V[k + 1] * dt; Q[k + 2] = P[k + 2] + V[k + 2] * dt;
    }
    for (let it = 0; it < iters; it++) {
      // 풀이 순서를 반복마다 뒤집는다(2026-11-28). 제약은 고리마다 둘레의 한 방향(j가 커지는 쪽)으로 쌓여 있어, 늘 그 순서로 하나씩 풀 때(가우스-자이델) 팔꿈치 쪽 절반의 천이 한 덩어리로 감기는 큰 S자 꼬임이 됐다
      // (A/B 114 판정의 '꼬인 밧줄, 꽈배기, 비튼 수건'). 다른 값은 그대로 두고 순서만 번갈아 푸니 꼬임이 사라지고 접힘이 불규칙해졌다(살펴보기 out/dev/cuff/look2 F).
      // 고정된 순서에서는 고친 값이 늘 둘레의 같은 쪽으로 먼저 번져 좌굴이 한 방향으로 감기는 것으로 본다(추정). 팔꿈치 쪽 남는 천과 부풂을 줄인 시도(look1 B~D, look2 G·I)는 고른 사선 띠를 만들었다.
      // 그래도 끝 A/B 115(9–30)에서 판정자는 연속 프레임 몇 묶음에서 '같은 간격의 나선'을 적었다. 정지 화면에서 진 근거는 꼬임보다 소매 끝(고깔처럼 솟아 손이 없다)이었다
      const rev = it & 1;
      for (let cc = 0; cc < nC; cc++) {
        const c = rev ? nC - 1 - cc : cc;
        const na = cA[c * 2], nb = cA[c * 2 + 1], a = na * 3, b = nb * 3, wa = W[na], wb = W[nb];
        const dx = Q[b] - Q[a], dy = Q[b + 1] - Q[a + 1], dz = Q[b + 2] - Q[a + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9, e = ((d - cR[c]) / d) * cK[c] / (wa + wb);
        Q[a] += dx * e * wa; Q[a + 1] += dy * e * wa; Q[a + 2] += dz * e * wa;
        Q[b] -= dx * e * wb; Q[b + 1] -= dy * e * wb; Q[b + 2] -= dz * e * wb;
      }
      for (let n = 0; n < N; n++) {
        if (W[n] === 0) continue;
        const k = n * 3;
        if (RI[n] === last) Q[k + 1] = L;
        else if (Q[k + 1] < 0) Q[k + 1] = 0; else if (Q[k + 1] > L) Q[k + 1] = L;
        // 천이 팔에 걸려 미끄러지지 않는다(hold): 남는 천이 한쪽 끝으로 몰려 가지 않고 제자리에서 접힌다
        if (hold) Q[k + 1] += (Y0[n] - Q[k + 1]) * hold;
        const rb = rBody(Q[k + 1] / L) + h, rr = Math.hypot(Q[k], Q[k + 2]);
        if (rr < rb) { const f = rb / (rr || 1e-9); Q[k] *= f; Q[k + 2] *= f; }
      }
    }
    for (let n = 0; n < N * 3; n++) { V[n] = (Q[n] - P[n]) / dt * damp; P[n] = Q[n]; }
    if ((s + 1) % chunk === 0) yield;
  }
  return { P, NA, NL, L };
}

// 시뮬레이션 격자를 렌더 격자로 옮긴다: CylinderGeometry(1, 1, 1, cols, rows, true)를 y 0..1로 옮긴 것과 같은 꼭짓점 순서
// (행 0이 y 1 = 손목 쪽 끝, 점은 (sin θ, y, cos θ)). y는 L로 나눠 0..1(placeLimb가 길이를 늘린다).
// 천의 바깥 껍질을 팔 축에서 본 높이 지도 r(각, 길이)로 뜬다. 시뮬레이션에는 천끼리의 충돌이 없어 밀려 쌓인 천(손목 쪽 5 cm)이 서로 뚫고 지나가고,
// 시뮬레이션 격자를 그대로 그리면 그 자리의 삼각형이 안쪽을 향해 겉에서 안쪽 뒷면이 보였다(check (소1) 권총 재장전 0.16%).
// 각 줄의 각과 각 열의 길이를 한 방향으로 펴도(최소 1/4칸) 칸이 기울어 접히는 것은 막지 못했다(소매 하나에 34~318개, 같은 0.16%).
// 그래서 천의 삼각형을 (각, 길이) 평면의 고른 격자(MA × MY)에 펴 그리며 칸마다 가장 바깥 반지름을 남긴다. 접혀 겹친 천은 바깥 겹만 남고
// 겹의 끝이 가파른 턱이 된다. 고른 격자 위의 한 값 높이 지도라 어느 삼각형도 안쪽을 향하지 않는다.
// shade: 오목함(한 천 칸 떨어진 이웃 넷의 평균보다 축에 가까운 만큼, 접힌 골과 턱 밑의 그늘). 평균이 1 근처라 재질 표의 반사율은 그대로다
export function tubeToPositions(sim, cols, rows) {
  const { P, NA, NL, L } = sim, TAU = Math.PI * 2, N = NA * NL;
  const TH = new Float64Array(N), Y = new Float64Array(N), R = new Float64Array(N);
  for (let i = 0; i < NL; i++) for (let j = 0; j < NA; j++) {
    const n = i * NA + j, x = P[n * 3], z = P[n * 3 + 2], a0 = (j / NA) * TAU;
    let d = Math.atan2(z, x) - a0; d -= Math.round(d / TAU) * TAU;
    TH[n] = a0 + d; Y[n] = P[n * 3 + 1]; R[n] = Math.hypot(x, z);
  }
  // 높이 지도: 각 MA칸(0..2π, 주기), 길이 MY줄(0..L). 렌더 격자의 두 배
  const MA = cols * 2, MY = rows * 2 + 1, H = new Float64Array(MA * MY).fill(-1), da = TAU / MA, dy = L / (MY - 1);
  const tri = (a0, y0, r0, a1, y1, r1, a2, y2, r2) => {
    const det = (a1 - a0) * (y2 - y0) - (a2 - a0) * (y1 - y0);
    if (Math.abs(det) < 1e-14) return;
    const amin = Math.min(a0, a1, a2), amax = Math.max(a0, a1, a2), m0 = Math.max(0, Math.ceil(Math.min(y0, y1, y2) / dy - 1e-9)), m1 = Math.min(MY - 1, Math.floor(Math.max(y0, y1, y2) / dy + 1e-9));
    for (const sh of [-TAU, 0, TAU]) {
      const k0 = Math.ceil((amin + sh) / da - 1e-9), k1 = Math.floor((amax + sh) / da + 1e-9);
      for (let k = Math.max(0, k0); k <= Math.min(MA - 1, k1); k++) {
        const a = k * da - sh;
        for (let m = m0; m <= m1; m++) {
          const y = m * dy, w1 = ((a - a0) * (y2 - y0) - (a2 - a0) * (y - y0)) / det, w2 = ((a1 - a0) * (y - y0) - (a - a0) * (y1 - y0)) / det, w0 = 1 - w1 - w2;
          if (w0 < -1e-7 || w1 < -1e-7 || w2 < -1e-7) continue;
          const r = w0 * r0 + w1 * r1 + w2 * r2, q = m * MA + k;
          if (r > H[q]) H[q] = r;
        }
      }
    }
  };
  for (let i = 0; i + 1 < NL; i++) for (let j = 0; j < NA; j++) {
    const j1 = (j + 1) % NA, w = j1 === 0 ? TAU : 0, A = i * NA + j, B = i * NA + j1, C = A + NA, D = B + NA;
    tri(TH[A], Y[A], R[A], TH[B] + w, Y[B], R[B], TH[D] + w, Y[D], R[D]);
    tri(TH[A], Y[A], R[A], TH[D] + w, Y[D], R[D], TH[C], Y[C], R[C]);
  }
  // 빈 칸(삼각형 가장자리의 반올림)은 같은 줄의 가까운 값으로 채운다
  for (let m = 0; m < MY; m++) for (let k = 0; k < MA; k++) {
    if (H[m * MA + k] >= 0) continue;
    for (let s = 1; s < MA / 2; s++) { const l = H[m * MA + (k - s + MA) % MA], rr = H[m * MA + (k + s) % MA]; if (l >= 0 || rr >= 0) { H[m * MA + k] = l >= 0 && rr >= 0 ? (l + rr) / 2 : Math.max(l, rr); break; } }
  }
  // 겹의 턱을 반 칸 둥글린다(천의 접힌 끝은 둥글다. 렌더 격자의 두 배 지도를 반으로 뜰 때 계단이 생기지 않게)
  const Hs = new Float64Array(MA * MY);
  for (let m = 0; m < MY; m++) for (let k = 0; k < MA; k++) {
    if (m === 0 || m === MY - 1) { Hs[m * MA + k] = H[m * MA + k]; continue; }
    let s = 0, wsum = 0;
    for (let dm = -1; dm <= 1; dm++) for (let dk = -1; dk <= 1; dk++) { const wt = (2 - Math.abs(dm)) * (2 - Math.abs(dk)); s += H[(m + dm) * MA + (k + dk + MA) % MA] * wt; wsum += wt; }
    Hs[m * MA + k] = s / wsum;
  }
  const hk = Math.round(MA / NA), hm = Math.round((MY - 1) / (NL - 1));
  const at = (A, m, k) => A[Math.min(MY - 1, Math.max(0, m)) * MA + ((k % MA) + MA) % MA];
  const conc = new Float64Array(MA * MY);
  for (let m = 0; m < MY; m++) for (let k = 0; k < MA; k++) conc[m * MA + k] = (at(Hs, m, k - hk) + at(Hs, m, k + hk) + at(Hs, m - hm, k) + at(Hs, m + hm, k)) / 4 - Hs[m * MA + k];
  const bil = (A, a, y) => {
    const fk = ((a / da) % MA + MA) % MA, k = Math.floor(fk), tk = fk - k, fm = Math.min(MY - 1, Math.max(0, y / dy)), m = Math.min(MY - 2, Math.floor(fm)), tm = fm - m;
    return (at(A, m, k) * (1 - tk) + at(A, m, k + 1) * tk) * (1 - tm) + (at(A, m + 1, k) * (1 - tk) + at(A, m + 1, k + 1) * tk) * tm;
  };
  const pos = new Float32Array((rows + 1) * (cols + 1) * 3), shade = new Float32Array((rows + 1) * (cols + 1));
  for (let y = 0; y <= rows; y++) {
    const yy = (1 - y / rows) * L;
    for (let x = 0; x <= cols; x++) {
      // 렌더 격자의 각 θ = u·2π는 점 (sin θ, ·, cos θ)이라 시뮬레이션의 각으로는 π/2 − θ다
      const a = Math.PI / 2 - (x / cols) * TAU, v = y * (cols + 1) + x, o = v * 3, r = bil(Hs, a, yy);
      pos[o] = Math.cos(a) * r; pos[o + 1] = yy / L; pos[o + 2] = Math.sin(a) * r;
      shade[v] = Math.max(0.45, Math.min(1.12, 1 - bil(conc, a, yy) * 60));
    }
  }
  return { pos, shade };
}
