// 교전 중 프레임 시간(4단계 ①): 봇이 살아 움직이는 판을 자동 플레이로 실제 시간 동안 싸우며 잰다.
// npm run perf는 봇을 걷게만 한 정해진 경로라 교전 중의 일(길 짜기, 탄흔, 파편, 화염, 쓰러짐)이 빠져 있다.
// node scripts/_combatperf.mjs [초] [시드] [품질] [폭x높이]
import { launch, openGame, clickStart, makeMouse, makeAutoPilot, sleep } from './lib.mjs';
const SEC = +(process.argv[2] || 60), seed = process.argv[3] || '7', quality = process.argv[4] || 'high';
const [W, H] = (process.argv[5] || '1920x1080').split('x').map(Number);
const L = await launch({ width: W, height: H });
console.log(`렌더러: ${L.renderer} (${L.mode})`);
const { page } = await openGame(L.context, `test=1&seed=${seed}&quality=${quality}`);
await clickStart(page);
const mouse = makeMouse(page, W, H); await mouse.center();
const pilot = makeAutoPilot(page, mouse);
await sleep(800);
await page.evaluate((gpu) => window.__bc.perfStart({ gpu }), !!process.env.BC_GPU);
const t0 = Date.now(); let s;
while (Date.now() - t0 < SEC * 1000) { s = await pilot.step(Date.now() - t0); if (s.phase === 'won') break; await sleep(30); }
const r = await page.evaluate(() => window.__bc.perfStop());
await pilot.releaseAll();
const ft = r.frames, srt = ft.slice().sort((a, b) => a - b), q = (p) => srt[Math.min(srt.length - 1, Math.floor(p * srt.length))];
const mean = ft.reduce((a, b) => a + b, 0) / ft.length;
console.log(`${quality} ${W}x${H} 시드 ${seed}: ${r.seconds.toFixed(0)} s, 프레임 ${ft.length}, 평균 ${mean.toFixed(2)} ms, p95 ${q(0.95).toFixed(2)}, p99 ${q(0.99).toFixed(2)}, 최악 ${srt[srt.length - 1].toFixed(1)} ms, 25 ms 넘음 ${ft.filter((x) => x > 25).length}, 33 ms 넘음 ${ft.filter((x) => x > 33.4).length}`);
console.log(`  판 상태: ${s.phase}, 제압 ${s.kills}, 발사 ${s.stats.shotsFired}, 봇 발사 ${s.stats.botShots}, 사망 ${s.stats.deaths}`);
const cpu = r.cpu, cm = (k) => cpu.reduce((a, c) => a + c[k], 0) / Math.max(1, cpu.length);
console.log(`  CPU 평균: 갱신 ${cm(0).toFixed(2)} ms(봇 ${cm(1).toFixed(2)}, 길 짜기 ${cm(2).toFixed(2)}), 그리기 제출 ${cm(3).toFixed(2)} ms`);
const slow = ft.map((x, i) => [x, i]).filter(([x]) => x > 25).sort((a, b) => b[0] - a[0]).slice(0, 15);
for (const [x, i] of slow) { const c = cpu[i] || [0, 0, 0, 0]; const pv = cpu[i - 1] || c; console.log(`  느린 프레임 ${x.toFixed(1)} ms @${i}: 갱신 ${c[0].toFixed(1)}(봇 ${c[1].toFixed(1)}, 길 ${c[2].toFixed(1)}), 그리기 ${c[3].toFixed(1)}, 셰이더 ${pv[4]}→${c[4]}, 지오메트리 ${pv[5]}→${c[5]}, 텍스처 ${pv[6]}→${c[6]} | 살아있음 ${c[7]} 속도 ${c[8]} 조준 ${c[9]} 사망 ${c[10]} 피격 ${c[11]} 발사 ${c[12]} ${c[13]} | 앞 프레임 ${(ft[i - 1] || 0).toFixed(0)}·${(ft[i - 2] || 0).toFixed(0)} ms, 앞 사망 ${(cpu[i - 30] || c)[10]}`); }
console.log(`  셰이더 프로그램 ${cpu[0]?.[4]} → ${cpu[cpu.length - 1]?.[4]}, 지오메트리 ${cpu[0]?.[5]} → ${cpu[cpu.length - 1]?.[5]}, 텍스처 ${cpu[0]?.[6]} → ${cpu[cpu.length - 1]?.[6]}`);

// BC_GPU=1이면 GPU 구간 시간(EXT_disjoint_timer_query_webgl2)을 함께 적는다. 질의 자체가 조금 느리게 만든다
if (r.gpu && r.gpu.length) {
  const G = new Map(r.gpu.map(([i, t, p]) => [i, [t, p]])), gt = r.gpu.map((x) => x[1]).sort((a, b) => a - b), gq = (p) => gt[Math.min(gt.length - 1, Math.floor(p * gt.length))];
  const avg = {}; for (const [, , p] of r.gpu) for (const [k, v] of Object.entries(p)) avg[k] = (avg[k] || 0) + v / r.gpu.length;
  console.log(`  GPU: 잰 프레임 ${gt.length}, 평균 ${(gt.reduce((a, b) => a + b, 0) / gt.length).toFixed(2)} ms, p99 ${gq(0.99).toFixed(2)}, 최악 ${gt[gt.length - 1].toFixed(2)} | 구간 평균 ${Object.entries(avg).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')}`);
  for (const [x, i] of slow.slice(0, 8)) { const g = G.get(i) || G.get(i - 1); console.log(`  느린 프레임 ${x.toFixed(1)} ms @${i} GPU ${g ? g[0] + ' ms: ' + Object.entries(g[1]).map(([k, v]) => `${k} ${v}`).join(', ') : '없음'}`); }
  const keys = Object.keys(r.gpu[0][2]);
  for (const k of keys) { const v = r.gpu.map((x) => x[2][k] || 0).sort((a, b) => a - b), q2 = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))]; console.log(`  구간 ${k}: p50 ${q2(0.5).toFixed(2)}, p90 ${q2(0.9).toFixed(2)}, p99 ${q2(0.99).toFixed(2)}, 최악 ${v[v.length - 1].toFixed(2)}, 1 ms 넘는 프레임 ${v.filter((x) => x > 1).length}`); }
  const top = r.gpu.slice().sort((a, b) => b[1] - a[1]).slice(0, 10);
  { const tri = cpu.map((c) => c[14]).filter(Boolean).sort((a, b) => a - b); console.log(`  장면 삼각형: p50 ${(tri[tri.length >> 1] / 1e6).toFixed(2)}M, 최대 ${(tri[tri.length - 1] / 1e6).toFixed(2)}M`); }
  for (const [i, t, p] of top) console.log(`  GPU 무거운 프레임 @${i} ${t} ms: ${Object.entries(p).map(([k, v]) => `${k} ${v}`).join(', ')} | ${cpu[i] ? `삼각형 ${(cpu[i][14] / 1e6).toFixed(2)}M 호출 ${cpu[i][15]} 자리 ${cpu[i][16]},${cpu[i][17]} 방향 ${cpu[i][18]} ${cpu[i][19] ? '실내' : '바깥'} 먼지 ${cpu[i][20]}개 덮음 ${cpu[i][21]} 피격 ${cpu[i][11]} 발사 ${cpu[i][12]}` : ''}`);
}
await L.browser.close();
