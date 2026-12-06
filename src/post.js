// 후처리: 실제 카메라 순서 — 렌즈(왜곡·색수차·번짐·테두리) → 센서(자동 노출·좁은 계조·노이즈·모션 블러) → 압축
import * as THREE from 'three';
import { skyGain } from './lightbake.js';

// 장면은 화면보다 가로세로 OVERSCAN배 넓은 화각에 그린다.
// 어안 왜곡은 화면 가장자리에서 화면 밖을 읽는다. 렌더 타깃이 화면과 같으면 맨 끝 화소 열이 가로로 늘어난 줄무늬가 된다.
// 바깥이 하늘과 안개일 때는 보이지 않았고, 화면 끝에 나무가 들어오면서 드러났다(A/B 라운드 29, 판정 3명 모두)
// 1.1 → 1.25(렌즈 가장자리 묶음, 2026-11-25): 4차 항을 더한 왜곡이 좌우 끝과 무른 테두리 안쪽에서 장면을 더 넓게 읽는다.
// 테두리 가림이 0이 아닌 곳은 모두 렌더 타깃 안이다(out/dev/lens/design2.mjs). 가운데 배율은 OVERSCAN과 상관없다(렌즈 단계 uNorm)
export const OVERSCAN = 1.25;
// 렌더 타깃의 화소 수는 화면의 가로세로 RT_PIX배로 따로 둔다(예전 OVERSCAN 1.1과 같은 수). 화각만 넓혀 가운데의 화소 밀도가 12% 낮다.
// 화소까지 1.25배로 늘리면 장면과 후처리 화소가 29% 늘어 4K에서 프레임이 3.5 ms 길어졌고 교전 p99가 목표(16.7 ms)를 넘었다
// (out/dev/lens/gpucost-4k.log, perf-V.log)
const RT_PIX = 1.1;
// 주변부 흐림: 상 높이 1(화면 모서리 근처)에서의 착란원 반지름(화면 높이 비).
// 렌즈 가장자리 2차(2026-12-04)에서 0.022(0.75부터)로 줄인 빌드는 A/B 145에서 기준선에 0–54로 졌다. 판정 셋이 '가장자리가 무르게 퍼지는' 쪽을
// 레퍼런스에 가깝다고 골랐다. 대비와 상관없는 선명도(out/dev/lens2/sharp.mjs)로는 레퍼런스 가장자리가 가운데만큼 또렷했지만, 레퍼런스는 화면 전체가 무르다
const FIELD_BLUR = 0.03;

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function pass(fs, uniforms) {
  return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
}

const LUM_FS = `
uniform sampler2D tScene; uniform sampler2D tPrev; uniform float uInit; uniform float uOver; varying vec2 vUv;
void main(){
  // 측광은 화면에 들어오는 범위만 본다(넓게 그린 가장자리는 빼고)
  vec2 sv = (vUv - 0.5) * uOver + 0.5;
  if (any(lessThan(sv, vec2(0.0))) || any(greaterThan(sv, vec2(1.0)))) { gl_FragColor = vec4(0.0); return; }
  // 중앙 가중 평균 로그 휘도 (r: w*log, g: w)
  vec3 c = textureLod(tScene, vUv, 0.0).rgb;
  vec3 c2 = textureLod(tScene, vUv + vec2(0.006, 0.004), 0.0).rgb;
  // 0~1e4로 묶는다. 재질 셰이더에서 NaN이나 음수가 한 화소라도 나오면 평균 휘도와 번짐을 거쳐 화면 전체로 퍼진다
  float l = clamp(dot(mix(c, c2, 0.5), vec3(0.2126, 0.7152, 0.0722)), 0.0, 1e4);
  // 날아간 부분은 날아간 만큼만 센다. 센서는 포화된 화소가 얼마나 더 밝은지 모른다
  if (uInit < 0.5) l = min(l, texture2D(tPrev, vec2(0.5)).r * 6.0);
  vec2 d = (sv - 0.5) * vec2(1.6, 1.2);
  float w = mix(0.3, 1.0, exp(-dot(d, d) * 3.0)) * mix(1.0, 0.3, smoothstep(0.5, 0.7, sv.y));
  gl_FragColor = vec4(w * log(max(l, 1e-4)), w, 0.0, 1.0);
}`;
const ADAPT_FS = `
uniform sampler2D tLum; uniform sampler2D tPrev; uniform float uDt; uniform float uInit; varying vec2 vUv;
void main(){
  vec4 m = textureLod(tLum, vec2(0.5), 10.0);
  float avg = exp(m.r / max(m.g, 1e-4));
  float prev = texture2D(tPrev, vec2(0.5)).r;
  // 어두워질 때보다 밝아질 때 조금 빠르게, 그래도 느리게 따라온다
  float speed = avg > prev ? 2.2 : 0.9;
  float a = uInit > 0.5 ? 1.0 : 1.0 - exp(-uDt * speed);
  float v = clamp(exp(mix(log(max(prev, 1e-4)), log(max(avg, 1e-4)), a)), 1e-4, 1e4);
  gl_FragColor = vec4(v, avg, 0.0, 1.0);
}`;
const BRIGHT_FS = `
uniform sampler2D tScene; uniform sampler2D tAdapt; uniform float uKey; uniform float uKnee; uniform float uSlope; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  float ad = texture2D(tAdapt, vec2(0.5)).r;
  float ex = clamp(uKey / ad, 0.03, 7.0);
  vec3 c = vec3(0.0);
  c += textureLod(tScene, vUv + uTexel * vec2(-1.0, -1.0), 0.0).rgb; c += textureLod(tScene, vUv + uTexel * vec2(1.0, -1.0), 0.0).rgb;
  c += textureLod(tScene, vUv + uTexel * vec2(-1.0, 1.0), 0.0).rgb; c += textureLod(tScene, vUv + uTexel * vec2(1.0, 1.0), 0.0).rgb;
  c = clamp(c * (0.25 * ex), 0.0, 1e4);   // NaN 화소 하나가 저해상도 번짐에서 네모난 검은 구역으로 퍼지지 않게 묶는다
  float l = dot(c, vec3(0.333));
  // 번짐의 세기는 1단계 ①에서 하늘 밝기 2.5배일 때 맞춘 값이다. 하늘을 6.0배로 밝힌 뒤(1단계 ④)에도 같은 번짐이 나오도록
  // 형광등 관(노출 뒤 약 4.7)보다 밝은 부분은 하늘을 밝힌 비율(2.5/6)만큼만 더 번지게 한다.
  // 그대로 두면 창(노출 뒤 약 20)이 창살과 나무줄기까지 흰 덩어리로 덮고(라운드 22), 위를 자르면 형광등과 창의 번짐이 기준선보다 작아진다(라운드 23)
  if (l > uKnee) c *= (uKnee + (l - uKnee) * uSlope) / l;
  gl_FragColor = vec4(c * smoothstep(0.75, 2.2, l), 1.0);
}`;
const BLUR_FS = `
uniform sampler2D tIn; uniform vec2 uDir; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tIn, vUv).rgb * 0.227;
  c += (texture2D(tIn, vUv + uDir * 1.385).rgb + texture2D(tIn, vUv - uDir * 1.385).rgb) * 0.316;
  c += (texture2D(tIn, vUv + uDir * 3.23).rgb + texture2D(tIn, vUv - uDir * 3.23).rgb) * 0.07;
  gl_FragColor = vec4(c, 1.0);
}`;

