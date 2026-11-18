// 판마다 바뀌는 배치(3단계 ②): 플레이어 출발 자리, 봇 자리, 순찰 점, 역할.
// 손으로 적은 좌표 표 대신 자리 격자(level.spots, 0.75 m)와 보이는 형상(BVH) 시야로 고른다.
//  - 봇 자리와 순찰 길은 출발 지점의 눈(서 있는 키)에서 몸이 모두 가린 자리만 쓴다. 시작하자마자 먼 봇에게 보이지 않게 하려는 것이다.
//  - 출발 지점과 자리 격자로 이어지고, 길목 점과도 이어진 자리만 쓴다(봇과 자동 플레이가 길목 그래프로도 다닌다).
//  - 봇은 서로 다른 구역에 놓고, 실내(근접전 훈련장)에 두 명 이상 둔다.
// 같은 (시드, 판 번호)는 늘 같은 배치다.
import { mulberry32 } from './rng.js';

// 배치의 구역. 실내는 소리 구역과 동서, 실외는 건물 둘레의 네 쪽
export function areaOf(L, x, z) {
  if (L.insideBuilding(x, z)) return L.zoneAt(x, z) + (x < 0 ? 'W' : 'E');
  if (x < -12) return 'yardW'; if (x > 12) return 'yardE'; if (z < -16) return 'yardN';
  return z > 12 ? 'yardS' : 'yardFront';
}

// 출발 자리 후보: 앞마당 남쪽 가장자리의 세 곳. 건물 가운데를 바라본다
const STARTS = [[0, 24.5], [-15.5, 25], [15.5, 25]];
const AIM = [0, -8];
const COST = { paths: 0, attempts: 0, spawnTries: 0 };   // 판 하나를 만드는 데 든 일(살펴보기용)
const SPAWN_MIN = 18, PATROL_MIN = 14, SEP = 6;

// 사람 몸(서 있음)의 다섯 점이 눈에서 모두 가렸는가
function hidden(L, eye, s) { return L.bodyHidden(eye, s, 0); }

// 출발 자리 하나에 대해 쓸 수 있는 자리를 한 번 계산해 둔다
function prepare(L, k) {
  L._layoutPrep = L._layoutPrep || [];
  if (L._layoutPrep[k]) return L._layoutPrep[k];
  const [sx, sz] = STARTS[k];
  const start = L.nearestSpot(sx, sz, 0);
  const eye = { x: start.x, y: start.y + 1.6, z: start.z };
  // 출발 자리에서 자리 격자로 닿는 곳
  const seen = new Uint8Array(L.spots.length), reach = [];
  const q = [start]; seen[start.i] = 1;
  while (q.length) { const p = q.pop(); reach.push(p); for (const [n] of L.spotLinks(p)) if (!seen[n.i]) { seen[n.i] = 1; q.push(n); } }
  const ok = new Uint8Array(L.spots.length);   // 1: 출발 지점에서 가린 자리
  for (const s of reach) if (Math.hypot(s.x - eye.x, s.z - eye.z) >= PATROL_MIN && hidden(L, eye, s)) ok[s.i] = 1;
  const walk = reach.filter((s) => ok[s.i] && L.spotNode(s));   // 순찰 점 후보
  // 가린 자리끼리 이어진 덩어리. 순찰 길이 가린 자리로만 지나려면 순찰 점이 봇 자리와 같은 덩어리에 있어야 한다
  const comp = new Int32Array(L.spots.length).fill(-1);
  let nc = 0;
  for (const s0 of reach) {
    if (!ok[s0.i] || comp[s0.i] >= 0) continue;
    const st = [s0]; comp[s0.i] = nc;
    while (st.length) { const p = st.pop(); for (const [n] of L.spotLinks(p)) if (ok[n.i] && comp[n.i] < 0) { comp[n.i] = nc; st.push(n); } }
    nc++;
  }
  // 봇 자리: 둘레 3~9 m에 같은 덩어리의 순찰 점 후보가 넷 이상인 곳만(없는 자리에서 순찰을 짜느라 시간을 쓰지 않게)
  const nearOf = (s) => walk.filter((p) => comp[p.i] === comp[s.i] && Math.abs(p.y - s.y) < 0.5 && (p.x - s.x) ** 2 + (p.z - s.z) ** 2 >= 9 && (p.x - s.x) ** 2 + (p.z - s.z) ** 2 <= 81);
  const spawn = walk.filter((s) => Math.hypot(s.x - eye.x, s.z - eye.z) >= SPAWN_MIN && nearOf(s).length >= 4);
  const byArea = new Map();
  for (const s of spawn) { const a = areaOf(L, s.x, s.z); if (!byArea.has(a)) byArea.set(a, []); byArea.get(a).push(s); }
  const yaw = Math.atan2(-(AIM[0] - start.x), -(AIM[1] - start.z));
  return (L._layoutPrep[k] = { start, eye, yaw, ok, walk, spawn, byArea, nearOf });
}

