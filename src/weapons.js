// 1인칭 총과 팔: 절차 모델, 반동·흔들림·재장전 애니메이션 (매번 조금씩 다르게)
import * as THREE from 'three';
import { bcMaterial, markEdges, HAND_CAPS } from './materials.js';
import { noise1 } from './rng.js';
import { fabricMaps, foldSurfaceMaps } from './fabric.js';
import { simTube, tubeToPositions } from './cloth.js';
import { buildScope, SCOPE } from './scope.js';
import { buildIronSights } from './ironsight.js';
import { bakeSelfOcclusion } from './selfocc.js';
import { Carry } from './carry.js';
import { rbox, part, cylPart, wearTexture, MICRO, pocketBox, pocketLiner } from './parts.js';
import { buildAK, buildScar, rifleMaterials, rifleGrip } from './rifles.js';
import { createHand, makeSkeleton, fitGrasp, rbox as gripBox, setPose, lerpPose, CUFF_PIVOT, ARM_R, FORE_LEN, RIDE_MAX, capsulesWorld } from './hands.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// 소매(팔뚝): 팔꿈치(y 0)에서 손목(y 1)까지. 반지름은 실제 치수(m)이고 길이만 placeLimb가 늘린다.
// 팔뚝 단면은 납작한 타원(가로가 넓다)이고 팔꿈치 쪽 3분의 1이 근육으로 부푼다. 소매는 팔보다 1.5~2 cm 헐겁다.
// 주름(2026-11-17 다시 씀): 이전 주름은 손목 쪽 고리만 1.3 cm였고 팔 전체의 주름은 4.5 mm라, 렌즈 앞 흐림을 걷어도 화면에서는 매끈한 원통이었다.
//  ① 손목 쪽 겹친 주름: 장갑 소맷부리가 소매를 밀어 올려 생긴다. 고리가 비스듬하고 둘레를 다 돌지 않고 끊긴다(깊이 최대 1.8 cm, 골이 날카롭고 마루가 둥글다)
//  ② 비틀린 큰 주름 두 줄: 소총을 받친 팔뚝이 안으로 돌아(회내) 팔꿈치에서 손목으로 감겨 내려온다(깊이 1.5 cm)
//  ③ 팔꿈치 쪽 접힘(깊이 1 cm) ④ 처짐: 헐거운 천이 한쪽으로 늘어진다 ⑤ 솔기: 팔 바깥쪽을 따라 박음질한 두 겹 솔기(폭 6 mm, 2 mm 솟음)와 양옆 박음질 골
// 접힌 골과 솔기 옆은 정점 색으로 어둡게 칠한다(천이 겹친 그늘, 화면 공간 차폐는 0.7 m 안을 건너뛴다)
// 끝단(받침손 묶음, 2026-11-28, hem = 팔뚝 소매): 손목 쪽 끝은 천이 모인 결과가 아니라 지은 형상이다. 장갑 소맷부리 위에 두 겹으로 접어 박은 단(폭 3 cm)이
//  팔 + 7.5 mm로 조여 있고(장갑 소맷부리와 4.9 mm 넘게 떨어진다), 그 앞 4 cm에서 헐거운 소매가 잔주름으로 모여 단으로 들어간다. 단 바깥쪽에는 조임 탭
//  (2.4 × 2.5 cm, 2.5 mm 솟음, 가운데 벨크로 판)이 붙는다. 단의 양 가장자리에 박음질 줄이 있다. 이전 끝은 겹친 고리 주름이 가장 깊고(1.8 cm) 끝이 나팔처럼
//  벌어져, 접힌 손목 위에서 '주먹' 같은 덩어리가 됐다(확대 쌍 19·22~26, A/B 79~116의 '장갑에 손가락이 없다'는 대부분 이 끝을 본 말이다)
// 소매 주름 함수(장갑과 소매 표면 묶음, 2026-11-28): 둘레 각 a(라디안, atan2(z, x))와 길이 자리 y(0 팔꿈치 ~ 1 손목)에서 반지름 r, 정점 색 c와
//  표면 층(fabric.js foldSurfaceMaps)이 쓰는 성분을 돌려준다. 형상(꼭짓점, 둘레 2 mm·길이 2.5 mm 간격)과 표면 층(0.5 mm 화소)이 같은 함수를 써서
//  표면 층의 골 선이 형상의 골을 따른다. 꼭짓점만으로는 고리 주름의 뾰족한 골(|sin|^0.35의 첨점)과 폭 0.8 mm의 박음질이 꼭짓점 사이에서 사라졌다
function sleeveField(rElbow, rWrist, seed, hem = false) {
  const HEM = 1 - 0.030 / FORE_LEN, GATHER = 1 - 0.070 / FORE_LEN, TAB0 = 1 - 0.027 / FORE_LEN, TAB1 = 1 - 0.003 / FORE_LEN;
  const rArm = (y) => ARM_R.wrist + (ARM_R.elbow - ARM_R.wrist) * (1 - y), ln = (y, y0, w) => Math.exp(-Math.pow((y - y0) * FORE_LEN / w, 2));
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const aSeam = (seed * 1.7) % (Math.PI * 2) - Math.PI, aDown = aSeam + 2.2;
  const angD = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
  const aTab = aSeam + 0.55;
  return (a, y) => {
    let r = (rElbow + 0.004) + (rWrist + 0.006 - rElbow - 0.004) * Math.pow(y, 0.8);
    r *= 1 + 0.07 * Math.exp(-Math.pow((y - 0.22) / 0.18, 2));
    const rBase = r, wHem = hem ? sm(HEM - 0.004, HEM + 0.004, y) : 0, wG = hem ? Math.pow(sm(GATHER, HEM, y), 1.3) : 0;
    const wW = sm(0.5, 0.92, y) * (1 - wHem), wE = 1 - sm(0.0, 0.3, y), wMid = sm(0.05, 0.3, y) * (1 - sm(0.75, 0.95, y));
    // ① 손목 쪽 겹친 주름
    const ph = y * 24 + Math.sin(a * 2 + seed) * 1.5 + Math.sin(a * 3 - seed * 1.7) * 0.8 + noise1(a * 1.9 + y * 4 + seed * 3, 11) * 1.6;
    const ringS = Math.sin(ph), ring = Math.pow(Math.abs(ringS), 0.35) - 0.68;
    const ringAmp = 0.018 * (0.45 + 0.55 * (0.5 + 0.5 * noise1(a * 2.3 + y * 6 + seed, 23))) * wW;
    // ② 비틀린 큰 주름: 마루는 넓고 골은 좁다
    const tw = 0.5 + 0.5 * Math.sin(a * 2 + y * 7.5 + seed * 2.1 + 0.9 * noise1(y * 5 + seed, 37));
    const twist = Math.pow(tw, 0.55) - 0.62;
    const tw2 = Math.sin(a * 5 - y * 17 + seed + noise1(a * 3 + y * 9, 41) * 1.2);
    // ③ 팔꿈치 쪽 접힘
    const elbS = Math.sin(y * 30 + a * 1.5 + seed * 0.3 + noise1(a * 2 + seed, 53)), elb = Math.pow(Math.abs(elbS), 0.45) - 0.64;
    // ④ 처짐
    const sag = Math.pow(Math.max(0, Math.cos(angD(a, aDown))), 2);
    // ⑤ 솔기
    const ds = angD(a, aSeam), seam = Math.exp(-Math.pow(ds / 0.05, 2)), stitch = Math.exp(-Math.pow((Math.abs(ds) - 0.085) / 0.022, 2));
    r += ring * ringAmp + twist * 0.015 * (0.35 + 0.65 * wMid) + tw2 * 0.0022 + elb * 0.010 * wE + sag * 0.006 * (1 - 0.6 * wW)
      + seam * 0.002 - stitch * 0.0009;
    r += Math.sin(a * 2 + seed * 0.7) * 0.0025;
    if (!hem && y > 0.965) r += (y - 0.965) * 0.22 + Math.sin(a * 4 + seed) * 0.0012;
    // 끝단: 헐거운 소매(rBase + 주름)가 모이는 자리에서 조인 반지름으로 줄고, 주름은 잔주름(둘레 14개, 2.5 mm)으로 바뀌며 단 안에서 없어진다
    let tabW = 0, patch = 0, pleatS = 0;
    if (hem) {
      pleatS = Math.sin(a * 14 + seed * 3 + noise1(a * 4 + seed, 61) * 1.4);
      const rH = rArm(y) + 0.0075, folds = r - rBase, pleat = (Math.pow(0.5 + 0.5 * pleatS, 0.6) - 0.6) * 0.0025;
      r = rBase + (rH - rBase) * wG + folds * (1 - wG) + pleat * wG * (1 - wHem);
      r += 0.0015 * wHem + 0.0012 * sm(1 - 0.006 / FORE_LEN, 1, y);   // 두 겹 단과 접힌 가장자리
      const dt = Math.abs(angD(a, aTab));
      tabW = (1 - sm(0.26, 0.34, dt)) * sm(TAB0 - 0.002, TAB0 + 0.004, y) * (1 - sm(TAB1 - 0.004, TAB1 + 0.002, y));
      patch = (1 - sm(0.17, 0.21, dt)) * sm(TAB0 + 0.012, TAB0 + 0.018, y) * (1 - sm(TAB1 - 0.018, TAB1 - 0.012, y));
      r += 0.0025 * tabW;
    }
    // 골의 그늘: 접힘이 깊을수록 어둡다. 솔기 옆 박음질 골도 어둡다
    const valley = Math.max(0, -ring) * (ringAmp / 0.018) * 1.4 + Math.max(0, -twist) * 0.9 * (0.35 + 0.65 * wMid) + Math.max(0, -elb) * wE * 1.1 + Math.max(0, -tw2) * 0.12;
    // 마루는 조금 밝다(바래고 닳은 천). 평균은 1 근처라 재질 표의 반사율은 그대로다
    const crest = Math.max(0, twist) * (0.35 + 0.65 * wMid) + Math.max(0, ring) * (ringAmp / 0.018) * 0.6;
    const c = Math.max(0.35, 1 - valley * 0.95) * (1 - stitch * 0.25) * (1 + seam * 0.06) * (1 + crest * 0.18);
    // 끝단의 그늘: 단은 두 겹이라 조금 어둡고, 양 가장자리 박음질 줄과 탭 가장자리는 골이다. 탭 가운데 벨크로 판은 더 어둡다
    const hemC = hem ? (1 - 0.08 * wHem) * (1 - 0.28 * Math.max(ln(y, HEM + 0.003 / FORE_LEN, 0.0012), ln(y, 1 - 0.005 / FORE_LEN, 0.0012)) * (1 - tabW))
      * (1 - 0.25 * tabW * (1 - patch) * Math.max(0, 1 - Math.abs(tabW - 0.5) * 2)) * (1 - 0.3 * patch) : 1;
    return {
      r, c: c * hemC, cFold: c, ringS, ringW: (ringAmp / 0.018), tw, twW: 0.35 + 0.65 * wMid, elbS, wE, pleatS, pleatW: wG * (1 - wHem), ds, sag, crest, patch, hem, hemW: wHem,
      hemD1: (y - (HEM + 0.003 / FORE_LEN)) * FORE_LEN, hemD2: (y - (1 - 0.005 / FORE_LEN)) * FORE_LEN,
    };
  };
}
function sleeveGeo(rElbow, rWrist, seed, hem = false) {
  const g = new THREE.CylinderGeometry(1, 1, 1, 120, 110, true); g.translate(0, 0.5, 0);
  const F = sleeveField(rElbow, rWrist, seed, hem);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), fold = new Float32Array(p.count), rest = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), f = F(Math.atan2(z, x), y);
    p.setXYZ(i, x * f.r * 1.06, y, z * f.r * 0.94);
    fold[i] = f.cFold; rest[i] = f.c / f.cFold;
  }
  // 골의 그늘은 둘레 한 바퀴마다 평균 1로 맞춘다(파지법 묶음, 2026-11-29, 검사 (l)②). 마루와 골의 차이는 그대로 두고 둘레의 평균만 1로 되돌린다.
  //  전에는 소매 전체의 평균만 1 근처였고, 손목 쪽 겹친 주름이 깊은 띠는 둘레 평균이 1보다 어두웠다. 팔뚝을 총 방향으로 돌린 뒤(alongGun)
  //  화면에 남는 소매가 그 손목 쪽 띠라서, 가까운 바닥과 마당 시점의 소매 실효 반사율이 재질 표의 0.73·0.79배로 떨어졌다(기준 0.75~1.25).
  //  끝단의 두 겹 단, 박음질 줄, 탭과 벨크로 판의 그늘(재질이 다른 자리)은 이 맞춤 밖에 두어 그대로 곱한다
  const ROW = 121;   // CylinderGeometry(…, 120, 110): 한 둘레의 꼭짓점 수(120 + 이음매 1)
  for (let r0 = 0; r0 < p.count; r0 += ROW) {
    let m = 0; for (let i = r0; i < r0 + ROW; i++) m += fold[i]; m /= ROW;
    for (let i = r0; i < r0 + ROW; i++) col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = (fold[i] / m) * rest[i];
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.userData.field = F;   // 표면 층(Viewmodel의 소매 재질)이 같은 주름 함수로 세부 지도를 굽는다
  return g;
}
// 천 소매(장갑 묶음, 2026-11-26): sleeveGeo의 사인 주름 대신 천 관을 늘어뜨리고 밀어 쌓는다(cloth.js).
//  판정자와 critic이 '손가락 없이 부푼 장갑'이라 부른 것은 소매 끝이다(화면의 소매 약 10%, 장갑 0.4~1.4%). 그 덩어리는 둘레를 같은 간격으로 도는 둥근 고리였다.
//  'fore': 팔꿈치 쪽 끝(y 0, 팔꿈치 공에 닿는다)과 손목 쪽 끝(y 1, 장갑 소맷부리를 조인 소맷부리)을 붙든다. 'up': 어깨 쪽 끝과 팔꿈치 쪽 끝.
//  천의 쉰 반지름은 이전 소매의 바탕 반지름과 같은 식이고, 천 속의 몸은 팔뿐이다. 팔뚝은 hands.js ARM_R(소매 끝 3.1 cm → 팔꿈치 4.2 cm), 위팔 5.0 → 4.4 cm.
//  팔뚝 소매 속에는 장갑 소맷부리도 들어 있다(손목 뒤 12 cm까지). 소맷부리는 같은 ARM_R로 팔 안에 지어져(hands.js armRoom) 천이 팔에 얹혀도 뚫고 나오지 않는다.
//  지난 경과(2026-11-26): 소맷부리가 팔보다 굵었을 때 111(팔만 몸)은 손목 쪽으로 가늘어지는 소매로 이겼지만(24–8) 소맷부리가 천을 2~3 mm 뚫고 나와
//  '소매 위의 검은 점'이 됐고, 소맷부리를 몸에 넣은 112는 좁은 틈에서 천이 같은 간격의 나선으로 좌굴했고(1–34), 천을 소맷부리 위로 올린 113은
//  손목이 굵어져 혹과 턱이 생겼다(5–15). 그래서 천이 아니라 소맷부리를 팔에 맞췄다(2026-11-28).
//  중력은 관 좌표의 −z다: placeLimb가 +y를 팔 방향으로 가장 짧게 돌리므로, 앞을 향한 팔에서 관의 +z가 위를 향한다.
//  꼭짓점 순서는 sleeveGeo와 같아(120 × 110) sleeveCap이 그대로 끝을 막는다.
//  지금은 꺼 두었다(window.__clothOpt = { on: true }로 켠다. 나머지 값은 천 값 덮어쓰기, 살펴보기용). 소맷부리를 팔에 맞춘 뒤에도 끝 A/B에서 기준선을 넘지 못했다:
//  114 3–12(큰 S자 꼬임, '꼬인 밧줄'), 115 9–30(풀이 순서를 뒤집어 큰 꼬임은 없앴지만 '끝이 고깔·양말처럼 솟아 손이 없다'). 기준선의 함수 소매는
//  끝이 두툼하게 뭉쳐 판정자가 그 끝을 '레일을 쥔 주먹'으로 읽는다. 천 소매는 끝이 가늘어지며 솟아 손으로 읽히지 않는다(PROGRESS 2026-11-28)
export const clothOn = () => !!(typeof window !== 'undefined' && window.__clothOpt && window.__clothOpt.on);
function* clothSleeveGeo(kind, rElbow, rWrist, seed) {
  const over = (typeof window !== 'undefined' && window.__clothOpt) || {};
  if (!clothOn()) return sleeveGeo(rElbow, rWrist, seed, kind === 'fore');
  // cuff: 손목 쪽 끝을 바탕 반지름보다 조인 만큼(팔뚝은 장갑 소맷부리를 감싼 소맷부리 4.6 cm. 조이지 않으면 처진 천 끝에서 나팔처럼 벌어졌다, 살펴보기 g1)
  const S = kind === 'fore' ? { L: FORE, bE: ARM_R.elbow, bW: ARM_R.wrist, cuff: -0.010 } : { L: UPPER, bE: 0.050, bW: 0.044, cuff: 0 };
  const rE = rElbow + 0.004 + (over[kind + 'Grow'] ?? 0), rW = rWrist + 0.006 + (over[kind + 'Grow'] ?? 0) + (over[kind + 'Cuff'] ?? S.cuff);
  const rRest = (t) => (rE + (rW - rE) * Math.pow(t, 0.8)) * (1 + 0.07 * Math.exp(-Math.pow((t - 0.22) / 0.18, 2)));
  const rBody = (t) => S.bE + (S.bW - S.bE) * t;
  const sim = yield* simTube({ L: S.L, rRest, rBody, seed, ...over });
  const g = new THREE.CylinderGeometry(1, 1, 1, 120, 110, true); g.translate(0, 0.5, 0);
  const { pos, shade } = tubeToPositions(sim, 120, 110);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  // 솔기: 팔 바깥쪽을 따라 박음질한 두 겹 솔기(폭 6 mm, 2 mm 솟음)와 양옆 박음질 골. 천이 접힌 자리를 그대로 따라간다
  const aSeam = (seed * 1.7) % (Math.PI * 2) - Math.PI;
  for (let i = 0; i < p.count; i++) {
    let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const a = Math.atan2(z, x); let ds = a - aSeam; while (ds > Math.PI) ds -= Math.PI * 2; while (ds < -Math.PI) ds += Math.PI * 2;
    const seam = Math.exp(-Math.pow(ds / 0.05, 2)), stitch = Math.exp(-Math.pow((Math.abs(ds) - 0.085) / 0.022, 2)), rr = Math.hypot(x, z) || 1;
    const k = 1 + (seam * 0.002 - stitch * 0.0009) / rr; x *= k; z *= k;
    p.setXYZ(i, x, y, z);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = shade[i] * (1 - stitch * 0.25) * (1 + seam * 0.06);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
// 두 점 사이를 잇는 원기둥(팔)
function limb(mat, r0, r1, wrinkle = 0) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, 16, wrinkle ? 14 : 1); g.translate(0, 0.5, 0);
  if (wrinkle) {
    // 소매 주름: 길이 방향으로 불규칙한 접힘과 비대칭
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
      const k = 1 + wrinkle * (0.2 * Math.sin(y * 31 + a * 2.0) * Math.sin(a * 3 + y * 7) + 0.13 * Math.sin(y * 57 + a * 5) + 0.07 * Math.sin(y * 113 + a * 9) + 0.12 * Math.cos(a - 0.6));
      p.setXYZ(i, x * k, y, z * k * 1.12);
    }
    g.computeVertexNormals();
  }
  return new THREE.Mesh(g, mat);
}
// 소매 끝 막이(소매 속 묶음, 2026-11-25). 소매는 양끝이 열린 원통이라 끝이 렌즈 쪽으로 열리면 안쪽 뒷면(빛을 못 받아 검다)이 원반처럼 보였다
// (A/B 90 '장갑 가운데가 검은 구멍', 재장전에서 화면의 3%, 파쿠르 짚기에서 위팔 어깨 끝이 10%). 실제 소매 속에는 팔이 있고 끝단은 안으로 접힌다.
// sleeveGeo가 만든 원통의 한 행(row: 0이 y 1 손목 끝, 110이 y 0)의 꼭짓점을 그대로 테두리로 삼아(틈이 없다) 가운데로 오목하게(depth, 길이 비) 들어가는 판을 만든다.
// 가운데로 갈수록 그늘(정점 색)이다. face +1이면 +y(손목 쪽)를, −1이면 −y(어깨 쪽)를 향한다
// 판은 소매 몸통 안에만 있어야 한다(장갑 묶음, 2026-11-26): 가장자리에서 rf1까지는 끝 평면(y0)에 평평하게 들어가고 그 안쪽만 오목하다.
//  rf1은 끝에서 depth 안에 있는 소매가 축에 가장 가까이 오는 거리(rMin)의 0.95배 안이다. 천 소매는 윗면이 팔에 얹혀 끝단(조인 소맷부리)보다 가늘어져서,
//  가장자리부터 비스듬히 들어가던 판(0.66배 자리에서 깊이 0.45)이 그 윗면 밖으로 나와 판의 뒷면이 보였다(check (소1) 권총 재장전 0.12%)
function sleeveCap(sg, row, face, depth) {
  const p = sg.attributes.position, seg = 120, base = row * (seg + 1), y0 = p.getY(base);
  let rimMax = 0, rMin = Infinity;
  for (let i = 0; i < seg; i++) rimMax = Math.max(rimMax, Math.hypot(p.getX(base + i), p.getZ(base + i)));
  for (let v = 0; v < p.count; v++) if (Math.abs(p.getY(v) - y0) <= depth * 1.05) rMin = Math.min(rMin, Math.hypot(p.getX(v), p.getZ(v)));
  const rf1 = Math.min(0.66, (0.95 * rMin) / rimMax);
  // [반지름 비, 깊이 비, 밝기]. 함수로 그린 소매(지금 쓰는 것)는 2026-11-25의 판 그대로다
  const RINGS = clothOn() ? [[1, 0, 0.82], [rf1, 0, 0.6], [rf1 * 0.52, 0.6, 0.46], [0, 1, 0.38]] : [[1, 0, 0.82], [0.66, 0.45, 0.6], [0.34, 0.8, 0.46], [0, 1, 0.38]];
  const pos = [], col = [], uv = [], idx = [];
  for (const [rf, df, c] of RINGS) {
    for (let i = 0; i < (rf ? seg : 1); i++) {
      const x = p.getX(base + i), z = p.getZ(base + i);
      pos.push(x * rf, y0 - face * depth * df, z * rf); col.push(c, c, c); uv.push(i / seg, df);
    }
  }
  for (let q = 0; q < RINGS.length - 1; q++) {
    const a = q * seg, b = (q + 1) * seg, last = q === RINGS.length - 2;
    for (let i = 0; i < seg; i++) {
      const i1 = (i + 1) % seg, tri = (u, v, w) => (face > 0 ? idx.push(u, v, w) : idx.push(u, w, v));
      if (last) tri(a + i, a + i1, b);
      else { tri(a + i, a + i1, b + i1); tri(a + i, b + i1, b + i); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const _up = V(0, 1, 0), _d = V(0, 0, 0), _q = new THREE.Quaternion();
function placeLimb(m, a, b) {
  _d.subVectors(b, a); const L = _d.length();
  m.position.copy(a); _q.setFromUnitVectors(_up, _d.divideScalar(L)); m.quaternion.copy(_q); m.scale.set(1, L, 1);
}

// 총기 표면: 모서리 마모, 긁힘, 손때 (캔버스)
// 뷰모델 재질 표(총과 장갑 표면 세션, 2026-11-15). 실제 재질의 반사율(선형), 거칠기, 정반사를 그대로 쓴다.
// 이전 값은 지적마다 눈으로 정했다(12라운드 '검은 덩어리', 16라운드 '회색 플라스틱', 형광등에 번들거림, A/B 35 '빛나는 구슬').
// 그래서 반사율이 숯보다 낮은 1~3%였고, 반사는 실제의 5~30%였다. 밝은 곳에서도 총과 장갑이 실루엣만 남은 까닭이다.
// 이제 값은 아래 범위 안에서만 고친다. 형광등의 번들거림은 반사를 줄여서가 아니라 광원 크기(materials.js bcLightRough)로 막는다.
// 반사율은 검은 장비의 실측 범위에서 아래쪽 값이다. 범위 가운데(폴리머 4.5%, 장갑 5%)로 두었을 때 A/B 라운드 42에서 '연회색 플라스틱', '흰 천'으로 읽혔다.
// 그때의 더 큰 원인은 빛이었다: 입은 사람의 몸이 가리는 빛과 반사가 빠져 있었다(materials.js body).
//  재질                                       반사율  거칠기  정반사
//  검은 폴리머(질감 있는 유리섬유 나일론)            3.5%   0.7    F0 0.04
//  무광 검정 아노다이징(Type III, 리시버·레일·조준경)  3.0%   0.6    F0 0.04
//  인산염 처리 강철(총열·소염기·슬라이드)             4.5%   0.7    F0 0.04 (피막은 금속이 아니다)
//  흑착색 강철(볼트·노브 캡·조정간)                  금속    0.45   F0 0.10
//  어두운 탄색 폴리머(핸드가드·개머리판·탄창)          7.0%   0.7    F0 0.04
//  검은 합성섬유 장갑 천(손등)                       3%     섬유    결 반사. 장갑의 판은 hands.js GLOVE_PANELS(2026-11-27, 검사 (l)이 판마다 견준다):
//    합성 가죽(손바닥, 손가락 안쪽, 손끝)            1.86%  0.52   F0 0.04 (실측 검은 가죽 1.7~1.9%)
//    고무(마디 보호대, 패드, 당김 고리)              1.5%   0.52   F0 0.04 (실측 거친 검은 고무 2.2~3.6%보다 어둡다. BACKLOG '총과 손')
//    네오프렌(소맷부리)                             2.58%  섬유    결 반사
//    벨크로 고리 천(조임 띠)                         3.75%  섬유    결 반사
//  면·폴리 립스탑 소매(짙은 올리브)                   4.5%   섬유    결 반사
// 무광 마감은 광택도가 낮아 거칠기가 0.6~0.7이다. 0.5 안팎으로 두면 렌즈 앞의 총 윗면 전체가 앞쪽 형광등을 비스듬히 비춰 옅은 회색으로 떴다.
// 면 혼방 소매는 미세면 정반사 없이 섬유의 결 반사(sheen)만 둔다(Filament의 천 모델). 결 반사 색은 반사율과 같은 색상이다(세기는 처음 2배, 지금 1.2배. 아래 fiber):
// 염색한 섬유는 빛이 섬유를 지나 나오므로 결 반사도 염료 색을 띤다. 그 모델의 기본값(반사율의 제곱근)은 채널 비를 좁혀 채도를 반으로 줄이고
// 세기가 확산의 4~5배라, 소매가 비스듬한 면마다 빛의 색(푸른 하늘, 형광등)을 띠어 '올리브색을 잃은 푸르스름한 흰색'으로 읽혔다(A/B 43, 실내 세션)
// 천에 거친 정반사(거칠기 0.65~0.8)를 함께 두면 장갑이 옅은 회색 스웨이드처럼, 소매가 옅은 세이지색으로 떴다
const PHYS = { envMapIntensity: 1, specularIntensity: 1 };
// 장갑 손등 천: 반사율 3%. 장갑 묶음(2026-11-25)에서 4.8%로 올려 봤더니 소매(4.5%)와 밝기가 같아져, 밝은 방에서 드러난 장갑이
// 올리브색 소매 옆의 '연회색 원통, 회색 손가락'으로 떴다(A/B 105). 검은 장갑은 소매보다 어두워야 한다. 판의 반사율은 hands.js GLOVE_PANELS(정점 색은 그 값 ÷ 손등 천)
const GLOVE_HEX = '#302f2c';
// 닳는 모서리(materials.js markEdges): 피막이 벗겨져 드러나는 금속의 반사율(강철 0.55, 알루미늄 0.9)과 손에 닳은 자리의 거칠기
const STEEL = [0.55, 0.55, 0.55], ALU = [0.88, 0.89, 0.9];
// 결 반사 세기를 반사율의 2배에서 1.2배로 낮췄다(2026-12-05 손바닥 받침). 손을 돌리자 손등 천과 소매가 가슴 카메라에 스치는 각으로 보여
// 검사 (l) ③(천 전체 실효 반사율 ≤ 표의 1.3배)이 손등 천 1.39·소매 1.33으로 넘었다. 1.2배에서 1.17·1.27(out/dev/grip3/sheen.mjs)
// 장갑은 0.9배(2026-12-08 렌즈 앞 소총과 손): 렌즈 기울기와 함께 낮춤 자세의 기울임을 0.38로 바꾸자(받침손이 보이게) 받침손 손등 천을 더 스치는 각으로 보게 돼
// (l) ③이 손등 천 1.33~1.36·네오프렌 1.27로 넘었다(기울임 0.22 1.17, 0.30 1.31, out/dev/hand/check-*-surface.log). 소매는 1.21이라 1.2배 그대로 둔다
const fiber = (hex, k = 1.2) => ({ envMapIntensity: 1, specularIntensity: 0, sheen: 1, sheenColor: new THREE.Color(hex).multiplyScalar(k), sheenRoughness: 0.6 });
// 천 지도 둘(fabricMaps, 화소마다 fbm)이 한 단계에 1.8초 걸려 로딩 화면이 2.1~2.5초 멈췄다(검사 (로2), 2026-12-06). 지도마다 끊는다(Viewmodel.build의 yield*)
export function* buildMaterials() {
  // 금속 부품은 어두운 회색, 핸드가드와 개머리판과 탄창은 탄색이다. 부품마다 색이 달라야 판정 시트 크기에서 총으로 읽힌다(검은 단색으로 바꿨을 때 "형태가 읽히지 않는 덩어리"로 보였다)
  const blk = wearTexture('#353533', 3), tan = wearTexture('#4c4942', 7), stl = wearTexture('#3c3d3b', 11);
  // 천 표면(fabric.js): 장갑 UV는 바인드 포즈 위치 × 22(hands.js)라 한 칸이 1/22 m, 소매 UV는 둘레(약 0.36 m) × 팔뚝 길이(약 0.26 m)
  yield;
  const gloveF = fabricMaps(GLOVE_HEX, { kind: 'knit', seed: 5 });
  yield;
  const sleeveF = fabricMaps('#3b3d36', { kind: 'ripstop', seed: 9 });
  yield;
  gloveF.repeatFor(1 / 22, 1 / 22); sleeveF.repeatFor(0.36, 0.26);
  const M = {
    // 거칠기: 검은 폴리머와 인산염 강철은 실측 0.4~0.55다. 0.7로 올려 두었던 것은 형광등 반사를 원판으로 넓혀 윗면에 회색 막이 깔렸기 때문인데,
    // 그 원인(원판 반사, 실내 반사가 L1 조도뿐인 것)은 실내 세션에 관 모양 반사와 반사 프로브로 고쳤다. 0.7에서는 밝은 방에서도 창과 천장이 윗면에 맺히지 않아
    // '무광 검은 덩어리'로 읽혔다(A/B 46·48 판정이 광택이 맺힌 쪽을 골랐다). 조준경 몸통은 0.6으로 둔다(0.4에서 '빛나는 구슬', A/B 35)
    polymer: bcMaterial({ map: blk, roughness: 0.42, metalness: 0.0, ...PHYS }, { grime: 0, physical: true, finish: { polish: 0.48, micro: MICRO.polymer }, body: true }),
    steel: bcMaterial({ map: stl, roughness: 0.42, metalness: 0.0, ...PHYS }, { grime: 0, physical: true, finish: { bare: STEEL, polish: 0.42, micro: MICRO.steel }, body: true }),
    // 조준경 몸통: 무광 검정 아노다이징 알루미늄. 거칠기 0.4에서는 원통 윗면에 총구 화염과 창이 작고 밝은 반사점으로 맺혔고
    // 렌즈 앞 초점 흐림이 그것을 둥근 원판으로 퍼뜨려 '빛나는 구슬'로 읽혔다(A/B 라운드 35)
    scopeBody: bcMaterial({ map: wearTexture('#2f3031', 17), roughness: 0.54, metalness: 0.0, ...PHYS }, { grime: 0, physical: true, finish: { bare: ALU, polish: 0.42, micro: MICRO.anodized }, body: true }),
    worn: bcMaterial({ color: 0x59595b, roughness: 0.45, metalness: 1.0, envMapIntensity: 1 }, { grime: 0, finish: { bare: STEEL, polish: 0.42, micro: MICRO.anodized }, body: true }),
    tan: bcMaterial({ map: tan, roughness: 0.45, metalness: 0.0, ...PHYS }, { grime: 0, physical: true, finish: { polish: 0.52, micro: MICRO.polymer }, body: true }),
    // 탄창 자리 안쪽(parts.js pocketLiner): 그늘진 안쪽 면. 검은 폴리머와 같은 셰이더(값만 다르다)에 반사율을 약 1/9로 낮췄다
    cavity: bcMaterial({ map: blk, color: 0x6a6a6a, roughness: 0.8, metalness: 0.0, ...PHYS }, { grime: 0, physical: true, finish: { polish: 0.48, micro: MICRO.polymer }, body: true }),
    glove: bcMaterial({ map: gloveF.map, normalMap: gloveF.normalMap, roughness: 0.8, ...fiber(GLOVE_HEX, 0.9), vertexColors: true }, { grime: 0, physical: true, gloss: true, body: true, surf: 'glove' }),
    sleeve: bcMaterial({ map: sleeveF.map, normalMap: sleeveF.normalMap, roughness: 1.0, ...fiber('#3b3d36'), side: THREE.DoubleSide, vertexColors: true }, { grime: 0, physical: true, body: true }),
  };
  for (const k in M) M[k].name = k;   // 살펴보기(__bc.vmMat)와 검사에서 재질을 이름으로 고른다
  return M;
}

// 소매 하나의 재질(장갑과 소매 표면 묶음, 2026-11-28): 재질 표의 소매(M.sleeve)와 같은 값에 그 소매의 표면 층을 붙인다.
//  노멀 맵은 그 소매의 세부 지도(주름 골의 선, 잔주름, 솔기, 박음질)이고, 반사율 배수(surf)는 셰이더가 정점 색과 함께 곱한다(materials.js BC_SURF_TEX).
//  이전의 립스탑 노멀 맵(4 cm 타일)은 화면에서 꺼도 같았으므로(띠 1~4가 0.03 안) 소매에서는 세부 지도로 바꾼다. 반사율 맵(base 색, 립스탑 얼룩)은 그대로다
function sleeveSurfaceMaterial(M, S) {
  const b = M.sleeve;
  const m = bcMaterial({ map: b.map, normalMap: S.normalMap, roughness: b.roughness, ...fiber('#3b3d36'), side: THREE.DoubleSide, vertexColors: true },
    { grime: 0, physical: true, body: true, surf: S.map });
  // 세부 지도의 노멀을 1.3배로(2026-12-05): 결 반사를 반사율의 1.2배로 낮추자(위 fiber) 결 반사가 드러내던 몫이 줄어, 어두운 권총 장면에서
  //  검사 (표1)의 소매 결이 1.28%에서 1.17%로 기준(1.2%) 밑으로 내려갔다
  m.normalScale.multiplyScalar(1.3);
  m.name = 'sleeve';
  return m;
}

function buildRifle(M) {
  const g = new THREE.Group();
  // 원점 = 권총손잡이 윗부분(오른손 위치). -z가 총구 방향
  // 하부 리시버: 탄창 자리(폭 29 mm, 길이 75 mm)가 밑면에서 46 mm 올라간다. 그 밑에 22 mm 높이의 탄창 입구(벽 4 mm, 아래 끝이 2 mm 벌어진 테)를 단다.
  //  전에는 속이 찬 상자 밑에 탄창이 붙어 있어 탄창을 빼면 매끈한 밑면만 남았다(2026-12-06 사용자 지적, 사진: 탄창을 뺀 실제 소총의 빈 탄창 자리)
  const WELL = { hx: 0.0145, z0: -0.1675, z1: -0.0925 };
  pocketBox(g, M.steel, [0.05, 0.06, 0.28], [0, 0.034, -0.07], { ...WELL, depth: 0.046 });
  pocketBox(g, M.steel, [0.037, 0.022, 0.083], [0, -0.007, -0.13], { ...WELL, depth: 0.022 });
  pocketBox(g, M.steel, [0.041, 0.004, 0.087], [0, -0.016, -0.13], { hx: 0.0155, z0: -0.1685, z1: -0.0915, depth: 0.004 });
  pocketLiner(g, M.cavity, 0, WELL.hx, WELL.z0, WELL.z1, -0.018, 0.05);
  part(g, M.steel, [0.054, 0.052, 0.34], [0, 0.086, -0.09]);            // 상부 리시버
  part(g, M.worn, [0.004, 0.026, 0.07], [0.028, 0.088, -0.06]);         // 배출구 덮개
  cylPart(g, M.steel, 0.012, 0.03, [0.03, 0.09, 0.0], 'x', 10);         // 노리쇠 전진기
  part(g, M.tan, [0.064, 0.07, 0.31], [0, 0.072, -0.385]);              // 핸드가드
  for (let i = 0; i < 7; i++) part(g, M.polymer, [0.012, 0.016, 0.024], [-0.033, 0.072, -0.27 - i * 0.04]); // 구멍 (왼쪽)
  for (let i = 0; i < 7; i++) part(g, M.polymer, [0.012, 0.016, 0.024], [0.033, 0.072, -0.27 - i * 0.04]);
  // 윗면 레일은 상부 리시버 끝(z 0.07)까지 이어진다. 조준경 링 두 개가 그 뒤쪽에 물린다
  for (let i = 0; i < 19; i++) part(g, M.steel, [0.022, 0.008, 0.012], [0, 0.116, 0.066 - i * 0.022]); // 레일 이
  part(g, M.steel, [0.024, 0.006, 0.44], [0, 0.11, -0.14]);
  cylPart(g, M.steel, 0.0095, 0.25, [0, 0.072, -0.66]);                 // 총열
  cylPart(g, M.steel, 0.0135, 0.055, [0, 0.072, -0.805], 'z', 8);      // 소염기
  // 가스 블록은 핸드가드 안에 있다. 가늠쇠와 가늠자는 조준경을 뺐을 때만 단다(ironsight.js, Viewmodel.setOptic)
  part(g, M.steel, [0.036, 0.012, 0.045], [0, 0.114, 0.095]);          // 장전 손잡이
  const scope = buildScope(M);                                          // 고정 4배 조준경 (scope.js)
  g.add(scope.group);
  const iron = buildIronSights(M);                                      // 조준경을 뺐을 때의 가늠자·가늠쇠
  iron.group.visible = false; g.add(iron.group);
  part(g, M.tan, [0.032, 0.105, 0.046], [0, -0.035, 0.035], [-0.32, 0, 0]); // 권총손잡이(아래가 뒤로 누웠다. 이전에는 앞으로 누워 있었다)
  part(g, M.polymer, [0.012, 0.008, 0.06], [0, -0.008, -0.03]);         // 방아쇠울
  part(g, M.steel, [0.004, 0.022, 0.006], [0, 0.002, -0.022], [0.3, 0, 0]); // 방아쇠
  part(g, M.worn, [0.006, 0.012, 0.02], [0.027, 0.04, -0.005]);         // 조정간
  const mag = new THREE.Group();
  // 탄창은 아래로 갈수록 앞(총구 쪽)으로 휜다(이전에는 뒤로 휘어 있었다)
  part(mag, M.tan, [0.027, 0.11, 0.068], [0, -0.05, 0], [0.12, 0, 0]);
  part(mag, M.tan, [0.027, 0.09, 0.064], [0, -0.135, -0.018], [0.32, 0, 0]);
  for (let i = 0; i < 4; i++) part(mag, M.polymer, [0.029, 0.006, 0.05], [0, -0.03 - i * 0.03, -0.002 - i * 0.005], [0.15 + i * 0.05, 0, 0]);
  part(mag, M.polymer, [0.03, 0.014, 0.075], [0, -0.182, -0.035], [0.32, 0, 0]);
  // 급탄 입술: 탄창 윗면은 몸통이 기울어도 수평이다(탄창을 빼 들었을 때 보이는 윗면). 탄창 자리(WELL) 안에 앞뒤로 들어간다
  part(mag, M.steel, [0.022, 0.014, 0.06], [0, 0.002, 0.004]);
  mag.position.set(0, 0.0, -0.133);
  g.add(mag);
  cylPart(g, M.steel, 0.016, 0.22, [0, 0.072, 0.17]);                   // 완충관
  // 개머리판: 견착 거리(방아쇠~개머리판 끝) 0.33 m(13인치). 이전에는 0.386 m(15.2인치)로 조사한 카빈(13.5~13.8인치)보다 길어, 개머리판 끝을 몸에 붙인
  // 자세에서 받침손이 왼쪽 어깨에서 0.72~0.76 m로 멀어졌다. 카빈보다 1.3 cm 짧게 잡은 것은 받침손이 어깨에서 0.65 m 안에 들게 하려는 선택이다(docs/grip-research.md)
  part(g, M.tan, [0.044, 0.088, 0.15], [0, 0.044, 0.214]);
  part(g, M.polymer, [0.046, 0.094, 0.02], [0, 0.044, 0.294]);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.072, -0.83); g.add(muzzle);
  const ejection = new THREE.Object3D(); ejection.position.set(0.03, 0.088, -0.05); g.add(ejection);
  return { name: 'C5', group: g, mag, muzzle, ejection, scope, iron, eyePoint: SCOPE.pupil.clone(),
    charge: V(0, 0.11, 0.12), hg: { y0: 0.037, halfX: 0.035, z0: -0.54, z1: -0.23 },
    // 쥐는 자리(총 기준). 손등 방향, 손가락 방향, 손바닥 가운데가 닿는 점을 정하고 손가락은 닿을 때까지 오므린다(fitGrips)
    //  오른손: 권총손잡이를 오른쪽에서 감싼다. 손등은 바깥(오른쪽 조금 위), 손가락은 손잡이 앞면을 감아 왼쪽으로, 검지는 방아쇠, 엄지는 손잡이 윗부분 왼쪽
    //  왼손(2026-12-05부터): 전통식 손바닥 받침(docs/grip-research.md의 첫 쥐는 법). 손바닥이 핸드가드 아랫면을 받치고(손등이 아래, 바깥으로 조금 기움),
    //  손가락은 앞 오른쪽으로 뻗어 오른쪽 옆을 감아 오르고, 엄지는 왼쪽 옆을 따라 앞으로 눕는다. 팔뚝이 왼쪽 아래에서 올라와 총을 받친다.
    //  사용자 지시('총열 덮개를 왼손이 아래에서 받쳐 주듯이 잡아야 한다', 사진: 손바닥이 핸드가드 밑을 받친 사수)로 바꿨다. 자리(뒤끝 z −0.245, 견착 z −0.33)는 그대로다.
    //  그 전(2026-11-24~12-04)의 왼손: 엄지 걸침 쥐기(C자 쥐기의 중간형). 손바닥이 핸드가드 왼쪽 옆 위쪽에 붙고, 엄지는 윗면 왼쪽을 따라 앞으로,
    //  나머지 손가락은 왼쪽 옆을 감아 내려간다. 손등은 바깥 위(왼쪽, 수평에서 38° 위)를 본다. 손은 핸드가드 뒤끝(총열 고정 너트 둘레, 탄창 삽입구 앞)이라 실제 왼쪽 어깨에서 0.65 m 안에 든다(벽 앞에서 총을 내린 자세 포함).
    //  2026-11-24까지는 핸드가드 윗면을 위에서 덮어 쥐었다(손등이 위, 손가락이 윗면을 넘어 오른쪽 옆으로). 실제 쥐는 법에 없는 모양이고 손목이 어깨에서
    //  0.72~0.76 m라 사람 팔로 닿지 않았다(사용자 플레이 기록 2026-11-24 '총기 파지법이 이상함, 왼손 위치'). 덮어 쥐었던 이유는 A/B 38에서 아래 모서리를
    //  쥔 손이 소매에 가려 '소매가 둥근 마개로 끝난다'고 판정받았기 때문이다. 가슴 카메라는 총보다 위에서 핸드가드 쪽을 내려다보므로 앞으로 뻗은 손은
    //  시선과 거의 나란해 짧게 보인다(실제 가슴 카메라 영상도 같다). 탄창을 쥘 때는 손등이 바깥 아래를 보는 방향(reload)으로 돌린다
    //  2026-11-28(받침손 묶음): 손바닥 자리와 손등 방향은 두고 손을 손바닥 법선 둘레로 SUPPORT_SWIVEL만큼 돌려 손가락이 팔뚝을 따르게 했다(아래 swivelDir)
    // ads: 견착 조준에서는 손바닥 자리와 손등 방향은 그대로 두고 손가락 방향을 수평 가까이(숙임 27° → 6°) 돌린다. 숙인 채로 두면 손목과
    //  장갑 소맷부리(손 축을 따라 7 cm)가 뒤 위로 솟아, 가늠자로 볼 때 조준선(총열 축 위 69 mm)을 가렸다(조준경 빼기와 가늠자 묶음, 2026-11-25)
    //  손바닥 받침은 조준(ads)에서도 같은 손 방향이라 따로 두지 않는다(옆 쥐기는 조준에서 손가락을 수평 가까이 돌렸다)
    //  손등은 아래 바깥(수평 아래 49°), 손바닥 가운데는 아랫면 왼쪽 절반(x −0.024)이다. 손등을 똑바로 아래로 두면 손목이 왼쪽 어깨에서 0.658 m로 멀어졌다(check (받1) 0.65)
    // fire: 견착(경계)과 조준에서 쥐는 자리(견착 파지법 묶음, 2026-12-01. 사용자 피드백 '왼손이 총열 덮개로 오거나 사진 3처럼'). 팔을 뻗어 덮개 뒤끝에서
    //  10 cm 앞(뒤끝 자리보다 8.5 cm 앞)의 왼쪽 옆을 같은 손 방향으로 쥔다. 낮춤·달리기·재장전 시작은 위 palm(덮개 뒤끝)이다. 낮춘 자세는 총이 몸에서 멀어
    //  앞 자리가 팔 밖(0.72 m)이라 자리 하나로는 둘 다 맞출 수 없었다. 두 자리는 총 자세와 같은 무게로 섞는다(update).
    //  처음에는 덮개 옆 아래쪽(높이 0.05)을 쥐게 했는데, 가슴 카메라가 총보다 위에서 내려다보므로 장갑이 덮개에 가려 화면의 0.14%만 남았다((받4) 미달).
    //  조준(ads)에도 이 자리를 쓰게 했더니 팔꿈치가 화면 왼쪽 아래로 들어와 소매 주름이 겹친 덩어리로 보였다(A/B 133의 17-aim-yard, 기준선 승). 조준은 뒤끝 자리 그대로다
    // 손가락은 굽힌 채로 시작한다(가운데 마디 0.9). 곧게 펴서 시작하면 첫 마디가 아랫면에 닿자마자 굽히기를 멈춰 손가락이 핸드가드 밑으로 쟁반처럼 튀어나왔다
    grip: rifleGrip(gripBox([0, 0.072, -0.385], [0.064, 0.07, 0.31], [0, 0, 0], 0.012), V(-0.024, 0.034, -0.245), V(-0.024, 0.034, -0.33)),
    magPos: mag.position.clone() };
}

function buildPistol(M) {
  const g = new THREE.Group();
  const slide = part(g, M.steel, [0.03, 0.032, 0.19], [0, 0.058, -0.06]);   // 슬라이드
  for (let i = 0; i < 6; i++) part(slide, M.polymer, [0.031, 0.024, 0.003], [0, 0, 0.07 + i * 0.006]); // 톱니
  part(g, M.polymer, [0.028, 0.025, 0.16], [0, 0.03, -0.05]); // 프레임
  // 손잡이(아래가 뒤로 누웠다). 속에 탄창 자리(폭 23 mm, 앞뒤 33 mm, 손잡이 축을 따라 밑면에서 65 mm)가 있다(2026-12-06, 위 C5와 같은 까닭).
  //  구멍은 밑판(탄창 group) 윗면 가운데에 맞춰 손잡이 가운데보다 3 mm 뒤에 있다. 앞 손잡이 벽 11.5 mm, 뒤 5.5 mm
  const gp = new THREE.Group(); gp.position.set(0, -0.03, 0.02); gp.rotation.x = -0.26; g.add(gp);
  const PW = { hx: 0.0115, z0: -0.0135, z1: 0.0195 };
  pocketBox(gp, M.polymer, [0.031, 0.11, 0.05], [0, 0, 0], { ...PW, depth: 0.065 });
  pocketLiner(gp, M.cavity, 0, PW.hx, PW.z0, PW.z1, -0.055, 0.01);
  part(g, M.polymer, [0.01, 0.008, 0.045], [0, 0.005, -0.03]);
  part(g, M.steel, [0.006, 0.01, 0.006], [0, 0.079, -0.145]);
  part(g, M.steel, [0.022, 0.01, 0.008], [0, 0.079, 0.025]);
  const mag = new THREE.Group(); part(mag, M.steel, [0.024, 0.02, 0.04], [0, 0, 0]); mag.position.set(0, -0.085, 0.035); g.add(mag);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.058, -0.16); g.add(muzzle);
  const ejection = new THREE.Object3D(); ejection.position.set(0.02, 0.07, -0.03); g.add(ejection);
  return { group: g, mag, muzzle, ejection, slide, sightY: 0.08, magAxis: V(0, Math.cos(0.26), -Math.sin(0.26)),   // 탄창이 들어가는 방향(손잡이 축)
    // 오른손은 손잡이를 감싸고, 왼손은 손잡이 왼쪽 빈자리를 손바닥으로 메우며 오른손 손가락 위를 감싼다(두 엄지는 앞으로)
    grip: (() => {
      const pg = gripBox([0, -0.03, 0.02], [0.031, 0.11, 0.05], [-0.26, 0, 0], 0.008);
      const trig = gripBox([0, 0.012, -0.018], [0.05, 0.026, 0.008], [0.2, 0, 0], 0.003);
      const fist = gripBox([0, -0.04, -0.016], [0.058, 0.075, 0.026], [-0.26, 0, 0], 0.009);
      const frame = gripBox([0, 0.03, -0.05], [0.028, 0.025, 0.16], [0, 0, 0], 0.004);
      return {
        R: { back: V(1, 0.3, 0.1), dir: V(0, -0.257, -0.966), palm: V(0.017, -0.001, 0.0125), boxes: [pg],
          start: { f: [[0.1, -0.05, 0.1, 0.05], [0.1, 0, 0.1, 0.05], [0.1, 0.03, 0.1, 0.05], [0.1, 0.08, 0.1, 0.05]], t: [0.0, 0.3, 0.45, 0.05, 0.05] },
          per: { 0: { boxes: [trig], max: [0.95, 1.3, 0.9] }, 4: { boxes: [pg, frame] } } },
        L: { back: V(-1, 0.15, 0.05), dir: V(0.3, -0.6, -0.75), palm: V(-0.0215, -0.03, 0.012), boxes: [pg, fist],
          start: { f: [[0.1, -0.03, 0.1, 0.05], [0.1, 0, 0.1, 0.05], [0.1, 0.02, 0.1, 0.05], [0.1, 0.05, 0.1, 0.05]], t: [0.0, 0.2, 0.3, 0.05, 0.05] },
          per: { 4: { boxes: [pg, frame] } } },
      };
    })(),
    magPos: mag.position.clone() };
}

// 받침손 돌림(받침손 묶음, 2026-11-28): 소총 받침손(엄지 걸침 쥐기)을 손바닥 법선(손등 방향) 둘레로 돌린 각. 손바닥 자리와 손등 방향은 그대로다.
//  돌리기 전 손가락은 앞 아래 27°를 향했다. 가슴 카메라는 총보다 위에서 핸드가드를 내려다보므로 그 손 축이 시선과 20° 안으로 나란했고, 아래에서
//  올라오는 받침팔에 맞추려면 손목이 85° 넘게 꺾여 손목 한계(WRIST_MAX)에 붙었다. 접힌 손목 위에 소매 끝이 모여 덩어리가 됐고, 장갑은 그 뒤에 숨었다
//  (화면의 0~0.02%. 판정자는 그 덩어리를 '레일을 쥔 주먹'으로 읽었다). 소매 끝을 좁혀도, 총의 자리를 옮겨도 장갑은 드러나지 않았고(0~0.12%),
//  손을 이 축으로 돌리면 손목이 풀리며 손이 손목 너머로 나왔다(PROGRESS 2026-11-28 받침손). 음수는 손가락을 위로 세운다
//  기본으로 켠다(window.__gripOpt = { swivel: false }로 끈다). 켠 빌드는 끝 A/B 118에서 기준선을 42–0으로 이겼다. 처음에는 check (n)을 통과하지 못했다:
//  (n)은 연사 때 0.5초 떨어진 프레임에서 총구와 받침손 손목 가운데 많이 움직인 쪽을 27 px 이상으로 보았는데, 총구는 23.6 px로 그대로이고
//  손을 돌리면 손목이 렌즈에서 먼 아래로 옮겨 가 25.3 → 22.9 px가 됐다(−20°만 돌려도 26.7 px). 2026-11-28 사용자 결정 (가)로 (n)은 연사 때
//  총 원점(33.5 px)도 함께 센다(BACKLOG '검사의 신뢰성'). 끈 빌드는 장갑이 다시 손목 뒤에 숨는다(check (받4)가 재기만 해서 적는다)
//  2026-12-05 손바닥 받침으로 바꾸며 거뒀다(손 방향을 바로 정한다). window.__gripOpt는 이제 아무것도 바꾸지 않는다(check (받4)가 재기만 하는 값은 기본과 같다)
// 손바닥 가운데(손바닥 면 위의 점, 손 기준). 쥐는 자리와 짚는 자리를 이 점으로 맞춘다
const PALM = V(0, -0.019, -0.055);
// 손목 행렬(총 기준): 손등 방향 back, 손가락 방향 dir, 손바닥 가운데가 닿을 점 palm
function wristFrame(back, dir, palm) {
  const Y = back.clone().normalize(), Z = dir.clone().normalize().negate();
  Z.addScaledVector(Y, -Z.dot(Y)).normalize();
  const X = new THREE.Vector3().crossVectors(Y, Z);
  const m = new THREE.Matrix4().makeBasis(X, Y, Z);
  return m.setPosition(palm.clone().sub(PALM.clone().applyMatrix4(m)));
}
// 무기마다 두 손의 자리와 쥔 자세를 처음 한 번 구한다(손가락을 손잡이 거리장에 닿을 때까지 오므린다)
// 소총 하나의 자기 가림 굽기(selfocc.js). 조준기(4배 조준경 / 가늠자)마다 따로 굽는다. 굽기는 보이는지와 상관없이 그룹 안의 모든 메시를 쓰므로,
//  쓰지 않는 조준기는 잠시 떼고 굽는다. 조준기 하나를 구울 때마다 멈춘다(불러오기 화면이 2초 넘게 멈추지 않게, 검사 (로2)). 바꿀 때(applyOptic)는 구운 값만 갈아 끼운다
//  더한 두 소총(R47, H17)은 광선을 반(12개)만 쏜다
function* bakeRifleOcc(R) {
  R.occ = {}; const bo = R.name === 'C5' ? undefined : { rays: 12 };
  if (!R.scope) {
    bakeSelfOcclusion(R.group, bo);
    const list = []; R.group.traverse((o) => { if (o.isMesh && o.geometry.attributes.aSelfOcc) list.push([o, o.geometry.attributes.aSelfOcc]); });
    R.occ.iron = list; yield; return;
  }
  for (const [key, off] of [['iron', R.scope.group], ['scope', R.iron.group]]) {
    R.group.remove(off); bakeSelfOcclusion(R.group, bo); R.group.add(off);
    const list = []; R.group.traverse((o) => { if (o.isMesh && o.geometry.attributes.aSelfOcc && !(key === 'iron' ? R.scope.group : R.iron.group).getObjectById(o.id)) list.push([o, o.geometry.attributes.aSelfOcc]); });
    R.occ[key] = list; yield;
  }
}
function fitGrips(mdl) {
  const out = {};
  for (const side of ['R', 'L']) {
    const G = mdl.grip[side];
    const m = wristFrame(G.back, G.dir, G.palm);
    const pose = fitGrasp(makeSkeleton(side === 'R' ? 1 : -1), m, G.boxes, G.start, { fingers: G.per });
    const q = new THREE.Quaternion().setFromRotationMatrix(m);
    // 탄창을 쥐는 손(재장전)은 손등이 바깥 아래를 보게 따로 정할 수 있다. 위에서 덮어 쥐는 손 그대로 돌리면 탄창을 손등 쪽으로 든다
    const rq = G.reload ? new THREE.Quaternion().setFromRotationMatrix(wristFrame(G.reload.back, G.reload.dir, G.palm)) : q.clone();
    rq.premultiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.5));
    out[side] = { m, pose, q, rq, p: new THREE.Vector3().setFromMatrixPosition(m), palm: G.palm.clone() };
    // 자세별 쥐기(있으면): 그 자리와 손 방향에서 손가락을 다시 오므린다. fire는 견착(경계) 자리, ads는 조준(손 방향을 바꾸고 자리는 ads.palm 또는 palm)
    const fitAt = (back, dir, palm) => { const mm = wristFrame(back, dir, palm); return { pose: fitGrasp(makeSkeleton(side === 'R' ? 1 : -1), mm, G.boxes, G.start, { fingers: G.per }), q: new THREE.Quaternion().setFromRotationMatrix(mm), p: new THREE.Vector3().setFromMatrixPosition(mm), palm: palm.clone() }; };
    if (G.fire) out[side].fire = fitAt(G.fire.back || G.back, G.fire.dir || G.dir, G.fire.palm || G.palm);
    if (G.ads) out[side].ads = fitAt(G.ads.back, G.ads.dir, G.ads.palm || G.palm);
  }
  return out;
}
// 짚는 손(파쿠르)과 탄창을 쥐는 손
const PLANT = { f: [[0.1, -0.13, 0.12, 0.06], [0.08, -0.03, 0.12, 0.06], [0.08, 0.05, 0.12, 0.06], [0.12, 0.15, 0.14, 0.08]], t: [0.0, 0.55, 0.25, 0.1, 0.1] };
const GRAB = { f: [[0.75, -0.04, 1.0, 0.6], [0.8, 0, 1.05, 0.6], [0.8, 0.03, 1.05, 0.6], [0.75, 0.08, 1.0, 0.6]], t: [0.25, 0.35, 0.55, 0.35, 0.35] };

