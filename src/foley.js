// 기계 소리 도구(2026-12-06 재장전 소리 다시 만들기, 사용자 지적 '총 장전소리 별론데? 실제 총장전소리 참고해서 다시 만들어').
// 전의 재장전 소리는 대역 잡음(긁힘)과 사인파 2~3개(울림)를 섞고, 봉우리와 20 ms 평균의 차이를 5.5 dB로 눌렀다(audio.js tame).
//  잰 결과(out/dev/reload2/diag-before.log): 긁힘의 스펙트럼 평탄도 0.3~0.6(쉭 하는 잡음), 걸림·노리쇠는 0.00x(종소리 같은 순음),
//  누르기 전에도 crest 8~13 dB이고 누른 뒤 6~9 dB, 봉우리 1 dB 안의 표본이 2~20배로 늘었다(꼭대기가 눌린 딸깍).
// 실제 부품 소리는 이렇게 생긴다(조사 요약 out/dev/reload2/research.md): 쇠끼리 부딪는 접촉은 0.05~0.3 ms라 넓은 대역이고, 부품의 모드 수십 개가
//  서로 다른 길이로 울린다. 울림 길이는 재질의 손실 계수 η로 정해진다: T60 ≈ 2.2/(f·η). 손에 쥔 쇠·알루미늄 조립품은 η 0.01~0.03(3 kHz에서 25~75 ms),
//  폴리머는 0.03~0.1(7~25 ms). 높은 모드일수록 빨리 죽는다. 미끄러짐은 표면이 걸렸다 풀리는(stick-slip) 잔 충격이 같은 부품의 모드를 울리는 것이다
//  (잡음을 거른 것이 아니다). 손은 살갗의 짧은 잡음과 총 몸통의 낮은 모드다. 천(주머니)은 울림이 없는 넓은 잡음이다.
// 그래서 모든 소리를 '부품(모드 묶음)을 무엇으로 들뜨게 하나'로 짓는다: ring(들뜸, 부품). 들뜸은 충격(hit), 미끄러짐(slide), 손(palm)이다.
import { mulberry32 } from './rng.js';

export const SR = 48000;
const TAU = Math.PI * 2;
export const buf = (s) => new Float32Array(Math.max(1, Math.floor(s * SR)));
export function mix(dst, src, at = 0, g = 1) { const o = Math.floor(at * SR); for (let i = 0; i < src.length && i + o < dst.length; i++) if (i + o >= 0) dst[i + o] += src[i] * g; return dst; }

