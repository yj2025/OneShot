// 소총의 기계식 조준기: 뒤 구멍 가늠자(고리) + 가늠쇠 (조준경 빼기와 가늠자 묶음, 2026-11-25)
// 설정에서 4배 조준경을 빼면 레일에 이것을 단다(weapons.js setOptic). 사용자가 붙인 영상 장면은 렌즈 몇 cm 앞의 두꺼운 고리 가늠자가
// 크게 흐리고, 그 구멍 가운데에 가늠쇠가 또렷한 그림이다. 흐림은 따로 그리지 않는다: 렌즈 앞 흐림(post.js)이 5 cm 앞의 고리는
// 배경 위로 번지게 크게(nearField), 0.55 m 앞의 가늠쇠는 거의 흐리지 않게 만든다.
// 뒤 가늠자는 드럼식 가늠자의 두꺼운 고리(테두리에 미끄럼 막는 톱니)를 닮은 고스트 링이다. 구멍(지름 11.6 mm)과 고리(지름 19.6 mm)는
// 실제(구멍 2~5 mm)보다 크다. 가슴 카메라의 화각(세로 85°)이 영상보다 넓어, 실제 크기로는 고리가 화면 높이의 10%도 안 돼 읽히지 않는다
import * as THREE from 'three';
import { markEdges } from './materials.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// 총 좌표(원점 = 권총손잡이 윗부분, -z가 총구 방향, m). 레일 윗면 y 0.120, 총열 축 y 0.072, 핸드가드 윗면 y 0.107
export const IRON = {
  axisY: 0.141,     // 가늠자 구멍 중심 높이: 총열 축 위 69 mm (AR 계열 66 mm)
  rearZ: 0.046,     // 가늠자 고리 면(레일 뒤끝 가까이)
  holeR: 0.0058,    // 구멍 반지름
  ringR: 0.0098,    // 고리 바깥 반지름(톱니 밑동)
  frontZ: -0.500,   // 가늠쇠(핸드가드 앞쪽 윗면의 짧은 레일)
  relief: 0.053,    // 눈(카메라) → 가늠자 고리 가운데. 실제 뺨 받침에서는 8~10 cm지만, 영상처럼 고리가 화면을 크게 두르게 가까이 둔다(고리 뒷면 5.0 cm)
  zero: 25,         // 영점 거리(m)
  boreY: 0.072,
};
// 가늠쇠 끝: 조준선(눈 → 구멍 중심 → 가늠쇠 끝)이 영점 거리에서 총열 축과 만나도록 구멍 중심보다 조금(1.5 mm) 낮다
IRON.postY = IRON.axisY - (IRON.axisY - IRON.boreY) * (IRON.rearZ - IRON.frontZ) / IRON.zero;

const V = (x, y, z) => new THREE.Vector3(x, y, z);
function rb(sx, sy, sz, r = Math.min(sx, sy, sz) * 0.22) { const g = new RoundedBoxGeometry(sx, sy, sz, 2, r); markEdges(g, r); return g; }
function add(group, geo, mat, pos, rot) { const m = new THREE.Mesh(geo, mat); m.position.set(...pos); if (rot) m.rotation.set(...rot); group.add(m); return m; }
function cyl(r, len, axis, seg = 16) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
  markEdges(g, 0, axis === 'x' ? 0 : axis === 'z' ? 2 : 1); return g;
}
// x-y 면의 윤곽을 z 방향으로 두께 d만큼 밀어 낸다(모서리는 둥글게, 윤곽 크기는 그대로). 닳은 모서리(markEdges)는 형상이 원점에
// 가운데가 맞아야 해서, 형상을 가운데로 옮기고 그만큼 메시를 옮긴다
function plate(group, mat, shape, d, z, bevel = 0.0006) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: d - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 40 });
  g.computeBoundingBox(); const c = g.boundingBox.getCenter(V(0, 0, 0));
  g.translate(-c.x, -c.y, -c.z); markEdges(g, bevel);
  return add(group, g, mat, [c.x, c.y, z]);
}