// 렌즈 바로 앞의 층(가늠자로 조준할 때 렌즈 앞 5 cm의 가늠자 고리. main.js가 켠다): 1/4 해상도로 줄이며 가까운 층(uSel 0)이나
// 나머지(uSel 1)만 골라 (색 × 덮임, 덮임)으로 적는다. 흐린 뒤 렌즈·센서 패스가 덮임으로 섞는다(nearLayer)
const NEARPREP_FS = `
uniform sampler2D tScene; uniform sampler2D tDepth; uniform vec2 uTexel; uniform float uNearZ; uniform float uNear; uniform float uFar; uniform float uSel; varying vec2 vUv;
float linDepth(vec2 uv){ float d = texture2D(tDepth, uv).r; return uNear * uFar / (uFar - d * (uFar - uNear)); }
void main(){
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 q = vUv + vec2(mod(float(i), 2.0) * 2.0 - 1.0, float(i / 2) * 2.0 - 1.0) * uTexel;
    float m = linDepth(q) < uNearZ ? 1.0 : 0.0;
    m = mix(m, 1.0 - m, uSel);
    acc += vec4(clamp(textureLod(tScene, q, 0.0).rgb, 0.0, 60.0) * m, m);
  }
  gl_FragColor = acc * 0.25;
}`;
// 가우스 흐림(한 방향). 덮임(알파)도 함께 흐린다. 표본 13개를 ±2.4σ에 고르게 둔다
const NEARBLUR_FS = `
uniform sampler2D tIn; uniform vec2 uDir; uniform float uSigma; varying vec2 vUv;
void main(){
  vec4 acc = vec4(0.0); float ws = 0.0;
  for (int i = -6; i <= 6; i++) {
    float x = float(i) * uSigma * 0.4, w = exp(-0.5 * float(i * i) * 0.16);
    acc += texture2D(tIn, vUv + uDir * x) * w; ws += w;
  }
  gl_FragColor = acc / ws;
}`;

// 화면 공간 차폐: 조도 볼륨의 격자(0.2 m)보다 작은 것만 맡는다. 넓은 그늘은 볼륨이 계산한다.
// 두 단계로 본다. 반경 0.45 m는 물체 둘레의 부드러운 어둠, 반경 0.13 m는 물체와 바닥이 닿은 선과 좁은 틈이다.
const AO_FS = `
uniform sampler2D tDepth; uniform mat4 uProj; uniform mat4 uInvProj; uniform vec2 uRes; uniform float uFrame; varying vec2 vUv;
vec3 vpos(vec2 uv){ float d = texture2D(tDepth, uv).r; vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float hh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 P = vpos(vUv);
  float dist = -P.z;
  if (dist > 70.0 || dist < 0.7) { gl_FragColor = vec4(1.0); return; }
  vec2 t = 1.0 / uRes;
  vec3 px1 = vpos(vUv + vec2(t.x, 0.0)), px2 = vpos(vUv - vec2(t.x, 0.0));
  vec3 py1 = vpos(vUv + vec2(0.0, t.y)), py2 = vpos(vUv - vec2(0.0, t.y));
  vec3 dx = abs(px1.z - P.z) < abs(px2.z - P.z) ? px1 - P : P - px2;
  vec3 dy = abs(py1.z - P.z) < abs(py2.z - P.z) ? py1 - P : P - py2;
  vec3 N = normalize(cross(dx, dy));
  if (dot(N, -P) < 0.0) N = -N;
  vec3 T = normalize(abs(N.y) < 0.99 ? cross(N, vec3(0.0, 1.0, 0.0)) : cross(N, vec3(1.0, 0.0, 0.0)));
  vec3 Bt = cross(N, T);
  float rnd = hh(vUv * uRes + uFrame * 0.37) * 6.2831;
  float rad = 0.45 * clamp(dist / 7.0, 1.0, 3.0);
  float occ = 0.0;
  for (int i = 0; i < 10; i++) {
    float fi = float(i) + 0.5;
    float z = 1.0 - fi / 10.0, r = sqrt(1.0 - z * z), a = fi * 2.39996 + rnd;
    vec3 h = vec3(cos(a) * r, sin(a) * r, z * 0.9 + 0.1);
    float sc = mix(0.2, 1.0, (fi / 10.0) * (fi / 10.0));
    vec3 S = P + (T * h.x + Bt * h.y + N * h.z) * rad * sc;
    vec4 cs = uProj * vec4(S, 1.0);
    float sz = vpos(cs.xy / cs.w * 0.5 + 0.5).z;
    occ += (sz >= S.z + 0.025 ? 1.0 : 0.0) * smoothstep(0.0, 1.0, rad / max(abs(P.z - sz), 1e-3));
  }
  float aoWide = 1.0 - occ / 10.0;
  // 접촉부: 반경이 거리와 상관없이 13 cm라 멀어지면 한 화소보다 작아진다. 그때는 뺀다
  float radC = 0.13, occC = 0.0;
  for (int i = 0; i < 8; i++) {
    float fi = float(i) + 0.5;
    float z = 1.0 - fi / 8.0, r = sqrt(1.0 - z * z), a = fi * 2.39996 + rnd * 1.7;
    vec3 h = vec3(cos(a) * r, sin(a) * r, z * 0.85 + 0.15);
    vec3 S = P + (T * h.x + Bt * h.y + N * h.z) * radC * mix(0.35, 1.0, fi / 8.0);
    vec4 cs = uProj * vec4(S, 1.0);
    float sz = vpos(cs.xy / cs.w * 0.5 + 0.5).z;
    occC += (sz >= S.z + 0.012 ? 1.0 : 0.0) * smoothstep(0.0, 1.0, radC * 2.0 / max(abs(P.z - sz), 1e-3));
  }
  float aoC = mix(1.0 - occC / 8.0, 1.0, smoothstep(9.0, 18.0, dist));
  gl_FragColor = vec4(vec3(pow(aoWide, 1.7) * pow(aoC, 1.5)), 1.0);
}`;
// 차폐 흐림: 깊이가 다른 화소는 섞지 않는다. 그래야 접촉부의 가는 선이 남고 물체 윤곽 밖으로 번지지 않는다
const AOBLUR_FS = `
uniform sampler2D tIn; uniform sampler2D tDepth; uniform mat4 uInvProj; uniform vec2 uDir; varying vec2 vUv;
float vz(vec2 uv){ float d = texture2D(tDepth, uv).r; vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return -p.z / p.w; }
void main(){
  float z0 = vz(vUv), acc = texture2D(tIn, vUv).r * 0.227, w = 0.227;
  for (int i = 0; i < 4; i++) {
    float o = (i < 2 ? 1.385 : 3.23) * (mod(float(i), 2.0) < 0.5 ? 1.0 : -1.0);
    vec2 uv = vUv + uDir * o;
    float k = (i < 2 ? 0.316 : 0.07) * exp(-abs(vz(uv) - z0) / (0.03 + z0 * 0.015));
    acc += texture2D(tIn, uv).r * k; w += k;
  }
  gl_FragColor = vec4(vec3(acc / w), 1.0);
}`;

