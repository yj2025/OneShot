// 소리: 전부 코드로 합성. 몸에 단 카메라 마이크로 녹음된 것처럼 — 근접 총성은 찌그러지고, 직후 주변음이 줄어든다.
import { mulberry32 } from './rng.js';
import { GUNS, RL_RECIPES } from './foley.js';
import { DIFF } from './difficulty.js';
import { restExertion, GAIT } from './player.js';

const SR = 48000;
const TAU = Math.PI * 2;

// 마이크(buildChain): 캡슐 저음 손실 주파수, 3 kHz 존재감, 프리앰프 포화가 시작되기 전까지 받는 입력 범위, 코덱 대역, 출력 이득
export const MIC = { capsuleHz: 200, presenceDb: 4, drive: 6, codecHz: 11000, post: 0.9 };

// 게임이 소리를 내는 이득과 잔향 보내기(소리 음색 묶음, 2026-11-23). main.js와 측정(offlineStats, npm run audio)이 같은 표를 쓴다.
// 전에는 게임과 측정이 이득을 따로 적어, 게임의 믹스를 바꿔도 out/audio.json이 따라가지 않았다.
// 이득은 마이크 앞 공기에서의 크기다. 가까운 총성(1.75~3.5)은 프리앰프를 넘쳐 찌그러지고, 몸 소리(0.05~0.3, 재장전 손 동작은 0.4~0.85)는 대개 그대로 지난다(재장전 딸깍은 포화가 1~2 dB 누른다, 2026-12-07)
const dbScale = (o, db) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v * 10 ** (db / 20)]));
export const MIX = {
  rifle: { gain: 3.5, send: 0.5, agc: 0.4, agcRecover: 1.5 },     // 플레이어의 총성
  pistol: { gain: 3.0, send: 0.5, agc: 0.45, agcRecover: 1.3 },
  botRifle: { gain: 4.4, send: 0.6, agc: 0.6, agcRecover: 1.0, agcNear: 6 },   // 봇 총성(거리 감쇠 전). agcNear m 안이면 자동 이득이 내려간다
  // walk·slow·sprint 칸은 걸음 종류 표(player.js GAIT)의 줄 이름이다. slow(Ctrl 천천히 걷기, 2026-12-02)는 걷기의 0.3배
  step: { walk: 0.12, slow: 0.036, sprint: 0.17, land: 0.14, landK: 0.09, jump: 0.09, vaultHands: 0.1, vaultFeet: 0.07, bot: 0.3, send: 0.25 },
  rustle: { walk: 0.045, slow: 0.018, sprint: 0.08, land: 0.09, move: 0.1, reload: 0.07, switch: 0.1 },
  // hand: 재장전 손 동작 소리(RELOAD_SND)의 울림 보내기. 마이크에서 30 cm 안의 소리라 직접음이 울림보다 10 dB쯤 커야 한다(send 0.2에서는 방 울림이 직접음보다 컸다, 2026-12-06)
  reload: { magOut: 0.16, magIn: 0.19, charge: 0.19, dry: 0.15, switchMag: 0.05, magDrop: 0.11, send: 0.2, hand: 0.03 },
  casing: { gain: 0.06, send: 0.15 },          // 첫 번째 닿음. n번째 튐은 gain/(n+1)
  impact: { gain: 0.55, near: 0.5 },           // 탄이 맞은 자리(거리 감쇠 전)
  snap: 0.55, bodyHitSelf: 0.5, bodyHitBot: 0.5, bodyFall: 0.5,
  // 숨: 이득 = base + 숨 가쁨·exert. 거친 숨(숨 가쁨 0.5 넘음)은 0.11에서 0.07로, 정규화 봉우리는 0.5에서 0.3(보통 숨과 같다)으로 내렸다(2026-12-06, 숨 가쁨 1.0에서 −7 dB, 걷기 −1.5 dB).
  //  사용자 '장전 소리 자체는 괜찮은 것 같은데 숨소리랑 같이 비교해보면 작다고 느껴져': 0.5초 이어지는 거친 숨이 몇 ms짜리 딸깍보다 크게 들렸다(검사 (재7))
  //  2026-12-07 검토: 숨 가쁨은 두 발 맞고 눌리면 1.8까지 올라 숨이 그만큼 더 커졌고(재7이 1.0만 쟀다), 거친 숨을 낮추며 한 발 맞은 숨이 걷는 숨과 거의 같아졌다(0.8 dB).
  //  그래서 이득을 breathGain으로 나눴다: 보통 숨 = base + 숨 가쁨·exert(걷기 0.3에서 0.059), 거친 숨 = heavy[0](한 발 맞음 0.5)에서 heavy[1](달리기 1.0)까지. 숨 가쁨은 1에서 자른다(검사 (숨1))
  //  울림 보내기는 0.05에서 0.015로 내렸다(2차 검토): 입은 가슴의 마이크에서 손(RL.hand 0.03)보다 가까워 직접음이 울림보다 더 크다. 0.05에서는 큰 방(hall)의 숨이 실외보다 3.5 dB 커서 딸깍을 덮었다(검사 (재7), 네 구역)
  //  db: 숨 전체를 올리는 크기(2026-12-07 들리는 크기 맞춤). 사용자 '숨소리랑 탄창 교체 소리 둘다 거의 안들릴정도로 작아졌어. 총소리에 맞춰서 좀 더 들리면 좋을 것 같아'.
  //  한 발 맞은 숨이 실외 주변음보다 2 dB 넘게, 총성보다 26 dB 안으로 들리게 했다(검사 (들1)(들2), 조사 out/dev/loud/research.txt). 숨끼리의 차이((숨1))는 그대로다. 재장전은 총마다 5~7 dB 올라 (재7)의 400 ms 여유가 1~3 dB 줄었다(가장 작은 여유 권총 8.6 dB, 기준 6 dB)
  breath: { base: 0.05, exert: 0.03, heavy: [0.10, 0.115], send: 0.015, db: 8 },
  // 주변음: 처음 값(실외 1.0, 실내에서 듣는 바깥 0.16, 실내 0.32, 큰 방 0.24)에서 8 dB 내렸다(2026-12-07). 실제 바디캠은 바람과 주변음을 눌러 녹음하고(조사),
  //  숨과 재장전이 그 위로 들려야 한다(검사 (들1))
  amb: dbScale({ outdoor: 1.0, indoorOut: 0.16, indoor: 0.32, hall: 0.24 }, -8),
  // 마이크를 스치는 바람(패너 없이 마이크로). turn: 빠르게 돌 때(SPEC '빠르게 돌면 마이크에 바람 소리가 스친다'), move: 움직이는 빠르기(5 m/s에서 다 참), outdoor: 실외의 바닥 몫.
  //  bedDb: move와 outdoor에 곱한다. 주변음과 같이 8 dB 내려 주변음과의 사이를 전과 같게 두었다(2026-12-07 독립 검토: 주변음만 내려 걷는 동안의 바람이 주변음보다 6~7 dB 밑까지 올라왔다).
  //  돌 때의 바람은 그대로다(짧게 스치는 효과)
  wind: { turn: 0.7, move: 0.08, outdoor: 0.03, bedDb: -8 },
};
// 바람의 이득(게임 update와 측정 offlineStats가 같이 쓴다)
export function windGain(yawVel, speed, zone) {
  const W = MIX.wind;
  return Math.min(1, Math.max(0, Math.abs(yawVel) - 1.2) / 5) * W.turn + (Math.min(1, speed / 5) * W.move + (zone === 'outdoor' ? W.outdoor : 0)) * 10 ** (W.bedDb / 20);
}

