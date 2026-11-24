// 개발 중 확인용: perf.mjs의 조준경 구간(정해진 경로 32초 뒤 24초)에서 튀는 프레임이 어디서 나는지 가린다.
// 사용: node scripts/_scopeprobe.mjs [--quality=high] [--noscope] [--gpu] [--dist=경로]
//  --noscope  우클릭을 누르지 않고 같은 구간을 잰다(장소 탓인지 조준 상태 탓인지 가르기)
//  --gpu      GPU 구간 시간을 함께 잰다
// 출력: 블록마다 p95와 10 ms 넘는 프레임 수, 튄 프레임의 CPU 시간·자리·그리기 호출
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIST, launch, clickStart, sleep } from './lib.mjs';

const arg = (k, d) => { const a = process.argv.find(x => x.startsWith('--' + k + '=')); return a ? a.split('=')[1] : d; };
const has = (k) => process.argv.includes('--' + k);
const quality = arg('quality', 'high'), noscope = has('noscope'), gpu = has('gpu');
const dist = arg('dist', DIST);
const W = 1920, H = 1080;
const L = await launch({ width: W, height: H });
console.log(`렌더러: ${L.renderer} (${L.mode}), ${quality}, ${noscope ? '조준 안 함' : '조준경 들여다봄'}`);
const page = await L.context.newPage();
await page.goto(pathToFileURL(path.resolve(dist)).href + `?test=1&seed=5&tour=1&quality=${quality}`);
await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
await clickStart(page);
await sleep(1500);
await page.evaluate(() => window.__bc.perfStart());
await sleep(32000);
const tour = await page.evaluate(() => window.__bc.perfStop());
const st = (a) => { const t = a.slice().sort((x, y) => x - y); return { n: t.length, mean: t.reduce((x, y) => x + y, 0) / t.length, p95: t[Math.floor(0.95 * t.length)], over10: t.filter(x => x > 10).length }; };
const s0 = st(tour.frames.slice());
console.log(`경로 32초: 평균 ${s0.mean.toFixed(2)} p95 ${s0.p95.toFixed(2)} 10ms 넘음 ${s0.over10}/${s0.n}`);
await page.mouse.move(W / 2, H / 2);
if (!noscope) await page.mouse.down({ button: 'right' });
await sleep(900);
const all = { on: [], off: [] };
const spikes = [];
for (let i = 0; i < 12; i++) {
  const skip = i % 2 === 1;
  await page.evaluate((b) => window.__bc.scopeSkip(b), skip);
  await sleep(250);
  await page.evaluate((g) => window.__bc.perfStart({ gpu: g }), gpu);
  await sleep(1750);
  const rr = await page.evaluate(() => window.__bc.perfStop());
  (skip ? all.off : all.on).push(...rr.frames);
  const s = st(rr.frames);
  const c0 = rr.cpu[0] || [], cl = rr.cpu[rr.cpu.length - 1] || [];
  console.log(`  블록 ${i} ${skip ? '끔' : '켬'}: 평균 ${s.mean.toFixed(2)} p95 ${s.p95.toFixed(2)} 10ms 넘음 ${s.over10}/${s.n}  자리 (${c0[16]},${c0[17]})→(${cl[16]},${cl[17]}) 실내 ${c0[19]} 호출 ${c0[15]} 삼각형 ${c0[14]}`);
  rr.frames.forEach((f, k) => { if (f > 10) { const c = rr.cpu[k] || rr.cpu[k - 1] || []; spikes.push({ blk: i, k, f: +f.toFixed(1), cpu: +(c[0] || 0).toFixed(1), bot: +(c[1] || 0).toFixed(1), plan: +(c[2] || 0).toFixed(1), after: +(c[3] || 0).toFixed(1), progs: c[4], geos: c[5], tex: c[6], tris: c[14], calls: c[15], x: c[16], z: c[17], yaw: c[18], parts: c[20] }); } });
  if (gpu && rr.gpu.length) {
    const sums = {}; for (const [, , parts] of rr.gpu) for (const [n, t] of Object.entries(parts || {})) sums[n] = (sums[n] || 0) + t;
    console.log('    GPU 평균: ' + Object.entries(sums).map(([n, t]) => `${n} ${(t / rr.gpu.length).toFixed(2)}`).join(', '));
    const tots = rr.gpu.map(([, t]) => t).sort((a, b) => a - b);
    const top = rr.gpu.slice().sort((a, b) => b[1] - a[1]).slice(0, 3);
    console.log(`    GPU 합 p50 ${tots[Math.floor(tots.length / 2)].toFixed(2)} p95 ${tots[Math.floor(tots.length * 0.95)].toFixed(2)} 최대 ${tots[tots.length - 1].toFixed(2)}; 무거운 프레임: ` + top.map(([i, t, p]) => `#${i} ${t.toFixed(1)} ${JSON.stringify(p)}`).join(' | '));
    if (has('series') && (i === 1 || i === 3)) {
      const byId = new Map(rr.gpu.map(([id, t, p]) => [id, p]));
      const rows = []; for (let k = 0; k < Math.min(90, rr.cpu.length); k++) { const p = byId.get(k) || {}, c = rr.cpu[k]; rows.push(`${k}:${(p['장면'] ?? -1).toFixed(1)}/${(rr.frames[k] ?? 0).toFixed(0)}/${(c[14] / 1e6).toFixed(2)}M/${c[15]}`); }
      console.log('    프레임별 장면GPU/프레임ms/삼각형/호출: ' + rows.join(' '));
    }
    const ids = new Set(rr.gpu.filter(([, t]) => t > 6).map(([i]) => i)); console.log(`    GPU 6ms 넘는 프레임 번호: ${[...ids].slice(0, 30).join(',')}`);
  }
}
const so = st(all.on), sf = st(all.off);
console.log(`켬: 평균 ${so.mean.toFixed(2)} p95 ${so.p95.toFixed(2)} 10ms 넘음 ${so.over10}/${so.n} | 끔: 평균 ${sf.mean.toFixed(2)} p95 ${sf.p95.toFixed(2)} 10ms 넘음 ${sf.over10}/${sf.n}`);
console.log('튄 프레임(앞 40개):');
for (const s of spikes.slice(0, 40)) console.log('  ' + JSON.stringify(s));
await L.browser.close();