// 소총 세 종(2026-12-05 사용자 지시로 둘을 더함, 조사는 docs/rifle-research.md). 주무기 칸(WEAPONS.rifle)에 고른 것이 들어간다(Viewmodel.setPrimary).
//  발사 간격은 분당 발사 속도(C5 680, R47 600, H17 575), 반동 배수는 탄의 자유 반동(5.56 약 3.5 J, 7.62×39 6~9 J, 7.62×51 13~20 J)을 화면이 견딜 만큼 줄인 순서,
//  피해 배수는 총구 에너지(약 1,500 / 2,000 / 2,700 J)의 순서다. 재장전 빈 총 몫: R47은 노리쇠가 뒤에 멈추지 않아 장전 손잡이를 당기고, H17은 노리쇠 멈치를 누른다
const RIFLE_BASE = { auto: true, kind: 'rifle', cant: 0.06,
  // 조준 자세: 카메라(눈)가 조준경의 사출동공에 오도록 총을 놓는다 → 광축 높이 0.152 아래, 사출동공(z 0.28) 앞
  hip: V(0.162, -0.232, -0.34), ads: V(0.0, -SCOPE.axisY, -(SCOPE.eyeZ + SCOPE.relief)), sprint: V(0.07, -0.28, -0.24) };
// 반동의 성격(반동 묶음, 2026-12-05 사용자 지시 '세 총 모두 반동이 조금 크고, 반동이 각각 달랐으면'). 그 전에는 세 총이 같은 모양의 반동을 recoil 배수로만 키워
//  1초 연사에서 조준이 C5 9.0°·R47 10.3°·H17 13.1° 올라가고, 옆 쏠림(0.8 / 0.4 / −0.1°)과 멈추기까지의 시간(0.53 / 0.55 / 0.53초)은 같았다(out/dev/recoil/before.log).
//  recoil: 총이 받는 충격의 크기(몸에 들린 질량 carry.js와 연사 화면 반동의 배수). kick: 성격
//   climb: 발마다 조준이 올라가는 각(°, 범위), drift: 발마다 옆으로 쏠리는 각(°, +오른쪽), wander: 발마다 옆으로 떠도는 각(±°)
//   cam: 몸(카메라)이 받는 흔들림의 배수, push: 뒤로 밀리는 몫의 배수, react: 총의 반작용 가운데 몸(카메라)이 받는 몫(main.js. 줄이면 카메라는 덜 흔들리고 총은 화면에서 더 움직인다)
//   gun: 총의 움직임(carry.js shot의 성분 배수. rec는 바로잡는 시간, stiff는 팔이 총을 붙드는 단단함(무거운 총은 느리게 흔들리고 늦게 선다), drift는 바로잡지 못하고 남는 옆 돌림 rad, fast는 접촉(빠른 모드)이 받는 몫)
//   C5는 총의 충격(recoil 0.9)을 거의 그대로 두고 몸이 받는 몫(react 0.55)만 줄였다. 총의 충격째 줄였더니(0.75) 연사의 발마다 총 궤적이 닮아
//   검사 (n)이 39.1 → 28.0 px, 상관 0.13 → 0.46으로 기준(27 px, 0.6)에 붙었다(out/dev/recoil/tune*.log)
//  C5(5.56 카빈): 가볍고 짧게 튀며 곧게 오르고 빨리 선다. R47(7.62×39, 긴 행정 피스톤): 오른쪽 위로 쏠리고 옆으로 떨며 덜컥거린다.
//  H17(7.62×51, 곧은 개머리판): 한 발이 가장 크고 어깨를 뒤로 밀며 곧게 오르고, 무거워 늦게 선다
const KICK_C5 = { climb: [0.3, 0.5], drift: 0, wander: 0.1, cam: 0.72, push: 0.9, react: 0.55, gun: { yaw: 1.25, roll: 1.25, climb: 0.7, wander: 0.5, rec: 0.7 } };
const KICK_R47 = { climb: [0.5, 0.8], drift: 0.16, wander: 0.3, cam: 0.72, push: 1.0, gun: { yaw: 1.15, roll: 1.2, side: 1.3, wander: 1.8, rec: 1.1, drift: 0.004 } };
const KICK_H17 = { climb: [0.75, 1.0], drift: 0, wander: 0.12, cam: 1.5, push: 1.6, gun: { back: 1.6, up: 1.0, pitch: 1.4, yaw: 0.8, roll: 0.7, side: 0.7, wander: 0.5, rec: 1.45, stiff: 0.93 } };
export const RIFLES = {
  carbine: { ...RIFLE_BASE, id: 'carbine', name: 'C5 카빈', cal: '5.56×45 mm', mag: 30, spareMags: 4, interval: 0.088, reload: 2.35, emptyExtra: 0.35, recoil: 0.9, kick: KICK_C5, damage: 1, spread: 0.0016, sound: 'rifle', loud: 1, mass: 3.4 },
  akm: { ...RIFLE_BASE, id: 'akm', name: 'R47 소총', cal: '7.62×39 mm', mag: 30, spareMags: 4, interval: 0.1, reload: 2.7, emptyExtra: 0.6, recoil: 0.95, kick: KICK_R47, damage: 1.2, spread: 0.0022, sound: 'rifle_akm', loud: 1.08, mass: 3.3 },
  scar: { ...RIFLE_BASE, id: 'scar', name: 'H17 전투소총', cal: '7.62×51 mm', mag: 20, spareMags: 5, interval: 0.104, reload: 2.4, emptyExtra: 0.3, recoil: 1.15, kick: KICK_H17, damage: 1.4, spread: 0.0014, sound: 'rifle_scar', loud: 1.15, mass: 3.8 },
};
const WEAPONS = {
  rifle: RIFLES.carbine,
  pistol: { mag: 15, spareMags: 3, interval: 0.13, auto: false, reload: 1.75, recoil: 0.8, kind: 'pistol', damage: 0.85, spread: 0.003,
    hip: V(0.09, -0.21, -0.32), ads: V(0.0, -0.085, -0.47), sprint: V(0.06, -0.28, -0.2), cant: 0.06 },
};

