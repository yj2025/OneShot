// 장갑 낀 손: 해부 치수를 따른 뼈대에 부드럽게 이은 거리장(SDF)으로 표면을 짓고, 격자에서 메시로 뽑아 뼈마다 가중치를 준 스키닝 메시로 만든다.
// 쥔 자세는 손가락을 손잡이(상자 거리장)에 닿을 때까지 오므려서 구한다(마디마다 닿으면 그 마디와 그 앞쪽 마디를 멈추고 끝 마디만 더 굽힌다).
// 처음 구현은 둥근 상자 22개였다. 마디 사이가 이어지지 않고 손가락이 네모나서 critic이 16~28라운드 내내 '손가락 없는 덩어리'로 꼽았다(2026-11-15).
//
// 손 기준(오른손): 원점 = 손목 관절, −Z = 손가락 쪽, +Y = 손등, −Y = 손바닥, −X = 엄지 쪽. 왼손은 X를 뒤집은 거울상이다.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------- 치수(장갑 두께 포함, m) ----------
// mcp: 손허리손가락 관절, splay: 손가락이 벌어진 각(Y축), lens: 마디 길이(첫·가운데·끝), rad: 관절마다 반지름(MCP, PIP, DIP, 끝)
const FINGERS = [
  { mcp: [-0.0292, 0.0012, -0.0905], splay: -0.07, lens: [0.0405, 0.0240, 0.0185], rad: [0.0107, 0.0100, 0.0092, 0.0083] },   // 검지
  { mcp: [-0.0094, 0.0018, -0.0945], splay: -0.012, lens: [0.0445, 0.0275, 0.0195], rad: [0.0111, 0.0103, 0.0095, 0.0085] }, // 중지
  { mcp: [0.0101, 0.0006, -0.0912], splay: 0.05, lens: [0.0415, 0.0262, 0.0190], rad: [0.0105, 0.0098, 0.0090, 0.0081] },    // 약지
  { mcp: [0.0279, -0.0016, -0.0838], splay: 0.12, lens: [0.0330, 0.0195, 0.0172], rad: [0.0093, 0.0086, 0.0079, 0.0072] },   // 새끼
];
// 엄지: 손목 쪽 안장 관절(CMC)에서 손바닥 아래 앞쪽으로 뻗는다. flex 축은 엄지가 손바닥 쪽으로 감기는 축
const THUMB = { cmc: [-0.0205, -0.0095, -0.021], dir: [-0.6, -0.36, -0.715], lens: [0.041, 0.031, 0.0245], rad: [0.0150, 0.0130, 0.0117, 0.0099] };
// 묶는 자세(바인드 포즈): 반쯤 굽힌 손. 펼친 손(짚기)과 꽉 쥔 손(손잡이) 사이라 어느 쪽으로 굽혀도 피부(장갑)가 덜 무너진다
export const BIND = { f: [[0.35, 0, 0.4, 0.2], [0.35, 0, 0.42, 0.2], [0.35, 0, 0.42, 0.2], [0.35, 0, 0.4, 0.2]], t: [0.15, 0, 0, 0.15, 0.15] };

const qAxis = (x, y, z, a) => new THREE.Quaternion().setFromAxisAngle(V(x, y, z), a);
// 엄지의 기본 방향: −Z가 dir을 향하고, X(굽힘 축)는 (−Y) × dir. 그래야 굽힘(+)이 손바닥 쪽(−Y)으로 감긴다
const THUMB_Q = (() => {
  const z = V(...THUMB.dir).normalize().negate();          // 뼈의 +Z(손목 쪽)
  const x = new THREE.Vector3().crossVectors(V(0, -1, 0), V(...THUMB.dir).normalize()).normalize();
  const y = new THREE.Vector3().crossVectors(z, x).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
})();

// ---------- 뼈대 ----------
// 뼈: 0 손목, 1~12 손가락(손가락마다 첫·가운데·끝), 13~15 엄지(손허리·첫·끝). mir = 1(오른손) 또는 −1(왼손)
// 거울상: 위치 x → −x, 회전 (x, y, z, w) → (x, −y, −z, w), 굽힘(X축)은 그대로이고 벌림·비틀림(Y·Z축)은 부호가 바뀐다
function mirQ(q, mir) { return mir > 0 ? q : new THREE.Quaternion(q.x, -q.y, -q.z, q.w); }
export function makeSkeleton(mir = 1) {
  const root = new THREE.Bone(); root.name = 'wrist';
  const bones = [root], rest = [new THREE.Quaternion()];
  for (const F of FINGERS) {
    let parent = root;
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Bone();
      if (k === 0) b.position.set(F.mcp[0] * mir, F.mcp[1], F.mcp[2]); else b.position.set(0, 0, -F.lens[k - 1]);
      const q = k === 0 ? qAxis(0, 1, 0, -F.splay) : new THREE.Quaternion();
      rest.push(mirQ(q, mir)); parent.add(b); bones.push(b); parent = b;
    }
  }
  let parent = root;
  for (let k = 0; k < 3; k++) {
    const b = new THREE.Bone();
    if (k === 0) b.position.set(THUMB.cmc[0] * mir, THUMB.cmc[1], THUMB.cmc[2]); else b.position.set(0, 0, -THUMB.lens[k - 1]);
    rest.push(mirQ(k === 0 ? THUMB_Q.clone() : new THREE.Quaternion(), mir)); parent.add(b); bones.push(b); parent = b;
  }
  // 소맷부리 뼈(16): 손목 축(CUFF_PIVOT)에 두고 weapons.js aimCuff가 팔뚝 방향으로 돌린다
  const cuffBone = new THREE.Bone(); cuffBone.name = 'cuff'; cuffBone.position.set(0, 0, CUFF_PIVOT);
  root.add(cuffBone); bones.push(cuffBone); rest.push(new THREE.Quaternion());
  const sk = { root, bones, rest, mir };
  setPose(sk, BIND);
  return sk;
}
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
// pose.f[i] = [MCP 굽힘, MCP 벌림, PIP 굽힘, DIP 굽힘], pose.t = [CMC 굽힘, CMC 벌림, CMC 비틀림(맞섬), MCP 굽힘, IP 굽힘] (라디안, 굽힘 +는 손바닥 쪽)
export function setPose(sk, pose) {
  const { bones, rest, mir } = sk;
  for (let i = 0; i < 4; i++) {
    const [mf, ma, pf, df] = pose.f[i];
    bones[1 + i * 3].quaternion.copy(rest[1 + i * 3]).multiply(mirQ(_qa.setFromAxisAngle(V(0, 1, 0), -ma), mir)).multiply(_qb.setFromAxisAngle(V(1, 0, 0), -mf));
    bones[2 + i * 3].quaternion.setFromAxisAngle(V(1, 0, 0), -pf);
    bones[3 + i * 3].quaternion.setFromAxisAngle(V(1, 0, 0), -df);
  }
  const [cf, ca, cr, tm, ti] = pose.t;
  bones[13].quaternion.copy(rest[13]).multiply(mirQ(_qa.setFromAxisAngle(V(0, 0, 1), cr), mir)).multiply(mirQ(_qb.setFromAxisAngle(V(0, 1, 0), -ca), mir)).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -cf));
  bones[14].quaternion.setFromAxisAngle(V(1, 0, 0), -tm);
  bones[15].quaternion.setFromAxisAngle(V(1, 0, 0), -ti);
}
export function lerpPose(a, b, t) {
  const L = (x, y) => x + (y - x) * t;
  return { f: a.f.map((r, i) => r.map((v, k) => L(v, b.f[i][k]))), t: a.t.map((v, k) => L(v, b.t[k])) };
}
export const clonePose = (p) => ({ f: p.f.map(r => r.slice()), t: p.t.slice() });

