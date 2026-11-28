// 손가락 맞닿음 가림 살펴보기(장갑 형태 묶음, 2026-11-28): 같은 장면을 가림을 끈 화면과 켠 화면으로 찍어 확대 영역을 나란히 둔다. 검사가 아니다
//   node scripts/_occview.mjs [출력.jpg] [--dist=<html>] [--k=1]
import sharp from 'sharp';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIST, launch, clickStart } from './lib.mjs';
const out = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'out/dev/occview.jpg';
const dist = (process.argv.find((a) => a.startsWith('--dist=')) || '').split('=')[1] || DIST;
const K = +((process.argv.find((a) => a.startsWith('--k=')) || '').split('=')[1] || 1);
// --hands: 손 둘레만 잘라 두 배로 키운다(장면마다 손 자리)
const HANDS = process.argv.includes('--hands');
const HR = { '방 소총': [0.5, 0.45, 0.2, 0.25], '마당 소총': [0.5, 0.6, 0.2, 0.25], '방 권총': [0.36, 0.6, 0.3, 0.4], '홀 소총 낮춤': [0.5, 0.7, 0.25, 0.3] };
const W = 1280, H = 720;
const L = await launch({ width: W, height: H });
// [이름, 시점, 무기, alert]
const CASES = [['방 소총', 7, 'rifle', 1], ['마당 소총', 0, 'rifle', 1], ['방 권총', 12, 'pistol', 0], ['홀 소총 낮춤', 4, 'rifle', 0]];
const tiles = [];
for (const [name, view, wpn, alert] of CASES) {
  const page = await L.context.newPage();
  await page.goto(pathToFileURL(path.resolve(dist)).href + `?test=1&clock=manual&seed=11&view=${view}`);
  await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
  await clickStart(page);
  const step = (k) => page.evaluate((n) => window.__bc.step(n), k);
  if (alert) await page.evaluate((a) => window.__bc.vmTune({ alert: a, carry: 0 }), alert);
  await step(60);
  if (wpn === 'pistol') { const cur = await page.evaluate(() => window.__bc.game().vm.current); if (cur !== 'pistol') { await page.keyboard.down('Digit2'); await step(2); await page.keyboard.up('Digit2'); } }
  await step(120);
  for (const k of [0, K]) {
    await page.evaluate((v) => window.__bc.handOcc(v), k); await step(1);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const b = await page.screenshot({ type: 'png' });
    const r = HANDS ? HR[name] : [0.2, 0.45, 0.8, 0.55], cw = Math.round(W * r[2]), ch = Math.round(H * r[3]);
    let crop = await sharp(b).extract({ left: Math.round(W * r[0]), top: Math.round(H * r[1]), width: cw, height: ch }).png().toBuffer();
    if (HANDS) crop = await sharp(crop).resize(1024, Math.round(1024 * ch / cw)).png().toBuffer();
    tiles.push({ b: crop, label: `${name} 가림 ${k}` });
  }
  await page.close();
}
await L.browser.close();
const metas = await Promise.all(tiles.map((t) => sharp(t.b).metadata()));
const tw = Math.max(...metas.map((m) => m.width)), th = Math.max(...metas.map((m) => m.height)), cols = 2, rows = Math.ceil(tiles.length / cols);
const comp = tiles.flatMap((t, i) => [{ input: t.b, left: (i % cols) * tw, top: Math.floor(i / cols) * (th + 20) + 20 }, { input: Buffer.from(`<svg width="${tw}" height="20"><rect width="${tw}" height="20" fill="#000"/><text x="6" y="15" font-size="14" fill="#fff">${t.label}</text></svg>`), left: (i % cols) * tw, top: Math.floor(i / cols) * (th + 20) }]);
await sharp({ create: { width: cols * tw, height: rows * (th + 20), channels: 3, background: '#000' } }).composite(comp).jpeg({ quality: 88 }).toFile(out);
console.log('저장: ' + out);
