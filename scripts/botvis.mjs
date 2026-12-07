// 낮춘 총이 몸 윤곽 밖에서 보이는가를 재는 도구(검사 (봇총2), 2026-12-07 봇의 정면 실루엣 묶음).
// 봇 하나를 서 있는 낮춘 자세로 두고, 가슴 높이(1.35 m) 카메라를 5 m 거리에서 둘레 8방향(45°마다, 0 = 봇 정면)에 둔다.
// 소총 위 점마다 카메라에서 그 점까지의 선이 몸 캡슐(발과 소총을 뺀 11개, bots.js render와 같은 치수)을 지나면 '가림', 점 뒤로 몸을 지나면 '몸 위', 둘 다 아니면 '배경 앞'이다.
// 방향마다 배경 앞 소총의 화면 길이 ÷ 봇의 화면 키(bg)와 몸 위(over), 가림(hid)을 낸다. 빌드가 달라도 같은 식으로 재도록 관절(J)과 총 메시의 앞뒤 끝만 읽는다.
// 받침팔(왼 위팔과 팔뚝)도 같은 식으로 재어(arm, 팔 자기 캡슐은 뺀다) 함께 적는다. 기준에는 넣지 않았다.
// measure는 페이지 안에서 돈다(page.evaluate(measure, 봇 번호)).
export const VIEW_NAMES = ['정면', '앞왼', '왼', '뒤왼', '뒤', '뒤오', '오른', '앞오'];
// 기준(2026-12-07, 고치기 전에 정함): 봇마다 세 시각의 평균으로 앞왼·앞오·왼·오른 각각 0.2 이상, 정면·앞왼·앞오의 평균 0.2 이상.
//  근거: 정면에서 '두 손으로 소총을 비스듬히 낮춰 든 사람'으로 읽힌 61e3d63 빌드가 봇 넷 모두 앞왼 0.43~0.45, 앞오 0.33~0.37, 옆 0.30~0.33, 앞 세 방향 평균 0.26~0.35였다.
//  뒤쪽 세 방향은 넣지 않는다(실제 낮춤 자세에서도 총이 몸에 가린다)
export const VIS_MIN = 0.2;
export function visSummary(samples) {
  const avg = (k, f) => samples.reduce((s, x) => s + x.views[k][f], 0) / samples.length;
  const v = VIEW_NAMES.map((n, k) => ({ n, bg: avg(k, 'bg'), over: avg(k, 'over'), arm: avg(k, 'arm') }));
  const front = (v[0].bg + v[1].bg + v[7].bg) / 3, worst = Math.min(v[1].bg, v[7].bg, v[2].bg, v[6].bg);
  return { v, front, worst, ok: front >= VIS_MIN && worst >= VIS_MIN, glen: samples[0]?.glen };
}
export const VIS_POS = '4.76,17.2';   // 마당의 트인 자리(봇 장면 24와 같은 자리)
// 인자: 봇 번호, 또는 { only: 봇 번호, cams: [[x, y, z], …], dist, n }(cams: 8방향 대신 주어진 카메라 자리에서 잰다. dist·n: 둘레 카메라의 거리(기본 5 m)와 방향 수(기본 8))
export function measure(arg) {
  const only = arg && typeof arg === 'object' ? arg.only : arg, cams = arg && typeof arg === 'object' ? arg.cams : null;
  const g = window.__bc.game(), out = [];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const nrm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); }, lerp = (a, b, t) => add(a, mul(sub(b, a), t));
  // 선분 p1-q1과 p2-q2의 가장 짧은 거리와 두 번째 선분 위 자리 t
  const segSeg = (p1, q1, p2, q2) => {
    const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
    const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
    let s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
    let t = Math.min(1, Math.max(0, (b * s + f) / Math.max(e, 1e-9)));
    s = Math.min(1, Math.max(0, (b * t - c) / Math.max(a, 1e-9)));
    return [Math.hypot(...sub(add(p1, mul(d1, s)), add(p2, mul(d2, t)))), t];
  };
  for (const b of g.bots) {
    if (!b.alive || b.off || (only != null && g.bots.indexOf(b) !== only)) continue;
    const J = b.J.map((v) => [v.x, v.y, v.z]);
    // 몸 캡슐(bots.js render와 같은 치수, 소총 제외)
    const up = nrm(sub(J[1], J[0])), mid = lerp(J[0], J[1], 0.5), hu = nrm(sub(J[2], J[1]));
    const caps = [[add(J[0], mul(up, 0.02)), 0.135, mid, 0.14], [mid, 0.14, add(J[1], mul(up, -0.07)), 0.15], [lerp(J[1], J[2], 0.35), 0.065, add(J[2], mul(hu, 0.02)), 0.125],
      [J[3], 0.06, J[4], 0.05], [J[4], 0.048, J[5], 0.042], [J[6], 0.06, J[7], 0.05], [J[7], 0.048, J[8], 0.042],
      [J[9], 0.085, J[10], 0.065], [J[10], 0.06, J[11], 0.05], [J[12], 0.085, J[13], 0.065], [J[13], 0.06, J[14], 0.05]];
    // 총 메시의 앞뒤 끝(총 좌표 z의 최소·최대, 높이 0.03)
    b.gun.updateMatrixWorld(true);
    let zmin = 1e9, zmax = -1e9;
    for (const m of b.gun.children) { if (!m.geometry) continue; m.geometry.computeBoundingBox(); const bb = m.geometry.boundingBox; zmin = Math.min(zmin, m.position.z + bb.min.z); zmax = Math.max(zmax, m.position.z + bb.max.z); }
    const V = b.gun.position.constructor, w = (z) => { const v = new V(0, 0.03, z).applyMatrix4(b.gun.matrixWorld); return [v.x, v.y, v.z]; };
    const G0 = w(zmax), G1 = w(zmin), glen = Math.hypot(...sub(G1, G0));
    const fwdB = nrm([...(() => { const f = cross(sub(J[1], J[0]), sub(J[6], J[3])); return [f[0], 0, f[2]]; })()]);
    const yawB = Math.atan2(fwdB[0], fwdB[2]);
    const ground = Math.min(J[11][1], J[14][1]) - 0.08, top = J[2][1] + 0.16, ctr = [J[1][0], 0, J[1][2]];
    const views = [];
    const R = (arg && arg.dist) || 5, NV = cams ? cams.length : (arg && arg.n) || 8;
    for (let k = 0; k < NV; k++) {
      const ang = yawB + k * 2 * Math.PI / NV;   // 0 = 봇 정면(카메라가 봇 앞에서 봇을 본다), 2 = 봇 왼쪽, 4 = 뒤, 6 = 오른쪽
      const C = cams ? cams[k] : [ctr[0] + Math.sin(ang) * R, ground + 0.08 + 1.35, ctr[2] + Math.cos(ang) * R];
      const fz = nrm(sub([ctr[0], ground + 1.1, ctr[2]], C)), rx = nrm(cross(fz, [0, 1, 0])), uy = cross(rx, fz);
      const proj = (p) => { const d = sub(p, C), z = dot(d, fz); return [dot(d, rx) / z, dot(d, uy) / z]; };
      const H = Math.abs(proj([ctr[0], top, ctr[2]])[1] - proj([ctr[0], ground, ctr[2]])[1]);
      let bg = 0, over = 0, hid = 0, tip = 0;
      const N = 40;
      for (let i = 0; i < N; i++) {
        const P = lerp(G0, G1, (i + 0.5) / N), pa = proj(lerp(G0, G1, i / N)), pb = proj(lerp(G0, G1, (i + 1) / N));
        const L = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
        const dir = nrm(sub(P, C)), dist = Math.hypot(...sub(P, C));
        let front = false, behind = false;
        for (const [a, ra, bq, rb] of caps) {
          const [d1, t1] = segSeg(C, add(C, mul(dir, dist - 0.03)), a, bq); if (d1 < ra + (rb - ra) * t1) front = true;
          const [d2, t2] = segSeg(add(C, mul(dir, dist + 0.03)), add(C, mul(dir, dist + 6)), a, bq); if (d2 < ra + (rb - ra) * t2) behind = true;
        }
        if (front) hid += L; else if (behind) over += L; else { bg += L; if (i >= 0.7 * N) tip += L; }
      }
      // 받침팔: 왼 위팔(3)과 팔뚝(4)의 축 위 점. 팔 자기 캡슐은 가림에서 뺀다
      let arm = 0;
      for (const [a0, a1] of [[J[3], J[4]], [J[4], J[5]]]) for (let i = 0; i < 12; i++) {
        const P = lerp(a0, a1, (i + 0.5) / 12), pa = proj(lerp(a0, a1, i / 12)), pb = proj(lerp(a0, a1, (i + 1) / 12));
        const dir = nrm(sub(P, C)), dist = Math.hypot(...sub(P, C));
        let hit = false;
        caps.forEach(([a, ra, bq, rb], ci) => { if (ci === 3 || ci === 4) return; const [d, t] = segSeg(C, add(C, mul(dir, dist + 6)), a, bq); if (d < ra + (rb - ra) * t) hit = true; });
        if (!hit) arm += Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
      }
      views.push({ k, bg: bg / H, over: over / H, hid: hid / H, arm: arm / H, tip: tip / H });
    }
    out.push({ i: g.bots.indexOf(b), glen, views });
  }
  return out;
}