// 관절 위치(손 기준, 지금 자세). 손가락마다 [MCP, PIP, DIP, 끝], 엄지 [CMC, MCP, IP, 끝]
const _m = new THREE.Matrix4();
export function joints(sk, frame = null) {
  sk.root.updateMatrixWorld(true);
  const inv = frame ? null : _m.copy(sk.root.matrixWorld).invert();
  const toL = (b, off) => { const v = V(0, 0, off).applyMatrix4(b.matrixWorld); return frame ? v : v.applyMatrix4(inv); };
  const out = { f: [], t: [] };
  for (let i = 0; i < 4; i++) {
    const F = FINGERS[i], b = [sk.bones[1 + i * 3], sk.bones[2 + i * 3], sk.bones[3 + i * 3]];
    out.f.push([toL(b[0], 0), toL(b[1], 0), toL(b[2], 0), toL(b[2], -F.lens[2])]);
  }
  const t = [sk.bones[13], sk.bones[14], sk.bones[15]];
  out.t = [toL(t[0], 0), toL(t[1], 0), toL(t[2], 0), toL(t[2], -THUMB.lens[2])];
  return out;
}

// 맞닿음 가림용 캡슐(materials.js setHandCaps): 손가락마다 세 마디, 엄지 세 마디. 월드 좌표의 양 끝과 반지름을 out[o..]에 8개씩 쓴다.
// 반지름은 마디 사이 굵기(SHAFT 0.88)보다 조금 가늘게(0.8) 두어, 형상의 면 위 점이 자기 캡슐 안으로 들어가지 않게 한다.
// 뼈의 월드 행렬은 부른 쪽이 갱신해 둔다(weapons.js가 손을 놓은 뒤 root.updateMatrixWorld)
const _ca = new THREE.Vector3(), CAP_R = 0.8;
function capEnd(b, off, out, o, r) { _ca.set(0, 0, off).applyMatrix4(b.matrixWorld); out[o] = _ca.x; out[o + 1] = _ca.y; out[o + 2] = _ca.z; out[o + 3] = r * CAP_R; }
export function capsulesWorld(sk, out, o) {
  for (let i = 0; i < 4; i++) {
    const F = FINGERS[i];
    for (let s = 0; s < 3; s++, o += 8) {
      capEnd(sk.bones[1 + i * 3 + s], 0, out, o, F.rad[s]);
      if (s < 2) capEnd(sk.bones[2 + i * 3 + s], 0, out, o + 4, F.rad[s + 1]); else capEnd(sk.bones[3 + i * 3], -F.lens[2], out, o + 4, F.rad[3]);
    }
  }
  for (let s = 0; s < 3; s++, o += 8) {
    capEnd(sk.bones[13 + s], 0, out, o, THUMB.rad[s]);
    if (s < 2) capEnd(sk.bones[14 + s], 0, out, o + 4, THUMB.rad[s + 1]); else capEnd(sk.bones[15], -THUMB.lens[2], out, o + 4, THUMB.rad[3]);
  }
  return o;
}

// ---------- 거리장 ----------
function sdRoundCone(px, py, pz, a, b, r1, r2) {
  // Inigo Quilez, 두 구를 잇는 원뿔(정확한 거리)
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
  const l2 = bax * bax + bay * bay + baz * baz, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const pax = px - a.x, pay = py - a.y, paz = pz - a.z;
  const y = pax * bax + pay * bay + paz * baz, z = y - l2;
  const qx = pax * l2 - bax * y, qy = pay * l2 - bay * y, qz = paz * l2 - baz * y;
  const x2 = qx * qx + qy * qy + qz * qz, y2 = y * y * l2, z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}
function sdEllipsoid(px, py, pz, c, r) {
  const x = (px - c.x) / r.x, y = (py - c.y) / r.y, z = (pz - c.z) / r.z;
  const k0 = Math.sqrt(x * x + y * y + z * z);
  const x1 = x / r.x, y1 = y / r.y, z1 = z / r.z, k1 = Math.sqrt(x1 * x1 + y1 * y1 + z1 * z1);
  return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(r.x, r.y, r.z);
}
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

// 바인드 포즈의 관절로 손의 거리장을 짓는다. 부위별 거리도 돌려준다(정점 색과 스키닝에 쓴다)
// 방향을 가진 타원체: 중심 c, 서로 수직인 단위 축 ax(가로), ay(높이), az(길이)와 그 축의 반지름 r
function sdOEllipsoid(px, py, pz, c, ax, ay, az, r) {
  const dx = px - c.x, dy = py - c.y, dz = pz - c.z;
  const x = (dx * ax.x + dy * ax.y + dz * ax.z) / r.x, y = (dx * ay.x + dy * ay.y + dz * ay.z) / r.y, z = (dx * az.x + dy * az.y + dz * az.z) / r.z;
  const k0 = Math.sqrt(x * x + y * y + z * z);
  const x1 = x / r.x, y1 = y / r.y, z1 = z / r.z, k1 = Math.sqrt(x1 * x1 + y1 * y1 + z1 * z1);
  return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(r.x, r.y, r.z);
}
// 두 거리의 둥근 교집합(모서리 반지름 r): 띠와 고리처럼 모서리가 무른 판
const rInter = (a, b, r) => { const x = a + r, y = b + r; return Math.hypot(Math.max(x, 0), Math.max(y, 0)) + Math.min(Math.max(x, y), 0) - r; };

