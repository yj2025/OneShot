// 봇 판단 검사(3단계 ①): 봇의 시야, 엄폐, 제압 반응, 우회가 '보이는 형상'과 맞는지 잰다.
// 기준은 탄이 쓰는 보이는 삼각형의 BVH(level.trace)다. 봇이 무엇으로 판단하든(상자든 BVH든) 이 기준으로 맞았는지만 본다.
// 테스트 진입 경로(?test=1)의 __bc.ai(name, opts)로만 불린다. scripts/check.mjs의 (t)(u)(v)(w)가 쓴다.
import * as THREE from 'three';
import { FL } from './level.js';
import { areaOf } from './layout.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// 보이는 형상으로 a에서 b가 트였는가
function vis(L, a, b) {
  const d = V(b.x - a.x, b.y - a.y, b.z - a.z), l = d.length();
  if (l < 1e-3) return true;
  d.divideScalar(l);
  return !L.trace.ray(a, d, l - 0.04);
}
// 사람 몸의 점(발 자리 p, 앉은 정도 c). 옆 방향은 보는 사람 쪽에 수직
function bodyPts(p, c, from) {
  const s = V(-(p.z - from.z), 0, p.x - from.x); if (s.lengthSq() < 1e-6) s.set(1, 0, 0); s.normalize().multiplyScalar(0.2);
  const y = p.y;
  return [V(p.x, y + 1.62 - 0.5 * c, p.z), V(p.x, y + 1.25 - 0.4 * c, p.z), V(p.x, y + 0.95 - 0.3 * c, p.z),
    V(p.x + s.x, y + 1.38 - 0.45 * c, p.z + s.z), V(p.x - s.x, y + 1.38 - 0.45 * c, p.z - s.z)];
}
function seenPts(L, eye, p, c) { const P = bodyPts(p, c, eye); return P.map((q) => vis(L, eye, q)); }
// 사람이 설 수 있는 자리인가(움직임 상자에 걸리지 않고 땅이 있다)
function standY(L, x, z) {
  if (L.insideBuilding(x, z)) return FL;
  const h = L.groundHeight(x, z, 1.0, 0.1, 0.3);
  return h > -0.4 ? h : null;
}
function free(L, x, y, z) { const q = V(x, y, z); L.collide(q, 0.3, y, 1.7); return Math.hypot(q.x - x, q.z - z) < 0.01; }
function rnd(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296); }
function spots(L, seed = 7) {
  const r = rnd(seed), out = [];
  for (const n of L.nodes) {
    out.push(V(n.x, n.y, n.z));
    for (let k = 0; k < 3; k++) {
      const x = n.x + (r() - 0.5) * 3.5, z = n.z + (r() - 0.5) * 3.5, y = standY(L, x, z);
      if (y === null || Math.abs(y - n.y) > 0.5 || !free(L, x, y, z)) continue;
      out.push(V(x, y, z));
    }
  }
  return out;
}