// 렌즈 + 센서
const CAM_FS = `
uniform sampler2D tScene; uniform sampler2D tBloomA; uniform sampler2D tBloomB; uniform sampler2D tBloomC; uniform sampler2D tBloomD; uniform sampler2D tBloomE; uniform float uVeil;
uniform sampler2D tAdapt; uniform sampler2D tPrev; uniform sampler2D tDepth; uniform sampler2D tAO; uniform float uAOAmt; uniform float uNear; uniform float uFar;
uniform float uOver; uniform float uAspect; uniform float uK; uniform float uCA; uniform vec2 uBlur; uniform float uBlurAmt; uniform float uZoomBlur;
uniform float uTime; uniform float uKey; uniform float uFlash; uniform vec2 uRimShift; uniform float uGhost; uniform float uNoise;
uniform float uSat; uniform float uHit; uniform float uFrame; uniform float uDead;
uniform float uDofK; uniform float uFocus; uniform float uNearR; uniform float uNearZ; uniform sampler2D tNear; uniform sampler2D tFar;
uniform float uK2; uniform float uNorm; uniform float uRtH; uniform float uRimS; uniform float uRimFloor; uniform float uFB; uniform float uFBStart; uniform float uRimR; uniform float uRimW; uniform float uRimDisp; uniform float uRimGlow; uniform vec3 uRimTint; uniform float uNoiseC; uniform float uCAPow; uniform float uRimNoise; uniform float uGlowWide; uniform float uGlowNear;
varying vec2 vUv;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// 격자 값 잡음(이웃 격자점 사이를 부드럽게 잇는다, −0.5~0.5). s는 프레임마다 바꾸는 씨앗
float vn2(vec2 p, vec2 s){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i + s), h12(i + vec2(1.0, 0.0) + s), f.x), mix(h12(i + vec2(0.0, 1.0) + s), h12(i + vec2(1.0, 1.0) + s), f.x), f.y) - 0.5; }
// 렌즈 모형(렌즈 가장자리 묶음, 2026-11-25). 화면 자리 p(화면 높이 단위, 가운데 0)에서 상 높이 하나로 다섯 효과가 함께 나온다.
//  왜곡: 출력 반지름 → 직선 사영 반지름 r·(1 + k1 r² + k2 r⁴)/uNorm. 가운데 배율 uNorm은 예전 2차식(0.32)과 같게 둔다(총·손의 구도, 조준경과 가늠자 검사).
//  상 높이 rho: 렌즈 축에서 잰 반지름 / 0.95(좌우 끝 가운데가 0.94). 주변부 흐림과 배율 색수차가 쓴다.
//  경통 테두리는 가로로 넓은 타원(uRimS)이다. 카메라 창이 가로로 넓어 네 모서리만 가린다
vec2 lensQ(vec2 p){ float r2 = dot(p, p); return p * (1.0 + uK * r2 + uK2 * r2 * r2) / uNorm; }
vec2 toUV(vec2 q){ return q / vec2(uAspect, 1.0) / uOver + 0.5; }
// 경통 가림: 타원 반지름 uRimR에서 uRimR + uRimW까지의 반영에서 0이 되고, 그 바깥은 상이 완전히 가려진다.
// 파장마다 반영의 자리가 조금씩 달라(R이 바깥, B가 안쪽) 밝은 곳이 테두리에 닿으면 흰빛 → 노랑 → 주황 → 갈색 → 어둠으로 갈라진다.
// 노출 곡선 앞에서 곱한다. 가림의 꼬리가 길면(가우스) 노출 기준의 몇 배인 하늘이 꼬리를 뚫고 하얗게 남아 테두리가 모서리 끝에만 남았다.
// 모양은 레퍼런스 열 장의 모서리 밝기 중앙값(out/dev/lens/cornermap.mjs)에 맞췄다: 절반이 되는 자리가 왼쪽 가장자리 위에서 높이의 11%, 위 가장자리 왼쪽에서 폭의 4%
vec3 rimMaskRGB(float x){
  vec3 k = vec3(1.0 + uRimDisp, 1.0, 1.0 - uRimDisp), a = uRimR * k, b = (uRimR + uRimW) * k;
  return vec3(smoothstep(b.r, a.r, x), smoothstep(b.g, a.g, x), smoothstep(b.b, a.b, x));
}
// 경통 벽에 비친 빛의 띠: 가림이 절반쯤인 자리 둘레에 좁게 놓이고, 파장마다 자리가 다르다(바깥부터 R, G, B → 안쪽은 푸르고 바깥은 주황)
float rimBand(float x, float c){ float d = (x - c) / (uRimW * 0.3); return exp(-d * d); }
float linDepth(vec2 uv){ float d = texture2D(tDepth, uv).r; return uNear * uFar / (uFar - d * (uFar - uNear)); }
vec3 defocus(vec2 uv, vec3 base){
  // 알파 0 = 조준경 안의 상(무한대에 맺힌 상이라 렌즈 바로 앞이어도 초점이 맞는다. scope.js)
  if (textureLod(tScene, uv, 0.0).a < 0.2) return base;
  float z = linDepth(uv);
  // 렌즈 바로 앞(손과 총)은 초점이 나간다. 흐림 반지름은 얇은 렌즈의 착란원처럼 (1/거리 − 1/초점 거리)에 비례한다(화면 높이 기준).
  // 실제 바디캠 렌즈(초점 거리 약 2 mm, f/2, 초점 1.2 m)라면 uDofK는 0.00028이라 팔 길이 안에서도 거의 흐려지지 않는다.
  // 레퍼런스는 두 가지를 함께 보인다: 렌즈 0.2 m 안의 손과 총 뒤쪽은 분명히 흐리고(03, 09, 10), 팔 길이(0.35~0.6 m)의 장갑과 총은 배경만큼 읽힌다(01, 05, 06).
  // 그래서 초점을 0.4 m에 두고 흐림 계수를 0.0035로 둔다: 0.15 m 반지름 10화소(720p), 0.2 m 6화소, 0.3 m 2화소, 0.4 m 너머 0.
  // 초점 너머(배경)는 흐리지 않는다(레퍼런스의 배경은 또렷하다).
  // 2026-12-06 렌즈 앞 디테일 묶음에서 초점 0.3 m·0.0022(0.15 m 5화소, 0.2 m 2.6화소)로 낮춰 봤다. critic 76~79가 '먼 벽보다 디테일이 적은 검은 덩어리'라 해서다.
  // 확대 A/B 154에서 0–38로 졌다(판정 넷 모두 '렌즈 앞 총이 흐린 쪽이 고정 초점 바디캠 같고, 링 경계와 반사가 또렷한 쪽은 CG 총을 얹은 것 같다', refs 06~10).
  // 그래서 이 값으로 되돌렸다. 렌즈 앞 총의 디테일은 흐림을 지나도 남는 큰 결(반사의 기울기, 닳은 모서리, 인쇄)로 낸다
  // 이력: 2026-11-17 전에는 0.7 m에서 0.2 m까지 smoothstep으로 0.017까지 키워 0.4 m에서 7.9화소였다(손가락, 레일, 닳은 모서리가 지워져 critic 16~36 '매끈한 덩어리').
  // 그 뒤 초점 1.2 m, 0.001로 낮췄더니 A/B 판정자가 둘로 갈렸다: 팔 길이의 총이 또렷한 쪽을 고르는 판정자와, 렌즈 바로 앞의 소매가 또렷해 렌더처럼 보인다는 판정자(A/B 55)
  float coc = min(0.017, uDofK * max(0.0, 1.0 / z - 1.0 / uFocus));
  if (coc < 0.0006) return base;
  // 모든 화소가 같은 나선 10점을 쓰면 점 사이(5~6화소)로 무늬가 빠져, 흐려지는 대신 어긋난 사본이 겹쳤다
  // (렌즈 앞 조준경 몸통의 물결무늬, A/B 라운드 34 쌍 10). 나선을 화소마다, 프레임마다 돌려
  // 사본을 고운 입자로 바꾸고 점을 16개로 늘린다. 남는 입자는 센서 노이즈와 잔상에 묻힌다
  vec2 fc = gl_FragCoord.xy + 5.588238 * mod(uFrame, 64.0);
  float rot = fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715)))) * 6.2831;
  vec3 acc = base; float n = 1.0;
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.39996 + rot, r = sqrt((float(i) + 0.5) / 16.0);
    vec2 o = vec2(cos(a), sin(a)) * r * coc * vec2(1.0 / uAspect, 1.0) / uOver;
    float zz = linDepth(uv + o);
    // 먼 배경이 가까운 물체 위로 번지지 않도록
    // 깊이가 비슷한 것끼리만 섞는다(가까운 밝은 벽이 손과 총 위로 번져 총이 하얗게 보였다)
    if (zz < 1.2 && abs(zz - z) < 0.12 + z * 0.4) { acc += textureLod(tScene, uv + o, 0.0).rgb; n += 1.0; }
  }
  return acc / n;
}
// 렌즈 바로 앞의 층(uNearZ 안. 가늠자로 조준할 때 렌즈 앞 5 cm의 가늠자 고리, main.js가 켠다).
// defocus()는 깊이가 비슷한 것끼리만 섞어서 가까운 물체의 흐림이 배경 위로 번지지 못한다. 그래서 착란원이 화면 높이의 수 %인
// 고리도 테두리가 칼같이 남아 렌더처럼 보였다. 실제 렌즈에서는 가까운 물체의 착란원이 뒤의 배경을 덮는다(테두리가 반투명해진다).
// 가까운 층과 나머지를 따로 흐려 둔 것(tNear, tFar: 색 × 덮임, 덮임)으로 섞는다. 가까운 층에 가려 안 보이는 배경은 둘레에 보이는
// 배경을 흐린 색으로 채운다. 실루엣 양쪽이 같은 배경 색을 써야 테두리에 이음매가 남지 않는다. cover에 덮임을 돌려준다(색수차를 그만큼 줄인다)
vec3 nearLayer(vec2 uv, vec3 col, out float cover){
  cover = 0.0;
  if (uNearR <= 0.0) return col;
  vec4 nl = texture2D(tNear, uv);
  if (nl.a < 0.003) return col;
  cover = clamp(nl.a, 0.0, 1.0);
  vec3 nearC = nl.rgb / nl.a;
  vec4 fl = texture2D(tFar, uv);
  vec3 farC = fl.a > 0.003 ? fl.rgb / fl.a : nearC;
  float selfNear = linDepth(uv) < uNearZ ? 1.0 : 0.0;
  vec3 back = mix(col, farC, max(selfNear, smoothstep(0.0, 0.5, cover)));
  return mix(back, nearC, cover);
}
vec3 sampleBlur(vec2 uv){
  // 카메라 회전 방향 + 전진 방향(가장자리 방사형)으로 셔터 시간 동안 번짐
  vec2 rad = (uv - 0.5) * uZoomBlur;
  vec2 dir = uBlur * uBlurAmt / uOver + rad;
  float len = length(dir * vec2(uAspect, 1.0));
  if (len < 0.0008) return textureLod(tScene, uv, 0.0).rgb;
  vec3 acc = vec3(0.0); float wsum = 0.0;
  for (int i = 0; i < 9; i++) {
    float t = float(i) / 8.0 - 0.5;
    float w = 1.0 - abs(t) * 0.8;
    acc += textureLod(tScene, uv + dir * t, 0.0).rgb * w; wsum += w;
  }
  return acc / wsum;
}
// 주변부 흐림: 싼 광각 렌즈는 상면이 휘고 비점수차가 있어 가장자리로 갈수록 상이 번진다. 착란원 반지름 b(화면 높이 단위)는 상 높이와 함께 커지고,
// 원주 방향으로 조금 길다. 배율 색수차(파장별 배율 차 ca)와 셔터 동안의 움직임 흐림을 같은 표본 묶음에서 함께 읽어서, 가장자리의 색 테두리도
// 함께 번진다(예전에는 색수차를 흐림 없이 한 점에서 읽어 가장자리에 또렷한 색 선이 남았다). 표본 자리는 출력 면에서 잡고 왜곡을 거쳐 읽는다
vec3 fieldBlur(vec2 p, float b, float ca){
  vec2 er = p / max(length(p), 1e-4), et = vec2(-er.y, er.x);
  vec2 dir = uBlur * uBlurAmt / uOver + (toUV(lensQ(p)) - 0.5) * uZoomBlur;
  vec2 fc = gl_FragCoord.xy + 3.718 * mod(uFrame, 64.0);
  float rot = fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715)))) * 6.2831;
  float sh = fract(rot * 0.7071);
  // 표본 14개의 간격(착란원 반지름의 약 절반)을 렌더 타깃 화소로 바꿔 그만큼 밉맵 단계를 올려 읽는다. 큰 착란원도 표본 사이가 비지 않는다
  float r2 = dot(p, p), gt = (1.0 + uK * r2 + uK2 * r2 * r2) / uNorm;
  // 착란원이 렌더 타깃 10화소보다 작으면(상 높이 0.6~0.78) 표본 8개로 읽고 밉맵을 그만큼 올린다(4K에서 흐림 비용이 절반)
  float bpx = b * gt * uRtH;
  int n = bpx > 10.0 ? 14 : 8; float fn = float(n);
  float lod = log2(max(1.0, 0.5 * bpx * sqrt(14.0 / fn)));
  vec3 acc = vec3(0.0); float wsum = 0.0;
  for (int i = 0; i < 14; i++) {
    if (i >= n) break;
    float a = float(i) * 2.39996 + rot, rr = sqrt((float(i) + 0.5) / fn) * b;
    vec2 qt = lensQ(p + (er * cos(a) + et * (sin(a) * 1.3)) * rr);
    float t = fract(float(i) * 0.6180339 + sh) - 0.5;
    float w = 1.0 - abs(t) * 0.8;
    vec2 mo = dir * t;
    acc += vec3(textureLod(tScene, toUV(qt * (1.0 + ca)) + mo, lod).r, textureLod(tScene, toUV(qt) + mo, lod).g, textureLod(tScene, toUV(qt * (1.0 - ca)) + mo, lod).b) * w;
    wsum += w;
  }
  return acc / wsum;
}
void main(){
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  float r = length(p);
  // 상 높이: 경통 타원에서 잰다. 흔들림에 경통이 조금 따라 움직인다(uRimShift)
  float e = length((p - uRimShift) * vec2(uRimS, 1.0));
  float rho = r / 0.95;
  // --- 렌즈: 어안 왜곡, 주변부 흐림, 배율 색수차(모두 상 높이에서)
  vec2 q = lensQ(p);
  vec2 uvG = toUV(q);
  // 배율 색수차는 가장자리 쪽에 몰린다(rho³ 0.022, 예전 rho² 0.014). 레퍼런스의 밝은 윤곽 둘레 색(out/dev/lens2/fringe.mjs)은 반지름 0.7~0.9에서
  // 가운데의 2~3배다. 주변부 흐림보다 R−B 어긋남이 커지면(rho⁵ 0.04에 흐림을 줄인 빌드) 가장자리 물체에 빨강·파랑 이중 윤곽이 또렷이 붙어
  // '디지털 필터'로 읽혔다(A/B 145 판정 넷). 그래서 어긋남이 그 자리의 착란원 지름보다 작게 둔다
  float ca = uCA * pow(rho, uCAPow);
  float fbT = clamp((rho - uFBStart) / (1.0 - uFBStart), 0.0, 1.0);
  float fb = uFB * fbT * fbT;
  bool field = fb > 0.0006;
  float nearCover;
  vec3 col = nearLayer(uvG, defocus(uvG, field ? fieldBlur(p, fb, ca) : sampleBlur(uvG)), nearCover);
  if (!field) {
    float rr = textureLod(tScene, toUV(q * (1.0 + ca)), 0.0).r, bb = textureLod(tScene, toUV(q * (1.0 - ca)), 0.0).b, gg = textureLod(tScene, uvG, 0.0).g;
    float caK = 0.9 * (1.0 - smoothstep(0.0, 0.25, nearCover));
    col.r += (rr - gg) * caK; col.b += (bb - gg) * caK;
  }
  col = max(col, 0.0);
  col *= mix(1.0, texture2D(tAO, uvG).r, uAOAmt * step(0.2, textureLod(tScene, uvG, 0.0).a));
  // 하이라이트 번짐(렌즈 산란)
  vec3 bloom = texture2D(tBloomA, uvG).rgb * 0.45 + texture2D(tBloomB, uvG).rgb * 0.55 + texture2D(tBloomC, uvG).rgb * 0.75;
  // 베일링 글레어: 렌즈 안에서 여러 번 반사된 빛이 밝은 면 둘레로 화면 폭의 10~20%까지 옅게 퍼진다.
  // 위 세 단계는 화면 폭의 4% 안쪽만 번지게 해서, 하늘이 꽉 찬 문이 아니면 문 둘레 벽이 밝아지지 않았다(A/B 라운드 26, 29, 30의 가까운 문간)
  bloom += (texture2D(tBloomD, uvG).rgb * 0.5 + texture2D(tBloomE, uvG).rgb * 0.5) * uVeil;
  // --- 센서: 자동 노출
  float ad = texture2D(tAdapt, vec2(0.5)).r;
  float ex = clamp(uKey / ad, 0.03, 7.0);
  // 총구 화염의 번쩍임은 화면 전체에 색을 더하지 않는다. 화염(HDR)과 그 빛이 번짐과 노출을 거쳐 스스로 만든다(fx.js FLASH)
  col = col * ex + bloom * 0.32;
  // 경통 테두리 반지름(조금 찌그러진 타원: 경통과 창이 완전한 원이 아니다)
  vec2 pr = p - uRimShift;
  float eR = e - 0.012 * sin(atan(pr.y, pr.x) * 3.0);
  // 경통에 비친 빛: 테두리 바로 안쪽 장면이 밝으면 그 빛이 경통 벽에 비쳐 테두리를 따라 번진다.
  // 파장마다 자리가 달라(R이 바깥) 안쪽은 푸르고 바깥은 주황인 띠가 된다
  vec2 uvIn = toUV(lensQ(p * 0.86));
  float glow = dot(texture2D(tBloomB, uvIn).rgb * uGlowNear + texture2D(tBloomC, uvIn).rgb + texture2D(tBloomD, uvIn).rgb * uGlowWide, vec3(0.1063, 0.3576, 0.0361));
  // 경통은 네 모서리에서만 상을 가리므로 비친 빛도 모서리 쪽에만 있다(좌우 가장자리 가운데, |y| 0.2 안쪽에서는 끈다)
  float cg = uRimR + uRimW * 0.55;
  vec3 band = vec3(rimBand(eR, cg + uRimW * 0.2), rimBand(eR, cg), rimBand(eR, cg - uRimW * 0.2)) * smoothstep(0.2, 0.36, abs(pr.y));
  col += glow * uRimGlow * band;
  // 렌즈 주변부 광량 저하
  col *= mix(1.0, 0.55, smoothstep(0.35, 1.0, r));
  // 둥근 테두리: 경통이 상을 가린다. 파장마다 가리는 반지름이 달라(R이 가장 바깥) 띠 안에서 흰빛 → 주황 → 갈색 → 검정으로 갈라진다.
  // 센서 앞(노출 곡선 전)에서 가린다. 어두운 테두리에도 센서 노이즈와 압축이 얹힌다(예전에는 센서 효과 뒤에 곱해 순검정이었다)
  vec3 mk = rimMaskRGB(eR);
  col *= mk;
  // 가려진 곳에 남는 빛: 경통 안벽이 렌즈 안으로 흩어 보내는 어두운 갈색 빛(장면 밝기와 상관없이 노출 기준의 몇 %)
  col += (1.0 - mk.g) * uRimFloor * uRimTint;
  // 좁은 계조: 빠르게 하얗게 날아가는 어깨, 뭉개지는 그늘
  // 렌즈 안에서 흩어진 빛이 가장 어두운 곳을 조금 띄운다
  vec3 x = col + 0.002;
  // 센서 포화: 평균보다 1스톱 위까지는 지수 곡선 그대로이고, 그 위로는 어깨가 단단해져
  // 2.5~3스톱 밝으면 하얗게 날아간다. 이전 곡선(1 - exp(-0.85x))은 +2.6스톱이 210/255에 머물러
  // 어두운 실내에서 본 문과 창 너머 나무가 또렷하게 남았다('계조가 넓다, HDR 같다', A/B 라운드 20~31)
  vec3 over = max(x - 0.5, 0.0);
  x = 1.0 - exp(-(x * 0.85 + over * over * 0.6));
  // 화면 인코딩. 지수 0.7은 표준 감마(1/2.2)에 카메라의 대비 보정을 곱한 값이다.
  // 이전 곡선은 감마 없이 S자 곡선만 써서 어두운 쪽이 입력의 제곱으로 뭉개졌다(평균보다 1스톱 어두우면 8/255).
  // 지금은 평균이 76/255, 2스톱 아래가 27/255, 4스톱 아래가 6/255쯤에 놓인다. 레퍼런스 프레임의 밝기 분포에 맞춘 값이다(scripts/tones.mjs)
  x = pow(x, vec3(0.7));
  // 검정 기준점: 가장 깊은 그늘은 뭉개진다(레퍼런스의 하위 2% 밝기가 11/255쯤이다)
  x = max((x - 0.03) / 0.97, 0.0);
  // 채도 낮춤 + 약한 녹/청 캐스트
  float l = dot(x, vec3(0.2126, 0.7152, 0.0722));
  x = mix(vec3(l), x, uSat);
  x *= vec3(0.97, 1.0, 1.01);
  // 노이즈: 노출을 끌어올릴수록(어두울수록) 커지고, 어두운 부분에 남는다. 센서의 잡음은 카메라 안의 잡음 제거와 압축을 지나
  // 화소 단위 알갱이가 아니라 몇 화소짜리 얼룩으로 남고, 밝은 곳에서는 거의 지워진다(고무찰흙 인상 묶음, 2026-11-26).
  // 예전에는 1080p 기준 2화소 칸마다 따로 뽑은 알갱이를 밝은 곳에도 0.4배 남겼다. 가장 고운 띠(약 2화소)의 세기가 레퍼런스의 1.8배였고
  // (scripts/_detail.mjs: 레퍼런스 1.63, 빌드 2.93, 잡음을 끄면 1.67), 매끈한 면 위에 알갱이만 얹힌 그림이 되었다
  float gain = clamp((ex - 0.8) / 5.0, 0.0, 1.0);
  vec2 np = vUv * vec2(1920.0, 1080.0) / 3.0, ns = vec2(17.31, 9.17) * mod(uFrame, 61.0);
  float n1 = vn2(np, ns), n2 = vn2(np * 0.5, ns + 41.7);
  float dk = 1.0 - l;
  // 경통에 가려진 테두리는 잡음이 덜하다(레퍼런스의 어두운 테두리는 압축으로 매끈하다)
  float namp = (0.008 + gain * 0.1) * uNoise * dk * dk * mix(uRimNoise, 1.0, mk.g);
  x += vec3(n1 + n2 * 0.6 * uNoiseC, n1, n1 - n2 * 0.7 * uNoiseC) * namp;
  // 센서 잔상 (롤링 셔터/노출 겹침)
  vec3 prev = texture2D(tPrev, vUv).rgb;
  x = mix(x, prev, uGhost);
  // 피격 순간의 노출 흔들림과 사망 후 어두워짐
  x *= 1.0 - uHit * 0.25;
  x *= 1.0 - uDead * 0.85;
  gl_FragColor = vec4(clamp(x, 0.0, 1.0), 1.0);
}`;

