// 사격 연습장(2026-12-05 사용자 지시 '연습모드용으로 사격 훈련장'): 마당 남쪽 사격선에서 건물 쪽으로 쏘는 표적 일곱 개.
//  종이 표적(구멍이 남는다), 매단 철판(맞으면 흔들리고 울린다), 넘어지는 철판(넘어갔다가 3초 뒤 스스로 선다).
//  연습 모드에서만 보이고, 그 동안만 표적 받침의 충돌 상자를 레벨에 더한다(대전의 레벨은 그대로다)
import * as THREE from 'three';
import { bcMaterial } from './materials.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// 사격선(플레이어가 서는 자리)과 표적의 자리(x, z). 거리는 사격선에서 잰 값이다
export const LINE = { x: 0, z: 23.5, yaw: 0 };
const PLAN = [
  { kind: 'paper', x: -3.0, z: 16.5, d: 7 },
  { kind: 'steel', x: 2.4, z: 15.0, d: 9 },
  { kind: 'popper', x: -0.6, z: 13.0, d: 11 },
  { kind: 'paper', x: 0.6, z: 11.5, d: 12 },
  { kind: 'popper', x: 4.2, z: 9.8, d: 14 },
  { kind: 'steel', x: -2.8, z: 8.0, d: 16 },
  { kind: 'paper', x: 2.8, z: 5.5, d: 18 },
];

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
// 사람 윗몸 윤곽(머리, 어깨, 몸통)과 점수 구역 선. 실제 표적 회사의 도안이 아니라 흔한 모양을 새로 그렸다
function drawSilhouette(x, w, h, seed) {
  let a = seed * 9301 + 49297; const r = () => ((a = (a * 9301 + 49297) % 233280) / 233280);
  x.fillStyle = '#d9d2c0'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 400; i++) { const v = 180 + Math.floor(r() * 50); x.fillStyle = `rgba(${v},${v - 6},${v - 20},0.15)`; x.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3); }
  x.fillStyle = '#4a4a46';
  x.beginPath(); x.ellipse(w / 2, h * 0.17, w * 0.13, h * 0.1, 0, 0, 7); x.fill();
  x.beginPath(); x.moveTo(w * 0.42, h * 0.25); x.lineTo(w * 0.58, h * 0.25); x.lineTo(w * 0.6, h * 0.3);
  x.quadraticCurveTo(w * 0.92, h * 0.33, w * 0.95, h * 0.45); x.lineTo(w * 0.97, h * 0.98); x.lineTo(w * 0.03, h * 0.98); x.lineTo(w * 0.05, h * 0.45);
  x.quadraticCurveTo(w * 0.08, h * 0.33, w * 0.4, h * 0.3); x.closePath(); x.fill();
  x.strokeStyle = 'rgba(220,215,200,0.6)'; x.lineWidth = 2;
  x.beginPath(); x.ellipse(w / 2, h * 0.56, w * 0.17, h * 0.15, 0, 0, 7); x.stroke();
  x.beginPath(); x.ellipse(w / 2, h * 0.56, w * 0.3, h * 0.27, 0, 0, 7); x.stroke();
  x.beginPath(); x.ellipse(w / 2, h * 0.16, w * 0.06, h * 0.045, 0, 0, 7); x.stroke();
  // 접힌 자국과 빗물 얼룩
  x.strokeStyle = 'rgba(120,110,90,0.25)'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, h * 0.5 + r() * 8); x.lineTo(w, h * 0.5 + r() * 8); x.stroke();
  for (let i = 0; i < 3; i++) { x.fillStyle = 'rgba(120,100,70,0.12)'; x.beginPath(); x.ellipse(r() * w, r() * h * 0.3, 6 + r() * 10, 12 + r() * 20, 0, 0, 7); x.fill(); }
}
// 철판 겉칠(흰 칠이 벗겨져 녹이 비친다). 맞은 자리에는 납이 튄 회색 별 모양이 남는다
function drawPlate(x, w, h, seed) {
  let a = seed * 9301 + 49297; const r = () => ((a = (a * 9301 + 49297) % 233280) / 233280);
  x.fillStyle = '#cfcbc2'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(${90 + r() * 40},${60 + r() * 20},40,${0.15 + r() * 0.3})`; x.beginPath(); x.arc(r() * w, r() * h, 1 + r() * 5, 0, 7); x.fill(); }
  for (let i = 0; i < 25; i++) splat(x, r() * w, r() * h, 0.35, r);
}
function splat(x, cx, cy, alpha, r) {
  x.fillStyle = `rgba(95,95,92,${alpha})`;
  x.beginPath(); x.arc(cx, cy, 2 + r() * 2, 0, 7); x.fill();
  x.strokeStyle = `rgba(110,110,105,${alpha * 0.8})`; x.lineWidth = 1;
  for (let i = 0; i < 9; i++) { const an = r() * 6.28, l = 4 + r() * 9; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(an) * l, cy + Math.sin(an) * l); x.stroke(); }
}

export class Range {
  constructor(game) {
    this.g = game; this.level = game.level;
    this.group = new THREE.Group(); this.group.name = 'range'; this.group.visible = false;
    game.scene.add(this.group);
    let seed = 1; const rr = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.rr = rr;
    const phys = { envMapIntensity: 1, specularIntensity: 0.5 };
    this.mat = {
      wood: bcMaterial({ map: this.level.mats?.plywood?.map || null, color: 0x9a8466, roughness: 0.85, ...phys }, { grime: 0.6, physical: true }),
      steel: bcMaterial({ color: 0x3a3936, roughness: 0.6, metalness: 0.6, ...phys }, { grime: 0.5, physical: true }),
      card: bcMaterial({ color: 0x8b7451, roughness: 0.95, ...phys }, { grime: 0.4, physical: true }),
      paint: bcMaterial({ color: 0xffffff, roughness: 0.8, ...phys }, { grime: 0.3, physical: true }),
    };
    this.targets = [];
    this.boxes = [];
    PLAN.forEach((p, i) => this.build(p, i));
    this.buildLine();
    this.active = false;
  }
  // 받침이 다른 물건과 겹치지 않고 사격선에서 보이는 자리(x를 조금씩 옮겨 찾는다)
  spot(p) {
    const L = this.level, eye = V(LINE.x, 1.5, LINE.z);
    for (const dx of [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
      const x = p.x + dx, z = p.z, y = L.groundHeight(x, z, 1.0, 0.1, 0.3);
      let free = true;
      for (const b of L.boxes) if (b.max[1] > y + 0.05 && b.min[1] < y + 1.8 && x > b.min[0] - 0.6 && x < b.max[0] + 0.6 && z > b.min[2] - 0.4 && z < b.max[2] + 0.4) { free = false; break; }
      if (free && L.lineClear(eye, V(x, y + 1.1, z))) return { x, y, z };
    }
    return { x: p.x, y: L.groundHeight(p.x, p.z, 1.0, 0.1, 0.3), z: p.z };
  }
  box(x0, y0, z0, x1, y1, z1, mat) { this.boxes.push({ min: [x0, y0, z0], max: [x1, y1, z1], mat, range: true }); }
  mesh(geo, mat, parent, pos, rot) { const m = new THREE.Mesh(geo, mat); m.position.set(...pos); if (rot) m.rotation.set(...rot); parent.add(m); return m; }
  build(p, i) {
    const s = this.spot(p), rr = this.rr, M = this.mat;
    const root = new THREE.Group(); root.position.set(s.x, s.y, s.z); root.rotation.y = (rr() - 0.5) * 0.12; this.group.add(root);
    const t = { id: i, kind: p.kind, d: p.d, root, hits: 0, holes: 0, angle: 0, vel: 0, down: 0, downT: 0, state: 'up' };
    if (p.kind === 'paper') {
      // 각목 두 개를 땅에 박은 받침 + 골판지 판 + 종이 표적(가로 46, 세로 76 cm, 가운데 높이 1.25 m)
      for (const sx of [-0.26, 0.26]) this.mesh(new THREE.BoxGeometry(0.038, 1.7, 0.038), M.wood, root, [sx, 0.85, -0.01], [0, 0, (rr() - 0.5) * 0.03]);
      this.mesh(new THREE.BoxGeometry(0.6, 0.038, 0.038), M.wood, root, [0, 0.82, -0.01]);
      this.mesh(new THREE.BoxGeometry(0.5, 0.8, 0.008), M.card, root, [0, 1.25, 0.014]);
      const tex = canvasTex(128, 212, (x, w, h) => drawSilhouette(x, w, h, i + 3));
      const pm = bcMaterial({ map: tex, roughness: 0.9, envMapIntensity: 1, specularIntensity: 0.3 }, { grime: 0.15, physical: true });
      t.face = this.mesh(new THREE.PlaneGeometry(0.46, 0.76), pm, root, [0, 1.25, 0.0185]);
      t.tex = tex; t.hit = [t.face];
      this.box(s.x - 0.3, s.y, s.z - 0.05, s.x + 0.3, s.y + 1.7, s.z + 0.05, 'wood');
    } else if (p.kind === 'steel') {
      // 쇠파이프 틀(높이 1.45 m, 폭 1 m)에 사슬 두 줄로 매단 둥근 철판(지름 25 cm, 두께 1 cm)
      for (const sx of [-0.5, 0.5]) this.mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.45, 10), M.steel, root, [sx, 0.725, 0]);
      this.mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.04, 10), M.steel, root, [0, 1.45, 0], [0, 0, Math.PI / 2]);
      for (const sx of [-0.5, 0.5]) this.mesh(new THREE.BoxGeometry(0.06, 0.02, 0.5), M.steel, root, [sx, 0.01, 0]);
      const piv = new THREE.Group(); piv.position.set(0, 1.45, 0); root.add(piv);
      for (const sx of [-0.06, 0.06]) this.mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.38, 5), M.steel, piv, [sx, -0.19, 0]);
      const tex = canvasTex(128, 128, (x, w, h) => drawPlate(x, w, h, i + 11));
      const pm = bcMaterial({ map: tex, roughness: 0.7, envMapIntensity: 1, specularIntensity: 0.5 }, { grime: 0.2, physical: true });
      const disc = new THREE.CylinderGeometry(0.125, 0.125, 0.012, 28); disc.rotateX(Math.PI / 2);
      t.face = this.mesh(disc, pm, piv, [0, -0.5, 0]);
      t.piv = piv; t.tex = tex; t.hit = [t.face];
      this.box(s.x - 0.54, s.y, s.z - 0.25, s.x - 0.46, s.y + 1.48, s.z + 0.25, 'metal');
      this.box(s.x + 0.46, s.y, s.z - 0.25, s.x + 0.54, s.y + 1.48, s.z + 0.25, 'metal');
    } else {
      // 넘어지는 철판: 바닥 받침(철판과 경첩)에 선 철판(머리 원 + 아래로 넓어지는 몸통, 높이 0.9 m). 맞으면 뒤로 넘어가고 3초 뒤 받침의 용수철이 세운다
      this.mesh(new THREE.BoxGeometry(0.42, 0.03, 0.5), M.steel, root, [0, 0.015, -0.1]);
      this.mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 8), M.steel, root, [0, 0.05, 0], [0, 0, Math.PI / 2]);
      const piv = new THREE.Group(); piv.position.set(0, 0.05, 0); root.add(piv);
      const tex = canvasTex(64, 192, (x, w, h) => drawPlate(x, w, h, i + 17));
      const pm = bcMaterial({ map: tex, roughness: 0.7, envMapIntensity: 1, specularIntensity: 0.5 }, { grime: 0.2, physical: true });
      const sh = new THREE.Shape();
      sh.moveTo(-0.15, 0); sh.lineTo(0.15, 0); sh.lineTo(0.09, 0.62); sh.lineTo(0.05, 0.66); sh.absarc(0, 0.76, 0.11, -0.3, Math.PI + 0.3, false); sh.lineTo(-0.09, 0.62); sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false, curveSegments: 16 });
      geo.translate(0, 0, -0.006);
      const uv = geo.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) / 0.3 + 0.5, uv.getY(k) / 0.88);
      t.face = this.mesh(geo, pm, piv, [0, 0, 0]);
      t.piv = piv; t.tex = tex; t.hit = [t.face];
      this.box(s.x - 0.21, s.y, s.z - 0.35, s.x + 0.21, s.y + 0.06, s.z + 0.15, 'metal');
    }
    // 거리 표지(사격선 쪽 땅에 박은 말뚝 판)
    const sign = canvasTex(64, 40, (x, w, h) => { x.fillStyle = '#d8d4c8'; x.fillRect(0, 0, w, h); x.fillStyle = '#2b2a28'; x.font = 'bold 28px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(p.d), w / 2, h / 2 + 1); });
    const sm = bcMaterial({ map: sign, roughness: 0.85, envMapIntensity: 1, specularIntensity: 0.3 }, { grime: 0.5, physical: true });
    this.mesh(new THREE.BoxGeometry(0.03, 0.5, 0.03), M.wood, root, [0.38, 0.25, 0.35]);
    this.mesh(new THREE.PlaneGeometry(0.2, 0.125), sm, root, [0.38, 0.46, 0.367], [-0.2, 0, 0]);
    t.pos = V(s.x, s.y, s.z);
    this.targets.push(t);
  }
  // 사격선: 땅에 눕힌 각목 줄과 옆의 접이식 탁자(탄창 둘)
  buildLine() {
    const M = this.mat, L = this.level, z = LINE.z - 0.9;
    for (let i = -3; i <= 3; i++) { const x = i * 1.25, y = L.groundHeight(x, z, 1.0, 0.1, 0.3); this.mesh(new THREE.BoxGeometry(1.22, 0.06, 0.09), M.wood, this.group, [x, y + 0.03, z], [0, (this.rr() - 0.5) * 0.04, 0]); }
    const tx = -3.2, tz = LINE.z - 0.2, ty = L.groundHeight(tx, tz, 1.0, 0.1, 0.3);
    const tbl = new THREE.Group(); tbl.position.set(tx, ty, tz); tbl.rotation.y = 0.06; this.group.add(tbl);
    this.mesh(new THREE.BoxGeometry(1.2, 0.03, 0.6), M.wood, tbl, [0, 0.74, 0]);
    for (const [lx, lz] of [[-0.55, -0.25], [0.55, -0.25], [-0.55, 0.25], [0.55, 0.25]]) this.mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.73, 8), M.steel, tbl, [lx, 0.365, lz]);
    for (const [mx, mz, ry] of [[-0.2, 0.05, 0.3], [0.05, -0.08, -0.2]]) this.mesh(new THREE.BoxGeometry(0.03, 0.025, 0.2), M.steel, tbl, [mx, 0.768, mz], [0, ry, Math.PI / 2 * 0.02]);
    this.box(tx - 0.64, ty, tz - 0.34, tx + 0.64, ty + 0.77, tz + 0.34, 'wood');
  }
  setActive(on) {
    if (on === this.active) return;
    this.active = on; this.group.visible = on;
    const B = this.level.boxes;
    if (on) B.push(...this.boxes); else for (let i = B.length - 1; i >= 0; i--) if (B[i].range) B.splice(i, 1);
    if (on) for (const t of this.targets) this.resetTarget(t);
  }
  resetTarget(t) {
    t.angle = 0; t.vel = 0; t.state = 'up'; t.downT = 0; t.down = 0;
    if (t.piv) t.piv.rotation.x = 0;
  }
  // 탄길과 표적의 교차(가장 가까운 것). 넘어진 철판은 맞지 않는다
  hitTest(start, dir, maxD) {
    if (!this.active) return null;
    this.ray = this.ray || new THREE.Raycaster();
    this.ray.set(start, dir); this.ray.far = maxD;
    const list = [];
    for (const t of this.targets) if (!(t.kind === 'popper' && t.state !== 'up')) list.push(...t.hit);
    this.group.updateMatrixWorld(true);
    const h = this.ray.intersectObjects(list, false)[0];
    if (!h) return null;
    const t = this.targets.find((x) => x.hit.includes(h.object));
    const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : dir.clone().negate();
    return { target: t, dist: h.distance, point: h.point, normal: n, uv: h.uv };
  }
  // 맞음: 종이는 구멍, 철판은 흔들림(각속도 충격), 넘어지는 철판은 넘어감. 철판에는 납이 튄 자국을 그린다
  hit(h) {
    const t = h.target; t.hits++;
    if (t.kind === 'paper') {
      const c = t.tex.image, x = c.getContext('2d'), u = (h.uv?.x ?? 0.5) * c.width, v = (1 - (h.uv?.y ?? 0.5)) * c.height;
      x.fillStyle = 'rgba(205,195,170,0.9)'; x.beginPath(); x.arc(u, v, 2.6, 0, 7); x.fill();
      x.fillStyle = '#111'; x.beginPath(); x.arc(u, v, 1.5, 0, 7); x.fill();
      t.tex.needsUpdate = true; t.holes++;
      return 'paper';
    }
    if (h.uv) { const c = t.tex.image, x = c.getContext('2d'); splat(x, h.uv.x * c.width, (1 - h.uv.y) * c.height, 0.8, this.rr); t.tex.needsUpdate = true; }
    if (t.kind === 'steel') { t.vel += 2.2 + this.rr() * 0.8; return 'steel'; }   // 아래쪽이 사격선 반대(−z)로 밀린다
    if (t.state === 'up') { t.state = 'falling'; t.vel = -(3 + this.rr()); t.downT = 0; }
    return 'popper';
  }
  update(dt) {
    if (!this.active) return;
    for (const t of this.targets) {
      if (t.kind === 'steel') {
        // 진자(사슬 0.38 m + 판 반지름): 고유 진동수 약 5 rad/s, 감쇠는 사슬 마찰
        const acc = -24 * Math.sin(t.angle) - 0.9 * t.vel;
        t.vel += acc * dt; t.angle += t.vel * dt;
        t.piv.rotation.x = t.angle;
      } else if (t.kind === 'popper') {
        if (t.state === 'falling') {
          t.vel -= 14 * dt; t.angle += t.vel * dt;
          if (t.angle <= -1.42) { t.angle = -1.42; t.state = 'down'; t.downT = 0; this.g.sound?.play('impact_metal', { pos: t.pos, listener: this.g.listener?.(), gain: 0.35, zone: 'outdoor' }); }
        } else if (t.state === 'down') {
          t.downT += dt; if (t.downT > 3) { t.state = 'rising'; t.vel = 0; }
        } else if (t.state === 'rising') {
          t.angle = Math.min(0, t.angle + dt * 2.4);
          if (t.angle >= 0) { t.angle = 0; t.state = 'up'; this.g.sound?.play('tink_metal', { pos: t.pos, listener: this.g.listener?.(), gain: 0.4, zone: 'outdoor' }); }
        }
        t.down = t.state === 'up' ? 0 : 1;
        t.piv.rotation.x = t.angle;
      }
    }
  }
  info() {
    return { line: [LINE.x, LINE.z], targets: this.targets.map((t) => {
      const c = t.face.getWorldPosition(new THREE.Vector3());
      if (t.kind === 'popper') c.copy(t.root.localToWorld(V(0, 0.5, 0)));
      return { id: t.id, kind: t.kind, d: t.d, pos: [t.pos.x, t.pos.y, t.pos.z], aim: [c.x, c.y, c.z], hits: t.hits, holes: t.holes, angle: t.angle, down: t.down };
    }) };
  }
}
