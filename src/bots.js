// 상대 봇: 사람 비율의 관절 인형, 절차 보행, 상태기계 AI(순찰·경계·교전·엄폐·측면 우회), 버렛 래그돌
import * as THREE from 'three';
import { shadowMaterial, bcMaterial, botCapUniforms } from './materials.js';
import { noise1 } from './rng.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createBody, Gear, BIND_J } from './body.js';
import { fabricMaps } from './fabric.js';
import { DIFF } from './difficulty.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
// 관절 번호
const J = { pelvis: 0, chest: 1, head: 2, shL: 3, elL: 4, haL: 5, shR: 6, elR: 7, haR: 8, hipL: 9, knL: 10, ftL: 11, hipR: 12, knR: 13, ftR: 14 };
const EDGES = [[0, 1], [1, 2], [1, 3], [1, 6], [3, 6], [3, 4], [4, 5], [6, 7], [7, 8], [0, 9], [0, 12], [9, 12], [9, 10], [10, 11], [12, 13], [13, 14], [3, 9], [6, 12], [3, 12], [6, 9], [2, 3], [2, 6]];
// 옷차림 표(봇의 옷 색 묶음, 2026-12-04). 색은 실제 피복 색의 근삿값(sRGB)이다. 천 맵(fabric.js)은 선형 평균을 이 색에 맞춘다.
// 예전 OUTFITS는 봇마다 한 색상(올리브 또는 회청)에서 셔츠·바지·조끼·헬멧의 반사율이 4.9~11.6%로 1.5~2배뿐이었고, 배낭은 조끼 색,
// 장갑·부츠·띠는 네 봇이 같은 어두운 회색이었다. 그래서 몸을 거리장으로 다시 지은 뒤에도 '단색의 매끈한 마네킹'으로 읽혔다(A/B 73~76, 110, 145~149, critic 74).
// 실제 장비는 옷마다 색상이 다르고(레인저 그린, 코요테, 카키, 검정) 반사율이 3~35%로 벌어진다. 훈련장이라 네 사람이 서로 다른 옷을 입는다.
// 그 전 이력: 평균 반사율 0.1짜리 천 텍스처에 색을 곱해 셔츠가 2~3%였을 때는 그늘과 역광에서 사람만 검은 판이 됐다(15라운드)
// 채도: 실제 코요테(채도 약 50%)와 카키를 그대로 쓰면 화면에서 주황·노랑 장난감처럼 떴다(첫 촬영 k1). 카메라가 흐린 날의 색을 더 죽이는 몫까지
// 옷 색에 넣어, 색상은 실제를 따르고 채도는 기준선의 올리브 옷(15~20%)과 같은 25% 이하로 둔다. 밝기는 실제처럼 옷마다 벌린다(선형 반사율 3~20%).
// 윗옷에는 살색에 가까운 베이지를 쓰지 않는다(역광에서 맨 어깨로 읽혔다, k1의 26-close-bot-doorway)
const C = {
  ranger: '#4f5344', olive: '#585845', coyote: '#6b6150', coyoteDk: '#544c40', khaki: '#7c7464', tan: '#7a7262',
  black: '#2d2d2c', blackDk: '#262422', wolf: '#6b6c69', navy: '#353a44', charcoal: '#3a3a39',
};
// 위장 무늬(특정 상표의 무늬가 아니다): 바탕 위에 10~20 cm 얼룩 셋과 3~6 cm 잔 얼룩을 차례로 덮는다(body.js paintBody, 잡음 n1·n2·n3).
// 잡음의 분포(out/dev/bots2/noiseq.mjs): n1 0.40 아래 약 25%, 0.59 위 약 25%, n2 0.61 위 약 23%, n3 0.70 위 약 12%
// 숲 무늬의 선형 반사율: 짙은 얼룩 4%, 갈색 9%, 바탕 14%, 밝은 얼룩 19%
const CAMO = {
  wood: { base: '#6b6a54', layers: [['#5c5243', 0, 0.41, 0.39], ['#807b68', 0, 0.58, 0.6], ['#565a46', 1, 0.6, 0.62], ['#3a3a32', 2, 0.7, 0.72]] },
  arid: { base: '#837a66', layers: [['#6e6050', 0, 0.41, 0.39], ['#999180', 0, 0.58, 0.6], ['#6a6a56', 1, 0.6, 0.62], ['#4e4639', 2, 0.71, 0.73]] },
};
// 봇마다 옷차림: 윗옷, 바지, 조끼(판 조끼와 탄창 주머니), 주머니(배낭, 덤프 주머니), 헬멧, 장갑, 부츠, 띠(조끼 허리 띠·어깨끈), 보호대(무릎), 얼굴 가리개
const KITS = [
  { shirt: CAMO.wood, pants: CAMO.wood, vest: C.coyote, pouch: C.coyote, helmet: C.tan, glove: C.black, boot: C.coyote, strap: C.coyoteDk, pad: C.black, face: C.coyoteDk },
  { shirt: C.wolf, pants: C.navy, vest: C.black, pouch: C.ranger, helmet: C.black, glove: C.black, boot: C.blackDk, strap: C.black, pad: C.black, face: C.black },
  { shirt: C.charcoal, pants: C.khaki, vest: C.ranger, pouch: C.coyote, helmet: C.ranger, glove: C.coyote, boot: C.tan, strap: C.ranger, pad: C.ranger, face: C.charcoal },
  { shirt: C.olive, pants: CAMO.arid, vest: C.coyote, pouch: C.ranger, helmet: C.tan, glove: C.black, boot: C.coyote, strap: C.coyoteDk, pad: C.coyote, face: C.black },
];
const _lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };   // three의 Color는 sRGB 문자열을 선형으로 읽는다
// 옷 하나 → 재질 바탕색(문자열)과 paintBody의 칠(선형)
function garment(g) {
  if (typeof g === 'string') return { hex: g, paint: null };
  return { hex: g.base, paint: { base: _lin(g.base), layers: g.layers.map(([t, fi, lo, hi]) => ({ tone: _lin(t), f: fi, lo, hi })) } };
}

function limbMesh(mat, r0, r1, seg = 10) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, seg, seg > 6 ? 10 : 1); g.translate(0, 0.5, 0);
  if (seg > 6) {
    // 옷 주름: 길이 방향으로 불규칙한 접힘, 관절 쪽이 조금 부풂
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
      const k = 1 + 0.09 * Math.sin(y * 26 + a * 2) * Math.sin(a * 3 + y * 9) + 0.06 * Math.sin(y * 47 + a * 4) + 0.08 * Math.exp(-((y - 0.92) ** 2) * 60);
      p.setXYZ(i, x * k, y, z * k * 1.08);
    }
    g.computeVertexNormals();
  }
  return new THREE.Mesh(g, mat);
}
const _d = V(0, 0, 0), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
function placeLimb(m, a, b) { _d.subVectors(b, a); const L = Math.max(1e-4, _d.length()); m.position.copy(a); _q.setFromUnitVectors(UP, _d.divideScalar(L)); m.quaternion.copy(_q); m.scale.set(1, L, 1); }
function placeBasis(m, pos, side, up) {
  const u = up.clone().normalize(); const s = side.clone().addScaledVector(u, -side.dot(u)).normalize(); const f = new THREE.Vector3().crossVectors(s, u);
  _m.makeBasis(s, u, f); m.quaternion.setFromRotationMatrix(_m); m.position.copy(pos);
}