export function buildIronSights(M) {
  const I = IRON, g = new THREE.Group(); g.name = 'iron';
  const alu = M.scopeBody || M.steel, stl = M.steel;
  // ① 뒤 가늠자(알루미늄, 무광 검정 아노다이징): 레일에 무는 받침, 가로 볼트, 줄기 위의 두꺼운 고리(테두리 톱니 36개), 양옆 보호 날개
  add(g, rb(0.026, 0.009, 0.030, 0.0016), alu, [0, 0.1245, I.rearZ + 0.002]);
  add(g, cyl(0.0042, 0.004, 'x', 18), alu, [0.0150, 0.1240, I.rearZ + 0.004]);         // 볼트 손잡이(오른쪽)
  add(g, cyl(0.0036, 0.003, 'x', 6), stl, [-0.0145, 0.1240, I.rearZ + 0.004]);         // 너트(왼쪽, 육각)
  const ring = new THREE.Shape(), sw = 0.0046, y0 = 0.1282;
  const a0 = -Math.PI / 2 + Math.asin(sw / I.ringR), a1 = Math.PI * 1.5 - Math.asin(sw / I.ringR), N = 220;
  ring.moveTo(-sw, y0); ring.lineTo(sw, y0);
  for (let i = 0; i <= N; i++) {
    const a = a0 + (a1 - a0) * i / N, r = I.ringR + 0.00045 * Math.max(0, Math.cos(a * 36)) ** 0.6;
    ring.lineTo(Math.cos(a) * r, I.axisY + Math.sin(a) * r);
  }
  ring.lineTo(-sw, y0);
  const hole = new THREE.Path(); hole.absarc(0, I.axisY, I.holeR, 0, Math.PI * 2, true); ring.holes.push(hole);
  plate(g, alu, ring, 0.0062, I.rearZ);
  for (const s of [-1, 1]) {
    const w = new THREE.Shape(), xi = s * 0.0112, xo = s * 0.0150, top = I.axisY + 0.0085;
    w.moveTo(xo, y0); w.lineTo(xi, y0); w.lineTo(xi, top - 0.002);
    w.quadraticCurveTo(xi, top, xi + s * 0.0016, top); w.lineTo(xo - s * 0.0010, top - 0.0004);
    w.quadraticCurveTo(xo, top - 0.0008, xo, top - 0.0026); w.lineTo(xo, y0);
    plate(g, alu, w, 0.0090, I.rearZ + 0.0010);
  }
  // ② 가늠쇠(인산염 강철): 핸드가드 앞쪽 윗면의 짧은 레일, 고정 받침, 양옆 보호 귀, 가운데 네모 기둥
  add(g, rb(0.021, 0.006, 0.075, 0.0012), alu, [0, 0.1100, I.frontZ + 0.004]);
  for (let i = 0; i < 4; i++) add(g, rb(0.021, 0.0035, 0.0075, 0.0007), alu, [0, 0.1142, I.frontZ + 0.034 - i * 0.0185]);
  add(g, rb(0.025, 0.009, 0.026, 0.0015), stl, [0, 0.1180, I.frontZ]);
  add(g, cyl(0.0034, 0.0035, 'x', 6), stl, [0.0140, 0.1176, I.frontZ]);
  const ex = 0.0125, ix = 0.0062, et = I.postY + 0.0068, eb = 0.1222, ib = 0.1268;
  const ears = new THREE.Shape();
  ears.moveTo(-ex, eb); ears.lineTo(ex, eb); ears.lineTo(ex, et - 0.004);
  ears.quadraticCurveTo(ex - 0.0002, et, ex - 0.0030, et); ears.lineTo(ix + 0.0012, et - 0.0003);
  ears.quadraticCurveTo(ix, et - 0.0006, ix, et - 0.0022); ears.lineTo(ix, ib + 0.0024);
  ears.quadraticCurveTo(ix, ib, ix - 0.0024, ib); ears.lineTo(-ix + 0.0024, ib);
  ears.quadraticCurveTo(-ix, ib, -ix, ib + 0.0024); ears.lineTo(-ix, et - 0.0022);
  ears.quadraticCurveTo(-ix, et - 0.0006, -ix - 0.0012, et - 0.0003); ears.lineTo(-ex + 0.0030, et);
  ears.quadraticCurveTo(-ex + 0.0002, et, -ex, et - 0.004); ears.lineTo(-ex, eb);
  plate(g, stl, ears, 0.0100, I.frontZ, 0.0007);
  add(g, cyl(0.0032, 0.0024, 'y', 20), stl, [0, ib + 0.0012, I.frontZ]);              // 기둥 받침(높이 조절 멈춤쇠)
  const pb = ib + 0.0024, postH = I.postY - pb;
  add(g, rb(0.0024, postH, 0.0030, 0.0003), stl, [0, pb + postH / 2, I.frontZ]);
  // 조준선의 세 점(총 좌표): 가늠쇠 끝, 가늠자 구멍 중심, 그 연장선 위의 눈
  const rear = V(0, I.axisY, I.rearZ), post = V(0, I.postY, I.frontZ);
  const eye = rear.clone().addScaledVector(rear.clone().sub(post).normalize(), I.relief);
  return { group: g, rear, post, eye };
}