// 부품: 모드 묶음 [{ f, tau, a }]. lo~hi(Hz) 로그 대역에 n개를 칸마다 흔들어 놓는다(때마다 모드가 몇 % 다르다).
//  울림은 손실 계수 eta로: tau = T60/6.91 = 0.318/(f·eta), 모드마다 ±30%. tilt는 높은 모드의 크기 기울기.
//  fixed는 따로 정한 모드 [Hz, eta, 크기](때마다 ±5% 흔든다)
export function body(r, { lo, hi, n = 16, eta = 0.02, tilt = 0.3, fixed = [] }) {
  const m = fixed.map(([f, e, a]) => { const ff = f * (0.95 + 0.1 * r()); return { f: ff, tau: 0.318 / (ff * e), a }; });
  for (let k = 0; k < n; k++) {
    const f = lo * (hi / lo) ** ((k + r()) / n);
    m.push({ f, tau: 0.318 / (f * eta) * (0.7 + 0.6 * r()), a: (0.35 + 0.65 * r()) * (lo / f) ** tilt });
  }
  return m;
}
// 들뜸 e를 모드 묶음에 통과시킨다(모드마다 2극 공진기, 충격 응답이 R^n·sin). 모드는 마지막 들뜸에서 6τ 뒤에 끊는다
export function ring(e, modes, len = e.length) {
  const y = new Float32Array(len);
  let last = 0; for (let i = e.length - 1; i >= 0; i--) if (e[i] !== 0) { last = i; break; }
  for (const { f, tau, a } of modes) {
    if (f >= SR * 0.45 || !a) continue;
    const w = TAU * f / SR, R = Math.exp(-1 / (tau * SR)), c1 = 2 * R * Math.cos(w), c2 = -R * R, b = Math.sin(w) * a;
    const end = Math.min(len, last + Math.ceil(tau * 6 * SR));
    let y1 = 0, y2 = 0;
    for (let i = 0; i < end; i++) { const v = c1 * y1 + c2 * y2 + (i < e.length ? e[i] : 0) * b; y2 = y1; y1 = v; y[i] += v; }
  }
  return y;
}
// 충격 하나를 들뜸에 더한다: 반사인 힘 펄스(접촉 시간 tc초). 쇠끼리 0.05~0.15 ms, 쇠와 폴리머 0.2~0.5 ms, 손바닥 2~5 ms.
//  접촉이 길수록 높은 모드를 덜 울린다(첫 영점 1.5/tc Hz)
export function hit(e, at, amp, tc) {
  const o = Math.floor(at * SR), n = Math.max(1, Math.round(tc * SR));
  for (let i = 0; i < n && o + i < e.length; i++) if (o + i >= 0) e[o + i] += amp * Math.sin(Math.PI * (i + 0.5) / n) * (2 / n);   // 넓이를 tc와 상관없이 맞춘다
  return e;
}
// 미끄러짐: t0부터 dur초 동안 걸렸다 풀리는 잔 충격. rate(초당 개수)와 세기는 속도 모양 v(u)(u = 0~1)를 따른다.
//  세기는 대부분 작고 가끔 크다(u^grit, grit가 클수록 거칠다). tc는 잔 충격의 접촉 시간, floor는 그 사이의 고른 마찰(잡음) 몫
export function slide(r, e, t0, dur, { rate = 900, amp = 0.25, grit = 2.5, tc = 0.0001, floor = 0.15, v = (u) => Math.sin(Math.PI * Math.min(1, u * 1.15)) } = {}) {
  let t = 0;
  while (t < dur) {
    const s = Math.max(0.05, v(t / dur));
    t += -Math.log(1 - r() * 0.999) / (rate * s);
    if (t >= dur) break;
    hit(e, t0 + t, amp * s * r() ** grit * (r() < 0.5 ? -1 : 1), tc * (0.7 + 0.6 * r()));
  }
  const o = Math.floor(t0 * SR), n = Math.floor(dur * SR);
  for (let i = 0; i < n && o + i < e.length; i++) e[o + i] += (r() * 2 - 1) * floor * amp * 0.08 * Math.max(0, v(i / n));
  return e;
}
// 2차 필터(RBJ): hp·lp. 제자리에서 거른다
function bq(x, type, f0, q = 0.707) {
  const w = TAU * f0 / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q); let b0, b1, b2;
  if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; } else { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
  const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; x[i] = v; }
  return x;
}
// 천: 울림 없는 넓은 잡음(lo~hi Hz)을 거친 알갱이로 조였다 푼다(2~10 ms마다 새 세기 1 − depth·난수, 100~500 Hz 변조). 속도 모양 v(u)
export function cloth(r, len, at, dur, amp, { lo = 300, hi = 4000, depth = 0.6, v = (u) => Math.sin(Math.PI * u) } = {}) {
  const x = buf(len), o = Math.floor(at * SR), n = Math.floor(dur * SR);
  let g = 0, gt = 0;
  for (let i = 0; i < n && o + i < x.length; i++) { if (i >= gt) { g = 1 - depth * r(); gt = i + Math.floor(SR / (100 + 400 * r())); } x[o + i] = (r() * 2 - 1) * g * amp * v(i / n); }
  return bq(bq(bq(bq(x, 'hp', lo), 'hp', lo), 'lp', hi), 'lp', hi);
}
// 손바닥·손가락: 살갗이 닿는 짧은 잡음(저역, 2~5 ms)과 총 몸통의 낮은 모드(150~400 Hz, 20~40 ms)
export function palm(r, len, at, amp, { lp = 1800, ms = 4, low = [[220, 0.007, 1]] } = {}) {
  const x = buf(len), o = Math.floor(at * SR), n = Math.floor(ms * 0.006 * SR);
  let s = 0; const a = Math.exp(-TAU * lp / SR);
  for (let i = 0; i < n && o + i < x.length; i++) { const t = i / SR; s = (1 - a) * (r() * 2 - 1) + a * s; x[o + i] += s * Math.exp(-t / (ms / 1000)) * Math.min(1, t / 0.0004) * amp; }
  const e = hit(buf(len), at, amp * 0.6, ms / 1000 * 0.7);
  return mix(x, ring(e, low.map(([f, tau, aa]) => ({ f: f * (0.95 + 0.1 * r()), tau, a: aa }))), 0, 1);
}
export const peakOf = (x) => { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); return p; };
export const norm = (x, p = 1) => { const m = peakOf(x); if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= p / m; return x; };
export const fadeEnd = (x, s = 0.02) => { const b = Math.floor(s * SR); for (let i = 0; i < b && i < x.length; i++) x[x.length - 1 - i] *= i / b; return x; };
export { mulberry32 };

