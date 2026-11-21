// 교전 중에 새로 생기는 GPU 자원(4단계 ①): createTexture, createFramebuffer, 오래 걸린 gl 호출의 호출 위치를 모은다
import { launch, openGame, clickStart, makeMouse, makeAutoPilot, sleep } from './lib.mjs';
const SEC = +(process.argv[2] || 40), seed = process.argv[3] || '7';
const L = await launch({ width: 1920, height: 1080 });
const { page } = await openGame(L.context, `test=1&seed=${seed}&quality=high`);
await clickStart(page);
const mouse = makeMouse(page, 1920, 1080); await mouse.center();
const pilot = makeAutoPilot(page, mouse);
await sleep(800);
await page.evaluate(() => {
  const P = WebGL2RenderingContext.prototype; window.__glLog = [];
  const st = () => new Error().stack.split('\n').slice(2, 7).map((s) => s.trim().replace(/\(.*index\.html/, '(').slice(0, 90)).join(' < ');
  for (const k of ['createTexture', 'createFramebuffer', 'createRenderbuffer', 'createBuffer', 'createProgram', 'createShader']) { const f = P[k]; P[k] = function (...a) { window.__glLog.push({ k, t: performance.now(), s: st() }); return f.apply(this, a); }; }
  for (const k of Object.getOwnPropertyNames(P)) { const de = Object.getOwnPropertyDescriptor(P, k); if (typeof de.value !== 'function' || k.startsWith('create') || k === 'constructor') continue; const f = de.value; P[k] = function (...a) { const t = performance.now(), r = f.apply(this, a), d = performance.now() - t; if (d > 4) window.__glLog.push({ k: k + ' ' + d.toFixed(1) + 'ms', t, s: st() }); return r; }; }
});
await page.evaluate(() => window.__bc.perfStart());
const t0 = Date.now();
while (Date.now() - t0 < SEC * 1000) { const s = await pilot.step(Date.now() - t0); if (s.phase === 'won') break; await sleep(30); }
const r = await page.evaluate(() => window.__bc.perfStop());
const log = await page.evaluate(() => window.__glLog);
await pilot.releaseAll();
console.log(`프레임 ${r.frames.length}, 33 ms 넘음 ${r.frames.filter((x) => x > 33.4).length}`);
const agg = {}; for (const e of log) { const key = e.k.replace(/ [\d.]+ms/, '') + ' | ' + e.s; (agg[key] ||= []).push(e.k.match(/[\d.]+ms/)?.[0] || ''); }
for (const [k, v] of Object.entries(agg)) console.log(`${v.length}× ${k}  ${v.filter(Boolean).slice(0, 6).join(' ')}`);
await L.browser.close();