export const AIAUDIT = {
  // 진단: 자리 격자의 연결. from에서 닿는 자리 수와 각 점의 닿음
  grid(g, { from = [0, 24], to = [[8, -2.6], [-15.5, 2.6], [-6, -11.4], [0, 16], [-20, -14]] } = {}) {
    const L = g.level, a = L.nearestSpot(from[0], from[1], 0), seen = new Set([a.i]), Q = [a];
    while (Q.length) { const p = Q.pop(); for (const [q] of L.spotLinks(p)) if (!seen.has(q.i)) { seen.add(q.i); Q.push(q); } }
    return { spots: L.spots.length, reached: seen.size, to: to.map(([x, z]) => { const s = L.nearestSpot(x, z, standY(L, x, z) ?? 0); return s ? [x, z, +s.y.toFixed(2), seen.has(s.i)] : [x, z, null]; }) };
  },
  // (u) 시야: 봇이 '보인다/안 보인다'고 판단한 것이 보이는 형상과 맞는가
  //  거짓 봄: 봇은 보인다는데 몸의 다섯 점이 모두 가렸다(가린 물체 너머로 쏜다)
  //  못 봄: 봇은 안 보인다는데 머리와 가슴이 모두 트였다(선반 빈틈 너머의 사람을 못 본다)
  sight(g, { maxD = 40 } = {}) {
    const L = g.level, b = g.bots[0], S = spots(L), N = L.nodes;
    let pairs = 0, falseSee = 0, blind = 0; const exF = [], exB = [];
    for (const n of N) {
      const eye = V(n.x, n.y + 1.62, n.z);
      for (const p of S) {
        const d = Math.hypot(p.x - n.x, p.z - n.z); if (d < 3 || d > maxD) continue;
        for (const c of [0, 1]) {
          pairs++;
          const says = b.bodyVisible(eye, p, c, 1.37 - 0.45 * c);
          const s = seenPts(L, eye, p, c);
          if (says && !s.some(Boolean)) { falseSee++; if (exF.length < 6) exF.push([n.x, n.z, +p.x.toFixed(1), +p.z.toFixed(1), c]); }
          if (!says && s[0] && s[1]) { blind++; if (exB.length < 6) exB.push([n.x, n.z, +p.x.toFixed(1), +p.z.toFixed(1), c]); }
        }
      }
    }
    return { pairs, falseSee, blind, falseSeeRate: falseSee / pairs, blindRate: blind / pairs, exFalseSee: exF, exBlind: exB };
  },

  // (t) 엄폐: 드러난 봇이 고른 엄폐 자리가 위협(플레이어)에게서 앉은 몸을 실제로 가리는가.
  //  나쁜 엄폐: 고른 자리에서 앉은 몸의 다섯 점 가운데 하나라도 보인다. 놓침: 10 m 안에 가리는 자리가 있는데 찾지 못했다
  cover(g, { max = 160 } = {}) {
    const L = g.level, b = g.bots[0], p = g.player, N = L.nodes;
    const save = { pp: p.pos.clone(), bp: b.pos.clone(), st: b.state, path: b.path, alive: b.alive };
    const sc = [];
    for (const a of N) for (const t of N) {
      const d = Math.hypot(a.x - t.x, a.z - t.z); if (d < 6 || d > 25) continue;
      const te = V(t.x, t.y + 1.55, t.z);
      if (!seenPts(L, te, a, 0)[1]) continue;   // 위협에게 가슴이 드러난 봇만
      sc.push([a, t]);
    }
    const step = Math.max(1, Math.floor(sc.length / max));
    let n = 0, chosen = 0, bad = 0, none = 0, missed = 0; const exBad = [], exMiss = [];
    for (let k = 0; k < sc.length; k += step) {
      const [a, t] = sc[k]; n++;
      const te = V(t.x, t.y + 1.55, t.z);
      p.pos.set(t.x, t.y, t.z); b.pos.set(a.x, a.y, a.z); b.alive = true; b.state = 'engage'; b.path = null; b.coverPt = null; b.coverNode = null;
      const ok = b.seekCover(g.time);
      const c = b.coverPt || b.coverNode;
      if (ok && c) {
        chosen++;
        if (seenPts(L, te, V(c.x, c.y, c.z), 1).some(Boolean)) { bad++; if (exBad.length < 6) exBad.push([a.x, a.z, t.x, t.z, +c.x.toFixed(1), +c.z.toFixed(1)]); }
      } else {
        none++;
        // 10 m 안에 가리는 자리가 있었나(0.75 m 격자)
        let exists = false;
        for (let x = -10; x <= 10 && !exists; x += 0.75) for (let z = -10; z <= 10 && !exists; z += 0.75) {
          if (x * x + z * z > 100) continue;
          const X = a.x + x, Z = a.z + z, Y = standY(L, X, Z);
          if (Y === null || Math.abs(Y - a.y) > 0.5 || !free(L, X, Y, Z)) continue;
          if (Math.hypot(X - t.x, Z - t.z) < 4) continue;
          if (!seenPts(L, te, V(X, Y, Z), 1).some(Boolean)) exists = true;
        }
        if (exists) { missed++; if (exMiss.length < 6) exMiss.push([a.x, a.z, t.x, t.z]); }
      }
    }
    p.pos.copy(save.pp); b.pos.copy(save.bp); b.state = save.st; b.path = save.path; b.alive = save.alive;
    return { scenarios: n, chosen, bad, none, missed, badRate: chosen ? bad / chosen : 0, missRate: n ? missed / n : 0, exBad, exMiss };
  },

  // (v) 제압: 수동 시계에서 봇 0을 교전시키고, 플레이어 탄을 봇 머리 옆(miss m)으로 지나가게 쏜다(notifyBots, 게임과 같은 길).
  //  wall이면 봇 쪽으로 쏘되 탄이 봇 앞의 벽에서 멈춘다. 반응: 앉음(0.6 넘게), 엄폐로 감, 또는 플레이어에게서 가려짐
  suppress(g, { miss = 0.7, shots = 4, wall = false, i = 0 } = {}) {
    const L = g.level, b = g.bots[i], p = g.player;
    const keep = () => { p.hp = 100; p.alive = true; };
    let f = 0;
    for (; f < (wall ? 0 : 150) && b.state !== 'engage'; f++) { keep(); g.tick(1 / 60); }
    const engaged = b.state === 'engage';
    for (let i = 0; i < 30; i++) { keep(); g.tick(1 / 60); }
    const sup0 = b.suppressed;
    const eye = V(p.pos.x, p.pos.y + 1.4, p.pos.z);
    let stopped = 0, reacted = false, rt = null;
    const t0 = g.time;
    const look = () => {
      keep(); g.tick(1 / 60);
      if (reacted) return;
      const hidden = !seenPts(L, V(p.pos.x, p.pos.y + 1.55, p.pos.z), b.pos, b.crouch).some(Boolean);
      if (b.crouch > 0.6 || b.state === 'tocover' || b.state === 'cover' || hidden) { reacted = true; rt = g.time - t0; }
    };
    // 반응 시간은 첫 탄부터 잰다
    for (let k = 0; k < shots; k++) {
      const h = b.headPos, side = V(-(h.z - eye.z), 0, h.x - eye.x).normalize();
      const aim = wall ? h : h.clone().addScaledVector(side, (k % 2 ? -1 : 1) * miss).add(V(0, 0.15, 0));
      const dir = aim.clone().sub(eye).normalize();
      const hit = L.bulletRay(eye, dir, 150), maxD = hit ? hit.dist : 150;
      if (maxD < eye.distanceTo(h) - 0.5) stopped++;
      g.notifyBots(p.pos, eye, dir, maxD, g.time);
      for (let i = 0; i < 8; i++) look();
    }
    for (let i = 0; i < 90 && !reacted; i++) look();
    return { engaged, suppressedChanged: b.suppressed !== sup0, reacted, rt, state: b.state, crouch: +b.crouch.toFixed(2), stopped, shots };
  },

  // (w) 우회: 측면 역할의 봇이 짠 길이 정면 길보다 덜 드러나는가(보이는 형상으로, 위협 6 m 안은 빼고 0.5 m마다 가슴이 보이는 길이의 비율).
  //  정면 길이 20% 넘게 드러나고, 가장 덜 드러나는 길(기준)이 정면보다 30% 넘게 덜 드러나는 시나리오, 곧 '돌아갈 길이 있는' 시나리오에서 잰다
  flank(g, { threats = null } = {}) {
    const L = g.level, b = g.bots[2], p = g.player, N = L.nodes;
    const save = { pp: p.pos.clone(), bp: b.pos.clone(), role: b.role, path: b.path };
    const T = threats || [[0, 16], [8, -2.6], [-7.5, 0.8], [0.5, -2.4], [-2, -9.6], [8, -9.5], [-13, 3.0], [14, 3.5]].concat(N.filter((n, k) => k % 3 === 1).map((n) => [n.x, n.z]));
    const starts = [[-15.5, 2.6], [8, -2.6], [-6, -11.4], [6.2, -12.3], [-20, -14], [10, -18], [16, 20], [-20, 22]];
    const exposure = (path, t) => {
      const te = V(t.x, t.y + 1.55, t.z); let tot = 0, ex = 0;
      for (let i = 1; i < path.length; i++) {
        const A = path[i - 1], B = path[i], l = Math.hypot(B.x - A.x, B.z - A.z), n = Math.max(1, Math.ceil(l / 0.5));
        for (let k = 0; k < n; k++) {
          const u = (k + 0.5) / n, x = A.x + (B.x - A.x) * u, z = A.z + (B.z - A.z) * u, y = A.y + (B.y - A.y) * u;
          if (Math.hypot(x - t.x, z - t.z) < 6) continue;
          tot += l / n; if (seenPts(L, te, V(x, y, z), 0)[1]) ex += l / n;
        }
      }
      return tot > 0 ? ex / tot : 0;
    };
    const rows = [], ms = [];
    for (const [tx, tz] of T) {
      const ty = standY(L, tx, tz) ?? 0; const t = V(tx, ty, tz);
      for (const [sx, sz] of starts) {
        if (Math.hypot(sx - tx, sz - tz) < 10) continue;
        p.pos.copy(t); b.pos.set(sx, standY(L, sx, sz) ?? 0, sz);
        b.path = null; if (!b.planTo(t, false)) continue; const direct = b.path.slice();
        b.path = null; const t0 = performance.now(); if (!b.planTo(t, true)) continue; ms.push(performance.now() - t0); const fl = b.path.slice();
        const ed = exposure(direct, t), ef = exposure(fl, t);
        // 가장 덜 드러나는 길(기준): 자리 격자 전체에서 드러난 1 m를 200 m로 치는 길. 이것도 정면보다 30% 넘게 덜 드러나지 않으면 '돌아갈 길이 없는' 시나리오다
        const te = V(t.x, t.y + 1.55, t.z), A = L.nearestSpot(b.pos.x, b.pos.z, b.pos.y), Bs = L.nearestSpot(t.x, t.z, t.y);
        const ref = A && Bs && L.spotPath(A, Bs, (s) => (Math.hypot(s.x - t.x, s.z - t.z) >= 6 && vis(L, te, V(s.x, s.y + 1.25, s.z)) ? 200 : 0), 1e6);
        const eb = ref ? exposure(ref, t) : ed;
        rows.push({ t: [tx, tz], s: [sx, sz], direct: +ed.toFixed(2), flank: +ef.toFixed(2), best: +eb.toFixed(2) });
      }
    }
    p.pos.copy(save.pp); b.pos.copy(save.bp); b.path = save.path;
    const open = rows.filter((r) => r.direct > 0.2);
    const better = open.filter((r) => r.flank <= r.direct * 0.7).length;
    const alt = open.filter((r) => r.best <= r.direct * 0.7), altBetter = alt.filter((r) => r.flank <= r.direct * 0.7).length;
    const mean = (k) => rows.reduce((s, r) => s + r[k], 0) / Math.max(1, rows.length);
    return { rows: rows.length, open: open.length, better, betterRate: open.length ? better / open.length : 1, alt: alt.length, altBetter, altRate: alt.length ? altBetter / alt.length : 1, worse: rows.filter((r) => r.flank > r.direct + 0.1).length, meanDirect: +mean('direct').toFixed(3), meanFlank: +mean('flank').toFixed(3), planMs: +(ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length)).toFixed(1), planMsMax: +Math.max(0, ...ms).toFixed(1), worst: alt.filter((r) => r.flank > r.direct * 0.7).slice(0, 6) };
  },
  // (y) 배치 변주(3단계 ②): 판을 rounds번 다시 시작하며 플레이어 출발 자리, 봇 자리, 순찰 점, 역할을 읽는다.
  // 공정: 봇 자리와 순찰 점이 출발 지점의 눈(서 있는 키)에서 몸이 모두 가렸는가, 15 m 넘게 떨어졌는가, 자리 격자로 출발 지점과 이어졌는가, 봇끼리 5 m 넘게 떨어졌는가.
  // 첫 접촉: 플레이어가 출발 자리에 가만히 서 있을 때 contact초 안에 봇이 플레이어를 보거나 쏘는가. 움직임: sim초 동안 봇마다 걸은 거리
  layout(g, { rounds = 8, contact = 8, sim = 25 } = {}) {
    const L = g.level, out = [];
    const r2 = (v) => Math.round(v);
    for (let k = 0; k < rounds; k++) {
      g.reset(); g.phase = 'playing';
      const p = g.player, eye = V(p.pos.x, p.pos.y + 1.6, p.pos.z);
      const sp = L.nearestSpot(p.pos.x, p.pos.z, p.pos.y);
      const reach = (x, y, z) => { const t = L.nearestSpot(x, z, y); return !!(sp && t && (t === sp || L.spotPath(sp, t, () => 0, 1e6))); };
      const bots = g.bots.map((b) => {
        const pos = b.pos.clone(), seen = seenPts(L, eye, pos, 0).some(Boolean);
        const patrol = (b.patrolNodes || []).map(([x, z]) => { const y = standY(L, x, z) ?? pos.y; return { x, z, seen: seenPts(L, eye, V(x, y, z), 0).some(Boolean), reach: reach(x, y, z), d: Math.hypot(x - p.pos.x, z - p.pos.z) }; });
        return { x: +pos.x.toFixed(2), z: +pos.z.toFixed(2), role: b.role, area: areaOf(L, pos.x, pos.z), seen, d: +Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z).toFixed(1), reach: reach(pos.x, pos.y, pos.z), patrol };
      });
      let minSep = Infinity;
      for (let i = 0; i < bots.length; i++) for (let j = i + 1; j < bots.length; j++) minSep = Math.min(minSep, Math.hypot(bots[i].x - bots[j].x, bots[i].z - bots[j].z));
      // 가만히 선 플레이어로 시간을 흘린다
      const shots0 = g.stats.botShots, hits0 = g.stats.playerHits; let contactT = null; const walked = g.bots.map(() => 0), last = g.bots.map((b) => b.pos.clone());
      const N = Math.round(sim * 60);
      for (let f = 1; f <= N; f++) {
        p.vel?.set?.(0, 0, 0);
        g.tick(1 / 60);
        if (contactT === null && (g.bots.some((b) => b.seeing) || g.stats.botShots > shots0)) contactT = f / 60;
        if (f % 30 === 0) g.bots.forEach((b, i) => { walked[i] += Math.hypot(b.pos.x - last[i].x, b.pos.z - last[i].z); last[i].copy(b.pos); });
        if (!p.alive) break;
      }
      const roles = bots.map((b) => b.role);
      out.push({ start: [+p.pos.x.toFixed(1), +p.pos.z.toFixed(1)], bots, minSep: +minSep.toFixed(1), contactT, shots: g.stats.botShots - shots0, hits: g.stats.playerHits - hits0,
        walked: walked.map((w) => +w.toFixed(1)), flank: roles.filter((x) => x === 'flank').length, hold: roles.filter((x) => x !== 'flank').length,
        sig: [p.pos.x, p.pos.z, ...bots.flatMap((b) => [b.x, b.z])].map(r2).join(',') + '|' + roles.join(',') });
    }
    // 변주: 앞 판의 봇 자리에서 가장 가까운 것까지의 거리 평균
    const shift = [];
    for (let k = 1; k < out.length; k++) { const a = out[k - 1].bots, b = out[k].bots; shift.push(b.reduce((s, q) => s + Math.min(...a.map((o) => Math.hypot(o.x - q.x, o.z - q.z))), 0) / b.length); }
    const all = out.flatMap((o) => o.bots);
    const fair = (o) => o.bots.every((b) => !b.seen && b.d >= 15 && b.reach && b.patrol.length >= 2 && b.patrol.every((q) => !q.seen && q.reach && q.d >= 12)) && o.minSep >= 5;
    return {
      rounds: out.length,
      distinct: new Set(out.map((o) => o.sig)).size, starts: new Set(out.map((o) => o.start.join(','))).size,
      areas: new Set(all.map((b) => b.area)).size, areaList: [...new Set(all.map((b) => b.area))],
      shift: +(shift.reduce((s, v) => s + v, 0) / Math.max(1, shift.length)).toFixed(1),
      fair: out.filter(fair).length,
      seenSpawn: all.filter((b) => b.seen).length, seenPatrol: all.reduce((s, b) => s + b.patrol.filter((q) => q.seen).length, 0), unreach: all.filter((b) => !b.reach).length + all.reduce((s, b) => s + b.patrol.filter((q) => !q.reach).length, 0),
      close: all.filter((b) => b.d < 15).length, minSep: Math.min(...out.map((o) => o.minSep)),
      roleOk: out.filter((o) => o.flank >= 1 && o.hold >= 1).length,
      earlyContact: out.filter((o) => o.contactT !== null && o.contactT < contact).length, contactT: out.map((o) => o.contactT === null ? null : +o.contactT.toFixed(1)),
      stuck: out.reduce((s, o) => s + o.walked.filter((w) => w < 3).length, 0), walkedMin: Math.min(...out.flatMap((o) => o.walked)),
      sig0: out[0]?.sig, detail: out.map((o) => ({ start: o.start, bots: o.bots.map((b) => [b.x, b.z, b.role, b.area, b.seen ? 'SEEN' : '', b.patrol.filter((q) => q.seen).length]), contactT: o.contactT, walked: o.walked })),
    };
  },
  // 다가오는 봇(2026-12-03 '봇이 넷이서 한꺼번에 빨리 다가옴'): 판을 rounds번 새로 시작해, 출발 자리에 선 플레이어가 pre초 뒤 발밑에 세 발을 쏘고
  // 그 자리에 머문다(맞아도 쓰러지지 않게 체력을 채운다). respond초 넘게 계속 보인 봇은 플레이어가 한 번에 하나씩 쏘아 쓰러뜨린다(총성도 낸다. 0이면 응사하지 않는다). 봇마다 총성 뒤 처음으로 플레이어를 보거나 near m 안에 든 시각(닿음)을 적는다.
  //  bunch: 아무 win초 창 안에 닿은 봇의 최대 수. maxSee: 1.5초 안에 플레이어를 본 봇의 최대 동시 수. hits30: 총성 뒤 30초 안에 맞은 수.
  //  speed: 플레이어 쪽으로 가는(조사·수색·우회) 봇의 평균 걸음 빠르기(m/s, 움직이는 프레임만)
  approach(g, { rounds = 8, pre = 4, sim = 90, near = 8, win = 10, respond = 1.2, gap = 0.8, trace = 0 } = {}) {
    const out = [];
    for (let k = 0; k < rounds; k++) {
      g.reset(); g.phase = 'playing';
      const p = g.player;
      for (let f = 0; f < pre * 60; f++) { p.hp = 100; g.tick(1 / 60); }
      const fwd = V(-Math.sin(p.aimYaw), 0, -Math.cos(p.aimYaw));
      const from = V(p.pos.x, p.pos.y + 1.3, p.pos.z), dir = fwd.clone().multiplyScalar(0.8).add(V(0, -1, 0)).normalize();
      for (let s = 0; s < 3; s++) { g.notifyBots(from, from, dir, 1.7, g.time); for (let f = 0; f < 6; f++) { p.hp = 100; g.tick(1 / 60); } }
      const t0 = g.time, hits0 = g.stats.playerHits;
      const arrive = g.bots.map(() => null), lastSee = g.bots.map(() => -1e9);
      let maxSee = 0, hits30 = null, spd = 0, spdN = 0, nextKill = 0, clearT = null;
      const seeFor = g.bots.map(() => 0), tr = [];
      const N = Math.round(sim * 60);
      for (let f = 1; f <= N; f++) {
        p.hp = 100; g.tick(1 / 60);
        const t = g.time - t0;
        let see = 0;
        g.bots.forEach((b, i) => {
          if (!b.alive) return;
          const d = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
          if (b.seeing) lastSee[i] = t;
          if (arrive[i] === null && (b.seeing || d < near)) arrive[i] = +t.toFixed(1);
          if (t - lastSee[i] < 1.5) see++;
          seeFor[i] = b.seeing ? seeFor[i] + 1 / 60 : 0;
          // 응사: 오래 보인 봇부터 하나씩. 총성은 실제 사격처럼 봇들에게 들린다
          if (respond > 0 && seeFor[i] > respond && t >= nextKill) {
            const c = b.chest, eye = V(p.pos.x, p.pos.y + 1.3, p.pos.z), dir = c.clone().sub(eye).normalize();
            g.notifyBots(eye, eye, dir, c.distanceTo(eye), g.time);
            if (b.alive) b.damage('torso', dir, c, g.time); if (b.alive) b.damage('torso', dir, c, g.time);
            nextKill = t + gap;
          }
          if ((b.state === 'investigate' || b.state === 'search') && b.speed > 0.3) { spd += b.speed; spdN++; }
        });
        maxSee = Math.max(maxSee, see);
        if (trace && f % Math.round(trace * 60) === 0) tr.push(+t.toFixed(0) + ' ' + g.bots.map((b) => b.alive ? `${b.state}${g.squad?.has(b) ? '*' : ''}@${Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z).toFixed(0)}${b.lastKnown ? '>' + Math.hypot(b.lastKnown.x - p.pos.x, b.lastKnown.z - p.pos.z).toFixed(0) : ''}` : 'x').join(' '));
        if (clearT === null && g.bots.every((b) => !b.alive)) { clearT = +t.toFixed(1); break; }
        if (hits30 === null && t >= 30) hits30 = g.stats.playerHits - hits0;
      }
      const at = arrive.filter((a) => a !== null).sort((a, b) => a - b);
      let bunch = 0;
      for (let i = 0; i < at.length; i++) { let n = 0; for (let j = i; j < at.length && at[j] - at[i] < win; j++) n++; bunch = Math.max(bunch, n); }
      const stall = g.bots.filter((b, i) => b.alerted && b.alive && arrive[i] === null).length;
      out.push({ arrive, stall, first: at.length ? at[0] : null, reached: at.length, bunch, maxSee, hits30: hits30 ?? g.stats.playerHits - hits0, clearT, speed: spdN ? +(spd / spdN).toFixed(2) : 0,
        gaps: at.slice(1).map((a, i) => +(a - at[i]).toFixed(1)), tr, start: [+p.pos.x.toFixed(1), +p.pos.z.toFixed(1)], roles: g.bots.map((b) => b.role) });
    }
    const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
    const firsts = out.map((o) => o.first).filter((v) => v !== null);
    return {
      rounds: out.length, near, win,
      bunchMax: Math.max(...out.map((o) => o.bunch)), bunchMed: med(out.map((o) => o.bunch)), bunch3: out.filter((o) => o.bunch >= 3).length,
      seeMax: Math.max(...out.map((o) => o.maxSee)), see3: out.filter((o) => o.maxSee >= 3).length,
      firstMed: med(firsts), firstMin: firsts.length ? Math.min(...firsts) : null,
      reachedMin: Math.min(...out.map((o) => o.reached)), stall: out.reduce((s, o) => s + o.stall, 0), hits30Med: med(out.map((o) => o.hits30)),
      speedMed: med(out.map((o) => o.speed)), clearMed: med(out.map((o) => o.clearT ?? 999)), cleared: out.filter((o) => o.clearT !== null).length,
      detail: out,
    };
  },
  // 교전 표(3단계 ④): 봇 하나와 '사람 기준 플레이어'를 수동 시계로 맞붙여 승률과 시간을 잰다. 게임의 사격, 반동, 피격 시선 튐, 봇 판단을 그대로 거친다.
  // 사람 기준 플레이어(조작은 실제 입력 경로인 마우스 이동량과 왼쪽 버튼으로만 한다)
  //  - 알아챔: 봇이 화면 안(시선에서 0.8 rad)에 트여 보이거나, 봇이 쏘거나, 맞으면 알아챈다. 그 뒤 반응 시간 0.25~0.45 s(사람의 선택 반응 시간)
  //  - 조준: 0.1 s 늦게 지각한 '총구에서 가슴까지'의 각 오차를 초당 k배로 줄인다(되먹임). 최대 12 rad/s. 손떨림 0.05° 걸음
  //  - 사격: 지각한 오차가 몸통 반폭(0.18 m)의 각보다 작으면 방아쇠를 당긴다(소총 연사), 벗어나면 뗀다. 12 m 밖이면 우클릭으로 조준(소총은 4배 조준경)하고 한 발씩 끊어 쏜다
  // 상황: first(봇은 경계하지 않고 다른 쪽을 봄, 플레이어는 봇을 봄), even(둘 다 경계하고 서로 화면 안에 있지만 15~35° 옆을 겨눔), ambush(봇은 경계하며 플레이어를 봄, 플레이어는 100° 옆을 봄)
  duel(g, { dists = [7, 14, 25], modes = ['first', 'even', 'ambush'], n = 12, seed = 1, T = 10, k = 9, weapon = 'rifle', pairs: givenPairs = null, trace = false } = {}) {
    const tr = [];
    const L = g.level, p = g.player, vm = g.vm, b = g.bots[0], inp = g.input, rr = rnd(seed * 7919 + 13);
    const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rr(); return (u - 3) / Math.sqrt(0.5); };
    // 자리 쌍: 같은 높이, 서로 몸이 모두 트임, 거리 ±1 m
    const S = L.spots;
    const pairsFor = (D) => {
      const out = [];
      for (let t = 0; t < 6000 && out.length < n; t++) {
        const a = S[Math.floor(rr() * S.length)], ang = rr() * Math.PI * 2;
        const c = L.nearestSpot(a.x + Math.cos(ang) * D, a.z + Math.sin(ang) * D, a.y);
        if (!c || Math.abs(c.y - a.y) > 0.3) continue;
        const d = Math.hypot(c.x - a.x, c.z - a.z); if (Math.abs(d - D) > 1) continue;
        if (out.some((o) => Math.hypot(o[0].x - a.x, o[0].z - a.z) < 3)) continue;
        const ea = V(a.x, a.y + 1.6, a.z), ec = V(c.x, c.y + 1.6, c.z);
        if (!seenPts(L, ea, c, 0).every(Boolean) || !seenPts(L, ec, a, 0).every(Boolean)) continue;
        out.push([a, c]);
      }
      return out;
    };
    const far = [[-60, -60], [60, -60], [60, 60]];
    const res = [];
    g.noRender = true;
    for (const D of dists) {
      const P = givenPairs ? givenPairs[D] : pairsFor(D);
      for (const mode of modes) for (let i = 0; i < P.length; i++) {
        const [a, c] = P[i];
        g.reset(); g.phase = 'playing';
        if (weapon !== 'rifle') vm.setWeapon(weapon);
        const toB = Math.atan2(-(c.x - a.x), -(c.z - a.z)), toP = Math.atan2(-(a.x - c.x), -(a.z - c.z));
        const side = rr() < 0.5 ? -1 : 1;
        // 마주침은 서로 화면 안이지만 겨누고 있지는 않다(15~35° 옆)
        const off = () => (rr() < 0.5 ? -1 : 1) * (0.26 + rr() * 0.35);
        p.spawn(a.x, a.z, mode === 'ambush' ? toB + side * 1.75 : mode === 'even' ? toB + off() : toB, 0);
        g.bots.forEach((o, j) => { if (j) { o.dormant = 'idle'; o.pos.set(far[j - 1][0], 0, far[j - 1][1]); } });
        b.pos.set(c.x, c.y, c.z); b.vel?.set?.(0, 0, 0);
        const by = mode === 'first' ? toP + Math.PI + (rr() - 0.5) * 0.8 : mode === 'even' ? toP + off() : toP;
        b.yaw = b.aimYaw = b.lookYaw = by; b.dormant = null; b.alerted = mode !== 'first';
        b.state = 'patrol'; b.timer = 99; b.path = null; b.seeing = false; b.lastKnown = null; b.lastSeen = -99;
        const t0 = g.time, shots0 = g.stats.botShots, hits0 = g.stats.playerHits, fired0 = g.stats.shotsFired, ph0 = g.stats.hits;
        let shotT = null, hitT = null, notice = mode === 'ambush' ? null : 0, reactAt = mode === 'ambush' ? null : 0.25 + rr() * 0.2, seenT = null, firstHit = null;
        const buf = []; let out = 'draw', endT = T, lastShot = -9, shotsSeen = g.stats.shotsFired;
        for (let f = 0; f < T * 60; f++) {
          const t = g.time - t0;
          // 지각할 오차: 마우스가 움직이는 시선(aimYaw, aimPitch)에서 가슴까지, 그리고 총구 방향에서 가슴까지
          const m = vm.muzzleWorld, tgt = b.chest, cam = g.camera.position;
          const de = tgt.clone().sub(cam), dist = de.length();
          let ey = Math.atan2(-de.x, -de.z) - p.aimYaw; while (ey > Math.PI) ey -= 2 * Math.PI; while (ey < -Math.PI) ey += 2 * Math.PI;
          const ep = Math.atan2(de.y, Math.hypot(de.x, de.z)) - p.aimPitch;
          const dm = tgt.clone().sub(m).normalize(), gunErr = Math.acos(Math.max(-1, Math.min(1, dm.dot(vm.dirWorld))));
          buf.push([ey, ep, gunErr, dist]);
          if (notice === null) {
            const to = tgt.clone().sub(cam), fwd = V(-Math.sin(p.aimYaw), 0, -Math.cos(p.aimYaw));
            const inView = to.clone().setY(0).normalize().dot(fwd) > Math.cos(0.8) && L.lineClear(cam, tgt);
            if (inView || g.stats.botShots > shots0 || g.stats.playerHits > hits0) { notice = t; reactAt = t + 0.25 + rr() * 0.2; }
          }
          inp.lmb = false;
          if (reactAt !== null && t >= reactAt && p.alive) {
            const [py, pp, pg, pd] = buf[Math.max(0, buf.length - 1 - 6)];
            const sens = 0.0021 * g.settings.sens * (1 - vm.ads * 0.35), cap = 12 / 60;
            const sy = Math.max(-cap, Math.min(cap, py * k / 60)) + gauss() * 0.0009, sp = Math.max(-cap, Math.min(cap, pp * k / 60)) + gauss() * 0.0009;
            inp.dx = -sy / sens; inp.dy = -sp / sens;
            const tol = Math.atan(0.18 / Math.max(1, pd));
            // 총이 내려가 있으면 시선이 맞을 때 당긴다(게임에서 방아쇠를 당기면 총이 올라오고 올라온 뒤 나간다). 올라온 뒤에는 총구가 몸통에 있을 때만
            inp.rmb = pd > 12;
            inp.lmb = vm.alert < 0.85 ? Math.hypot(py, pp) < tol * 1.5 : pg < tol;
            // 12 m 밖은 한 발씩 끊어 쏜다(0.22 s 간격). 연사의 반동이 몸통 각보다 커서 사람은 끊어 쏜다
            if (g.stats.shotsFired > shotsSeen) { shotsSeen = g.stats.shotsFired; lastShot = t; }
            if (pd > 12 && (t - lastShot < 0.22 || inp.prevL)) inp.lmb = false;
            inp.prevL = inp.lmb;
          }
          if (trace && res.length === 0 && f % 6 === 0) { const q = buf[Math.max(0, buf.length - 7)]; tr.push([+t.toFixed(2), +(Math.hypot(q[0], q[1]) * 57.3).toFixed(2), +(q[2] * 57.3).toFixed(2), +(Math.atan(0.18 / Math.max(1, q[3])) * 57.3).toFixed(2), inp.lmb ? 1 : 0, +vm.alert.toFixed(2), b.state, b.seeing ? 1 : 0, L.lineClear(g.camera.position, b.chest) ? 1 : 0, g.stats.shotsFired - fired0]); }
          g.tick(1 / 60);
          if (seenT === null && b.seeing) seenT = g.time - t0;
          if (shotT === null && g.stats.shotsFired > fired0) shotT = g.time - t0;
          if (hitT === null && g.stats.hits > ph0) hitT = g.time - t0;
          if (firstHit === null && g.stats.playerHits > hits0) firstHit = g.time - t0;
          if (!b.alive) { out = 'win'; endT = g.time - t0; break; }
          if (!p.alive) { out = 'lose'; endT = g.time - t0; break; }
        }
        inp.lmb = inp.rmb = inp.prevL = false; inp.dx = inp.dy = 0;
        res.push({ D, mode, out, endT: +endT.toFixed(2), seenT: seenT === null ? null : +seenT.toFixed(2), firstHit: firstHit === null ? null : +firstHit.toFixed(2), notice: notice === null ? null : +notice.toFixed(2), shotT: shotT === null ? null : +shotT.toFixed(2), hitT: hitT === null ? null : +hitT.toFixed(2),
          botShots: g.stats.botShots - shots0, botHits: g.stats.playerHits - hits0, shots: g.stats.shotsFired - fired0, hits: g.stats.hits - ph0, hp: Math.max(0, Math.round(p.hp)),
          a: [a.x, a.y, a.z].map((v) => +v.toFixed(2)), c: [c.x, c.y, c.z].map((v) => +v.toFixed(2)), botHp: Math.round(b.hp), botState: b.state });
      }
    }
    g.noRender = false;
    g.reset(); g.phase = 'playing';
    const med = (a) => { const s = a.filter((x) => x !== null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
    const table = {};
    for (const mode of modes) for (const D of dists) {
      const r = res.filter((x) => x.mode === mode && x.D === D), lose = r.filter((x) => x.out === 'lose');
      table[mode + D] = { n: r.length, win: r.filter((x) => x.out === 'win').length, lose: lose.length, draw: r.filter((x) => x.out === 'draw').length,
        winRate: +(r.filter((x) => x.out === 'win').length / Math.max(1, r.length)).toFixed(2),
        // 봇이 처음 본 뒤 쓰러지기까지(진 판만)
        deathAfterSeen: med(lose.map((x) => x.seenT === null ? null : x.endT - x.seenT)), quickDeath: lose.filter((x) => x.seenT !== null && x.endT - x.seenT < 1.0).length,
        botAcc: +(r.reduce((s, x) => s + x.botHits, 0) / Math.max(1, r.reduce((s, x) => s + x.botShots, 0))).toFixed(2),
        acc: +(r.reduce((s, x) => s + x.hits, 0) / Math.max(1, r.reduce((s, x) => s + x.shots, 0))).toFixed(2),
        endT: med(r.map((x) => x.endT)), seenT: med(r.map((x) => x.seenT)), firstHit: med(r.map((x) => x.firstHit)) };
    }
    return { table, rows: res, trace: tr };
  },
};