// 순찰 점: 출발 자리 둘레 3~9 m의 가린 자리 중, 가는 길(자리 격자)도 모두 가린 곳
function patrolFor(L, P, s, r, used) {
  const near = P.nearOf(s);
  const out = [s];
  for (let tries = 0; tries < 24 && out.length < 3 + (r() < 0.5 ? 1 : 0) && near.length; tries++) {
    const c = near[Math.floor(r() * near.length)];
    if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 2.5) || used.some((u) => Math.hypot(u.x - c.x, u.z - c.z) < 2)) continue;
    const from = out[out.length - 1];
    COST.paths++;
    const path = L.spotPath(from, c, () => 0, 1200);   // 14 m 안의 길은 수백 곳만 펼치면 나온다. 이어지지 않은 곳에서 격자 전체를 펼치지 않는다
    if (!path) continue;
    let len = 0, clear = true;
    for (let i = 1; i < path.length && clear; i++) {
      const a = path[i - 1], b = path[i], d = Math.hypot(b.x - a.x, b.z - a.z); len += d;
      // 꺾이는 곳 사이도 0.75 m마다 확인한다
      for (let t = 0; t <= d; t += 0.75) { const sp = L.nearestSpot(a.x + (b.x - a.x) * t / d, a.z + (b.z - a.z) * t / d, a.y); if (!sp || !P.ok[sp.i]) { clear = false; break; } }
    }
    if (!clear || len > 14) continue;
    out.push(c);
  }
  return out.length >= 3 ? out : null;
}

// 불러오는 동안 출발 자리 후보 모두의 자리 계산을 끝내 둔다(판을 다시 시작할 때 멈칫하지 않게)
export function prepareLayout(L) { for (let k = 0; k < STARTS.length; k++) prepare(L, k); }

export function makeLayout(L, seed, round, nBots = 4) {
  const r = mulberry32(((seed * 2654435761) ^ (round * 40503 + 0x9e3779b9)) >>> 0);
  COST.paths = 0; COST.attempts = 0; COST.spawnTries = 0;
  for (let attempt = 0; attempt < 40; attempt++) {
    COST.attempts++;
    const k = Math.floor(r() * STARTS.length), P = prepare(L, k);
    // 구역을 섞어 고른다. 실내 두 곳 이상
    const areas = [...P.byArea.keys()].filter((a) => P.byArea.get(a).length >= 4);
    for (let i = areas.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [areas[i], areas[j]] = [areas[j], areas[i]]; }
    const indoor = areas.filter((a) => !a.startsWith('yard')), outdoor = areas.filter((a) => a.startsWith('yard'));
    const nIn = Math.min(indoor.length, 2 + (r() < 0.5 ? 1 : 0));
    const pick = [...indoor.slice(0, nIn), ...outdoor].slice(0, nBots);
    if (pick.length < nBots) pick.push(...indoor.slice(nIn, nIn + nBots - pick.length));
    if (pick.length < nBots) continue;
    const bots = [], used = [];
    for (const a of pick) {
      const list = P.byArea.get(a);
      let got = null;
      for (let t = 0; t < 30 && !got; t++) {
        const s = list[Math.floor(r() * list.length)]; COST.spawnTries++;
        if (used.some((u) => Math.hypot(u.x - s.x, u.z - s.z) < SEP)) continue;
        const patrol = patrolFor(L, P, s, r, used);
        if (patrol) got = { s, patrol };
      }
      if (!got) break;
      used.push(...got.patrol);
      bots.push({ spawn: [got.s.x, got.s.z, r() * Math.PI * 2], patrol: got.patrol.map((p) => [p.x, p.z]), role: 'hold' });
    }
    if (bots.length < nBots) continue;
    // 역할: 우회 한두 명, 나머지는 지킴
    const nFlank = 1 + (r() < 0.5 ? 1 : 0);
    const order = bots.map((_, i) => i); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (let i = 0; i < nFlank; i++) bots[order[i]].role = 'flank';
    // 봇 번호마다 옷 색이 다르므로 자리 순서도 섞는다(그러지 않으면 0번이 늘 실내다)
    for (let i = bots.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [bots[i], bots[j]] = [bots[j], bots[i]]; }
    return { start: [P.start.x, P.start.z, P.yaw], bots, cost: { ...COST } };
  }
  return null;
}