// 재장전 소리 표(2026-12-06): 총(kind: carbine·akm·scar·pistol) → 재장전 단계(weapons.js의 이벤트) → [[소리, 이득, 늦춤 초], ...].
// 게임(main.js)과 측정(offlineStats)이 같이 쓴다. 고치기 전에는 모든 총이 같은 소리 넷(rustle, magOut, magIn, charge)을 썼다.
// 단계: reloadStart(손이 총을 떠남), magOut(탄창이 빠짐), pouch(손이 주머니에 닿음), magEnter(탄창 끝이 탄창 자리에 들어감), magIn(걸림),
//  charge(빈 탄창: 장전 손잡이를 당기고(pull) 잠깐 뒤 놓아 노리쇠가 닫힘(slam). 권총은 슬라이드 멈치를 누르자 슬라이드가 닫힘)
// 동작 소리(foley.js)는 마이크 사슬의 선형 부분(저음 거름, 3.2 kHz 강조, 코덱 고음 거름, micEq)을
//  지난 봉우리가 1이 되게 맞춘다(micNorm). 누르지 않는다(2026-12-06 23:01). 그래서 이득이 포화 전의 녹음된 봉우리를 정한다: 이득 = 10^((RL_PEAK + RL_GUN_DB)/20) / MIC.post(사슬 끝의 이득). 2026-12-07부터 딸깍이 −2.3~−6 dBFS를 겨냥해 포화가 1~2 dB 누른다.
//  걸림과 노리쇠 닫힘이 가장 크고(400 ms 크기가 가까운 총성보다 9 dB 넘게 작게, 검사 (음2)(들2)), 긁힘과 주머니 소리도 실외 주변음보다 들린다(검사 (재1)(재2)).
//  전에는 소리마다 마이크 앞의 봉우리만 1로 맞춰, 같은 조리법도 변종(난수)과 대역(고음 긁힘은 사슬에서 커진다)에 따라 녹음된 봉우리가 ±3 dB 달랐고,
//  잰 값으로 맞춘 보정표는 다른 변종에서 어긋났다(PROGRESS.md 2026-12-06 19:37)
// 거친 숨을 쓰는지(게임 update와 측정 offlineStats가 같이 쓴다)
//  다친 몸은 늘 거친 숨이다: 가장 약한 한 발(피해 36)로 다친 몸은 가만히 있으면 숨 가쁨이 0.496에 머물러, 0.5 기준만 보면 보통 숨으로 돌아갔다(2차 검토, 검사 (숨1))
export function breathHeavy(exertion, wounded) { return exertion > 0.5 || !!wounded; }
// 숨의 이득(게임 update와 측정 offlineStats가 같이 쓴다). heavy: 숨 가쁨 0.5 넘음(거친 숨). 숨 가쁨은 0~1로 자른다(MIX.breath)
export function breathGain(exertion, heavy) {
  const B = MIX.breath, e = Math.min(1, Math.max(0, exertion));
  return (heavy ? B.heavy[0] + (B.heavy[1] - B.heavy[0]) * Math.max(0, e - 0.5) / 0.5 : B.base + e * B.exert) * 10 ** (B.db / 20);
}
// 포화 전의 녹음된 봉우리(dBFS, 방 울림 전. 손 동작의 울림 보내기 0.03은 봉우리를 거의 바꾸지 않는다)의 동작별 바탕값. 총마다 RL_GUN_DB를 더한다. 노리쇠 닫힘과 탄창 걸림이 가장 크다
//  탄창 걸림은 −12.2 → −11.8(검사 (재7)) → −9.3(2026-12-07): 숨을 8 dB 올리자 걸림 딸깍의 100 ms 크기가 거친 숨 + 2 dB 밑이었다(H17이 가장 작다)
export const RL_PEAK = { out: -13, pouch: -13, enter: -13.5, seat: -9.3, pull: -13, slam: -11.4 };
const RL_SLAM_AT = { carbine: 0.22, akm: 0.26, scar: 0.22, pistol: 0 };   // 당긴 손잡이를 놓기까지(손잡이가 뒤 끝에 닿은 뒤 10~40 ms). 권총은 멈치를 누르는 소리와 같이 시작하고 slam 안에서 20 ms 뒤 닫힌다
// 총마다 더하는 크기(dB). 처음은 R47 +0.3, H17 +0.6(부품이 무겁다)이었다. 2026-12-07 들리는 크기 맞춤(검사 (들1)(들2), (음2)가 봉우리에서 400 ms 크기로 바뀜):
//  재장전 한 번의 400 ms 크기가 실외 총성 − 9~15 dB 안에 들게 C5·권총 +7, R47·H17 +5 dB를 더했다. 같은 봉우리에서 R47·H17이 C5보다 3~4 dB 크게 들려(소리가 길고 촘촘하다) 덜 올렸다.
//  봉우리가 −3~−5 dBFS로 올라 마이크 사슬의 포화(tanh)가 1~2 dB 누른다. 가까운 손 동작이 마이크를 거의 채우는 것은 실제 녹음과 같다(조사)
const RL_GUN_DB = { carbine: 7, akm: 5.3, scar: 5.6, pistol: 7 };
const rlTable = (k) => { const g = (part) => 10 ** ((RL_PEAK[part] + RL_GUN_DB[k]) / 20) / MIC.post; return {
  reloadStart: [['rustle', MIX.rustle.reload]],
  ...Object.fromEntries([['magOut', 'out'], ['pouch', 'pouch'], ['magEnter', 'enter'], ['magIn', 'seat']].map(([stage, part]) => [stage, [[`rl_${k}_${part}`, g(part)]]])),
  charge: [[`rl_${k}_pull`, g('pull')], [`rl_${k}_slam`, g('slam'), RL_SLAM_AT[k]]],
}; };
export const RELOAD_SND = Object.fromEntries(['carbine', 'akm', 'scar', 'pistol'].map((k) => [k, rlTable(k)]));
export function reloadSounds(kind, stage) { return (RELOAD_SND[kind] || RELOAD_SND.carbine)[stage] || []; }

// ---------- 합성 도구 ----------
function buf(sec) { return new Float32Array(Math.max(1, Math.floor(sec * SR))); }
function onePoleLP(x, fc) { const a = Math.exp(-TAU * fc / SR); let y = 0; for (let i = 0; i < x.length; i++) { y = (1 - a) * x[i] + a * y; x[i] = y; } return x; }
function onePoleHP(x, fc) { const a = Math.exp(-TAU * fc / SR); let y = 0, px = 0; for (let i = 0; i < x.length; i++) { y = a * (y + x[i] - px); px = x[i]; x[i] = y; } return x; }
function bandpass(x, fc, q = 1) { // RBJ biquad
  const w = TAU * fc / SR, al = Math.sin(w) / (2 * q), c = Math.cos(w);
  const b0 = al, b2 = -al, a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const xi = x[i]; const y = (b0 * xi + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = xi; y2 = y1; y1 = y; x[i] = y; }
  return x;
}
function normalize(x, peak = 0.9) { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m; return x; }
function addInto(dst, src, offset = 0, gain = 1) { for (let i = 0; i < src.length && i + offset < dst.length; i++) if (i + offset >= 0) dst[i + offset] += src[i] * gain; return dst; }
function fade(x, inS = 0.002, outS = 0.01) { const a = Math.floor(inS * SR), b = Math.floor(outS * SR); for (let i = 0; i < a && i < x.length; i++) x[i] *= i / a; for (let i = 0; i < b && i < x.length; i++) x[x.length - 1 - i] *= i / b; return x; }

function noiseBurst(r, sec, tau, attack = 0.0005) { const x = buf(sec); for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] = (r() * 2 - 1) * Math.exp(-t / tau) * Math.min(1, t / attack); } return x; }
function sweep(sec, f0, f1, tau, phaseTau = 0.05) { const x = buf(sec); let ph = 0; for (let i = 0; i < x.length; i++) { const t = i / SR; const f = f1 + (f0 - f1) * Math.exp(-t / phaseTau); ph += TAU * f / SR; x[i] = Math.sin(ph) * Math.exp(-t / tau) * Math.min(1, t / 0.0015); } return x; }
function modes(r, sec, freqs, taus, amps) { const x = buf(sec); for (let k = 0; k < freqs.length; k++) { const f = freqs[k] * (0.97 + r() * 0.06), ph = r() * TAU; for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] += Math.sin(ph + TAU * f * t) * Math.exp(-t / taus[k]) * amps[k]; } } return x; }
function softsat(x, d) { const n = Math.tanh(d); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * d) / n; return x; }

// 접촉음(소리 음색 묶음, 2026-11-23): 단단한 것끼리 부딪는 소리는 모두 이 도구 하나로 만든다(탄피, 발소리, 피탄, 탄창).
//  딸깍임 = 접촉 순간의 짧은 힘(1 ms 안). 넓은 대역이라 순음이 되지 않는다 / 몸 = 맞은 면이 짧게 우는 대역 노이즈 /
//  모드 = 맞은 물체의 고유 진동 / 튐 = 다시 떨어질 때마다 간격과 세기가 줄어든다. 재질은 값만 바꾼다.
//  전에는 소리마다 '사인파 모드 몇 개' 아니면 '노이즈 하나'였다. 탄피는 4 kHz 대역 하나가 에너지의 93%였다(critic 17, 21, 37, 43라운드)
function contact(r, o) {
  const { len = 0.3, click = 1, clickMs = 0.3, clickHp = 300, clickLp = 14000, body = 0, bodyHz = 1200, bodyQ = 0.9, bodyMs = 4,
    freqs = [], taus = [], amps = [], ring = 1, bounces = 0, gap = 0.07, gapK = 0.62, bounceK = 0.5, jitter = 0.3 } = o;
  const x = buf(len);
  const hit = (at, a) => {
    const off = Math.floor(at * SR), room = len - at;
    if (room < 0.005) return;
    if (click) addInto(x, onePoleLP(onePoleHP(noiseBurst(r, Math.min(room, clickMs * 0.008), clickMs / 1000, 0.00004), clickHp), clickLp), off, click * a);
    if (body) addInto(x, bandpass(noiseBurst(r, Math.min(room, bodyMs * 0.008), bodyMs / 1000, 0.0002), bodyHz * (0.9 + r() * 0.2), bodyQ), off, body * a);
    if (freqs.length) addInto(x, modes(r, Math.min(room, Math.max(...taus) * 6), freqs, taus, amps), off, ring * a * (0.8 + r() * 0.4));
  };
  hit(0, 1);
  let t = 0, a = 1, g = gap;
  for (let i = 0; i < bounces; i++) { t += g * (1 + (r() - 0.5) * jitter); a *= bounceK * (0.75 + r() * 0.5); g *= gapK; hit(t, a); }
  return x;
}

