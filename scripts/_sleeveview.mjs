// 소매와 팔 살펴보기(2026-11-25 소매 속 묶음): 빌드 둘을 같은 장면(소총 낮춤 마당, 피격, 소총 재장전 셋째 장 근처, 파쿠르 짚기)에서
// 렌즈·센서 효과를 그대로 켠 채 찍어 위(앞 빌드)·아래(뒤 빌드)로 붙인다. 검사가 아니다
//   node scripts/_sleeveview.mjs <앞 빌드 html> <뒤 빌드 html> [출력.jpg]
import path from 'node:path';
import sharp from 'sharp';
import { pathToFileURL } from 'node:url';
import { launch, clickStart } from './lib.mjs';
const [A, B, OUT = 'out/dev/sleeve/view.jpg'] = process.argv.slice(2);
const L = await launch({ width: 1280, height: 720 });
const CASES = [
  { name: 'low-yard', q: 'view=0', settle: 156, frames: 0 },
  { name: 'hit', q: 'view=8', settle: 0, hit: true, frames: 3 },
  { name: 'reload', q: 'view=4', settle: 156, key: 'KeyR', frames: 40 },
  { name: 'reload2', q: 'view=4', settle: 156, key: 'KeyR', frames: 75 },
  { name: 'vault', q: 'vp=1.92,-15.4,-1.5708,-0.12', settle: 156, vault: true, frames: 28 },
];
async function shoot(dist, c) {
  const page = await L.context.newPage();
  await page.goto(pathToFileURL(path.resolve(dist)).href + `?test=1&clock=manual&seed=11&${c.q}`);
  await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
  await clickStart(page);
  const step = (k) => page.evaluate((n) => window.__bc.step(n), k);
  if (c.settle) await step(c.settle);
  if (c.hit) { let hit = false; for (let i = 0; i < 1500 && !hit; i++) hit = (await step(1)).playerHits > 0; }
  if (c.key) { await page.keyboard.down(c.key); await step(2); await page.keyboard.up(c.key); }
  for (let f = 0; f < c.frames; f++) {
    if (c.vault) { if (f === 4 || f === 13) await page.keyboard.down('Space'); if (f === 7 || f === 16) await page.keyboard.up('Space'); }
    await step(1);
  }
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const png = await page.screenshot({ type: 'png' });
  await page.close();
  return sharp(png).resize(640, 360).toBuffer();
}
const tiles = [];
for (const c of CASES) for (const [i, d] of [[0, A], [1, B]].map(([i, d]) => [i, d])) tiles.push({ input: await shoot(d, c), left: CASES.indexOf(c) * 640, top: i * 360 });
await sharp({ create: { width: 640 * CASES.length, height: 720, channels: 3, background: '#000' } }).composite(tiles).jpeg({ quality: 82 }).toFile(OUT);
console.log('저장: ' + OUT);
await L.browser.close();
