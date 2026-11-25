// 받침손 후보 비교(왼손 파지법 묶음, 2026-11-24): 후보마다 소총 낮춤·쏘기의 1인칭 화면과 왼손 가까이 보기를 한 줄로 모으고 팔 치수를 적는다. 검사가 아니다
//   node scripts/_gripview.mjs <후보.json> [출력.jpg] [--dist=<html>]
//   후보.json: [{ "name": "...", "grip": { back, dir, palm, t, f, elbow, bend } | null, "low": { b, r }, "fire": { b, r }, "tune": { vmTune에 더할 값 } }, ...]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { pathToFileURL } from 'node:url';
import { DIST, launch, clickStart } from './lib.mjs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const cands = JSON.parse(fs.readFileSync(args[0], 'utf8'));
const out = args[1] || 'out/dev/gripview.jpg';
const dist = (process.argv.find((a) => a.startsWith('--dist=')) || '').split('=')[1] || DIST;
const W = 960, H = 540, TW = 480, TH = 270;
const L = await launch({ width: W, height: H });
// 한 후보에 페이지 둘: 낮춤(마당, 1인칭 → 왼손 바깥·위·아래), 쏘기(방, 1인칭). vmView의 az는 +가 총의 오른쪽이다
const VIEWS = [['왼손 바깥', { side: 'L', az: -1.4, el: 0.15, d: 0.26 }], ['왼손 위', { side: 'L', az: 0.0, el: 0.9, d: 0.28 }], ['왼손 아래', { side: 'L', az: -0.3, el: -0.8, d: 0.26 }]];
const rows = [];
for (const c of cands) {
  const tiles = [];
  for (const [pose, view, alert] of [['낮춤', 0, 0], ['쏘기', 7, 1]]) {
    const page = await L.context.newPage();
    await page.goto(pathToFileURL(path.resolve(dist)).href + `?test=1&clock=manual&seed=11&view=${view}`);
    await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
    await clickStart(page);
    const step = (k) => page.evaluate((n) => window.__bc.step(n), k);
    await page.evaluate(({ c, alert }) => { const t = { alert, carry: 0, ...(c.tune || {}) }; if (c.low) t.low = c.low; if (c.fire) t.fire = c.fire; window.__bc.vmTune(t); if (c.grip !== undefined && window.__bc.vmGrip) window.__bc.vmGrip(c.grip); }, { c, alert });
    await step(180);
    const a = await page.evaluate(() => window.__bc.vmArms());
    const l = a.L, d = l.drawn;
    // 손목 꺾임: 그린 팔뚝 축(손목 → 팔꿈치)과 장갑 축(손바닥 → 소맷부리)의 각. 검사 (소2)와 같은 식(소매 속 2차, 2026-11-25)
    const bend = await page.evaluate(() => {
      const vm = window.__bc.game().vm, h = vm.handL, c = vm.cuffL ?? 0.042;
      const w = h.localToWorld(h.position.clone().set(0, 0, c)), ax = h.localToWorld(h.position.clone().set(0, 0, c + 0.1)).sub(w).normalize();
      return Math.acos(Math.max(-1, Math.min(1, ax.dot(vm.elbowW[1].clone().sub(w).normalize())))) * 180 / Math.PI;
    });
    console.log(`${c.name} ${pose}: 왼손목 ${l.w.join(',')} 어깨까지 ${l.reach} ik ${l.ik} 렌즈~팔뚝 ${l.near} | 그린 어깨 ${d.s.join(',')} 팔꿈치 ${d.e.join(',')} (팔꿈치-손목 높이 ${(d.e[1] - d.w[1]).toFixed(3)}) | 손목 꺾임 ${bend.toFixed(1)}°`);
    const shoot = async (label) => { await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); const b = await page.screenshot({ type: 'png' }); tiles.push({ b: await sharp(b).resize(TW, TH).toBuffer(), label: `${c.name} · ${pose} ${label}` }); };
    await page.evaluate(() => window.__bc.vmView(null)); await step(1); await shoot('1인칭');
    if (pose === '낮춤') for (const [label, vv] of VIEWS) { await page.evaluate((x) => window.__bc.vmView({ ...x }), vv); await step(40); await shoot(label); }
    await page.close();
  }
  rows.push(tiles);
}
await L.browser.close();
const cols = 5;
const comp = [];
rows.forEach((tiles, r) => tiles.forEach((t, i) => {
  comp.push({ input: t.b, left: i * TW, top: r * (TH + 20) + 20 });
  comp.push({ input: Buffer.from(`<svg width="${TW}" height="20"><rect width="${TW}" height="20" fill="#000"/><text x="6" y="15" font-size="13" fill="#fff" font-family="sans-serif">${t.label}</text></svg>`), left: i * TW, top: r * (TH + 20) });
}));
fs.mkdirSync(path.dirname(out), { recursive: true });
await sharp({ create: { width: cols * TW, height: rows.length * (TH + 20), channels: 3, background: '#000' } }).composite(comp).jpeg({ quality: 82 }).toFile(out);
console.log('저장: ' + out);