// ---------- 소리 생성기 ----------
// 총성의 성분 값. rifle_akm(7.62×39)과 rifle_scar(7.62×51)는 2026-12-05에 더했다: 탄이 무겁고 화약이 많을수록 폭발음의 음높이가 낮고 길며,
//  저음 덩어리가 크다(조사: 7.62×51의 총구 에너지는 5.56의 약 1.8배, 7.62×39는 약 1.3배). 크랙은 탄두가 클수록 조금 넓다
const SHOT = {
  rifle: { len: 0.6, crack: 0.0022, f0: 190, f1: 48, ft: 0.07, blast: 0.6, bodyT: 0.05, bodyLp: 3200, body: 1.8, lowT: 0.12, low: 0.8, mech: 0.012 },
  pistol: { len: 0.45, crack: 0.0016, f0: 230, f1: 62, ft: 0.05, blast: 0.4, bodyT: 0.035, bodyLp: 3800, body: 1.5, lowT: 0.08, low: 0.8, mech: 0.018 },
  rifle_akm: { len: 0.66, crack: 0.0025, f0: 165, f1: 42, ft: 0.08, blast: 0.7, bodyT: 0.056, bodyLp: 2900, body: 1.8, lowT: 0.14, low: 1.0, mech: 0.014 },
  rifle_scar: { len: 0.74, crack: 0.0028, f0: 145, f1: 37, ft: 0.095, blast: 0.82, bodyT: 0.062, bodyLp: 2650, body: 1.9, lowT: 0.17, low: 1.2, mech: 0.011 },
};
function gunshot(r, kind) {
  const S = SHOT[kind] || SHOT.rifle, len = S.len;
  const out = buf(len);
  // 초음속 크랙 + 화약 폭발음. 저음은 마이크 캡슐이 잘라 낸다(buildChain). 여기서는 총구 앞 공기의 소리를 만든다
  const crack = onePoleHP(noiseBurst(r, 0.02, S.crack), 1800);
  addInto(out, crack, 0, 1.3);
  const blast = sweep(len, S.f0, S.f1, S.ft, 0.02);
  addInto(out, blast, Math.floor(0.0008 * SR), S.blast);
  const body = onePoleLP(noiseBurst(r, len, S.bodyT, 0.0008), S.bodyLp);
  addInto(out, body, 0, S.body);
  const low = onePoleLP(noiseBurst(r, len, S.lowT, 0.003), 260);
  addInto(out, low, 0, S.low);
  // 노리쇠·슬라이드 기계음
  addInto(out, contact(r, { len: 0.06, click: 0.5, clickHp: 1200, freqs: [1900, 3400, 5200], taus: [0.008, 0.006, 0.004], amps: [0.2, 0.15, 0.1] }), Math.floor(S.mech * SR), 0.6);
  return fade(normalize(softsat(out, 1.4), 0.95), 0.0002, 0.05);
}
// 맞은 철판의 울림(사격 연습장, 2026-12-05): 짧은 금속 딸깍임 뒤에 두꺼운 원판의 비조화 울림이 0.3~0.5초 남는다
function steelRing(r) {
  const j = () => 0.94 + r() * 0.12;
  return contact(r, { len: 0.9, click: 0.9, clickMs: 0.2, clickHp: 2000, body: 0.3, bodyHz: 2400, bodyMs: 2,
    freqs: [640 * j(), 1390 * j(), 2270 * j(), 3560 * j(), 5150 * j()], taus: [0.38, 0.3, 0.2, 0.12, 0.07], amps: [0.45, 0.4, 0.3, 0.2, 0.12] });
}
function footstep(r, mat) {
  let x;
  switch (mat) {
    case 'concrete': {
      x = buf(0.16);
      // 뒤꿈치와 앞꿈치 두 번 닿고, 고무 밑창이라 딸깍임은 무디다
      addInto(x, contact(r, { len: 0.16, click: 0.25, clickMs: 0.6, clickLp: 7000, body: 1.0, bodyHz: 1700 + r() * 500, bodyQ: 1.1, bodyMs: 7, bounces: 1, gap: 0.045, bounceK: 0.55 }), 0, 1);
      addInto(x, sweep(0.08, 120, 70, 0.018), 0, 0.5);
      addInto(x, onePoleLP(noiseBurst(r, 0.12, 0.03, 0.01), 1300), Math.floor(0.03 * SR), 0.35); // 끌림
      break;
    }
    case 'gravel': {
      x = buf(0.22);
      const n = 60 + Math.floor(r() * 40);
      for (let i = 0; i < n; i++) {
        const t = Math.pow(r(), 1.6) * 0.15;
        addInto(x, onePoleLP(onePoleHP(noiseBurst(r, 0.005, 0.0009), 1200 + r() * 1500), 5500), Math.floor(t * SR), (0.3 + r() * 0.7) * Math.exp(-t / 0.08));
      }
      addInto(x, onePoleLP(noiseBurst(r, 0.1, 0.02), 500), 0, 0.25);
      break;
    }
    case 'metal': {
      // 철판: 밑창 딸깍임과 판의 울림, 철판 위 모래알이 긁히는 소리
      x = contact(r, { len: 0.3, click: 0.7, clickMs: 0.25, clickHp: 1500, body: 0.35, bodyHz: 2600, bodyMs: 3, freqs: [380, 960, 1720, 2650, 3900, 5800], taus: [0.09, 0.07, 0.06, 0.04, 0.03, 0.025], amps: [0.22, 0.3, 0.32, 0.25, 0.22, 0.35], bounces: 1, gap: 0.05, bounceK: 0.45 });
      addInto(x, onePoleHP(onePoleHP(noiseBurst(r, 0.08, 0.02, 0.002), 3500), 3500), Math.floor(0.004 * SR), 2.5);
      break;
    }
    case 'tile': {
      x = buf(0.12);
      addInto(x, contact(r, { len: 0.12, click: 0.5, clickHp: 1500, body: 1.2, bodyHz: 3600 + r() * 600, bodyQ: 1.6, bodyMs: 2.5, freqs: [3100, 4700], taus: [0.012, 0.008], amps: [0.12, 0.09] }), 0, 1);
      addInto(x, onePoleHP(onePoleLP(noiseBurst(r, 0.06, 0.012, 0.01), 3500), 800), Math.floor(0.025 * SR), 0.3);
      break;
    }
    case 'water': {
      // 물웅덩이: 발이 물을 치는 낮은 철벅임 + 튀는 물방울(넓은 대역 물보라와 작은 방울들)
      x = buf(0.3);
      addInto(x, bandpass(noiseBurst(r, 0.25, 0.06, 0.01), 700 + r() * 200, 0.9), 0, 0.8);
      addInto(x, onePoleLP(onePoleHP(noiseBurst(r, 0.2, 0.035, 0.004), 1500), 9000), Math.floor(0.008 * SR), 0.8);
      for (let i = 0; i < 9; i++) { const f0 = 600 + r() * 2200; addInto(x, sweep(0.04, f0, f0 * 1.8, 0.01, 0.02), Math.floor((0.02 + r() * 0.17) * SR), 0.11); }
      break;
    }
    default: x = footstep(r, 'concrete');
  }
  return fade(normalize(x, 0.8), 0.0005, 0.02);
}
function rustle(r) { const x = onePoleHP(onePoleLP(noiseBurst(r, 0.32, 0.12, 0.05), 5000), 900); for (let i = 0; i < x.length; i++) x[i] *= 0.6 + 0.4 * Math.sin(i / SR * TAU * (14 + r() * 6)); if (r() < 0.6) addInto(x, modes(r, 0.05, [2800, 4300], [0.01, 0.007], [0.4, 0.3]), Math.floor(r() * 0.2 * SR), 0.5); return fade(normalize(x, 0.6), 0.03, 0.08); }
function breath(r, inhale, heavy) {
  const len = (inhale ? 0.55 : 0.75) * (heavy ? 0.8 : 1.1);
  const x = buf(len);
  for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1;
  bandpass(x, inhale ? 1500 : 900, 0.8); onePoleLP(x, 3500);
  for (let i = 0; i < x.length; i++) { const t = i / x.length; x[i] *= Math.sin(Math.PI * Math.pow(t, inhale ? 0.7 : 1.3)) ** 1.5; }
  return fade(normalize(x, 0.3), 0.02, 0.05);
}
// 탄창·노리쇠 같은 금속·폴리머 부품끼리의 딸깍: 넓은 대역 딸깍임 + 부품의 모드 + 작은 되튐
function clack(r, f, tau, noiseAmt = 0.6) {
  return fade(normalize(contact(r, { len: tau * 6, click: (0.5 + noiseAmt) * 1.5, clickMs: 0.8, clickHp: 500, body: 1.5, bodyHz: f * 0.55, bodyQ: 0.8, bodyMs: 3,
    freqs: [f, f * 1.73, f * 2.9, f * 4.1], taus: [tau, tau * 0.7, tau * 0.5, tau * 0.35], amps: [0.25, 0.25, 0.22, 0.18], bounces: 1, gap: 0.012, bounceK: 0.35 }), 0.7));
}
function magOut(r) { const x = buf(0.35); addInto(x, clack(r, 2300, 0.01), 0, 0.8); addInto(x, onePoleHP(onePoleLP(noiseBurst(r, 0.2, 0.08, 0.02), 4000), 700), Math.floor(0.02 * SR), 0.35); return normalize(x, 0.6); }
function magIn(r) { const x = buf(0.2); addInto(x, clack(r, 1700, 0.014, 0.9), 0, 1); addInto(x, clack(r, 3100, 0.006), Math.floor(0.012 * SR), 0.5); return normalize(x, 0.75); }
function charge(r) { const x = buf(0.4); addInto(x, clack(r, 2100, 0.01), 0, 0.6); addInto(x, onePoleHP(noiseBurst(r, 0.1, 0.03), 2000), Math.floor(0.01 * SR), 0.2); addInto(x, clack(r, 1500, 0.016, 1), Math.floor(0.16 * SR), 1); return normalize(x, 0.75); }
function dry(r) { return clack(r, 2600, 0.006, 0.4); }