// 장갑 부품(2026-11-25 장갑 묶음). 화면에서 손가락 하나는 20~30화소라, 그 크기에서 읽히는 형태만 둔다.
// 이전 장갑은 둥근 원뿔을 부드럽게 이어 손가락이 관절까지 고르게 가늘어졌고, 마디 보호대는 높이 5 mm의 둥근 띠, 손목 띠는 색뿐이라
// 가까이서도 '매끈한 고무 손'이었다(critic 16~57라운드의 '손가락 마디 없는 부푼 덩어리').
//  손가락 마디: 관절(PIP, DIP) 혹이 마디 사이보다 굵다(마디 사이는 관절 반지름의 SHAFT배). 실제 손가락은 가운데 마디가 관절보다 15%쯤 가늘다
//  고무 보호대: 손허리손가락 관절(MCP) 위 마디마다 솟은 혹(3~4 mm)과 그 사이 다리, 첫 마디 손등의 덧댄 패드, 엄지 첫 마디 패드
//  손목: 소맷부리(네오프렌)는 손목 뒤 12 cm까지 가고(소매가 말려 올라가도 틈이 없다, weapons.js sleeveRide), 손목 축(CUFF_PIVOT) 뒤는
//        손이 아니라 팔뚝을 따라 굽는다(소맷부리 뼈 16, weapons.js aimCuff). 끝은 둥글게 닫는다.
//        손목 축 바로 뒤를 두르는 조임 띠(벨크로, 폭 3.2 cm, 두께 2 mm)와 손등 바깥쪽의 당김 고리(고무, 띠 위로 1.4 mm)가 손목 경계를 만든다.
//        소매가 말려 올라가 드러나는 자리가 이 띠다(무늬 없는 소맷부리가 드러나면 '원통'으로 읽혔다, A/B 105)
const SHAFT = 0.88;
export const CUFF_END = 0.12, CUFF_PIVOT = 0.042;
// 팔뚝(2026-11-28): 천 소매(weapons.js clothSleeveGeo)가 얹히는 몸이자 장갑 소맷부리가 들어가는 팔이다. 반지름은 소매 끝(손목 쪽)에서 ARM_R.wrist,
//  팔꿈치에서 ARM_R.elbow로 곧게 굵어지고, 천은 그 위 2.5 mm에 얹힌다(cloth.js h). 소매 끝은 손목 축(CUFF_PIVOT)에서 팔꿈치 쪽으로 0~RIDE_MAX 물러난다
//  (weapons.js sleeveRide). 팔과 소맷부리의 굵기가 두 파일에 따로 있을 때는 소맷부리(가로 3.3~3.7 cm에 띠 2.6 mm)가 팔(3.1 cm)보다 굵어,
//  팔에 얹혀 가늘어지는 천을 소맷부리가 뚫고 나왔다(A/B 111의 '소매 위 검은 점'). 천을 소맷부리에 맞추면 가늘어짐을 잃었다(112 나선, 113 혹)
export const ARM_R = { wrist: 0.031, elbow: 0.042 }, FORE_LEN = 0.27, RIDE_MAX = 0.035;
// 손 좌표 z(손목 축 뒤) 자리에서 소맷부리가 쓸 수 있는 팔의 반지름: 소매 끝이 0~RIDE_MAX 어디에 있어도 그 자리의 팔이다(가장 많이 물러났을 때가 가장 가늘다)
export const armRoom = (pz) => ARM_R.wrist + ((ARM_R.elbow - ARM_R.wrist) * Math.max(0, pz - CUFF_PIVOT - RIDE_MAX)) / (FORE_LEN - RIDE_MAX);
const STRAP = { z: 0.060, half: 0.016, t: 0.0020 };
// 소맷부리 단면(타원)의 가로 반지름(손 좌표 z)과 세로 ÷ 가로. 손목 축 뒤에서는 띠를 두른 바깥(가로 + 띠 + 가운데 비킴 0.2 mm)이
//  팔(armRoom) 위 CUFF_FIT 안에 든다. 천은 팔 위 2.5 mm에 얹히므로 그만큼이 틈이다. 손목 축 앞(손바닥 쪽)은 소매 밖이라 조금 넓다
const CUFF_FIT = 0.0005, CUFF_RY_K = 0.76;
const cuffRx = (pz) => {
  const back = armRoom(Math.max(pz, CUFF_PIVOT)) + CUFF_FIT - STRAP.t - 0.0002;
  return back + 0.0012 * Math.max(0, Math.min(1, (0.03 - pz) / 0.03));
};
// 장갑의 판 재질 표(2026-11-27): weapons.js 재질 표의 장갑 줄을 판으로 나눈 것이다. 검사 (l) ②③이 판마다 이 값과 견준다(check.mjs에 사본이 있다).
//  반사율은 선형 값이다. 재질 glove의 색(weapons.js GLOVE_HEX)이 손등 천이고, 정점 색은 그 판의 반사율 ÷ 손등 천이다.
//  gloss는 매끈한 유전체(materials.js aGloss: 거칠기 0.52, F0 0.04)이고, 0이면 섬유의 결 반사만 있는 천이다. 순서가 정점의 판 번호(aPanel)다.
//  값은 2026-11-25 장갑 묶음이 손등 천의 배수로 정한 것(가죽 0.62, 고무 0.5, 네오프렌 0.86, 벨크로 띠 1.25)을 그대로 옮겼다.
//  실측(Unity 'Dark Dielectric Materials'의 sRGB 값을 선형으로): 검은 가죽 1.7~1.9%, 거친 검은 고무 2.2~3.2%(Filament 문서의 고무 3.6%).
//  고무는 1.5%로 실측 범위 밑이었고, 2026-11-28 소맷부리 묶음에서 범위 안(2.6%)으로 옮겼다
export const GLOVE_PANELS = [
  { key: 'knit', albedo: 0.030, gloss: 0 },       // 손등 천(검은 합성섬유 니트)
  { key: 'leather', albedo: 0.0186, gloss: 1 },   // 합성 가죽(손바닥, 손가락 안쪽, 손끝)
  { key: 'rubber', albedo: 0.026, gloss: 1, aoNorm: true },     // 고무(마디 보호대, 손등·엄지 패드, 당김 고리)
  { key: 'neoprene', albedo: 0.0258, gloss: 0 },  // 네오프렌(소맷부리. 겉은 저지 천)
  { key: 'strap', albedo: 0.0375, gloss: 0, aoNorm: true },     // 벨크로 고리 천(조임 띠)
];
// aoNorm: 덧댄 작은 판(고무 보호대·패드·당김 고리, 조임 띠). 판 둘레의 틈 그늘(아래 ao)이 판 넓이의 큰 몫이라 판 평균이 표보다 10% 어두웠다(넓이 가중 0.90).
//  솔기(materials.js BC_SURF_GLOVE)까지 더해 보는 각에 따라 실효 반사율이 표의 0.71~0.80배로 흔들렸다(검사 (l)②, 하한 0.75. 렌즈 앞 총과 손 묶음 2026-12-07의
//  낮춤 자세에서 오른손이 화면에 들어오며 0.74·0.71이 됐다). 이 판은 틈 그늘을 판 평균이 1이 되게 나눠, 틈은 그대로 어둡고 판 평균은 표 값이 되게 한다.
//  넓은 판(손등 천, 가죽, 네오프렌)은 둘레의 몫이 작아 그대로 둔다
const PANEL = Object.fromEntries(GLOVE_PANELS.map((p, i) => [p.key, i]));
const PANEL_REL = GLOVE_PANELS.map((p) => p.albedo / GLOVE_PANELS[0].albedo);
function handField(J) {
  const P = (v) => V(v.x, v.y, v.z);
  // 손바닥: 손목 가까운 곳에서 MCP로 가는 손허리뼈 넷(손등이 살짝 둥글게)
  const metaBase = [V(-0.0175, 0.0005, -0.014), V(-0.006, 0.0015, -0.012), V(0.0058, 0.0005, -0.0135), V(0.0165, -0.0015, -0.016)];
  const metaR = [[0.0128, 0.0124], [0.013, 0.0128], [0.0122, 0.012], [0.0118, 0.0108]];
  const mcp = J.f.map(f => P(f[0]));
  // 마디마다의 틀: d 마디 방향(손끝 쪽), up 손등 쪽, side 옆. 관절의 틀은 앞뒤 마디의 평균
  const frame = (a, b) => { const d = b.clone().sub(a).normalize(); const up = V(0, 1, 0).sub(d.clone().multiplyScalar(d.y)).normalize(); const side = new THREE.Vector3().crossVectors(up, d).normalize(); return { d, up, side }; };
  const mixF = (A, B) => { const d = A.d.clone().add(B.d).normalize(); const side = new THREE.Vector3().crossVectors(A.up.clone().add(B.up).normalize(), d).normalize(); return { d, up: new THREE.Vector3().crossVectors(d, side).normalize(), side }; };
  const FR = J.f.map((j) => [frame(j[0], j[1]), frame(j[1], j[2]), frame(j[2], j[3])]);
  const JF = FR.map((f) => [null, mixF(f[0], f[1]), mixF(f[1], f[2])]);
  // 고무 보호대: MCP 위 혹 넷과 그 사이 다리, 첫 마디 손등 패드(가운데 마디에도 두면 가까이서 손가락이 구슬을 꿴 것처럼 보였다)
  const knuck = [0, 1, 2, 3].map((i) => { const F = FINGERS[i], f = FR[i][0], k = F.rad[0] / 0.0107; return { c: J.f[i][0].clone().addScaledVector(f.up, F.rad[0] * 0.86).addScaledVector(f.d, -0.002), f, r: V(0.0094 * k, 0.0046, 0.0088) }; });
  const bridge = [0, 1, 2].map((i) => [knuck[i].c.clone().addScaledVector(knuck[i].f.up, -0.0016), knuck[i + 1].c.clone().addScaledVector(knuck[i + 1].f.up, -0.0016)]);
  const proxPad = [0, 1, 2, 3].map((i) => { const F = FINGERS[i], f = FR[i][0], j = J.f[i]; const L = j[1].distanceTo(j[0]); return { c: j[0].clone().lerp(j[1], 0.56).addScaledVector(f.up, F.rad[0] * 0.84), f, r: V(F.rad[0] * 0.7, 0.003, L * 0.3) }; });
  const thumbJ = J.t.map(P);
  const TF = [frame(thumbJ[0], thumbJ[1]), frame(thumbJ[1], thumbJ[2]), frame(thumbJ[2], thumbJ[3])];
  const thumbPad = (() => { const f = TF[1], L = thumbJ[2].distanceTo(thumbJ[1]); return { c: thumbJ[1].clone().lerp(thumbJ[2], 0.5).addScaledVector(f.up, THUMB.rad[1] * (SHAFT + 0.04) * 0.85), f, r: V(THUMB.rad[1] * 0.62, 0.0028, L * 0.32) }; })();
  const thumbIP = mixF(TF[1], TF[2]);
  // 손목과 장갑 소맷부리(타원 단면): 손목은 납작하다(가로 0.03, 세로 0.022). 팔뚝 쪽으로 조금 벌어진다
  const cuffA = V(0, -0.002, -0.004), cuffB = V(0, -0.001, CUFF_END);
  const cuffEll = (pz) => {
    const t = Math.max(0, Math.min(1, (pz - cuffA.z) / (cuffB.z - cuffA.z)));
    const rx = cuffRx(pz);
    return { rx, ry: rx * CUFF_RY_K, cy: cuffA.y + (cuffB.y - cuffA.y) * t };
  };
  const ellSide = (px, py, pz, grow) => { const E = cuffEll(pz), rx = E.rx + grow, ry = E.ry + grow; return (Math.sqrt((px / rx) ** 2 + ((py - E.cy) / ry) ** 2) - 1) * Math.min(rx, ry); };
  // 팔꿈치 쪽 끝은 반지름 1.2 cm로 둥글게 닫는다. 평평한 끝면은 소매 밖으로 나오면 '무늬 없는 원판'으로 보였다(A/B 105)
  const sdCuff = (px, py, pz) => rInter(ellSide(px, py, pz, 0), Math.max(cuffA.z - pz, pz - cuffB.z), pz > 0.06 ? 0.012 : 0.0005);
  const sdStrap = (px, py, pz) => rInter(ellSide(px, py, pz, STRAP.t), Math.abs(pz - STRAP.z) - STRAP.half, 0.0011);
  // 당김 고리: 손등 바깥쪽(새끼 쪽 +X, 왼손은 거울) 띠 위의 고무판(두께 TAB_T). 띠의 손 쪽 가장자리보다 몇 mm 더 나온다.
  //  띠 겉면을 따라 휜다(띠 바깥 TAB_T 껍질을 고리 자리로 자름). 평평한 판은 폭 2.1 cm의 모서리가 휜 띠에서 약 2 mm 떠서(계산), 얇게 하면 띠 위에 뜬 판이 된다
  const TAB_T = 0.0014;
  const tab = (() => {
    const E = cuffEll(STRAP.z), th = 1.0, rx = E.rx + STRAP.t, ry = E.ry + STRAP.t;
    const n = V(Math.cos(th) / rx, Math.sin(th) / ry, 0).normalize(), t = V(-n.y, n.x, 0);
    return { c: V(Math.cos(th) * rx, E.cy + Math.sin(th) * ry, STRAP.z - 0.004), n, t, h: V(0.0105, 0, 0.0155) };
  })();
  const sdTab = (px, py, pz) => {
    const dx = px - tab.c.x, dy = py - tab.c.y;
    const a = Math.abs(dx * tab.t.x + dy * tab.t.y) - tab.h.x, b = -(dx * tab.n.x + dy * tab.n.y) - 0.004, c = Math.abs(pz - tab.c.z) - tab.h.z;
    return rInter(rInter(Math.max(ellSide(px, py, pz, STRAP.t + TAB_T), b), a, 0.0006), c, 0.0006);
  };
  const pads = [
    { c: V(0.0005, -0.0085, -0.058), r: V(0.034, 0.0115, 0.032) },   // 손바닥 가운데
    { c: V(0.0215, -0.0075, -0.037), r: V(0.0135, 0.0115, 0.03) },   // 새끼 두덩
    { c: V(-0.0215, -0.0105, -0.03), r: V(0.0165, 0.0135, 0.026) },  // 엄지 두덩
  ];
  const oe = (px, py, pz, o) => sdOEllipsoid(px, py, pz, o.c, o.f.side, o.f.up, o.f.d, o.r);
  const parts = (px, py, pz) => {
    let palm = 1;
    for (let i = 0; i < 4; i++) palm = smin(palm, sdRoundCone(px, py, pz, metaBase[i], mcp[i], metaR[i][0], metaR[i][1]), 0.014);
    for (const p of pads) palm = smin(palm, sdEllipsoid(px, py, pz, p.c, p.r), 0.01);
    const cuff = sdCuff(px, py, pz);
    palm = smin(palm, cuff, 0.012);
    const strap = sdStrap(px, py, pz), tb = sdTab(px, py, pz);
    // 보호대: 혹끼리는 다리로 잇고, 손등과는 작은 반지름으로만 잇는다(field). 경계가 선다
    let guard = 1;
    for (const k of knuck) guard = Math.min(guard, oe(px, py, pz, k));
    for (const [a, b] of bridge) guard = smin(guard, sdRoundCone(px, py, pz, a, b, 0.0038, 0.0038), 0.0018);
    const fing = [];
    let padD = guard;
    for (let i = 0; i < 4; i++) {
      const F = FINGERS[i], j = J.f[i];
      let d = 1;
      for (let k = 0; k < 3; k++) d = smin(d, sdRoundCone(px, py, pz, j[k], j[k + 1], F.rad[k] * (k === 0 ? 1 : SHAFT), F.rad[k + 1] * (k === 2 ? 0.95 : SHAFT)), 0.0022);
      for (let k = 1; k <= 2; k++) { const f = JF[i][k]; d = smin(d, sdOEllipsoid(px, py, pz, j[k], f.side, f.up, f.d, V(F.rad[k], F.rad[k] * 0.94, F.rad[k] * 0.74)), 0.0018); }
      const pp = oe(px, py, pz, proxPad[i]);
      padD = Math.min(padD, pp);
      fing.push(smin(d, pp, 0.0012));
    }
    let th = 1;
    for (let k = 0; k < 3; k++) th = smin(th, sdRoundCone(px, py, pz, thumbJ[k], thumbJ[k + 1], THUMB.rad[k] * (k === 0 ? 1 : SHAFT + 0.04), THUMB.rad[k + 1] * (k === 2 ? 0.95 : SHAFT + 0.04)), 0.0022);
    th = smin(th, sdOEllipsoid(px, py, pz, thumbJ[2], thumbIP.side, thumbIP.up, thumbIP.d, V(THUMB.rad[2], THUMB.rad[2] * 0.94, THUMB.rad[2] * 0.76)), 0.0018);
    const tp = oe(px, py, pz, thumbPad);
    padD = Math.min(padD, tp);
    th = smin(th, tp, 0.0012);
    return { palm, cuff, guard, padD, strap, tab: tb, fing, th };
  };
  // 보호대와 조임 띠는 손바닥·손가락을 이은 다음에 붙인다(손가락과의 큰 반지름 잇기가 혹을 메우지 않게)
  const field = (px, py, pz) => {
    const q = parts(px, py, pz);
    let d = smin(q.palm, q.th, 0.011);
    for (let i = 0; i < 4; i++) d = Math.min(d, smin(q.palm, q.fing[i], 0.0065));
    d = smin(d, q.guard, 0.0016);
    return Math.min(d, smin(q.strap, q.tab, 0.0008));
  };
  return { field, parts };
}