// ---------- 재장전 동작 소리(audio.js가 rl_<총>_<동작>으로 부른다) ----------
// 부품 표(GUNS): 부품마다 모드 대역(lo~hi Hz), 수(n), 손실 계수(eta). 같은 부품은 동작이 달라도 같은 재질로 운다.
//  catch: 탄창 멈치·단추·걸쇠 같은 작은 강철 부품(2.5~7 kHz). mag: 탄창 몸통. rcv: 탄창 자리를 둘러싼 리시버(AR 알루미늄, AK 찍어 낸 강판,
//  H17 폴리머 하부, 권총 폴리머 틀). bolt: 노리쇠 뭉치(권총은 강철 슬라이드)와 그것이 닫히며 부딪는 총열 연장부(주 모드 1.2~5 kHz, T60 30~80 ms).
//  upper: 노리쇠가 달리는 리시버가 탄창 자리와 다를 때(H17 알루미늄 상부). weight: 총 몸통의 낮은 모드 [Hz, τ초](150~400 Hz, 20~40 ms), heavy는 그 크기 배수. coil: AR 완충 관 속 용수철(관 안쪽을 긁고 2~6 kHz로 100~300 ms 반짝인다).
//  ftc: 탄창·노리쇠 마찰의 접촉 시간(쇠끼리 0.08~0.1 ms, H17 폴리머 탄창 자리 0.3 ms). pouch: 주머니 천의 대역(총마다 다른 주머니로 두었다: C5 찍찍이 코듀라, R47 캔버스, H17 두툼한 주머니, 권총 카이덱스)
// 동작 값의 시간은 조사한 값을 따른다: 놓고 닫히기까지 AR 35~50 ms, AK·H17 45~70 ms, 권총 15~25 ms. 탄창 마찰 30~80 ms, 손잡이 100~250 ms,
//  주머니 150~400 ms, 닫힘 뒤 물림 틱 3~15 ms, AK 덜걱임 10~40 ms
export const GUNS = {
  carbine: {   // C5: 알루미늄 리시버, 강철 노리쇠, 폴리머 탄창. 딸깍이 또렷하고 완충 용수철이 긁으며 반짝인다
    catch: { lo: 2600, hi: 6500, n: 6, eta: 0.03, fixed: [[3300, 0.03, 2.2], [5100, 0.03, 1.6]] }, mag: { lo: 900, hi: 6000, n: 10, eta: 0.07, tilt: 0.2 },
    rcv: { lo: 1200, hi: 7500, n: 16, eta: 0.02, tilt: 0.1 }, weight: [240, 0.006],
    bolt: { lo: 1400, hi: 7000, n: 16, eta: 0.017, tilt: 0.1, fixed: [[1650, 0.013, 2.6], [2600, 0.013, 2.4], [3900, 0.014, 1.8], [5600, 0.016, 1.2]] },
    coil: { lo: 2000, hi: 6000, n: 22, eta: 0.005, tilt: 0 }, ftc: 0.00009,
    out: { click: 0.25, dur: 0.09, rate: 2200, grit: 1.8 }, pouch: { dur: 0.32, velcro: 0.04, lo: 500, hi: 4000 },
    enter: { tick: 0.4, dur: 0.075, rate: 2400, grit: 1.8 }, seat: { tc: 0.00011, stop: 0.45, palm: 0.25, rattle: 0 },
    pull: { latch: 0.35, dur: 0.18, rate: 1300, grit: 2.3, stop: 0.35, coil: 1.0 }, slam: { travel: 0.042, strip: 0.3, ticks: [0.5, 0.3], rattle: 0, handle: 0.25, coil: 1.2, dense: 0.5 },
    // pull.rate 2000 → 1300(2026-12-07): 초당 2000개의 잔 충격은 고른 잡음에 가까워 첨도가 시드 60개 중 최소 5.94였고(검사 (재6) 6), 재장전을 7 dB 올리자 마이크 포화로 5.8이 됐다. 1300에서 최소 6.28(out/dev/loud/pull-exp.log)
  },
  akm: {       // R47: 찍어 낸 강판 리시버, 무거운 강철 노리쇠 뭉치(손잡이가 한 덩어리), 강철 탄창. 낮고 무겁고, 헐거워 덜걱인다. 관 트왕은 없다
    catch: { lo: 1700, hi: 4500, n: 6, eta: 0.02, fixed: [[2100, 0.02, 2.2], [3100, 0.02, 1.8]] }, mag: { lo: 700, hi: 4000, n: 14, eta: 0.02, tilt: 0.2 },
    rcv: { lo: 450, hi: 3500, n: 22, eta: 0.012, tilt: 0.2 }, weight: [160, 0.012],
    bolt: { lo: 700, hi: 4000, n: 18, eta: 0.014, tilt: 0.25, fixed: [[1200, 0.022, 2.6], [1900, 0.02, 2.4], [2800, 0.02, 1.8], [4000, 0.02, 1.6]] },
    coil: null, ftc: 0.0001,
    out: { click: 0.2, rock: 0.45, dur: 0.1, rate: 1100, grit: 2.4 }, pouch: { dur: 0.34, velcro: 0, lo: 400, hi: 3500 },
    enter: { hook: 0.4, dur: 0.11, rate: 1000, grit: 2.6 }, seat: { tc: 0.00012, stop: 0.6, palm: 0, rattle: 4 },
    pull: { latch: 0, dur: 0.2, rate: 1200, grit: 2.4, stop: 0.6, coil: 0 }, slam: { travel: 0.058, strip: 0.35, ticks: [0.45, 0.35], rattle: 5, handle: 0, coil: 0, dense: 0.5 },
  },
  scar: {      // H17: 폴리머 하부(멈치 딸깍을 죽이고 탄창 마찰이 무르다, ftc)와 짧게 우는 알루미늄 상부(노리쇠 레일), 무거운 7.62 강철 탄창. 둔하고 낮은 쿵, 완충 관이 없다
    catch: { lo: 2000, hi: 5500, n: 6, eta: 0.05, fixed: [[2500, 0.05, 2], [4100, 0.05, 1.4]] }, mag: { lo: 700, hi: 5000, n: 12, eta: 0.015, tilt: 0.2 },
    rcv: { lo: 220, hi: 2200, n: 14, eta: 0.08, tilt: 0.3 }, upper: { lo: 700, hi: 5000, n: 14, eta: 0.03, tilt: 0.4 }, weight: [180, 0.013], heavy: 2.0,
    bolt: { lo: 900, hi: 4500, n: 16, eta: 0.025, tilt: 0.6, fixed: [[1400, 0.02, 2.6], [2250, 0.02, 2.2], [3400, 0.022, 1.4]] },
    coil: null, ftc: 0.0003,
    out: { click: 0.25, dur: 0.1, rate: 1200, grit: 2.4 }, pouch: { dur: 0.4, velcro: 0, lo: 250, hi: 2000 },
    enter: { tick: 0.5, dur: 0.085, rate: 900, grit: 3.4 }, seat: { tc: 0.0001, stop: 0.8, palm: 0.8, rattle: 0 },
    pull: { latch: 0.2, dur: 0.2, rate: 900, grit: 3.6, tc: 0.00012, stop: 0.25, stopTc: 0.0004, coil: 0 }, slam: { travel: 0.05, strip: 0.2, ticks: [0.4], rattle: 1, handle: 0.15, coil: 0, dense: 0.4 },
  },
  pistol: {    // 권총: 강철 슬라이드, 폴리머 틀, 작은 강철 탄창. 부품이 작아 높고 짧다. 탄창 단추는 조용하고 슬라이드 멈치를 누르면 15~25 ms 뒤 닫힌다
    catch: { lo: 3500, hi: 9000, n: 6, eta: 0.03, fixed: [[4300, 0.03, 2], [6800, 0.03, 1.4]] }, mag: { lo: 2000, hi: 9000, n: 12, eta: 0.02, tilt: 0 },
    rcv: { lo: 1500, hi: 6000, n: 10, eta: 0.08, tilt: 0.2 }, weight: [330, 0.005],
    bolt: { lo: 2000, hi: 9500, n: 16, eta: 0.014, tilt: 0, fixed: [[2300, 0.012, 2.4], [3600, 0.012, 2.2], [5400, 0.013, 1.8], [7600, 0.015, 1.2]] },
    coil: null, ftc: 0.00008,
    out: { click: 0.15, dur: 0.07, rate: 2400, grit: 1.8 }, pouch: { dur: 0.26, velcro: 0, lo: 1200, hi: 8000 },
    enter: { tick: 0.35, dur: 0.05, rate: 2600, grit: 1.8 }, seat: { tc: 0.0001, stop: 1, palm: 0.35, rattle: 0 },   // stop: 손바닥에 밀린 탄창이 끝에 닿는 두 번째 딸깍. 걸쇠 딸깍만큼 세다(0.35에서 올림, 검사 (재7))
    pull: null, slam: { travel: 0.02, strip: 0.2, ticks: [0.35], rattle: 0, handle: 0, coil: 0, dense: 0.4 },
  },
};
const scaleModes = (m, g) => m.map((x) => ({ ...x, a: x.a * g }));
const wobble = (r, x, p = 0.15) => x * (1 - p + 2 * p * r());   // 시각을 ±p 흔든다
const sgn = (r) => (r() < 0.5 ? -1 : 1);
// 노리쇠: 주 모드(fixed, 1.2~5 kHz, T60 30~80 ms)는 그대로, 나머지 촘촘한 모드는 dense배(닫힘의 넓은 딸깍을 만들고 꼬리는 주 모드가 맡는다)
const boltModes = (r, B, dense = 1) => { const m = body(r, B), k = B.fixed?.length ?? 0; return m.map((x, i) => (i < k ? x : { ...x, a: x.a * dense })); };