// ---------- 재장전 소리(2026-12-06 사용자 지시 '총 장전할때 소리 추가', 23:01 '실제 총장전소리 참고해서 다시 만들어') ----------
// 동작 소리는 foley.js가 짓는다(부품 모드를 충격·미끄러짐·손으로 울림). 여기에는 크기를 맞추는 마이크 사슬 흉내(micEq, micNorm)만 둔다.
//  전에는 대역 잡음 긁힘과 사인파 울림을 봉우리 − 20 ms 평균 5.5 dB로 눌렀다(tame). 납작하고 쉭 하는 소리가 됐다(PROGRESS.md 2026-12-06 23:01)
// 마이크 사슬(Sound.buildChain)의 선형 부분을 그대로 흉내 낸 필터(RBJ 쌍2차). WebAudio의 highpass·lowpass Q는 dB라 선형으로 바꾼다
function biquad(x, type, f0, q, gainDb = 0) {
  const w = TAU * f0 / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const xi = x[i], y = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = xi; y2 = y1; y1 = y; x[i] = y; }
  return x;
}
const dbQ = (d) => 10 ** (d / 20);
const micEq = (x) => biquad(biquad(biquad(biquad(Float32Array.from(x), 'hp', MIC.capsuleHz, dbQ(0.6)), 'hp', MIC.capsuleHz, dbQ(0.6)), 'pk', 3200, 0.9, MIC.presenceDb), 'lp', MIC.codecHz, dbQ(0.7));
function micNorm(x) { const y = micEq(x); let p = 0; for (const v of y) p = Math.max(p, Math.abs(v)); if (p > 0) for (let i = 0; i < x.length; i++) x[i] /= p; return x; }
// 탄피 한 번 떨어짐: 놋쇠 관의 높은 울림 + 바닥에 닿는 딸깍임과 바닥 자신의 소리. 관이 끝·옆으로 번갈아 닿아 짧게 2~3번 덜컥인다
// (크게 튀는 것은 fx.js의 탄피 물리가 따로 소리를 낸다: onCasingLand)
function casingTink(r, mat) {
  if (mat === 'gravel' || mat === 'water') return fade(normalize(contact(r, { len: 0.12, click: 0.4, clickLp: 4000, body: 0.8, bodyHz: 900, bodyMs: 5, bounces: 1, gap: 0.03 }), 0.3));
  const k = 0.92 + r() * 0.16;   // 탄피마다 조금씩 다른 길이
  const brass = { freqs: [3300 * k, 6100 * k, 8600 * k, 10400 * k], taus: [0.03, 0.022, 0.016, 0.01], amps: [0.3, 0.35, 0.3, 0.2] };
  const floor = mat === 'metal'
    ? { click: 1.5, clickMs: 0.6, clickHp: 700, body: 2.5, bodyHz: 2000, bodyQ: 0.6, bodyMs: 4, ring: 0.8 }     // 철판: 밝게 울린다
    : { click: 1.6, clickMs: 0.6, clickHp: 400, body: 3.0, bodyHz: 1700, bodyQ: 0.6, bodyMs: 5, ring: 0.55 };   // 콘크리트: 거친 면이 울림을 빨리 죽인다
  const x = contact(r, { len: 0.3, ...brass, ...floor, bounces: 1 + Math.floor(r() * 2), gap: 0.03 + r() * 0.015, gapK: 0.7, bounceK: 0.45 });
  if (mat === 'metal') addInto(x, modes(r, 0.25, [620, 1480, 2700], [0.06, 0.04, 0.03], [0.15, 0.12, 0.08]), 0, 1);
  return fade(normalize(x, mat === 'metal' ? 0.5 : 0.35));
}
function impact(r, mat) {
  let x;
  if (mat === 'metal') { x = contact(r, { len: 0.25, click: 1.1, clickMs: 0.2, clickHp: 1200, body: 0.4, bodyHz: 3000, bodyMs: 2, freqs: [900, 2300, 3900, 6100, 8700], taus: [0.05, 0.035, 0.03, 0.025, 0.018], amps: [0.22, 0.26, 0.28, 0.3, 0.24] }); }
  else if (mat === 'wood') { x = contact(r, { len: 0.12, click: 0.8, clickMs: 0.6, clickLp: 7000, body: 2.0, bodyHz: 1600, bodyQ: 0.7, bodyMs: 8, freqs: [320, 780, 1500], taus: [0.012, 0.01, 0.008], amps: [0.3, 0.3, 0.2] }); }
  else if (mat === 'gravel' || mat === 'water') { x = onePoleLP(noiseBurst(r, 0.2, 0.03, 0.001), 1500); addInto(x, onePoleHP(noiseBurst(r, 0.1, 0.02), 3000), Math.floor(0.01 * SR), 0.4); }
  else { x = bandpass(noiseBurst(r, 0.12, 0.012), 2200, 0.8); addInto(x, onePoleHP(noiseBurst(r, 0.25, 0.05, 0.01), 2500), Math.floor(0.008 * SR), 0.25); }
  return fade(normalize(x, 0.8));
}
function snap(r) { const x = onePoleHP(noiseBurst(r, 0.03, 0.0025), 1500); addInto(x, sweep(0.03, 3000, 1500, 0.006, 0.01), 0, 0.3); return fade(normalize(x, 0.9)); }
function bodyHit(r) { const x = sweep(0.25, 140, 55, 0.05, 0.03); addInto(x, onePoleLP(noiseBurst(r, 0.2, 0.04, 0.002), 900), 0, 0.8); addInto(x, rustle(r), Math.floor(0.03 * SR), 0.3); return fade(normalize(x, 0.9)); }
function bodyFall(r) { const x = buf(0.9); addInto(x, sweep(0.3, 90, 45, 0.06, 0.05), 0, 0.8); addInto(x, onePoleLP(noiseBurst(r, 0.3, 0.06, 0.004), 700), 0, 0.6); addInto(x, sweep(0.25, 80, 40, 0.05, 0.05), Math.floor(0.22 * SR), 0.5); addInto(x, rustle(r), Math.floor(0.05 * SR), 0.5); addInto(x, clack(r, 1300, 0.03, 0.5), Math.floor(0.3 * SR), 0.35); return fade(normalize(x, 0.85)); }
function loop(sec, gen) { // 끝과 처음을 겹쳐 끊김 없는 반복
  const n = Math.floor(sec * SR), x = gen(n + Math.floor(SR * 0.5)), ov = Math.floor(SR * 0.5), out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = x[i];
  for (let i = 0; i < ov; i++) { const a = i / ov; out[i] = x[i] * a + x[n + i] * (1 - a); }
  return out;
}
function ambOutdoor(r) {
  return loop(8, (n) => {
    const x = new Float32Array(n); let b = 0;
    for (let i = 0; i < n; i++) { b = b * 0.995 + (r() * 2 - 1) * 0.05; x[i] = b; }
    onePoleLP(x, 500);
    const t2 = new Float32Array(n); for (let i = 0; i < n; i++) t2[i] = r() * 2 - 1; onePoleLP(t2, 140); onePoleLP(t2, 140);
    for (let i = 0; i < n; i++) { const t = i / SR; x[i] = x[i] * (0.6 + 0.4 * Math.sin(t * 0.7) * Math.sin(t * 0.23 + 1)) + t2[i] * 0.5 * (0.7 + 0.3 * Math.sin(t * 0.3)); }
    // 멀리서 가끔 들리는 금속성 소리
    addInto(x, onePoleLP(modes(r, 0.6, [610, 1340], [0.2, 0.12], [0.3, 0.2]), 1200), Math.floor(n * 0.4), 0.15);
    // 넓은 대역의 바깥 공기(먼 도로, 바람에 스치는 나무). 작은 캡슐은 저음 웅웅거림을 잘라 내므로 바깥이 조용해지지 않게 이것이 바닥 소음이 된다
    const air = new Float32Array(n); for (let i = 0; i < n; i++) air[i] = r() * 2 - 1; onePoleHP(air, 350); onePoleLP(air, 3500); onePoleLP(air, 6000);
    for (let i = 0; i < n; i++) { const t = i / SR; x[i] += air[i] * 0.16 * (0.75 + 0.25 * Math.sin(t * 0.41 + 2) * Math.sin(t * 0.17)); }
    return normalize(x, 0.5);
  });
}
function ambIndoor(r) {
  return loop(6, (n) => {
    const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = r() * 2 - 1; onePoleLP(x, 300); onePoleLP(x, 300);
    for (let i = 0; i < n; i++) { const t = i / SR; x[i] = x[i] * 0.8 + 0.05 * Math.sin(TAU * 100 * t) + 0.02 * Math.sin(TAU * 200 * t + 1) + 0.012 * Math.sin(TAU * 300 * t + 2) + 0.004 * Math.sin(TAU * 1200 * t) * (Math.sin(TAU * 100 * t) > 0.8 ? 1 : 0); }
    // 방의 바닥 소음(환기, 먼 바깥): 넓은 대역의 약한 쉿 소리
    const air = new Float32Array(n); for (let i = 0; i < n; i++) air[i] = r() * 2 - 1; onePoleHP(air, 300); onePoleLP(air, 2500);
    for (let i = 0; i < n; i++) x[i] += air[i] * 0.12;
    return normalize(x, 0.4);
  });
}
function windNoise(r) { return loop(4, (n) => { const x = new Float32Array(n); let b = 0; for (let i = 0; i < n; i++) { b = b * 0.98 + (r() * 2 - 1) * 0.2; x[i] = b; } onePoleLP(x, 400); for (let i = 0; i < n; i++) { const t = i / SR; x[i] *= 0.6 + 0.4 * Math.sin(t * 9 + Math.sin(t * 3)); } return normalize(x, 0.8); }); }

// 공간 잔향 IR (스테레오). rt = -60 dB 감쇠 시간
function makeIR(r, env) {
  const P = {
    outdoor: { rt: 0.32, len: 0.9, early: [[0.072, 0.35], [0.155, 0.18], [0.31, 0.08]], hfRt: 0.22, lp: 6000 },
    room: { rt: 0.78, len: 1.6, early: [[0.006, 0.5], [0.011, 0.4], [0.017, 0.35], [0.024, 0.3], [0.031, 0.25]], hfRt: 0.45, lp: 7000 },
    corridor: { rt: 1.15, len: 2.2, early: [[0.005, 0.5], [0.009, 0.45], [0.014, 0.42], [0.019, 0.4], [0.024, 0.37], [0.029, 0.33], [0.034, 0.3]], hfRt: 0.6, lp: 6500 },
    hall: { rt: 2.3, len: 3.6, early: [[0.018, 0.4], [0.033, 0.35], [0.047, 0.3], [0.061, 0.28], [0.08, 0.25]], hfRt: 1.2, lp: 5500 },
  }[env];
  const n = Math.floor(P.len * SR);
  const chans = [];
  for (let c = 0; c < 2; c++) {
    const lo = new Float32Array(n), hi = new Float32Array(n);
    for (let i = 0; i < n; i++) { lo[i] = r() * 2 - 1; hi[i] = r() * 2 - 1; }
    onePoleLP(lo, 900); onePoleHP(hi, 900); onePoleLP(hi, P.lp);
    const x = new Float32Array(n);
    const pre = Math.floor((env === 'outdoor' ? 0.06 : 0.004) * SR);
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / SR;
      x[i] = lo[i] * 2.2 * Math.exp(-6.9 * t / P.rt) + hi[i] * Math.exp(-6.9 * t / P.hfRt);
      if (env !== 'outdoor') x[i] *= Math.min(1, t / 0.012);
      else x[i] *= 0.35;
    }
    for (const [t, a] of P.early) { const k = Math.floor((t * (c ? 1.07 : 0.95)) * SR); if (k < n) { x[k] += a * (r() < 0.5 ? -1 : 1) * 3; if (k + 1 < n) x[k + 1] += a * 1.5; } }
    chans.push(normalize(x, 0.5));
  }
  return chans;
}

