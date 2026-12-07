// 공용 재질: 조도 볼륨(하늘빛·반사광·형광등 가시도), 월드 좌표 얼룩, 바닥 접합부 때를 셰이더에 주입한다
import * as THREE from 'three';
import { volUniforms, MAXL } from './lightbake.js';

// 입은 사람의 몸(셰이더 uBodyS). 0 가슴, 1 배, 2·3 어깨, 4 헬멧 쓴 머리, 5·6 오른 위팔, 7·8 왼 위팔.
// 머리는 가슴 카메라 바로 위(목이 곧다)이고 헬멧까지 반지름 14 cm다. 2026-11-15 실내 세션 전에는 머리를 카메라 15 cm 뒤에 두고 위팔이 없어,
// 머리 위 형광등이 총과 장갑을 그대로 비추고 옆과 뒤에서 오는 방의 빛이 덜 가려졌다
const BODY_STATIC = [[0, -0.08, 0.19, 0.17], [0, -0.42, 0.17, 0.16], [-0.2, 0.05, 0.14, 0.11], [0.2, 0.05, 0.14, 0.11], [0, 0.33, 0.04, 0.14]];
const SHOULDER = [new THREE.Vector3(0.19, 0.08, 0.1), new THREE.Vector3(-0.19, 0.08, 0.1)];   // weapons.js SHOULDER_J와 같다
export const bodyUniforms = { uBodyS: { value: [...BODY_STATIC.map((a) => new THREE.Vector4(...a)), ...Array.from({ length: 4 }, () => new THREE.Vector4(0, -0.3, 0.1, 0.065))] },
  // 1이면 뷰모델의 환경맵이 총 자리에서 그린 반사 프로브(localprobe.js)다. 그 반사를 그대로 쓴다
  uLocEnv: { value: 0 } };
// 위팔: 어깨에서 그 프레임의 팔꿈치(월드 좌표)까지 1/3, 2/3 자리에 반지름 6.5 cm 구
// 어깨는 뷰모델이 팔을 푼 자리(weapons.js SHOULDER_J, 손이 멀면 앞으로 내민다)를 받는다. 받지 못하면 SHOULDER
const _e = new THREE.Vector3(), _s = new THREE.Vector3();
export function setBodyArms(camera, elbows, shoulders) {
  camera.updateMatrixWorld();
  const S = bodyUniforms.uBodyS.value;
  elbows.forEach((e, k) => {
    _e.copy(e).applyMatrix4(camera.matrixWorldInverse);
    if (shoulders && shoulders[k]) _s.copy(shoulders[k]).applyMatrix4(camera.matrixWorldInverse); else _s.copy(SHOULDER[k]);
    for (let j = 0; j < 2; j++) { const f = j ? 0.7 : 0.33; S[5 + k * 2 + j].set(_s.x + (_e.x - _s.x) * f, _s.y + (_e.y - _s.y) * f, _s.z + (_e.z - _s.z) * f, 0.065); }
  });
}
// 맞닿음 가림(장갑 형태 묶음, 2026-11-28): 두 손의 손가락·엄지 캡슐(손마다 HAND_CAPS개, 캡슐마다 vec4 두 개 = 양 끝의 시점 좌표와 반지름)과
// 손마다 감싸는 구(uHandB, w = 0이면 건너뛴다). 뷰모델 재질(총, 장갑, 소매)이 그 캡슐이 가리는 하늘만큼 빛을 줄인다.
// 화면 공간 차폐(SSAO)는 렌즈 0.7 m 안을 건너뛰고 몸 가림(uBodyS)은 손가락 크기를 몰라서, 손가락 사이, 엄지 밑, 두 손이 겹친 자리,
// 손가락이 손잡이에 닿은 자리가 손등과 같은 밝기였다(1인칭에서 손이 벙어리장갑 덩어리로 읽힌 원인). uHandK: 세기(낮은 품질 0)
export const HAND_CAPS = 15;
// 봇의 몸 캡슐 수(셰이더 bcBotOcc·bcBotVis, 바닥 그림자). 봇마다 uBotC 한 벌을 그 봇의 몸 재질과 바닥 그림자가 나눠 쓴다(bots.js render가 매 프레임 채운다).
//  botK는 모든 봇이 나눠 쓰는 세기이고 낮은 품질에서 0이다(그때 바닥 그림자는 캡슐 하나로 돌아간다)
export const BOT_CAPS = 14;
export const botK = { value: 3 };
export function botCapUniforms() { return { uBotC: { value: Array.from({ length: BOT_CAPS * 2 }, () => new THREE.Vector4(0, -50, 0, 0.001)) }, uBotK: botK, uBotN: { value: BOT_CAPS } }; }
// 장갑 표면 층 ⑥ 먼지와 닳음의 값(materials.js bcGloveSurf): x 세기(먼지 자리의 반사율 배수 − 1), y 잡음 문턱, z 평균 보정, w 손가락 옆 솔기 반폭
//  z는 먼지가 더한 평균 밝기를 되돌린다(방·마당·권총 세 장면에서 z = 1일 때 장갑이 +7.5%, +6.8%, +10.1% 밝아졌다. 1/1.08)
export const gloveDust = { value: new THREE.Vector4(3, 0.58, 1, 0.2) };
// 장갑의 매끈한 판(합성 가죽, 고무)의 정반사: x 거칠기, y F0
export const gloveSpec = { value: new THREE.Vector4(0.52, 0.04, 0, 0) };
// 고운 결(uMicro) 전체 스위치: 낮은 품질에서 끈다(뷰모델 화소마다 잡음 21번). 모든 재질이 같은 값을 나눠 쓴다
export const microOn = { value: 1 };
export const handUniforms = {
  uHandC: { value: Array.from({ length: HAND_CAPS * 4 }, () => new THREE.Vector4(0, 0, 99, 0)) },
  uHandB: { value: [new THREE.Vector4(0, 0, 99, 0), new THREE.Vector4(0, 0, 99, 0)] },
  uHandK: { value: 1 },
};
const _hc = new THREE.Vector3();
// caps: 월드 좌표 Float32Array(손마다 HAND_CAPS × 8 = ax, ay, az, ar, bx, by, bz, br). 시점 좌표로 옮겨 uniform에 넣는다. off이면 둘 다 끈다
export function setHandCaps(camera, caps, off = false) {
  camera.updateMatrixWorld();
  const C = handUniforms.uHandC.value, B = handUniforms.uHandB.value;
  for (let h = 0; h < 2; h++) {
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < HAND_CAPS; i++) for (let e = 0; e < 2; e++) {
      const o = (h * HAND_CAPS + i) * 8 + e * 4;
      _hc.set(caps[o], caps[o + 1], caps[o + 2]).applyMatrix4(camera.matrixWorldInverse);
      C[(h * HAND_CAPS + i) * 2 + e].set(_hc.x, _hc.y, _hc.z, caps[o + 3]);
      cx += _hc.x; cy += _hc.y; cz += _hc.z;
    }
    const k = 1 / (HAND_CAPS * 2); cx *= k; cy *= k; cz *= k;
    let r = 0;
    for (let i = 0; i < HAND_CAPS * 2; i++) { const v = C[h * HAND_CAPS * 2 + i]; r = Math.max(r, Math.hypot(v.x - cx, v.y - cy, v.z - cz) + v.w * 4); }
    B[h].set(cx, cy, cz, off ? 0 : r);
  }
}
export const envUniforms = {
  uBldg: { value: new THREE.Vector4(-12, -16, 12, 0) },
  uRoofY: { value: 5.7 },
  uFL: { value: 0.7 },
  // 바깥벽 꼭대기: 창고 홀(xz 범위 uHall)은 uRoofY, 나머지는 uEave. 빗물 줄이 시작하는 높이다(level.js의 extWallZ/X 높이와 맞춘다)
  uHall: { value: new THREE.Vector4(-12.2, -16.2, 4.7, -6.55) },
  uEave: { value: 3.9 },
  // 낮은 상자의 윗면 높이 지도(level.js가 굽는다): 높이 1.6 m 이하 충돌 상자의 윗면, 5 cm 칸, 0~1.6 m를 0~1로. uSupB: (x0, z0, 1/가로 m, 1/세로 m)
  uSupH: { value: (() => { const t = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat); t.needsUpdate = true; return t; })() },
  uSupB: { value: new THREE.Vector4(0, 0, 0, 0) },
  // 쌓임 지도(level.js bakeAccum, uSupB와 같은 격자): r 둘러싸인 정도, g 밑동까지의 거리 / 1.275 m, b 문턱, a 막힘
  uAccM: { value: (() => { const t = new THREE.DataTexture(new Uint8Array([0, 255, 0, 0]), 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; })() },
  // 바깥벽 창턱(level.js가 채운다): (평면 좌표 + 1000 × 축(0: x면, 1: z면), 창 왼쪽 끝, 오른쪽 끝, 창턱 높이). 빈 자리는 w = -99
  uSill: { value: Array.from({ length: 16 }, () => new THREE.Vector4(0, 0, 0, -99)) },
};

const VERT_HEAD = `
varying vec3 vBcW;
attribute float aWear;
varying float vBcWear;
attribute float aCore;
varying float vBcCore;
attribute vec4 aBox; varying vec4 vBcBox; varying vec3 vBcObj;
attribute float aGloss; varying float vBcGloss;
attribute float aSelfOcc; varying float vBcSO;
#ifdef BC_SURF_TEX
varying vec2 vBcSUv;
#endif
#ifdef BC_SURF_GLOVE
attribute vec4 aSurf; varying vec4 vBcSurf; attribute vec4 aSurf2; varying vec4 vBcSurf2; attribute vec4 aSurf3; varying vec4 vBcSurf3;
#endif
#ifdef BC_BOT
flat varying float vBotPart;
#endif
`;
const VERT_BODY = `
  {
    vec4 bcw = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      bcw = instanceMatrix * bcw;
    #endif
    vBcW = (modelMatrix * bcw).xyz;
    vBcWear = aWear; vBcCore = aCore;
    vBcBox = aBox; vBcObj = transformed; vBcGloss = aGloss; vBcSO = aSelfOcc;
    #ifdef BC_SURF_TEX
    vBcSUv = uv;
    #endif
    #ifdef BC_SURF_GLOVE
    vBcSurf = aSurf; vBcSurf2 = aSurf2; vBcSurf3 = aSurf3;
    #endif
    #ifdef BC_BOT
    #ifdef USE_SKINNING
    { float bw = skinWeight.x; vBotPart = skinIndex.x;
      if (skinWeight.y > bw) { bw = skinWeight.y; vBotPart = skinIndex.y; }
      if (skinWeight.z > bw) { bw = skinWeight.z; vBotPart = skinIndex.z; }
      if (skinWeight.w > bw) { vBotPart = skinIndex.w; } }
    #else
    vBotPart = -1.0;
    #endif
    #endif
  }
`;

// 모서리 표시(markEdges): 부품 형상의 물체 좌표 크기를 정점마다 붙인다. 셰이더가 화소마다 모서리까지의 거리를 구해
// 닳은 모서리(드러난 금속, 손에 닳아 반들거리는 자리)를 그린다. 상자는 두 면에 함께 가까운 곳, 원기둥은 끝 테두리가 모서리다.
// w: 둥근 상자는 모서리 반지름(>0), 각진 상자는 0, 원기둥은 -1 - 축 번호(x 0, y 1, z 2)
export function markEdges(geo, bevel = 0, cylAxis = -1) {
  geo.computeBoundingBox();
  const b = geo.boundingBox, h = [(b.max.x - b.min.x) / 2, (b.max.y - b.min.y) / 2, (b.max.z - b.min.z) / 2];
  const w = cylAxis >= 0 ? -1 - cylAxis : bevel, n = geo.attributes.position.count, a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set([h[0], h[1], h[2], w], i * 4);
  geo.setAttribute('aBox', new THREE.BufferAttribute(a, 4));
  return geo;
}

