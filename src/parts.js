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
  const x = c.getContext('2d');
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