// ---------- FFT, 통계 ----------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -TAU / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) { const ar = re[i + j], ai = im[i + j], br = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci, bi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr; re[i + j] = ar + br; im[i + j] = ai + bi; re[i + j + len / 2] = ar - br; im[i + j + len / 2] = ai - bi; const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr; } }
  }
}
const BANDS = [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
// 들리는 크기(2026-12-06 재장전 소리 크기, 사용자 '장전 소리 자체는 괜찮은데 숨소리랑 같이 비교해보면 작다'): BS.1770의 K-가중(4 dB 고역 선반 + 38 Hz 고역 통과) 뒤
//  win초 창의 평균 제곱 최댓값을 LUFS 꼴(−0.691 + 10·log10)로 낸다(10 ms씩 밀고, 창보다 짧은 소리는 뒤를 0으로 채워 창 전체로 나눈다).
//  봉우리는 같아도 짧은 딸깍(crest 15 dB 넘음)은 0.5초 이어지는 숨보다 작게 들린다. 400 ms는 순간 크기, 100 ms는 짧은 소리의 크기다
export function loudness(x, sr, win = 0.4) {
  const kc = (fc, Q, G) => { const K = Math.tan(Math.PI * fc / sr), Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416, a0 = 1 + K / Q + K * K;
    return G ? { b: [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] }
      : { b: [1, -2, 1], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] }; };
  const st = [kc(1681.974450955533, 0.7071752369554193, 3.99984385397), kc(38.13547087613982, 0.5003270373253953, 0)];
  const y = new Float64Array(x.length); y.set(x);
  for (const { b, a } of st) { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < y.length; i++) { const v = b[0] * y[i] + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2; x2 = x1; x1 = y[i]; y2 = y1; y1 = v; y[i] = v; } }
  const w = Math.max(1, Math.floor(win * sr)), hop = Math.max(1, Math.floor(0.01 * sr)), c = new Float64Array(y.length + 1);
  for (let i = 0; i < y.length; i++) c[i + 1] = c[i] + y[i] * y[i];
  let best = 0; for (let i = 0; i < Math.max(1, y.length); i += hop) best = Math.max(best, (c[Math.min(y.length, i + w)] - c[i]) / w);
  return +(-0.691 + 10 * Math.log10(best + 1e-20)).toFixed(1);
}
// 동작 소리 하나의 모양(재장전 소리 다시 만들기, 2026-12-06 검사 (재5)(재6)). 마이크 사슬 뒤, 울림 없이 렌더링한 소리를 잰다.
//  crestDb: 봉우리 − 20 ms RMS 최댓값(5 ms씩 밀며). top: 봉우리 1 dB 안의 표본 수(눌린 꼭대기면 많다).
//  flat: 300 Hz~12 kHz 스펙트럼 평탄도(2048점 창 평균, 1 = 흰 잡음, 0에 가까울수록 모드가 뚜렷하다). kurt: 첨도(소리가 난 구간, 걸렸다 풀리는 잔 충격이면 크다, 가우스 잡음은 3).
//  modes: 봉우리 5~60 ms 뒤 꼬리의 1~9 kHz에서 가장 센 봉우리 25 dB 안에 드는 스펙트럼 봉우리 수(1/12 옥타브 안의 최댓값이고 양옆 1/3 옥타브 중앙값보다 6 dB 큼)
export function partShape(x, sr) {
  let peak = 0, pi = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) { peak = a; pi = i; } }
  const w = Math.floor(sr * 0.02), hop = Math.floor(sr * 0.005); let mr = 0;
  for (let i = 0; i + w <= x.length; i += hop) { let e = 0; for (let k = 0; k < w; k++) e += x[i + k] ** 2; mr = Math.max(mr, Math.sqrt(e / w)); }
  let top = 0; for (const v of x) if (Math.abs(v) >= peak * 0.891) top++;
  // 소리가 난 구간(봉우리 −40 dB 넘는 처음~끝)
  let a0 = 0, a1 = x.length - 1; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > peak * 0.01) { a0 = i; break; } for (let i = x.length - 1; i >= 0; i--) if (Math.abs(x[i]) > peak * 0.01) { a1 = i; break; }
  let m2 = 0, m4 = 0, n = 0; for (let i = a0; i <= a1; i++) { const v = x[i]; m2 += v * v; m4 += v ** 4; n++; } const kurt = n ? (m4 / n) / ((m2 / n) ** 2 || 1) : 0;
  const N = 2048, re = new Float64Array(N), im = new Float64Array(N), P = new Float64Array(N / 2);
  for (let o = a0; o + N <= a1 + N / 2 && o < x.length; o += N / 2) { re.fill(0); im.fill(0); for (let i = 0; i < N && o + i < x.length; i++) re[i] = x[o + i] * (0.5 - 0.5 * Math.cos(TAU * i / (N - 1))); fft(re, im); for (let k = 1; k < N / 2; k++) P[k] += re[k] * re[k] + im[k] * im[k]; }
  const k0 = Math.ceil(300 * N / sr), k1 = Math.floor(12000 * N / sr); let lg = 0, ar = 0, c = 0; for (let k = k0; k <= k1; k++) { const v = P[k] + 1e-24; lg += Math.log(v); ar += v; c++; }
  const flat = Math.exp(lg / c) / (ar / c);
  // 꼬리의 모드: 8192점(170 ms) 창 하나, 봉우리 5 ms 뒤부터 55 ms
  const M = 8192, tr = new Float64Array(M), ti = new Float64Array(M), t0 = pi + Math.floor(0.005 * sr), tl = Math.floor(0.055 * sr);
  for (let i = 0; i < tl && t0 + i < x.length; i++) tr[i] = x[t0 + i] * (0.5 - 0.5 * Math.cos(TAU * i / (tl - 1)));
  fft(tr, ti); const S = new Float64Array(M / 2); for (let k = 0; k < M / 2; k++) S[k] = 10 * Math.log10(tr[k] * tr[k] + ti[k] * ti[k] + 1e-24);
  const kb = (f) => Math.round(f * M / sr), lo = kb(1000), hi = kb(9000); let smax = -Infinity; for (let k = lo; k <= hi; k++) smax = Math.max(smax, S[k]);
  let modes = 0;
  for (let k = lo; k <= hi; k++) {
    if (S[k] < smax - 25) continue;
    const f = k * sr / M, h12 = Math.max(1, Math.round(k * (2 ** (1 / 24) - 1))); let isMax = true; for (let j = k - h12; j <= k + h12; j++) if (S[j] > S[k]) { isMax = false; break; } if (!isMax) continue;
    const hw = Math.max(2, Math.round(k * (2 ** (1 / 6) - 1))), nb = []; for (let j = Math.max(1, k - hw); j <= Math.min(M / 2 - 1, k + hw); j++) nb.push(S[j]); nb.sort((p, q) => p - q);
    if (S[k] - nb[Math.floor(nb.length / 2)] >= 6) modes++;
    void f;
  }
  return { crestDb: +(20 * Math.log10(peak / (mr || 1e-9))).toFixed(1), top, flat: +flat.toFixed(3), kurt: +kurt.toFixed(1), modes, peakDb: +(20 * Math.log10(peak || 1e-9)).toFixed(1), loud100: loudness(x, sr, 0.1), loud400: loudness(x, sr, 0.4) };
}
export function analyze(x, sr) {
  const db = v => (v > 0 ? +(20 * Math.log10(v)).toFixed(1) : -120);
  let peak = 0, peakI = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) { peak = a; peakI = i; } }
  let first = 0, last = 0; const th = 0.001;
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > th) { first = i; break; }
  for (let i = x.length - 1; i >= 0; i--) if (Math.abs(x[i]) > th) { last = i; break; }
  let s = 0; for (let i = first; i <= last; i++) s += x[i] * x[i];
  const rms = Math.sqrt(s / Math.max(1, last - first + 1));
  // 10 ms RMS 엔벨로프로 잔향 감쇠 시간(-40 dB)
  const w = Math.floor(sr * 0.01), env = [];
  for (let i = 0; i + w <= x.length; i += w) { let e = 0; for (let k = 0; k < w; k++) e += x[i + k] ** 2; env.push(Math.sqrt(e / w)); }
  let ep = 0, epi = 0; env.forEach((v, i) => { if (v > ep) { ep = v; epi = i; } });
  let tailI = epi; for (let i = epi; i < env.length; i++) if (env[i] > ep * 0.01) tailI = i;
  // 스펙트럼
  const N = 8192; const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N && first + i < x.length; i++) re[i] = x[first + i] * (0.5 - 0.5 * Math.cos(TAU * i / (N - 1)));
  fft(re, im);
  let num = 0, den = 0; const bandE = BANDS.map(() => 0);
  for (let k = 1; k < N / 2; k++) {
    const f = k * sr / N, m = re[k] * re[k] + im[k] * im[k];
    num += f * m; den += m;
    for (let b = 0; b < BANDS.length; b++) if (f >= BANDS[b] / Math.SQRT2 && f < BANDS[b] * Math.SQRT2) bandE[b] += m;
  }
  const tot = bandE.reduce((a, b) => a + b, 0) || 1;
  // 재장전 소리 검사((재1)~(재3), 2026-12-06): 20 ms RMS 엔벨로프(dB)와 소리 전체의 대역 분포.
  //  위의 bandEnergyDb는 첫 8192표본(170 ms)만 보므로, 2~3초 이어지는 재장전 소리는 8192표본 창을 겹치지 않게 이어 붙여 더한다
  //  peak20Db: 같은 창의 봉우리(어느 동작이 (음2)의 봉우리를 만드는지 찾는 데 쓴다)
  const w20 = Math.floor(sr * 0.02), env20Db = [], peak20Db = [];
  for (let i = 0; i + w20 <= x.length; i += w20) { let e = 0, p = 0; for (let k = 0; k < w20; k++) { e += x[i + k] ** 2; p = Math.max(p, Math.abs(x[i + k])); } env20Db.push(db(Math.sqrt(e / w20))); peak20Db.push(db(p)); }
  // 같은 엔벨로프를 1~8 kHz 대역으로(env20HiDb, rmsHiDb, 2026-12-06 재장전 소리 다시 만들기). 딸깍과 쇠 울림이 사는 대역이고, 실외 주변음은 125~500 Hz에 몰려
  //  이 대역에서는 전체보다 12~14 dB 작다. 전 대역 20 ms RMS로 '주변음보다 크다'를 재면 봉우리가 높고 짧은 실제 딸깍(crest 12 dB 넘음)은 (음2)의 봉우리 상한 아래에서
  //  넘을 수 없어, 소리를 눌러 납작하게 만들게 됐다(PROGRESS.md 2026-12-06 23:01)
  const xh = biquad(biquad(biquad(biquad(Float32Array.from(x), 'hp', 1000, 0.707), 'hp', 1000, 0.707), 'lp', 8000, 0.707), 'lp', 8000, 0.707), env20HiDb = [];
  let eh = 0; for (let i = first; i <= last; i++) eh += xh[i] * xh[i];
  for (let i = 0; i + w20 <= xh.length; i += w20) { let e = 0; for (let k = 0; k < w20; k++) e += xh[i + k] ** 2; env20HiDb.push(db(Math.sqrt(e / w20))); }
  const rmsHiDb = db(Math.sqrt(eh / Math.max(1, last - first + 1)));
  const allE = BANDS.map(() => 0);
  for (let o = first; o < last; o += N) {
    re.fill(0); im.fill(0);
    for (let i = 0; i < N && o + i < x.length; i++) re[i] = x[o + i] * (0.5 - 0.5 * Math.cos(TAU * i / (N - 1)));
    fft(re, im);
    for (let k = 1; k < N / 2; k++) { const f = k * sr / N, m = re[k] * re[k] + im[k] * im[k]; for (let b = 0; b < BANDS.length; b++) if (f >= BANDS[b] / Math.SQRT2 && f < BANDS[b] * Math.SQRT2) allE[b] += m; }
  }
  const allTot = allE.reduce((a, b) => a + b, 0) || 1;
  return {
    durationMs: Math.round((last - first) / sr * 1000), peakDb: db(peak), rmsDb: db(rms), clipped: peak >= 0.999,
    tailMs: (tailI - epi) * 10, centroidHz: Math.round(num / (den || 1)),
    bandEnergyDb: Object.fromEntries(BANDS.map((b, i) => [b, +(10 * Math.log10(bandE[i] / tot + 1e-12)).toFixed(1)])),
    bandEnergyAllDb: Object.fromEntries(BANDS.map((b, i) => [b, +(10 * Math.log10(allE[i] / allTot + 1e-12)).toFixed(1)])),
    env20Db, peak20Db, env20HiDb, rmsHiDb, loud100: loudness(x, sr, 0.1), loud400: loudness(x, sr, 0.4),
  };
}