// 탄창 빠짐: 엄지로 멈치(단추)를 누르는 작은 딸깍 → 탄창이 탄창 자리 벽을 60~100 ms 긁으며 떨어진다.
//  AK는 멈치 손잡이를 밀고 탄창을 앞으로 젖혀 앞 걸쇠가 빠지며 찰캉한다(rock)
export function rlOut(r, G) {
  const O = G.out, len = 0.3, e1 = buf(len), e2 = buf(len);
  hit(e1, 0.004, O.click, 0.0001);
  let at = wobble(r, 0.014);
  if (O.rock) { hit(e2, at, O.rock, 0.00012); at += wobble(r, 0.03); }
  slide(r, e2, at, wobble(r, O.dur), { rate: O.rate, grit: O.grit, amp: 0.5, tc: G.ftc, floor: 0.12, v: (u) => Math.min(1, u * 4) * (1 - 0.3 * u) });
  return fadeEnd(mix(ring(e1, body(r, G.catch)), ring(e2, [...body(r, G.mag), ...scaleModes(body(r, G.rcv), 0.5)])), 0.03);
}
// 주머니: (찍찍이 덮개를 젖히는 촘촘한 딸깍임) → 손과 탄창이 천을 스친다(150~400 ms, 울림 없는 넓은 잡음, 거친 변조) → 탄창이 빠지며 천 끝을 긁는다
export function rlPouch(r, G) {
  const P = G.pouch, len = P.dur + 0.1, d = wobble(r, P.dur);
  const y = cloth(r, len, 0, d, 1, { lo: P.lo, hi: P.hi, v: (u) => Math.min(1, u * 6) * (1 - 0.5 * u) * (0.6 + 0.4 * Math.sin(Math.PI * u)) });
  if (P.velcro) { const e = buf(len); slide(r, e, 0.004, wobble(r, P.velcro), { rate: 4000, grit: 1.6, amp: 1, tc: 0.00004, floor: 0, v: (u) => 1 - 0.5 * u }); mix(y, bq(bq(e, 'hp', 1500), 'lp', 7000), 0, 0.2); }
  const e2 = buf(len); slide(r, e2, d * 0.6, d * 0.35, { rate: 800, grit: 2.0, amp: 0.07, tc: 0.0004, floor: 0.2 });   // 탄창 몸통이 천 끝을 긁으며 나온다
  return fadeEnd(mix(y, ring(e2, body(r, G.mag)), 0, 1), 0.04);
}
// 탄창 들어감: 탄창 끝이 탄창 자리에 들어가는 가벼운 틱 → 30~80 ms 긁으며 올라감(빠르게-느리게-빠르게).
//  AK는 먼저 앞 걸쇠를 탄창 자리 앞에 걸고(찰캉, hook) 뒤를 들어 올리며 돌린다(100 ms 남짓 긁힘)
export function rlEnter(r, G) {
  const N = G.enter, len = N.dur + 0.1, e = buf(len);
  let at = 0.002;
  if (N.hook) { hit(e, at, N.hook, 0.00012); at += wobble(r, 0.018); } else { hit(e, at, N.tick, 0.00015); at += 0.004; }
  slide(r, e, at, wobble(r, N.dur), { rate: N.rate, grit: N.grit, amp: 0.55, tc: G.ftc, floor: 0.12, v: N.hook ? (u) => 0.5 + 0.5 * u : (u) => 0.45 + 0.55 * Math.abs(Math.cos(Math.PI * u)) });
  return fadeEnd(ring(e, [...scaleModes(body(r, G.mag), 0.8), ...scaleModes(body(r, G.rcv), 0.7)]), 0.02);
}
// 탄창 걸림: 멈치가 탄창 홈에 튀어 들어가는 딸깍(걸쇠의 모드) + 탄창이 멈춤면에 닿음(2~5 ms 뒤, 리시버·탄창·몸통) + 손바닥(0~30 ms 뒤).
//  헐거운 AK는 잔 덜걱임. H17은 폴리머 하부가 딸깍을 둔하게 받는다(긴 접촉)
export function rlSeat(r, G) {
  const S = G.seat, len = 0.3, ec = buf(len), e = buf(len);
  hit(ec, 0.002, 1, S.tc);
  hit(e, 0.002 + 0.002 + r() * 0.003, S.stop, S.tc * 1.5);
  for (let k = 0; k < S.rattle; k++) hit(e, 0.01 + r() * 0.03, (0.06 + r() * 0.1) * sgn(r), 0.0001);
  const y = mix(ring(ec, body(r, G.catch)), ring(e, [...scaleModes(body(r, G.rcv), 0.8), ...scaleModes(body(r, G.mag), 0.4), { f: G.weight[0], tau: G.weight[1], a: 0.6 * (G.heavy ?? 1) }]));
  if (S.palm) mix(y, palm(r, len, 0.004 + r() * 0.025, S.palm, { low: [[G.weight[0], G.weight[1] * 1.5, 1]] }), 0, 1);
  return fadeEnd(y, 0.03);
}
// 장전 손잡이 당김: (AR·H17) 손잡이 걸쇠가 빠지는 딸깍 → 노리쇠 뭉치가 레일을 100~250 ms 긁으며 뒤로 → 뒤 끝에 닿음(stop).
//  AR은 눌리는 완충 용수철이 관 안쪽을 긁는다(coil). AK는 걸쇠 없이 뭉치 전체가 거칠게 긁고 뒤 끝에서 쇠가 쾅 한다.
//  권총은 슬라이드 멈치를 엄지로 누르는 작은 딸깍이다(슬라이드는 slam에서 15~25 ms 뒤 닫힌다)
export function rlPull(r, G) {
  const len = 0.32;
  if (!G.pull) { const e = buf(len); hit(e, 0.003, 0.6, 0.0001); slide(r, e, 0.006, 0.01, { rate: 1600, grit: 2, amp: 0.2, tc: 0.0001, floor: 0.1 }); return fadeEnd(ring(e, [...body(r, G.catch), ...scaleModes(body(r, G.bolt), 0.3)]), 0.03); }
  const P = G.pull, e1 = buf(len), e2 = buf(len), ec = buf(len);
  if (P.latch) hit(e1, 0.003, P.latch, 0.00008);
  const d = wobble(r, P.dur), t0 = 0.01;
  slide(r, e2, t0, d, { rate: P.rate, grit: P.grit, amp: 0.5, tc: P.tc ?? G.ftc, floor: 0.12, v: (u) => Math.sin(Math.PI * Math.min(1, 0.15 + u * 0.85)) + 0.25 });
  hit(e2, t0 + d, P.stop, P.stopTc ?? 0.00025);
  const y = mix(ring(e1, body(r, G.catch)), ring(e2, [...scaleModes(body(r, G.bolt), 0.8), ...scaleModes(body(r, G.upper ?? G.rcv), 0.6), { f: G.weight[0], tau: G.weight[1], a: 0.4 }]));
  if (G.coil && P.coil) { slide(r, ec, t0 + d * 0.1, d * 0.9, { rate: 2600, grit: 2.6, amp: P.coil, tc: 0.00006, floor: 0.05 }); mix(y, ring(ec, body(r, G.coil)), 0, 1); }
  return fadeEnd(y, 0.03);
}
// 노리쇠(슬라이드) 닫힘: 놓은 뒤 앞으로 달리며 탄을 벗기는 부드러운 긁힘(travel, strip) → 총열 연장부에 부딪음(1 ms 안의 공격, 가장 큰 소리) →
//  3~15 ms 뒤 물림 틱 1~2개(ticks) → AK는 덮개와 손잡이가 10~40 ms 덜걱인다(rattle). AR·H17은 손잡이가 제자리에 걸린다(handle).
//  AR 완충 용수철은 달리는 동안 관을 긁고 부딪음에 100~300 ms 반짝인다(coil)
export function rlSlam(r, G) {
  const S = G.slam, len = 0.45, e = buf(len), eh = buf(len), ec = buf(len);
  const t0 = wobble(r, S.travel, 0.1);
  slide(r, e, 0.002, t0 - 0.004, { rate: 2200, grit: 2.4, amp: S.strip, tc: 0.0001, floor: 0.1, v: (u) => 0.3 + 0.7 * u });
  hit(e, t0, 1, 0.00006);
  let tt = t0; for (const a of S.ticks) { tt += 0.003 + r() * 0.006; hit(e, tt, a * (0.8 + 0.4 * r()), 0.00008); }
  for (let k = 0; k < S.rattle; k++) hit(e, t0 + 0.01 + r() * 0.03, (0.1 + r() * 0.12) * sgn(r), 0.00012);
  if (S.handle) hit(eh, t0 + 0.012 + r() * 0.01, S.handle, 0.00008);
  const y = mix(ring(e, [...boltModes(r, G.bolt, S.dense), ...scaleModes(body(r, G.upper ?? G.rcv), 0.6 * S.dense), { f: G.weight[0], tau: G.weight[1], a: 0.8 * (G.heavy ?? 1) }]), ring(eh, body(r, G.catch)));
  if (G.coil && S.coil) { slide(r, ec, 0.002, t0 - 0.004, { rate: 3000, grit: 2.6, amp: S.coil * 0.6, tc: 0.00006, floor: 0.05 }); hit(ec, t0, S.coil, 0.00006); mix(y, ring(ec, body(r, G.coil)), 0, 1); }
  return fadeEnd(y, 0.04);
}
export const RL_RECIPES = { out: rlOut, pouch: rlPouch, enter: rlEnter, seat: rlSeat, pull: rlPull, slam: rlSlam };