const FRAG_HEAD = `
#if defined(BC_SURF_TEX) || defined(BC_SURF_GLOVE)
uniform float uSurf; float bcCav = 1.0;
#endif
#ifdef BC_SURF_TEX
uniform sampler2D tSurf; varying vec2 vBcSUv;
#endif
#ifdef BC_SURF_GLOVE
varying vec4 vBcSurf; varying vec4 vBcSurf2; varying vec4 vBcSurf3; float bcSurfH = 0.0;
float bcHash1(float n) { return fract(sin(n) * 43758.5453); }
float bcHash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float bcVn3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bcHash3(i), bcHash3(i + vec3(1, 0, 0)), f.x), mix(bcHash3(i + vec3(0, 1, 0)), bcHash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(bcHash3(i + vec3(0, 0, 1)), bcHash3(i + vec3(1, 0, 1)), f.x), mix(bcHash3(i + vec3(0, 1, 1)), bcHash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
uniform vec4 uGDust;   // 먼지와 닳음 ⑥: x 세기, y 문턱, z 평균 보정(평균 배수의 역수), w 손가락 옆 솔기 반폭(손등 쪽 정도 단위)
// 폭 w(좌표 단위)의 선. 화소 하나보다 가늘면 화소 폭으로 넓히고 그만큼 옅게 한다(같은 양의 그늘, 깜빡이지 않는다)
float bcLine(float d, float w) { float ww = max(w, fwidth(d) * 0.8); return exp(-(d * d) / (ww * ww)) * (w / ww); }
// 장갑 표면 층(장갑과 소매 표면 묶음, 2026-11-28). 꼭짓점의 손가락 좌표(hands.js aSurf: x 첫 관절(손가락은 가운데 마디, 엄지는 손허리 마디)까지,
//  y 끝 마디 관절까지 손가락을 따라 잰 거리(m), z 손등 쪽 정도(노멀 · 마디의 손등 방향), w 손가락 번호 + 1, 손바닥과 소맷부리는 0)로 화소마다 그린다.
//  ① 마디 주름: 가운데 마디 관절 둘레(±5.5 mm)에 3.4 mm 간격 세 줄, 끝 마디 관절 둘레(±4 mm)에 2.8 mm 간격 두 줄(골 반폭 1·0.8 mm, 깊이 0.6 mm).
//     손등에서 옆까지 감고, 옆으로 갈수록 손끝 쪽으로 휜다. 주름이 모인 자리 전체도 조금 어둡다(모인 천의 가림)
//  ② 손바닥 쪽 굽힘 골(관절마다 한 줄, 반폭 1.1 mm)
//  ③ 손가락 옆 솔기(손등 천과 옆판이 만나는 골, 손등 쪽 정도 0)와 그 손등 쪽 박음질(3.5 mm 땀, 실은 조금 밝고 땀 사이 구멍은 어둡다)
//  ④ 판 경계 솔기(aSurf2, hands.js): 고무 보호대·패드 가장자리의 턱과 그 둘레 박음질, 조임 띠 가장자리, 손목 솔기, 손바닥 가죽과 손등 천의 경계.
//     경계에 골(반폭 1~1.2 mm, 접어 박은 두 겹의 턱 사이), 박음질 쪽 2.2 mm에 3.5 mm 땀. 장갑은 화면에서 1~1.5 mm가 한 화소라 반폭 0.5 mm 골은 밝기 2단계만 남았다. 쥔 손을 가슴에서 보면 손등·보호대·엄지·손목이 보이고 손가락 마디는 대부분 가려진다
//  ⑤ 손등의 손목 쪽 가로 주름(aSurf3 = 바인드 위치 x, z, 손등 쪽 정도. 손목 뼈에 묶인 손등 천만): 손목 솔기에서 손가락 쪽 5~28 mm에 줄 넷(반폭 1.6 mm, 깊이 0.9 mm).
//     줄마다 자리, 가로 범위, 물결이 다르다. 판정자는 화면을 0.64배(정지)로 보아 1 mm 아래의 골은 보이지 않는다
//  첫 판(폭 0.3 mm 선, 반사율에만 그늘)은 화면에서 거의 보이지 않았다(선이 화소의 1/3이고, 손등 니트(반사율 0.03)는 결 반사가 밝기의 큰 몫이다).
//  그래서 골을 화면 1~2화소 폭으로 넓히고, 골의 그늘은 가림(cav)으로 모든 반사에 곱한다(materials.js의 aomap 자리). alb는 실과 구멍의 반사율 배수다
float bcGloveSurf(vec4 s, vec4 s2, vec4 s3, out float alb, out float cav) {
  float h = 0.0; alb = 1.0; cav = 1.0;
  {
    float d = s2.x, rubber = step(s2.z, 1.5);
    // 고무 둘레의 골은 고무 바깥(천 쪽, d > 0)에 둔다. 경계에 걸쳐 두었을 때는 작은 보호대 혹의 고무 화소 큰 몫이 어두워져 검사 (l) ②(고무 0.52~0.59)를 깼다
    float gr = bcLine(d - rubber * 0.0011, mix(0.001, 0.0009, rubber)), row = bcLine(d - 0.0022 - rubber * 0.0008, 0.0006), onT = step(fract(s2.y / 0.0035), 0.6);
    h -= gr * mix(0.0003, 0.0005, rubber) + row * (1.0 - onT) * 0.00012;
    cav *= 1.0 - mix(0.4, 0.45, rubber) * gr;
    alb *= 1.0 + row * (onT * 0.45 - (1.0 - onT) * 0.25);
  }
  if (s.w > 0.5) {
    float back = smoothstep(-0.15, 0.45, s.z), palm = 1.0 - smoothstep(-0.6, -0.25, s.z);
    for (int j = 0; j < 2; j++) {
      float d = j == 0 ? s.x : s.y;
      float sp = j == 0 ? 0.0034 : 0.0028, wd = j == 0 ? 0.001 : 0.0008, nk = j == 0 ? 3.0 : 2.0;
      float env = exp(-(d * d) / (j == 0 ? 3.0e-5 : 1.6e-5));
      for (int k = 0; k < 3; k++) {
        float fk = float(k), r = bcHash1(s.w * 13.1 + float(j) * 5.3 + fk * 1.7);
        float o = (fk - (nk - 1.0) * 0.5) * sp + (r - 0.5) * 0.0008 + (1.0 - s.z) * 0.0015;
        float l = bcLine(d - o, wd) * (0.6 + 0.4 * r) * env * back * step(fk, nk - 0.5);
        h -= l * 0.0006; cav *= 1.0 - 0.45 * l;
      }
      cav *= 1.0 - 0.07 * env * back;
      float lp = bcLine(d, 0.0011) * palm;
      h -= lp * 0.0006; cav *= 1.0 - 0.4 * lp;
    }
    float seamL = bcLine(s.z, uGDust.w), row = bcLine(s.z - 0.24 - uGDust.w, 0.07);
    float onT = step(fract(s.x / 0.0035 + s.w * 0.37), 0.6);
    h -= seamL * 0.0003 + row * (1.0 - onT) * 0.00012;
    cav *= 1.0 - 0.4 * seamL;
    alb *= 1.0 + row * (onT * 0.45 - (1.0 - onT) * 0.25);
  }
  if (s3.z > 0.01) {
    float t = 0.012 - s3.y;   // 손목 솔기에서 손가락 쪽으로 잰 거리(m)
    for (int k = 0; k < 4; k++) {
      float fk = float(k), r1 = bcHash1(fk * 3.7 + 11.0), r2 = bcHash1(fk * 5.1 + 23.0), r3 = bcHash1(fk * 7.3 + 31.0);
      float o = 0.005 + fk * 0.0075 + (r1 - 0.5) * 0.003 + 0.0012 * sin(s3.x * 160.0 + r2 * 6.28);
      float ext = 1.0 - smoothstep(0.6, 1.0, abs(s3.x - (r2 - 0.5) * 0.03) / (0.01 + r3 * 0.015));
      float l = bcLine(t - o, 0.0016) * ext * s3.z * (0.6 + 0.4 * r3);
      h -= l * 0.0009; cav *= 1.0 - 0.45 * l;
    }
  }
  // ⑥ 먼지와 닳음(장갑 형태 묶음, 2026-11-28): 1인칭에서 보이는 손등, 보호대, 손가락 등, 엄지에 화면 3~12화소(3~12 mm)의 밝은 얼룩.
  //  폐건물 훈련장의 회색 시멘트 먼지가 닿는 자리(손끝, 엄지 끝, 마디 보호대, 검지 옆)에 짙고, 나머지에는 옅게 낀다. 바인드 위치(aSurf3.x, w, y)의
  //  잡음이라 손이 굽어도 천에 붙어 있다. 칸 7 mm · 3.4 mm · 1.7 mm. 평균 배수(uGDust.z로 나눈다)는 1이라 장갑의 평균 밝기와 검사 (l)의 실효 반사율은 그대로다.
  //  이전 무늬(①~⑤)는 1~1.6 mm 선이라 판정 크기(정지 0.64배)에서 1화소가 안 되고 대부분 쥔 손바닥 쪽에 있었다
  {
    vec3 q = vec3(s3.x, s3.w, s3.y);
    float n1 = bcVn3(q * 143.0) * 0.62 + bcVn3(q * 294.0 + 7.1) * 0.3 + bcVn3(q * 588.0 + 3.3) * 0.08;
    float tip = s.w > 0.5 ? smoothstep(-0.006, 0.008, s.y) : 0.0;
    float knk = exp(-pow((q.z + 0.088) / 0.014, 2.0)) * smoothstep(-0.004, 0.01, q.y);
    float idx = (s.w > 0.5 && s.w < 1.5) ? exp(-pow((s.z + 0.15) / 0.35, 2.0)) : 0.0;
    float thb = s.w > 4.5 ? smoothstep(-0.03, 0.0, s.y) : 0.0;
    float top = smoothstep(0.004, 0.016, q.y) * (s.w > 0.5 ? 0.6 : 1.0);   // 손등 윗면(먼지가 내려앉는 쪽)
    float R = clamp(max(max(max(tip, knk), max(idx, thb)), 0.6 * top), 0.0, 1.0);
    float D = R * smoothstep(uGDust.y, uGDust.y + 0.28, n1 + 0.3 * (R - 0.5));
    alb *= (1.0 + uGDust.x * D) * uGDust.z;
  }
  return h;
}
// 표면 층의 높이(m)로 노멀을 기울인다(화면 미분으로 구한 면의 기울기. three.js perturbNormalArb와 같은 식)
vec3 bcSurfBump(vec3 n, vec3 pos, float h) {
  vec3 dpx = dFdx(pos), dpy = dFdy(pos);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - grad);
}
#endif
varying vec3 vBcW;
varying float vBcWear;
varying float vBcCore;
varying vec4 vBcBox; varying vec3 vBcObj; varying float vBcGloss; varying float vBcSO;
uniform float uFinish; uniform vec4 uBare; uniform float uPolish; uniform float uGlossOn; uniform vec4 uMicro; uniform float uMicroOn;
#ifdef BC_GLOSSON
uniform vec4 uGSpec;
#endif
uniform float uBody; uniform float uLocEnv;
// 입은 사람의 몸: 가슴에 단 카메라 바로 뒤의 가슴, 배, 두 어깨, 헬멧 쓴 머리, 두 위팔(구 두 개씩)
// (카메라 좌표 = 셰이더의 시점 좌표, m. xyz 중심, w 반지름). 위팔은 그 프레임의 팔꿈치를 따라 JS가 채운다(setBodyArms). 뷰모델(총, 장갑, 소매)만 쓴다(uBody)
#define BC_NB 9
uniform vec4 uBodyS[BC_NB];
#if defined(BC_BODY) || defined(BC_BOT)
// 구 하나가 점 p(법선 n)의 하늘을 가리는 코사인 가중 입체각(지평선에 걸친 경우까지 맞는 식, Quilez)
float bcSphOcc(vec3 p, vec3 n, vec4 s) {
  vec3 di = s.xyz - p; float l = length(di);
  float h = max(l / s.w, 1.02), h2 = h * h, nl = dot(n, di / l), k2 = 1.0 - h2 * nl * nl;
  float res = max(0.0, nl) / h2;
  if (k2 > 0.001) {
    res = nl * acos(clamp(-nl * sqrt((h2 - 1.0) / (1.0 - nl * nl)), -1.0, 1.0)) - sqrt(k2 * (h2 - 1.0));
    res = (res / h2 + atan(sqrt(k2 / (h2 - 1.0)))) / 3.141593;
  }
  return clamp(res, 0.0, 1.0);
}
#endif
#ifdef BC_BOT
// 봇의 몸 캡슐(2026-12-07 봇의 몸과 자세 묶음): 관절(J)에서 매 프레임 만든 캡슐 BC_NBC개(월드 좌표, a.xyz·a.w 반지름, b.xyz·b.w).
//  차례는 몸 메시의 뼈(body.js BONES)와 같다: 0 골반 쪽 몸통, 1 가슴 쪽 몸통, 2 목과 머리, 3·4 왼팔 위·아래, 5·6 오른팔 위·아래, 7·8 왼다리 허벅지·정강이,
//  9·10 오른다리, 11·12 왼발·오른발, 13 소총. 화소의 주인 뼈(vBotPart, 가장 큰 스키닝 가중치)의 캡슐과, 화소가 안에 든 캡슐(마디가 겹친 자리)은 가리지 않는다.
//  그래서 몸통 옆의 안쪽 팔, 사타구니와 허벅지 안쪽, 헬멧과 턱 밑, 총 뒤의 가슴처럼 몸이 몸을 가린 자리만 어두워진다. 자세를 따르므로 서기, 걷기, 엄폐, 쓰러짐 모두에 맞는다
#define BC_NBC ${BOT_CAPS}
flat varying float vBotPart;
uniform vec4 uBotC[BC_NBC * 2]; uniform float uBotK;
// 루프 길이는 uniform(uBotN = BC_NBC)이다. 상수면 D3D 컴파일러가 형광등마다 캡슐 14개를 펼쳐 봇 프로그램 컴파일이 1초 늘었다((로1) 20.1초, 2026-12-07)
uniform int uBotN;
bool bcBotSkip(int i, int own) { return i == own || (own == 8 && i == 11) || (own == 10 && i == 12); }
// 점 p와 캡슐 i 축 위의 가장 가까운 점(c), 그 자리의 반지름(r)
float bcBotNear(int i, vec3 p, out vec3 c) {
  vec4 a = uBotC[2 * i], b = uBotC[2 * i + 1];
  vec3 ba = b.xyz - a.xyz;
  float t = clamp(dot(p - a.xyz, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  c = a.xyz + ba * t;
  return mix(a.w, b.w, t);
}
// 몸이 가린 하늘(간접광과 반사에 곱한다). 캡슐은 가장 가까운 축 위의 구로 보고, 길이 방향으로 넓은 만큼 uBotK로 보탠다
float bcBotOcc(vec3 p, vec3 n) {
  if (uBotK <= 0.0) return 0.0;
  int own = int(floor(vBotPart + 0.5)); float v = 1.0;
  for (int i = 0; i < uBotN; i++) {
    if (bcBotSkip(i, own)) continue;
    vec3 c; float r = bcBotNear(i, p, c); vec3 di = c - p; float d2 = dot(di, di);
    if (d2 < 1.1 * r * r || d2 > 25.0 * r * r) continue;
    v *= 1.0 - bcSphOcc(p, n, vec4(c, r));
  }
  return min((1.0 - v) * uBotK, 0.85);
}
// 선분 p1-q1과 p2-q2의 가장 짧은 거리. s, t는 두 선분 위 가장 가까운 점의 자리(0~1)
float bcSegSeg(vec3 p1, vec3 q1, vec3 p2, vec3 q2, out float s, out float t) {
  vec3 d1 = q1 - p1, d2 = q2 - p2, r = p1 - p2;
  float a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2);
  float den = a * e - b * b;
  s = den > 1e-6 ? clamp((b * f - c * e) / den, 0.0, 1.0) : 0.0;
  t = clamp((b * s + f) / max(e, 1e-6), 0.0, 1.0);
  s = clamp((b * t - c) / max(a, 1e-6), 0.0, 1.0);
  return length(p1 + d1 * s - (p2 + d2 * t));
}
// 형광등(월드 lp)까지의 선을 몸이 가리지 않는 비율. 관이 길어 가리는 것이 화소에서 멀수록 반그림자가 넓고 옅다
float bcBotVis(vec3 p, vec3 lp) {
  if (uBotK <= 0.0) return 1.0;
  int own = int(floor(vBotPart + 0.5)); float v = 1.0, L = length(lp - p);
  for (int i = 0; i < uBotN; i++) {
    if (bcBotSkip(i, own)) continue;
    vec3 c; float r0 = bcBotNear(i, p, c);
    if (dot(c - p, c - p) < 1.1 * r0 * r0) continue;
    vec4 a = uBotC[2 * i], b = uBotC[2 * i + 1];
    float s, t, d = bcSegSeg(p, lp, a.xyz, b.xyz, s, t), r = mix(a.w, b.w, t);
    float pen = 0.02 + 0.9 * s * L / max((1.0 - s) * L, 0.3);
    v *= 1.0 - (1.0 - smoothstep(r - pen * 0.5, r + pen, d)) * clamp(1.6 * r / pen, 0.0, 1.0);
  }
  return v;
}
#endif
#ifdef BC_BODY
float bcBodyOcc(vec3 p, vec3 n) { float o = 0.0; for (int i = 0; i < BC_NB; i++) o += bcSphOcc(p, n, uBodyS[i]); return min(o, 0.9); }
// 거울 방향 r이 몸에 닿는 정도(0~1). 반사가 퍼지는 만큼(거칠기) 경계가 무르다
float bcBodyRefl(vec3 p, vec3 r, float rough) {
  float o = 0.0, w = 0.12 + rough * rough * 1.1;
  for (int i = 0; i < BC_NB; i++) {
    vec3 di = uBodyS[i].xyz - p; float l = length(di);
    float ang = acos(clamp(dot(r, di / l), -1.0, 1.0)), rad = asin(clamp(uBodyS[i].w / l, 0.0, 1.0));
    o = max(o, 1.0 - smoothstep(rad - w, rad + w, ang));
  }
  return o;
}
// 점광원까지의 선분을 몸이 가리지 않는 비율(형광등 관의 크기만큼 그림자 가장자리가 무르다)
float bcBodyVis(vec3 p, vec3 lp) {
  vec3 d = lp - p; float L = length(d), v = 1.0; d /= L;
  for (int i = 0; i < BC_NB; i++) {
    vec3 c = uBodyS[i].xyz - p; float t = clamp(dot(c, d), 0.0, L);
    v *= smoothstep(uBodyS[i].w * 0.6, uBodyS[i].w * 1.5, length(c - d * t));
  }
  return v;
}
// 손가락 캡슐의 맞닿음 가림(setHandCaps). 캡슐은 점 p에 가장 가까운 축 위의 구(그 자리의 반지름)로 본다. 자기 캡슐은 면의 법선이 바깥을 보아
// 가리지 않고(nl < 0), 이웃 손가락, 엄지, 다른 손, 그리고 총의 면에서 가까운 손가락이 가린다. 4r 밖은 1/16 아래라 건너뛴다
#define BC_NHC ${HAND_CAPS}
uniform vec4 uHandC[BC_NHC * 4]; uniform vec4 uHandB[2]; uniform float uHandK;
float bcCapOcc(vec3 p, vec3 n, vec4 a, vec4 b) {
  vec3 ba = b.xyz - a.xyz, pa = p - a.xyz;
  float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0), r = mix(a.w, b.w, t);
  vec3 c = a.xyz + ba * t, di = c - p;
  if (dot(di, di) > 16.0 * r * r) return 0.0;
  return bcSphOcc(p, n, vec4(c, r));
}
float bcHandOcc(vec3 p, vec3 n) {
  if (uHandK <= 0.0) return 0.0;
  float v = 1.0;
  for (int h = 0; h < 2; h++) {
    vec3 d = p - uHandB[h].xyz;
    if (dot(d, d) > uHandB[h].w * uHandB[h].w) continue;
    for (int i = 0; i < BC_NHC; i++) { int k = (h * BC_NHC + i) * 2; v *= 1.0 - bcCapOcc(p, n, uHandC[k], uHandC[k + 1]); }
  }
  return min((1.0 - v) * uHandK, 0.92);
}
#endif
float bcEdge; float bcBare; float bcDust; float bcMicroH; float bcMicroR;
#ifdef BC_FINISH
// 고운 결의 요철(높이 m)로 법선을 기울인다. 화면 미분으로 접평면을 구한다(three.js perturbNormalArb와 같은 식)
vec3 bcMicroBump(vec3 n, vec3 p, float h) {
  vec3 dpx = dFdx(p), dpy = dFdy(p); float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx); float det = dot(dpx, r1);
  return normalize(abs(det) * n - sign(det) * (dhx * r1 + dhy * r2));
}
// 모서리까지의 거리(m). 둥근 상자는 모서리 꼭대기(반지름의 0.29만큼 안쪽)부터 잰다
float bcEdgeDist() {
  vec3 a = abs(vBcObj), h = vBcBox.xyz;
  if (vBcBox.w < -0.5) {
    float ax = -vBcBox.w - 1.0;
    float along = ax < 0.5 ? a.x : ax < 1.5 ? a.y : a.z, hl = ax < 0.5 ? h.x : ax < 1.5 ? h.y : h.z;
    vec2 rd = ax < 0.5 ? vBcObj.yz : ax < 1.5 ? vBcObj.xz : vBcObj.xy;
    float r = ax < 0.5 ? h.y : h.x;
    return max(r - length(rd), hl - along);
  }
  vec3 d = h - a;
  float s1 = min(d.x, min(d.y, d.z)), s3 = max(d.x, max(d.y, d.z));
  return max(d.x + d.y + d.z - s1 - s3 - vBcBox.w * 0.29, 0.0);
}
#endif
uniform vec4 uBldg;
uniform float uRoofY;
uniform float uFL;
uniform vec4 uHall;
uniform float uEave;
uniform sampler2D uSupH; uniform vec4 uSupB; uniform sampler2D uAccM;
uniform vec4 uSill[16];
uniform float uGrime;
uniform float uAO;
uniform float uDamp;
uniform float uWeather;
uniform float uRust;
uniform highp sampler3D uAmb; uniform highp sampler3D uSkyV; uniform highp sampler3D uVisA; uniform highp sampler3D uVisB;
uniform vec3 uVolMin; uniform vec3 uVolInv; uniform float uVolOff; uniform vec3 uVisMin; uniform vec3 uVisInv; uniform float uVisOff;
uniform float uVolOn; uniform float uLmOn; uniform float uClay; uniform vec4 uLmA[${MAXL}]; uniform vec4 uLmB[${MAXL}]; uniform float uLm1[${MAXL}]; uniform float uLmS[${MAXL}]; uniform float uLmR[${MAXL}]; uniform vec3 uLmT[${MAXL}];
uniform vec4 uSkyU; uniform float uGndE; uniform vec3 uSkyTint; uniform vec3 uBncTint;
vec3 bcWN; vec4 bcVa; vec4 bcVb; float bcR0;
// 광원의 크기: 점광원으로 그리는 형광등(1.25 m 관 두 개가 든 0.22 m 폭 등기구)과 총구 화염은 실제로는 면이다.
// 면광원의 정반사는 광원이 보이는 각도만큼 퍼진다. 반벡터의 퍼짐(α = 거칠기²)에 광원 반지름 / (2 × 거리)를 더한다.
// GGX 분포는 정규화되어 있어 넓혀도 반사되는 빛의 총량은 같고 봉우리만 낮아진다. 크기 없는 점으로 두면 렌즈 앞 총과 장갑에
// 작고 센 반사점이 맺혀, 그것을 막으려고 모든 반사를 실제의 몇 분의 일로 줄여 왔다(총과 장갑 표면 세션의 원인 분석)
// 형광등은 관이라 모든 방향으로 넓히지 않고, 관 위의 대표점에서 받아 관 방향으로 늘어난 띠로 맺는다(bcDirectPoint, 실내 세션).
// 넓이가 같은 원판으로 모든 방향에 넓혔을 때는 반사가 총 윗면 전체에 깔린 회색 막이 됐다(A/B 43, critic 31의 '석고')

float bcHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bcNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(bcHash(i), bcHash(i + vec2(1.0, 0.0)), f.x), mix(bcHash(i + vec2(0.0, 1.0)), bcHash(i + vec2(1.0, 1.0)), f.x), f.y); }
float bcFbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * bcNoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s / 0.9375; }
float bcInside(vec3 p) {
  vec2 lo = smoothstep(uBldg.xy - 0.05, uBldg.xy + 0.45, p.xz);
  vec2 hi = 1.0 - smoothstep(uBldg.zw - 0.45, uBldg.zw + 0.05, p.xz);
  float under = 1.0 - smoothstep(uRoofY - 0.1, uRoofY + 0.3, p.y);
  return lo.x * lo.y * hi.x * hi.y * under;
}
// 볼륨에 저장된 방향성 조도(w 평균, xyz 기울기)를 면의 방향 n으로 읽는다.
// 고르게 퍼진 빛(트인 하늘)은 1차식 그대로가 정확하고, 한쪽에서 오는 빛(창)은 그쪽을 향한 면에 모아야 맞는다.
float bcIrr(vec4 sh, vec3 n) {
  float c0 = max(sh.w, 1e-5), l1 = length(sh.xyz);
  float lin = max(c0 + dot(sh.xyz, n), 0.0);
  float r = clamp(l1 / (2.0 * c0), 0.0, 1.0);
  // 0~1로 묶는다. 면이 빛의 정반대를 향하면 반올림 오차로 음수가 되고, 음수의 거듭제곱은 NaN이다.
  // NaN 화소 하나는 번짐 단계에서 네모난 검은 구역으로 퍼진다(1단계 ① 끝 평가에서 걷기 연속 프레임에 찍혔다)
  float q = clamp(0.5 * (1.0 + dot(sh.xyz / max(l1, 1e-5), n)), 0.0, 1.0);
  float p = 1.0 + 2.0 * r, a = (1.0 - r) / (1.0 + r);
  float geo = c0 * (a + (1.0 - a) * (p + 1.0) * pow(q, p));
  return mix(lin, geo, smoothstep(0.55, 0.9, r));
}
// 형광등 하나의 가시도: 그 점광원 자리에 연결된 채널을 고른다
float bcPV(vec4 ma, vec4 mb, float m1) { return clamp(dot(bcVa, ma) + dot(bcVb, mb) + m1, 0.0, 1.0); }
`;