// ---------- 엔진 ----------
const ZONES = ['outdoor', 'room', 'corridor', 'hall'];

// 이름별 난수: 같은 시드와 이름이면 언제나 같은 소리(다른 소리의 합성 순서와 길이에 묶이지 않는다)
const nameRng = (seed, name) => { let h = 2166136261 ^ (seed * 31 + 9); for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619); return mulberry32(h >>> 0); };

export class Sound {
  constructor(seed) {
    this.r = mulberry32(seed * 31 + 9); this.seed = seed;
    this.bank = null;
    this.ctx = null;
  }

  // paint는 로딩 화면을 한 번 그리게 하고 돌아온다(main.js frame). 재질 만들기(textures.js)처럼 마지막으로 그린 뒤 50 ms가 지났을 때만 부른다.
  //  전에는 단계마다 setTimeout(0)으로 쉬었는데, 이어진 타이머는 브라우저가 4 ms씩 늦춰 72단계에 약 0.3초가 쉬는 데 들었다(검사 (로1), 2026-12-06)
  async generate(onProgress, paint = () => new Promise((res) => setTimeout(res, 0))) {
    const r = this.r, B = {};
    const steps = [
      ['rifle', () => [0, 1, 2, 3].map(() => gunshot(r, 'rifle'))],
      ['pistol', () => [0, 1, 2].map(() => gunshot(r, 'pistol'))],
      ...['concrete', 'gravel', 'metal', 'tile', 'water'].map(m => ['step_' + m, () => [0, 1, 2, 3, 4, 5].map(() => footstep(r, m))]),
      ['rustle', () => [0, 1, 2, 3, 4].map(() => rustle(r))],
      ['breathIn', () => [0, 1, 2].map(() => breath(r, true, false))], ['breathOut', () => [0, 1, 2].map(() => breath(r, false, false))],
      ['breathInH', () => [0, 1, 2].map(() => breath(r, true, true))], ['breathOutH', () => [0, 1, 2].map(() => breath(r, false, true))],
      ['magOut', () => [0, 1].map(() => magOut(r))], ['magIn', () => [0, 1].map(() => magIn(r))], ['charge', () => [0, 1].map(() => charge(r))], ['dry', () => [dry(r)]],
      ...['concrete', 'metal', 'gravel'].map(m => ['tink_' + m, () => [0, 1, 2].map(() => casingTink(r, m))]),
      ...['concrete', 'metal', 'wood', 'gravel'].map(m => ['impact_' + m, () => [0, 1, 2].map(() => impact(r, m))]),
      ['snap', () => [0, 1, 2].map(() => snap(r))], ['bodyHit', () => [0, 1].map(() => bodyHit(r))], ['bodyFall', () => [0, 1, 2].map(() => bodyFall(r))],
      ['ambOut', () => [ambOutdoor(r)]], ['ambIn', () => [ambIndoor(r)]], ['wind', () => [windNoise(r)]],
      ...ZONES.map(z => ['ir_' + z, () => [makeIR(r, z)]]),
      // 소총 두 종의 총성과 철판 울림(2026-12-05). 앞의 소리들이 같은 난수를 같은 순서로 쓰도록 끝에 둔다
      ['rifle_akm', () => [0, 1, 2, 3].map(() => gunshot(r, 'rifle_akm'))], ['rifle_scar', () => [0, 1, 2, 3].map(() => gunshot(r, 'rifle_scar'))],
      ['steel_ring', () => [0, 1, 2].map(() => steelRing(r))],
    ];
    // 재장전 소리(2026-12-06): 총 넷 × 손 동작 여섯 × 변종 둘. 소리마다 이름에서 난수를 따로 뽑는다(nameRng).
    //  하나의 난수 줄을 같이 쓰면 한 총의 소리 길이만 바꿔도 뒤에 오는 모든 총의 소리가 바뀌어, 조율이 서로 얽혔다(PROGRESS.md 2026-12-06 19:37)
    //  48개를 다듬는 데(tame) 0.4초가 들어 메뉴가 늦게 떴다(검사 (로1) 21.9초). 플레이를 시작할 때까지는 쓰지 않으므로 메뉴에서 쉬는 동안 만든다(prepNext).
    //  그 전에 시작하면 시작할 때(toBuffers) 남은 것을 한꺼번에 만든다. 이름별 난수라 언제 만들어도 같은 소리다
    //  소리는 부품 모드를 충격·미끄러짐·손으로 울려 짓는다(foley.js, 2026-12-06 23:01). 크기는 마이크 사슬의 선형 부분을 지난 봉우리만 맞춘다(micNorm). 누르지 않는다
    this.late = Object.keys(GUNS).flatMap((k) => Object.entries(RL_RECIPES).map(([part, fn]) => { const name = `rl_${k}_${part}`, rr = nameRng(this.seed, name); return [name, () => [0, 1].map(() => micNorm(fn(rr, GUNS[k])))]; }));
    let i = 0, painted = performance.now();
    for (const [k, fn] of steps) {
      B[k] = fn(); i++; onProgress?.(i / steps.length);
      if (performance.now() - painted >= 50) { await paint(); painted = performance.now(); }
    }
    this.raw = B;
    return B;
  }
  // 남은 재장전 소리를 ms 동안 만든다. 더 남았으면 true
  prepNext(ms = 30) {
    if (!this.late || !this.raw) return false;
    const t0 = performance.now();
    while (this.late.length && performance.now() - t0 < ms) { const [k, fn] = this.late.shift(); this.raw[k] = fn(); }
    if (!this.late.length) this.late = null;
    return !!this.late;
  }

  toBuffers() {
    while (this.prepNext(1e9));
    const out = {};
    for (const k in this.raw) out[k] = this.raw[k].map(d => {
      if (Array.isArray(d)) { const b = new AudioBuffer({ numberOfChannels: 2, length: d[0].length, sampleRate: SR }); b.copyToChannel(d[0], 0); b.copyToChannel(d[1], 1); return b; }
      const b = new AudioBuffer({ numberOfChannels: 1, length: d.length, sampleRate: SR }); b.copyToChannel(d, 0); return b;
    });
    return out;
  }

