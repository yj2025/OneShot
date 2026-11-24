// 손 살펴보기(장갑 묶음, 2026-11-24): 총을 쥔 손을 여러 각도에서 렌즈·센서 효과 없이 찍어 한 장에 모은다. 검사가 아니다
//   node scripts/_handview.mjs [출력.jpg] [--dist=<html>] [--fp]   --fp: 1인칭 화면 그대로(효과 포함)만 찍는다
import sharp from 'sharp';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIST, launch, clickStart } from './lib.mjs';
const out = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'out/dev/handview.jpg';
const dist = (process.argv.find((a) => a.startsWith('--dist=')) || '').split('=')[1] || DIST;
const W = 960, H = 720;
const L = await launch({ width: W, height: H });
const VIEWS = [
  ['R 위', { side: 'R', az: 0.0, el: 0.9, d: 0.24 }], ['R 바깥', { side: 'R', az: -1.4, el: 0.15, d: 0.22 }], ['R 안', { side: 'R', az: 1.5, el: 0.1, d: 0.22 }], ['R 아래', { side: 'R', az: 0.3, el: -0.8, d: 0.22 }],
  ['L 위', { side: 'L', az: 0.0, el: 0.9, d: 0.24 }], ['L 바깥', { side: 'L', az: 1.4, el: 0.15, d: 0.22 }], ['L 안', { side: 'L', az: -1.5, el: 0.1, d: 0.22 }], ['L 아래', { side: 'L', az: -0.3, el: -0.8, d: 0.22 }],
];
const tiles = [];
for (const wpn of ['rifle', 'pistol']) {
  const page = await L.context.newPage();
  await page.goto(pathToFileURL(path.resolve(dist)).href + '?test=1&clock=manual&seed=11&view=7');
  await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
  await clickStart(page);
  const step = (k) => page.evaluate((n) => window.__bc.step(n), k);
  await page.evaluate(() => window.__bc.vmTune && window.__bc.vmTune({ alert: 1, carry: 0 }));
  await step(60);
  if (wpn === 'pistol') { await page.keyboard.down('Digit2'); await step(2); await page.keyboard.up('Digit2'); }
  await step(150);
  const shoot = async (label) => { await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); const b = await page.screenshot({ type: 'png' }); tiles.push({ b: await sharp(b).resize(480, 360).toBuffer(), label: `${wpn} ${label}` }); };
  await page.evaluate(() => window.__bc.vmView(null)); await step(1); await shoot('1인칭');
  if (!process.argv.includes('--fp')) for (const [label, v] of VIEWS) { await page.evaluate((c) => window.__bc.vmView({ ...c }), v); await step(40); await shoot(label); }
  await page.close();
}
await L.browser.close();
const cols = 3, rows = Math.ceil(tiles.length / cols);
const comp = tiles.map((t, i) => [{ input: t.b, left: (i % cols) * 480, top: Math.floor(i / cols) * 380 + 20 }, { input: Buffer.from(`<svg width="480" height="20"><rect width="480" height="20" fill="#000"/><text x="6" y="15" font-size="14" fill="#fff" font-family="sans-serif">${t.label}</text></svg>`), left: (i % cols) * 480, top: Math.floor(i / cols) * 380 }]).flat();
await sharp({ create: { width: cols * 480, height: rows * 380, channels: 3, background: '#000' } }).composite(comp).jpeg({ quality: 85 }).toFile(out);
console.log('저장: ' + out);