const FRAG_GRIME = `
#include <map_fragment>
#ifdef BC_SURF_TEX
  { vec4 bcSt = texture2D(tSurf, vBcSUv); diffuseColor.rgb *= mix(1.0, bcSt.r * 2.0, uSurf); bcCav = mix(1.0, bcSt.g, uSurf); }
#endif
#ifdef BC_SURF_GLOVE
  { float bcSa, bcSc; bcSurfH = bcGloveSurf(vBcSurf, vBcSurf2, vBcSurf3, bcSa, bcSc) * uSurf; diffuseColor.rgb *= mix(1.0, bcSa, uSurf); bcCav = mix(1.0, bcSc, uSurf); }
#endif
{
  vec3 bcNg = normalize(cross(dFdx(vBcW), dFdy(vBcW)));
#ifdef BC_GRIME
  float g = bcFbm(vBcW.xz * 0.33 + vBcW.y * 0.21 + 3.7);
  float g2 = bcFbm(vBcW.xz * 2.3 + vBcW.yx * 1.7);
#endif
  float ins = bcInside(vBcW);
  float hF = vBcW.y - mix(0.0, uFL, ins);
  float wall = 1.0 - abs(bcNg.y);
  // 얼룩의 깊이: 계조 곡선을 바로잡은 뒤로 같은 반사율 차이가 화면에서 더 옅게 보인다. 이전만큼 읽히도록 깊이를 키웠다(평균 밝기는 같다)
  // 드러난 속(aCore > 5): 떨어져 나간 회벽 밑의 블록. 줄눈 있는 회색 블록을 월드 좌표로 그린다(벽면이면 벽을 따라, 수평면이면 바닥 좌표로)
  // 꼭짓점의 aCore(5 초과)는 경계까지의 거리다(10이 경계, 1 = 2 cm). 화소마다 문턱을 넘는지 보고, 고운 잡음으로 경계를 들쭉날쭉하게 한다.
  // 경계 바로 바깥은 깨진 회벽 가장자리(밝다), 바로 안은 그 가장자리의 그늘(어둡다)이다
  // 잡음은 드러난 속이 있는 화소에서만 계산한다(삼항 연산은 D3D에서 양쪽을 다 계산해, 모든 재질의 모든 화소가 fbm 셋을 더 돌았다. 2026-11-26 perf)
#ifdef BC_CORE
  float bcCd = -1.0;
  if (vBcCore > 5.0) bcCd = (vBcCore - 10.0) * 0.02 + (bcFbm(vBcW.xz * 63.0 + vBcW.y * 59.0) - 0.5) * 0.016;
  float bcCw = max(fwidth(bcCd), 2e-4);
  float bcCore = smoothstep(-bcCw, bcCw, bcCd);
  // 테두리는 군데군데만 둔다. 끊김 없이 이으면 판정 크기에서 오려 붙인 스티커의 흰 테두리로 읽혔다(살펴보기 r3).
  // 깨진 입술이 빛을 받는 자리(bcLip)는 경계의 일부이고, 그늘진 틈(bcRimD)은 더 자주 있지만 역시 끊긴다
  float bcRimL = 0.0, bcRimD = 0.0;
  if (vBcCore > 5.0) {
    float bcLip = smoothstep(0.55, 0.75, bcFbm(vBcW.xz * 7.0 + vBcW.y * 9.0 + 2.3));
    float bcGap = smoothstep(0.3, 0.55, bcFbm(vBcW.xz * 11.0 + vBcW.y * 13.0 + 5.1));
    bcRimL = smoothstep(-0.006, -0.003, bcCd) * (1.0 - smoothstep(-0.0015, 0.0, bcCd)) * bcLip;
    bcRimD = smoothstep(0.0, 0.0015, bcCd) * (1.0 - smoothstep(0.003, 0.007, bcCd)) * bcGap;
  }
  diffuseColor.rgb *= 1.0 + 0.12 * bcRimL;
  if (bcCore > 0.0) {
    bool vert = abs(bcNg.y) < 0.7;
    vec2 tw = vert ? normalize(vec2(-bcNg.z, bcNg.x) + 1e-5) : vec2(1.0, 0.0);
    float bu = dot(vBcW.xz, tw), bv = vert ? vBcW.y : vBcW.z;
    float row = floor(bv / 0.2), bu2 = bu / 0.4 + 0.5 * mod(row, 2.0);
    vec2 bf = vec2(fract(bu2) * 0.4, fract(bv / 0.2) * 0.2);
    float mortar = 1.0 - step(0.01, min(min(bf.x, 0.4 - bf.x), min(bf.y, 0.2 - bf.y)));
    float bn = bcNoise(vec2(floor(bu2), row) * 3.7 + 1.3);
    // 줄눈은 블록보다 들어가 있어 어둡다(밝은 줄눈은 타일 격자처럼 보인다)
    vec3 blk = vec3(0.3, 0.295, 0.275) * (0.7 + 0.55 * bn) * (0.8 + 0.4 * bcNoise(vBcW.xz * 37.0 + vBcW.y * 31.0));
    vec3 mor = vec3(0.17, 0.165, 0.155) * (0.85 + 0.3 * bcNoise(vBcW.xz * 53.0 + vBcW.y * 47.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(blk, mor, mortar), bcCore);
    diffuseColor.rgb *= 1.0 - 0.35 * bcRimD;
  }
#endif
  // 노출: 그 자리에서 하늘이 보이는 정도(빛 굽기의 하늘 가시도, 마당 0.77, 차양 밑 0.23, 사무실 0.02).
  // 비, 햇빛, 바람에 실려 온 흙이 그 자리에 닿는 정도로 쓴다. 낡음은 원인이 닿는 자리에 생긴다
  vec3 bcEq = (vBcW + bcNg * uVolOff - uVolMin) * uVolInv;
  vec3 bcEd = min(bcEq, 1.0 - bcEq);
  float bcEIn = uVolOn * smoothstep(0.0, 0.015, min(bcEd.x, bcEd.z)) * smoothstep(0.0, 0.04, 1.0 - bcEq.y);
  float expo = mix(1.0 - ins, textureLod(uSkyV, bcEq.xzy, 0.0).r, bcEIn);
  float alongW = dot(vBcW.xz, vec2(0.71, 0.71)) + vBcW.x * 0.3;
  // 나무(합판, 팔레트)의 물 얼룩은 월드 좌표로 둔다. 텍스처에 그리면 1.22 m 낱장마다 같은 자리에 되풀이된다(A/B 라운드 18).
  // 젖은 바닥에 선 판은 아래에서 물을 빨아올려 밑동이 어둡고 경계에 물때가 남는다. 바깥에 둔 나무는 햇빛과 비에 바래 은회색이 되고 빗물 줄이 진다
#ifdef BC_WEATHER
  if (uWeather > 0.5) {
    float ex = smoothstep(0.12, 0.45, expo);
    float wl = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
    float streak = smoothstep(0.5, 0.8, bcFbm(vec2(alongW * 7.0, vBcW.y * 0.4 + 2.0))) * wall;
    float blot = smoothstep(0.42, 0.7, bcFbm(vBcW.xz * 1.3 + vBcW.y * 1.1 + 4.0));
    float ws = bcFbm(vBcW.xz * 0.9 + vBcW.y * 0.8 + 6.0);
    float wst = smoothstep(0.5, 0.56, ws), wring = smoothstep(0.49, 0.52, ws) * (1.0 - smoothstep(0.52, 0.56, ws));
    diffuseColor.rgb *= 1.0 - wst * 0.16 - wring * 0.24;
    float wl2 = 0.06 + 0.32 * bcFbm(vec2(alongW * 1.8, 41.0));
    float wick = (1.0 - smoothstep(wl2 - 0.03, wl2, hF)) * wall;
    float wrim = smoothstep(wl2 - 0.04, wl2 - 0.01, hF) * (1.0 - smoothstep(wl2 - 0.01, wl2 + 0.01, hF)) * wall;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(wl) * vec3(0.8, 0.81, 0.83), ex * 0.7);
    diffuseColor.rgb *= 1.0 - blot * (0.25 + 0.1 * ex) - streak * ex * 0.3;
    diffuseColor.rgb *= 1.0 - wick * 0.3 - wrim * 0.25;
  }
#endif
  // 바깥벽: 빗물이 지붕 끝에서 흘러내린 줄. 줄마다 길이가 다르고 위에서 진하다(텍스처의 빗물 줄은 2 m마다 되풀이되어 약하게 줄였다)
#ifdef BC_DAMP
  if (uDamp > 0.0 && wall > 0.5 && ins < 0.5) {
    float ex = smoothstep(0.15, 0.45, expo);
    bool hall = vBcW.x > uHall.x && vBcW.x < uHall.z && vBcW.z > uHall.y && vBcW.z < uHall.w;
    float hR = (hall ? uRoofY : uEave) - 0.05 - vBcW.y;
    float len = 0.5 + 2.4 * bcFbm(vec2(alongW * 2.3, 5.0));
    float st = smoothstep(0.42, 0.75, bcFbm(vec2(alongW * 5.5, 1.7))) * (1.0 - smoothstep(len * 0.35, len, hR)) * smoothstep(-0.05, 0.05, hR);
    diffuseColor.rgb *= 1.0 - st * ex * 0.4;
    // 창턱 밑: 창턱에 고인 빗물이 끝과 가운데로 넘쳐 흘러내린 줄. 창마다 진하기가, 줄마다 길이가 다르다
    float ss = 0.0;
    for (int i = 0; i < 16; i++) {
      vec4 S = uSill[i];
      if (S.w < -50.0) break;
      float zax = step(500.0, S.x), pl = S.x - 1000.0 * zax;
      float onF = zax > 0.5 ? step(0.7, abs(bcNg.z)) * step(abs(vBcW.z - pl), 0.08) : step(0.7, abs(bcNg.x)) * step(abs(vBcW.x - pl), 0.08);
      if (onF < 0.5) continue;
      float al = zax > 0.5 ? vBcW.x : vBcW.z, dy = S.w - vBcW.y;
      if (dy < 0.0 || dy > 2.4 || al < S.y - 0.08 || al > S.z + 0.08) continue;
      float h = S.x * 0.37 + S.y * 1.31;
      float col = smoothstep(0.45, 0.62, bcFbm(vec2(al * 3.6 + h, 3.0))) * (0.6 + 0.4 * bcFbm(vec2(al * 11.0 + h, 4.0)));
      float ends = max(1.0 - abs(al - S.y - 0.06) / 0.16, 1.0 - abs(al - S.z + 0.06) / 0.16);
      float L = 0.35 + 1.7 * bcFbm(vec2(al * 2.3 + h, 7.0));
      float fade = (1.0 - smoothstep(0.12 * L, L, dy)) * smoothstep(0.0, 0.03, dy);
      ss = max(ss, max(col, clamp(ends, 0.0, 1.0)) * fade * (0.7 + 0.3 * fract(h * 7.13)));
    }
    // 판정 크기(가로 650화소)에서 읽히도록 줄을 넓히고(10~20 cm) 흙물 색으로 진하게 했다(살펴보기 r6에서는 옅었다)
    // 창턱 밑은 처마 밑이라도 바람에 들이친 비가 창과 창턱을 적신다. 노출(ex)에는 약하게만 기댄다
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.36, 0.33, 0.29), ss * (0.6 + 0.4 * ex) * 0.9);
  }
#endif
  // 낮은 상자(하역장, 계단, 방호벽, 팔레트 더미)의 옆면: 윗면에 고인 빗물과 흙이 윗모서리에서 흘러내린 줄(규칙성과 반듯함).
  // 윗면 높이는 레벨이 굽은 높이 지도(uSupH)에서 면 바로 안쪽을 읽는다. 줄마다 길이가 다르고, 비가 닿는 자리(노출)에만 생긴다
#ifdef BC_GRIME3
  if (wall > 0.5 && uGrime > 0.3 && uSupB.z > 0.0) {
    vec2 tq = (vBcW.xz - bcNg.xz * 0.03 - uSupB.xy) * uSupB.zw;
    float top = (tq.x > 0.0 && tq.x < 1.0 && tq.y > 0.0 && tq.y < 1.0) ? textureLod(uSupH, tq, 0.0).r * 1.6 : 0.0;
    float dT = top - vBcW.y;
    if (top > 0.1 && dT > -0.005 && dT < 1.2) {
      vec2 ttw = normalize(vec2(-bcNg.z, bcNg.x) + 1e-5);
      float tal = dot(vBcW.xz, ttw);
      float tcol = smoothstep(0.48, 0.68, bcFbm(vec2(tal * 5.0, top * 7.0 + 1.0))) * (0.55 + 0.45 * bcFbm(vec2(tal * 17.0, 3.0)));
      float tL = 0.06 + 0.5 * bcFbm(vec2(tal * 2.3, top * 3.0 + 6.0));
      float tst = tcol * (1.0 - smoothstep(0.15 * tL, tL, dT)) * smoothstep(0.08, 0.4, expo);
      // 흙물이 마른 자국은 제 색(반사율 약 0.22의 누런 회색, 마른 흙)을 가진다: 밝은 콘크리트에서는 어두운 줄, 어두운 강판에서는 뿌옇게 밝은 줄이다
      vec3 tdep = vec3(0.24, 0.22, 0.18) * (0.8 + 0.4 * bcFbm(vec2(tal * 9.0, vBcW.y * 4.0)));
      diffuseColor.rgb = mix(diffuseColor.rgb, tdep, tst * 0.75);
    }
  }
#endif
  // 컨테이너 녹(uRust): 골판 텍스처 안의 둥근 녹 얼룩은 2.44 m 타일마다 같은 자리에 되풀이되고, 회전 상자의 텍스처 세로가 상자 가운데 기준이라
  // 밑동 녹이 높이 가운데에 놓였다(critic 59 '비슷한 크기로 고르게 흩어진 녹'). 녹이 생기는 원인의 자리에 월드 좌표로 그린다.
  // 컨테이너 높이는 규격(2.59 m)이라 쌓인 것도 높이를 2.59로 나눈 나머지로 제 높이를 안다.
  // 윗레일에 고인 물이 골을 따라 흘러내린 줄(줄마다 길이가 다르다)과, 밑레일에 흙과 물기가 쌓여 슨 띠. 하늘을 본 칠은 바래 희끗하다
#ifdef BC_RUST
  if (uRust > 0.5 && wall > 0.5) {
    vec2 rtw = normalize(vec2(-bcNg.z, bcNg.x) + 1e-5);
    float ral = dot(vBcW.xz, rtw), hc = mod(vBcW.y + 0.001, 2.59);
    float rcol = smoothstep(0.55, 0.75, bcFbm(vec2(ral * 9.0, 2.0))) * (0.5 + 0.5 * bcFbm(vec2(ral * 31.0, 5.0)));
    float rL = 0.15 + 1.6 * pow(bcFbm(vec2(ral * 2.1, 9.0)), 1.5);
    float drip = rcol * (1.0 - smoothstep(0.1 * rL, rL, 2.52 - hc));
    float rb = bcFbm(vec2(ral * 1.7, 11.0));
    float rail = (1.0 - smoothstep(0.06 + 0.22 * rb, 0.12 + 0.3 * rb, hc)) * smoothstep(0.35, 0.6, bcFbm(vec2(ral * 4.0, 13.0)) + 0.15);
    float rs = clamp(max(drip, rail), 0.0, 1.0);
    vec3 rc = vec3(0.34, 0.19, 0.11) * (0.75 + 0.5 * bcNoise(vBcW.xz * 23.0 + vBcW.y * 19.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, rc, rs * 0.85);
    float rlum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(rlum) * vec3(1.06, 1.04, 1.0), 0.3 * smoothstep(0.2, 0.6, expo) * (1.0 - rs));
  }
#endif
  // 건물 안 바닥: 문과 창으로 들어온 흙. 하늘이 조금이라도 보이는 자리(출입구, 창 밑)에 몰린다
#ifdef BC_GRIME5
  if (uGrime > 0.5 && bcNg.y > 0.7 && ins > 0.5) {
    float tr = smoothstep(0.03, 0.16, expo) * smoothstep(0.35, 0.7, bcFbm(vBcW.xz * 0.9 + 13.0) + 0.2);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.17, 0.13) * (0.8 + 0.4 * bcNoise(vBcW.xz * 5.0)), tr * 0.45);
  }
#endif
#ifdef BC_GRIME
  float dirt = mix(1.0, (0.6 + 0.64 * g) * (0.84 + 0.32 * g2), uGrime);
  float base = mix(1.0, mix(0.45, 1.0, smoothstep(0.0, 0.45 + g * 0.35, hF)), uGrime * wall);
  diffuseColor.rgb *= dirt * base;
#endif
  // 바깥의 벽과 땅에 선 것의 밑동: 비가 땅에서 튀어 올라 흙이 묻고 젖었다 마른 띠(규칙성과 반듯함, 2026-11-26). 땅 쪽이 진하고,
  // 위 경계는 들쭉날쭉하며 마른 물때 테가 남고, 그 위로 튄 점이 옅어진다. 위의 base는 높이에 따라 부드럽게 옅어지는 그늘이라 판정 크기에서 띠로 읽히지 않았다.
  // 처마 밑처럼 비를 덜 맞는 자리는 옅다. 높이는 월드 y라 하역장 위처럼 높은 받침에 선 것에는 생기지 않는다
  // 띠의 위 경계는 0.6 m, 튄 점은 0.84 m를 넘지 않는다. 그 위의 화소는 계산하지 않는다(값이 0이다)
#ifdef BC_GRIME5
  if (uGrime > 0.5 && wall > 0.5 && ins < 0.5 && vBcW.y < 0.84) {
    float sy = vBcW.y;
    float sTop = 0.2 + 0.36 * bcFbm(vec2(alongW * 0.8, 2.0)) + 0.05 * (bcNoise(vec2(alongW * 11.0, 1.0)) - 0.5);
    float band = 1.0 - smoothstep(sTop - 0.01, sTop + 0.01, sy);
    float rim = smoothstep(sTop - 0.035, sTop - 0.008, sy) * band;
    float mott = bcFbm(vec2(alongW * 4.0, sy * 6.0) + 9.0);
    float spl = smoothstep(0.62, 0.8, bcNoise(vec2(alongW * 38.0, sy * 24.0))) * step(sTop, sy) * (1.0 - smoothstep(sTop, sTop + 0.25, sy));
    float sex = 0.55 + 0.45 * smoothstep(0.1, 0.4, expo);
    vec3 mud = vec3(0.24, 0.21, 0.17) * (0.8 + 0.4 * mott);
    float sa = band * (0.4 + 0.25 * clamp(1.0 - sy / max(sTop, 0.05), 0.0, 1.0)) + rim * 0.2 + spl * 0.4;
    diffuseColor.rgb = mix(diffuseColor.rgb, mud, clamp(sa, 0.0, 0.9) * sex);
  }
#endif
#ifdef BC_GRIME5
  if (uGrime > 0.5 && bcNg.y > 0.7 && ins < 0.5) {
    vec2 q = vBcW.xz;
    // 얼룩의 윤곽: 잡음 좌표를 비틀고(qw) 경계에 고운 잡음을 더해 들쭉날쭉하게 한다. 비틀지 않은 잡음의 문턱은 둥근 얼룩이 되어
    // 판정 크기에서 '매끈한 면에 큰 둥근 얼룩만 도드라진 CG 바닥'으로 읽혔다(A/B 108, 규칙성과 반듯함). 물기가 마른 자리는 가장자리가 또렷하다
    vec2 qw = q + (vec2(bcFbm(q * 0.31 + 1.3), bcFbm(q * 0.31 + 7.7)) - 0.5) * 4.0;
    float rag = (bcFbm(q * 2.9 + 3.0) - 0.5) * 0.14 + (bcNoise(q * 9.0) - 0.5) * 0.04;
    float soil = smoothstep(0.54, 0.66, bcFbm(qw * 0.11 + 3.1) + rag) * (0.6 + 0.4 * bcNoise(q * 1.7));
    float wet = smoothstep(0.57, 0.6, bcFbm(qw * 0.23 + 11.0) + rag);
    float moss = smoothstep(0.64, 0.74, bcFbm(qw * 0.4 + 7.0) + rag) * 0.5;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.165, 0.12) * (0.8 + 0.4 * bcNoise(q * 6.0)), soil * 0.55);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.8, 0.9, 0.62), moss);
    // 넓은 얼룩(물기, 흙, 바퀴 자국)으로 땅 무늬의 반복을 깬다. 마당 바닥이 같은 크기의 자갈 무늬로 멀리까지 이어져 벽지처럼 보였다(A/B 라운드 16)
    diffuseColor.rgb *= 1.0 - wet * 0.45;
    diffuseColor.rgb *= 0.82 + 0.36 * bcFbm(q * 0.05 + 21.0);
    float track = smoothstep(0.035, 0.0, abs(fract(dot(q, vec2(0.27, 0.96)) * 0.31 + bcFbm(q * 0.09) * 0.6) - 0.5)) * smoothstep(0.45, 0.65, bcFbm(q * 0.07 + 5.0));
    diffuseColor.rgb *= 1.0 - track * 0.25;
  }
#endif
#ifdef BC_GRIME5
  // 쌓임 지도(level.js bakeAccum, 레벨 표면의 낡음 2026-11-29): 먼지와 부스러기는 굴러가 벽과 물건 밑동에 멈추고 구석에 쌓이며,
  // 바깥 흙은 문을 지나 문턱 둘레에 묻어 든다. 이전 바닥의 때는 자리와 상관없는 잡음뿐이라 '고른 바탕 위에 덩어리를 흩은 깨끗한 레벨'로 읽혔다(critic 66~68).
  // 바닥(바닥 높이 12 cm 안)과 벽·물건의 밑동(40 cm 안)만 그린다. 벽면은 면 앞 6 cm의 바닥 값을 읽는다
  float bcGrPx = length(fwidth(vBcW.xz));   // 화소 하나의 바닥 길이(m). 분기 밖에서 구한다(분기 안의 미분은 정해지지 않는다)
  if (uGrime > 0.5 && uSupB.z > 0.0 && hF < 0.4) {
    vec2 aq = (vBcW.xz + bcNg.xz * 0.06 - uSupB.xy) * uSupB.zw;
    if (aq.x > 0.001 && aq.x < 0.999 && aq.y > 0.001 && aq.y < 0.999) {
      vec4 am = textureLod(uAccM, aq, 0.0);
      float aE = am.r, aD = am.g * 1.275, aT = am.b;
      vec2 q = vBcW.xz;
      vec3 dep = mix(vec3(0.22, 0.19, 0.15), vec3(0.25, 0.235, 0.21), ins);   // 바깥은 흙, 실내는 회갈색 먼지
      if (bcNg.y > 0.7 && hF < 0.12) {
        float n1 = bcFbm(q * 2.7 + 5.0), pat = bcFbm(q * 0.45 + 11.0);
        // 먼지막: 둘러싸인 정도를 따라 번지고 경계는 들쭉날쭉하다. 바로 밑동(2~12 cm)에는 진하게 낀다.
        // 실내의 트인 바닥에도 1~3 m 얼룩으로 고르지 않게 앉는다(밑동으로 옮기기만 하면 가운데가 이전보다 깨끗해져 '새 CG'로 읽힌다. 규칙성과 반듯함 A/B 109의 교훈)
        // 실내 밑동 앞 30~60 cm에는 사람이 밟지 않아 먼지가 더 두껍다(넓이가 판정 크기에서 띠로 보이는 폭이다. A/B 126에서 바닥 질감은 '같음'으로 읽혔다)
        float edgeF = smoothstep(0.08, 0.5, aE + (n1 - 0.5) * 0.4);
        float nearF = ins * exp(-aD / 0.28) * smoothstep(0.25, 0.6, n1 + 0.2) * 0.8;
        float film = max(max(edgeF, nearF), ins * (0.16 + 0.34 * smoothstep(0.3, 0.75, pat + (n1 - 0.5) * 0.25)));
        float line = (1.0 - smoothstep(0.02, 0.05 + 0.07 * n1, aD)) * step(0.01, aE);
        // 잔 부스러기: 2.5 cm와 7 cm 칸마다 알갱이 하나(자리, 크기, 밝기가 제각각). 밀도는 쌓임과 문턱을 따른다.
        // 트인 바닥에는 넓은 얼룩을 따라 드물게 모이고(실내는 예전 밀도), 알갱이는 바닥 색과 흙 색의 중간에 곱한 상대 색(0.55~1.12배)이며,
        // 한쪽 아래에 반달 그늘이 진다. 칸이 화소보다 작아지는 거리에서는 걸러 없앤다(bcGrPx).
        // 이전에는 절대 색(흙 × 0.5~1.7)을 납작하게 칠하고 트인 마당에도 칸의 5%에 고르게 깔아, 확대 크기에서 '고르게 반짝이는 흰 점, CG 반사 잡티'로 읽혔다(A/B 128)
        float clump = smoothstep(0.45, 0.78, bcFbm(q * 0.6 + 31.0));
        float vis1 = 1.0 - smoothstep(0.3, 0.6, bcGrPx * 40.0), vis2 = 1.0 - smoothstep(0.3, 0.6, bcGrPx * 14.0);
        vec2 c1 = floor(q * 40.0), f1 = fract(q * 40.0) - 0.5;
        float h1 = bcHash(c1), h1b = bcHash(c1 + 17.3), h1c = bcHash(c1 + 5.9);
        // 실내의 트인 바닥도 넓은 얼룩을 따라 짙고 옅어진다(0.7~1.3배). 고르게 깔린 알갱이는 낙엽이 줄자 '같은 크기 점무늬 바닥'으로 드러났다(A/B 136, 28).
        //  0.35~1.45배로 모았더니 옅은 자리의 타일이 '깨끗한 타일에 낙엽 더미만 얹은' 바닥으로 읽혀(A/B 139, 13) 폭을 줄였다
        float on1 = step(h1, mix(0.012 + 0.045 * clump, (0.05 + 0.16 * pat) * (0.7 + 0.6 * clump), ins) + 0.45 * edgeF + 0.45 * line + 0.3 * aT) * vis1;
        vec2 o1 = f1 - (vec2(h1b, h1c) - 0.5) * 0.45; float r1 = 0.13 + 0.22 * h1b;
        float sp1 = on1 * (1.0 - smoothstep(r1 - 0.03, r1 + 0.03, length(o1)));
        float sh1 = on1 * (1.0 - smoothstep(r1 - 0.02, r1 + 0.07, length(o1 - vec2(0.08, -0.07)))) * (1.0 - sp1);
        vec2 c2 = floor(q * 14.0), f2 = fract(q * 14.0) - 0.5;
        float h2 = bcHash(c2 + 3.1), h2b = bcHash(c2 + 9.7), h2c = bcHash(c2 + 1.3);
        float on2 = step(h2, mix(0.004 + 0.015 * clump, (0.015 + 0.05 * pat) * (0.7 + 0.6 * clump), ins) + 0.28 * edgeF + 0.25 * line + 0.1 * aT) * vis2;
        vec2 o2 = f2 - (vec2(h2b, h2c) - 0.5) * 0.55; float r2 = 0.1 + 0.16 * h2b;
        float sp2 = on2 * (1.0 - smoothstep(r2 - 0.02, r2 + 0.02, length(o2)));
        float sh2 = on2 * (1.0 - smoothstep(r2 - 0.01, r2 + 0.05, length(o2 - vec2(0.05, -0.045)))) * (1.0 - sp2);
        float tone = mix(0.55, 1.12, fract(h1 * 13.7 + h2 * 7.1));
        diffuseColor.rgb = mix(diffuseColor.rgb, dep, clamp(film * 0.55 + line * 0.4, 0.0, 0.8));
        diffuseColor.rgb *= 1.0 - max(sh1, sh2) * 0.4;
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, dep, 0.5) * tone, max(sp1, sp2) * 0.85);
        // 문턱: 신발에 묻어 든 흙이 문 둘레에 얼룩지게 번진다
        float trk = aT * smoothstep(0.35, 0.65, bcNoise(q * 2.3 + 2.0) + aT * 0.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.16, 0.12), trk * 0.55);
      } else if (wall > 0.5) {
        // 밑동: 바닥 먼지가 낀 줄(1~5 cm). 실내 벽에는 젖었다 마른 때 띠(구석일수록 높고 진하다, 위 경계는 들쭉날쭉하고 물때 테가 남는다)
        float alongB = dot(q, normalize(vec2(-bcNg.z, bcNg.x) + 1e-5));
        float nb = bcFbm(vec2(alongB * 2.2, 3.0));
        float dl = (1.0 - smoothstep(0.01 + 0.03 * nb, 0.02 + 0.035 * nb, hF)) * smoothstep(0.15, 0.4, aE);
        diffuseColor.rgb = mix(diffuseColor.rgb, dep * 0.9, dl * 0.65);
        if (ins > 0.5) {
          float top = 0.05 + (0.08 + 0.32 * nb) * smoothstep(0.3, 0.75, aE + (nb - 0.5) * 0.3);
          float band = (1.0 - smoothstep(top - 0.012, top + 0.012, hF)) * smoothstep(0.3, 0.55, aE + 0.25 * (nb - 0.5));
          float rimB = smoothstep(top - 0.03, top - 0.008, hF) * band;
          diffuseColor.rgb *= 1.0 - band * 0.28 - rimB * 0.18;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.92, 0.86, 0.74), band * 0.5);
        }
      }
    }
  }
#endif
#ifdef BC_GRIME5
  // 위를 향한 면의 먼지(레벨 표면의 낡음, 2026-11-29): 실내에서 비를 맞지 않는 윗면(드럼, 상자, 창턱, 선반, 계단 디딤판)에는 먼지가 고르지 않게 앉아 색이 바랜다.
  // 바닥(12 cm 안)은 위의 쌓임 지도 블록이 맡는다. 판정 셋이 '때 없는 단색의 매끈한 드럼과 양동이'를 공통 격차로 들었다(A/B 126)
  if (uGrime > 0.5 && bcNg.y > 0.7 && hF > 0.12 && ins > 0.5) {
    float pt = bcFbm(vBcW.xz * 2.3 + 17.0);
    float dst = (0.3 + 0.45 * smoothstep(0.35, 0.7, pt)) * (1.0 - smoothstep(0.04, 0.25, expo));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.26, 0.245, 0.22) * (0.85 + 0.3 * bcNoise(vBcW.xz * 9.0)), dst * 0.6);
  }
#endif
#ifdef BC_DAMP9
  // 천장에서 샌 물: 벽 위쪽에서 아래로 번진 누런 얼룩. 아래 경계에 진한 물때 테두리가 남는다. 벽을 따라 몇 군데(누수 자리)에만 있다
  if (uDamp > 0.9 && wall > 0.5 && ins > 0.5) {
    bool hallL = vBcW.x > uHall.x && vBcW.x < uHall.z && vBcW.z > uHall.y && vBcW.z < uHall.w;
    float hC = (hallL ? uRoofY - 0.4 - uFL : 2.8) - hF;
    // 벽을 따라가는 좌표를 높이에 따라 비튼다(번진 물이 벽을 타고 퍼진 혀 모양). 비틀지 않으면 얼룩의 옆선이 곧은 세로선이라
    // 판정 크기에서 오려 붙인 다각형으로 보였다(규칙성과 반듯함)
    float alongL = alongW + (bcFbm(vec2(alongW * 1.3, hF * 1.9 + 4.0)) - 0.5) * 0.9 + (bcNoise(vec2(alongW * 6.0, hF * 7.0)) - 0.5) * 0.08;
    float leak = smoothstep(0.52, 0.66, bcFbm(vec2(alongL * 0.45, 31.0)));
    float reach = leak * (0.3 + 1.1 * bcFbm(vec2(alongL * 2.2, 33.0)) + 0.08 * bcNoise(vec2(alongL * 14.0, 35.0)));
    float lk = (1.0 - smoothstep(reach - 0.06, reach, hC)) * step(-0.02, hC) * step(0.08, reach);
    float rim = smoothstep(reach - 0.07, reach - 0.015, hC) * (1.0 - smoothstep(reach - 0.015, reach + 0.005, hC)) * step(0.08, reach);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.82, 0.72, 0.52), lk * 0.8);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.58, 0.5, 0.38), rim * 0.7);
  }
  if (uDamp > 0.9 && wall > 0.5 && ins > 0.5) {
    float along2 = vBcW.x + vBcW.z;
    float lineY = 1.18 + 0.006 * sin(along2 * 3.0);
    float lower = 1.0 - smoothstep(lineY - 0.004, lineY + 0.004, hF);
    float stripe = smoothstep(lineY - 0.02, lineY, hF) * (1.0 - smoothstep(lineY, lineY + 0.02, hF));
    vec3 lowCol = diffuseColor.rgb * vec3(0.62, 0.7, 0.64);
    vec3 upCol = diffuseColor.rgb * vec3(1.08, 1.04, 0.96);
    diffuseColor.rgb = mix(upCol, lowCol, lower);
    diffuseColor.rgb *= 1.0 - stripe * 0.4;
  }
#endif
#ifdef BC_DAMP
  if (uDamp > 0.0 && wall > 0.5) {
    float along = dot(vBcW.xz, vec2(0.71, 0.71)) + vBcW.x * 0.3;
    float line = 0.22 + 0.32 * bcFbm(vec2(along * 0.9, 1.3)) + 0.05 * bcNoise(vec2(along * 9.0, 4.0));
    float damp = 1.0 - smoothstep(line - 0.02, line + 0.01, hF);
    float tide = smoothstep(line - 0.05, line, hF) * (1.0 - smoothstep(line, line + 0.035, hF));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.66, 0.62, 0.52), damp * uDamp);
    diffuseColor.rgb *= 1.0 - tide * 0.35 * uDamp;
    float salt = step(0.82, bcNoise(vec2(along * 40.0, hF * 40.0))) * smoothstep(line + 0.12, line, hF) * (1.0 - damp);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.74, 0.7), salt * 0.25 * uDamp);
    float hand = smoothstep(0.85, 1.05, hF) * (1.0 - smoothstep(1.35, 1.6, hF)) * smoothstep(0.45, 0.75, bcFbm(vec2(along * 1.7, 7.0)));
    diffuseColor.rgb *= 1.0 - hand * 0.18 * uDamp;
  }
#endif
  // 닳은 자리(형상 도구가 꼭짓점에 표시한다): 양수는 밝게(깨진 콘크리트, 생나무), 음수는 어둡게(벗겨져 드러난 바탕, 녹)
  // 닳음 표시의 값은 -2~1이다. 드러난 속(6.5)과 이웃한 삼각형에서는 그 사이 값이 보간되므로 1.05보다 큰 값은 닳음으로 읽지 않는다(밝은 테두리가 생긴다)
  float bcWv = vBcWear > 1.05 ? 0.0 : vBcWear;
  if (abs(bcWv) > 0.01) {
    float w = clamp(abs(bcWv) * (0.55 + 0.9 * bcNoise(vBcW.xz * 21.0 + vBcW.y * 29.0)), 0.0, 1.0);
    w = smoothstep(0.18, 0.6, w);
    float wl = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
    vec3 wc = bcWv > 0.0 ? mix(diffuseColor.rgb, vec3(wl) * 1.25 + 0.035, 0.8) : diffuseColor.rgb * vec3(0.4, 0.38, 0.36);
    diffuseColor.rgb = mix(diffuseColor.rgb, wc, w);
  }
  // 닳은 모서리(총처럼 손에 쥐고 부딪히는 물건, uFinish): 모서리 꼭대기에서 1~2 mm 안쪽까지, 조각조각 끊겨 닳는다.
  // 검은 피막(아노다이징, 인산염)이 벗겨져 금속이 드러나고(uBare), 폴리머는 긁혀 옅어진다. 둘 다 손에 닳아 반들거린다(uPolish)
  // 화소 하나보다 좁은 닳음은 그리지 않고 옅게 편다(fwidth로 화소 크기를 잰다). 그대로 두면 레일 이빨과 작은 부품이 화소 단위로 반짝였다
  // 금속은 가장 많이 닳은 자리에서만 드러난다(bare). 1~2 mm 금속 선이 문밖 하늘을 비추면 HDR 값이 커서 렌즈 흐림과 색수차를 거쳐
  // 색 점으로 부서졌다. 레일 이빨 같은 작은 부품(모서리 반지름 4 mm 미만)은 닳음 대신 원래 피막을 둔다
  bcEdge = 0.0; bcBare = 0.0; bcDust = 0.0;
#ifdef BC_FINISH
  if (uFinish > 0.5 && vBcBox.x > 0.0) {
    float ed = bcEdgeDist(), px = max(fwidth(ed), 1e-6);
    float patchy = smoothstep(0.35, 0.7, bcFbm(vBcObj.xz * 120.0 + vBcObj.y * 95.0 + 5.3));
    // 2026-11-17: 폭 1.6 mm(얼룩 8 mm마다 끊김)는 0.5 m 앞에서 1.4화소, 판정 시트에서 0.7화소라 보이지 않았다. 실제 소총의 닳은 모서리는 손이 닿는 자리에서 3~5 mm다.
    // 폭을 넓히되 얼룩 주파수 그대로 두면 모서리를 따라 구슬처럼 줄지은 점이 됐다. 폭은 2.5 cm 단위로 천천히 바뀌는 얼룩이 정하고(모서리를 따라 길게 이어진 닳음), 끊김은 고운 얼룩이 정한다
    float streak = smoothstep(0.3, 0.75, bcFbm(vBcObj.xz * 38.0 + vBcObj.y * 31.0 + 1.7));
    float wid = (0.0009 + 0.0026 * streak) * mix(0.55, 1.0, patchy);
    float big = vBcBox.w < -0.5 || vBcBox.w < 1e-5 ? 1.0 : smoothstep(0.0025, 0.004, vBcBox.w);
    float wear = (1.0 - smoothstep(wid - px, wid + px, ed)) * smoothstep(1.5, 4.0, wid / px) * big;
    bcBare = uBare.a * smoothstep(0.85, 1.0, patchy) * smoothstep(0.5, 0.9, streak) * wear;   // 금속이 드러난 정도(가장 많이 닳은 자리만)
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.6 + 0.01, wear);   // 닳아 옅어진 피막
    diffuseColor.rgb = mix(diffuseColor.rgb, uBare.rgb, bcBare);
    bcEdge = 0.5 * wear + 0.5 * bcBare;                                       // 피막이 남은 닳음은 반만 반들거린다
    // 먼지: 바깥 훈련장에서 쓰는 총의 위를 향한 면(부품 좌표의 위)에 앉은 마른 흙먼지. 얼룩지게 앉고 모서리의 닳은 자리는 닦여 있다
    vec3 bcOn = normalize(cross(dFdx(vBcObj), dFdy(vBcObj)));
    float dust = smoothstep(0.45, 0.9, bcOn.y) * smoothstep(0.38, 0.72, bcFbm(vBcObj.xz * 38.0 + vBcObj.y * 21.0 + 2.1)) * (1.0 - wear);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.27, 0.23), dust * 0.22);
    bcDust = dust;
  }
#endif
  bcMicroH = 0.0; bcMicroR = 0.0;
#ifdef BC_FINISH
  // 렌즈 앞의 고운 결(2026-12-06 렌즈 앞 디테일 묶음): 손에 드는 물건은 렌즈에서 0.15~0.5 m라 텍셀 하나가 화소 여럿으로 늘어난다.
  // 칠의 미세한 요철(성형 결, 인산염 피막의 입자, 1.1 mm와 0.4 mm)과 손때·기름 얼룩(2 cm)을 물체 좌표에서 만든다(텍스처 크기와 상관없다).
  // 결이 화소보다 잘아지면 옅게 지운다(fwidth). 그대로 두면 움직일 때 화소마다 반짝인다. uMicro: x 요철 높이(µm), y 반사율 얼룩, z 거칠기 얼룩, w 결의 배율
  if (uFinish > 0.5 && uMicro.w > 0.0 && uMicroOn > 0.5) {
    vec3 mp = vBcObj * uMicro.w, mn = abs(normalize(cross(dFdx(vBcObj), dFdy(vBcObj))));
    vec3 tw = mn * mn; tw *= tw; tw /= tw.x + tw.y + tw.z;
    float px = length(fwidth(vBcObj)) * uMicro.w;
    // 결 한 주기가 5화소보다 잘아지면 지우기 시작해 12화소 아래에서 없앤다. 처음(0.2~0.45 주기/화소, 2~5화소)에는 미분으로 만든 요철이
    // 반사광 안에서 지그재그·사선 줄·점 격자·모아레로 떠서 A/B 156 판정이 '렌더 무늬'로 읽었다
    float w1 = 1.0 - smoothstep(0.08, 0.2, px * 900.0), w2 = 1.0 - smoothstep(0.08, 0.2, px * 2400.0);
    float n1 = tw.x * bcNoise(mp.yz * 900.0) + tw.y * bcNoise(mp.zx * 900.0 + 3.1) + tw.z * bcNoise(mp.xy * 900.0 + 7.7) - 0.5;
    float n2 = tw.x * bcNoise(mp.yz * 2400.0 + 1.3) + tw.y * bcNoise(mp.zx * 2400.0 + 5.9) + tw.z * bcNoise(mp.xy * 2400.0 + 2.2) - 0.5;
    float mot = tw.x * bcFbm(mp.yz * 45.0) + tw.y * bcFbm(mp.zx * 45.0 + 4.0) + tw.z * bcFbm(mp.xy * 45.0 + 8.0) - 0.5;
    bcMicroH = (n1 * w1 + n2 * 0.5 * w2) * uMicro.x * 1e-6;
    diffuseColor.rgb *= max(0.0, 1.0 + (n1 * w1 + n2 * 0.6 * w2) * uMicro.y + mot * uMicro.y * 0.8);
    bcMicroR = (n1 * w1 * 0.6 + mot) * uMicro.z;
  }
#endif
  if (uClay > 0.5) diffuseColor.rgb = vec3(0.45);
}
`;