  // 마이크 체인(소리 음색 묶음, 2026-11-23에 실제 카메라 순서로 바꿈): 공기 중의 소리(+ 잔향, 주변음) → 캡슐 → 자동 이득 → 프리앰프·ADC 포화 → 코덱 → 상한
  //  전에는 고역 통과 90 Hz → 포화 → 압축기(문턱 −22 dB, 비 6, 어택 2 ms) 순이었다. 빠른 압축기가 모든 큰 소리를 같은 높이로 눌러
  //  총성 피크(−8.5 dBFS)가 물 발소리(−8.4), 재장전(−7.3)과 같았고, 총성 에너지의 68%가 63·125 Hz에 남았다(critic 15, 19, 23, 26라운드)
  static buildChain(ctx, bank) {
    const C = {};
    C.mic = ctx.createGain(); C.mic.gain.value = 1;
    // 캡슐: 작은 일렉트릿은 150 Hz 아래를 잘 받지 못하고(2단 고역 통과, 24 dB/옥타브), 3 kHz 근처가 조금 솟는다
    const hp1 = ctx.createBiquadFilter(); hp1.type = 'highpass'; hp1.frequency.value = MIC.capsuleHz; hp1.Q.value = 0.6;
    const hp2 = ctx.createBiquadFilter(); hp2.type = 'highpass'; hp2.frequency.value = MIC.capsuleHz; hp2.Q.value = 0.6;
    const pres = ctx.createBiquadFilter(); pres.type = 'peaking'; pres.frequency.value = 3200; pres.Q.value = 0.9; pres.gain.value = MIC.presenceDb;
    // 자동 이득: 큰 소리가 들어오면 몇십 ms 뒤 이득을 내렸다가 1~2초에 걸쳐 되돌린다(agcRide). 그래서 총성 직후 모든 소리가 잠깐 작아진다
    C.agc = ctx.createGain(); C.agc.gain.value = 1;
    // 프리앰프·ADC: 작은 소리는 그대로 지나고, 가까운 총성은 끝까지 차서 찌그러진다(위아래가 조금 다른 포화)
    C.pre = ctx.createGain(); C.pre.gain.value = 1 / MIC.drive;
    C.shaper = ctx.createWaveShaper();
    const n = 4096, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const v = ((i / (n - 1)) * 2 - 1) * MIC.drive; curve[i] = v >= 0 ? Math.tanh(v) : -0.93 * Math.tanh(-v / 0.93); }
    C.shaper.curve = curve; C.shaper.oversample = '4x';
    // 압축 코덱: 11 kHz 위를 버린다
    const codec = ctx.createBiquadFilter(); codec.type = 'lowpass'; codec.frequency.value = MIC.codecHz; codec.Q.value = 0.7;
    C.post = ctx.createGain(); C.post.gain.value = MIC.post;
    // 상한: 코덱 필터가 찌그러진 파형 위로 넘치는 것만 부드럽게 접는다(0.9까지는 그대로)
    C.ceil = ctx.createWaveShaper();
    const cc = new Float32Array(n);
    for (let i = 0; i < n; i++) { const v = ((i / (n - 1)) * 2 - 1) * 1.5, a = Math.abs(v); cc[i] = Math.sign(v) * (a < 0.9 ? a : 0.9 + 0.085 * Math.tanh((a - 0.9) / 0.085)); }
    C.ceil.curve = cc;
    C.ceilIn = ctx.createGain(); C.ceilIn.gain.value = 1 / 1.5;
    C.mic.connect(hp1).connect(hp2).connect(pres).connect(C.agc).connect(C.pre).connect(C.shaper).connect(codec).connect(C.post).connect(C.ceilIn).connect(C.ceil);
    C.out = C.ceil;
    C.rev = {};
    for (const z of ZONES) {
      const cv = ctx.createConvolver(); cv.normalize = false; cv.buffer = bank['ir_' + z][0];
      const g = ctx.createGain(); g.gain.value = 0;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
      g.connect(cv).connect(lp).connect(C.mic);
      C.rev[z] = g;
    }
    C.amb = ctx.createGain(); C.amb.gain.value = 1; C.amb.connect(C.mic);
    return C;
  }

  async start(listenerCtx) {
    if (this.ctx) { if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => {}); return; }
    this.ctx = listenerCtx || new AudioContext({ sampleRate: SR, latencyHint: 'interactive' });
    this.bank = this.toBuffers();
    this.C = Sound.buildChain(this.ctx, this.bank);
    // 전체 소리 크기(설정, 2026-11-29): 마이크 체인 뒤의 마지막 이득. 듣는 쪽 음량이라 찌그러짐과 자동 이득은 소리 크기와 무관하다
    this.vol = this.ctx.createGain(); this.vol.gain.value = this.volGain ?? 1;
    this.C.out.connect(this.vol).connect(this.ctx.destination);
    this.master = this.C.post;
    // 주변음
    this.ambOut = this.loopSrc('ambOut', 0); this.ambIn = this.loopSrc('ambIn', 0); this.windSrc = this.loopSrc('wind', 0, false);
    this.zone = 'outdoor';
    if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => {});
  }
  // v: 설정의 소리 크기 0~1. 이득은 v²(25% → −24 dB, 50% → −12 dB)라 슬라이더가 귀에 고르게 들린다. 시작 전에 불러도 시작할 때 적용된다
  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, Number.isFinite(+v) ? +v : 1));
    this.volGain = this.volume * this.volume;
    if (this.vol) this.vol.gain.value = this.volGain;
  }
  loopSrc(name, gain, toAmb = true) {
    const s = this.ctx.createBufferSource(); s.buffer = this.bank[name][0]; s.loop = true;
    const g = this.ctx.createGain(); g.gain.value = gain;
    s.connect(g).connect(toAmb ? this.C.amb : this.C.mic); s.start();
    return g;
  }
  pick(name) { const a = this.bank[name]; return a[Math.floor(this.r() * a.length)]; }
  // 소리 하나의 이득과 좌우(게임 play와 측정 offlineStats가 같이 쓴다, 검사 (음6)). StereoPannerNode는 등전력 법칙이라 가운데의 홑소리를 채널마다 0.707(−3 dB)로 낸다.
  //  주변음과 바람은 패너 없이 두 채널에 그대로 가므로, 전에는 게임의 몸 소리가 측정보다 주변음 대비 3 dB 작고 총성이 포화기에 3 dB 약하게 닿았다(2026-12-07).
  //  √2를 곱해 가운데를 0 dB로 맞춘다(옆으로 가도 두 채널의 전력 합은 같다)
  static voice(ctx, gain, pan = 0) {
    const g = ctx.createGain(); g.gain.value = gain * Math.SQRT2;
    const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p);
    return { g, p };
  }

  // pos: 소리 위치(없으면 몸 가까이), zone: 소리가 울리는 공간
  play(name, { gain = 1, rate = 1, pos = null, listener = null, zone = null, occluded = false, send = null, delay = 0 } = {}) {
    // 검사용 기록(마지막 200개의 이름): 연습장 철판이 울렸는지 (연2)가 본다
    (this.played ||= []).push(name); if (this.played.length > 200) this.played.splice(0, 100);
    if (!this.ctx || !this.bank[name]) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = this.pick(name); src.playbackRate.value = rate * (0.97 + this.r() * 0.06);
    let node = src;
    let dist = 0, pan = 0;
    if (pos && listener) {
      const dx = pos.x - listener.pos.x, dy = pos.y - listener.pos.y, dz = pos.z - listener.pos.z;
      dist = Math.hypot(dx, dy, dz);
      const ang = Math.atan2(-dx, -dz) - listener.yaw;
      pan = -Math.sin(ang) * 0.4;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.value = Math.max(500, 16000 / (1 + dist * 0.12)) * (occluded ? 0.12 : 1);
      node.connect(lp); node = lp;
      gain *= 1 / (1 + dist / 3.5) * (occluded ? 0.45 : 1);
    }
    const { g, p } = Sound.voice(ctx, gain, pan);
    node.connect(g);
    p.connect(this.C.mic);
    const z = zone || this.zone;
    const sendAmt = send ?? (0.35 + Math.min(0.6, dist * 0.03));
    if (sendAmt > 0) { const sg = ctx.createGain(); sg.gain.value = sendAmt; p.connect(sg).connect(this.C.rev[z]); this.C.rev[z].gain.value = 1; }
    src.start(t);
    src.onended = () => { try { p.disconnect(); g.disconnect(); } catch (e) {} };
    return dist;
  }

  duck(amount = 0.25, recover = 1.4) {
    if (!this.ctx) return;
    const g = this.C.amb.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(amount, t + 0.01); g.setTargetAtTime(1, t + 0.15, recover / 3);
  }

  // 자동 이득: 가까운 총성의 앞머리(약 15 ms)는 그대로 넘쳐 찌그러지고, 그 뒤 이득이 depth까지 내려갔다가 recover초에 걸쳐 돌아온다.
  // 게임(agc)과 측정(offlineStats)이 같은 함수를 쓴다
  static agcRide(param, t, depth, recover) {
    param.cancelScheduledValues(t); param.setValueAtTime(param.value, t);
    param.setValueAtTime(param.value, t + 0.015); param.linearRampToValueAtTime(depth, t + 0.05); param.setTargetAtTime(1, t + 0.2, recover / 3);
  }
  agc(depth, recover) { if (this.ctx) Sound.agcRide(this.C.agc.gain, this.ctx.currentTime, depth, recover); }

  // 매 프레임: 공간에 맞춘 주변음, 회전 속도에 따른 바람
  update(dt, { zone, yawVel, speed, exertion, wounded = false }) {
    if (!this.ctx) return;
    this.zone = zone;
    const t = this.ctx.currentTime;
    this.ambOut.gain.setTargetAtTime(zone === 'outdoor' ? MIX.amb.outdoor : MIX.amb.indoorOut, t, 0.4);
    this.ambIn.gain.setTargetAtTime(zone === 'outdoor' ? 0.0 : (zone === 'hall' ? MIX.amb.hall : MIX.amb.indoor), t, 0.4);
    this.windSrc.gain.setTargetAtTime(windGain(yawVel, speed, zone), t, 0.06);
    // 숨소리
    this.breathT = (this.breathT ?? 1) - dt;
    if (this.breathT <= 0) {
      const heavy = breathHeavy(exertion, wounded);   // 한 발 맞은 몸(숨 가쁨 0.54)부터 거친 숨이다(3단계 ③). 걷기(0.3)는 그대로다
      this.breathPhase = !this.breathPhase;
      this.play((this.breathPhase ? 'breathIn' : 'breathOut') + (heavy ? 'H' : ''), { gain: breathGain(exertion, heavy), send: MIX.breath.send });
      // 거친 숨도 숨 가쁨에 따라 빨라진다: 한 발 맞음(0.54) 0.77초, 두 발 맞음(0.97)·달리기(1.0) 0.45초. 전에는 거친 숨이 늘 0.55초라 한 발과 두 발이 같았다
      this.breathT = (heavy ? 0.8 - (Math.min(1, exertion) - 0.5) * 0.7 : 1.4 - exertion * 0.6) * (0.85 + this.r() * 0.3) + (this.breathPhase ? 0 : 0.3 + this.r() * 0.5);
    }
  }

  // ---------- 오프라인 측정 (npm run audio) ----------
  // reloads: 총(kind)마다 빈 탄창 재장전의 손 동작 시각표 [[단계, 초], ...](weapons.js reloadTimeline). 소리는 게임과 같은 RELOAD_SND 표에서 온다
  // parts: 재장전 소리를 맞출 때 동작 소리 하나씩의 크기도 잰다(part_<소리 이름>, 검사에는 쓰지 않는다)
  // capture: 이름 → 렌더링한 왼쪽 채널(Float32Array)을 this.captured에 남긴다(사람이 들어 볼 WAV를 뽑는 용도, scripts/wav.mjs)
  // shapes: 재장전 동작 소리 하나씩(총 넷 × 동작 여섯 × 변종 둘)을 울림 없이 게임 이득으로 렌더링해 모양(partShape)을 잰다(검사 (재5)(재6))
  async offlineStats({ reloads = null, parts = false, capture = null, shapes = false } = {}) {
    this.captured = {};
    if (!this.raw) await this.generate();
    const bank = this.toBuffers();
    // 이득과 보내기는 게임과 같은 MIX 표에서 온다. 총성은 게임처럼 자동 이득도 같이 움직인다
    const render = async (name, { zone = 'outdoor', gain = 1, send = 0.35, seconds = 3.5, seq = null, amb = false, direct = false, agc = null, v = 0, label = name, shape: opts_shape = false } = {}) => {
      const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: Math.floor(SR * seconds), sampleRate: SR });
      const C = Sound.buildChain(ctx, bank);
      C.out.connect(ctx.destination);
      const items = seq || [[name, 0, gain]];
      for (const [n, at, g] of items) {
        const s = ctx.createBufferSource(); s.buffer = bank[n][v % bank[n].length];
        if (s.buffer.length / SR < seconds && (amb || direct)) s.loop = true;
        // 주변음은 게임처럼 패너 없이 C.amb로, 바람(direct)은 패너 없이 마이크로, 나머지는 게임의 play와 같은 길(Sound.voice, 가운데)로 간다
        let out;
        if (amb) { out = ctx.createGain(); out.gain.value = g; s.connect(out).connect(C.amb); }
        else if (direct) { out = ctx.createGain(); out.gain.value = g; s.connect(out).connect(C.mic); }   // 바람: 게임처럼 패너 없이 마이크로(loopSrc toAmb false)
        else { const vo = Sound.voice(ctx, g, 0); s.connect(vo.g); out = vo.p; out.connect(C.mic); }
        if (send > 0) { const sg = ctx.createGain(); sg.gain.value = send; out.connect(sg).connect(C.rev[zone]); C.rev[zone].gain.value = 1; }
        s.start(at);
        if (agc) Sound.agcRide(C.agc.gain, at, agc[0], agc[1]);
      }
      const out = await ctx.startRendering();
      if (capture && label && capture.test(label)) this.captured[label] = out.getChannelData(0);
      if (opts_shape) return partShape(out.getChannelData(0), SR);
      return analyze(out.getChannelData(0), SR);
    };
    const sounds = [];
    // 접촉음처럼 변종이 여럿인 소리는 변종마다 대역 분포를 따로 재 둔다(variantBands). 검사는 모든 변종을 본다.
    // 전에는 첫 변종만 재서, 합성의 난수 순서가 바뀌면 같은 조리법의 결과가 검사를 넘었다 못 넘었다 했다
    const add = async (name, src, opts = {}) => {
      const st = { name, ...(await render(src, { ...opts, label: name })) };
      const nv = src && !opts.seq && !opts.amb ? bank[src].length : 1;
      if (nv > 1 && opts.variants) { st.variantBands = [st.bandEnergyDb]; for (let v = 1; v < nv; v++) st.variantBands.push((await render(src, { ...opts, v })).bandEnergyDb); }
      sounds.push(st);
    };
    const R = MIX.rifle, P = MIX.pistol, S = MIX.step, RL = MIX.reload;
    const rifle = { gain: R.gain, send: R.send, agc: [R.agc, R.agcRecover] };
    await add('gunshot_outdoor', 'rifle', { zone: 'outdoor', ...rifle });
    await add('gunshot_indoor_room', 'rifle', { zone: 'room', ...rifle });
    await add('gunshot_corridor', 'rifle', { zone: 'corridor', ...rifle });
    await add('gunshot_indoor_hall', 'rifle', { zone: 'hall', ...rifle });
    await add('pistol_indoor_room', 'pistol', { zone: 'room', gain: P.gain, send: P.send, agc: [P.agc, P.agcRecover] });
    // 발소리는 달리기(가장 큰 발소리)
    for (const m of ['concrete', 'gravel', 'metal', 'tile', 'water']) await add('footstep_' + m, 'step_' + m, { zone: 'outdoor', gain: S.sprint, send: 0, seconds: 1, variants: true });
    // 재장전: 총마다 빈 탄창 재장전 한 번(시작부터 끝까지). 게임이 같은 단계에 내는 소리를 같은 시각에 낸다.
    //  게임은 동작마다 변종 둘 중 하나를 고르므로 변종 0(reload_<kind>)과 변종 1(reload_<kind>_v1)을 모두 잰다
    for (const [kind, tl] of Object.entries(reloads || {})) {
      const seq = [];
      for (const [stage, t] of tl.events) for (const [snd, g, dt = 0] of reloadSounds(kind, stage)) seq.push([snd, t + dt, g]);
      await add('reload_' + kind, null, { zone: 'room', send: RL.hand, seconds: tl.dur + 0.8, seq });
      await add('reload_' + kind + '_v1', null, { zone: 'room', send: RL.hand, seconds: tl.dur + 0.8, seq, v: 1 });
      if (parts) for (const [snd, g] of Object.values(RELOAD_SND[kind]).flat()) await add('part_' + snd, snd, { zone: 'room', send: parts === 'dry' ? 0 : RL.hand, gain: g, seconds: 0.9 });
      if (shapes) for (const [snd, g] of Object.values(RELOAD_SND[kind]).flat()) if (snd.startsWith('rl_')) for (const v of [0, 1]) sounds.push({ name: `shape_${snd}${v ? '_v1' : ''}`, ...(await render(snd, { zone: 'room', send: 0, gain: g, seconds: 0.9, v, shape: true })) });
    }
    await add('ambient_outdoor', 'ambOut', { zone: 'outdoor', gain: MIX.amb.outdoor, send: 0, seconds: 4, amb: true });
    await add('ambient_indoor', 'ambIn', { zone: 'room', gain: MIX.amb.indoor, send: 0, seconds: 4, amb: true });
    // 실외를 걷는 동안의 바람(돌지 않음). 검사 (들1)이 실외 주변음과 합쳐 바탕으로 본다
    await add('wind_walk_outdoor', 'wind', { zone: 'outdoor', gain: windGain(0, GAIT.walk.speed, 'outdoor'), send: 0, seconds: 4, direct: true });
    // 숨(2026-12-07): 거친 들숨·날숨의 변종 셋을 모두, 게임에서 가장 가쁜 숨(1.8: 두 발 맞고 눌린 몸, player.js rest = 0.1 + 다침·1.1 + 눌림·0.4)으로 잰다. (재7)의 기준이다.
    //  게임은 숨마다 변종을 고르므로 한 변종만 재면 더 큰 변종을 놓친다. 숨은 플레이어가 선 구역의 울림으로 가므로 네 구역에서 모두 잰다(실외 이름은 그대로, 다른 구역은 _room 따위를 붙인다. 2차 검토)
    //  (숨1)을 위해 걷기(0.3, 보통 숨)·가장 약한 한 발(봇 피해의 바닥으로 다친 몸이 가만히 있을 때)·달리기(1.0)도 잰다. 거친 숨인지는 게임의 규칙(breathHeavy)으로 정한다
    const hv = (n) => bank[n].length;
    for (const z of ZONES)
      for (const [nm, src] of [['breathing_heavy', 'breathInH'], ['breathing_heavy_out', 'breathOutH']])
        for (let v = 0; v < hv(src); v++) await add(nm + (v ? '_v' + v : '') + (z === 'outdoor' ? '' : '_' + z), src, { zone: z, gain: breathGain(1.8, true), send: MIX.breath.send, seconds: 1.5, v });
    for (const [lv, ex, wounded] of [['walk', 0.3, false], ['hit', restExertion(DIFF.playerDamage.base / 100), true], ['full', 1.0, false]]) {
      const heavy = breathHeavy(ex, wounded);
      for (const io of ['In', 'Out']) { const src = 'breath' + io + (heavy ? 'H' : ''); for (let v = 0; v < hv(src); v++) await add(`breath_lvl_${lv}_${io.toLowerCase()}_v${v}`, src, { gain: breathGain(ex, heavy), send: MIX.breath.send, seconds: 1.5, v }); }
    }
    await add('gear_rustle', 'rustle', { gain: MIX.rustle.move, send: 0.1, seconds: 1 });
    // 탄피는 소리 모양을 보려고 첫 닿음의 이득에 3배를 곱해 잰다(게임에서는 더 작다. 음량 비교 (음2)에는 게임 이득 그대로가 더 쉽게 넘는다)
    await add('casing_concrete', 'tink_concrete', { gain: MIX.casing.gain * 3, send: MIX.casing.send, seconds: 1, variants: true });
    await add('casing_metal', 'tink_metal', { gain: MIX.casing.gain * 3, send: MIX.casing.send, seconds: 1, variants: true });
    // 피탄은 3 m 앞 벽에 맞은 소리(게임의 play와 같은 거리 감쇠 1/(1 + d/3.5))
    for (const m of ['concrete', 'metal', 'wood']) await add('impact_' + m, 'impact_' + m, { zone: 'room', gain: MIX.impact.gain / (1 + 3 / 3.5), send: 0.35 + 3 * 0.03, seconds: 1.5, variants: true });
    await add('mag_in', 'magIn', { zone: 'room', gain: RL.magIn, send: RL.send, seconds: 1, variants: true });
    // (음6) 게임의 소리 길과 측정의 길이 같은지(2026-12-07 사용자 '숨소리랑 탄창 교체 소리 둘다 거의 안들릴정도로 작아졌어'). 새 Sound에 같은 소리와 OfflineAudioContext를 주고
    //  게임의 play()로 낸 것을 측정의 render와 견준다. 전에는 게임만 StereoPanner(가운데 −3 dB)를 지나, 측정이 게임보다 주변음 대비 3 dB 크게 쟀다(2차 검토)
    const gamePath = async (src, { gain, send, zone = 'outdoor', seconds = 1.5, v = 0 }) => {
      const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: Math.floor(SR * seconds), sampleRate: SR });
      const s = new Sound(this.seed); s.toBuffers = () => bank;
      await s.start(ctx);
      s.r = () => 0.5; s.pick = (n) => bank[n][v % bank[n].length]; s.zone = zone;
      s.play(src, { gain, send, zone });
      return analyze((await ctx.startRendering()).getChannelData(0), SR);
    };
    const pathCheck = [];
    for (const [name, src, o] of [['숨(거친 날숨)', 'breathOutH', { gain: breathGain(1, true), send: MIX.breath.send }],
      ['C5 탄창 걸림', 'rl_carbine_seat', { gain: RELOAD_SND.carbine.magIn[0][1], send: MIX.reload.hand, zone: 'room' }],
      ['소총 총성', 'rifle', { gain: MIX.rifle.gain, send: MIX.rifle.send }]]) {
      const gm = await gamePath(src, o), ms = await render(src, { seconds: 1.5, ...o });
      pathCheck.push({ name, game400: gm.loud400, measure400: ms.loud400, gamePeak: gm.peakDb, measurePeak: ms.peakDb });
    }
    return { sampleRate: SR, bands: BANDS, sounds, pathCheck };
  }
}