export class Bot {
  constructor(game, idx, spawn, patrol, role) {
    this.g = game; this.idx = idx; this.spawnDef = spawn; this.patrolNodes = patrol; this.role = role;
    const rng = game.rng;
    this.rng = rng;
    // 동작의 난수(2단계 ②): 게임 공용 난수(플레이어 탄 퍼짐과 같은 열)를 더 쓰지 않도록 봇마다 따로 둔다
    { let a = (0x9e3779b9 ^ (idx * 7919 + 13)) >>> 0; this.mr = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
    const kit = KITS[idx % KITS.length];
    this.height = 0.97 + rng() * 0.06; // 키 비율
    // 몸: 거리장으로 지은 옷 입은 사람 하나를 뼈 11개에 스키닝한다(body.js). 재질은 영역마다 하나(셔츠, 바지, 조끼, 장갑, 부츠, 얼굴 가리개, 띠, 보호대).
    // 영역마다 옷차림 표(KITS)의 색이고, 위장 무늬는 봇마다 정점 색으로 칠한다(paintBody)
    // 몸 메시의 UV는 0.25 m가 1이다. 천 맵 한 장(4 cm)이 실제 치수가 되게 반복한다
    // 몸 캡슐(materials.js botCapUniforms): 이 봇의 몸 재질과 바닥 그림자가 함께 읽는다. render가 매 프레임 관절에서 채운다
    this.capU = botCapUniforms();
    const fab = (c, rough, grime, seed) => { const F = fabricMaps(c, { kind: 'ripstop', seed }); for (const tx of [F.map, F.normalMap]) tx.repeat.set(6.25, 6.25); return bcMaterial({ map: F.map, normalMap: F.normalMap, roughness: rough, envMapIntensity: 0.5, vertexColors: true }, { grime, bot: this.capU }); };
    const plain = (c, rough, grime) => bcMaterial({ color: new THREE.Color(c), roughness: rough, vertexColors: true }, { grime, bot: this.capU });
    const G = Object.fromEntries(['shirt', 'pants', 'vest'].map((k) => [k, garment(kit[k])]));
    const M = {
      shirt: fab(G.shirt.hex, 0.95, 0.3, idx * 4 + 1), pants: fab(G.pants.hex, 1, 0.5, idx * 4 + 2),
      vest: fab(G.vest.hex, 0.88, 0.3, idx * 4 + 3), glove: plain(kit.glove, 0.85, 0), boot: plain(kit.boot, 0.75, 0.4),
      face: fab(kit.face, 1, 0, idx * 4 + 4), strap: plain(kit.strap, 0.9, 0.2), pad: plain(kit.pad, 0.65, 0.3),
      helmet: (() => { const F = fabricMaps(kit.helmet, { kind: 'ripstop', seed: idx * 4 + 9 }); for (const tx of [F.map, F.normalMap]) tx.repeat.set(5, 5); return bcMaterial({ map: F.map, normalMap: F.normalMap, roughness: 0.92, envMapIntensity: 0.2 }, { grime: 0.2 }); })(),
      lens: bcMaterial({ color: 0x0b0c0d, roughness: 0.12, metalness: 0.4 }, { grime: 0 }),
      dark: bcMaterial({ color: 0x2a2a27, roughness: 0.9 }, { grime: 0 }),
      gun: bcMaterial({ color: 0x1f2020, roughness: 0.5, metalness: 0.5 }, { grime: 0 }),
      // 배낭과 덤프 주머니: 단색 둥근 상자는 매끈한 플라스틱으로 읽혀 천 맵을 입힌다(상자 면마다 UV 0~1, 한 면 약 0.25 m)
      pouch: (() => { const F = fabricMaps(kit.pouch, { kind: 'ripstop', seed: idx * 4 + 7 }); for (const tx of [F.map, F.normalMap]) tx.repeat.set(6, 6); return bcMaterial({ map: F.map, normalMap: F.normalMap, roughness: 1, envMapIntensity: 0.5 }, { grime: 0.3 }); })(),
      strapS: bcMaterial({ color: 0x2c2d29, roughness: 0.9 }, { grime: 0 }),
    };
    // 몸의 정점 색: 위장 무늬 영역은 무늬 톤, 나머지는 바탕색. 둘 다 먼지를 섞는다(body.js paintBody)
    this.paint = Object.fromEntries(['shirt', 'pants', 'vest', 'glove', 'boot', 'face', 'strap', 'pad'].map((k) => [k, G[k] ? (G[k].paint || { base: _lin(G[k].hex), layers: [] }) : { base: _lin(kit[k]), layers: [] }]));
    this.M = M;
    const grp = new THREE.Group();
    this.group = grp;
    const box = (mat, sx, sy, sz) => new THREE.Mesh(new RoundedBoxGeometry(sx, sy, sz, 3, Math.min(sx, sy, sz) * 0.32), mat);
    this.body = createBody(M, this.paint);
    grp.add(this.body.mesh);
    this.parts = { head: new THREE.Group(), sling: limbMesh(M.strapS, 0.012, 0.012, 4) };
    // 머리: 헬멧 + 고글(얼굴 가리개와 목은 몸 메시에 있다)
    const h = this.parts.head;
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.55), M.helmet); helm.position.y = 0.03; helm.scale.set(1.0, 0.95, 1.08); h.add(helm);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.138, 0.14, 0.03, 14), M.helmet); rim.position.y = 0.03; h.add(rim);
    const gog = box(M.lens, 0.17, 0.05, 0.03); gog.position.set(0, 0.0, -0.105); h.add(gog);
    const mount = box(M.dark, 0.05, 0.04, 0.03); mount.position.set(0, 0.11, -0.12); h.add(mount);
    for (const sx of [-1, 1]) { const rail = box(M.dark, 0.02, 0.025, 0.14); rail.position.set(sx * 0.13, 0.05, 0.0); h.add(rail); }
    const cover = box(M.helmet, 0.06, 0.03, 0.07); cover.position.set(0.0, 0.135, 0.07); h.add(cover);
    for (const sx of [-1, 1]) { const cs = box(M.dark, 0.012, 0.11, 0.02); cs.position.set(sx * 0.085, -0.04, -0.01); cs.rotation.x = 0.25; h.add(cs); }
    // 헤드셋: 헬멧 레일 아래 귀를 덮는 귀덮개와 목 뒤로 도는 띠. 둥근 공 같던 머리 실루엣의 옆을 깬다
    const cupG = new THREE.CylinderGeometry(0.048, 0.052, 0.045, 12); cupG.rotateZ(Math.PI / 2);
    for (const sx of [-1, 1]) {
      const cup = new THREE.Mesh(cupG, M.dark); cup.position.set(sx * 0.112, -0.015, 0.008); cup.rotation.y = sx * 0.12; h.add(cup);
      const arm = box(M.dark, 0.014, 0.05, 0.016); arm.position.set(sx * 0.122, 0.025, 0.008); h.add(arm);
    }
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.008, 4, 14, Math.PI), M.dark); band.position.set(0, -0.03, 0.03); band.rotation.set(Math.PI / 2 + 0.5, 0, 0); h.add(band);
    // 헬멧 덮개의 번지 줄
    const bung = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.005, 4, 20), M.dark); bung.position.y = 0.075; bung.scale.set(1, 1.08, 1); bung.rotation.x = Math.PI / 2; h.add(bung);
    for (const k in this.parts) grp.add(this.parts[k]);
    // 흔들리는 장비: 등의 물주머니 배낭, 허리 뒤 왼쪽 덤프 주머니, 무전기 안테나(위로 선 채찍). 몸을 늦게 따라온다(body.js Gear)
    const hang = (g, x, y, z) => { g.translate(x, y, z); return g; };
    const pack = new THREE.Mesh(hang(new RoundedBoxGeometry(0.24, 0.34, 0.075, 3, 0.03), 0, -0.17, 0.035), M.pouch);
    const dump = new THREE.Mesh(hang(new RoundedBoxGeometry(0.12, 0.16, 0.085, 3, 0.03), 0, -0.085, 0.03), M.pouch);
    const ant = new THREE.Mesh(hang(new THREE.CylinderGeometry(0.0035, 0.007, 0.34, 5), 0, 0.17, 0), M.dark);
    this.gear = [
      new Gear(pack, 'chest', V(0, -0.055, 0.175), { k: 55, c: 6, gain: 0.05, bounce: 0.012, maxTilt: 0.25 }),
      new Gear(dump, 'pelvis', V(-0.12, -0.02, 0.125), { k: 30, c: 3.2, gain: 0.09, bounce: 0.02, maxTilt: 0.6 }),
      new Gear(ant, 'chest', V(-0.2, -0.14, 0.075), { k: 90, c: 1.8, gain: -0.035, bounce: 0, maxTilt: 0.5 }),
    ];
    for (const gr of this.gear) grp.add(gr.mesh);
    // 소총
    const gun = new THREE.Group();
    const gb = (sx, sy, sz, x, y, z) => { const m = box(M.gun, sx, sy, sz); m.position.set(x, y, z); gun.add(m); };
    // 봇의 소총(2026-12-07): 1.09 m였던 것을 실제 카빈 길이(0.84~0.9 m)인 0.86 m로 줄였다. A/B 76·133에서 '쓰러질 때 사람 키보다 긴 막대'로 읽혔다.
    //  개머리 끝(z +0.26)이 어깨에 닿고, 손잡이·탄창·총열 덮개는 실제 비율(개머리에서 0.23·0.35·0.44~0.68 m)을 따른다
    gb(0.05, 0.07, 0.30, 0, 0.03, -0.04); gb(0.055, 0.06, 0.24, 0, 0.04, -0.30); gb(0.02, 0.02, 0.18, 0, 0.04, -0.51);
    gb(0.04, 0.08, 0.16, 0, 0.0, 0.18); gb(0.03, 0.1, 0.05, 0, -0.06, 0.03); gb(0.028, 0.13, 0.06, 0, -0.07, -0.09);
    this.gun = gun; this.gunMuzzle = V(0, 0.04, -0.60);
    grp.add(gun);
    grp.traverse(m => { if (m.isMesh) m.frustumCulled = false; });
    game.scene.add(grp);
    // 바닥 그림자: 몸이 가린 빛만큼 바닥을 어둡게 하는 판(materials.js shadowMaterial)
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6).rotateX(-Math.PI / 2), shadowMaterial(this.capU));
    this.blob.frustumCulled = false;
    this.blob.renderOrder = 1;
    game.scene.add(this.blob);
    this.J = Array.from({ length: 15 }, () => V(0, 0, 0));
    this.prevJ = Array.from({ length: 15 }, () => V(0, 0, 0));
    this.reset();
  }

  reset() {
    const s = this.spawnDef, r = this.rng;
    this.pos = V(s[0], 0, s[1]);
    this.pos.y = this.g.level.insideBuilding(s[0], s[1]) ? 0.7 : this.g.level.groundHeight(s[0], s[1], 1.0, 0.1, 0.3);
    this.yaw = s[2]; this.aimYaw = s[2]; this.aimPitch = -0.55;
    this.vel = V(0, 0, 0);
    this.hp = 100; this.alive = true; this.ragdoll = null;
    this.state = 'patrol'; this.alerted = false;
    this.path = null; this.pathI = 0;
    this.timer = 1 + r() * 3; this.patrolI = 0;
    this.walkPhase = r() * 10; this.speed = 0; this.crouch = 0; this.aimRaise = 0;
    this.reaction = 0; this.lastSeen = -99; this.lastKnown = null; this.seeing = false;
    this.burstLeft = 0; this.shotCool = 0; this.aimErr = 0.1;
    this.searchFrom = null; this.searchN = 0; this.searchSince = 0;
    this.contact = false;   // 이 판에서 플레이어를 본 적이 있다(맞붙었던 봇의 추격은 차례 없이 간다, squad.js)
    this.coverUntil = 0; this.suppressed = 0; this.supp = 0; this.suppFelt = 0; this.coverTry = 0; this.coverPt = null;
    this.lookYaw = this.yaw; this.thinkT = r() * 0.15;
    this.stepAcc = 0; this.hitFlinch = 0; this.flinchDir = V(0, 0, 0);
    this.feet = null; this.gaitC = this.mr(); this.pelY = null; this.shift = 0; this.prevVel = V(0, 0, 0); this.avel = V(0, 0, 0);
    this.stance = [this.mr() - 0.5, this.mr() - 0.5];
    this.hrP = V(0, 0, 0); this.hrPv = V(0, 0, 0); this.hrC = V(0, 0, 0); this.hrCv = V(0, 0, 0); this.hrH = V(0, 0, 0); this.hrHv = V(0, 0, 0);
    this.group.visible = true; this.blob.visible = true;
    for (const gr of this.gear) gr.reset();
    this.pose(0, 0);
    for (let i = 0; i < 15; i++) this.prevJ[i].copy(this.J[i]);
    this.render();
  }

  get chest() { return this.alive ? this.J[J.chest].clone().lerp(this.J[J.pelvis], 0.3) : this.J[J.chest].clone(); }
  get headPos() { return this.J[J.head].clone(); }
  get eye() { return this.J[J.head].clone().add(V(0, 0.02, 0)); }

  // ===== 자세 계산 =====
  // 봇 하나를 감싸는 구(그리기 패스마다 통째로 거르는 데 쓴다). 관절 15개의 중심에서 가장 먼 관절까지에 총과 팔다리 두께를 더한다.
  // 쓰러진 뒤에는 따로 떨어진 총의 두 끝도 넣는다
  bounds() {
    const s = this._bs || (this._bs = new THREE.Sphere()), c = s.center.set(0, 0, 0);
    for (const j of this.J) c.add(j);
    c.multiplyScalar(1 / this.J.length);
    let r = 0; for (const j of this.J) r = Math.max(r, c.distanceTo(j));
    if (this.ragdoll) { r = Math.max(r, c.distanceTo(this.ragdoll.gun.a), c.distanceTo(this.ragdoll.gun.b)); s.radius = r + 0.3; }
    else s.radius = r + 0.95;
    return s;
  }

  // ===== 걸음(2단계 ②, 2026-11-18) =====
  // 발은 세상에 놓인다. 디딘 발은 제자리에 있고, 든 발은 다음 디딜 자리(몸의 속도와 남은 시간으로 예측)로 호를 그리며 옮긴다.
  // 걸을 때는 걸음 박자가 발을 들고, 서 있을 때는 발이 쉬는 자리에서 멀어지면(돌기, 밀림, 피격으로 골반이 밀림) 한 발씩 고쳐 딛는다.
  // 그 전에는 다리가 엉덩이에 매단 진자(허벅지 sin, 무릎 -cos)라 디딘 발이 몸보다 더 움직였다(검사 (r) 154~170%).
  footHome(s) {
    const side = s ? 1 : -1, H = this.height, cr = this.crouch;
    const f = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)), r = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const idle = Math.max(0, 1 - this.speed * 2) * (1 - cr);
    const wSide = (this.idx % 2) ? 1 : -1;
    const w = (0.115 + 0.035 * cr) * H + (side === wSide ? idle * 0.04 : 0) + this.stance[s] * 0.03;
    const fo = cr * (s ? -0.16 : 0.26) + idle * (s ? -0.04 : 0.06) * wSide;
    return this.pos.clone().addScaledVector(r, side * w).addScaledVector(f, fo).add(V(this.hrP.x, 0, this.hrP.z));
  }

  gait(dt) {
    const H = this.height, sp = this.speed, cr = this.crouch, m = this.mr, L = this.g.level;
    const home = [this.footHome(0), this.footHome(1)];
    let F = this.feet;
    if (!F || Math.hypot(F[0].p.x - home[0].x, F[0].p.z - home[0].z) > 1.5 || Math.abs(F[0].p.y - this.pos.y) > 0.8) {
      // 처음이거나 테스트 경로로 자리를 옮김
      this.feet = F = [0, 1].map(s => ({ p: home[s].clone().setY(this.pos.y), from: V(0, 0, 0), t: -1, dur: 0.3, lift: 0.07, vr: 1, jit: 0, gy: this.pos.y, k: null }));
      return;
    }
    const run = Math.min(1, Math.max(0, (sp - 2.2) / 1.1));
    const duty = 0.63 - 0.06 * Math.min(1, sp / 2) - 0.2 * run;   // 한 걸음 주기에서 발이 땅에 있는 비율(달리면 0.37: 두 발이 다 뜨는 순간이 있다)
    const stepLen = (0.42 + 0.2 * sp) * H * (1 - 0.3 * cr);         // 한 걸음 길이(1.3 m/s 0.68 m, 3.3 m/s 1.08 m)
    const Tc = 2 * stepLen / Math.max(sp, 0.05);
    const moving = sp > 0.25;
    if (moving) this.gaitC += dt / Tc;
    const r = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    for (let s = 0; s < 2; s++) {
      const ft = F[s], o = F[1 - s];
      const k = Math.floor(this.gaitC + s * 0.5 - duty);
      if (ft.k === null) ft.k = k;
      if (ft.t < 0) {
        let dur = 0;
        const e = Math.hypot(ft.p.x - home[s].x, ft.p.z - home[s].z), eo = Math.hypot(o.p.x - home[1 - s].x, o.p.z - home[1 - s].z);
        if (moving) { if (k > ft.k) dur = Math.min(0.45, (1 - duty) * Tc); }
        else if (o.t < 0 && e > 0.14 && e >= eo) dur = 0.24 + 0.1 * m();
        // 뒤에 남은 발: 출발하며 가속할 때는 걸음 박자가 느려 디딘 발이 0.8 m 뒤에 남았고 골반이 그 발에 닿도록 주저앉았다. 박자와 상관없이 든다
        if (!dur && e > Math.max(0.45, 0.55 * stepLen) && (o.t < 0 || o.t > 0.6 || e > 0.7)) dur = 0.26;
        ft.k = k;
        if (dur > 0) {
          ft.from.copy(ft.p); ft.t = 0; ft.dur = Math.max(0.12, dur);
          ft.vr = 0.92 + m() * 0.16; ft.jit = (m() - 0.5) * 0.045;
          ft.lift = (0.045 + 0.075 * Math.min(1, sp / 3)) * (1 - 0.45 * cr) * (0.75 + m() * 0.5);
          const g0 = this.footTarget(s, home[s], duty, Tc, moving, r);
          const gh = L.groundHeight(g0.x, g0.z, this.pos.y, 0.05, 0.42); ft.gy = gh > -0.4 && Math.abs(gh - this.pos.y) < 0.45 ? gh : this.pos.y;   // 실내 바닥(0.7 m)에서는 바깥 땅을 돌려줄 수 있다
        }
      }
      if (ft.t >= 0) {
        ft.t = Math.min(1, ft.t + dt / ft.dur);
        const tgt = this.footTarget(s, home[s], duty, Tc, moving, r);
        { const gh = L.groundHeight(tgt.x, tgt.z, this.pos.y, 0.05, 0.42); ft.gy = gh > -0.4 && Math.abs(gh - this.pos.y) < 0.45 ? gh : this.pos.y; }   // 단을 오르내리면 디딜 높이가 바뀐다
        // 발꿈치부터 들고 나서 앞으로 옮기고, 거의 다 옮긴 뒤 내려 딛는다(수평은 t 0.08~0.92, 높이는 앞쪽이 빨리 오른다)
        const u = Math.max(0, Math.min(1, (ft.t - 0.08) / 0.84)), e = u * u * (3 - 2 * u);
        ft.p.lerpVectors(ft.from, tgt, e);
        // 단을 오를 때는 발을 먼저 단 높이까지 올리고, 내려갈 때는 거의 다 옮긴 뒤 내린다
        const ev = ft.gy > ft.from.y ? Math.min(1, ft.t * 2.2) : e;
        ft.p.y = ft.from.y + (ft.gy - ft.from.y) * ev * ev * (3 - 2 * ev) + Math.pow(Math.sin(Math.PI * ft.t), 0.7) * ft.lift;
        if (ft.t >= 1) {
          ft.t = -1; ft.p.y = ft.gy;
          // 디딤: 골반과 가슴이 한 번 내려앉고 발소리가 난다
          this.hrPv.y -= (0.05 + 0.28 * Math.min(1, sp / 3.3)) * (0.8 + m() * 0.4);
          this.hrCv.y -= 0.06 + 0.12 * Math.min(1, sp / 3.3);
          this.g.events.push({ type: 'botStep', pos: ft.p.clone(), mat: L.floorMaterial(ft.p.x, this.pos.y, ft.p.z), speed: Math.max(sp, 0.4) });
        }
      }
    }
  }

  // 든 발이 내려앉을 자리: 쉬는 자리 + 속도 × (남은 흔들기 시간 + 디딤 시간의 반). 디딘 발이 디딤의 한가운데에서 엉덩이 밑을 지나간다
  footTarget(s, home, duty, Tc, moving, r) {
    const ft = this.feet[s];
    const rem = (1 - Math.max(0, ft.t)) * ft.dur, stance = moving ? duty * Tc : 0;
    return home.clone().addScaledVector(this.avel, (rem + stance * 0.5) * ft.vr).addScaledVector(r, ft.jit);
  }

  // 피격, 디딤, 가속에 반응하는 감쇠 스프링 층(골반, 가슴, 머리의 어긋남)
  springs(dt) {
    const ax = (this.avel.x - this.prevVel.x) / Math.max(dt, 1e-3), az = (this.avel.z - this.prevVel.z) / Math.max(dt, 1e-3);
    this.prevVel.copy(this.avel);
    const S = (x, v, k, c, fx, fy, fz, mx) => {
      v.x += (-k * x.x - c * v.x + fx) * dt; v.y += (-k * x.y - c * v.y + fy) * dt; v.z += (-k * x.z - c * v.z + fz) * dt;
      x.addScaledVector(v, dt);
      const l = x.length(); if (l > mx) { x.multiplyScalar(mx / l); v.multiplyScalar(0.5); }
    };
    const cl = (a) => Math.max(-30, Math.min(30, a));
    S(this.hrP, this.hrPv, 16, 6, 0, 0, 0, 0.32);   // 골반: 맞은 뒤 천천히 돌아온다(전에는 34·7.5로 0.2초 만에 꼿꼿이 서서 '맞고-회복-쓰러짐'으로 보였다)
    S(this.hrC, this.hrCv, 70, 9, -cl(ax) * 0.35, 0, -cl(az) * 0.35, 0.3);
    S(this.hrH, this.hrHv, 130, 11, -cl(ax) * 0.15, 0, -cl(az) * 0.15, 0.2);
  }

  pose(t, dt) {
    const f = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)), r = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const H = this.height;
    const sp = Math.min(1, this.speed / 3.5);
    const cr = this.crouch;
    const idle = Math.max(0, 1 - this.speed * 2) * (1 - cr);
    const wSide = (this.idx % 2) ? 1 : -1;
    if (!this.feet || dt === 0) this.gait(0);
    const F = this.feet;
    const LT = 0.455 * H, LS = 0.435 * H, REACH = (LT + LS) * 0.995, HIPW = 0.11 * H, HIPD = 0.05;
    const run = Math.min(1, Math.max(0, (this.speed - 2.2) / 1.1));
    // 골반: 무게를 디딘 발 쪽으로 옮기고, 디딘 발이 닿는 높이를 넘지 않는다(걸으면 두 발로 설 때 낮아지는 뒤집힌 진자)
    let cx = 0, cz = 0, n = 0;
    for (const ft of F) if (ft.t < 0 || ft.t > 0.9) { cx += ft.p.x; cz += ft.p.z; n++; }
    const lat = n ? (cx / n - this.pos.x) * r.x + (cz / n - this.pos.z) * r.z : 0;
    const shiftT = lat * (0.5 - 0.3 * run) + idle * wSide * (0.035 + 0.012 * Math.sin(t * 0.37 + this.idx));
    const kk = dt > 0 ? 1 - Math.exp(-dt * 9) : 1;
    this.shift += (shiftT - this.shift) * kk;
    const pelvis = this.pos.clone().addScaledVector(r, this.shift).addScaledVector(f, -cr * 0.06).add(this.hrP);
    const base = this.pos.y + 0.06 + (LT + LS) * (0.975 - 0.035 * run - 0.02 * sp) + HIPD - cr * 0.42 * H + this.hrP.y;
    const dlt = Math.max(-0.4, Math.min(0.4, (F[0].p.x - F[1].p.x) * f.x + (F[0].p.z - F[1].p.z) * f.z));
    const tw = Math.max(-0.22, Math.min(0.22, dlt * 0.38)) * (1 - cr * 0.7);   // 앞으로 나간 발 쪽 엉덩이가 앞으로 돈다
    const rp = r.clone().multiplyScalar(Math.cos(tw)).addScaledVector(f, -Math.sin(tw));
    let yMax = Infinity;
    for (let s = 0; s < 2; s++) {
      const ft = F[s]; if (!(ft.t < 0 || ft.t > 0.85)) continue;
      const hx = pelvis.x + rp.x * (s ? 1 : -1) * HIPW, hz = pelvis.z + rp.z * (s ? 1 : -1) * HIPW;
      const hd = Math.hypot(hx - ft.p.x, hz - ft.p.z);
      // 뒤에 남은 발은 발끝으로 서서(발꿈치가 들려) 8 cm까지 더 닿는다
      const behind = (ft.p.x - hx) * f.x + (ft.p.z - hz) * f.z < -0.1 ? 0.08 : 0;
      yMax = Math.min(yMax, ft.p.y + 0.06 + behind + Math.sqrt(Math.max(0, REACH * REACH - hd * hd)) + HIPD);
    }
    const py = Math.min(base, yMax);
    if (this.pelY === null || dt === 0) this.pelY = py; else this.pelY += (py - this.pelY) * (1 - Math.exp(-dt * 20));
    pelvis.y = Math.min(this.pelY, yMax + 0.01);
    this.J[J.pelvis].copy(pelvis);
    // 다리: 엉덩이에서 발목까지 두 마디 IK. 무릎은 앞(조금 바깥)으로 굽는다. 흔드는 다리 쪽 골반이 조금 내려간다
    for (let s = 0; s < 2; s++) {
      const side = s ? 1 : -1, ft = F[s];
      const sw = ft.t >= 0 ? Math.sin(Math.PI * ft.t) * Math.min(1, this.speed * 1.5) : 0;
      const hip = pelvis.clone().addScaledVector(rp, side * HIPW).add(V(0, -HIPD - sw * 0.025 * (1 - run), 0));
      const ank = ft.p.clone().add(V(0, 0.06, 0));
      const d = ank.clone().sub(hip); let dl = d.length();
      if (dl > LT + LS - 1e-3) { d.multiplyScalar((LT + LS - 1e-3) / dl); dl = LT + LS - 1e-3; ank.copy(hip).add(d); }
      const ax = d.clone().divideScalar(dl);
      const a = (LT * LT - LS * LS + dl * dl) / (2 * dl), h = Math.sqrt(Math.max(0, LT * LT - a * a));
      const bend = f.clone().addScaledVector(r, side * 0.07); bend.addScaledVector(ax, -bend.dot(ax)).normalize();
      const knee = hip.clone().addScaledVector(ax, a).addScaledVector(bend, h);
      const [jh, jk, jf] = s ? [J.hipR, J.knR, J.ftR] : [J.hipL, J.knL, J.ftL];
      this.J[jh].copy(hip); this.J[jk].copy(knee); this.J[jf].copy(ank);
    }
    const lean = 0.08 + this.aimRaise * 0.12 + cr * 0.25 + sp * 0.12;
    const spineUp = V(0, 1, 0).addScaledVector(f, Math.sin(lean) + idle * 0.012 * Math.sin(t * 1.3 + this.idx)).addScaledVector(r, -idle * wSide * 0.06 - this.shift * 0.25).normalize();
    const chest = pelvis.clone().addScaledVector(spineUp, 0.5 * H).add(this.hrC);
    chest.sub(pelvis).setLength(0.5 * H).add(pelvis);
    // 조준하면 상체가 조준 방향으로 비틀림. 걸을 때 어깨는 골반과 반대로 돈다
    const twist = Math.max(-0.6, Math.min(0.6, angDiff(this.aimYaw, this.yaw))) - tw * 0.6 * (1 - this.aimRaise * 0.7);
    const tf = V(-Math.sin(this.yaw + twist), 0, -Math.cos(this.yaw + twist)), tr = V(Math.cos(this.yaw + twist), 0, -Math.sin(this.yaw + twist));
    this.J[J.chest].copy(chest);
    const sU = chest.clone().sub(pelvis).normalize();
    const headDir = sU.clone().addScaledVector(tf, 0.12 + this.aimPitch * 0.15).normalize().multiplyScalar(0.215 * H).add(this.hrH).setLength(0.215 * H);
    this.J[J.head].copy(chest).add(headDir);
    // 자세 틀(2026-12-07 봇의 몸과 자세 묶음). 그 전에는 받침손을 개머리에서 0.5 m 앞에 고정해 어깨에서 손까지 0.65~0.82 m가 되었고,
    //  팔(0.6 m)이 어느 자세에서나 곧게 펴진 채 뼈가 9~37% 늘어나 네 봇이 같은 뻣뻣한 실루엣이었다(PROGRESS.md 2026-12-07 원인 3).
    //  이제 받침손은 총열 덮개 위에서 팔이 닿는 자리를 찾고, 받침팔 어깨가 총 쪽으로 나오며, 두 팔꿈치는 뼈 길이를 지키는 두 마디 IK로 굽는다.
    //  낮춰 든 총은 몸 앞을 가로질러 왼쪽 아래(몸통 정면에서 왼쪽으로 0.75 rad·아래로 0.75 rad 안팎, CARRY)를 보고, 개머리는 오른 어깨 앞 바깥에 둔다(오른손잡이의 낮춤 자세).
    //  개머리가 몸 앞 바깥에 있어 앞에 가까운 시점에서도 총이 몸 윤곽 밖에 걸린다. 뒤에서 보면 총구와 받침팔이 몸에 가린다(남은 한계, BACKLOG '봇').
    //  몸통 기준이라 고개나 시선이 돌아도 총이 몸에 대해 같은 자리에 있다. 서 있는 동안 총구와 고개가 조금씩 움직인다(살아 있는 몸).
    //  중간 A/B 165에서 아래로 0.55 rad·개머리를 가슴 높이로 든 자세는 옆에서 '허리 높이에 수평으로 고정한 게임식 자세', 정면에서 '몸 앞에 수직으로 늘어진 막대'로 읽혀 기준선에 졌다
    const low = 1 - this.aimRaise, mr = this.idx * 7.3;
    this.J[J.shL].copy(chest).addScaledVector(tr, -0.19 * H).add(V(0, -0.04, 0)).addScaledVector(tf, 0.02 + 0.03 * low);
    this.J[J.shR].copy(chest).addScaledVector(tr, 0.19 * H).add(V(0, -0.04, 0)).addScaledVector(tf, 0.01);
    // 총 방향: 조준 중이면 aimYaw/aimPitch, 아니면 몸통 앞 아래. 둘 사이는 aimRaise로 잇는다. 낮춰 든 총은 걸음마다 좌우로 조금 흔들리고, 서 있으면 천천히 떠돈다
    const drift = idle * low;
    const C = CARRY;
    const ty = this.yaw + twist, cv = CARRY_V[this.idx % CARRY_V.length];
    // 낮춘 총의 좌우각은 시선에서 잰 몸통의 각(−π~π)에 몸통 기준 각을 더해 잇는다. 총의 각끼리 빼면 시선과 총이 반대쪽 근처일 때 ±π를 넘으며 한 프레임에 돌았다
    const cyRel = angDiff(ty, this.aimYaw) + C.yaw + cv * C.vary + Math.sin(this.gaitC * Math.PI * 2) * 0.06 * Math.min(1, this.speed) + noise1(t * 0.38 + mr, 5) * 0.05 * drift;
    const gp = this.aimPitch * this.aimRaise + (C.pitch + cv * C.pvary) * low + noise1(t * 0.45 + mr, 3) * 0.035 * drift;
    const gy = this.aimYaw + cyRel * low;
    const gdir = V(-Math.sin(gy) * Math.cos(gp), Math.sin(gp), -Math.cos(gy) * Math.cos(gp));
    const gside = V(Math.cos(gy), 0, -Math.sin(gy));
    const stock = this.J[J.shR].clone().addScaledVector(gside, -0.08 * this.aimRaise).addScaledVector(tr, C.sx * low).addScaledVector(tf, C.sz * low).add(V(0, -0.02 - C.sy * low, 0)).addScaledVector(gdir, 0.06);
    const grip = stock.clone().addScaledVector(gdir, 0.2).add(V(0, -0.06, 0));
    // 받침손: 총열 덮개(개머리에서 0.44 m~CARRY.fs) 위에서 왼어깨에서 팔 길이의 92% 안에 드는 가장 앞 자리. 그래도 멀면 어깨가 6 cm까지 더 나온다
    const ARM = 0.6 * H * 0.92, shL = this.J[J.shL];
    const foreAt = (k) => stock.clone().addScaledVector(gdir, k).add(V(0, -0.03, 0)).addScaledVector(gside, -0.01);
    let fs = C.fs; while (fs > 0.44 && foreAt(fs).distanceTo(shL) > ARM) fs -= 0.02;
    const fore = foreAt(fs);
    { const d = fore.clone().sub(shL), l = d.length(); if (l > ARM) shL.addScaledVector(d, Math.min(0.06, l - ARM) / l); }
    // 낮춰 든 동안 그래도 손이 팔 길이의 96%보다 멀면 총을 어깨 쪽으로 당긴다(낮춘 정도 low만큼). 그 전에는 두 마디 IK가 닿지 않는 손을 아래팔을 늘려 따라가
    //  몸통 기준 낮춤(CARRY)에서 봇 넷 중 셋의 아래팔이 8~27% 늘어났다(검사 (봇팔1), 2026-12-07). 손은 총 위에 그대로 있고 뼈 길이는 지켜진다.
    //  겨눈 자세에는 당기지 않는다. 다 당기면 시선이 몸통보다 옆으로 돈 겨눔에서 총이 오른 어깨를 떠나고 받침팔이 수평으로 곧게 뻗어 '인형 팔'로 읽혔다(A/B 173·174 겨눔 장면 0–4·0–3)
    { const d = fore.clone().sub(shL), l = d.length(), R = 0.6 * H * 0.96; if (l > R && low > 0) { const m = d.multiplyScalar(-(l - R) * low / l); stock.add(m); grip.add(m); fore.add(m); } }
    this.J[J.haR].copy(grip); this.J[J.haL].copy(fore);
    // 두 마디 IK: 위팔과 아래팔이 0.3 m씩. 팔꿈치는 어깨-손 축에 수직인 방향 중 pole 쪽으로 굽는다
    const elbow = (sh, ha, pole) => {
      const l = 0.3 * H, d = ha.clone().sub(sh), L = Math.min(d.length(), 2 * l * 0.999); d.normalize();
      const p = pole.clone().addScaledVector(d, -pole.dot(d)); if (p.lengthSq() < 1e-8) p.set(0, -1, 0); p.normalize();
      return sh.clone().addScaledVector(d, L / 2).addScaledVector(p, Math.sqrt(Math.max(0, l * l - L * L / 4)));
    };
    this.J[J.elR].copy(elbow(this.J[J.shR], grip, V(0, -1 + 0.45 * this.aimRaise, 0).addScaledVector(tr, 0.45 + 0.35 * this.aimRaise).addScaledVector(tf, -0.1)));
    this.J[J.elL].copy(elbow(shL, fore, V(0, -1, 0).addScaledVector(tr, -0.25 - C.elOut * low)));
    this.gunPose = { pos: stock.clone().addScaledVector(gdir, GUN_BUTT.z), dir: gdir, side: gside };
    // 고개: 낮춰 든 동안은 조금 숙이고, 1.5~3.5초마다 둘러볼 곳을 바꿔 0.3초쯤에 걸쳐 돌린다. 조준하면 조준 방향을 본다
    if (dt > 0) {
      this.scanT = (this.scanT ?? 0) - dt;
      if (this.scanT <= 0) { const n = this.scanN = (this.scanN || 0) + 1; this.scanT = 1.5 + (noise1(n * 0.71 + mr, 13) * 0.5 + 0.5) * 2; this.scanAim = noise1(n * 1.37 + mr, 11) * 0.4; }   // 쓰러짐의 변주(this.mr)와 따로 둔다
      this.scanCur = (this.scanCur ?? 0) + ((this.scanAim ?? 0) * low - (this.scanCur ?? 0)) * (1 - Math.exp(-dt * 7));
    }
    this.headLook = [this.aimPitch * 0.6 * this.aimRaise - low * (0.1 + 0.25 * lean) + noise1(t * 0.3 + mr, 9) * 0.04 * low, this.aimYaw + (this.scanCur ?? 0)];
    // 살펴보기용(테스트 진입 경로 ?bots=…,bind): 몸 메시의 바인드 자세 그대로 세운다
    if (this.testBind) for (let i = 0; i < 15; i++) { const b = BIND_J[i]; this.J[i].copy(this.pos).addScaledVector(r, b.x).addScaledVector(f, -b.z); this.J[i].y += b.y; }
  }

  render() {
    const P = this.parts, j = this.J;
    const side = j[J.shR].clone().sub(j[J.shL]);
    const up = j[J.chest].clone().sub(j[J.pelvis]);
    const fwdT = new THREE.Vector3().crossVectors(side, up).normalize();
    const hu = j[J.head].clone().sub(j[J.chest]);
    placeBasis(P.head, j[J.head], side, hu);
    // 머리는 조준 방향을 본다
    //  고개를 드는 방향은 +x다(얼굴이 -z를 본다). 그 전에는 -aimPitch로 위를 겨누면 고개를 숙였다
    if (this.alive) { const hl = this.headLook || [0, this.aimYaw]; P.head.rotation.set(hl[0], hl[1], 0, 'YXZ'); }
    P.head.updateMatrix();
    // 몸: 관절을 따라 뼈를 놓는다(머리 뼈는 헬멧과 같은 틀)
    this.body.pose(j, P.head.matrix);
    const dt = this.g.lastDt || 1 / 60;
    for (const gr of this.gear) gr.update(this.body.boneMatrix(gr.bone), dt);
    if (this.alive) {
      const gp = this.gunPose;
      _m.lookAt(V(0, 0, 0), gp.dir, UP);
      this.gun.quaternion.setFromRotationMatrix(_m);
      this.gun.position.copy(gp.pos);
    }
    placeLimb(P.sling, j[J.shL].clone().addScaledVector(fwdT, -0.12), this.gun.position);
    // 몸 캡슐(materials.js bcBotOcc·bcBotVis와 바닥 그림자). 차례는 몸 메시의 뼈(body.js BONES)와 같고 11·12는 발, 13은 소총이다.
    //  반지름은 옷과 조끼를 입은 두께(몸통 가슴 쪽 0.15 m, 허벅지 0.085 m, 위팔 0.06 m)
    {
      const C = this.capU.uBotC.value, uN = up.lengthSq() > 1e-8 ? up.clone().normalize() : V(0, 1, 0), hN = hu.lengthSq() > 1e-8 ? hu.clone().normalize() : uN;
      const cap = (k, a, ra, b, rb) => { C[2 * k].set(a.x, a.y, a.z, ra); C[2 * k + 1].set(b.x, b.y, b.z, rb); };
      const pel = j[J.pelvis], ch = j[J.chest], mid = pel.clone().lerp(ch, 0.5);
      cap(0, pel.clone().addScaledVector(uN, 0.02), 0.135, mid, 0.14);
      cap(1, mid, 0.14, ch.clone().addScaledVector(uN, -0.07), 0.15);
      cap(2, ch.clone().lerp(j[J.head], 0.35), 0.065, j[J.head].clone().addScaledVector(hN, 0.02), 0.125);
      cap(3, j[J.shL], 0.06, j[J.elL], 0.05); cap(4, j[J.elL], 0.048, j[J.haL], 0.042);
      cap(5, j[J.shR], 0.06, j[J.elR], 0.05); cap(6, j[J.elR], 0.048, j[J.haR], 0.042);
      cap(7, j[J.hipL], 0.085, j[J.knL], 0.065); cap(8, j[J.knL], 0.06, j[J.ftL], 0.05);
      cap(9, j[J.hipR], 0.085, j[J.knR], 0.065); cap(10, j[J.knR], 0.06, j[J.ftR], 0.05);
      // 발: 발목에서 발끝 쪽으로 13 cm. 발끝은 몸통 앞쪽을 정강이에 수직으로 세운 방향(누우면 위를 본다)
      for (const [k, kn, ft] of [[11, J.knL, J.ftL], [12, J.knR, J.ftR]]) {
        const sd = j[ft].clone().sub(j[kn]); if (sd.lengthSq() < 1e-8) sd.set(0, -1, 0); sd.normalize();
        const ff = fwdT.clone().addScaledVector(sd, -fwdT.dot(sd)); if (ff.lengthSq() < 1e-8) ff.copy(side); ff.normalize();
        const a = j[ft].clone().addScaledVector(sd, 0.015);
        cap(k, a, 0.05, a.clone().addScaledVector(ff, 0.13).addScaledVector(sd, 0.02), 0.04);
      }
      cap(13, GUN_BUTT.clone().applyQuaternion(this.gun.quaternion).add(this.gun.position), 0.035, this.muzzleWorld(), 0.025);
    }
    const gh = this.alive ? this.pos.y : this.g.level.groundHeight(j[J.pelvis].x, j[J.pelvis].z, j[J.pelvis].y + 0.3, 0.05, 0.4);
    // 그림자 캡슐: 두 발 사이에서 머리까지. 쓰러지면 누운 몸을 따라간다
    const su = this.blob.material.userData.local;
    su.uCA.value.copy(j[J.ftL]).add(j[J.ftR]).multiplyScalar(0.5); su.uCA.value.y = Math.max(su.uCA.value.y, gh + 0.1);
    su.uCB.value.copy(j[J.head]); su.uCB.value.y = Math.max(su.uCB.value.y, gh + 0.12);
    this.blob.position.set((su.uCA.value.x + su.uCB.value.x) / 2, gh + 0.012, (su.uCA.value.z + su.uCB.value.z) / 2);
    const fx = this.g.level.fixtures;
    for (let i = 0; i < 8; i++) { const f = fx[i]; if (f) { su.uLP.value[i].copy(f.light.position); su.uLI.value[i] = f.light.visible ? f.light.intensity : 0; } }
  }

  muzzleWorld() { const m = this.gunMuzzle.clone(); return m.applyQuaternion(this.gun.quaternion).add(this.gun.position); }

  // ===== 피격 판정 =====
  hitTest(o, d, maxDist) {
    if (!this.alive) return null;
    const j = this.J;
    const spheres = [
      [j[J.head], 0.13, 'head'],
      [j[J.chest].clone().lerp(j[J.pelvis], 0.15), 0.2, 'torso'], [j[J.chest].clone().lerp(j[J.pelvis], 0.55), 0.19, 'torso'], [j[J.pelvis], 0.17, 'torso'],
      [j[J.elL].clone().lerp(j[J.shL], 0.5), 0.07, 'limb'], [j[J.elR].clone().lerp(j[J.shR], 0.5), 0.07, 'limb'], [j[J.elL].clone().lerp(j[J.haL], 0.5), 0.06, 'limb'], [j[J.elR].clone().lerp(j[J.haR], 0.5), 0.06, 'limb'],
      [j[J.knL].clone().lerp(j[J.hipL], 0.5), 0.09, 'limb'], [j[J.knR].clone().lerp(j[J.hipR], 0.5), 0.09, 'limb'], [j[J.knL].clone().lerp(j[J.ftL], 0.45), 0.07, 'limb'], [j[J.knR].clone().lerp(j[J.ftR], 0.45), 0.07, 'limb'],
    ];
    let best = null;
    for (const [c, r, part] of spheres) {
      const oc = o.clone().sub(c); const b = oc.dot(d); const cc = oc.lengthSq() - r * r; const disc = b * b - cc;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > 0 && t < maxDist && (!best || t < best.dist)) best = { dist: t, part, point: o.clone().addScaledVector(d, t), center: c };
    }
    return best;
  }

  // mult: 맞힌 총의 피해 배수(소총 세 종, weapons.js RIFLES. C5 카빈과 권총은 1)
  damage(part, dir, point, now, mult = 1) {
    const BD = DIFF.botDamage, dmg = part === 'head' ? BD.head : part === 'torso' ? BD.torso + this.rng() * BD.torsoSpread : BD.limb + this.rng() * BD.limbSpread;
    this.hp -= dmg * mult;
    const wasAlerted = this.alerted;
    this.alerted = true;
    this.hitFlinch = 1; this.flinchDir.copy(dir).setY(0).normalize();
    this.impact(part, dir, point, 1);
    this.suppress(0.6, now);
    if (this.hp <= 0) { this.die(dir, point, part); return true; }
    this.lastKnown = this.g.player.pos.clone();
    // 경계하지 않던 봇은 맞은 뒤 놀라 멈칫한다: 어디서 쐈는지 알아채고 몸을 돌리기까지 처음 볼 때와 같은 반응 시간(경계하지 않은 몫 포함)이 걸린다.
    // 놀란 동안 또 맞으면 그만큼 더 휘청인다. 전에는 맞는 순간 쏜 자리를 알고 반응 시간 없이 엄폐로 뛰어,
    // 25 m에서 먼저 보고 쏜 쪽이 두 번째 발을 쏠 틈이 없었다(교전 표 (난1), 2026-11-25 왼손 파지법 묶음의 check에서 드러남)
    if (this.state === 'startled') { const S = DIFF.startle; this.timer = Math.max(this.timer, S.again + this.rng() * S.againSpread); return false; }
    if (!wasAlerted && !this.dormant) {
      const RE = DIFF.react, d = this.pos.distanceTo(this.g.player.pos);
      this.state = 'startled'; this.path = null;
      this.timer = RE.base + this.rng() * RE.spread + RE.unalerted + d * RE.perM + (this.rng() < RE.slowP ? RE.slow : 0);
      return false;
    }
    this.hitReact(now);
    return false;
  }

  // 맞은 뒤(놀란 봇은 멈칫이 끝난 뒤): 바로 응사하거나 엄폐로 간다
  hitReact(now) {
    if (this.rng() < 0.55 || !this.seekCover(now)) {
      this.state = 'engage'; this.path = null; this.lastSeen = now;
      const HR = DIFF.hitReply; this.shotCool = Math.min(this.shotCool, HR.base + this.rng() * HR.spread); this.aimErr = Math.max(this.aimErr, HR.err);
    }
  }

  // 맞은 자리의 충격(2단계 ②). 몸통은 맞은 높이에 따라 가슴과 골반에 나눠 주고, 머리는 젖혀지고, 다리는 무릎이 꺾여 주저앉는다.
  // 크기와 방향은 매번 다르다. 그 전에는 등뼈를 맞은 방향으로 0.25 기울였다 돌아오는 것 하나였다
  impact(part, dir, point, gain) {
    const m = this.mr, d = dir.clone().setY(0); if (d.lengthSq() < 1e-6) d.set(0, 0, 1); d.normalize();
    const q = (0.75 + m() * 0.5) * gain, side = V(-d.z, 0, d.x).multiplyScalar((m() - 0.5) * 0.8);
    const pv = this.J[J.pelvis], cv = this.J[J.chest];
    if (part === 'head') { this.hrHv.addScaledVector(d, 2.6 * q).add(V(0, 0.4 * q, 0)); this.hrCv.addScaledVector(d, 0.8 * q); this.hrPv.addScaledVector(d, 0.25 * q); }
    else if (part === 'torso') {
      const hi = Math.max(0, Math.min(1, (point.y - pv.y) / Math.max(0.1, cv.y - pv.y)));
      this.hrCv.addScaledVector(d, (0.7 + 1.1 * hi) * q).addScaledVector(side, q); this.hrPv.addScaledVector(d, (0.25 + 0.9 * (1 - hi)) * q).add(V(0, -0.35 * q, 0));
      this.hrHv.addScaledVector(d, -0.6 * q).add(V(0, -0.3 * q, 0));
    } else if (point.y < pv.y) { this.hrPv.addScaledVector(d, 0.5 * q).add(V(0, -1.1 * q, 0)); this.hrCv.addScaledVector(d, -0.3 * q); this.crouch = Math.min(1, this.crouch + 0.3 * q); }
    else { this.hrCv.addScaledVector(d, 0.6 * q).addScaledVector(side, 1.2 * q); }
    // 맞으면 총구가 처진다(A/B 73·74: 총 든 팔이 뻣뻣하게 위로 들리는 것이 연출로 읽혔다). 몸통을 맞으면 무릎도 조금 꺾여 그 자세가 남는다
    if (this.alive) { this.aimYaw += (m() - 0.5) * 0.3 * q; this.aimPitch -= (0.03 + m() * 0.09) * q; if (part === 'torso') this.crouch = Math.min(1, this.crouch + 0.22 * q); }
  }

  die(dir, point, part) {
    this.alive = false; this.state = 'dead'; this.g.squad?.release(this);
    const P = this.J.map(p => p.clone());
    const vel = this.J.map((p, i) => p.clone().sub(this.prevJ[i]).divideScalar(Math.max(this.g.lastDt, 1 / 120)).multiplyScalar(0.6));
    // 피격 임펄스: 맞은 곳에 가까운 관절일수록 크게
    const r = this.rng;
    for (let i = 0; i < 15; i++) {
      const d = P[i].distanceTo(point);
      const k = Math.exp(-d * 4) * (part === 'head' ? 3.2 : 2.4) * (0.7 + r() * 0.6);
      vel[i].addScaledVector(dir, k);
    }
    // 무릎이 꺾이는 방향과 정도를 매번 다르게
    const buckle = V(r() - 0.5, -0.5 - r() * 0.6, r() - 0.5);
    for (const i of [J.knL, J.knR, J.pelvis]) vel[i].addScaledVector(buckle, 1.2 + r());
    vel[J.knL].addScaledVector(V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)), r() * 1.5);
    vel[J.knR].addScaledVector(V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)), r() * 1.5);
    const dt = 1 / 120;
    const prev = P.map((p, i) => p.clone().addScaledVector(vel[i], -dt));
    const rest = EDGES.map(([a, b]) => P[a].distanceTo(P[b]));
    // 총: 두 점 강체
    const g0 = GUN_BUTT.clone().applyQuaternion(this.gun.quaternion).add(this.gun.position), g1 = this.muzzleWorld();
    // 근육이 남은 인형(2단계 ②): 몸통 틀에 대한 관절 자리를 기억해 두고, 관절마다 정한 시간에 걸쳐 그 자세로 당기는 힘을 푼다.
    //  다리는 바로 풀려 무릎이 꺾이고, 팔은 0.06~0.2초, 등과 머리는 0.15~0.45초 버틴다. 풀리는 차례와 시간은 매번 다르다
    const m = this.mr, fr = ragFrame(P), loc = P.map(p => { const v = p.clone().sub(P[0]); return [v.dot(fr.s), v.dot(fr.u), v.dot(fr.f)]; });
    const lg = [m() * 0.08, m() * 0.08], ar = 0.06 + m() * 0.14;   // 다리는 바로, 팔은 0.06~0.2초에 풀린다(A/B 73·74: 오래 버티는 팔과 다리가 '팔을 휘젓다 늦게 쓰러진다'로 읽혔다)
    // 상체는 맞은 방향으로 넘어간다(무릎만 꺾여 꿇어앉은 채 멈추지 않게)
    { const tp = 0.25 + m() * 0.35, dh = dir.clone().setY(0).normalize(); for (const [i, k] of [[J.chest, 1], [J.head, 1.2], [J.shL, 1], [J.shR, 1]]) prev[i].addScaledVector(dh, -tp * k * dt); }   // 속도는 이전 위치(prev)로 준다
    const hold = [0, 0.25 + m() * 0.2, 0.15 + m() * 0.2, ar, ar * (0.8 + m() * 0.3), ar * (0.6 + m() * 0.3), ar, ar * (0.8 + m() * 0.3), ar * (0.6 + m() * 0.3), lg[0] + 0.1, lg[0], lg[0], lg[1] + 0.1, lg[1], lg[1]];
    // 총은 손에서 빠져 손 옆에 떨어진다(그 전에는 몸과 같이 넘어가 몸을 뚫고 섰다, A/B 72)
    const gth = V(-dir.z, 0, dir.x).multiplyScalar((m() < 0.5 ? -1 : 1) * (0.2 + m() * 0.3)).add(V(0, 0.05 + m() * 0.15, 0));   // 손에서 놓쳐 손 옆에 떨어진다(A/B 76: 멀리 던진 총이 몸 옆의 긴 막대로 읽혔다)
    // 넘어갈 방향: 맞은 방향에서 옆으로 ±35° 안. 몸통이 아직 서 있는 동안 이쪽으로 균형을 잃는다(아래 stepRagdoll)
    const tip = (() => { const a = (m() - 0.5) * 1.2, d = dir.clone().setY(0); if (d.lengthSq() < 1e-6) d.set(0, 0, 1); d.normalize(); return V(d.x * Math.cos(a) - d.z * Math.sin(a), 0, d.x * Math.sin(a) + d.z * Math.cos(a)); })();
    const leg = [m(), m()];   // 누운 뒤 다리를 펴는 정도(반쯤 굽힘~거의 폄), 다리마다 다르다
    this.ragdoll = { tip, tipA: 2.5 + m() * 2.5, leg, loc, hold, P, prev, rest, t: 0, gun: { a: g0, b: g1, pa: g0.clone().addScaledVector(dir, -dt * 1.5).add(V(0, dt, 0)).addScaledVector(gth, -dt), pb: g1.clone().addScaledVector(dir, -dt * 0.5).addScaledVector(gth, -dt * 0.5).add(V(0, -dt * 0.8, 0)), len: g0.distanceTo(g1) }, sleep: false };
    this.g.events.push({ type: 'botDown', bot: this.idx, pos: this.pos.clone() });
  }

  stepRagdoll(dt) {
    const R = this.ragdoll; if (!R || R.sleep) return;
    R.t += dt;
    const L = this.g.level;
    const sub = 3, h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < 15; i++) {
        const p = R.P[i], q = R.prev[i];
        const vx = (p.x - q.x) * 0.995, vy = (p.y - q.y) * 0.995, vz = (p.z - q.z) * 0.995;
        q.copy(p);
        p.x += vx; p.y += vy - 9.8 * h * h; p.z += vz;
      }
      if (R.tip && R.t < 1.5 && R.P[J.chest].y - R.P[J.pelvis].y > 0.25) {
        // 균형 잃기(A/B 77: 무릎이 꺾인 뒤 상체가 꼿꼿이 선 채 무릎 꿇고 멈췄다). 서 있는 상체는 뒤집힌 진자라 조금만 기울어도 넘어간다
        const up = (R.P[J.chest].y - R.P[J.pelvis].y) / (R.P[J.chest].distanceTo(R.P[J.pelvis]) || 1), a = R.tipA * up * h * h;
        for (const [i, k] of [[J.chest, 1], [J.head, 1.2], [J.shL, 1], [J.shR, 1]]) R.P[i].addScaledVector(R.tip, a * k);
      }
      for (const G of [R.gun]) {
        for (const [p, q] of [[G.a, G.pa], [G.b, G.pb]]) { const v = p.clone().sub(q).multiplyScalar(0.995); q.copy(p); p.add(v); p.y -= 9.8 * h * h; }
      }
      for (let it = 0; it < 8; it++) {
        EDGES.forEach(([a, b], k) => {
          const pa = R.P[a], pb = R.P[b];
          const d = pb.clone().sub(pa), L0 = d.length() || 1e-5, diff = (L0 - R.rest[k]) / L0;
          const wa = a === J.head ? 0.35 : 0.5, wb = 1 - wa;
          pa.addScaledVector(d, diff * wa); pb.addScaledVector(d, -diff * wb);
        });
        // 무릎·팔꿈치가 반대로 접히지 않도록 최소 거리
        for (const [a, b, mn] of [[J.hipL, J.ftL, 0.42], [J.hipR, J.ftR, 0.42], [J.shL, J.haL, 0.3], [J.shR, J.haR, 0.3], [J.head, J.pelvis, 0.6]]) {
          const pa = R.P[a], pb = R.P[b]; const d = pb.clone().sub(pa); const l = d.length();
          if (l < mn) { const k = (mn - l) / (l || 1e-5) * 0.5; pa.addScaledVector(d, -k); pb.addScaledVector(d, k); }
        }
        const G = R.gun; const d = G.b.clone().sub(G.a); const l = d.length() || 1e-5; const k = (l - G.len) / l * 0.5; G.a.addScaledVector(d, k); G.b.addScaledVector(d, -k);
      }
      // 근육: 몸통 틀 기준의 죽기 직전 자세로 당긴다. 다리는 골반과, 팔과 머리는 가슴과 나눠 움직여 몸을 떠받친다
      if (R.loc) {
        const fr = ragFrame(R.P), P0 = R.P[0];
        for (let i = 1; i < 15; i++) {
          const T = R.hold[i]; if (!(R.t < T)) continue;
          const k = 0.25 * Math.pow(1 - R.t / T, 1.5), l = R.loc[i];
          const c = P0.clone().addScaledVector(fr.s, l[0]).addScaledVector(fr.u, l[1]).addScaledVector(fr.f, l[2]).sub(R.P[i]).multiplyScalar(k);
          const base = i >= J.hipL ? R.P[0] : R.P[1];
          if (i === J.chest) { R.P[i].addScaledVector(c, 0.5); R.P[0].addScaledVector(c, -0.5); }
          else { R.P[i].addScaledVector(c, 0.6); base.addScaledVector(c, -0.4); }
        }
      }
      // 누운 뒤(몸통이 거의 수평): 근육이 풀린 팔다리는 무게로 펴진다. 접힌 다리를 조금씩 늘여 몸 밑에 깔린 덩어리로 멈추지 않게 한다
      if (R.t > 0.6 && R.P[1].y - R.P[0].y < 0.22) {
        for (const [a, b, L0] of [[J.hipL, J.ftL, 0.62 + 0.12 * R.leg[0]], [J.hipR, J.ftR, 0.62 + 0.12 * R.leg[1]], [J.shL, J.haL, 0.42], [J.shR, J.haR, 0.42]]) {
          const d = R.P[b].clone().sub(R.P[a]), l = d.length(); if (l < L0 && l > 1e-4) R.P[b].addScaledVector(d, (L0 - l) / l * 0.03);
        }
      }
      // 바닥·벽 충돌. 몸통 점은 몸의 두께만큼 반경을 둔다(그 전에는 모두 7 cm라 몸통이 바닥에 납작하게 깔렸다)
      const pts = [...R.P.map((p, i) => [p, R.prev[i], RAD[i]]), [R.gun.a, R.gun.pa, 0.04], [R.gun.b, R.gun.pb, 0.03]];
      for (const [p, q, rad] of pts) {
        const gh = L.groundHeight(p.x, p.z, p.y + 0.15, 0.0, 0.3);
        if (p.y < gh + rad) {
          p.y = gh + rad;
          // 마찰
          q.x = p.x - (p.x - q.x) * 0.55; q.z = p.z - (p.z - q.z) * 0.55;
          if (q.y < p.y) q.y = p.y + (q.y - p.y) * -0.15;
        }
        const px = p.x, pz = p.z;
        L.collide(p, rad, rad < 0.05 ? p.y - rad * 0.5 : p.y - 0.05, 0.1, 0.0);
        // 한 번에 크게 밀리면 그 이동을 속도로 남기지 않는다
        if ((p.x - px) ** 2 + (p.z - pz) ** 2 > 0.04) { q.x = p.x; q.z = p.z; }
      }
      // 멜빵: 총의 원점(멜빵 고리)은 왼어깨에서 0.7 m 밖으로 나가지 않는다. 총이 대부분 끌려오고 어깨도 조금 당겨진다
      { const G = R.gun, sh = R.P[J.shL], c = G.a.clone().lerp(G.b, GUN_BUTT.z / G.len), d = c.clone().sub(sh), l = d.length();
        if (l > 0.7) { const k = (l - 0.7) / l; G.a.addScaledVector(d, -k * 0.85); G.b.addScaledVector(d, -k * 0.85); sh.addScaledVector(d, k * 0.15); } }
      // 총은 몸통을 뚫지 않는다
      for (const p of [R.gun.a, R.gun.b]) for (const i of [0, 1, 2, 3, 6, 9, 12]) { const d = p.clone().sub(R.P[i]), l = d.length(), rr = RAD[i] + 0.04; if (l < rr && l > 1e-5) p.addScaledVector(d, (rr - l) / l); }
      // 경첩: 무릎은 몸 앞쪽으로만, 팔꿈치는 몸 앞쪽으로 크게 꺾이지 않는다
      hinge(R.P);
    }
    // 정지 판정
    let e = 0; for (let i = 0; i < 15; i++) e += R.P[i].distanceToSquared(R.prev[i]);
    if (R.t > 2.5 && e < 1e-6) R.sleep = true;
    if (R.t > 7) R.sleep = true;
    for (let i = 0; i < 15; i++) this.J[i].copy(R.P[i]);
    const gd = R.gun.b.clone().sub(R.gun.a).normalize();
    _m.lookAt(V(0, 0, 0), gd, UP); this.gun.quaternion.setFromRotationMatrix(_m);
    this.gun.position.copy(R.gun.a).sub(GUN_BUTT.clone().applyQuaternion(this.gun.quaternion));
  }

  // ===== AI =====
  canSee(now) {
    const p = this.g.player; if (!p.alive) return false;
    const eye = this.eye;
    const target = V(p.pos.x, p.pos.y + p.eyeHeight + 0.15, p.pos.z);
    const to = target.clone().sub(eye); const dist = to.length();
    if (dist > 48) return false;
    const ang = Math.abs(angDiff(Math.atan2(-to.x, -to.z), this.state === 'engage' ? this.aimYaw : this.yaw));
    const fov = this.alerted ? 1.5 : 1.05;
    if (ang > fov && dist > 2.5) return false;
    // 어두운 실내의 플레이어는 멀리서 덜 보인다
    const dark = this.g.level.insideBuilding(p.pos.x, p.pos.z) && !this.g.level.insideBuilding(this.pos.x, this.pos.z);
    if (dark && dist > 14 && !this.alerted) return false;
    return this.bodyVisible(eye, p.pos, p.crouch, p.eyeHeight);
  }

  // 눈에서 사람 몸(발 자리 pos, 앉은 정도 crouch)이 보이는가. 지각과 검사(scripts/check.mjs (t)~(w))가 같이 쓴다
  bodyVisible(eye, pos, crouch = 0, eyeH = 1.6) {
    const target = V(pos.x, pos.y + eyeH + 0.15, pos.z);
    if (this.g.level.lineClear(eye, target)) return true;
    const torso = V(pos.x, pos.y + 1.0 - crouch * 0.35, pos.z);
    return this.g.level.lineClear(eye, torso);
  }

  // fromBot: 동료의 총성이나 외침(플레이어가 직접 낸 소리가 아니다). 가까워도 차례 없이 곧장 가지 않는다(squad.js)
  hear(pos, loud, now, fromBot = false) {
    if (!this.alive) return;
    if (this.dormant) {
      // 정지 상태여도 총성에는 움찔하고 소리 쪽으로 몸을 돌린다
      if (loud > 20 && this.pos.distanceTo(pos) < loud) {
        this.startle = 1; this.startleDelay = 0.12 + this.rng() * 0.25;
        this.lookYaw = Math.atan2(-(pos.x - this.pos.x), -(pos.z - this.pos.z));
        this.hitFlinch = Math.max(this.hitFlinch, 0.5); this.flinchDir.set(this.pos.x - pos.x, 0, this.pos.z - pos.z).normalize();
        this.hrCv.addScaledVector(this.flinchDir, -0.35 * (0.7 + this.mr() * 0.6)); this.hrPv.y -= 0.25;
      }
      return;
    }
    const d = this.pos.distanceTo(pos);
    const inSame = this.g.level.insideBuilding(pos.x, pos.z) === this.g.level.insideBuilding(this.pos.x, this.pos.z);
    const range = loud * (inSame ? 1 : 0.6);
    if (d > range) return;
    this.alerted = true;
    if (this.state === 'patrol' || this.state === 'investigate' || this.state === 'search' || this.state === 'alert') {
      const r = this.rng;
      const err = d * 0.12;
      this.lastKnown = pos.clone().add(V((r() - 0.5) * err, 0, (r() - 0.5) * err));
      // 가까운 소리(바로 뒤의 발소리)와 맞붙었던 플레이어의 소리, 이미 다가갈 차례를 받은 봇은 곧장 간다.
      // 멀리서 소리로만 알아챈 봇은 제자리에서 경계하고(alert) 분대에 차례를 청한다(squad.js). 전에는 들은 봇이 모두 곧장 와서 한꺼번에 닿았다
      const sq = this.g.squad;
      if ((d < DIFF.squad.closeD && !fromBot) || this.contact || sq.has(this)) {
        if (this.state !== 'investigate') { this.state = 'investigate'; this.timer = 0.3 + r() * 0.8; this.path = null; }
      } else if (this.state !== 'alert' && this.state !== 'investigate' && this.state !== 'search') { this.state = 'alert'; this.timer = sq.decide(this) + d * 0.04; this.path = null; this.lookYaw = Math.atan2(-(pos.x - this.pos.x), -(pos.z - this.pos.z)); }
    }
  }

  // 탄이 가까이 지나가거나 맞으면 제압 수치가 쌓이고 식는다(초당 0.35). 수치가 오르면 몸을 낮추고, 더 오르면 엄폐로 간다(3단계 ①).
  // 전에는 '탄이 가슴 1.6 m 안을 지난 시각' 하나였고, 0.6초 안에 프레임마다 작은 확률로 엄폐를 찾는 것이 반응의 전부였다
  suppress(a, now) {
    this.supp = Math.min(1.5, this.supp + a); this.suppressed = now; this.alerted = true;
    // 반응 빠르기는 매번 다르다(느낀 값이 따라오는 빠르기 초당 2.5~10)
    this.suppK = 2.5 + this.rng() * 7.5;
    if (!this.lastKnown) this.lastKnown = this.g.player.pos.clone();
  }

  // 엄폐: 사람이 설 수 있는 자리(level.spots, 0.75 m 격자) 가운데 가까운 곳부터, 위협의 눈에서 앉은 몸 다섯 점이 모두 가리는 자리를 고른다.
  // 가림은 탄과 같은 보이는 형상(BVH)으로 본다. 길은 길목 점까지 간 뒤 그 자리로 곧게 들어간다(곧게 닿으면 바로 간다).
  // 전에는 길목 점 90개만 후보로, 점 위 1.0 m 한 점을 상자로 봤다(PROGRESS.md 3단계 ①)
  seekCover(now) {
    const L = this.g.level, p = this.g.player, r = this.rng;
    const eye = V(p.pos.x, p.pos.y + 1.6, p.pos.z);
    const dNow = Math.hypot(this.pos.x - p.pos.x, this.pos.z - p.pos.z);
    const cand = [];
    for (const s of L.spots) {
      const d = Math.hypot(s.x - this.pos.x, s.z - this.pos.z);
      if (d > 10 || Math.abs(s.y - this.pos.y) > 0.5) continue;
      const dp = Math.hypot(s.x - p.pos.x, s.z - p.pos.z); if (dp < 4) continue;
      // 위협 쪽으로 다가가는 자리는 덜 고른다
      cand.push([d + Math.max(0, dNow - dp) * 0.8 + r() * 1.5, s]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    const here = { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    let start, tries = 0;
    for (const [, s] of cand) {
      if (!L.bodyHidden(eye, s, 1)) continue;
      if (++tries > 8) break;
      let path = null, node = null;
      if (Math.hypot(s.x - here.x, s.z - here.z) < 6 && L.walkable(here, s)) path = [s];
      else {
        node = L.spotNode(s); if (!node) continue;
        if (start === undefined) start = L.nearestNode(this.pos.x, this.pos.z, this.pos.y);
        const pth = start && L.path(start, node);
        if (pth) path = [...pth, s];
      }
      if (!path) continue;
      this.path = path; this.pathI = 0; this.state = 'tocover'; this.coverPt = s; this.coverNode = node;
      return true;
    }
    return false;
  }

  // grid: 순찰처럼 아무 자리로나 갈 때 자리 격자 위의 가장 짧은 길(배치가 길목 점이 아닌 자리에 순찰 점을 둔다, 3단계 ②)
  // 길 짜기에 든 시간을 성능 측정(__bc.perfStart)에 넘긴다(4단계 ①, 교전 중 끊김의 출처 가리기)
  planTo(target, flank = false, grid = false) {
    const t0 = performance.now(), r = this.planToInner(target, flank, grid);
    this.g.planMs = (this.g.planMs || 0) + performance.now() - t0;
    return r;
  }
  planToInner(target, flank = false, grid = false) {
    const L = this.g.level, p = this.g.player;
    // 우회: 사람이 설 수 있는 자리의 격자(0.75 m) 위에서, 위협의 눈에게 서 있는 가슴이 드러나는 자리를 1 m당 10 m 더 걷는 것으로 쳐서 길을 짠다
    // (위협 6 m 안은 어차피 드러나므로 뺀다). 가림은 보이는 형상(BVH)으로 본다. 길목 점 90개 그래프로는 벽과 방벽을 따라 숨는 길을 나타낼 수 없었다(PROGRESS.md 3단계 ①)
    if (flank || grid) {
      const a = L.nearestSpot(this.pos.x, this.pos.z, this.pos.y), b = L.nearestSpot(target.x, target.z, target.y ?? this.pos.y);
      if (a && b) {
        const eyeT = V(p.pos.x, p.pos.y + 1.6, p.pos.z), q = V(0, 0, 0);
        // 같은 자리의 위협에 대한 드러남은 1.5초 동안 봇끼리 같이 쓴다(길 하나에 광선 수천 개가 들 수 있다)
        const key = `${Math.round(eyeT.x * 2)},${Math.round(eyeT.y * 2)},${Math.round(eyeT.z * 2)}`, now = this.g.time;
        if (!L._expo || L._expo.key !== key || now - L._expo.t > 1.5) L._expo = { key, t: now, memo: new Map() };
        const memo = L._expo.memo;
        const cost = (s) => {
          let c = memo.get(s.i);
          if (c === undefined) { c = Math.hypot(s.x - eyeT.x, s.z - eyeT.z) < 6 ? 0 : L.sightClear(eyeT, q.set(s.x, s.y + 1.25, s.z)) ? 10 : 0; memo.set(s.i, c); }
          return c;
        };
        const path = L.spotPath(a, b, flank ? cost : () => 0);
        if (path && path.length) { this.path = path; this.pathI = 0; return true; }
      }
    }
    const start = L.nearestNode(this.pos.x, this.pos.z, this.pos.y);
    const goal = L.nearestNode(target.x, target.z, target.y, false);
    if (!start || !goal) return false;
    const path = L.path(start, goal);
    if (!path) return false;
    this.path = path; this.pathI = 0;
    return true;
  }

  update(dt, now) {
    for (let i = 0; i < 15; i++) this.prevJ[i].copy(this.J[i]);
    if (!this.alive) { this.stepRagdoll(dt); this.render(); return; }
    const px0 = this.pos.x, pz0 = this.pos.z;
    const g = this.g, p = g.player, r = this.rng, L = g.level;
    // 촬영용(테스트 진입 경로 ?bots=…,dead): 첫 프레임에 플레이어 쪽에서 가슴에 맞은 것처럼 쓰러진다
    if (this.testKill) { this.testKill = false; const c = this.chest, d = c.clone().sub(V(p.pos.x, p.pos.y + 1.3, p.pos.z)).normalize(); this.die(d, c, 'torso'); this.stepRagdoll(dt); this.render(); return; }
    this.hitFlinch = Math.max(0, this.hitFlinch - dt * 3);
    this.shotCool -= dt;
    let moveTarget = null, wantSpeed = 0, faceYaw = null, wantCrouch = 0, raise = 0;

    // 지각 (0.12 s마다)
    this.thinkT -= dt;
    if (this.thinkT <= 0 && !this.dormant) {
      this.thinkT = 0.1 + r() * 0.06;
      const see = this.canSee(now);
      if (see) {
        this.lastKnown = p.pos.clone(); this.lastSeen = now; this.contact = true; g.squad.release(this);
        if (!this.seeing) {
          this.seeing = true;
          // 사람 같은 반응 시간 편차
          const d = this.pos.distanceTo(p.pos);
          const RE = DIFF.react; this.reaction = RE.base + r() * RE.spread + (this.alerted ? 0 : RE.unalerted) + d * RE.perM + (r() < RE.slowP ? RE.slow : 0);
          this.aimErr = DIFF.aim.start + r() * DIFF.aim.startSpread + (p.sprinting ? DIFF.aim.sprint : 0);
          this.alerted = true;
          if (this.state !== 'tocover' && this.state !== 'cover' && this.state !== 'startled') { this.state = 'engage'; this.path = null; this.burstLeft = 0; this.shotCool = this.reaction; }
          for (const b of g.bots) if (b !== this && b.alive) b.hear(p.pos, 18, now, true);
        }
        // 이미 보고 있는 채 엄폐에서 나와 우회(investigate)하거나 수색하는 봇: 보던 것을 놓치지 않았으니 가까워지거나 길이 끝나면 교전한다.
        // 전에는 '처음 볼 때'만 교전으로 바꿔서, 엄폐 중에 본 플레이어에게 우회해 걸어가 0.6 m 옆에 선 채 쏘지 않았다(3단계 ②, 검사 (z))
        else if (this.state === 'patrol' || this.state === 'search' || (this.state === 'investigate' && (!this.path || this.pos.distanceTo(p.pos) < 8))) {
          this.state = 'engage'; this.path = null; this.burstLeft = 0; this.shotCool = Math.max(this.shotCool, DIFF.reengage.base + r() * DIFF.reengage.spread);
        }
      } else if (this.seeing) {
        this.seeing = false;
      }
    }
    // 제압 수치: 느낀 값은 0.1~0.4초 늦게 따라온다(사람의 반응). 많이 오르면 엄폐를 찾고, 못 찾으면 그 자리에서 응사한다
    this.supp = Math.max(0, this.supp - dt * 0.35);
    this.suppFelt += (this.supp - this.suppFelt) * (1 - Math.exp(-dt * (this.suppK || 6)));
    if (!this.dormant && this.suppFelt > 0.6 && this.state !== 'tocover' && this.state !== 'cover' && this.state !== 'startled' && now > this.coverTry) {
      this.coverTry = now + 1.2 + r() * 0.6;
      if (!this.seekCover(now) && this.state !== 'engage') { this.state = 'engage'; this.path = null; this.lastSeen = now; }
    }
    if (this.dormant) { this.state = this.dormant === 'walk' ? 'patrol' : this.dormant === 'march' || this.dormant === 'run' ? 'march' : 'idle'; }

    switch (this.state) {
      case 'idle': {
        this.startleDelay = (this.startleDelay || 0) - dt;
        const st = this.startleDelay > 0 ? 0 : (this.startle || 0);
        this.startle = Math.max(0, (this.startle || 0) - dt * 0.15);
        raise = this.dormant === 'aim' ? 1 : st * 0.95; wantCrouch = st * 0.45;
        if (st <= 0) this.lookYaw += Math.sin(now * 0.3 + this.idx) * 0.002;
        faceYaw = st > 0 ? this.lookYaw : this.lookYaw; break;
      }
      // 촬영용: 바라보는 방향으로 곧게 걷거나 뛴다(테스트 진입 경로 전용)
      case 'march': {
        const run = this.dormant === 'run', s = run ? 3.3 : 1.3;
        raise = run ? 0.3 : 0; faceYaw = this.lookYaw;
        this.vel.x += (-Math.sin(this.lookYaw) * s - this.vel.x) * (1 - Math.exp(-dt * 6));
        this.vel.z += (-Math.cos(this.lookYaw) * s - this.vel.z) * (1 - Math.exp(-dt * 6));
        break;
      }
      case 'patrol': {
        raise = 0.0;
        this.timer -= dt;
        if (!this.path && this.timer <= 0) {
          this.patrolI = (this.patrolI + 1) % this.patrolNodes.length;
          const n = this.patrolNodes[this.patrolI];
          this.planTo(V(n[0], this.pos.y, n[1]), false, true);
        }
        if (this.path) { moveTarget = true; wantSpeed = 1.25 + r() * 0.05; }
        else { faceYaw = this.lookYaw + Math.sin(now * 0.4 + this.idx * 2) * 0.6; }
        break;
      }
      // 경계(squad.js): 멀리서 소리로만 알아챈 봇이 제자리에서 소리 쪽을 살핀다. 몸을 조금 낮추고 총을 들고, 고개를 좌우로 천천히 돌린다.
      //  결정 시간이 지나면 분대에 다가갈 차례를 청하고, 받으면 조사(소리 난 쪽으로 감)로 넘어간다. 못 받으면 조금 뒤 다시 청한다
      case 'alert': {
        raise = 0.8; wantCrouch = 0.3;
        faceYaw = this.lookYaw + Math.sin(now * 0.45 + this.idx * 1.7) * 0.45;
        this.timer -= dt;
        if (this.timer <= 0) {
          if (g.squad.request(this, now)) { this.state = 'investigate'; this.timer = 0.2; this.path = null; }
          else this.timer = g.squad.retry();
        }
        break;
      }
      case 'investigate': {
        raise = 0.6;
        this.timer -= dt;
        if (this.timer <= 0 && !this.path && this.lastKnown) {
          // 마지막으로 안 자리가 벽 속이나 울타리 밖이면 가장 가까운 설 수 있는 자리로 간다. 길은 자리 격자 위에서 짠다(길목 그래프는 닿지 못하는 자리가 있다).
          // 길을 못 짜면 바로 수색으로 넘어가 다른 곳을 고른다(전에는 그 자리에서 수색과 조사를 오가며 멈춰 섰다, 3단계 ② 검사 (z) ②)
          const s = this.g.level.nearestSpotWide(this.lastKnown.x, this.lastKnown.z, this.lastKnown.y ?? this.pos.y);
          const ok = s && this.planTo(V(s.x, s.y, s.z), this.role === 'flank', true);
          this.timer = ok ? 99 : 51;
        }
        if (this.path) {
          // 사람이 경계하며 다가가는 빠르기(DIFF.squad.speed). 목표 가까이에서는 더 늦춘다. 전에는 2.2 m/s(우회 3.3)로 곧장 와서 총성 뒤 10초 남짓에 닿았다
          const SP = DIFF.squad.speed, lk = this.lastKnown;
          moveTarget = true; wantSpeed = this.role === 'flank' ? SP.flank : this.contact ? SP.chase : SP.probe;
          if (lk && Math.hypot(lk.x - this.pos.x, lk.z - this.pos.z) < SP.slowD) wantSpeed = Math.min(wantSpeed, SP.slow);
        }
        else if (this.timer > 50) { this.state = 'search'; this.timer = 3 + r() * 4; }
        break;
      }
      case 'search': {
        raise = 0.7; this.timer -= dt;
        faceYaw = this.yaw + Math.sin(now * 1.1 + this.idx) * 0.03;
        if (this.timer <= 0) {
          // 놓친 자리 둘레(반경 4 m)를 몇 번 뒤진다. 둘레는 처음 놓친 자리에서 잡는다(전에는 고를 때마다 앞 자리에서 다시 흔들어 점점 멀리 떠돌다 갈 수 없는 곳에 멈췄다).
          // 수색을 시작하고 오래(18초) 못 찾거나 네 번째부터는 플레이어 쪽으로 몰아간다. 발소리와 숨소리로 대강의 방향(2~6 m 오차)은 안다고 본다
          this.searchN = (this.searchN || 0) + 1; if (!this.searchSince) this.searchSince = now;
          const from = this.searchFrom || this.lastKnown;
          let t;
          const H = DIFF.hunt;
          if (!from || now - Math.max(this.lastSeen, this.searchSince) > H.after || this.searchN > H.tries) { const a = r() * Math.PI * 2, e = H.rMin + r() * (H.rMax - H.rMin); t = V(p.pos.x + Math.cos(a) * e, p.pos.y, p.pos.z + Math.sin(a) * e); }
          else t = from.clone().add(V((r() - 0.5) * 8, 0, (r() - 0.5) * 8));
          this.lastKnown = t; this.state = 'investigate'; this.timer = 0.5; this.path = null;
        }
        break;
      }
      case 'engage': {
        raise = 1;
        const lostFor = now - this.lastSeen;
        const tgt = this.lastKnown || p.pos;
        faceYaw = Math.atan2(-(tgt.x - this.pos.x), -(tgt.z - this.pos.z));
        // 조준 오차는 시간이 지나며 줄어든다
        const d = this.pos.distanceTo(p.pos);
        const floorErr = DIFF.aim.floor + d * DIFF.aim.floorPerM;
        this.aimErr += (floorErr - this.aimErr) * (1 - Math.exp(-dt * DIFF.aim.settle));
        if (this.seeing && this.shotCool <= 0 && Math.abs(angDiff(this.aimYaw, faceYaw)) < 0.2) {
          const B = DIFF.burst;
          if (this.burstLeft <= 0) { this.burstLeft = B.min + Math.floor(r() * B.extra); }
          this.fire(now);
          this.burstLeft--;
          this.shotCool = this.burstLeft > 0 ? B.gap + r() * B.gapSpread : B.pause + r() * B.pauseSpread;
          if (this.hitPlayer) { this.hitPlayer = false; this.burstLeft = 0; this.shotCool = DIFF.assess.base + r() * DIFF.assess.spread; }
        }
        // 가끔 옆걸음
        if (this.seeing && r() < dt * 0.5) this.strafe = (r() - 0.5) * 2;
        if (this.strafe) { const s = this.strafe; this.vel.x += Math.cos(this.yaw) * s * dt * 4; this.vel.z += -Math.sin(this.yaw) * s * dt * 4; this.strafe *= Math.exp(-dt * 2); if (Math.abs(this.strafe) < 0.05) this.strafe = 0; }
        if (!this.seeing && lostFor > 1.0 + r() * 0.5) {
          this.state = 'investigate'; this.timer = 0.2 + r() * 0.5; this.path = null;
          this.searchFrom = this.lastKnown ? this.lastKnown.clone() : null; this.searchN = 0; this.searchSince = now;
        }
        // 제압당하면 조준이 흐트러진다
        if (this.suppFelt > 0.3) this.aimErr = Math.max(this.aimErr, DIFF.aim.suppBase + this.suppFelt * DIFF.aim.suppK);
        break;
      }
      case 'startled': {
        // 맞고 놀라 멈칫: 걷던 발을 멈추고 몸을 조금 낮추며 총성이 난 쪽으로 몸을 돌린다. 쏘지 않는다. 시간이 다 되면 맞았을 때처럼 응사하거나 엄폐로 간다
        raise = 0.2; wantCrouch = 0.3;
        const tgt = this.lastKnown || p.pos;
        faceYaw = Math.atan2(-(tgt.x - this.pos.x), -(tgt.z - this.pos.z));
        this.timer -= dt;
        if (this.timer <= 0) this.hitReact(now);
        break;
      }
      case 'tocover': {
        raise = 0.8;
        if (this.path) { moveTarget = true; wantSpeed = 3.6; }
        else { this.state = 'cover'; this.timer = 1.0 + r() * 2.2; }
        break;
      }
      case 'cover': {
        raise = 0.7; wantCrouch = 1;
        this.timer -= dt;
        const tgt = this.lastKnown || p.pos;
        faceYaw = Math.atan2(-(tgt.x - this.pos.x), -(tgt.z - this.pos.z));
        if (this.timer <= 0) {
          // 일어나서 다시 교전하거나, 다른 길로 돌아 들어간다
          if (this.role === 'flank' || r() < 0.35) { this.state = 'investigate'; this.timer = 0.2; this.path = null; this.role = r() < 0.5 ? 'flank' : this.role; }
          else { this.state = 'engage'; this.lastSeen = now; }
        }
        break;
      }
    }

    // 제압당하면 서 있는 동안 몸을 낮춘다(달려서 엄폐로 가는 동안은 빼고)
    if (!moveTarget && !this.dormant) wantCrouch = Math.max(wantCrouch, Math.min(1, (this.suppFelt - 0.25) * 2.2));
    // 경로 따라 이동
    if (moveTarget && this.path) {
      const n = this.path[this.pathI];
      const dx = n.x - this.pos.x, dz = n.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.45) { this.pathI++; if (this.pathI >= this.path.length) { this.path = null; if (this.state === 'patrol') { this.timer = 2 + r() * 4; this.lookYaw = this.yaw; } } }
      else {
        const s = wantSpeed;
        this.vel.x += (dx / d * s - this.vel.x) * (1 - Math.exp(-dt * 6));
        this.vel.z += (dz / d * s - this.vel.z) * (1 - Math.exp(-dt * 6));
        if (faceYaw === null) faceYaw = Math.atan2(-dx, -dz);
      }
    } else if (this.state !== 'march') {
      this.vel.x *= Math.exp(-dt * 8); this.vel.z *= Math.exp(-dt * 8);
    }
    // 다른 봇, 플레이어와 겹치지 않게
    for (const o of g.bots) if (o !== this && o.alive) { const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d = Math.hypot(dx, dz); if (d < 0.7 && d > 1e-3) { this.pos.x += dx / d * (0.7 - d) * 0.5; this.pos.z += dz / d * (0.7 - d) * 0.5; } }
    { const dx = this.pos.x - p.pos.x, dz = this.pos.z - p.pos.z, d = Math.hypot(dx, dz); if (d < 0.65 && d > 1e-3) { this.pos.x += dx / d * (0.65 - d); this.pos.z += dz / d * (0.65 - d); } }

    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    L.collide(this.pos, 0.28, this.pos.y, 1.7);
    const gh = L.groundHeight(this.pos.x, this.pos.z, this.pos.y, 0.15, 0.42);
    if (gh > -0.4) this.pos.y += (gh - this.pos.y) * Math.min(1, dt * 16);
    // 걸음은 실제로 움직인 속도를 쓴다(벽이나 방벽에 막혀 서 있는데 발만 원래 속도로 앞으로 디뎌 다리가 벌어지고 주저앉았다, A/B 72)
    { const k = 1 - Math.exp(-dt * 12), ax = (this.pos.x - px0) / Math.max(dt, 1e-3), az = (this.pos.z - pz0) / Math.max(dt, 1e-3); this.avel.x += (Math.max(-6, Math.min(6, ax)) - this.avel.x) * k; this.avel.z += (Math.max(-6, Math.min(6, az)) - this.avel.z) * k; }
    this.speed = Math.hypot(this.avel.x, this.avel.z);
    // 걸음 위상 (보폭에 맞춤) 과 발소리
    const stride = 0.7 + Math.min(1, this.speed / 3.5) * 0.45;
    this.walkPhase += this.speed / stride * Math.PI * dt;

    // 몸 회전: 사람처럼 약간의 지연
    if (faceYaw !== null) {
      const turn = 4.5 * dt;
      const dy = angDiff(faceYaw, this.yaw);
      this.yaw += Math.max(-turn, Math.min(turn, dy * Math.min(1, dt * 7)));
    }
    // 조준 방향
    const tgt = (this.state === 'engage' || this.state === 'cover') && this.lastKnown ? this.lastKnown : this.dormant === 'aim' ? p.pos : null;
    let aimY = this.yaw, aimP = -0.1;
    if (tgt) {
      const e = this.eye; const tp = V(p.pos.x, p.pos.y + 1.2 - p.crouch * 0.35, p.pos.z);
      const d = (this.seeing ? tp : V(tgt.x, tgt.y + 1.2, tgt.z)).sub(e);
      aimY = Math.atan2(-d.x, -d.z); aimP = Math.atan2(d.y, Math.hypot(d.x, d.z));
    }
    const ak = 1 - Math.exp(-dt * 9);
    this.aimYaw += angDiff(aimY, this.aimYaw) * ak; this.aimPitch += (aimP - this.aimPitch) * ak;
    this.aimRaise += (raise - this.aimRaise) * (1 - Math.exp(-dt * 5));
    this.crouch += (wantCrouch - this.crouch) * (1 - Math.exp(-dt * 5));
    this.springs(dt);
    this.gait(dt);
    this.pose(now, dt);
    this.render();
  }

  fire(now) {
    const g = this.g, p = g.player, r = this.rng;
    const m = this.muzzleWorld();
    const target = V(p.pos.x, p.pos.y + 1.15 - p.crouch * 0.3, p.pos.z).add(V((r() - 0.5) * 0.2, (r() - 0.5) * 0.3, (r() - 0.5) * 0.2));
    const dir = target.clone().sub(m).normalize();
    const moving = Math.hypot(p.vel.x, p.vel.z);
    const A = DIFF.aim, err = this.aimErr * (1 + moving * A.moving + (p.crouch > 0.5 ? A.crouch : 0)) * (this.state === 'cover' ? A.cover : 1);
    const right = new THREE.Vector3().crossVectors(dir, UP).normalize(); const up2 = new THREE.Vector3().crossVectors(right, dir);
    dir.addScaledVector(right, r.gauss() * err).addScaledVector(up2, r.gauss() * err * 0.8).normalize();
    g.botShot(this, m, dir);
  }
}

// 쓰러짐의 몸통 틀: u 골반→가슴, s 왼어깨→오른어깨(u에 수직), f = u × s(몸 앞)
function ragFrame(P) {
  const u = P[1].clone().sub(P[0]).normalize(), s = P[6].clone().sub(P[3]); s.addScaledVector(u, -s.dot(u)).normalize();
  return { u, s, f: new THREE.Vector3().crossVectors(u, s) };
}
// 낮춰 든 자세(2026-12-07 봇의 정면 실루엣 묶음). 몸통이 보는 방향을 기준으로 둔다(yaw: 왼쪽 +, pitch: 아래 −, rad).
//  개머리는 오른 어깨 관절에서 오른쪽 sx·아래 sy(+2 cm)·앞 sz(m)에 두고 총 방향으로 6 cm 더 낸다. 받침손은 덮개 위 개머리에서 fs(m)까지, 받침팔 팔꿈치는 elOut만큼 바깥으로 굽는다.
//  이 값에서는 받침손이 왼어깨에서 팔 길이의 96%보다 멀어, pose가 총을 어깨 쪽으로 봇마다 약 1~11 cm 당긴다(몸 비율 H = 1에서 셈, 검사 (봇팔1)). 받침손은 덮개의 가장 뒤(0.44 m)를 쥔다.
//  봇마다 CARRY_V × vary(yaw)·pvary(pitch)만큼 다르다. 값은 봇 넷 모두 검사 (봇총2)(5 m 8방향)를 넘는 조합 가운데 3 m 16방향에서 몸 밖에 보이는 총이 고른 것을 훑어서 골랐다
//  (out/dev/carry/sweep3.mjs, PROGRESS.md 2026-12-07 14:44). 몸통 정면 가까이(0.05 rad) 두면 앞에서는 잘 보이지만 뒤에서 총구가 몸 옆으로 나오지 않아 '무기 없이 선 사람'으로 읽혔다(A/B 169).
//  그 전에는 시선(aimYaw)에서 왼쪽으로 봇마다 0.25~1.0 rad를 돌려, 정면에 가까운 시점에서 총이 카메라 쪽으로 줄어 어두운 몸 위의 가는 선이 되었다(A/B 168 홀 장면)
const CARRY = { yaw: 0.75, vary: 0.12, pitch: -0.75, pvary: 0.08, sx: 0.14, sy: 0.1, sz: 0.2, fs: 0.62, elOut: 0.3 };
const CARRY_V = [-1, -0.33, 1, 0.33];
// 봇 소총의 개머리 끝(총 메시 좌표). 든 자세의 어깨 점이고 쓰러질 때 물리 막대의 한 끝이다
const GUN_BUTT = new THREE.Vector3(0, 0.04, 0.26);
const RAD = [0.13, 0.14, 0.11, 0.08, 0.055, 0.05, 0.08, 0.055, 0.05, 0.09, 0.065, 0.06, 0.09, 0.065, 0.06];
function hinge(P) {
  const fr = ragFrame(P);
  for (const [a, b, c, mn, mx] of [[9, 10, 11, 0.015, 9], [12, 13, 14, 0.015, 9], [3, 4, 5, -9, 0.08], [6, 7, 8, -9, 0.08]]) {
    const ax = P[c].clone().sub(P[a]); const l = ax.length(); if (l < 1e-4) continue; ax.divideScalar(l);
    const v = P[b].clone().sub(P[a]); const perp = v.addScaledVector(ax, -v.dot(ax));
    const fd = perp.dot(fr.f);
    if (fd < mn) P[b].addScaledVector(fr.f, mn - fd); else if (fd > mx) P[b].addScaledVector(fr.f, mx - fd);
  }
}

export function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