// 조준 앞섬과 관성의 축(카메라 기준): 소총은 몸에 붙인 개머리판 끝(낮춤·쏘기 자세에서는 아래 update에서 자세 표의 b를 따른다.
// 이 값은 달리기·재장전·파쿠르 자세의 축), 권총은 두 어깨 사이 앞
const PIVOT = { rifle: V(0.17, -0.2, 0.02), pistol: V(0.06, -0.2, 0.0) };

// 총을 드는 자세(카메라 = 가슴 기준). p는 총 원점(권총손잡이 윗부분)의 자리, r은 총의 회전(숙임 +위, 돌림 +왼쪽, 기울임 +윗면 왼쪽)
//  low    낮춰 든 자세(걷고 둘러볼 때, 기본): 개머리판 끝을 겨드랑이 앞(어깨 관절보다 16 cm 아래)에 두고 총구를 26° 숙인다(낮춤 자세, low ready). 조금 기울인다.
//         2026-11-25 총 높이 실험 전에는 개머리판 끝이 7 cm 더 낮고(b 0.18, −0.15, 0.06) 10° 숙였다. 조준경 접안부는 3 cm 올라 렌즈 높이보다 3 cm 아래다.
//         조사(docs/grip-research.md)는 개머리판을 어깨 주머니에 붙인다고 하지만, 가슴 카메라에서는 그만큼 올리면 접안부가 렌즈 높이 위로 솟아
//         '총을 하늘로 세웠다'로 읽혀 A/B 92에서 0–36으로 졌다. 지금 자리는 A/B 93에서 '조준경 뒤끝이 렌즈 가까이 크게, 총구가 바닥 쪽으로 기운 몸에 붙은 총'으로
//         5쌍을 이겼고, 바닥을 내려다볼 때 총이 화면 밖으로 빠진 1쌍을 졌다(아래 update의 낮춤 자세 숙임으로 고쳤다)
//         실제 낮춤 자세는 25~45°이고, critic 41과 A/B 63 판정자 둘이 10°를 '총구를 수평으로 둔 게임의 1인칭 무기 배치'라 했다.
//         2026-11-17 2단계 ④에서 17~22° 숙이거나 총 전체를 6 cm 내려 봤다. 마당에서는 조준경과 손만 화면 아래 끝에 걸렸지만, 받침팔 소매를
//         스치는 각으로 보게 돼 검사 (l) ③(천 전체 ÷ 재질 표 1.3 이하)이 소매 1.33~1.37로 넘었다. 결 반사 모형과 함께 다시 본다(BACKLOG '총과 손')
//         처음에는 총구를 몸 앞을 가로질러 왼쪽 아래로 돌렸다. 가슴 카메라에서는 총의 축이 시선과 겹쳐 조준경 뒤끝이 렌즈를 마주 보고
//         총이 왼쪽 위로 치켜 보여, A/B 라운드 40에서 판정자들이 '카메라가 총의 축 위에 얹혔다'며 기준선을 골랐다
//  fire   쏘는 자세: 총을 들어 총구가 조준점을 향한다(이전의 유일한 자세). 총이 수평이라 조준경 접안부가 개머리판 끝보다 11 cm 위이고,
//         지금 자리에서 이미 접안부가 렌즈 높이다. 개머리판을 어깨 주머니로 올린 빌드는 A/B 92에서 '회색 상자 리시버가 오른쪽 절반을 덮는다'로 졌다
//  sprint 달릴 때: 가슴 앞에 비스듬히 끌어안는다
//  handle 재장전: 탄창 삽입구가 왼손 쪽을 보게 총을 돌려 몸 앞 가운데로 당긴다
//  stow   파쿠르: 오른손에 든 채 오른쪽 아래로 처진다(쏘는 자세에서 내린다)
// 팔꿈치 기준점(elbow): 두 마디 팔(solveArm)의 팔꿈치가 굽는 쪽이다. 손이 실제 어깨에서 닿지 않거나 조준 중이면
// 손목에서 이 점 쪽 0.5 m에 둔 화면 밖의 가상 어깨에서 같은 두 마디로 푼다(solveBlended). 어떤 자세든 팔이 화면 아래 바깥의 몸 쪽에서 들어온다
// 소총은 개머리판 끝(b)을 몸에 붙인 채 그 점을 축으로 돈다. 총 원점은 b와 회전에서 구한다(손잡이를 축으로 돌리면 총구를 숙일 때 개머리판이 렌즈 앞으로 솟는다)
export const BUTT = { rifle: V(0, 0.044, 0.304) };
// 가상 어깨에서 푼 팔의 팔꿈치가 굽는 쪽(카메라 기준 방향): 바깥 아래
const BEND = { R: V(0.3, -0.12, -0.05), L: V(-0.3, -0.12, -0.05) };
const POSES = {
  rifle: {
    // 2026-12-07(렌즈 앞 총과 손): 개머리판 끝 (0.17, −0.08, 0.075) → (0.2, −0.065, 0.04), 숙임 26° → 24°, 안쪽 돌림 0.03, 기울임 0.14 → 0.22.
    //  그 전 자리에서는 권총손잡이를 쥔 오른손이 렌즈에서 60° 넘게 아래(화면 밖, 투영 y −1.5)였고, 받침손은 핸드가드 밑에 가려(손바닥 받침)
    //  낮춤 장면에 손이 하나도 없었다(시점 0·2·9 오른손 장갑 0%, 왼손 0.06~0.15%). critic 82·83 셋이 '손 없이 오른쪽 아래에 떠 있는 총'을 가장 큰 격차로 꼽았다.
    //  지금 자리는 오른손 장갑이 화면의 0.9~1.5%로 아래 끝에 들어오고 받침팔 소매가 두 배쯤 보인다(out/dev/vmlink/search3.json, pose5·6).
    //  조준경은 오른쪽 끝에 둔다(안쪽으로 0.1 넘게 돌리면 접안부가 화면 가운데 위로 올라 A/B 92의 '하늘로 세운 총'이 된다, pose4 P1)
    //  기울임 0.1에서는 손바닥 받침 손이 핸드가드에 더 가려 (받4) 낮춤 방이 0.036%로 기준(0.04%) 밑이었다. 0.22에서 세 장면 최소 0.06%(그 전 자세와 같다, search4)
    //  2026-12-08(렌즈 앞 소총과 손): 기울임 0.22 → 0.38. 렌즈 기울기(main.js LENS_TILT)를 넣자 (받4)가 재는 원시 직선 투영에서 화면 아래쪽 물체의
    //  면적이 cos³만큼 줄어 낮춤 방이 0.037%로 떨어졌다. 0.30에서 마당·홀·방 0.064/0.054/0.042%, 0.38에서 0.075/0.064/0.053%(out/dev/hand/b4.mjs).
    //  바깥으로 기울이면(음수) 받침손이 핸드가드 밑으로 숨어 0.01% 아래가 된다(band-roll16.json)
    low: { b: V(0.2, -0.065, 0.04), r: V(-0.42, 0.03, 0.38) },
    // 쏘기(견착한 경계): 개머리판 끝을 어깨 주머니 쪽으로 붙이고(z 0.03 → 0.075) 가운데로 조금(x 0.155 → 0.12) 옮겼다(견착 파지법 묶음, 2026-12-01).
    //  받침손이 덮개 앞쪽(grip.L.fire)을 쥐어도 왼쪽 어깨에서 0.65 m 안에 들게 하려는 것이다. 더 가운데(x 0.06)로 옮기면 조준경 대물렌즈가 렌즈 앞 가운데를 덮었다
    //  탄은 총구 축으로 나가므로, 옮긴 만큼 좌우 각(r.y)을 0.015 → 0.0116으로 줄여 총구 축이 카메라 중앙선과 만나는 거리를 예전(개머리판에서 약 10 m)대로 두었다
    //  (2026-12-02. 각을 그대로 두면 만나는 거리가 8 m로 당겨져 (성1)의 5 m 봇에 맞던 둘째 탄이 빗나갔다)
    fire: { b: V(0.12, -0.12, 0.075), r: V(0.01, 0.0116, 0.06) },
    sprint: { p: V(0.05, -0.235, -0.3), r: V(-0.5, 0.6, 0.5) },
    handle: { p: V(0.03, -0.12, -0.31), r: V(0.15, 0.45, -1.0) },
    stow: { p: V(0.252, -0.372, -0.34), r: V(-1.0, -0.5, 0.56) },
    elbow: { R: V(0.24, -0.36, 0.14), L: V(-0.18, -0.32, -0.21) },
  },
  pistol: {
    // 권총은 쏠 때 두 팔을 뻗어 든다(가슴 카메라에서는 화면 가운데 가까이 올라온다)
    low: { p: V(0.035, -0.235, -0.47), r: V(-0.38, 0.08, 0.06) },
    fire: { p: V(0.04, -0.2, -0.53), r: V(0.04, 0.02, 0.04) },
    sprint: { p: V(0.06, -0.28, -0.2), r: V(-0.55, 0.55, 0.45) },
    handle: { p: V(0.03, -0.19, -0.28), r: V(0.3, 0.22, -0.6) },
    stow: { p: V(0.18, -0.35, -0.32), r: V(-1.0, -0.5, 0.56) },
    elbow: { R: V(0.24, -0.36, 0.14), L: V(-0.24, -0.38, 0.06) },
    // 두 팔을 앞으로 뻗으므로 팔꿈치는 옆보다 아래로 굽는다. 옆으로 굽히면 두 팔이 날개처럼 수평으로 퍼진다(A/B 66, 권총 조준 걷기)
    bend: { R: V(0.12, -0.26, 0.0), L: V(-0.12, -0.26, 0.0) },
  },
};
// 개머리판 끝 b를 몸에 둔 채 회전 r로 든 총의 원점
function fromButt(b, r, butt) {
  return b.clone().sub(butt.clone().applyEuler(new THREE.Euler(r.x, r.y, r.z, 'YXZ')));
}
const smooth01 = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
// 팔: 어깨 관절에서 위팔과 팔뚝 두 마디로 손목까지 푼다(카메라 기준, 2026-11-17 2단계 ③ 재개).
// 이전에는 손이 어디 있든 팔꿈치를 화면 아래 바깥의 고정점(허리 높이)에 두고 거기서 손목까지 0.38~0.5 m 원통을 그었다.
// 권총을 앞으로 뻗으면 그 원통이 렌즈 바로 아래를 가로질러 화면 아래 절반을 덮고 손을 가렸다(A/B 54 판정자 4명 모두 '조준 자세에서 두 팔이
// 화면 아래 절반을 덮는 형체 없는 덩어리', '어깨로 이어지지 않는 원통 끝의 작은 덩어리 손'). 이제 팔꿈치는 두 마디 길이가 정한다.
// 가슴 카메라는 어깨 관절보다 8 cm 아래, 10 cm 앞이다(materials.js 몸 모형의 어깨 구와 같은 자리). 위팔 0.31 m, 팔뚝 0.27 m(재킷 포함)
export const SHOULDER_J = { R: V(0.19, 0.08, 0.10), L: V(-0.19, 0.08, 0.10) };
// 소총 받침팔이 닿는 거리(어깨~손목, m). 넘으면 총을 어깨 쪽으로 당긴다(update의 받침팔 길이 한계). check (받1)(무3)의 0.65 안이다
// ARM_PULL(당기는 최대 거리)은 0.02였다. 낮춤 자세를 바꾼 뒤(렌즈 앞 총과 손 묶음, 2026-12-07: 개머리판 끝이 오른쪽 3 cm, 앞 3.5 cm로 옮겨 감)
//  C5 카빈 낮춤의 손목이 당기기 전 0.68 m 남짓이 되어 2 cm를 다 당겨도 0.659 m였다(check (무3)). 0.645 m까지 접는 데 3.4 cm가 들어 4.5 cm로 늘렸다.
//  R47·H17과 쏘기 자세는 원래 덜 당기므로 그대로다
const ARM_SOFT = 0.62, ARM_MAX = 0.645, ARM_PULL = 0.045;
const UPPER = 0.31, FORE = FORE_LEN, REACH = (UPPER + FORE) * 0.985;
// 소매가 말려 올라감(장갑 묶음, 2026-11-25): 팔을 앞으로 뻗을수록 소매 끝이 팔꿈치 쪽으로 물러나 장갑 소맷부리가 드러난다.
// 소매 천은 어깨와 몸통에 걸려 있어, 손이 어깨에서 멀어지면 남는 길이가 줄어든다. 실제 어깨 관절(가상 어깨가 아니다)에서 손목까지가
// 팔 길이의 0.8배 아래면 그대로(손목 뒤 4.2 cm), 1배를 넘으면 RIDE_MAX만큼 더 물러난다(권총 쏘기와 짚기. 소총 받침팔은 update에서 뺀다).
// 그 전에는 소매 끝이 자세와 상관없이 손목 뒤 4.2 cm였다. 가슴 카메라는 뻗은 팔뚝을 거의 길이 방향(시선과 약 18°)으로 보므로
// 반지름 5.6 cm의 소매 끝이 손을 덮었고, 화면의 '손'은 소매 끝이었다(_vmcover: 권총 장면 소매 19.5%, 장갑 0.07%).
// 장갑 소맷부리(hands.js)는 손목 뒤 12 cm까지라 다 물러나도 틈이 없다. 물러나 드러나는 자리(손목 축 뒤 0.2~3.4 cm)에 조임 띠가 있다.
// 5.5 cm 물렸을 때는 무늬 없는 소맷부리 5 cm가 드러나 '손 옆의 원통'으로 읽혔다(A/B 105). RIDE_MAX(3.5 cm)는 hands.js에 있다(소맷부리가 그 범위의 팔 안에 지어진다)
const sleeveRide = (shoulder, wrist) => RIDE_MAX * smooth01((shoulder.distanceTo(wrist) / (UPPER + FORE) - 0.8) / 0.2);
// 장갑 소맷부리 뼈(hands.js 16번)를 팔뚝 방향으로 돌린다(장갑 묶음 2차, 2026-11-25). 손에 붙은 단단한 소맷부리는 손목이 꺾이면(검사 (소2)는 90°까지)
// 소매 밖으로 비스듬히 튀어나왔고, 그 평평한 끝면이 '장갑 끝과 조준경 사이의 무늬 없는 원판'으로 보였다(A/B 105, 판정 넷 모두)
const _cuffE = new THREE.Vector3(), _cuffZ = new THREE.Vector3(0, 0, 1);
function aimCuff(hand, sk, elbowW) {
  const d = hand.worldToLocal(_cuffE.copy(elbowW)); d.z -= CUFF_PIVOT;
  if (d.lengthSq() < 1e-8) return;
  sk.bones[16].quaternion.setFromUnitVectors(_cuffZ, d.normalize());
}
// 손이 팔 길이보다 멀면 어깨를 손 쪽으로 내민다(어깨를 앞으로 빼고 몸을 튼다, 최대 12 cm). 그래도 멀면 팔을 곧게 편다.
// pole: 팔꿈치가 굽는 쪽(자세마다, 화면 아래 바깥의 몸 쪽)
// 닿지 않는 자세: 소총 받침손(핸드가드)은 왼쪽 어깨에서 0.72~0.76 m라 사람 팔(0.58 m + 어깨 12 cm)로 닿지 않는다. 그대로 펴면 위팔이
// 렌즈 바로 앞을 가로지른다. 닿지 않는 손과 조준(눈이 카메라가 되어 어깨 기준이 바뀐다) 동안은 화면 밖의 가상 어깨로 부드럽게 넘어간다(solveBlended).
// 반환값 ik: 두 마디 팔의 무게(1 = 해부 치수 팔), reach: 어깨를 내밀기 전 어깨~손목 거리
function solveArm(shoulder, wrist, pole) {
  const s = shoulder.clone(), d = wrist.clone().sub(s);
  let L = d.length() || 1e-6;
  const reach = L;
  if (L > REACH) { const mv = Math.min(0.12, L - REACH); s.addScaledVector(d, mv / L); d.subVectors(wrist, s); L = d.length(); }
  const dir = d.divideScalar(L), Lc = Math.min(L, REACH);
  const x = (UPPER * UPPER - FORE * FORE + Lc * Lc) / (2 * Lc), h = Math.sqrt(Math.max(0, UPPER * UPPER - x * x));
  const pv = pole.clone().sub(s); pv.addScaledVector(dir, -pv.dot(dir));
  if (pv.lengthSq() < 1e-8) pv.set(0, -1, 0).addScaledVector(dir, dir.y);
  pv.normalize();
  const elbow = s.clone().addScaledVector(dir, x).addScaledVector(pv, h);
  // 렌즈(카메라 원점)에서 팔뚝 축까지 가장 가까운 거리. 소매 반지름이 6~7 cm라 축이 0.25 m 안에 들면 소매 겉면이 렌즈 0.18 m 앞에 온다
  const fd = wrist.clone().sub(elbow), ft = Math.min(1, Math.max(0, -elbow.dot(fd) / Math.max(fd.lengthSq(), 1e-8)));
  const near = elbow.clone().addScaledVector(fd, ft).length();
  // 두 마디 팔은 팔뚝이 렌즈에서 0.26 m 넘게 떨어질 때만 쓴다(0.235 m 안에서는 이전 방식). 권총을 두 손으로 앞에 들면 두 팔뚝 축이 렌즈에서 0.21~0.23 m를 지나
  // 화면 아래를 소매 덩어리로 채웠다(A/B 55: 권총 사격 장면에서 판정 4명 모두 기준선, '노란 고무 풍선 같은 팔'). 소총 오른팔은 0.27~0.30 m다
  // 팔꿈치가 렌즈보다 충분히(12 cm) 아래일 때만 실제 어깨를 쓴다. 가슴 카메라에서 팔꿈치가 렌즈 높이 옆에 오면 팔뚝이 화면 옆에서 가로로 들어온다(권총을 뻗어 든 왼팔)
  // 위팔도 렌즈에서 떨어져야 실제 어깨를 쓴다(받침손 묶음, 2026-11-28). 실제 어깨는 렌즈에서 0.2 m 남짓이라, 손목이 몸 가까이 낮게 오면(파쿠르 뛰기에서 총을 내린 프레임)
  //  위팔이 렌즈 0.155 m 앞을 지나며 소매 안쪽이 화면의 5.5%로 보였다(check (소1)). 위팔 축이 렌즈에서 0.15 m 안이면 가상 어깨로 넘어간다
  const ud = elbow.clone().sub(s), ut = Math.min(1, Math.max(0, -s.dot(ud) / Math.max(ud.lengthSq(), 1e-8))), nearUp = s.clone().addScaledVector(ud, ut).length();
  const ik = smooth01((REACH + 0.13 - reach) / 0.05) * smooth01((near - 0.235) / 0.025) * smooth01((-0.08 - elbow.y) / 0.05) * smooth01((nearUp - 0.15) / 0.03);
  return { shoulder: s, elbow, ik, reach, near, nearUp };
}
// 화면 밖의 가상 어깨(2026-11-17 2단계 ④ 마무리): 어깨에서 닿지 않거나 팔뚝이 렌즈 바로 앞을 지나는 손은, 손목에서 팔꿈치 기준점(anchor, 화면 아래 바깥) 쪽으로
// VREACH만큼 간 점을 어깨로 삼아 같은 두 마디(위팔 0.31, 팔뚝 0.27 m)로 푼다. 팔꿈치는 bend 쪽(바깥 아래)으로 굽는다.
// 이전에는 손목에서 기준점 쪽으로 0.38~0.5 m짜리 팔뚝 원통 하나를 긋고 위팔과 팔꿈치를 그리지 않았다. 사람 팔뚝의 1.5~1.8배이고 굽는 데가 없어
// 판정자들이 '어깨로 이어지지 않는 원통', '고무 풍선 같은 팔'이라 적었다(A/B 54·55·57, critic 38~43). 가슴 카메라는 어깨선보다 10 cm 앞, 8 cm 아래라
// 실제 어깨에서 곧게 편 받침팔은 렌즈 옆 15 cm를 지나 화면 왼쪽 위를 덮는다(2단계 ④ 마감 뒤 측정). 보이는 것은 팔꿈치와 팔뚝뿐이라 가상 어깨의 자리는 드러나지 않는다
const VREACH = 0.5;
function virtualShoulder(wrist, anchor) {
  return wrist.clone().addScaledVector(anchor.clone().sub(wrist).normalize(), VREACH);
}
// 실제 어깨의 풀이(a)와 가상 어깨를 무게 a.ik로 섞은 어깨에서 한 번 더 푼다. 두 풀이의 팔꿈치를 섞으면 위팔과 팔뚝 길이가 어긋난다
function solveBlended(a, wrist, anchor, pole, bend) {
  const vs = virtualShoulder(wrist, anchor);
  const s = vs.clone().lerp(a.shoulder, a.ik), pl = vs.clone().add(bend).lerp(pole, a.ik);
  return solveArm(s, wrist, pl);
}
// 손목 한계(소매 속 묶음, 2026-11-25): 위 풀이는 손의 방향을 보지 않아 그린 팔뚝이 장갑 축(손바닥 → 소맷부리)에서 왼손 112~166°, 오른손 60~107° 벌어졌다.
// 사람 손목은 굽힘 80°, 젖힘 70°, 옆으로 20~40°까지다. 소매 끝이 장갑과 다른 쪽으로 열려, 손이 가슴 가까이 오면 그 끝이 렌즈를 향했다(재장전의 검은 구멍).
// 풀이한 팔꿈치를 손목을 중심으로 장갑 축 쪽으로 돌려 그 각을 WRIST_MAX 안에 넣는다. 다만 장갑 축은 낮춤 자세에서 렌즈 쪽(8~50°)을 향하므로,
//  ① 팔뚝 축이 렌즈에 LENS_CLEAR(처음부터 더 가까우면 그 거리)보다 다가가지 않고 ② 손목보다 낮던 팔꿈치는 손목보다 2 cm 넘게 낮은 채로 남는 만큼만 돌린다.
// 위팔은 새 팔꿈치에서 원래 어깨 쪽으로 같은 길이로 잇는다. 모든 손 동작(쥐기, 재장전, 짚기, 권총)에 같은 규칙이다. 반환값 bend: 돌린 뒤의 각(°)
const WRIST_MAX = 85 * Math.PI / 180, LENS_CLEAR = 0.2;
function segToLens(a, b) {
  const d = b.clone().sub(a), t = Math.min(1, Math.max(0, -a.dot(d) / Math.max(d.lengthSq(), 1e-9)));
  return a.clone().addScaledVector(d, t).length();
}
// 돌릴 곳: 장갑 축에서 WRIST_MAX 안의 방향 가운데 원래 팔뚝 방향(크게 넘으면 거기에 아래를 더한 방향)에 가장 가까운 것.
//  넘는 각이 30° 안이면(쥐고 든 자세) 원래 방향에서 가장 가깝게만 돌려, 받침팔이 화면 왼쪽 아래 가장자리에서 사선으로 들어오는 구도를 지킨다.
//  한계를 70°로 두고 늘 아래로 처지게 돌리면 받침팔이 몸 쪽(렌즈 아래)으로 접혀 가슴 카메라에서 아래 가운데에 선 수직 기둥으로 보였다(A/B 100, 판정 넷 모두).
//  재장전처럼 크게 넘으면(30~60°에서 차츰) 아래로 기울인다. 원래 방향에서 곧장 돌리면 장갑 축이 렌즈 쪽이라 팔뚝이 렌즈 앞에서 수평으로 들렸다(첫 시도 try1).
//  짚을 때(sag 0)는 팔이 어깨로 곧게 뻗으므로 기울이지 않는다
function coneToward(p, axis, max) {
  const c = p.dot(axis); if (Math.acos(Math.max(-1, Math.min(1, c))) <= max) return p.clone();
  const perp = p.clone().addScaledVector(axis, -c); if (perp.lengthSq() < 1e-10) perp.set(0, -1, 0).addScaledVector(axis, axis.y);
  return axis.clone().multiplyScalar(Math.cos(max)).addScaledVector(perp.normalize(), Math.sin(max));
}
function limitWrist(f, wrist, axis, sag = 1) {
  const f0 = f.elbow.clone().sub(wrist).normalize(), beta = Math.acos(Math.max(-1, Math.min(1, f0.dot(axis))));
  const out = { ...f, bend: beta * 180 / Math.PI };
  if (beta <= WRIST_MAX) return out;
  const k = sag * Math.min(1, Math.max(0, (beta - WRIST_MAX - 30 * Math.PI / 180) / (30 * Math.PI / 180)));
  const target = coneToward(f0.clone().add(V(0, -k, 0)).normalize(), axis, WRIST_MAX);
  const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion().setFromUnitVectors(f0, target), qt = new THREE.Quaternion();
  const dirAt = (t) => f0.clone().applyQuaternion(qt.slerpQuaternions(q0, q1, t));
  const at = (t) => wrist.clone().addScaledVector(dirAt(t), FORE);
  const clear0 = Math.min(LENS_CLEAR, segToLens(wrist, f.elbow)), low0 = f.elbow.y < wrist.y - 0.02;
  const ok = (t) => { const e = at(t); return segToLens(wrist, e) >= clear0 - 1e-4 && (!low0 || e.y <= wrist.y - 0.02); };
  let t = 1;
  if (!ok(1)) { let lo = 0, hi = 1; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; } t = lo; }
  if (t <= 0) return out;
  const d = dirAt(t), e = wrist.clone().addScaledVector(d, FORE);
  return { ...f, elbow: e, shoulder: e.clone().add(f.shoulder.clone().sub(e).normalize().multiplyScalar(UPPER)), bend: Math.acos(Math.max(-1, Math.min(1, d.dot(axis)))) * 180 / Math.PI };
}
// 팔뚝을 총 방향으로(파지법 묶음, 2026-11-29, 검사 (자1)): 위 풀이(가상 어깨 + 손목 한계)는 팔꿈치를 화면 아래 바깥의 기준점 쪽에 두어,
//  받침팔 팔뚝이 총과 78~102°(거의 직각)로 총 밑을 가로질렀고 권총 두 팔은 50~57°로 위로 꺾여 올라왔다(외부 플레이어 '파지법이 어색하다').
//  실제 사람은 받침손을 핸드가드에 두면 팔뚝이 총을 따라 앞 안쪽으로 뻗고, 권총을 두 손으로 들면 두 팔뚝이 앞으로 모인다(docs/grip-research.md).
//  손목에서 본 팔꿈치 방향을 총구 반대쪽(뒤)을 축으로 한 원뿔(반각 max) 둘레의 방향으로 돌린다. 둘레 96방향 가운데 '팔꿈치는 손목 2 cm 아래',
//  '팔뚝 축이 렌즈에 LENS_CLEAR(처음부터 더 가까우면 그 거리)보다 다가가지 않음'을 지키는 방향만 보고, '지금 방향과의 내적 + K × 팔뚝 축의 렌즈 거리'가
//  가장 큰 방향을 고른다. 렌즈 거리 항이 없으면 팔뚝이 렌즈 앞을 지나 화면을 덮는 굵은 덩어리로 보였다(중간 A/B 130).
//  w: 손이 총을 쥔 정도(재장전으로 탄창을 쥐거나 파쿠르로 짚으면 0). 위팔은 새 팔꿈치에서 원래 어깨 쪽으로 같은 길이로 잇는다. 반환값 along: 돌린 뒤의 각(°)
const ALONG = { K: 6, rifle: { L: 52 * Math.PI / 180 }, pistol: { L: 44 * Math.PI / 180, R: 44 * Math.PI / 180 } };
function alongGun(f, wrist, bore, max, w) {
  const back = bore.clone().negate().normalize(), f0 = f.elbow.clone().sub(wrist).normalize();
  const beta = Math.acos(Math.max(-1, Math.min(1, f0.dot(back))));
  const out = { ...f, along: beta * 180 / Math.PI };
  if (!(max > 0) || w <= 0 || beta <= max) return out;
  // 원뿔 둘레에서 지금 방향에 가장 가까운 방향을 고르되, 손목보다 낮던 팔꿈치는 2 cm 넘게 낮은 채로 두고(낮춤에서 총구가 아래를 향해도
  //  팔꿈치는 갈비뼈 쪽 아래에 있다. 검사 (p)②, (받3)) 팔뚝 축이 렌즈에 다가가지 않는 방향만 쓴다
  const low0 = f.elbow.y < wrist.y - 0.02, clear0 = Math.min(LENS_CLEAR, segToLens(wrist, f.elbow));
  const u = new THREE.Vector3(1, 0, 0); if (Math.abs(back.x) > 0.9) u.set(0, 1, 0);
  u.addScaledVector(back, -u.dot(back)).normalize();
  const v = new THREE.Vector3().crossVectors(back, u);
  let best = null, bd = -2;
  for (let i = 0; i < 96; i++) {
    const th = (i / 96) * Math.PI * 2;
    const d = back.clone().multiplyScalar(Math.cos(max)).addScaledVector(u, Math.sin(max) * Math.cos(th)).addScaledVector(v, Math.sin(max) * Math.sin(th));
    const e = wrist.clone().addScaledVector(d, FORE);
    if (low0 && e.y > wrist.y - 0.02) continue;
    if (segToLens(wrist, e) < clear0 - 1e-4) continue;
    const s = d.dot(f0) + (ALONG.K || 0) * segToLens(wrist, e); if (s > bd) { bd = s; best = d; }
  }
  if (!best) return out;
  const q = new THREE.Quaternion().setFromUnitVectors(f0, best), d = f0.clone().applyQuaternion(new THREE.Quaternion().slerp(q, Math.min(1, w)));
  const e = wrist.clone().addScaledVector(d, FORE);
  return { ...f, elbow: e, shoulder: e.clone().add(f.shoulder.clone().sub(e).normalize().multiplyScalar(UPPER)), along: Math.acos(Math.max(-1, Math.min(1, d.dot(back)))) * 180 / Math.PI };
}
class Spring {
  constructor(k = 120, d = 14) { this.k = k; this.d = d; this.x = V(0, 0, 0); this.v = V(0, 0, 0); }
  step(dt, target = V(0, 0, 0)) {
    const steps = Math.ceil(dt / 0.004), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const ax = (target.x - this.x.x) * this.k - this.v.x * this.d;
      const ay = (target.y - this.x.y) * this.k - this.v.y * this.d;
      const az = (target.z - this.x.z) * this.k - this.v.z * this.d;
      this.v.x += ax * h; this.v.y += ay * h; this.v.z += az * h;
      this.x.addScaledVector(this.v, h);
    }
    return this.x;
  }
  kick(v) { this.v.add(v); }
}

