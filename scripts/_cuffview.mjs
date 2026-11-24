// 재장전 소매 구멍 살펴보기(2026-11-25, 재장전 소매 구멍 묶음 준비): 소총 재장전 동안 프레임마다 뷰모델을 색칠해 그리고
// 소매 안쪽(뒷면)과 장갑 안쪽(뒷면)이 화면에 보이는 화소를 센다. 손의 손목 축과 팔뚝 축이 벌어진 각도도 적는다. 검사가 아니다
//   node scripts/_cuffview.mjs [출력.json] [--view=4] [--every=2] [--frames=150] [--dist=<html>] [--png=<폴더>] [--weapon=pistol] [--act=reload|idle|fire]
//   --png를 주면 소매 안쪽이 가장 많이 보인 프레임의 색칠 화면을 그 폴더에 저장한다
// 색칠: 소매 바깥 초록, 소매 안쪽 자홍, 왼손 장갑 빨강, 오른손 장갑 노랑, 장갑 안쪽 주황, 총 파랑. 렌즈·센서 효과 없이 그린다
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { pathToFileURL } from 'node:url';
import { DIST, launch, clickStart } from './lib.mjs';
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const out = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'out/dev/cuff.json';
const view = +arg('view', 4), every = +arg('every', 2), frames = +arg('frames', 150), dist = arg('dist', DIST), pngDir = arg('png', ''), weapon = arg('weapon', 'rifle'), act = arg('act', 'reload');
const W = 1280, H = 720;
const L = await launch({ width: W, height: H });
const page = await L.context.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(pathToFileURL(path.resolve(dist)).href + `?test=1&clock=manual&seed=11&view=${view}`);
await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
await clickStart(page);
const step = (k) => page.evaluate((n) => window.__bc.step(n), k);
await step(30);
await page.evaluate(() => {
  const g = window.__bc.game(), vm = g.vm;
  const under = (o, anc) => { for (let x = o; x; x = x.parent) if (x === anc) return true; return false; };
  const mk = (src, rgb, side) => { const m = src.clone(); m.vertexColors = false; m.map = null; m.normalMap = null; m.color.setRGB(0, 0, 0); m.emissive.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255); m.emissiveIntensity = 1; m.envMapIntensity = 0; if (m.sheenColor) m.sheenColor.setRGB(0, 0, 0); m.specularIntensity = 0; m.roughness = 1; m.metalness = 0; m.side = side; m.needsUpdate = true; return m; };
  const meshes = [];
  for (const p of [vm.root, vm.foreR, vm.foreL, vm.upR, vm.upL, vm.elR, vm.elL].filter(Boolean)) p.traverse((o) => { if (o.isMesh && o.material && !Array.isArray(o.material) && o.visible) meshes.push(o); });
  for (const o of meshes) {
    if (!o.material.color || !o.material.emissive) { o.visible = false; continue; }
    const n = o.material.name, src = o.material;
    if (n === 'sleeve' || n === 'glove') {
      const front = n === 'sleeve' ? [0, 255, 0] : under(o, vm.handL) ? [255, 0, 0] : [255, 255, 0];
      o.material = mk(src, front, 0);   // 앞면
      const twin = new o.constructor(o.geometry, mk(src, n === 'sleeve' ? [255, 0, 255] : [255, 140, 0], 1));   // 뒷면(안쪽)
      if (o.isSkinnedMesh) twin.bind(o.skeleton, o.bindMatrix);   // 장갑은 뼈대로 휘는 메시다. 같은 뼈대에 묶는다
      twin.name = 'cuffview-back'; twin.frustumCulled = false; o.add(twin);
    } else o.material = mk(src, [0, 0, 255], src.side);
  }
  window.__bc.vmView({ fp: true, raw: true });
});
if (weapon === 'pistol') { await page.keyboard.down('Digit2'); await step(2); await page.keyboard.up('Digit2'); await step(60); }
if (act === 'reload') { await page.keyboard.down('KeyR'); await step(2); await page.keyboard.up('KeyR'); }
if (act === 'fire') await page.evaluate(() => window.__bc.vmTune({ alert: 1, carry: 0 }));
const rows = []; let worst = null;
for (let f = 2; f <= frames; f += every) {
  await step(every);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const shot = await page.screenshot({ type: 'png' });
  const raw = await sharp(shot).raw().toBuffer({ resolveWithObject: true });
  const dt = raw.data, ch = raw.info.channels, px = raw.info.width * raw.info.height;
  const c = { sleeveOut: 0, sleeveIn: 0, gloveL: 0, gloveR: 0, gloveIn: 0, gun: 0 };
  for (let i = 0; i < dt.length; i += ch) {
    const R = dt[i], G = dt[i + 1], B = dt[i + 2];
    if (R > 200 && B > 200 && G < 60) c.sleeveIn++;
    else if (G > 200 && R < 60 && B < 60) c.sleeveOut++;
    else if (R > 200 && G > 100 && G < 180 && B < 60) c.gloveIn++;
    else if (R > 200 && G < 60 && B < 60) c.gloveL++;
    else if (R > 200 && G > 200 && B < 60) c.gloveR++;
    else if (B > 200 && R < 60 && G < 60) c.gun++;
  }
  for (const k in c) c[k] = +(c[k] / px * 100).toFixed(3);
  // 손목 축(손 좌표 +z, 손바닥 → 손목)과 팔뚝 축(손목 → 팔꿈치)이 벌어진 각도, 재장전 진행
  const geo = await page.evaluate(() => {
    const vm = window.__bc.game().vm, R = vm.reload;
    const deg = (a, b) => +(Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * 180 / Math.PI).toFixed(1);
    const one = (hand, cuff, elbow) => {
      const w = hand.localToWorld(hand.position.clone().set(0, 0, cuff));
      const back = hand.localToWorld(hand.position.clone().set(0, 0, cuff + 0.1)).sub(w).normalize();
      const fore = elbow.clone().sub(w).normalize();
      // 렌즈(카메라)에서 손목으로 가는 방향과 팔뚝 축(팔꿈치 → 손목)의 각도: 작을수록 소맷부리가 렌즈를 향한다
      const toCam = window.__bc.game().camera.getWorldPosition(w.clone()).sub(w).normalize();
      return { bend: deg(back, fore), lens: deg(fore.clone().negate(), toCam) };
    };
    const L = one(vm.handL, vm.cuffL ?? 0.042, vm.elbowW[1]), Rr = one(vm.handR, 0.042, vm.elbowW[0]);
    return { u: R ? +(R.t / R.dur).toFixed(3) : null, wristBend: L.bend, cuffToLens: L.lens, wristBendR: Rr.bend, cuffToLensR: Rr.lens };
  });
  const row = { f, ...geo, ...c }; rows.push(row);
  if (!worst || row.sleeveIn + row.gloveIn > worst.sleeveIn + worst.gloveIn) { worst = row; if (pngDir) { fs.mkdirSync(pngDir, { recursive: true }); fs.writeFileSync(path.join(pngDir, 'cuff-worst.png'), shot); } }
}
await L.browser.close();
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ dist: path.resolve(dist), view, rows, errors }, null, 1));
for (const r of rows) console.log(`f${String(r.f).padStart(3)} u ${r.u ?? '-'} 손목 꺾임 L ${r.wristBend}° R ${r.wristBendR}° 소맷부리-렌즈 L ${r.cuffToLens}° R ${r.cuffToLensR}° | 소매 안 ${r.sleeveIn}% 장갑 안 ${r.gloveIn}% 소매 ${r.sleeveOut}% 왼손 ${r.gloveL}% 총 ${r.gun}%`);
console.log(`가장 많이 보인 프레임: f${worst.f} (u ${worst.u}) 소매 안 ${worst.sleeveIn}% 장갑 안 ${worst.gloveIn}%${errors.length ? ` 페이지 오류 ${errors.length}` : ''}`);
console.log('저장: ' + out);