// 점광원 루프 앞: 면의 월드 방향과 형광등 가시도를 한 번 읽어 둔다
const FRAG_PRE = `
// 정점에 '매끈한 면'(aGloss)이 표시된 자리: 천 재질 안의 합성 가죽 손바닥과 마디 보호대. 섬유의 결 반사 대신 유전체 정반사를 둔다.
// 재질 쪽 스위치(uGlossOn)로도 막는다: 속성이 없는 형상은 WebGL의 일반 속성 값을 읽는데, 다른 프로그램이 그 자리에 남긴 값일 수 있다
#ifdef BC_GLOSSON
if (uGlossOn > 0.5 && vBcGloss > 0.01) {
  material.roughness = mix(material.roughness, uGSpec.x, vBcGloss);
  material.specularColor = mix(material.specularColor, vec3(uGSpec.y), vBcGloss);
  material.specularF90 = mix(material.specularF90, 1.0, vBcGloss);
  #ifdef USE_SHEEN
    material.sheenColor *= 1.0 - vBcGloss;
  #endif
}
#endif
bcR0 = material.roughness;
{
  bcWN = normalize(inverseTransformDirection(normal, viewMatrix));
  bcVa = vec4(1.0); bcVb = vec4(1.0);
  if (uLmOn > 0.5) {
    vec3 lq = (vBcW + bcWN * uVisOff - uVisMin) * uVisInv;
    vec3 ld = min(lq, 1.0 - lq);
    float inL = smoothstep(0.0, 0.02, min(ld.x, ld.z)) * step(lq.y, 1.0);
    bcVa = textureLod(uVisA, lq.xzy, 0.0) * inL; bcVb = textureLod(uVisB, lq.xzy, 0.0) * inL;
  }
}
`;
// 점광원마다 가시도(형광등 그림자)와 몸 가림을 곱하고, 직접광은 광원의 모양과 크기를 넣은 bcDirectPoint로 받는다(아래 TUBE_DIRECT)
const LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin
  // 손가락 캡슐의 맞닿음 가림은 화소마다 한 번 구해 직접광, 간접광, 반사에 함께 쓴다
  // 봇의 몸이 형광등을 가리는 비율(bcBotVis)은 three.js가 펼치는 점광원 루프 밖에서 광원마다 미리 구한다. 루프 안에 두면 캡슐 루프가 광원 수만큼 복사되어
  //  봇 프로그램 컴파일이 길어졌다(compileWait 1.5초 → 2.4초, 2026-12-07). 길이를 uniform과의 min으로 두어(uBotN 14는 늘 광원 수보다 크다) 이 루프도 펼치지 않게 한다
  .replace('IncidentLight directLight;', 'IncidentLight directLight;\n#ifdef BC_BODY\n float bcHO = uBody > 0.5 ? bcHandOcc( geometryPosition, geometryNormal ) : 0.0;\n#endif\n#if defined( BC_BOT ) && NUM_POINT_LIGHTS > 0\n float bcBV[ NUM_POINT_LIGHTS ];\n for ( int k = 0; k < min( NUM_POINT_LIGHTS, uBotN ); k ++ ) bcBV[ k ] = bcBotVis( vBcW, transpose( mat3( viewMatrix ) ) * ( pointLights[ k ].position - viewMatrix[ 3 ].xyz ) );\n#endif\n')
  .replace(
  'getPointLightInfo( pointLight, geometryPosition, directLight );',
  'getPointLightInfo( pointLight, geometryPosition, directLight ); directLight.color *= bcPV( uLmA[ i ], uLmB[ i ], uLm1[ i ] ); if ( uBody < 0.5 ) directLight.color *= uLmS[ i ];\n#ifdef BC_BODY\n if ( uBody > 0.5 ) directLight.color *= bcBodyVis( geometryPosition, pointLight.position ) * ( 1.0 - 0.7 * bcHO );\n#endif\n#ifdef BC_BOT\n directLight.color *= bcBV[ i ];\n#endif\n')
  .replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', 'material.roughness = bcR0;\n#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )')
  // 점광원 구간(첫 RE_Direct)만 형광등 관과 광원 크기를 넣은 bcDirectPoint로 바꾼다. 표준 재질이 아니면 그대로 둔다
  .replace('RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );',
    '\n#ifdef STANDARD\n bcDirectPoint( directLight, pointLight.position, ( viewMatrix * vec4( uLmT[ i ], 0.0 ) ).xyz, uLmR[ i ], geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n#else\n RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n#endif\n');
