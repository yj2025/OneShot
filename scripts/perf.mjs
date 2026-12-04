// npm run perf: 정해진 경로를 32초 돌며 프레임 시간을 재서 out/perf.json에 저장
// 이어서 소총 조준경을 들여다본 채 같은 경로를 24초 더 돌며, 조준경 시점 렌더링을 2초마다 켜고 끈다.
// 켠 구간과 끈 구간의 차이가 조준경 렌더링 하나의 비용이다(장면과 자세가 같은 상태에서 잰다)
// 끝으로 실제 시간 교전(high, 시드 7·21, 자동 플레이로 최대 60초)을 잰다. 정해진 경로에는 길 짜기, 탄흔, 파편, 화염, 쓰러짐이 없어서
// 교전 중에만 나는 끊김(4단계 ①: 화염 재질의 셰이더 재컴파일, 처음 쓰는 무늬 업로드)을 놓쳤다. 기준은 p99 ≤ 16.7 ms, 33 ms 넘는 프레임 0.1% 이하
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { OUT, ensureDir, build, launch, openGame, clickStart, makeMouse, makeAutoPilot, sleep, waitQuiet } from './lib.mjs';

// 측정하는 동안 GPU를 쓰는 다른 프로세스(nvidia-smi pmon). 다른 3D 게임이 켜져 있으면 GPU를 나눠 써서 장면 패스가 몇 프레임씩 두 배로 늘고,
// 그 튐이 p95 언저리에 걸려 같은 빌드가 13~17 ms를 오간다(2026-11-24, League of Legends가 SM 7%를 쓰는 동안). 결과에 함께 적어 기기 탓과 게임 탓을 가른다
const gpuLoad = () => {
  const r = spawnSync('nvidia-smi', ['pmon', '-c', '1', '-s', 'u'], { encoding: 'utf8', timeout: 15000 });
  if (r.status !== 0 || !r.stdout) return null;
  return r.stdout.split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.trim().split(/\s+/))
    .filter((c) => c.length >= 10 && c[3] !== '-' && +c[3] > 0 && !/chrom|headless/i.test(c.slice(9).join(' ')))
    .map((c) => ({ pid: +c[1], sm: +c[3], name: c.slice(9).join(' ') }));
};
const W = 1920, H = 1080;
const TARGET = { gpu: '데스크톱 RTX 5060 Ti', resolution: '1920x1080', fps: 60, frameMs: 16.7 };
if (!process.argv.includes('--nobuild')) build();
const quiet = await waitQuiet('perf');
const L = await launch({ width: W, height: H });
console.log(`렌더러: ${L.renderer} (${L.mode})`);
const loadBefore = gpuLoad();
if (loadBefore?.length) console.log(`주의: 측정 전에 GPU를 쓰는 다른 프로세스 — ${loadBefore.map((p) => `${p.name} ${p.sm}%`).join(', ')}. 값이 높게 나올 수 있다`);
const runs = [];
for (const quality of ['high', 'medium', 'low']) {
  const { page } = await openGame(L.context, `test=1&seed=5&tour=1&quality=${quality}`);
  await clickStart(page);
  await sleep(1500);
  await page.evaluate(() => window.__bc.perfStart());
  await sleep(32000);
  const r = await page.evaluate(() => window.__bc.perfStop());
  const ft = r.frames.slice().sort((a, b) => a - b);
  const q = p => ft[Math.min(ft.length - 1, Math.floor(p * ft.length))];
  const mean = ft.reduce((a, b) => a + b, 0) / ft.length;
  // 조준경: 우클릭을 누른 채 켠 구간과 끈 구간을 번갈아 잰다
  const stat = (a) => { const t = a.slice().sort((x, y) => x - y); const m = t.reduce((x, y) => x + y, 0) / t.length; return { n: t.length, mean: m, p95: t[Math.min(t.length - 1, Math.floor(0.95 * t.length))] }; };
  await page.mouse.move(W / 2, H / 2); await page.mouse.down({ button: 'right' }); await sleep(900);
  const blk = { on: [], off: [] }; let rendered = 0, onTotal = 0, calls = 0, tris = 0;
  for (let i = 0; i < 12; i++) {
    const skip = i % 2 === 1;
    await page.evaluate((b) => window.__bc.scopeSkip(b), skip);
    await sleep(250);
    const f0 = (await page.evaluate(() => window.__bc.scope())).frames;
    await page.evaluate(() => window.__bc.perfStart());
    await sleep(1750);
    const rr = await page.evaluate(() => window.__bc.perfStop());
    const sc = await page.evaluate(() => window.__bc.scope());
    (skip ? blk.off : blk.on).push(...rr.frames);
    if (!skip) { rendered += sc.frames - f0; onTotal += rr.frames.length + 2; calls = Math.max(calls, sc.calls); tris = Math.max(tris, sc.tris); }
  }
  await page.evaluate(() => window.__bc.scopeSkip(false));
  await page.mouse.up({ button: 'right' });
  // 가늠자(설정에서 조준경을 뺌)로 조준: 렌즈 바로 앞 가늠자 고리의 흐림(post.js 가까운 층)이 켜진다(조준경 빼기와 가늠자 묶음, 2026-11-25)
  await page.evaluate(() => window.__bc.setOptic('iron'));
  await page.mouse.down({ button: 'right' }); await sleep(900);
  await page.evaluate(() => window.__bc.perfStart()); await sleep(6000);
  const ir = await page.evaluate(() => window.__bc.perfStop());
  await page.mouse.up({ button: 'right' }); await page.evaluate(() => window.__bc.setOptic('scope'));
  const is = stat(ir.frames);
  const iron = { adsMeanMs: +is.mean.toFixed(2), adsP95Ms: +is.p95.toFixed(2), frames: is.n };
  console.log(`    가늠자 조준: 평균 ${is.mean.toFixed(2)} ms (p95 ${is.p95.toFixed(2)}), 프레임 ${is.n}`);
  const so = stat(blk.on), sf = stat(blk.off);
  const scope = { onMeanMs: +so.mean.toFixed(2), onP95Ms: +so.p95.toFixed(2), offMeanMs: +sf.mean.toFixed(2), offP95Ms: +sf.p95.toFixed(2), costMs: +(so.mean - sf.mean).toFixed(2), renderedShare: +(rendered / Math.max(1, onTotal)).toFixed(2), maxCalls: calls, maxTris: tris };
  console.log(`    조준경: 켬 평균 ${so.mean.toFixed(2)} ms (p95 ${so.p95.toFixed(2)}), 끔 평균 ${sf.mean.toFixed(2)} ms (p95 ${sf.p95.toFixed(2)}), 차이 ${(so.mean - sf.mean).toFixed(2)} ms, 켠 구간에서 실제로 그린 비율 ${(scope.renderedShare * 100).toFixed(0)}%, 그리기 호출 최대 ${calls}, 삼각형 최대 ${tris}`);
  runs.push({ quality, iron, frames: ft.length, seconds: r.seconds, meanMs: +mean.toFixed(2), p95Ms: +q(0.95).toFixed(2), p99Ms: +q(0.99).toFixed(2), worstMs: +ft[ft.length - 1].toFixed(2), meanFps: +(1000 / mean).toFixed(1), renderScale: r.renderScale, canvas: r.canvas, distanceM: +r.distance.toFixed(1), scope });
  console.log(`  ${quality}: 평균 ${mean.toFixed(2)} ms (${(1000 / mean).toFixed(0)} fps), p95 ${q(0.95).toFixed(2)} ms, 최악 ${ft[ft.length - 1].toFixed(2)} ms, 프레임 ${ft.length}, 이동 ${r.distance.toFixed(0)} m`);
  await page.close();
}
const combat = [];
for (const seed of ['7', '21']) {
  const { page } = await openGame(L.context, `test=1&seed=${seed}&quality=high`);
  await clickStart(page);
  const mouse = makeMouse(page, W, H); await mouse.center();
  const pilot = makeAutoPilot(page, mouse);
  await sleep(800);
  await page.evaluate(() => window.__bc.perfStart());
  const t0 = Date.now(); let s;
  while (Date.now() - t0 < 60000) { s = await pilot.step(Date.now() - t0); if (s.phase === 'won') break; await sleep(30); }
  const r = await page.evaluate(() => window.__bc.perfStop());
  await pilot.releaseAll();
  const ft = r.frames.slice().sort((a, b) => a - b), q = (p) => ft[Math.min(ft.length - 1, Math.floor(p * ft.length))];
  const mean = ft.reduce((a, b) => a + b, 0) / ft.length, over33 = ft.filter((x) => x > 33.4).length;
  const c = { seed, frames: ft.length, seconds: +r.seconds.toFixed(1), phase: s.phase, kills: s.kills, deaths: s.stats.deaths, meanMs: +mean.toFixed(2), p99Ms: +q(0.99).toFixed(2), worstMs: +ft[ft.length - 1].toFixed(2), over33, over33Pct: +(over33 / ft.length * 100).toFixed(3) };
  c.ok = c.p99Ms <= TARGET.frameMs && c.over33Pct <= 0.1;
  // 느린 프레임(25 ms 넘는 것 가운데 느린 순 10개)을 그 프레임의 CPU 쪽 기록과 함께 남긴다(2026-12-04 작업 방식 점검).
  // 전에는 프레임 시간만 남아, 튀는 값이 나오면 원인을 볼 수 없어 같은 측정을 다시 돌렸다. 갱신·제출이 작은데 프레임이 길면 JS 밖(GPU, 브라우저, 기기)이다
  { const fr = r.frames, cp = r.cpu; let acc = 0; const at = fr.map((x) => (acc += x));
    c.slow = fr.map((x, i) => [x, i]).filter(([x]) => x > 25).sort((a, b) => b[0] - a[0]).slice(0, 10).map(([x, i]) => {
      const k = cp[i] || [], pv = cp[i - 1] || k, js = (k[0] || 0) + (k[3] || 0);
      return { ms: +x.toFixed(1), atS: +(at[i] / 1000).toFixed(1), updateMs: +(k[0] || 0).toFixed(1), botMs: +(k[1] || 0).toFixed(1), planMs: +(k[2] || 0).toFixed(1), submitMs: +(k[3] || 0).toFixed(1),
        programs: [pv[4], k[4]], textures: [pv[6], k[6]], shots: k[12], deaths: k[10], phase: k[13], pos: [k[16], k[17]], inside: k[19], particles: k[20], outsideJs: js < x * 0.3 };
    }); }
  combat.push(c);
  for (const v of c.slow.slice(0, 3)) console.log(`    느린 프레임 ${v.ms} ms @${v.atS} s: 갱신 ${v.updateMs}(봇 ${v.botMs}, 길 ${v.planMs}) 제출 ${v.submitMs} ms${v.outsideJs ? ' → 대부분 JS 밖(GPU·브라우저·기기)' : ''}, 셰이더 ${v.programs[0]}→${v.programs[1]}, 텍스처 ${v.textures[0]}→${v.textures[1]}, ${v.phase} 발사 ${v.shots} 자리 ${v.pos}`);
  console.log(`  교전 시드 ${seed}: ${c.seconds} s, 평균 ${c.meanMs} ms, p99 ${c.p99Ms} ms, 최악 ${c.worstMs} ms, 33 ms 넘음 ${over33}/${ft.length} (${c.over33Pct}%), ${s.phase} 제압 ${s.kills} 사망 ${s.stats.deaths} → ${c.ok ? '통과' : '미달'}`);
  await page.close();
}
const loadAfter = gpuLoad();
const others = [...new Set([...(loadBefore || []), ...(loadAfter || [])].map((p) => p.name))];
const res = {
  renderer: L.renderer, browserMode: L.mode, software: L.software,
  otherGpuLoad: loadBefore === null ? null : { before: loadBefore, after: loadAfter || [] }, waitedFor: quiet.text || null,
  note: L.software ? '소프트웨어 렌더러에서 잰 값 — 참고용' : '실제 GPU에서 잰 값(vsync 해제). 목표 기기(데스크톱 RTX 5060 Ti)가 아닌 GPU에서 쟀다면 추정치다.',
  resolution: `${W}x${H}`, target: TARGET, runs, combat,
  meetsTarget: runs[0].p95Ms <= TARGET.frameMs && runs[0].scope.onP95Ms <= TARGET.frameMs && runs[0].iron.adsP95Ms <= TARGET.frameMs && combat.every((c) => c.ok),
  measuredAt: new Date().toISOString(),
};
ensureDir(OUT);
fs.writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify(res, null, 2));
await L.browser.close();
if (others.length) console.log(`GPU를 쓰는 다른 프로세스가 있었다(${others.join(', ')}): 이 값은 기기 부하를 포함한다`);
console.log(`out/perf.json 저장. 목표(high, p95 ≤ ${TARGET.frameMs} ms, 교전 p99 ≤ ${TARGET.frameMs} ms·33 ms 넘음 0.1% 이하): ${res.meetsTarget ? '충족' : '미달'}`);
