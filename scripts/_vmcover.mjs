// 뷰모델 화면 구성 재기(장갑 묶음, 2026-11-24): shots의 장면에서 뷰모델 재질을 단색으로 바꿔 렌즈·센서 효과 없이 그리고,
// 화면에서 장갑·소매·총이 차지하는 화소 비율을 센다. '판정자가 장갑이라 부른 것이 실제로 장갑인가'를 가린다. 검사가 아니다
//   node scripts/_vmcover.mjs [--dist=<html>] [--png] [--only=15-close,20-fire] [--tune={vmTune 값}]   --png: 색칠한 화면을 out/dev/vmcover-*.png로 저장
//   --only: 이름에 그 글자가 든 장면만, --tune: 장면을 열자마자 __bc.vmTune에 넘긴다(예: 권총 쏘기 자세 {"fire":{"p":[0.04,-0.1,-0.53],"r":[0.04,0.02,0.04]}})
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { DIST, launch, clickStart, makeMouse } from './lib.mjs';
const dist = (process.argv.find((a) => a.startsWith('--dist=')) || '').split('=')[1] || DIST;
const W = 1280, H = 720;
const L = await launch({ width: W, height: H });
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1];
const TUNE = (() => { const a = process.argv.find((x) => x.startsWith('--tune=')); return a ? JSON.parse(a.slice(7)) : null; })();
let CASES = [
  ['01-yard', 0], ['03-corridor', 2], ['04-hall', 3], ['08-bot-in-room', 7], ['15-close-pistol', 12],
  ['16-aim-hall', 3, 'aim'], ['09-firing', 7, 'fire'], ['20-fire-pistol', 12, 'fire'],
];
if (ONLY) CASES = CASES.filter((c) => ONLY.split(',').some((k) => c[0].includes(k)));
// 색: 장갑 빨강, 소매 초록, 총(나머지 뷰모델) 파랑
const KIND = { glove: [255, 0, 0], sleeve: [0, 255, 0] };
const rows = [];
for (const [name, view, act] of CASES) {
  const page = await L.context.newPage();
  await page.goto(pathToFileURL(path.resolve(dist)).href + `?test=1&clock=manual&seed=11&view=${view}`);
  await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
  await clickStart(page);
  const step = (k) => page.evaluate((n) => window.__bc.step(n), k);
  if (TUNE) await page.evaluate((t) => window.__bc.vmTune(t), TUNE);
  await step(156);
  const mouse = makeMouse(page, W, H); await mouse.center();
  if (act === 'aim') { await mouse.down('right'); await step(60); }
  if (act === 'fire') { await step(1); const b = (await step(0)).shotsFired; await mouse.down('left'); for (let i = 0; i < 36; i++) { const s = await step(1); if (s.shotsFired > b) break; } }
  const res = await page.evaluate(({ KIND, NOS }) => {
    const g = window.__bc.game(), THREE = g.scene.constructor.__three || null;
    const swaps = [];
    const parts = [g.vm.root, g.vm.foreR, g.vm.foreL, g.vm.upR, g.vm.upL, g.vm.elR, g.vm.elL].filter(Boolean);
    const mk = (src, rgb) => { const m = src.clone(); m.vertexColors = false; m.map = null; m.normalMap = null; m.color.setRGB(0, 0, 0); m.emissive && m.emissive.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255); m.emissiveIntensity = 1; m.envMapIntensity = 0; if (m.sheenColor) m.sheenColor.setRGB(0, 0, 0); m.specularIntensity = 0; m.roughness = 1; m.metalness = 0; m.needsUpdate = true; return m; };
    for (const p of parts) p.traverse((c) => { if (!c.isMesh || !c.material || Array.isArray(c.material) || !c.visible) return; const n = c.material.name; swaps.push([c, c.material]); if (!c.material.color || !c.material.emissive || (NOS && n === 'sleeve')) { c.visible = false; return; } c.material = mk(c.material, KIND[n] || [0, 0, 255]); });
    return swaps.length;
  }, { KIND, NOS: process.argv.includes('--nosleeve') });
  await page.evaluate(() => window.__bc.vmView({ fp: true, raw: true }));
  await step(1);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const png = await page.screenshot({ type: 'png' });
  if (process.argv.includes('--png')) { fs.mkdirSync('out/dev', { recursive: true }); fs.writeFileSync(`out/dev/vmcover-${name}.png`, png); }
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  let gl = 0, sl = 0, gun = 0; const n = info.width * info.height;
  for (let i = 0; i < data.length; i += info.channels) {
    const r = data[i], gg = data[i + 1], b = data[i + 2];
    if (r > 200 && gg < 60 && b < 60) gl++; else if (gg > 200 && r < 60 && b < 60) sl++; else if (b > 200 && r < 60 && gg < 60) gun++;
  }
  const pct = (k) => +(k / n * 100).toFixed(2);
  rows.push({ name, glove: pct(gl), sleeve: pct(sl), gun: pct(gun), swaps: res, gloveShare: +(gl / Math.max(1, gl + sl) * 100).toFixed(0) });
  console.log(`${name}: 장갑 ${pct(gl)}%  소매 ${pct(sl)}%  총 ${pct(gun)}%  (장갑÷(장갑+소매) ${(gl / Math.max(1, gl + sl) * 100).toFixed(0)}%)`);
  await page.close();
}
await L.browser.close();
const avg = (k) => +(rows.reduce((a, r) => a + r[k], 0) / rows.length).toFixed(2);
console.log(`평균: 장갑 ${avg('glove')}%  소매 ${avg('sleeve')}%  총 ${avg('gun')}%`);