// ---------- 표면 뽑기: surface nets ----------
// 칸마다 부호가 바뀌면 그 칸 안에 정점 하나(모서리 교차점의 평균)를 두고, 부호가 바뀌는 격자 모서리마다 그 둘레 네 칸을 사각형으로 잇는다.
// 정점은 거리장의 기울기를 따라 표면으로 두 번 당긴다
// 단계로 끊어 짓는 판(surfaceNetsSteps): 격자를 재는 바깥 고리 몇 장마다 멈춘다. 계산 순서는 한꺼번에 지을 때와 같다.
// 불러오기가 그 사이에 화면에 돌려준다(로딩 시간 묶음, 봇의 몸 형상 1.7초가 한 덩어리였다)
function surfaceNets(f, min, max, h) {
  const it = surfaceNetsSteps(f, min, max, h);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}
function* surfaceNetsSteps(f, min, max, h) {
  const nx = Math.ceil((max.x - min.x) / h) + 1, ny = Math.ceil((max.y - min.y) / h) + 1, nz = Math.ceil((max.z - min.z) / h) + 1;
  const N = nx * ny * nz, val = new Float32Array(N);
  // 굵은 격자(4칸)로 먼저 재서 표면에서 먼 덩어리는 건너뛴다(거리장은 1-립시츠라 굵은 값이 크면 그 안에 표면이 없다)
  const C = 4, cx = Math.ceil(nx / C) + 1, cy = Math.ceil(ny / C) + 1, cz = Math.ceil(nz / C) + 1, coarse = new Float32Array(cx * cy * cz);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) coarse[i + cx * (j + cy * k)] = f(min.x + i * C * h, min.y + j * C * h, min.z + k * C * h);
  const far = C * h * 0.9;
  yield;
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const ci = Math.round(i / C), cj = Math.round(j / C), ck = Math.round(k / C);
      const cv = coarse[ci + cx * (cj + cy * ck)];
      val[i + nx * (j + ny * k)] = Math.abs(cv) > far ? cv : f(min.x + i * h, min.y + j * h, min.z + k * h);
    }
    if (k % 12 === 11) yield;
  }
  yield;
  const idx = (i, j, k) => i + nx * (j + ny * k);
  const vmap = new Int32Array(N).fill(-1), pos = [];
  const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const g = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { g[c] = val[idx(i + corner[c][0], j + corner[c][1], k + corner[c][2])]; if (g[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of edges) {
      if ((g[a] < 0) === (g[b] < 0)) continue;
      const t = g[a] / (g[a] - g[b]);
      sx += corner[a][0] + (corner[b][0] - corner[a][0]) * t; sy += corner[a][1] + (corner[b][1] - corner[a][1]) * t; sz += corner[a][2] + (corner[b][2] - corner[a][2]) * t; n++;
    }
    vmap[idx(i, j, k)] = pos.length / 3;
    pos.push(min.x + (i + sx / n) * h, min.y + (j + sy / n) * h, min.z + (k + sz / n) * h);
  }
  const tri = [];
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) tri.push(a, c, b, a, d, c); else tri.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v0 = val[idx(i, j, k)] < 0;
    if (v0 !== (val[idx(i + 1, j, k)] < 0)) quad(vmap[idx(i, j - 1, k - 1)], vmap[idx(i, j, k - 1)], vmap[idx(i, j, k)], vmap[idx(i, j - 1, k)], !v0);
    if (v0 !== (val[idx(i, j + 1, k)] < 0)) quad(vmap[idx(i - 1, j, k - 1)], vmap[idx(i - 1, j, k)], vmap[idx(i, j, k)], vmap[idx(i, j, k - 1)], !v0);
    if (v0 !== (val[idx(i, j, k + 1)] < 0)) quad(vmap[idx(i - 1, j - 1, k)], vmap[idx(i, j - 1, k)], vmap[idx(i, j, k)], vmap[idx(i - 1, j, k)], !v0);
  }
  // 표면으로 당기기와 노멀(기울기). 삼각형 감김은 마지막에 노멀과 맞춘다
  const e = h * 0.25, nrm = new Float32Array(pos.length);
  yield;
  for (let v = 0; v < pos.length; v += 3) {
    if (v % 60000 === 59997) yield;
    let x = pos[v], y = pos[v + 1], z = pos[v + 2], gx = 0, gy = 0, gz = 0;
    for (let it = 0; it < 3; it++) {
      const d = f(x, y, z);
      gx = f(x + e, y, z) - f(x - e, y, z); gy = f(x, y + e, z) - f(x, y - e, z); gz = f(x, y, z + e) - f(x, y, z - e);
      const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
      if (it < 2) { const s = Math.max(-h, Math.min(h, d)); x -= gx * s; y -= gy * s; z -= gz * s; }
    }
    pos[v] = x; pos[v + 1] = y; pos[v + 2] = z; nrm[v] = gx; nrm[v + 1] = gy; nrm[v + 2] = gz;
  }
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    if (fx * (nrm[a] + nrm[b] + nrm[c]) + fy * (nrm[a + 1] + nrm[b + 1] + nrm[c + 1]) + fz * (nrm[a + 2] + nrm[b + 2] + nrm[c + 2]) < 0) { const k = tri[t + 1]; tri[t + 1] = tri[t + 2]; tri[t + 2] = k; }
  }
  return { pos: new Float32Array(pos), nrm, index: tri };
}

