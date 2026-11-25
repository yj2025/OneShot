// 소총 조준기 살펴보기(조준경 빼기와 가늠자 묶음, 2026-11-25): 시점마다 낮춤·쏘기·조준 화면을 한 장에 모은다. 검사가 아니다
//   node scripts/_opticview.mjs [출력.jpg] [--optic=iron|scope] [--views=4,0,2] [--dist=<html>] [--full=<폴더>] [--still]
//   --full을 주면 조준 화면을 원래 크기(1280×720)로도 저장한다. --still이면 조준 중 떠돎과 숨·손떨림을 끈다
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { pathToFileURL } from 'node:url';
import { DIST, launch, clickStart } from './lib.mjs';
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const out = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'out/dev/opticview.jpg';
const optic = arg('optic', 'iron'), dist = arg('dist', DIST), full = arg('full', ''), still = process.argv.includes('--still');
const views = arg('views', '4,0,2').split(',').map(Number);
const W = 1280, H = 720, TW = 640, TH = 360;
const L = await launch({ width: W, height: H });
const tiles = [], info = [];
for (const view of views) {
  const page = await L.context.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(pathToFileURL(path.resolve(dist)).href + `?test=1&clock=manual&seed=11&view=${view}&optic=${optic}`);
  await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
  await clickStart(page);
  const step = (k) => page.evaluate((n) => window.__bc.step(n), k);
  const snap = async (label) => {
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const shot = await page.screenshot({ type: 'png' });
    tiles.push({ b: await sharp(shot).resize(TW, TH).toBuffer(), label: `시점 ${view} ${label}` });
    if (full && label === '조준') { fs.mkdirSync(full, { recursive: true }); fs.writeFileSync(path.join(full, `${optic}-v${view}.png`), shot); }
  };
  await page.evaluate((s) => window.__bc.vmTune(s ? { still: 1 } : null), still);
  await step(120); await snap('낮춤');
  await page.evaluate((s) => window.__bc.vmTune(s ? { alert: 1, still: 1 } : { alert: 1 }), still);
  await step(60); await snap('쏘기');
  await page.mouse.down({ button: 'right' }); await step(90); await snap('조준');
  if (process.argv.includes('--raw')) {
    // 렌즈·센서 효과 없이 그린 같은 조준 화면
    await page.evaluate(() => window.__bc.vmView({ fp: true, raw: true })); await step(1); await snap('렌즈 효과 없이');
    if (full) { await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); fs.writeFileSync(path.join(full, `${optic}-v${view}-raw.png`), await page.screenshot({ type: 'png' })); }
    await page.evaluate(() => window.__bc.vmView(null)); await step(1);
  }
  if (process.argv.includes('--paint')) {
    // 색칠: 왼손 장갑 빨강, 오른손 장갑 노랑, 소매 초록, 총 파랑, 가늠자·가늠쇠 하양. 렌즈·센서 효과 없이 그린다
    await page.evaluate(() => {
      const g = window.__bc.game(), vm = g.vm, iron = vm.models.rifle.iron.group;
      const under = (o, anc) => { for (let x = o; x; x = x.parent) if (x === anc) return true; return false; };
      const mk = (src, rgb) => { const m = src.clone(); m.vertexColors = false; m.map = null; m.normalMap = null; m.color.setRGB(0, 0, 0); m.emissive.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255); m.emissiveIntensity = 1; m.envMapIntensity = 0; if (m.sheenColor) m.sheenColor.setRGB(0, 0, 0); m.specularIntensity = 0; m.roughness = 1; m.metalness = 0; m.needsUpdate = true; return m; };
      for (const p of [vm.root, vm.foreR, vm.foreL, vm.upR, vm.upL, vm.elR, vm.elL].filter(Boolean)) p.traverse((o) => {
        if (!o.isMesh || !o.material || Array.isArray(o.material) || !o.visible) return;
        if (!o.material.color || !o.material.emissive) { o.visible = false; return; }
        const n = o.material.name;
        o.material = mk(o.material, n === 'glove' ? (under(o, vm.handL) ? [255, 0, 0] : [255, 255, 0]) : n === 'sleeve' ? [0, 255, 0] : under(o, iron) ? [255, 255, 255] : [0, 0, 255]);
      });
      window.__bc.vmView({ fp: true, raw: true });
    });
    await step(1); await snap('색칠');
    await page.evaluate(() => window.__bc.vmView(null));
  }
  const o = await page.evaluate(() => { const r = window.__bc.optic ? window.__bc.optic() : null; const g = window.__bc.game(); if (r) { r.nearR = g.post.params.nearR; r.nearZ = g.post.params.nearZ; r.uNearR = g.post.mCam.uniforms.uNearR.value; } return r; });
  info.push({ view, o, errors });
  await page.mouse.up({ button: 'right' }); await page.close();
}
await L.browser.close();
const cols = 3, rows = Math.ceil(tiles.length / cols);
const comp = tiles.map((t, i) => [{ input: t.b, left: (i % cols) * TW, top: Math.floor(i / cols) * (TH + 24) + 24 },
  { input: Buffer.from(`<svg width="${TW}" height="24"><rect width="100%" height="100%" fill="#111"/><text x="8" y="17" font-size="15" fill="#eee" font-family="sans-serif">${t.label}</text></svg>`), left: (i % cols) * TW, top: Math.floor(i / cols) * (TH + 24) }]).flat();
fs.mkdirSync(path.dirname(out), { recursive: true });
await sharp({ create: { width: cols * TW, height: rows * (TH + 24), channels: 3, background: '#000' } }).composite(comp).jpeg({ quality: 88 }).toFile(out);
for (const { view, o, errors } of info) console.log(`시점 ${view}: ${o ? `조준기 ${o.optic} 조준 ${o.ads.toFixed(2)} 구멍 ${o.rear.join(',')} 가늠쇠 ${o.post.join(',')} 총구 ${o.muzzleDeg}° 가까운 층 ${o.nearR?.toFixed(4)}/${o.uNearR?.toFixed(4)} z ${o.nearZ?.toFixed(3)}` : '정보 없음'}${errors.length ? ' 오류 ' + errors.join(' | ') : ''}`);
console.log('저장: ' + out);
