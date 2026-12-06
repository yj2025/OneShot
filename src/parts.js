// 총의 부품을 짓는 작은 도구(weapons.js의 권총·C5 카빈, rifles.js의 R47·H17이 함께 쓴다)
import * as THREE from 'three';
import { markEdges } from './materials.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const _rbCache = new Map();
export function rbox(sx, sy, sz) {
  const k = `${sx},${sy},${sz}`;
  if (!_rbCache.has(k)) { const r = Math.min(sx, sy, sz) * 0.22; _rbCache.set(k, markEdges(new RoundedBoxGeometry(sx, sy, sz, 2, r), r)); }
  return _rbCache.get(k);
}
export function part(group, mat, size, pos, rot = [0, 0, 0]) {
  const m = new THREE.Mesh(rbox(...size), mat);
  m.position.set(...pos); m.rotation.set(...rot);
  group.add(m); return m;
}
export function cylPart(group, mat, r, len, pos, axis = 'z', seg = 12, r2) {
  const g = new THREE.CylinderGeometry(r2 ?? r, r, len, seg);
  if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2);
  markEdges(g, 0, axis === 'x' ? 0 : axis === 'z' ? 2 : 1);
  const m = new THREE.Mesh(g, mat); m.position.set(...pos); group.add(m); return m;
}
// 밑면에 탄창 자리(구멍)를 낸 상자(2026-12-06 사용자 지시 '탄창 제거하면 사진처럼 빈공간 있어야지'). 전에는 리시버(권총은 손잡이)가 속이 찬 상자라
//  탄창을 빼면 매끈한 밑면만 남았다. 축에 나란한 상자 하나를 바깥 옆면이 이어지게 조각으로 짓는다: 양 옆벽(전체 높이·길이), 그 사이의 윗판(구멍 천장 위),
//  구멍 앞뒤의 아래판. hole: { hx: 구멍 폭의 절반, z0, z1: 구멍의 앞뒤 끝(상자와 같은 좌표), depth: 밑면에서 천장까지(상자 높이와 같으면 뚫린 고리) }
//  구멍 안은 pocketLiner로 어둡게 덧댄다(상자마다 하지 않고, 위아래로 이어진 구멍 전체에 한 번)
export function pocketBox(group, mat, size, pos, hole) {
  const [sx, sy, sz] = size, [px, py, pz] = pos, { hx, z0, z1, depth } = hole;
  const y0 = py - sy / 2, zA = pz - sz / 2, zB = pz + sz / 2, wall = sx / 2 - hx;
  for (const s of [-1, 1]) part(group, mat, [wall, sy, sz], [px + s * (hx + wall / 2), py, pz]);
  if (sy - depth > 0.001) part(group, mat, [2 * hx, sy - depth, sz], [px, y0 + depth + (sy - depth) / 2, pz]);
  if (z0 - zA > 0.001) part(group, mat, [2 * hx, depth, z0 - zA], [px, y0 + depth / 2, (zA + z0) / 2]);
  if (zB - z1 > 0.001) part(group, mat, [2 * hx, depth, zB - z1], [px, y0 + depth / 2, (z1 + zB) / 2]);
}
// 탄창 자리 안쪽의 어두운 덧판: 천장과 네 벽에 1 mm 판을 0.2 mm 안쪽에 댄다. 밝은 재질 그대로면 빛이 구멍 안까지 고르게 들어
//  얕은 회색 상자 안으로 읽힌다(실제 탄창 자리는 안쪽이 그늘져 검다). 입구 둘레 rim은 덧대지 않아 칠한 모서리가 남는다
export function pocketLiner(group, liner, x, hx, z0, z1, yb, yt, rim = 0.002) {
  const t = 0.001, e = 0.0002, h = yt - yb - rim, yc = yb + rim + h / 2, L = z1 - z0, zc = (z0 + z1) / 2;
  part(group, liner, [2 * hx - 2 * e, t, L - 2 * e], [x, yt - t / 2 - e, zc]);
  for (const s of [-1, 1]) part(group, liner, [t, h, L - 2 * e], [x + s * (hx - t / 2 - e), yc, zc]);
  for (const z of [z0 + t / 2 + e, z1 - t / 2 - e]) part(group, liner, [2 * hx - 2 * e, h, t], [x, yc, z]);
}
// 옆에서 본 윤곽(총 좌표의 [z, y] 점들, 구멍은 holes)을 x 방향 두께 w로 밀어낸 부품. 모서리는 bevel만큼 둥글다(개머리판, 덮개, 탄창)
export function profilePart(group, mat, pts, w, x = 0, bevel = 0.003, holes = []) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const b = Math.min(bevel, w * 0.3);
  const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 8 });
  g.rotateY(-Math.PI / 2); g.translate(x + (w - 2 * b) / 2, 0, 0);
  markEdges(g, b);
  const m = new THREE.Mesh(g, mat); group.add(m); return m;
}
// 칠한 금속·폴리머 표면(긁힘, 얼룩, 손때). scratch: 긁힘 색, stain: 둥근 얼룩 색. 기본값은 C5 카빈·권총의 검은 칠이다
// 렌즈 앞의 고운 결(materials.js uMicro, 2026-12-06): [요철 높이 µm, 반사율 얼룩, 거칠기 얼룩, 결의 배율(클수록 잘다)]
//  폴리머(성형 결)가 가장 거칠고, 인산염 강철은 잘고 얼룩이 많고, 아노다이징 알루미늄(조준경, 레일)은 매끈하다
// 셋째 값(거칠기 얼룩)은 A/B 156에서 조준경과 총몸의 광택이 '고르게 매끈한 유광 띠'로 읽혀 0.08~0.12에서 0.2~0.3으로 올렸다(2 cm 크기 얼룩, 거칠기 ±0.06~0.09)
export const MICRO = { polymer: [120, 0.25, 0.2, 1.0], steel: [50, 0.3, 0.2, 1.4], anodized: [25, 0.12, 0.3, 1.8], wood: [40, 0.1, 0.05, 0.7] };
export function wearTexture(base, seed, { scratch = 'rgba(170,170,160,0.3)', stain = 'rgba(200,195,180,0.10)' } = {}) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  // 소프트웨어 캔버스(fabric.js와 같은 이유): GPU 캔버스는 불러오는 동안 GPU가 레벨 셰이더를 컴파일하면 그것을 기다려 총 짓기 한 단계가 2초 넘게 멈췄다(검사 (로2), 2026-12-06)
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = base; x.fillRect(0, 0, S, S);
  let a = seed * 9301 + 49297; const r = () => ((a = (a * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 2600; i++) { const v = Math.floor(r() * 40); x.fillStyle = `rgba(${v},${v},${v},0.05)`; x.fillRect(r() * S, r() * S, 2 + r() * 6, 2 + r() * 6); }
  x.strokeStyle = scratch; x.lineWidth = 0.7;
  for (let i = 0; i < 90; i++) { const px = r() * S, py = r() * S, l = 3 + r() * 20, an = r() * 6.28; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(an) * l, py + Math.sin(an) * l); x.stroke(); }
  x.fillStyle = stain;
  for (let i = 0; i < 40; i++) { x.beginPath(); x.arc(r() * S, r() * S, 4 + r() * 14, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(3, 3);
  return t;
}