// ---------- 손 메시 ----------
let _cache = null;   // 오른손 바인드 메시를 한 번만 짓고 왼손은 거울로 만든다
function buildRightHandData() {
  if (_cache) return _cache;
  const t0 = performance.now();
  const sk = makeSkeleton(1);
  const J = joints(sk);
  const { field, parts } = handField(J);
  // 경계: 관절과 소맷부리를 감싸는 상자
  const pts = [...J.f.flat(), ...J.t, V(0.045, 0.036, CUFF_END + 0.005), V(-0.045, -0.036, -0.01)];
  const min = V(Infinity, Infinity, Infinity), max = V(-Infinity, -Infinity, -Infinity);
  for (const p of pts) { min.min(p); max.max(p); }
  min.subScalar(0.02); max.addScalar(0.02);
  const H = 0.0021;
  const { pos, nrm, index } = surfaceNets(field, min, max, H);
  const nv = pos.length / 3;
  // 뼈 구간(스키닝): 손목 뼈는 손바닥(손허리뼈 넷)과 소맷부리, 손가락 뼈는 각 마디, 엄지 뼈는 각 마디
  const segs = [];   // { bone, chain, a, b }
  const metaBase = [V(-0.0175, 0.0005, -0.014), V(-0.006, 0.0015, -0.012), V(0.0058, 0.0005, -0.0135), V(0.0165, -0.0015, -0.016)];
  for (let i = 0; i < 4; i++) segs.push({ bone: 0, chain: -1, a: metaBase[i], b: J.f[i][0].clone().lerp(metaBase[i], 0.25) });
  segs.push({ bone: 0, chain: -1, a: V(0, 0, CUFF_END + 0.005), b: V(0, 0, -0.02) });
  for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) segs.push({ bone: 1 + i * 3 + k, chain: i, a: J.f[i][k], b: J.f[i][k + 1] });
  for (let k = 0; k < 3; k++) segs.push({ bone: 13 + k, chain: 4, a: J.t[k], b: J.t[k + 1] });
  const segDist = (p, s) => { const ab = s.b.clone().sub(s.a), t = Math.max(0, Math.min(1, p.clone().sub(s.a).dot(ab) / ab.lengthSq())); return p.distanceTo(s.a.clone().addScaledVector(ab, t)); };
  const aoV = new Float32Array(nv), skinIndex = new Uint16Array(nv * 4), skinWeight = new Float32Array(nv * 4), color = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), gloss = new Float32Array(nv), panel = new Float32Array(nv), surf = new Float32Array(nv * 4), surf2 = new Float32Array(nv * 4), surf3 = new Float32Array(nv * 4);
  const p = V(0, 0, 0), n = V(0, 0, 0);
  for (let v = 0; v < nv; v++) {
    p.set(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); n.set(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]);
    // 가장 가까운 구간의 사슬(손가락)에 속하는 뼈와 손목 뼈만 쓴다(옆 손가락이 끌어당기지 않게)
    let best = Infinity, chain = -1;
    const ds = segs.map(s => { const d = segDist(p, s); if (d < best) { best = d; chain = s.chain; } return d; });
    const wb = new Map();
    segs.forEach((s, i) => {
      if (s.chain !== chain && s.chain !== -1) return;
      const w = 1 / Math.pow(ds[i] + 0.0025, 6);
      wb.set(s.bone, Math.max(wb.get(s.bone) || 0, w));
    });
    const top = [...wb.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, b) => a + b[1], 0);
    top.forEach(([b, w], k) => { skinIndex[v * 4 + k] = b; skinWeight[v * 4 + k] = w / sum; });
    // 표면 층의 손가락 좌표(장갑과 소매 표면 묶음, 2026-11-28, materials.js BC_SURF_GLOVE): 손가락(엄지 포함)을 따라 잰 거리에서 두 관절
    //  (손가락은 가운데·끝 마디, 엄지는 손허리·끝 마디)까지의 거리(m), 손등 쪽 정도(노멀 · 그 마디의 손등 방향), 손가락 번호 + 1.
    //  마디마다 잰 값을 스키닝 가중치로 섞는다(관절에서 두 마디의 사영이 2 mm쯤 달라, 한 마디의 값만 쓰면 주름이 관절에서 끊긴다).
    //  손가락 뼈의 가중치가 절반이 안 되는 꼭짓점(손바닥, 손등, 소맷부리)은 관절에서 먼 값(−5 cm)이라 주름이 없다
    {
      let s1 = 0, s2 = 0, nu = 0, ws = 0, id = 0;
      for (const [b, w0] of top) {
        if (b < 1 || b > 15) continue;
        const w = w0 / sum, thumb = b >= 13, fi = thumb ? 4 : Math.floor((b - 1) / 3), k = thumb ? b - 13 : (b - 1) % 3, jt = thumb ? J.t : J.f[fi];
        const d = jt[k + 1].clone().sub(jt[k]); d.normalize();
        let cum = 0; for (let q = 0; q < k; q++) cum += jt[q + 1].distanceTo(jt[q]);
        const sa = cum + p.clone().sub(jt[k]).dot(d), L0 = jt[1].distanceTo(jt[0]), L1 = jt[2].distanceTo(jt[1]);
        const up = V(0, 1, 0).sub(d.clone().multiplyScalar(d.y)).normalize();
        s1 += (sa - L0) * w; s2 += (sa - L0 - L1) * w; nu += n.dot(up) * w; ws += w; if (!id) id = fi + 1;
      }
      if (ws >= 0.5) surf.set([s1 / ws, s2 / ws, nu / ws, id], v * 4); else surf.set([-0.05, -0.05, 0, 0], v * 4);
    }
    // 소맷부리와 조임 띠: 손목 축 앞뒤 1.2 cm에서 손목 뼈(0)와 소맷부리 뼈(16)를 섞는다. 손가락과 엄지는 z < 0이라 닿지 않는다
    if (p.z > CUFF_PIVOT - 0.012 && top[0][0] === 0) {
      const t = Math.min(1, (p.z - (CUFF_PIVOT - 0.012)) / 0.024), w16 = t * t * (3 - 2 * t);
      skinIndex.set([0, 16, 0, 0], v * 4); skinWeight.set([1 - w16, w16, 0, 0], v * 4);
    }
    // 판(GLOVE_PANELS): 손등 천, 손바닥과 손끝 합성 가죽, 고무 보호대·패드·당김 고리, 소맷부리 네오프렌, 조임 띠(벨크로 고리 천).
    // 색은 그 판의 반사율 ÷ 손등 천에 판 안의 변화(손가락 옆 솔기 0.78, 손끝을 감아 올라간 가죽 0.66 ÷ 0.62, 손목 솔기 0.7배)와 거리장으로 구한 틈 그늘을 곱한다
    const q = parts(p.x, p.y, p.z);
    let pn = PANEL.knit, sub = 1;
    const ownBone = top[0][0];
    if (ownBone === 0 || ownBone >= 13) { if (n.y < -0.35 && q.cuff > 0.004) pn = PANEL.leather; }
    else {
      const b = segs.find(s => s.bone === ownBone), d = b.b.clone().sub(b.a).normalize();
      const up = V(0, 1, 0).sub(d.clone().multiplyScalar(d.y)).normalize();   // 그 마디의 손등 방향(바인드 포즈 근사)
      const nu = n.dot(up);
      if (nu < -0.3) pn = PANEL.leather; else if (Math.abs(nu) < 0.1) sub = 0.78;
      // 손끝 바닥은 덧댄 가죽이 손톱 쪽으로 감아 올라간다(감아 올라간 자리는 손바닥의 가죽보다 조금 밝다)
      if (ownBone % 3 === 0 && nu < 0.35 && pn !== PANEL.leather) { pn = PANEL.leather; sub = 0.66 / 0.62; }
    }
    if (q.guard < 0.0012 || q.padD < 0.001) { pn = PANEL.rubber; sub = 1; }
    if (q.cuff < 0.0015 && p.z > 0.012) { pn = PANEL.neoprene; sub = 1; }
    if (q.strap < 0.0012) { pn = PANEL.strap; sub = 1; }
    if (q.tab < 0.0012) { pn = PANEL.rubber; sub = 1; }
    if (Math.abs(p.z - 0.012) < 0.0015 && q.cuff < 0.004 && q.strap > 0.002) sub *= 0.7;
    const c = PANEL_REL[pn] * sub, gl = GLOVE_PANELS[pn].gloss;
    // 틈 그늘: 노멀 방향으로 몇 걸음 나가며 거리장이 기대보다 작으면(옆에 다른 면이 있으면) 어둡게
    let occ = 0;
    for (let s = 1; s <= 5; s++) { const dd = 0.0035 * s; occ += Math.max(0, dd - field(p.x + n.x * dd, p.y + n.y * dd, p.z + n.z * dd)) / Math.pow(2, s); }
    const ao = Math.max(0.3, 1 - occ * 95);
    aoV[v] = ao;
    color[v * 3] = color[v * 3 + 1] = color[v * 3 + 2] = c * ao;
    // 매끈한 면(materials.js aGloss): 합성 가죽 손바닥과 손끝, 고무 보호대·패드·당김 고리는 천이 아니라 정반사가 있다
    gloss[v] = gl;
    panel[v] = pn;   // 판 번호(GLOVE_PANELS 순서). 검사 (l)이 판마다 재는 데 쓴다(__bc.vmLight의 panel)
    // 판 경계 솔기(장갑과 소매 표면 묶음, 2026-11-28, materials.js BC_SURF_GLOVE ④): 가장 가까운 판 경계까지의 거리(m, 박음질이 놓이는 쪽이 +),
    //  그 경계를 따라 잰 좌표(m, 박음질 땀), 종류(1 고무 보호대·패드·당김 고리 가장자리, 2 조임 띠, 3 손목 솔기, 4 가죽과 천). 판을 가르는 값(위의 거리장 문턱과
    //  노멀의 손등 쪽 정도)에서 잰다. 쥔 손을 가슴에서 보면 손가락 마디는 대부분 총에 가려지고 손등, 보호대, 엄지, 손목이 보여서 그 자리의 솔기를 그린다
    {
      const cand = [[q.guard - 0.0012, p.x, 1], [q.padD - 0.001, p.x, 1], [q.tab - 0.0012, p.z, 1]];
      // 조임 띠는 띠 위에서 거리장이 0이라 문턱 거리로는 가장자리를 찾지 못한다(띠 전체가 박음질로 덮였다). 띠의 길이 방향 가장자리까지 잰다(안쪽 +)
      if (q.strap < 0.004) cand.push([STRAP.half - Math.abs(p.z - STRAP.z), Math.atan2(p.y, p.x) * 0.035, 2]);
      if (q.cuff < 0.004) cand.push([p.z - 0.012, Math.atan2(p.y, p.x) * 0.035, 3]);
      if (ownBone === 0 || ownBone >= 13) { if (q.cuff > 0.004) cand.push([(n.y + 0.35) * 0.009, p.z, 4]); }
      else {
        const b = segs.find(sg => sg.bone === ownBone), d = b.b.clone().sub(b.a).normalize(), up = V(0, 1, 0).sub(d.clone().multiplyScalar(d.y)).normalize();
        cand.push([(n.dot(up) + 0.3) * 0.008, surf[v * 4], 4]);
      }
      let best = cand[0]; for (const c of cand) if (Math.abs(c[0]) < Math.abs(best[0])) best = c;
      const dd = Math.max(-0.01, Math.min(0.01, best[0]));
      surf2.set([dd, best[1], best[2], 0], v * 4);
    }
    // 손등의 손목 쪽 가로 주름(materials.js BC_SURF_GLOVE ⑤): 바인드 위치 x·z와 손등 쪽 정도(손목 뼈에 묶인 손등을 향한 천, 보호대·조임 띠·소맷부리 밖)
    {
      const dors = ownBone === 0 && q.cuff > 0.004 && q.strap > 0.003 ? Math.min(1, Math.max(0, (n.y - 0.2) / 0.35)) * Math.min(1, Math.max(0, (q.guard - 0.002) / 0.004)) : 0;
      // w: 바인드 위치 y(먼지와 닳음 ⑥이 바인드 위치의 잡음을 읽는다. 손이 굽어도 무늬가 천에 붙어 있다)
      surf3.set([p.x, p.z, dors, p.y], v * 4);
    }
    // 천 무늬 좌표: 바인드 포즈 위치를 가장 큰 노멀 축으로 투영
    const ax = Math.abs(n.x), ay = Math.abs(n.y);
    if (ay >= ax && ay >= Math.abs(n.z)) { uv[v * 2] = p.x * 22; uv[v * 2 + 1] = p.z * 22; }
    else if (ax >= Math.abs(n.z)) { uv[v * 2] = p.z * 22; uv[v * 2 + 1] = p.y * 22; }
    else { uv[v * 2] = p.x * 22; uv[v * 2 + 1] = p.y * 22; }
  }
  // 덧댄 작은 판의 틈 그늘을 판 평균으로 나눈다(GLOVE_PANELS aoNorm)
  for (let k = 0; k < GLOVE_PANELS.length; k++) {
    if (!GLOVE_PANELS[k].aoNorm) continue;
    let s = 0, m = 0;
    for (let v = 0; v < nv; v++) if (panel[v] === k) { s += aoV[v]; m++; }
    if (!m || !(s > 0)) continue;
    const f = m / s;
    for (let v = 0; v < nv; v++) if (panel[v] === k) { color[v * 3] *= f; color[v * 3 + 1] *= f; color[v * 3 + 2] *= f; }
  }
  _cache = { pos, nrm, index, skinIndex, skinWeight, color, uv, gloss, panel, surf, surf2, surf3, nv, ms: performance.now() - t0 };
  return _cache;
}

