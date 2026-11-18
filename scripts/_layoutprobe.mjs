// 배치 만들기에 드는 시간(3단계 ②): 불러올 때의 준비와 판마다의 makeLayout.
// node scripts/_layoutprobe.mjs <dist/index.html 절대 경로, C:/... 꼴> [판 수]
import { chromium } from 'playwright';
const file = process.argv[2], n = +(process.argv[3] || 24);
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu'] });
const p = await b.newPage();
await p.goto('file:///' + file + '?test=1&clock=manual&seed=3');
await p.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
const rows = [];
for (let i = 0; i < n; i++) rows.push(await p.evaluate(() => { window.__bc.ai('layout', { rounds: 1, sim: 0.02 }); return window.__bc.layoutStats(); }));
const ms = rows.map((r) => r.ms).sort((a, c) => a - c);
console.log(`준비 ${rows[0].prepMs.toFixed(0)} ms, 판마다 중앙값 ${ms[ms.length >> 1].toFixed(0)} ms, 최대 ${ms[ms.length - 1].toFixed(0)} ms`);
for (const r of rows) console.log(r.ms.toFixed(0), JSON.stringify(r.cost));
await b.close();