// 재장전 손 동작의 시각표(측정용, 2026-12-06): startReload가 난수로 흔드는 비율의 가운데 값으로 빈 탄창 재장전 한 번의 이벤트 시각(초)을 낸다.
// 소리 측정(audio.js offlineStats)이 게임과 같은 순서·간격으로 재장전 소리를 렌더링한다
export const RELOAD_U = { out: 0.22, reach: 0.46, insert: 0.71 };
export function reloadTimeline(def, empty = true) {
  const U = RELOAD_U, dur = def.reload * 1.01 + (empty ? def.emptyExtra ?? 0.35 : 0);
  const ev = [['reloadStart', 0], ['magOut', U.out * dur], ['pouch', (U.reach - 0.02) * dur], ['magEnter', (U.reach + 0.85 * (U.insert - U.reach)) * dur], ['magIn', U.insert * dur]];
  if (empty) ev.push(['charge', (U.insert + 0.1 + 0.55 * (0.93 - U.insert - 0.1)) * dur]);
  return { dur, events: ev };
}

export class Viewmodel {
  // 짓는 일은 build()가 단계마다 끊어 한다. new Viewmodel(...)은 한꺼번에 짓는다. 불러오기(main.js)는 Viewmodel.create로 짓고
  // 단계 사이마다 화면에 돌려준다(로딩 시간 묶음: 총과 손이 한 덩어리 1.6초, GPU가 셰이더를 컴파일하는 동안에는 3초였다). 짓는 순서와 결과는 같다
  constructor(scene, rng, staged = false) {
    this._build = this.build(scene, rng);
    if (!staged) { while (!this._build.next().done); this._build = null; }
  }
  static async create(scene, rng, y) {
    const vm = new Viewmodel(scene, rng, true);
    // 단계마다 걸린 시간(ms): 로딩 화면이 오래 멈추면(검사 (로2)) 어느 단계인지 본다(window.__bc.game().vm.buildMs)
    vm.buildMs = [];
    for (let t0 = performance.now(), done = false; !done; ) { done = vm._build.next().done; vm.buildMs.push(Math.round(performance.now() - t0)); if (!done) await y(); t0 = performance.now(); }
    vm._build = null;
    return vm;
  }
  *build(scene, rng) {
    this.rng = rng;
    this.M = yield* buildMaterials();
    yield;
    this.root = new THREE.Group();
    scene.add(this.root);
    const rifle = buildRifle(this.M);
    yield;
    this.RM = rifleMaterials(this.M);
    // 총마다 끊는다. R47·H17·권총을 한 단계에 지었더니 로딩 화면이 1.2~2.5초 멈췄다(검사 (로2), 2026-12-06)
    const akm = buildAK(this.M, this.RM);
    yield;
    const scar = buildScar(this.M, this.RM);
    yield;
    this.rifles = { carbine: rifle, akm, scar };
    this.primary = 'carbine'; this.pendingPrimary = null;
    this.models = { rifle, pistol: buildPistol(this.M) };
    yield;
    // 부품끼리 가린 간접광(selfocc.js). 불러올 때 한 번 굽는다
    // 소총은 조준기(4배 조준경 / 가늠자)마다 따로 굽는다. 굽기는 보이는지와 상관없이 그룹 안의 모든 메시를 쓰므로, 쓰지 않는 조준기는 잠시 떼고 굽는다.
    // 바꿀 때(setOptic)는 구운 값만 갈아 끼운다
    let so = 0, so0 = performance.now();   // 굽는 시간(멈춘 동안은 뺀다)
    for (const k in this.models) if (k !== 'rifle') bakeSelfOcclusion(this.models[k].group);
    so += performance.now() - so0; yield; so0 = performance.now();
    // 불러올 때는 주무기(C5 카빈)만 굽는다. 다른 두 소총은 메뉴에서 쉬는 동안(main.js prepIdle) 또는 고를 때(setPrimary) 굽고 손을 맞춘다(prepRifle).
    //  셋을 모두 불러올 때 구웠더니 '총과 손 만드는 중'이 3.1초에서 6.5초로 늘어 메뉴까지 22.9초였다(검사 (로1) 20초, 2026-12-05)
    for (const _ of bakeRifleOcc(rifle)) { so += performance.now() - so0; yield; so0 = performance.now(); }
    this.selfOccMs = so + performance.now() - so0;
    this.setOptic('scope');
    // root(카메라 = 몸) → leadPivot(어깨 쪽 축: 조준 앞섬과 관성) → gunHolder(총의 자세)
    this.leadPivot = new THREE.Group();
    this.root.add(this.leadPivot);
    this.gunHolder = new THREE.Group();
    this.leadPivot.add(this.gunHolder);
    for (const k in this.models) { this.gunHolder.add(this.models[k].group); this.models[k].group.visible = false; }
    for (const R of Object.values(this.rifles)) if (!R.group.parent) { this.gunHolder.add(R.group); R.group.visible = false; }
    // 손: 거리장으로 지은 스키닝 메시(hands.js). 쥔 자세는 무기마다 손잡이에 맞춰 구한다
    this.gloveMat = this.M.glove;
    this.hR = createHand(this.gloveMat, false);
    yield;
    this.hL = createHand(this.gloveMat, true);
    this.handR = this.hR.mesh; this.handL = this.hL.mesh;
    // 맞닿음 가림의 캡슐(월드 좌표, 손마다 HAND_CAPS개). 프레임마다 손을 놓은 뒤 채우고, main.js가 시점 좌표로 옮겨 재질에 넘긴다(materials.js setHandCaps)
    this.handCapsW = new Float32Array(2 * HAND_CAPS * 8);
    this.gunHolder.add(this.handR, this.handL);
    for (const k in this.models) this.models[k].grips = fitGrips(this.models[k]);
    rifle.ready = true;
    yield;
    this.gripOrig = null;
    // 소매 표면 층(장갑과 소매 표면 묶음, 2026-11-28): 소매마다 같은 주름 함수로 구운 세부 지도(fabric.js foldSurfaceMaps)를 가진 재질을 따로 둔다.
    //  재질 값은 재질 표의 소매(this.M.sleeve)와 같고, 노멀 맵과 반사율 배수만 그 소매의 것이다. 끝 막이도 그 소매의 재질을 쓴다
    //  해상도: 팔뚝 256²(텍셀 약 1 mm), 렌즈 바로 앞이라 초점이 나가는 위팔 160², 팔꿈치 128². 다섯 장을 512²로 구웠을 때는 메뉴까지 24.4초였다(검사 (로1) 20초)
    const surfMat = (geo, circ, len, seed, S = 256) => sleeveSurfaceMaterial(this.M, foldSurfaceMaps(geo.userData.field || null, { circ, len, seed, S }));
    const foreRG = yield* clothSleeveGeo('fore', 0.066, 0.05, 1.3), foreLG = yield* clothSleeveGeo('fore', 0.066, 0.05, 4.1);
    this.foreR = new THREE.Mesh(foreRG, surfMat(foreRG, 0.25, FORE_LEN, 13)); yield;
    this.foreL = new THREE.Mesh(foreLG, surfMat(foreLG, 0.25, FORE_LEN, 41)); yield;
    // 위팔(어깨 → 팔꿈치)과 팔꿈치. 위팔 소매의 손목 쪽 겹친 주름은 팔꿈치 안쪽에 몰리는 접힘이 된다
    const upRG = yield* clothSleeveGeo('up', 0.074, 0.066, 2.7), upLG = yield* clothSleeveGeo('up', 0.074, 0.066, 5.9);
    this.upR = new THREE.Mesh(upRG, surfMat(upRG, 0.31, UPPER, 27, 160)); yield;
    this.upL = new THREE.Mesh(upLG, surfMat(upLG, 0.31, UPPER, 59, 160)); yield;
    const eg = new THREE.SphereGeometry(0.072, 48, 32); eg.scale(1.06, 1, 0.94);
    eg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(eg.attributes.position.count * 3).fill(0.9), 3));
    const elMat = surfMat(eg, 0.45, 0.23, 71, 128);
    this.elR = new THREE.Mesh(eg, elMat); this.elL = new THREE.Mesh(eg, elMat);
    // 끝 막이(sleeveCap): 소매 원통의 네 끝(팔뚝의 손목·팔꿈치, 위팔의 팔꿈치·어깨)을 모두 끝 행(0, 110)의 꼭짓점에 붙여 막는다. 가운데가 2 cm 오목하다.
    //  끝단보다 안쪽에 두면(행 4, 행 1) 열린 끝을 비스듬히 들여다볼 때 끝단과 판 사이의 안쪽 띠가 보였다(재장전 0.17%).
    //  위팔의 팔꿈치 쪽 끝은 주름과 벌어짐으로 반지름이 8~9 cm라 팔꿈치 공(7.2 cm)이 다 덮지 못해, 팔꿈치가 손목 높이로 오면 공 둘레로 안이 보였다(try5 0.17%)
    for (const [m, len] of [[this.foreR, FORE], [this.foreL, FORE], [this.upR, UPPER], [this.upL, UPPER]]) {
      for (const [row, face] of [[0, 1], [110, -1]]) {
        const cap = new THREE.Mesh(sleeveCap(m.geometry, row, face, 0.02 / len), m.material); cap.name = 'sleeve-cap'; cap.frustumCulled = false; m.add(cap);
      }
    }
    this.arms = [this.foreR, this.foreL, this.upR, this.upL, this.elR, this.elL];
    scene.add(...this.arms);
    // 뷰모델을 이루는 최상위 노드 전부(총과 손이 달린 root, 팔 여섯). 반사 프로브와 조준경 화면에서 빼고, 검사의 빛 재기와 ?novm=1이 쓰는 목록은 이것 하나다.
    //  예전에는 쓰는 곳마다 [root, foreR, foreL]을 따로 적어서, 위팔과 팔꿈치를 더한 뒤(2단계 ④)에도 그 둘이 프로브 큐브맵에 그려지고(총의 반사가 소매로 어두워졌다)
    //  ?novm=1 장면에 검은 공과 기둥으로 남았다(A/B 101, 봇 연속 프레임 다섯 쌍). hidden이면 팔을 다시 켜지 않는다
    this.nodes = [this.root, ...this.arms]; this.hidden = false;
    for (const m of this.arms) m.frustumCulled = false;
    this.plantW = 0; this.planted = false; this.handLWorld = null;
    this.heldMag = null;
    this.state = {
      rifle: { ammo: WEAPONS.rifle.mag, spare: WEAPONS.rifle.spareMags },
      pistol: { ammo: WEAPONS.pistol.mag, spare: WEAPONS.pistol.spareMags },
    };
    this.current = 'rifle';
    this.models.rifle.group.visible = true;
    // 몸에 들린 질량(carry.js): 걸음, 점프와 착지, 반동, 숨, 손떨림이 총을 움직인다. 예전의 반동 스프링 둘(recoilT, recoilR),
    // 위아래 관성 스프링(vSpring), 걸음 위상의 사인을 대신한다(2단계 ④)
    this.carry = new Carry(rng);
    this.leadSpring = new Spring(330, 31); // 조준 앞섬과 관성(고유 진동수 18 rad/s, 감쇠비 0.85)
    this.holdPhase = 0;   // 떠도는 자세의 위상. 생명마다 다르다(Game.reset이 정한다)
    this.ads = 0; this.sprint = 0; this.lower = 0; this.stow = 0; this.switchT = 0; this.switchTo = null;
    // 경계: 0이면 낮춰 든 자세, 1이면 쏘는 자세. 방아쇠, 조준, 피격이 올리고 마지막 사격 2.5~4초 뒤에 내린다
    this.alert = 0; this.alertHold = 0; this.holdDur = 3; this.raiseK = 13; this.pendingShot = false; this.pendT = 0; this.lastHits = 0;
    this.tune = null;   // 살펴보기용(테스트): 자세 값을 덮어쓴다
    this.reload = null; this.cool = 0; this.triggerHeld = false; this.triggerWas = false;
    this.fatigue = 0; this.stress = 0;
    this.muzzleWorld = V(0, 0, 0); this.dirWorld = V(0, 0, -1);
    this.droppedMags = [];
    this.events = [];
  }
  get def() { return WEAPONS[this.current]; }
  // 지금 든 총의 종류(carbine·akm·scar·pistol). 재장전 소리 표(audio.js RELOAD_SND)를 고른다
  get kind() { return this.current === 'rifle' ? this.primary : 'pistol'; }
  get ammo() { return this.state[this.current].ammo; }
  get model() { return this.models[this.current]; }

  reset() {
    if (this.pendingPrimary) this.applyPrimary();
    this.state.rifle = { ammo: WEAPONS.rifle.mag, spare: WEAPONS.rifle.spareMags };
    this.state.pistol = { ammo: WEAPONS.pistol.mag, spare: WEAPONS.pistol.spareMags };
    this.reload = null; this.switchTo = null; this.switchT = 0; this.setWeapon('rifle');
    this.alert = 0; this.alertHold = 0; this.pendingShot = false;
    this.carry.reset();
    for (const m of this.droppedMags) m.m.parent?.remove(m.m);
    this.droppedMags = [];
  }
  // 살펴보기용(왼손 파지법 묶음, 2026-11-24): 소총 받침손의 쥐는 자리(back, dir, palm, 엄지 시작값 t)와 왼팔꿈치 기준점(elbow, bend)을 바꿔 다시 맞춘다. null이면 원래대로
  //  firePalm은 견착 자리(견착 파지법 묶음, 2026-12-01)
  tuneGrip(o) {
    const mdl = this.models.rifle, G = mdl.grip.L;
    if (!this.gripOrig) this.gripOrig = { back: G.back.clone(), dir: G.dir.clone(), palm: G.palm.clone(), firePalm: G.fire?.palm.clone(), t: G.start.t.slice(), f: G.start.f.map((r) => r.slice()), elbow: POSES.rifle.elbow.L.clone() };
    const O = this.gripOrig, v = (a, d) => (a ? V(...a) : d.clone());
    G.back = v(o?.back, O.back); G.dir = v(o?.dir, O.dir); G.palm = v(o?.palm, O.palm);
    if (G.fire) G.fire.palm = v(o?.firePalm, O.firePalm);
    G.start = { f: o?.f || O.f.map((r) => r.slice()), t: o?.t || O.t.slice() };
    POSES.rifle.elbow.L.copy(v(o?.elbow, O.elbow));
    if (o?.bend) POSES.rifle.bend = { R: BEND.R.clone(), L: V(...o.bend) }; else delete POSES.rifle.bend;
    mdl.grips = fitGrips(mdl);
    this.cuffL = o?.cuff ?? null;
  }
  // 소총 조준기: 'scope'(4배 조준경, 기본) 또는 'iron'(조준경을 빼고 가늠자·가늠쇠). 설정에서 바꾼다(main.js)
  // 조준 자세(adsP)는 그 조준기의 눈점이 카메라 자리에 오도록 정한다. 볼 받침(update)도 같은 눈점을 쓴다
  //  설정은 세 소총에 함께 걸린다. 레일이 없는 R47은 늘 가늠자다(this.optic은 지금 주무기의 조준기)
  setOptic(mode) {
    this.opticPref = mode === 'iron' ? 'iron' : 'scope';
    for (const R of Object.values(this.rifles)) if (R !== this.models.rifle) this.applyOptic(R, this.opticPref);
    this.applyOptic(this.models.rifle, this.opticPref);   // 든 총을 마지막에(함께 쓰는 지오메트리의 자기 가림 값, applyPrimary)
    this.optic = this.models.rifle.optic;
  }
  applyOptic(R, mode) {
    const iron = mode === 'iron' || !R.scope;
    R.optic = iron ? 'iron' : 'scope';
    if (R.scope) R.scope.group.visible = !iron;
    R.iron.group.visible = iron;
    R.eyePoint = (iron ? R.iron.eye : SCOPE.pupil).clone();
    R.adsP = R.eyePoint.clone().negate();
    // 볼 받침이 눈과 조준기의 어긋남을 얼마나 지우는지. 가늠자는 5 cm 앞의 구멍이라 1 mm 어긋나도 가늠쇠가 구멍 안에서 1.2° 움직인다.
    // 뺨을 개머리판에 붙인 채라 어긋남은 조준경(12%)보다 작게(6%) 남긴다. 가늠쇠가 구멍 가운데 둘레에서 조금 떠돈다
    R.weld = iron ? 0.94 : 0.88;
    for (const [mesh, attr] of R.occ?.[R.optic] || []) mesh.geometry.setAttribute('aSelfOcc', attr);
  }
  // 주무기 바꾸기(무기 창, main.js). 소총을 들고 있으면 총을 내렸다 올리는 동안 바꾼다(무기 바꾸기와 같은 동작). now면 바로 바꾼다(불러올 때)
  //  바꾼 소총은 새 총이라 탄창이 가득 찬다
  // 소총 하나를 쓸 수 있게 준비한다(자기 가림 굽기, 두 손 맞추기, 지금 조준기 설정). 이미 했으면 아무것도 하지 않는다. 걸린 ms를 돌려준다
  prepRifle(R) {
    if (!R || R.ready) return 0;
    const t0 = performance.now();
    for (const _ of bakeRifleOcc(R));
    R.grips = fitGrips(R); R.ready = true;
    this.applyOptic(R, this.opticPref);
    const ms = performance.now() - t0; this.prepMs = (this.prepMs || 0) + ms;
    return ms;
  }
  // 아직 준비하지 않은 소총 하나를 준비한다(main.js가 메뉴에서 쉬는 동안 부른다). 남은 것이 없으면 false
  prepNext() { const R = Object.values(this.rifles).find((r) => !r.ready); if (!R) return false; this.prepRifle(R); return true; }
  setPrimary(id, now = false) {
    if (!this.rifles[id] || (id === this.primary && !this.pendingPrimary)) return false;
    this.prepRifle(this.rifles[id]);
    this.pendingPrimary = id;
    if (this.current === 'rifle' && !now) { this.switchTo = 'rifle'; this.switchT = 0; this.reload = null; this.restoreMag(); }
    else this.applyPrimary();
    return true;
  }
  applyPrimary() {
    const id = this.pendingPrimary; this.pendingPrimary = null; if (!id) return;
    this.models.rifle.group.visible = false;
    this.primary = id; this.models.rifle = this.rifles[id]; WEAPONS.rifle = RIFLES[id];
    this.state.rifle = { ammo: RIFLES[id].mag, spare: RIFLES[id].spareMags };
    // 같은 치수의 부품은 소총끼리 지오메트리를 함께 쓴다(parts.js rbox). 그 자기 가림 값은 마지막에 건 총의 것이라, 든 총의 값을 다시 건다
    this.applyOptic(this.models.rifle, this.opticPref);
    this.optic = this.models.rifle.optic;
    if (this.current === 'rifle') this.setWeapon('rifle');
  }
  setWeapon(w) {
    this.current = w;
    for (const k in this.models) this.models[k].group.visible = k === w;
    const mdl = this.model; mdl.mag.visible = true; mdl.mag.position.copy(mdl.magPos); mdl.mag.rotation.set(0, 0, 0);
  }
  requestSwitch(w) { if (w !== this.current && !this.switchTo) { this.switchTo = w; this.switchT = 0; this.reload = null; this.restoreMag(); } }
  restoreMag() { const mdl = this.model; mdl.mag.visible = true; mdl.mag.position.copy(mdl.magPos); if (this.heldMag) { this.heldMag.parent?.remove(this.heldMag); this.heldMag = null; } }

  startReload() {
    const st = this.state[this.current];
    if (this.reload || this.switchTo || st.spare <= 0 || st.ammo >= this.def.mag + 1) return false;
    const r = this.rng;
    const base = this.def.reload * (0.9 + r() * 0.22 + this.stress * 0.15);
    this.reload = {
      t: 0, dur: base, empty: st.ammo === 0,
      tilt: (0.35 + r() * 0.3) * (r() < 0.5 ? 1 : 0.8), pitch: 0.25 + r() * 0.2, drop: 0.05 + r() * 0.05,
      out: 0.18 + r() * 0.08, reach: 0.42 + r() * 0.08, insert: 0.68 + r() * 0.06, slapped: false, outDone: false, charged: false, fumble: r() < 0.12 + this.stress * 0.15,
    };
    if (this.reload.empty) this.reload.dur += this.def.emptyExtra ?? 0.35;
    this.events.push({ type: 'reloadStart', weapon: this.current, kind: this.kind });
    return true;
  }

  // 사격 시도. 발사되면 true
  tryFire(dt, canFire) {
    this.cool -= dt;
    const st = this.state[this.current];
    const edge = this.triggerHeld && !this.triggerWas;
    this.triggerWas = this.triggerHeld;
    // 낮춰 든 총은 먼저 들어 올린다. 당긴 방아쇠는 0.6초까지 기억했다가 총이 올라오면 쏜다(짧게 클릭해도 한 발이 나간다)
    if (edge) { this.pendingShot = true; this.pendT = 0; }
    if (this.pendingShot) { this.pendT += dt; if (this.pendT > 0.6 || this.reload || this.switchTo || this.sprint > 0.4) this.pendingShot = false; }
    const pressed = this.pendingShot || (this.triggerHeld && this.def.auto);
    if (!pressed || !canFire || this.reload || this.switchTo || this.cool > 0 || this.sprint > 0.4 || this.stow > 0.3) return false;
    if (this.alert < 0.85) return false;
    this.pendingShot = false;
    if (st.ammo <= 0) { if (!this.triggerWasDry) this.events.push({ type: 'dry' }); this.triggerWasDry = true; this.cool = 0.25; return false; }
    this.triggerWasDry = false;
    st.ammo--;
    // 남은 냉각 시간(한 프레임 안쪽)을 이어 받는다. 예전에는 버리고 다시 잡아 0.088초 간격이 60 Hz에서 6프레임(0.1초)으로 올림됐다.
    // 발사 속도가 680발/분에서 600발/분으로 떨어지고 발사 순간이 프레임 격자에 맞물려, 0.5초 떨어진 프레임이 발사 위상까지 같았다
    this.cool = Math.max(this.cool, -dt) + this.def.interval * (0.96 + this.rng() * 0.08);
    const rc = this.def.recoil * (1 - this.ads * 0.35);
    this.carry.shot(this.current === 'rifle' ? 'rifle' : 'pistol', rc, this.time || 0, this.current === 'rifle' ? this.def.kick?.gun : null);
    if (this.current === 'pistol') this.slideBack = 1;
    return true;
  }

  // 매 프레임: aimQuat은 총이 향하는 월드 회전, anchor는 몸 기준점(카메라 위치), camQuat은 카메라 회전
  update(dt, t, p) {
    const r = this.rng;
    const def = this.def;
    this.ads += ((p.ads && !this.reload && !this.switchTo && p.sprint < 0.5 ? 1 : 0) - this.ads) * (1 - Math.exp(-dt * 11));
    this.sprint += ((p.sprint > 0.5 ? 1 : 0) - this.sprint) * (1 - Math.exp(-dt * 7));
    this.lower += ((p.wallDist < 0.8 ? 1 - Math.max(0, p.wallDist - 0.25) / 0.55 : 0) - this.lower) * (1 - Math.exp(-dt * 9));
    this.stress = Math.max(0, this.stress - dt * 0.08);
    // 파쿠르: 두 손으로 짚어야 하니 총을 무기 교체 때처럼 화면 아래로 내렸다가 끝나면 다시 든다
    this.stow += ((p.stow ? 1 : 0) - this.stow) * (1 - Math.exp(-dt * 10));

    // 무기 교체: 내리고(0.25 s) 바꾸고 올림
    let switchDrop = 0;
    if (this.switchTo) {
      this.switchT += dt;
      const half = 0.28;
      if (this.switchT < half) switchDrop = this.switchT / half;
      else { if (this.pendingPrimary && this.switchTo === 'rifle') { this.applyPrimary(); this.events.push({ type: 'switch' }); } else if (this.current !== this.switchTo) { this.setWeapon(this.switchTo); this.events.push({ type: 'switch' }); } switchDrop = Math.max(0, 1 - (this.switchT - half) / 0.32); if (this.switchT > half + 0.32) this.switchTo = null; }
    }

    // 재장전 진행
    let rl = { handL: null, w: 0, R: null };
    const mdl = this.model;
    if (this.reload) {
      const R = this.reload; R.t += dt; const u = R.t / R.dur;
      const env = Math.sin(Math.min(1, u * 1.15) * Math.PI) ** 0.6;
      rl.w = env; rl.R = R;   // 다루는 자세(handle)로 섞는 정도
      if (!R.outDone && u > R.out) {
        R.outDone = true; mdl.mag.visible = false; this.events.push({ type: 'magOut', weapon: this.current, kind: this.kind });
        this.dropMag(mdl);
      }
      // 탄창을 가지러 떠나는 자리는 지금 쥔 자리다(낮춤·견착·조준 자리를 지난 프레임의 무게로 섞은 점, 아래 '왼손'과 같은 순서)
      const GL = mdl.grips.L, lh = GL.palm.clone();
      if (GL.fire) lh.lerp(GL.fire.palm, this.fireW || 0);
      if (GL.ads && this.ads > 0.001) lh.lerp(GL.ads.palm, smooth01(this.ads));
      // 탄창 주머니는 몸(가슴 장비) 왼쪽 아래에 붙어 있다. 총을 돌려 들어도 주머니는 몸에 있으므로 몸 기준 자리를 총 기준으로 옮긴다(지난 프레임의 자세로)
      const pouch = this.gunHolder.worldToLocal(this.root.localToWorld(V(-0.09, -0.34, -0.06)));
      const magWell = mdl.magPos.clone().add(V(0, -0.1, 0)), seated = magWell.clone().add(V(0, 0.06, 0));
      const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
      rl.handW = 1;
      // 재장전 소리의 단계(2026-12-06): 손이 주머니에 닿기 직전(pouch), 들고 온 탄창 끝이 탄창 자리에 들어가기 시작할 때(magEnter, 아래)
      if (!R.pouched && u >= R.reach - 0.02) { R.pouched = true; this.events.push({ type: 'pouch', weapon: this.current, kind: this.kind }); }
      if (u > R.out - 0.08 && u < R.reach) {
        const k = (u - (R.out - 0.08)) / (R.reach - R.out + 0.08), e = Math.sin(k * Math.PI * 0.5);
        rl.handL = lh.clone().lerp(pouch, e); rl.handW = e;
      } else if (u >= R.reach && u < R.insert) {
        const k = (u - R.reach) / (R.insert - R.reach);
        rl.handL = pouch.clone().lerp(magWell, k * k * (3 - 2 * k));
        if (R.fumble && k > 0.6 && k < 0.8) rl.handL.x += Math.sin(k * 40) * 0.01;
        if (!R.entered && k >= 0.85) { R.entered = true; this.events.push({ type: 'magEnter', weapon: this.current, kind: this.kind }); }
        this.showHeldMag(mdl, true);
      } else if (u >= R.insert && u < R.insert + 0.1) {
        rl.handL = magWell.clone().add(V(0, 0.06 * Math.min(1, (u - R.insert) / 0.04), 0));
        if (!R.slapped) { R.slapped = true; mdl.mag.visible = true; this.showHeldMag(mdl, false); this.events.push({ type: 'magIn', weapon: this.current, kind: this.kind }); this.carry.impulse(V(0, 0.08, -0.02), V(0.45, 0.05, 0.35)); }
      } else if (u >= R.insert + 0.1 && R.empty && u < 0.93) {
        const k = (u - R.insert - 0.1) / (0.93 - R.insert - 0.1);
        const charge = this.current === 'rifle' ? (mdl.charge || V(0, 0.11, 0.12)).clone() : V(0, 0.06, -0.05);
        // 탄창을 밀어 넣은 자리에서 장전 손잡이로 갔다가 쥔 자리로 돌아온다
        if (k < 0.5) rl.handL = seated.clone().lerp(charge, Math.sin(k * Math.PI));
        else if (k < 0.7) rl.handL = charge.clone();
        else { const e = smooth((k - 0.7) / 0.3); rl.handL = charge.clone().lerp(lh, e); rl.handW = 1 - e; }
        if (!R.charged && k > 0.55) { R.charged = true; this.events.push({ type: 'charge', weapon: this.current, kind: this.kind }); this.carry.impulse(V(0, -0.02, 0.12), V(-0.2, 0.05, 0)); }
      } else if (u >= R.insert + 0.1 && !R.empty) {
        const span = Math.min(0.18, 0.98 - R.insert - 0.1), e = smooth((u - R.insert - 0.1) / span);
        if (e < 1) { rl.handL = seated.clone().lerp(lh, e); rl.handW = 1 - e; }
      }
      if (u >= 1) {
        const st = this.state[this.current];
        st.ammo = R.empty ? def.mag : def.mag + 1; st.spare--;
        this.reload = null; this.showHeldMag(mdl, false); mdl.mag.visible = true;
      }
    }

    // 총은 몸(가슴 카메라)에 붙은 두 팔이 든다. root는 카메라를 따르고, 총은 그 안에서
    //  - 조준 앞섬: 마우스가 먼저 움직인 만큼(몸이 따라오며 줄어든다) 어깨 쪽(개머리판 끝)을 축으로 앞서 돈다
    //  - 관성: 몸이 도는 속도가 바뀌면 팔에 든 총이 한 박자 늦는다(감쇠비 0.85라 멈출 때 크게 넘치지 않는다)
    //  - 카메라의 흔들림(걸음 충격, 피격)은 75%만 따르고, 카메라 반동은 따르지 않는다(총의 반동은 따로 있다)
    // 이전에는 총이 마우스 방향(aimQuat)에 붙고 카메라가 최대 10° 늦게 따라왔으며, 흔들림 스프링이 같은 쪽으로 13 cm를 더 밀어
    // 돌 때 총이 화면 폭의 4분의 1쯤 미끄러졌다(2026-11-15 사용자 지적, PROGRESS.md)
    const ld = 1 - this.ads * 0.85;
    const dYv = (p.camYawVel || 0) - (this.lastYawVel ?? (p.camYawVel || 0)), dPv = (p.camPitchVel || 0) - (this.lastPitchVel ?? (p.camPitchVel || 0));
    this.lastYawVel = p.camYawVel || 0; this.lastPitchVel = p.camPitchVel || 0;
    if (Math.abs(dYv) < 20 && Math.abs(dPv) < 20) this.leadSpring.kick(V(-dPv * 0.3 * ld, -dYv * 0.3 * ld, 0));
    // 낮춰 든 소총은 총구가 이미 시선보다 아래를 향한다. 시선을 내릴 때는 낮춤 자세의 숙임(r.x)을 넘는 만큼만 총을 더 숙인다(경계하거나 조준하면 다 따른다).
    // 이전에는 바닥을 내려다보면(시선 43°, 가슴 카메라 30°) 낮춘 총도 13° 더 숙어 받침손이 화면 아래로 빠졌다(A/B 93 '몸 없는 카메라', 총 높이 실험)
    let pitchOff = p.aimPitchOff || 0;
    if (pitchOff < 0 && this.current === 'rifle') {
      const tl = (this.tune || {}).low, lowRx = tl ? tl.r[0] : POSES.rifle.low.r.x;
      pitchOff = Math.min(0, pitchOff + Math.max(0, -lowRx) * (1 - smooth01(this.alert)) * (1 - this.ads));
    }
    const lead = this.leadSpring.step(dt, V(pitchOff, (p.aimYawOff || 0) * ld, 0));
    // 떠도는 자세: 손은 총을 같은 자리에 붙들고 있지 않다. 몇 초 단위로 높이, 좌우, 기울기가 바뀐다(조준할수록 줄어든다)
    // tune.still(검사용): 떠도는 자세와 숨·손떨림을 끈다(조준이 맞는지만 잴 때)
    const still = !!(this.tune || {}).still;
    const hp = t + this.holdPhase, hold = (1 - this.ads * 0.8) * (still ? 0 : 1);
    const dX = noise1(hp * 0.21, 31) * 0.035 * hold, dY = noise1(hp * 0.17, 32) * 0.03 * hold, dRoll = noise1(hp * 0.19, 33) * 0.16 * hold, dPitch = noise1(hp * 0.23, 34) * 0.02 * hold;
    this.time = t;
    // 경계(총을 든 정도): 방아쇠, 조준, 피격, 앞에 보이는 봇(p.threat, main.js가 반응 시간 뒤에 켠다)이 총을 0.12~0.17초 만에
    // 올리고(올리는 빠르기는 매번 다르다), 그런 일이 없이 2.5~4초가 지나면 1초 남짓에 걸쳐 낮춰 든 자세로 내린다.
    // 달리거나 재장전하는 동안은 올리지 않는다
    const T = this.tune || {};
    const hits = p.hits || 0, hitNow = hits > this.lastHits; this.lastHits = hits;
    if (this.triggerHeld || this.pendingShot || p.ads || hitNow || p.threat) {
      if (this.alertHold <= 0) { this.raiseK = 11 + r() * 5; this.holdDur = 2.5 + r() * 1.5; }
      this.alertHold = this.holdDur;
    } else this.alertHold = Math.max(0, this.alertHold - dt);
    const wantUp = this.alertHold > 0 && p.sprint < 0.5 && !this.reload;
    this.alert += ((wantUp ? 1 : 0) - this.alert) * (1 - Math.exp(-dt * (wantUp ? this.raiseK : 1.8)));
    if (T.alert !== undefined) this.alert = T.alert;
    // 자세 섞기: 낮춰 든 자세 ↔ 쏘는 자세(경계) → 조준 → 달리기 → 다루기(재장전) → 파쿠르
    const P = POSES[this.current];
    const BT = BUTT[this.current];
    const pick = (k) => { const o = T[k] ? { p: T[k].p && V(...T[k].p), b: T[k].b && V(...T[k].b), r: V(...T[k].r) } : P[k]; return o.b && BT ? { ...o, p: fromButt(o.b, o.r, BT) } : o; };
    const PL = pick('low'), PF = pick('fire'), PH = pick('handle');
    const a = smooth01(this.alert);
    // 고쳐 쥐는 잔움직임(렌즈 앞 소총과 손 묶음, 2026-12-08): 위의 떠도는 자세(0.1~0.2 Hz)와 손떨림(8~12 Hz) 사이의 0.7~2 Hz 띠.
    //  팔 근육이 총의 무게를 받치며 쉬지 않고 고쳐 잡는 몫이다. 이것이 없으면 제자리에 선 1초 동안 총이 화면에서 1~3 px만 움직이는 초가 있었다
    //  (out/dev/hand/sway.mjs, 1280×720 원시 투영). A/B 179 판정 둘이 '제자리 1초 동안 총과 손이 화면의 같은 자리에 고정'을 공통 격차로 적었다.
    //  조준하면 끄고(조준경 안 흔들림은 위 hold가 맡는다), 총을 든 경계 자세에서도 끈다(견착해 단단히 쥔다. 탄은 총구 축으로 나가므로 겨눈 총을 흔들지 않는다).
    //  처음에는 경계에서 반을 남겼더니 연사 뒤 총구가 멈추는 시간이 늘어 (반2)의 'C5가 가장 빨리 멈춤'이 C5 0.50 / H17 0.53초로 깨졌다. tune.carry(검사가 떠도는 자세를 끄는 값)도 따른다
    const mb = hold * (1 - this.ads) * (1 - a) * (T.carry ?? 1);
    const mX = (noise1(hp * 0.83, 35) * 0.7 + noise1(hp * 1.9, 36) * 0.3) * 0.01 * mb, mY = (noise1(hp * 0.71, 37) * 0.7 + noise1(hp * 1.6, 38) * 0.3) * 0.009 * mb;
    const mPitch = noise1(hp * 0.77, 39) * 0.016 * mb, mYaw = noise1(hp * 0.67, 47) * 0.013 * mb, mRoll = noise1(hp * 0.9, 48) * 0.03 * mb;
    // 몸에 들린 질량(carry.js): 가슴의 가속도, 걸음, 반동, 숨, 손떨림. u는 카메라 기준 병진, th는 지지점(PIVOT)을 축으로 한 회전이다
    const cr = this.carry.update(dt, t, {
      anchor: p.anchor, camQuat: p.camQuat || p.aimQuat, kind: this.current, ads: this.ads, alert: a, sprint: this.sprint, sprintIntent: p.sprint || 0,
      exertion: p.exertion || 0, stress: this.stress, foot: p.foot, moving: p.moving || 0, crouch: p.crouch || 0, speed: p.speed || 0, phase: this.holdPhase, still,
      stiff: this.current === 'rifle' ? this.def.kick?.gun?.stiff ?? 1 : 1,
    });
    // 낮춰 든 동안에도 몇 초마다 고쳐 쥔다: 숙인 정도, 기울기, 높이, 몸에 붙인 정도가 바뀐다(생명마다 위상이 다르다).
    // 몸을 가로지르는 좌우 회전은 작게 둔다(±0.05 rad). 크게 돌리면 총의 축이 카메라 시선과 겹친다(A/B 라운드 40)
    const hq = t + this.holdPhase, ck = T.carry ?? 1;
    const cYaw = noise1(hq * 0.11, 41) * 0.05 * ck, cPitch = noise1(hq * 0.09, 42) * 0.09 * ck, cRoll = noise1(hq * 0.1, 45) * 0.12 * ck;
    const cX = noise1(hq * 0.13, 43) * 0.02 * ck, cY = noise1(hq * 0.12, 44) * 0.025 * ck, cZ = noise1(hq * 0.08, 46) * 0.02 * ck;
    const lr = PL.r.clone().add(V(cPitch, cYaw, cRoll));
    const lowP = (PL.b && BT ? fromButt(PL.b, lr, BT) : PL.p.clone()).add(V(cX, cY, cZ));
    const bp = lowP.lerp(PF.p, a);
    const br = lr.lerp(PF.r, a);
    bp.lerp(mdl.adsP || def.ads, this.ads); br.multiplyScalar(1 - this.ads);
    bp.lerp(P.sprint.p, this.sprint); br.lerp(P.sprint.r, this.sprint);
    const hw = T.handle ? (T.handleW ?? 1) : rl.w;
    if (hw > 0) {
      // 재장전마다 숙임, 기울임, 내림이 다르다
      const R = rl.R || { pitch: 0.35, tilt: 0.5, drop: 0.075 };
      bp.lerp(PH.p.clone().add(V(0, 0.075 - R.drop, 0)), hw); br.lerp(PH.r.clone().multiply(V(0.6 + R.pitch, 1, 0.75 + R.tilt * 0.5)), hw);
    }
    const drop = switchDrop, sw = smooth01(this.stow);
    bp.lerp(P.stow.p, sw); br.lerp(P.stow.r, sw);
    const pos = bp.add(V(dX + mX, dY + mY - this.lower * 0.06 - drop * 0.25, this.lower * 0.06)).add(cr.u);
    const sh = p.shake || [0, 0, 0], rc = p.camRecoil || [0, 0, 0];

    // 총 회전(총 기준): 반동, 달리기 자세, 벽 앞에서 내림, 재장전 기울임
    // 걸음, 반동, 점프와 착지로 총이 늦게 끄덕이고 도는 것은 몸에 들린 질량(cr.th, 지지점 축)이 맡는다
    const rotX = br.x - this.lower * 0.75 - drop * 0.9 + dPitch + mPitch - sh[0] * 0.25 - rc[0];
    const rotY = br.y - sh[1] * 0.25 - rc[1] + mYaw;
    // 비스듬히 기울여 든다(cant). 조준하면 바로 세운다. 카메라가 걸음에 따라 기울면 총은 그 25%만큼 늦는다
    const rotZ = br.z - sh[2] * 0.25 - rc[2] + dRoll + mRoll;
    // 볼 받침: 조준경을 들여다보면 뺨이 개머리판에 붙어 눈(카메라)이 사출동공 가까이 머문다.
    // 흔들림, 걸음, 반동이 총을 밀어도 눈과 사출동공의 어긋남은 일부(조준 끝에서 12%)만 남는다. 남은 만큼 조준경 그림자가 생긴다
    // 소총의 축은 지금 개머리판 끝(몸에 붙은 점)이다. 달리기·재장전·파쿠르 자세로 갈수록 겨드랑이 밑 고정점으로 옮긴다
    let piv = this.current === 'rifle' ? PIVOT.rifle : PIVOT.pistol;
    if (this.current === 'rifle' && PL.b && PF.b) piv = PL.b.clone().lerp(PF.b, a).lerp(PIVOT.rifle, Math.min(1, Math.max(this.sprint, hw, sw)));
    const qLead = new THREE.Quaternion().setFromEuler(new THREE.Euler(lead.x, lead.y, 0, 'YXZ'))
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(cr.th.x, cr.th.y, cr.th.z, 'YXZ')));
    if (mdl.eyePoint && this.ads > 0.001) {
      // 눈점을 카메라(root) 기준으로 구해(어깨 축의 회전까지) 그만큼 총을 되민다
      const e = mdl.eyePoint.clone().applyEuler(new THREE.Euler(rotX, rotY, rotZ, 'YXZ')).add(pos).sub(piv).applyQuaternion(qLead).add(piv);
      pos.addScaledVector(e.applyQuaternion(qLead.clone().invert()), -this.ads * this.ads * (mdl.weld ?? 0.88));
    }

    // root = 카메라(몸). leadPivot = 어깨 쪽 축에서 조준 앞섬과 관성만큼 돈다. gunHolder = 총의 자세
    this.root.position.copy(p.anchor);
    this.root.quaternion.copy(p.camQuat || p.aimQuat);
    this.leadPivot.position.copy(piv);
    this.leadPivot.quaternion.copy(qLead);
    this.gunHolder.position.copy(pos).sub(piv);
    this.gunHolder.rotation.set(rotX, rotY, rotZ, 'YXZ');

    if (this.current === 'pistol' && this.models.pistol.slide) {
      this.slideBack = Math.max(0, (this.slideBack || 0) - dt * 22);
      this.models.pistol.slide.position.z = -0.06 + this.slideBack * 0.03 + (this.state.pistol.ammo === 0 ? 0.03 : 0);
    }

    // 손과 팔. 오른손은 늘 권총손잡이를 쥔다
    this.root.updateMatrixWorld(true);
    const gr = mdl.grips;
    this.handR.position.copy(gr.R.p); this.handR.quaternion.copy(gr.R.q);
    setPose(this.hR.sk, gr.R.pose);
    // 왼손: 쥔 자리 → (재장전) 탄창을 쥔 손바닥이 rl.handL로 간다 → (파쿠르) 장애물 윗면 모서리를 짚는다(월드에 고정)
    let lp = gr.L.p.clone(), lq = gr.L.q.clone(), lpose = gr.L.pose;
    // 견착하면 받침손이 덮개 앞쪽 자리로 미끄러져 나가고, 내리거나 달리면 뒤끝 자리로 물린다(총을 올리는 0.12~0.17초, 내리는 1초 남짓 동안)
    this.fireW = gr.L.fire ? smooth01(this.alert) * (1 - this.sprint) : 0;
    if (this.fireW > 0.001) { const w = this.fireW; lp.lerp(gr.L.fire.p, w); lq.slerp(gr.L.fire.q, w); lpose = lerpPose(lpose, gr.L.fire.pose, w); }
    if (gr.L.ads && this.ads > 0.001) { const w = smooth01(this.ads); lp.lerp(gr.L.ads.p, w); lq.slerp(gr.L.ads.q, w); lpose = lerpPose(lpose, gr.L.ads.pose, w); }
    const gripLp = lp.clone(), gripLq = lq.clone();   // 덮개를 쥔 손(재장전·짚기로 옮기기 전). 받침팔 길이 한계가 이 자리를 본다
    if (rl.handL) {
      const w = rl.handW ?? 1;
      lq.slerp(gr.L.rq, w);
      lp = rl.handL.clone().sub(PALM.clone().applyQuaternion(lq));
      lpose = lerpPose(gr.L.pose, GRAB, w);
    }
    const pk = p.plant;
    this.plantW = pk ? pk.w : Math.max(0, this.plantW - dt * 8);
    if (pk && pk.w > 0) {
      // 손바닥이 윗면에 닿고, 손등은 위, 손가락은 넘는 쪽으로 뻗되 조금 안쪽(오른쪽)으로 돈다. 손은 월드에 머물고 몸이 그 위를 지나간다
      const fwd = V(pk.fx, 0, pk.fz), right = V(-pk.fz, 0, pk.fx);
      const mw = wristFrame(V(0, 1, 0), fwd.multiplyScalar(0.94).addScaledVector(right, 0.34), pk.pos.clone().add(V(0, 0.003, 0)));
      const ml = new THREE.Matrix4().copy(this.gunHolder.matrixWorld).invert().multiply(mw);
      const pp = V(0, 0, 0), pq = new THREE.Quaternion(), ps = V(1, 1, 1); ml.decompose(pp, pq, ps);
      const w = pk.w * pk.w * (3 - 2 * pk.w);
      lp.lerp(pp, w); lq.slerp(pq, w); lpose = lerpPose(lpose, PLANT, w);
    }
    this.handL.position.copy(lp); this.handL.quaternion.copy(lq);
    setPose(this.hL.sk, lpose);
    this.root.updateMatrixWorld(true);
    // 받침팔 길이 한계(소총 세 종 묶음, 2026-12-05): 소총은 받침손이 받쳐 들므로 흔들림·숨·걸음이 총을 앞으로 밀어도 왼팔이 닿는 데까지만 간다.
    //  그 전에는 C5 카빈 낮춤에서 손목이 왼쪽 어깨에서 0.62~0.66 m를 오갔다(숨이 가쁜 쏜 직후가 멀다, check (무3) 0.657 · (받1) 0.65).
    //  손목이 ARM_SOFT를 넘으면 넘은 만큼을 ARM_MAX 안으로 부드럽게 접어, 총 전체(손 포함)를 어깨 쪽으로 당긴다(많아야 ARM_PULL).
    //  낮춤·견착으로 서서 든 자세에만 건다. 재장전·짚기·조준(가상 어깨)과, 총을 다른 자세로 옮기는 달리기·재장전 자세·넣기(파쿠르)·바꾸기에서는 풀린다.
    //  처음에는 앞의 셋에서만 풀었더니 파쿠르로 총을 넣는 동안 크게 당겨 오른 손목이 102°로 꺾였다(check (소2) 기준 90°, 이전 70°)
    this.armPull = 0;
    if (this.current === 'rifle') {
      const steady = 1 - Math.min(1, Math.max(this.sprint, hw, sw, drop));
      const hold = steady * (1 - this.plantW) * (rl.handL ? 1 - (rl.handW ?? 1) : 1) * (1 - smooth01(this.ads * 1.5));
      // 덮개를 쥔 손의 손목으로 잰다. 옮겨 가는 손(짚으러 가는 손, 탄창을 쥔 손)으로 재면 그 손이 멀어지는 만큼 총을 끌어당겨, 짚는 동안 오른 손목이 102°로 꺾였다(check (소2))
      const d = this.root.worldToLocal(this.gunHolder.localToWorld(V(0, 0, this.cuffL ?? 0.042).applyQuaternion(gripLq).add(gripLp))).sub(SHOULDER_J.L), r = d.length();
      if (hold > 0.001 && r > ARM_SOFT) {
        const want = ARM_SOFT + (ARM_MAX - ARM_SOFT) * Math.tanh((r - ARM_SOFT) / (ARM_MAX - ARM_SOFT));
        this.armPull = Math.min(ARM_PULL, (r - want) * hold);
        this.gunHolder.position.addScaledVector(d.divideScalar(r).applyQuaternion(qLead.clone().invert()), -this.armPull);
        this.root.updateMatrixWorld(true);
      }
    }
    capsulesWorld(this.hR.sk, this.handCapsW, 0); capsulesWorld(this.hL.sk, this.handCapsW, HAND_CAPS * 8);
    this.handLWorld = this.handL.localToWorld(PALM.clone());
    this.planted = !!(pk && pk.w > 0.9);
    const rootQ = this.root.quaternion;
    // 팔꿈치는 화면 밖 왼쪽 아래와 오른쪽 아래에 있다. 왼팔은 화면 왼쪽 아래에서 비스듬히 건너와 핸드가드를 받친다.
    // 짚을 때 왼팔은 곧게 뻗으므로 소매가 어깨(카메라 왼쪽 위 뒤)에서 손목까지 이어진다
    // 소매 끝은 장갑 소맷부리의 뒤쪽 절반을 덮는다
    const wristR = this.handR.localToWorld(V(0, 0, 0.042));
    const wristL = this.handL.localToWorld(V(0, 0, this.cuffL ?? 0.042));
    // 팔꿈치: 어깨에서 두 마디로 푼다. 굽는 쪽은 자세의 기준점(EB). 짚을 때 왼팔은 바깥 아래로 굽는다
    const EB = POSES[this.current].elbow, toW = (v) => v.applyQuaternion(rootQ).add(this.root.position);
    const poleL = this.plantW > 0 ? EB.L.clone().lerp(V(-0.45, -0.2, 0.1), this.plantW) : EB.L;
    const wcR = this.root.worldToLocal(wristR.clone()), wcL = this.root.worldToLocal(wristL.clone());
    const aR = solveArm(SHOULDER_J.R, wcR, EB.R), aL = solveArm(SHOULDER_J.L, wcL, poleL);
    // 가상 어깨 쪽 기준점. 짚을 때 왼팔은 실제 어깨 쪽으로 곧게 뻗는다
    const ancL = EB.L.clone();
    if (this.plantW > 0) { const k = this.plantW * this.plantW * (3 - 2 * this.plantW); ancL.lerp(SHOULDER_J.L, k); }
    const noAds = 1 - smooth01(this.ads * 1.5);
    aR.ik *= noAds; aL.ik *= noAds;
    if (T.ikL !== undefined) aL.ik = T.ikL * noAds;   // 살펴보기용(vmTune): 받침팔을 실제 어깨에서 푸는 무게를 정한다
    const BD = POSES[this.current].bend || BEND;
    // 손목 한계(limitWrist): 장갑 축(손바닥 → 소맷부리, 카메라 기준)을 보고 팔꿈치를 돌린다
    const rootQi = rootQ.clone().invert();
    const handAxis = (h, c) => h.localToWorld(V(0, 0, c + 0.1)).sub(h.localToWorld(V(0, 0, c))).applyQuaternion(rootQi).normalize();
    const fR0 = limitWrist(solveBlended(aR, wcR, EB.R, EB.R, BD.R), wcR, handAxis(this.handR, 0.042));
    const fL0 = limitWrist(solveBlended(aL, wcL, ancL, poleL, BD.L), wcL, handAxis(this.handL, this.cuffL ?? 0.042), 1 - this.plantW);
    // 팔뚝을 총 방향으로(alongGun). 총구 방향은 카메라(root) 기준. 왼손은 재장전으로 탄창을 쥐거나 짚는 만큼 풀린다
    const boreC = V(0, 0, -1).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(mdl.group.getWorldQuaternion(new THREE.Quaternion())));
    const AG = T.along === false ? {} : (ALONG[this.current] || {}), holdL = (1 - this.plantW) * (rl.handL ? 1 - (rl.handW ?? 1) : 1);
    //  권총 낮춤은 총구가 아래 앞을 향해, 팔뚝이 그 방향을 따르면 두 팔뚝이 화면 아래를 가로로 덮었다(살펴보기 new1). 든 정도(쏘기·조준)만큼만 건다
    const upK = this.current === 'pistol' ? Math.max(smooth01(this.alert), this.ads) : 1;
    const fR = alongGun(fR0, wcR, boreC, AG.R, upK), fL = alongGun(fL0, wcL, boreC, AG.L, holdL * upK);
    this.alongNow = [fR.along, fL.along];
    this.wristBend = [fR.bend, fL.bend];
    const elbowR = toW(fR.elbow.clone()), elbowL = toW(fL.elbow.clone());
    aimCuff(this.handR, this.hR.sk, elbowR); aimCuff(this.handL, this.hL.sk, elbowL);
    const shR = toW(fR.shoulder.clone()), shL = toW(fL.shoulder.clone());
    // 소매가 말려 올라감(sleeveRide): 그린 소매 끝만 팔꿈치 쪽으로 물린다. 팔 풀이(팔꿈치 자리)는 그대로다. vmTune.sleeveBack(m)은 살펴보기용 덧물림
    // 물러남은 권총(두 팔을 앞으로 뻗어 쥔다)과 짚기에만 둔다. 소총 받침팔은 가슴 카메라가 팔뚝을 거의 길이 방향으로 보아,
    // 소매가 물러나 드러난 손목이 소매 끝 옆의 둥근 원판으로 읽혔다(A/B 105, 살펴보기 S3b). 무기를 바꿀 때는 0.2초쯤에 걸쳐 바뀐다
    const rideTgt = this.current === 'pistol' ? 1 : 0;
    this.rideK = this.rideK === undefined ? rideTgt : this.rideK + (rideTgt - this.rideK) * Math.min(1, dt * 6);
    const sbk = T.sleeveBack ?? 0, rideR = sleeveRide(SHOULDER_J.R, wcR) * this.rideK + sbk, rideL = sleeveRide(SHOULDER_J.L, wcL) * Math.max(this.rideK, this.plantW) + sbk;
    const endR = rideR > 0 ? wristR.clone().addScaledVector(wristR.clone().sub(elbowR).normalize(), -rideR) : wristR;
    const endL = rideL > 0 ? wristL.clone().addScaledVector(wristL.clone().sub(elbowL).normalize(), -rideL) : wristL;
    this.sleeveRideNow = [rideR, rideL];
    placeLimb(this.foreR, elbowR, endR); placeLimb(this.foreL, elbowL, endL);
    // 위팔은 풀이한 어깨에서 끝난다. 가상 어깨가 렌즈 앞에 와서(짚을 때) 보이는 어깨 쪽 끝은 끝 막이(sleeveCap)가 막는다.
    //  그 끝을 감추려고 위팔을 렌즈 뒤까지 늘였더니(try2~try6) 짚는 순간 화면 왼쪽 3분의 1을 덮는 검은 기둥이 됐다(A/B 101, 판정 둘 다 기준선)
    placeLimb(this.upR, shR, elbowR); placeLimb(this.upL, shL, elbowL);
    this.elR.position.copy(elbowR); this.elL.position.copy(elbowL);
    this.elR.quaternion.copy(this.foreR.quaternion); this.elL.quaternion.copy(this.foreL.quaternion);
    this.upR.visible = this.elR.visible = !this.hidden; this.upL.visible = this.elL.visible = !this.hidden;
    this.armsCam = { R: aR, L: aL, wR: wcR, wL: wcL };
    // 검사용: 실제로 그린 어깨, 팔꿈치, 손목(카메라 기준)과 위팔이 보이는지
    const cl = (v) => this.root.worldToLocal(v.clone());
    this.armsDrawn = { R: { s: cl(shR), e: cl(elbowR), w: cl(wristR), up: this.upR.visible }, L: { s: cl(shL), e: cl(elbowL), w: cl(wristL), up: this.upL.visible } };
    this.elbowW = [elbowR, elbowL];   // 입은 사람의 위팔이 뷰모델의 빛을 가리는 자리(materials.js setBodyArms)
    this.shoulderW = [aR.ik > 0.5 ? shR : null, aL.ik > 0.5 ? shL : null];

    mdl.muzzle.getWorldPosition(this.muzzleWorld);
    this.dirWorld.set(0, 0, -1).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(mdl.muzzle.matrixWorld)).normalize();

    for (const m of this.droppedMags) {
      if (m.rest) continue;
      m.v.y -= 9.8 * dt; m.m.position.addScaledVector(m.v, dt); m.m.rotation.x += m.spin * dt;
      const gh = p.level.groundHeight(m.m.position.x, m.m.position.z, m.m.position.y + 0.05, 0, 0.1);
      if (m.m.position.y < gh + 0.02) { m.m.position.y = gh + 0.02; if (!m.landed) { m.landed = true; this.events.push({ type: 'magDrop', pos: m.m.position.clone(), mat: p.level.floorMaterial(m.m.position.x, gh, m.m.position.z) }); } m.v.multiplyScalar(0.25); m.v.y = Math.abs(m.v.y) * 0.2; m.spin *= 0.3; if (m.v.length() < 0.2) m.rest = true; }
    }
  }

  dropMag(mdl) {
    const m = mdl.mag.clone(true); m.visible = true;
    mdl.mag.getWorldPosition(m.position); mdl.mag.getWorldQuaternion(m.quaternion);
    this.root.parent.add(m);
    const v = V(0, -1.2, 0).add(V((this.rng() - 0.5) * 0.6, 0, (this.rng() - 0.5) * 0.6));
    this.droppedMags.push({ m, v, spin: (this.rng() - 0.5) * 12, rest: false });
    if (this.droppedMags.length > 8) { const o = this.droppedMags.shift(); o.m.parent?.remove(o.m); }
  }
  showHeldMag(mdl, on) {
    // 쥔 손가락 안에 탄창 몸통이 있고 윗부분(급탄구)이 엄지 쪽으로 나온다
    if (on && !this.heldMag) { this.heldMag = mdl.mag.clone(true); this.heldMag.visible = true; this.handL.add(this.heldMag); this.heldMag.position.set(0.012, -0.04, -0.072); this.heldMag.rotation.set(0, 0, -Math.PI / 2); }
    if (!on && this.heldMag) { this.handL.remove(this.heldMag); this.heldMag = null; }
  }

  ejectCasing(fx, bodyVel) {
    const mdl = this.model;
    const p = new THREE.Vector3(); mdl.ejection.getWorldPosition(p);
    const q = new THREE.Quaternion(); mdl.ejection.getWorldQuaternion(q);
    const v = V(1.6 + this.rng() * 1.2, 1.0 + this.rng() * 0.9, 0.3 + this.rng() * 0.5).applyQuaternion(q).add(bodyVel);
    fx.casing(p, v, this.current === 'rifle' ? 'rifle' : 'pistol');
  }
}

export { WEAPONS };