// 손 하나: root(손목 뼈)를 원하는 부모에 붙이고 setPose로 자세를 바꾼다
export function createHand(material, mirror = false) {
  const D = buildRightHandData();
  const mir = mirror ? -1 : 1;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(D.pos), nrm = new Float32Array(D.nrm);
  let index = D.index;
  if (mirror) {
    for (let i = 0; i < pos.length; i += 3) { pos[i] = -pos[i]; nrm[i] = -nrm[i]; }
    index = index.slice(); for (let i = 0; i < index.length; i += 3) { const t = index[i + 1]; index[i + 1] = index[i + 2]; index[i + 2] = t; }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(D.color, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(D.uv, 2));
  geo.setAttribute('aGloss', new THREE.BufferAttribute(D.gloss, 1));
  geo.setAttribute('aPanel', new THREE.BufferAttribute(D.panel, 1));
  geo.setAttribute('aSurf', new THREE.BufferAttribute(D.surf, 4));
  geo.setAttribute('aSurf2', new THREE.BufferAttribute(D.surf2, 4));
  geo.setAttribute('aSurf3', new THREE.BufferAttribute(D.surf3, 4));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(D.skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(D.skinWeight, 4));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  const sk = makeSkeleton(mir);          // 바인드 포즈로 만들어진다
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.add(sk.root);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(sk.bones));
  mesh.frustumCulled = false;
  return { mesh, sk, tris: index.length / 3, ms: D.ms };
}