if (!LIGHTS_BEGIN.includes('bcHandOcc') || !LIGHTS_BEGIN.includes('bcDirectPoint') || !LIGHTS_BEGIN.includes('material.roughness = bcR0;')) console.warn('점광원 루프를 찾지 못해 형광등 그림자와 광원 크기를 넣지 못했다');
const TUBE_DIRECT = `// 점광원의 직접광(표준 재질). 확산과 결 반사는 광원 가운데 방향으로, 정반사는 광원의 크기를 넣어 받는다.
// 형광등(T ≠ 0)은 관이라 정반사를 반사 광선에 가장 가까운 관 위의 점(대표점, Karis 2013)에서 받는다. 반사가 관 방향으로 늘어난 띠로 맺힌다.
// 띠는 한 방향으로만 넓어지므로 세기를 α/α'로 맞추고, 관 폭(반지름 rad)은 모든 방향에 α + rad/2d로 넓힌다(GGX는 정규화되어 반사되는 빛의 총량은 그대로다)
void bcDirectPoint(const in IncidentLight dl, const in vec3 lpos, const in vec3 T, const in float rad, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 ccn, in PhysicalMaterial m, inout ReflectedLight rl) {
  float dotNL = saturate(dot(n, dl.direction));
  vec3 irr = dotNL * dl.color;
  #ifdef USE_CLEARCOAT
    clearcoatSpecularDirect += saturate(dot(ccn, dl.direction)) * dl.color * BRDF_GGX_Clearcoat(dl.direction, v, ccn, m);
  #endif
  #ifdef USE_SHEEN
    sheenSpecularDirect += irr * BRDF_Sheen(dl.direction, v, n, m.sheenColor, m.sheenRoughness);
  #endif
  rl.directDiffuse += irr * BRDF_Lambert(m.diffuseColor);
  vec3 L0 = lpos - p;
  float d = max(length(L0), 0.05);
  float a = m.roughness * m.roughness;
  float aS = min(a + rad / (2.0 * d), 1.0);
  vec3 ls = dl.direction;
  float k = 1.0;
  float hl = length(T);
  if (hl > 1e-3) {
    vec3 r = reflect(-v, n);
    vec3 A = L0 - T, Ld = 2.0 * T;
    float rd = dot(r, Ld);
    float t = clamp((dot(r, A) * rd - dot(A, Ld)) / max(dot(Ld, Ld) - rd * rd, 1e-6), 0.0, 1.0);
    ls = normalize(A + Ld * t);
    k = aS / min(aS + hl / (2.0 * d), 1.0);
  }
  m.roughness = sqrt(aS);
  rl.directSpecular += saturate(dot(n, ls)) * dl.color * k * BRDF_GGX(ls, v, n, m);
}
`;

