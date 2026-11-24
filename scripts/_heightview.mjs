// 총 높이 후보 비교(총 높이 실험 묶음, 2026-11-25): 후보마다 소총 낮춤·쏘기 자세의 1인칭 화면을 한 줄로 모으고,
// 그린 받침팔의 팔꿈치와 손목 높이, 화면에서 받침손(왼손 장갑)·오른손 장갑·소매·총이 차지하는 비율을 적는다. 검사가 아니다
//   node scripts/_heightview.mjs <후보.json> [출력.jpg] [--dist=<html>]
//   후보.json: [{ "name": "...", "low": { "b": [x,y,z], "r": [x,y,z] }, "fire": { ... }, "grip": { "elbow": [...], "bend": [...] } }, ...]
//   low·fire·grip을 빼면 지금 자세 표를 쓴다. 좌표는 카메라(가슴) 기준 m, x 오른쪽, y 위, z 뒤
//   "only": "low" | "fire"로 그 자세의 시점만 그린다(--views=10:0,9:0으로 시점을 고를 수도 있다). "ikL": 0~1로 받침팔을 실제 어깨에서 푸는 무게를 정한다
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { pathToFileURL } from 'node:url';
import { DIST, launch, clickStart } from './lib.mjs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const cands = JSON.parse(fs.readFileSync(args[0], 'utf8'));
const out = args[1] || 'out/dev/heightview.jpg';
const dist = (process.argv.find((a) => a.startsWith('--dist=')) || '').split('=')[1] || DIST;
const W = 1280, H = 720, TW = 480, TH = 270;
const L = await launch({ width: W, height: H });
// [이름, 시점, 경계(0 낮춤, 1 쏘기)]
let VIEWS = [['낮춤 마당', 0, 0], ['낮춤 복도', 2, 0], ['쏘기 방', 7, 1], ['쏘기 마당', 0, 1]];
// --views=10:0,9:0 처럼 시점(main.js VIEWS의 번호)과 경계(0 낮춤, 1 쏘기)를 골라 그 시점만 그린다
const vArg = (process.argv.find((a) => a.startsWith('--views=')) || '').split('=')[1];
if (vArg) VIEWS = vArg.split(',').map((t) => { const [v, al] = t.split(':').map(Number); return [`시점 ${v} ${al ? '쏘기' : '낮춤'}`, v, al || 0]; });
const rows = [], table = [];
for (const c of cands) {
  const tiles = [];
  for (const [label, view, alert] of VIEWS.filter((v) => !c.only || (c.only === 'low' ? v[2] === 0 : v[2] === 1))) {
    const page = await L.context.newPage();
    await page.goto(pathToFileURL(path.resolve(dist)).href + `?test=1&clock=manual&seed=11&view=${view}`);
    await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
    await clickStart(page);
    const step = (k) => page.evaluate((n) => window.__bc.step(n), k);
    await page.evaluate(({ c, alert }) => {
      const t = { alert, carry: 0 }; if (c.low) t.low = c.low; if (c.fire) t.fire = c.fire; if (c.ikL !== undefined) t.ikL = c.ikL;
      window.__bc.vmTune(t); if (c.grip && window.__bc.vmGrip) window.__bc.vmGrip(c.grip);
    }, { c, alert });
    await step(180);
    const a = await page.evaluate(() => window.__bc.vmArms());
    const d = a.L.drawn;
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const shot = await page.screenshot({ type: 'png' });
    tiles.push({ b: await sharp(shot).resize(TW, TH).toBuffer(), label: `${c.name} · ${label}` });
    // 색칠: 왼손 장갑 빨강, 오른손 장갑 노랑, 소매 초록, 총(나머지 뷰모델) 파랑. 렌즈·센서 효과 없이 그린다
    await page.evaluate(() => {
      const g = window.__bc.game(), vm = g.vm;
      const under = (o, anc) => { for (let x = o; x; x = x.parent) if (x === anc) return true; return false; };
      const mk = (src, rgb) => { const m = src.clone(); m.vertexColors = false; m.map = null; m.normalMap = null; m.color.setRGB(0, 0, 0); m.emissive && m.emissive.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255); m.emissiveIntensity = 1; m.envMapIntensity = 0; if (m.sheenColor) m.sheenColor.setRGB(0, 0, 0); m.specularIntensity = 0; m.roughness = 1; m.metalness = 0; m.needsUpdate = true; return m; };
      const parts = [vm.root, vm.foreR, vm.foreL, vm.upR, vm.upL, vm.elR, vm.elL].filter(Boolean);
      for (const p of parts) p.traverse((o) => {
        if (!o.isMesh || !o.material || Array.isArray(o.material) || !o.visible) return;
        if (!o.material.color || !o.material.emissive) { o.visible = false; return; }
        const n = o.material.name;
        const rgb = n === 'glove' ? (under(o, vm.handL) ? [255, 0, 0] : [255, 255, 0]) : n === 'sleeve' ? [0, 255, 0] : [0, 0, 255];
        o.material = mk(o.material, rgb);
      });
      window.__bc.vmView({ fp: true, raw: true });
    });
    await step(1);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const raw = await sharp(await page.screenshot({ type: 'png' })).raw().toBuffer({ resolveWithObject: true });
    let gl = 0, gr = 0, sl = 0, gun = 0; const px = raw.info.width * raw.info.height, ch = raw.info.channels, dt = raw.data;
    let gx = 0, gy = 0;
    for (let i = 0; i < dt.length; i += ch) {
      const R = dt[i], G = dt[i + 1], B = dt[i + 2];
      if (R > 200 && G < 60 && B < 60) { gl++; const k = i / ch; gx += k % raw.info.width; gy += Math.floor(k / raw.info.width); }
      else if (R > 200 && G > 200 && B < 60) gr++;
      else if (G > 200 && R < 60 && B < 60) sl++;
      else if (B > 200 && R < 60 && G < 60) gun++;
    }
    const pc = (k) => +(k / px * 100).toFixed(2);
    const row = {
      cand: c.name, view: label, gloveL: pc(gl), gloveR: pc(gr), sleeve: pc(sl), gun: pc(gun),
      gloveLAt: gl ? [+(gx / gl / raw.info.width).toFixed(2), +(gy / gl / raw.info.height).toFixed(2)] : null,
      elbowAboveWrist: +(d.e[1] - d.w[1]).toFixed(3), ikL: a.L.ik, reachL: a.L.reach, wristL: a.L.w,
    };
    table.push(row);
    console.log(`${c.name} ${label}: 왼손 장갑 ${row.gloveL}% (화면 ${row.gloveLAt}) 오른손 장갑 ${row.gloveR}% 소매 ${row.sleeve}% 총 ${row.gun}% | 그린 왼팔 팔꿈치-손목 높이 ${row.elbowAboveWrist} m, ik ${row.ikL}, 어깨~손목 ${row.reachL} m, 손목 ${row.wristL.join(',')}`);
    await page.close();
  }
  rows.push(tiles);
}
await L.browser.close();
const cols = Math.max(...rows.map((t) => t.length)), comp = [];
rows.forEach((tiles, r) => tiles.forEach((t, i) => {
  comp.push({ input: t.b, left: i * TW, top: r * (TH + 20) + 20 });
  comp.push({ input: Buffer.from(`<svg width="${TW}" height="20"><rect width="${TW}" height="20" fill="#000"/><text x="6" y="15" font-size="13" fill="#fff" font-family="sans-serif">${t.label}</text></svg>`), left: i * TW, top: r * (TH + 20) });
}));
fs.mkdirSync(path.dirname(out), { recursive: true });
await sharp({ create: { width: cols * TW, height: rows.length * (TH + 20), channels: 3, background: '#000' } }).composite(comp).jpeg({ quality: 82 }).toFile(out);
fs.writeFileSync(out.replace(/\.jpg$/, '.json'), JSON.stringify(table, null, 1));
console.log('저장: ' + out);
