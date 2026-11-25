// 손목 꺾임 살펴보기(2026-11-25 소매 속 묶음): 카메라(가슴) 기준으로 두 손의 소맷부리 점, 장갑 축(손바닥 → 소맷부리), 그린 팔꿈치와 어깨,
// 장갑 축과 팔뚝(소맷부리 → 팔꿈치)이 벌어진 각을 적는다. 검사가 아니다
//   node scripts/_wristprobe.mjs [--view=0] [--dist=<html>] [--reload] [--pistol] [--frames=0,30,60,90]
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIST, launch, clickStart } from './lib.mjs';
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const view = arg('view', '0'), dist = arg('dist', DIST), frames = arg('frames', '0').split(',').map(Number);
const L = await launch({ width: 1280, height: 720 });
const page = await L.context.newPage();
await page.goto(pathToFileURL(path.resolve(dist)).href + `?test=1&clock=manual&seed=11&${view.includes(',') ? 'vp=' + view : 'view=' + view}`);
await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
await clickStart(page);
const step = (k) => page.evaluate((n) => window.__bc.step(n), k);
await step(150);
if (process.argv.includes('--pistol')) { await page.keyboard.down('Digit2'); await step(2); await page.keyboard.up('Digit2'); await step(60); }
if (process.argv.includes('--reload')) { await page.keyboard.down('KeyR'); await step(2); await page.keyboard.up('KeyR'); }
let at = 0;
for (const f of frames) {
  await step(Math.max(0, f - at)); at = f;
  const r = await page.evaluate(() => {
    const vm = window.__bc.game().vm, root = vm.root;
    const inv = root.quaternion.clone().invert();
    const loc = (v) => root.worldToLocal(v.clone());
    const f3 = (v) => [v.x, v.y, v.z].map((x) => +x.toFixed(3));
    const out = {};
    for (const [k, hand, cuff, el] of [['R', vm.handR, 0.042, vm.elbowW[0]], ['L', vm.handL, vm.cuffL ?? 0.042, vm.elbowW[1]]]) {
      const w = hand.localToWorld(hand.position.clone().set(0, 0, cuff));
      const u = hand.localToWorld(hand.position.clone().set(0, 0, cuff + 0.1)).sub(w).normalize().applyQuaternion(inv);
      const wl = loc(w), e = loc(el), fore = e.clone().sub(wl).normalize();
      const a = vm.armsDrawn[k];
      out[k] = { w: f3(wl), u: f3(u), e: f3(e), s: f3(a.s), bend: +(Math.acos(Math.max(-1, Math.min(1, u.dot(fore)))) * 180 / Math.PI).toFixed(1),
        uToLens: +(Math.acos(Math.max(-1, Math.min(1, u.dot(wl.clone().negate().normalize())))) * 180 / Math.PI).toFixed(1), ik: +vm.armsCam[k].ik.toFixed(2) };
    }
    return out;
  });
  for (const k of ['R', 'L']) console.log(`f${f} ${k} 손목 ${r[k].w} 장갑축 ${r[k].u} 팔꿈치 ${r[k].e} 어깨 ${r[k].s} 꺾임 ${r[k].bend}° 장갑축-렌즈 ${r[k].uToLens}° ik ${r[k].ik}`);
}
await L.browser.close();