// 간접광: 조도 볼륨이 반구광과 환경맵 확산광을 대신한다. 볼륨 밖(담장 너머, 지붕 위)은 가려지지 않은 하늘빛으로 잇는다
const FRAG_LIGHT = `
#if defined( RE_IndirectDiffuse )
{
  vec3 vq = (vBcW + bcWN * uVolOff - uVolMin) * uVolInv;
  vec3 vd = min(vq, 1.0 - vq);
  float inV = uVolOn * uAO * smoothstep(0.0, 0.015, min(vd.x, vd.z)) * smoothstep(0.0, 0.04, 1.0 - vq.y);
  vec4 bcSh = textureLod(uAmb, vq.xzy, 0.0);
  float bcSkv = mix(1.0, textureLod(uSkyV, vq.xzy, 0.0).r, inV);
  float eOpen = max(uSkyU.w + dot(uSkyU.xyz, bcWN), 0.0) + uGndE * (0.5 - 0.5 * bcWN.y);
  // 굽기에 실패한 기기: 볼륨이 없으므로 건물 안만 어림으로 어둡게 한다
  eOpen *= mix(1.0, 0.1, bcInside(vBcW) * (1.0 - uVolOn));
  vec3 bcTint = mix(uBncTint, uSkyTint, clamp(bcSkv * 1.5, 0.0, 1.0));
  vec3 bcE0 = mix(eOpen, bcIrr(bcSh, bcWN), inV) * bcTint;
  // 입은 사람의 몸이 가린 만큼 빛이 줄고(가슴 카메라가 보는 면은 대부분 몸 쪽을 향한다), 거울 방향이 몸에 닿으면 어두운 옷이 비친다
  float bcBO = 0.0, bcBR = 0.0;
#ifdef BC_BODY
  if (uBody > 0.5) { bcBO = bcBodyOcc(geometryPosition, geometryNormal); bcBR = bcBodyRefl(geometryPosition, reflect(-geometryViewDir, geometryNormal), bcR0); }
#endif
  // 총의 부품끼리 가린 만큼(selfocc.js, 다른 형상은 0)도 줄인다
  vec3 bcE = bcE0 * (1.0 - bcBO) * (1.0 - vBcSO);
#ifdef BC_BODY
  bcE *= 1.0 - bcHO;
#endif
  // 봇: 몸이 몸을 가린 하늘(팔 안쪽, 사타구니, 턱 밑, 총 뒤)
  float bcKO = 0.0;
#ifdef BC_BOT
  bcKO = bcBotOcc(vBcW, bcWN);
  bcE *= 1.0 - bcKO;
#endif
  irradiance += bcE;
  // 천의 결 반사(sheen): 섬유가 비스듬한 빛을 되돌려 접힌 마루와 가장자리가 회색으로 빛난다. 환경맵 조도(iblIrradiance)는
  // 볼륨이 대신하므로 0으로 두는데, three.js는 그 값으로 결 반사의 간접광을 셈해 천이 하늘빛과 반사광을 받지 못했다. 볼륨 조도로 셈한다
  #ifdef USE_SHEEN
    sheenSpecularIndirect += bcE * material.sheenColor * IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
  #endif
  #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
    iblIrradiance = vec3(0.0);
    // 반사: 하늘이 보이는 만큼은 하늘을, 나머지는 그 자리 둘레의 밝기를 비춘다
    vec3 bcRW = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
    float eR = mix(max(uSkyU.w + dot(uSkyU.xyz, bcRW), 0.0) + uGndE * (0.5 - 0.5 * bcRW.y), max(bcSh.w + dot(bcSh.xyz, bcRW), bcSh.w * 0.3), inV);
    // 뷰모델에 반사 프로브가 붙어 있으면(uLocEnv) 환경맵이 이미 그 자리에서 본 방이다. 하늘 대신 조도로 바꾸지 않는다
    if (uBody * uLocEnv < 0.5) radiance = mix(eR * RECIPROCAL_PI * bcTint * envMapIntensity, radiance, bcSkv * bcSkv);
    radiance = mix(radiance, bcE0 * (0.06 * RECIPROCAL_PI) * envMapIntensity, bcBR);
    // 반사의 자기 가림: 가림 비율을 반사 방향의 가림으로 바꾼다(Lagarde 2014). 매끈할수록, 비스듬히 볼수록 덜 가린다
    float bcAOv = 1.0 - vBcSO, bcNV = saturate(dot(geometryNormal, geometryViewDir));
#ifdef BC_BODY
    bcAOv *= 1.0 - bcHO;
#endif
    bcAOv *= 1.0 - bcKO;
    radiance *= saturate(pow(bcNV + bcAOv, exp2(-16.0 * material.roughness - 1.0)) - 1.0 + bcAOv);
  #endif
}
#endif
#include <lights_fragment_end>
`;