// 압축 열화: 8×8 블록 크로마, 움직일수록 커지는 블록 양자화, 과한 샤프닝
const CODEC_FS = `
uniform sampler2D tIn; uniform vec2 uRes; uniform float uQ; uniform float uSharp; uniform float uDQ; uniform float uChromaBlk; varying vec2 vUv;
vec3 rgb2ycc(vec3 c){ return vec3(dot(c, vec3(0.299, 0.587, 0.114)), dot(c, vec3(-0.1687, -0.3313, 0.5)), dot(c, vec3(0.5, -0.4187, -0.0813))); }
vec3 ycc2rgb(vec3 y){ return vec3(y.x + 1.402 * y.z, y.x - 0.34414 * y.y - 0.71414 * y.z, y.x + 1.772 * y.y); }
void main(){
  vec2 px = vUv * uRes;
  vec2 blk = floor(px / 8.0) * 8.0;
  vec2 bc = (blk + 4.0) / uRes;
  vec2 o = 2.5 / uRes;
  // 블록 평균 (4탭)
  vec3 avg = (texture2D(tIn, bc + vec2(-o.x, -o.y)).rgb + texture2D(tIn, bc + vec2(o.x, -o.y)).rgb + texture2D(tIn, bc + vec2(-o.x, o.y)).rgb + texture2D(tIn, bc + vec2(o.x, o.y)).rgb) * 0.25;
  vec3 c = texture2D(tIn, vUv).rgb;
  // 카메라 내장 샤프닝(테두리 헤일로). 1080p 영상의 샤프닝은 화면 크기로 줄여 보면 1~2화소 폭이다. 이웃 1화소로 키우면
  // 화소 단위 띠만 커져 알갱이처럼 보였다(고무찰흙 인상 묶음). 1.5화소 떨어진 네 점(겹선형으로 1·2화소를 섞어 읽는다)과 견준다
  vec2 t = 1.5 / uRes;
  vec3 nb = (texture2D(tIn, vUv + vec2(t.x, 0.0)).rgb + texture2D(tIn, vUv - vec2(t.x, 0.0)).rgb + texture2D(tIn, vUv + vec2(0.0, t.y)).rgb + texture2D(tIn, vUv - vec2(0.0, t.y)).rgb) * 0.25;
  c = c + (c - nb) * uSharp;
  vec3 y = rgb2ycc(c), ya = rgb2ycc(avg);
  // 크로마는 블록 단위 (4:2:0 + 블록 경계)
  // 크로마는 2×2 평균(4:2:0)에 8×8 블록 평균을 uChromaBlk만큼 섞는다. 2×2 칸 가운데를 겹선형으로 읽으면 네 화소의 평균이다
  vec3 c22 = texture2D(tIn, (floor(px * 0.5) * 2.0 + 1.0) / uRes).rgb;
  y.yz = mix(rgb2ycc(c22).yz, ya.yz, uChromaBlk);
  // 디테일 양자화: 블록 평균에서의 차이를 거칠게
  float step = 0.012 + uQ * 0.06;
  float dl = y.x - ya.x;
  dl = floor(dl / step + 0.5) * step;
  y.x = mix(y.x, ya.x + dl, clamp(uQ * 1.5 + 0.25, 0.0, 1.0) * uDQ);
  gl_FragColor = vec4(clamp(ycc2rgb(y), 0.0, 1.0), 1.0);
}`;

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    const HF = { type: THREE.HalfFloatType, depthBuffer: false };
    // 밉맵: 렌즈 단계의 주변부 흐림이 큰 착란원을 표본 몇 개로 읽는다(다른 읽기는 모두 0단계)
    this.rtScene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.rtScene.depthTexture = new THREE.DepthTexture(4, 4); this.rtScene.depthTexture.type = THREE.UnsignedIntType;
    this.rtLum = new THREE.WebGLRenderTarget(64, 64, { ...HF, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.rtAdapt = [new THREE.WebGLRenderTarget(1, 1, HF), new THREE.WebGLRenderTarget(1, 1, HF)];
    this.rtB = [0, 1, 2, 3, 4].map(() => [new THREE.WebGLRenderTarget(4, 4, HF), new THREE.WebGLRenderTarget(4, 4, HF)]);
    this.rtCam = [new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }), new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false })];
    this.mLum = pass(LUM_FS, { tScene: { value: null }, tPrev: { value: null }, uInit: { value: 1 }, uOver: { value: OVERSCAN } });
    this.mAdapt = pass(ADAPT_FS, { tLum: { value: null }, tPrev: { value: null }, uDt: { value: 0.016 }, uInit: { value: 1 } });
    this.mBright = pass(BRIGHT_FS, { tScene: { value: null }, tAdapt: { value: null }, uKey: { value: 0.2 }, uKnee: { value: 5.0 }, uSlope: { value: 2.5 / skyGain }, uTexel: { value: new THREE.Vector2() } });
    this.mBlur = pass(BLUR_FS, { tIn: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.mCam = pass(CAM_FS, {
      tScene: { value: null }, tBloomA: { value: null }, tBloomB: { value: null }, tBloomC: { value: null }, tBloomD: { value: null }, tBloomE: { value: null }, uVeil: { value: 0.4 }, tAdapt: { value: null }, tPrev: { value: null },
      uOver: { value: OVERSCAN }, uAspect: { value: 1.78 }, uK: { value: 0.25 }, uCA: { value: 0.022 }, uBlur: { value: new THREE.Vector2() }, uBlurAmt: { value: 1 }, uZoomBlur: { value: 0 },
      uTime: { value: 0 }, uKey: { value: 0.2 }, uFlash: { value: 0 }, uRimShift: { value: new THREE.Vector2() }, uGhost: { value: 0.12 }, uNoise: { value: 1 },
      uSat: { value: 0.62 }, uHit: { value: 0 }, uFrame: { value: 0 }, uDead: { value: 0 }, tDepth: { value: null }, uNear: { value: 0.04 }, uFar: { value: 420 }, tAO: { value: null }, uAOAmt: { value: 0.9 },
      uDofK: { value: 0.0035 }, uFocus: { value: 0.4 }, uNearR: { value: 0 }, uNearZ: { value: 0 }, tNear: { value: null }, tFar: { value: null },
      // 렌즈 모형(렌즈 가장자리 묶음): 4차 왜곡, 주변부 흐림(상 높이 1에서의 착란원 반지름, 시작 상 높이), 경통 테두리(반지름, 반폭, 파장별 반지름 차, 비친 빛)
      uK2: { value: 0.2 }, uNorm: { value: 1.2067 }, uFB: { value: FIELD_BLUR }, uFBStart: { value: 0.55 },
      uRimS: { value: 0.8 }, uRimR: { value: 0.715 }, uRimW: { value: 0.12 }, uRimFloor: { value: 0.045 }, uRimDisp: { value: 0.03 }, uRimGlow: { value: 1.1 }, uRtH: { value: 1080 },
      // 렌즈 가장자리 2차(2026-12-04): 테두리를 안으로 넓고 무르게(0.76~0.82 → 0.715~0.835). 레퍼런스 모서리 밝기(cornermap) 0.3·0.5·0.7 등고선이 왼쪽 가장자리
      // 4.4·10.6·13.3% 높이인데 예전 테두리는 6.7·9.2·11.9%로 경계가 딱딱했다(이 값은 약 5·10·13%). 띠가 넓어진 만큼 파장별 반지름 차 0.02 → 0.03,
      // 비친 빛 1.2 → 1.1. 확대 A/B 147에서 판정자 둘이 '테두리 안쪽의 청록·바깥 주황 색 갈라짐', '가장자리로 어둡게 떨어짐'을 레퍼런스에 가깝다고 골랐다. 경통에 비친 빛은 밝은 빛이 닿은
      // 모서리에서만 따뜻하게 번지게 한다(uGlowNear: 좁은 번짐 B+C, 예전 C+D는 화면 폭의 10~20%까지 퍼진 빛이라 어두운 땅과 총 옆 모서리까지 주황으로 빛났다,
      // A/B 145 판정 하나 '덧씌운 필터'). 가려진 곳의 바닥 빛은 갈색(1.35, 1, 0.6) → 거의 무채. 파장별 반지름 차(0.02)는 그대로다. 무채로 줄인 빌드는
      // '밝은 장면인데도 테두리가 고른 회색이라 렌즈가 빛에 반응하지 않는 것처럼'(A/B 145 판정 셋) 보였다
      uRimTint: { value: new THREE.Vector3(1.04, 1.0, 0.95) }, uNoiseC: { value: 1 }, uCAPow: { value: 3 }, uRimNoise: { value: 0.35 }, uGlowWide: { value: 0 }, uGlowNear: { value: 1 },
    });
    this.mNearPrep = pass(NEARPREP_FS, { tScene: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uNearZ: { value: 0 }, uNear: { value: 0.04 }, uFar: { value: 420 }, uSel: { value: 0 } });
    this.mNearBlur = pass(NEARBLUR_FS, { tIn: { value: null }, uDir: { value: new THREE.Vector2() }, uSigma: { value: 1 } });
    this.rtNear = [new THREE.WebGLRenderTarget(4, 4, HF), new THREE.WebGLRenderTarget(4, 4, HF)];
    this.rtFar = [new THREE.WebGLRenderTarget(4, 4, HF), new THREE.WebGLRenderTarget(4, 4, HF)];
    this.mAO = pass(AO_FS, { tDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uInvProj: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2() }, uFrame: { value: 0 } });
    this.rtAO = [new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }), new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false })];
    this.mAOBlur = pass(AOBLUR_FS, { tIn: { value: null }, tDepth: { value: null }, uInvProj: { value: new THREE.Matrix4() }, uDir: { value: new THREE.Vector2() } });
    this.aoEnabled = true;
    this.mCodec = pass(CODEC_FS, { tIn: { value: null }, uRes: { value: new THREE.Vector2() }, uQ: { value: 0.2 }, uSharp: { value: 0.45 }, uDQ: { value: 1 }, uChromaBlk: { value: 0.75 } });
    this.ping = 0; this.frame = 0; this.init = true;
    this.scale = 1;
    this.rtPix = RT_PIX;   // 살펴보기(__bc.postTune)가 바꿀 수 있다
    this.params = { key: 0.2, blur: 1, flash: 0, rim: new THREE.Vector2(), hit: 0, dead: 0, zoomBlur: 0, blurVec: new THREE.Vector2(), q: 0.2 };
  }

  setSize(w, h, scale) {
    this.w = w; this.h = h; this.scale = scale;
    const sw = Math.max(4, Math.floor(w * scale * this.rtPix)), sh = Math.max(4, Math.floor(h * scale * this.rtPix));
    this.rtScene.setSize(sw, sh);
    // 번짐 사슬은 화각 기준 크기로 둔다(렌더 타깃 화소 수 RT_PIX와 따로). 흐림 커널이 화소 단위라, 렌더 타깃을 따르면
    // 화면에서 번짐 반지름이 1.25/1.1배 넓어진다(critic 56 판정 하나의 '밝은 곳마다 넓게 퍼지는 빛 번짐')
    let bw = Math.floor(w * scale * OVERSCAN / 4), bh = Math.floor(h * scale * OVERSCAN / 4);
    for (const pair of this.rtB) { pair[0].setSize(bw, bh); pair[1].setSize(bw, bh); bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); }
    this.rtCam.forEach(rt => rt.setSize(w, h));
    for (const rt of [...this.rtNear, ...this.rtFar]) rt.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2));
    this.rtAO.forEach(rt => rt.setSize(Math.max(2, sw >> 1), Math.max(2, sh >> 1)));
    this.mCam.uniforms.uAspect.value = w / h;
    this.mCam.uniforms.uRtH.value = sh / OVERSCAN;
    // 가운데 배율: 예전 2차 왜곡(계수 0.32, 모서리 기준 0.62)과 같게 둔다. 화면비마다 같은 식이다
    this.mCam.uniforms.uNorm.value = 1 + 0.32 * 0.25 * ((w / h) ** 2 + 1) * 0.62;
    this.mCodec.uniforms.uRes.value.set(w, h);
  }

  // 주변부 흐림(탭 14개)은 낮은 품질에서 끈다. 끄면 예전처럼 한 번 읽고 색수차만 둔다
  setFieldBlur(on) { this.mCam.uniforms.uFB.value = on ? FIELD_BLUR : 0; }

  run(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }

  render(scene, camera, dt) {
    const R = this.r, P = this.params, gt = this.gt || { mark() {} };
    gt.mark('장면');
    R.setRenderTarget(this.rtScene); R.render(scene, camera);
    gt.mark('노출·번짐');
    this.sceneCalls = R.info.render.calls; this.sceneTris = R.info.render.triangles;
    // 노출 측정
    const a0 = this.rtAdapt[this.ping], a1 = this.rtAdapt[1 - this.ping];
    this.mLum.uniforms.tScene.value = this.rtScene.texture; this.mLum.uniforms.tPrev.value = a0.texture; this.mLum.uniforms.uInit.value = this.init ? 1 : 0; this.run(this.mLum, this.rtLum);
    this.mAdapt.uniforms.tLum.value = this.rtLum.texture; this.mAdapt.uniforms.tPrev.value = a0.texture; this.mAdapt.uniforms.uDt.value = dt; this.mAdapt.uniforms.uInit.value = this.init ? 1 : 0;
    this.run(this.mAdapt, a1); this.init = false;
    const adapt = a1.texture;
    // 번짐
    this.mBright.uniforms.tScene.value = this.rtScene.texture; this.mBright.uniforms.tAdapt.value = adapt; this.mBright.uniforms.uKey.value = P.key;
    this.mBright.uniforms.uTexel.value.set(1 / this.rtScene.width, 1 / this.rtScene.height);
    this.run(this.mBright, this.rtB[0][0]);
    for (let i = 0; i < this.rtB.length; i++) {
      const [A, B] = this.rtB[i];
      if (i > 0) { this.mBlur.uniforms.tIn.value = this.rtB[i - 1][0].texture; this.mBlur.uniforms.uDir.value.set(0, 0); this.run(this.mBlur, A); }
      this.mBlur.uniforms.tIn.value = A.texture; this.mBlur.uniforms.uDir.value.set(1 / A.width, 0); this.run(this.mBlur, B);
      this.mBlur.uniforms.tIn.value = B.texture; this.mBlur.uniforms.uDir.value.set(0, 1 / A.height); this.run(this.mBlur, A);
    }
    // 차폐
    gt.mark('차폐');
    if (this.aoEnabled) {
      const A = this.mAO.uniforms; A.tDepth.value = this.rtScene.depthTexture; A.uProj.value.copy(camera.projectionMatrix); A.uInvProj.value.copy(camera.projectionMatrixInverse);
      A.uRes.value.set(this.rtAO[0].width, this.rtAO[0].height); A.uFrame.value = this.frame % 64;
      this.run(this.mAO, this.rtAO[0]);
      const B = this.mAOBlur.uniforms; B.tDepth.value = this.rtScene.depthTexture; B.uInvProj.value.copy(camera.projectionMatrixInverse);
      B.tIn.value = this.rtAO[0].texture; B.uDir.value.set(1 / this.rtAO[0].width, 0); this.run(this.mAOBlur, this.rtAO[1]);
      B.tIn.value = this.rtAO[1].texture; B.uDir.value.set(0, 1 / this.rtAO[0].height); this.run(this.mAOBlur, this.rtAO[0]);
    }
    // 렌즈 바로 앞의 층(가늠자 고리): 가까운 층과 나머지를 1/4 해상도로 골라 같은 반지름으로 흐린다. 꺼져 있으면 건너뛴다
    if (P.nearR > 0) {
      gt.mark('가까운 층');
      const NP = this.mNearPrep.uniforms, NB = this.mNearBlur.uniforms;
      NP.tScene.value = this.rtScene.texture; NP.tDepth.value = this.rtScene.depthTexture; NP.uTexel.value.set(1 / this.rtScene.width, 1 / this.rtScene.height);
      NP.uNearZ.value = P.nearZ; NP.uNear.value = camera.near; NP.uFar.value = camera.far;
      // 착란원 반지름(화면 높이 기준) → 1/4 해상도의 화소. 원반을 가우스로 바꾸면 σ는 반지름의 절반쯤이다
      NB.uSigma.value = Math.max(0.5, 0.5 * P.nearR / OVERSCAN * this.rtNear[0].height);
      for (const [pair, sel] of [[this.rtNear, 0], [this.rtFar, 1]]) {
        NP.uSel.value = sel; this.run(this.mNearPrep, pair[0]);
        NB.tIn.value = pair[0].texture; NB.uDir.value.set(1 / pair[0].width, 0); this.run(this.mNearBlur, pair[1]);
        NB.tIn.value = pair[1].texture; NB.uDir.value.set(0, 1 / pair[0].height); this.run(this.mNearBlur, pair[0]);
      }
    }
    // 렌즈 + 센서
    const U = this.mCam.uniforms;
    U.tNear.value = this.rtNear[0].texture; U.tFar.value = this.rtFar[0].texture;
    U.tAO.value = this.rtAO[0].texture; U.uAOAmt.value = this.aoEnabled ? 1.0 : 0.0;
    const cur = this.rtCam[this.ping], prev = this.rtCam[1 - this.ping];
    U.tScene.value = this.rtScene.texture; U.tBloomA.value = this.rtB[0][0].texture; U.tBloomB.value = this.rtB[1][0].texture; U.tBloomC.value = this.rtB[2][0].texture; U.tBloomD.value = this.rtB[3][0].texture; U.tBloomE.value = this.rtB[4][0].texture;
    U.tAdapt.value = adapt; U.tPrev.value = prev.texture; U.tDepth.value = this.rtScene.depthTexture; U.uNear.value = camera.near; U.uFar.value = camera.far;
    U.uBlur.value.copy(P.blurVec); U.uBlurAmt.value = P.blur; U.uZoomBlur.value = P.zoomBlur * P.blur;
    U.uKey.value = P.key; U.uFlash.value = P.flash; U.uRimShift.value.copy(P.rim); U.uHit.value = P.hit; U.uDead.value = P.dead;
    U.uNearR.value = P.nearR || 0; U.uNearZ.value = P.nearZ || 0;
    U.uFrame.value = (this.frame++ % 997); U.uTime.value += dt;
    U.uGhost.value = Math.min(0.3, 0.06 + P.blurVec.length() * 3.5 * P.blur);
    gt.mark('렌즈·센서');
    this.run(this.mCam, cur);
    gt.mark('압축');
    // 압축
    this.mCodec.uniforms.tIn.value = cur.texture; this.mCodec.uniforms.uQ.value = P.q;
    this.run(this.mCodec, null);
    this.ping = 1 - this.ping;
  }

  resetExposure() { this.init = true; }
}