// ---------- 쥐기 맞춤 ----------
// 손잡이를 둥근 상자들로 준다: { c: 중심, h: 반치수, r: 모서리 둥글기, q: 회전(총 기준) }
function sdRBox(p, b) {
  const l = p.clone().sub(b.c).applyQuaternion(b.qi);
  const qx = Math.abs(l.x) - b.h.x + b.r, qy = Math.abs(l.y) - b.h.y + b.r, qz = Math.abs(l.z) - b.h.z + b.r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - b.r;
}
export function rbox(c, size, rot = [0, 0, 0], r = 0.004) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot));
  return { c: V(...c), h: V(size[0] / 2, size[1] / 2, size[2] / 2), r, q, qi: q.clone().invert() };
}
// sk: 오른손 뼈대(맞춤용, 화면에 그리지 않는다). wrist: 총 기준 손목 행렬. boxes: 손잡이 거리장. start: 시작 자세.
// opts.fingers[i] = { boxes?, max: [MCP, PIP, DIP], ratio } 손가락마다 다른 대상(검지는 방아쇠)과 한계
export function fitGrasp(sk, wrist, boxes, start, opts = {}) {
  const pose = clonePose(start);
  const holder = new THREE.Group(); holder.matrixAutoUpdate = false; holder.matrix.copy(wrist); holder.add(sk.root);
  const margin = opts.margin ?? 0.0012;
  const sdAll = (p, bs) => { let d = 1; for (const b of bs) d = Math.min(d, sdRBox(p, b)); return d; };
  const touch = (a, b, ra, rb, bs) => { for (let s = 0; s <= 4; s++) { const t = s / 4, p = a.clone().lerp(b, t); if (sdAll(p, bs) < ra + (rb - ra) * t - margin) return true; } return false; };
  const fk = () => { setPose(sk, pose); holder.updateMatrixWorld(true); return joints(sk, true); };
  const chains = [0, 1, 2, 3, 4];
  for (const ci of chains) {
    const o = (opts.fingers && opts.fingers[ci]) || {};
    const bs = o.boxes || boxes;
    const isT = ci === 4;
    const idx = isT ? [0, 3, 4] : [0, 2, 3];               // 굽힘 값의 자리
    const max = o.max || (isT ? [0.9, 0.8, 0.9] : [1.45, 1.75, 1.25]);
    const ratio = o.ratio || (isT ? [0.6, 0.8, 1] : [1, 1.25, 0.85]);
    const get = (k) => (isT ? pose.t[idx[k]] : pose.f[ci][idx[k]]);
    const set = (k, v) => { if (isT) pose.t[idx[k]] = v; else pose.f[ci][idx[k]] = v; };
    const R = isT ? THUMB.rad : FINGERS[ci].rad;
    const active = [true, true, true];
    for (let it = 0; it < 120 && active.some(Boolean); it++) {
      const prev = [get(0), get(1), get(2)];
      for (let k = 0; k < 3; k++) if (active[k]) set(k, Math.min(max[k], get(k) + 0.025 * ratio[k]));
      const J = fk(), j = isT ? J.t : J.f[ci];
      let hit = -1;
      for (let s = 0; s < 3; s++) if (touch(j[s], j[s + 1], R[s], R[s + 1], bs)) { hit = s; break; }
      if (hit >= 0) { for (let k = 0; k <= hit; k++) { set(k, prev[k]); active[k] = false; } }
      for (let k = 0; k < 3; k++) if (get(k) >= max[k]) active[k] = false;
    }
  }
  holder.remove(sk.root);
  return pose;
}
export { FINGERS, THUMB };
// 거리장 도구: 봇의 몸(body.js)도 같이 쓴다
export { surfaceNets, surfaceNetsSteps, sdRoundCone, sdEllipsoid, smin };