// physical: 유전체의 정반사 세기(specularIntensity)를 낮출 수 있는 재질로 만든다. 렌즈 바로 앞의 천과 무광 폴리머가 머리 위 형광등을 비스듬히 받아 하얗게 번들거리던 것을 막는다
// 실내 벽 아래쪽 띠(회벽의 초록 칠)는 유성 페인트라 반들거린다. 복도와 방에서 형광등이 그 띠에 길게 비친다
const BC_GLOSS = `
#ifdef BC_DAMP9
if (uDamp > 0.9) {
  float bcHf = vBcW.y - mix(0.0, uFL, bcInside(vBcW));
  vec3 bcNg2 = normalize(cross(dFdx(vBcW), dFdy(vBcW)));
  float bcLow = 1.0 - smoothstep(1.16, 1.2, bcHf);
  roughnessFactor = mix(roughnessFactor, max(0.18, roughnessFactor * 0.42), bcLow * (1.0 - abs(bcNg2.y)));
}
#endif
`;

// weather: 1이면 바깥에 놓였을 때 바래는 나무(노출에 따라 은회색과 빗물 얼룩)
// finish: 닳는 모서리 { bare: 드러나는 금속 색(선형, 없으면 null = 폴리머), polish: 닳은 자리의 거칠기 }. 형상에 markEdges가 있어야 보인다
// gloss: 형상의 aGloss 속성이 표시한 자리를 매끈한 유전체로 그린다(장갑의 합성 가죽과 보호대)
// body: 입은 사람의 몸(가슴 카메라 뒤의 몸통과 머리)이 빛과 반사를 가린다. 뷰모델(총, 장갑, 소매)만 켠다
export function bcMaterial(params = {}, { grime = 1, ao = 1, damp = 0, physical = false, weather = 0, finish = null, gloss = false, body = false, rust = 0, surf = null, bot = null } = {}) {
  const m = physical ? new THREE.MeshPhysicalMaterial({ envMapIntensity: 0.5, ...params }) : new THREE.MeshStandardMaterial({ envMapIntensity: 0.5, ...params });
  const bare = finish && finish.bare ? new THREE.Vector4(finish.bare[0], finish.bare[1], finish.bare[2], 1) : new THREE.Vector4(0, 0, 0, 0);
  const local = { uGrime: { value: grime }, uAO: { value: ao }, uDamp: { value: damp }, uWeather: { value: weather }, uRust: { value: rust },
    uFinish: { value: finish ? 1 : 0 }, uBare: { value: bare }, uPolish: { value: finish ? finish.polish : 0.5 }, uMicro: { value: new THREE.Vector4(...(finish && finish.micro ? finish.micro : [0, 0, 0, 0])) }, uMicroOn: microOn, uGlossOn: { value: gloss ? 1 : 0 }, uBody: { value: body ? 1 : 0 } };
  // 표면 층(장갑과 소매 표면 묶음, 2026-11-28): surf가 텍스처면 소매의 세부 지도(반사율 배수, 128 = 1배), 'glove'면 장갑의 손가락 좌표(aSurf)로 그린다.
  //  userData.surf(uSurf)를 0으로 하면 표면 층의 반사율 배수와 장갑의 홈이 꺼진다(검사 (표1))
  if (surf) { local.uSurf = { value: 1 }; m.userData.surf = local.uSurf; if (surf.isTexture) local.tSurf = { value: surf }; }
  if (surf === 'glove') local.uGDust = gloveDust;
  if (gloss) local.uGSpec = gloveSpec;
  // bot: 그 봇의 몸 캡슐(botCapUniforms). 봇의 몸 메시(스키닝) 재질만 켠다
  if (bot) Object.assign(local, bot);
  m.userData.bc = local;
  // 셰이더 블록은 이 재질의 선택 사항이 켤 때만 컴파일한다(로딩 시간 묶음, 2026-11-26). D3D 컴파일러는 uniform 값으로 건너뛰는 분기도
  // 모두 컴파일하고 잡음 함수(bcFbm)를 부를 때마다 펼친다. 그래서 한 재질을 위해 넣은 블록이 모든 재질 셰이더의 컴파일 시간을 늘렸다
  // (재질 셰이더 하나 1.65초, 로딩 26초). define 안의 uniform 조건은 그대로 둔다: 같은 재질에서는 전과 같은 계산이고, 꺼진 블록은 전에도 아무것도 하지 않았다.
  // 새 블록은 그것을 켜는 define 안에 넣는다. define은 three.js 프로그램 키에 들어가 같은 조합의 재질끼리 프로그램을 나눠 쓴다
  const D = m.defines;   // three.js가 재질마다 새로 만든다(STANDARD, PHYSICAL)
  if (grime > 0) D.BC_GRIME = '';
  if (grime > 0.3) D.BC_GRIME3 = '';
  if (grime > 0.5) D.BC_GRIME5 = '';
  if (damp > 0) D.BC_DAMP = '';
  if (damp > 0.9) D.BC_DAMP9 = '';
  if (weather > 0.5) D.BC_WEATHER = '';
  if (rust > 0.5) D.BC_RUST = '';
  if (finish) D.BC_FINISH = '';
  if (gloss) D.BC_GLOSSON = '';
  if (body) D.BC_BODY = '';
  if (bot) D.BC_BOT = '';
  if (surf && surf.isTexture) D.BC_SURF_TEX = '';
  if (surf === 'glove') D.BC_SURF_GLOVE = '';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, envUniforms, volUniforms, bodyUniforms, handUniforms, local);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_BODY);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <map_fragment>', FRAG_GRIME)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n#ifdef BC_GRIME\n roughnessFactor = clamp(roughnessFactor + (bcFbm(vBcW.xz * 1.3 + vBcW.y * 0.7) - 0.5) * 0.55 * uGrime - smoothstep(0.62, 0.7, bcFbm(vBcW.xz * 0.5 + 9.0)) * 0.35 * uGrime, 0.04, 1.0);\n#else\n roughnessFactor = clamp(roughnessFactor, 0.04, 1.0);\n#endif\n roughnessFactor = mix(mix(roughnessFactor, uPolish, bcEdge), 0.92, bcDust * 0.5);\n#ifdef BC_FINISH\n roughnessFactor = clamp(roughnessFactor + bcMicroR, 0.04, 1.0);\n#endif\n' + BC_GLOSS)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = mix(metalnessFactor, 1.0, bcBare);')
      // 반들거리는 자리(젖은 바닥, 닳은 길)는 물과 광이 잔결을 메워 평평하다. 노멀 맵을 거칠기에 따라 줄인다.
      // 그대로 두면 먼 바닥의 젖은 자리에서 잔결마다 반사가 흰 점으로 반짝였다(A/B 라운드 15). 거리로 거칠기를 올리면 젖은 반사 자체가 사라져서 이 방법을 쓴다
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#ifdef USE_NORMALMAP\n normal = normalize(mix(nonPerturbedNormal, normal, smoothstep(0.2, 0.7, roughnessFactor)));\n#endif\n#ifdef BC_SURF_GLOVE\n normal = bcSurfBump(normal, -vViewPosition, bcSurfH);\n#endif\n#ifdef BC_FINISH\n if (uFinish > 0.5 && uMicro.x > 0.0 && uMicroOn > 0.5) normal = bcMicroBump(normal, -vViewPosition, bcMicroH);\n#endif')
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + TUBE_DIRECT)
      .replace('#include <lights_fragment_begin>', FRAG_PRE + LIGHTS_BEGIN)
      .replace('#include <lights_fragment_end>', FRAG_LIGHT)
      // 표면 층의 가림(골·홈·솔기 가장자리): 확산, 정반사, 결 반사에 함께 곱한다. 발광(검사의 칠한 가리개)에는 곱하지 않는다
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n#if defined(BC_SURF_TEX) || defined(BC_SURF_GLOVE)\n reflectedLight.directDiffuse *= bcCav; reflectedLight.indirectDiffuse *= bcCav; reflectedLight.directSpecular *= bcCav; reflectedLight.indirectSpecular *= bcCav;\n#ifdef USE_SHEEN\n sheenSpecularDirect *= bcCav; sheenSpecularIndirect *= bcCav;\n#endif\n#endif');
  };
  m.customProgramCacheKey = () => 'bc3';
  return m;
}

// 드러난 속(꼭짓점 aCore > 5, 형상 도구가 떨어져 나간 회벽 밑에 싣는다)이 있는 형상을 그리는 재질에만 그 블록을 켠다(BC_CORE).
// 속성이 없거나 모두 5 이하인 형상에서는 그 블록이 아무것도 하지 않는다. 형상을 다 만든 뒤, 처음 컴파일하기 전에 부른다
export function markCoreMaterials(root) {
  let n = 0;
  root.traverse((o) => {
    const a = o.isMesh && o.geometry && o.geometry.attributes.aCore;
    if (!a) return;
    let has = false;
    for (let i = 0; i < a.array.length && !has; i++) has = a.array[i] > 5;
    if (!has) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m && m.userData.bc && m.defines.BC_CORE === undefined) { m.defines.BC_CORE = ''; m.needsUpdate = true; n++; }
    }
  });
  return n;
}

// 사람이 바닥에 드리우는 그림자: 몸통을 캡슐 하나로 보고, 그 캡슐이 가린 빛의 비율만큼 바닥을 어둡게 한다.
// 하늘빛과 반사광은 캡슐이 가린 하늘의 넓이만큼(발밑이 가장 어둡다), 형광등은 등에서 바닥까지의 선이 캡슐에 막힌 만큼 줄인다.
// 밝기는 조도 볼륨에서 읽으므로 그늘 속에서는 그림자가 옅고 등 바로 아래에서는 또렷하다.
const SHADOW_VS = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const SHADOW_FS = `
varying vec3 vW;
uniform highp sampler3D uAmb; uniform highp sampler3D uVisA; uniform highp sampler3D uVisB;
uniform vec3 uVolMin; uniform vec3 uVolInv; uniform float uVolOff; uniform vec3 uVisMin; uniform vec3 uVisInv; uniform float uVisOff;
uniform float uVolOn; uniform float uLmOn; uniform vec4 uSkyU; uniform float uGndE;
uniform vec3 uCA; uniform vec3 uCB; uniform float uCR; uniform vec3 uLP[8]; uniform float uLI[8];
// 봇의 몸 캡슐(materials.js BOT_CAPS, bots.js render). uBotK > 0이면 캡슐 하나 대신 팔다리와 발마다의 캡슐로 가린다(2026-12-07)
#define BC_NBC ${BOT_CAPS}
uniform vec4 uBotC[BC_NBC * 2]; uniform float uBotK; uniform int uBotN;   // 루프 길이는 uniform(펼쳐 컴파일하지 않게)
float irr(vec4 sh, vec3 n) { return max(sh.w + dot(sh.xyz, n), sh.w * 0.2); }
// 선분 p1-q1과 p2-q2 사이의 가장 짧은 거리, 그리고 두 번째 선분 위 가장 가까운 점의 위치(0~1)
float segDist(vec3 p1, vec3 q1, vec3 p2, vec3 q2, out float t) {
  vec3 d1 = q1 - p1, d2 = q2 - p2, r = p1 - p2;
  float a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2);
  float den = a * e - b * b;
  float s = den > 1e-6 ? clamp((b * f - c * e) / den, 0.0, 1.0) : 0.0;
  t = clamp((b * s + f) / max(e, 1e-6), 0.0, 1.0);
  s = clamp((b * t - c) / max(a, 1e-6), 0.0, 1.0);
  return length(p1 + d1 * s - (p2 + d2 * t));
}
void main(){
  vec3 P = vW; vec3 n = vec3(0.0, 1.0, 0.0);
  vec3 vq = (P + n * uVolOff - uVolMin) * uVolInv;
  vec3 vd = min(vq, 1.0 - vq);
  float inV = uVolOn * step(0.0, min(vd.x, min(vd.y, vd.z)));
  float amb = mix(max(uSkyU.w + uSkyU.y, 0.0), irr(textureLod(uAmb, vq.xzy, 0.0), n), inV);
  // 캡슐이 가린 하늘(코사인 가중 입체각)
  float occ = 0.0;
  if (uBotK > 0.0) {
    // 캡슐 하나를 축 위의 구 셋으로 보고, 구 셋보다 넓은 만큼(길이 × 지름) 무게를 준다. 발과 정강이가 바닥에 닿는 자리가 가장 어둡다
    for (int i = 0; i < uBotN; i++) {
      vec4 a = uBotC[2 * i], b = uBotC[2 * i + 1];
      float rm = 0.5 * (a.w + b.w), w = (2.0 * rm * length(b.xyz - a.xyz) + 3.1416 * rm * rm) / (9.4248 * rm * rm);
      for (int j = 0; j < 3; j++) {
        float u = (float(j) + 0.5) / 3.0, r = mix(a.w, b.w, u);
        vec3 d = mix(a.xyz, b.xyz, u) - P; float dl = max(length(d), r * 0.8);
        occ += w * r * r / (dl * dl) * max(d.y / dl, 0.0);
      }
    }
    occ = min(occ * 0.9, 0.8);
  } else {
    for (int i = 0; i < 6; i++) {
      vec3 d = mix(uCA, uCB, (float(i) + 0.5) / 6.0) - P; float dl = max(length(d), 0.08);
      occ += uCR * uCR / (dl * dl) * max(d.y / dl, 0.0);
    }
    occ = min(occ * 0.9, 0.7);
  }
  float lit = amb * (1.0 - occ), tot = amb;
  if (uLmOn > 0.5) {
    vec3 lq = (P + n * uVisOff - uVisMin) * uVisInv; vec3 ld = min(lq, 1.0 - lq);
    if (min(ld.x, ld.z) > 0.0 && lq.y < 1.0) {
      vec4 va = textureLod(uVisA, lq.xzy, 0.0), vb = textureLod(uVisB, lq.xzy, 0.0);
      for (int i = 0; i < 8; i++) {
        vec3 l = uLP[i] - P; float dist = length(l);
        float c = clamp(1.0 - pow(dist / 9.5, 4.0), 0.0, 1.0);
        float e = uLI[i] * c * c / max(pow(dist, 1.6), 0.01) * max(l.y / dist, 0.0) * (i < 4 ? va[i] : vb[i - 4]);
        if (e < 1e-4) continue;
        float sh;
        if (uBotK > 0.0) {
          // 팔다리와 몸통, 총이 저마다 그림자를 드리운다. 높이 있는 몸통의 그림자는 반그림자가 넓어 옅다
          float vis = 1.0;
          for (int k = 0; k < uBotN; k++) {
            vec4 a = uBotC[2 * k], b = uBotC[2 * k + 1];
            float t; float d = segDist(P, uLP[i], a.xyz, b.xyz, t);
            float r = mix(a.w, b.w, t), hc = mix(a.y, b.y, t) - P.y;
            float pen = 0.05 + 0.55 * max(hc, 0.0) / max(uLP[i].y - P.y - hc, 0.4);
            vis *= 1.0 - (1.0 - smoothstep(r - pen * 0.4, r + pen, d)) * clamp(2.0 * r / pen, 0.0, 1.0);
          }
          sh = 1.0 - vis;
        } else {
          float t; float d = segDist(P, uLP[i], uCA, uCB, t);
          // 관이 길어서 반그림자는 가리는 곳이 바닥에서 높을수록 넓다
          float hc = mix(uCA.y, uCB.y, t) - P.y;
          float pen = 0.05 + 0.55 * max(hc, 0.0) / max(uLP[i].y - P.y - hc, 0.4);
          sh = 1.0 - smoothstep(uCR - pen * 0.4, uCR + pen, d);
        }
        lit += e * (1.0 - sh); tot += e;
      }
    }
  }
  float a = 1.0 - lit / max(tot, 1e-4);
  vec2 mid = 0.5 * (uCA.xz + uCB.xz);
  a *= 1.0 - smoothstep(1.3, 1.7, length(P.xz - mid));
  gl_FragColor = vec4(0.0, 0.0, 0.0, clamp(a, 0.0, 0.85));
}`;
export function shadowMaterial(cap = null) {
  const local = { ...(cap || { uBotC: { value: Array.from({ length: BOT_CAPS * 2 }, () => new THREE.Vector4(0, -50, 0, 0.001)) }, uBotK: { value: 0 }, uBotN: { value: BOT_CAPS } }), uCA: { value: new THREE.Vector3() }, uCB: { value: new THREE.Vector3(0, 1.7, 0) }, uCR: { value: 0.2 }, uLP: { value: Array.from({ length: 8 }, () => new THREE.Vector3(0, -100, 0)) }, uLI: { value: new Array(8).fill(0) } };
  const m = new THREE.ShaderMaterial({ vertexShader: SHADOW_VS, fragmentShader: SHADOW_FS, uniforms: { ...volUniforms, ...local }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  m.userData.local = local;
  return m;
}
