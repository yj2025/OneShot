// 고정 시점 열두 장만 빨리 찍는다(고무찰흙 인상 묶음, 2026-11-25). npm run shots와 같은 시점·시드·자리 잡기(156프레임)·크기다.
// 살펴보기 빌드를 견줄 때 쓴다(BC_DIST로 빌드를 고른다). 검사가 아니다
//   BC_DIST=out/dev/clay/p1.html node scripts/_detailshots.mjs <출력 폴더> [--views=0,2,3] [--post={__bc.postTune 값}]
import fs from 'node:fs';
import path from 'node:path';
import { launch, openGame, clickStart } from './lib.mjs';

const out = process.argv[2];
if (!out) { console.error('출력 폴더를 준다'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const pick = (process.argv.find((a) => a.startsWith('--views=')) || '').split('=')[1];
const POST = (() => { const a = process.argv.find((x) => x.startsWith('--post=')); return a ? JSON.parse(a.slice(7)) : null; })();
// --mat={"normal":2,"lc":0.6,"r":6}: 살펴보기. 장면의 모든 재질에서 노멀 세기를 normal배로, 색 텍스처(캔버스)에 반지름 r화소의 국소 대비를 lc만큼 더한다
const MAT = (() => { const a = process.argv.find((x) => x.startsWith('--mat=')); return a ? JSON.parse(a.slice(6)) : null; })();
let VIEWS = [
  ['01-yard', 0], ['02-entrance', 1], ['03-corridor', 2], ['04-hall-windows', 3],
  ['05-office-fluorescent', 4], ['06-loading-dock-stairs', 5], ['07-doorway-to-yard', 6], ['08-bot-in-room', 7],
  ['12-close-doorway', 9], ['13-close-floor', 10], ['14-close-wall', 11], ['15-close-pistol', 12],
];
if (pick) VIEWS = VIEWS.filter(([, v]) => pick.split(',').map(Number).includes(v));
const L = await launch({ width: 1280, height: 720 });
console.log(`렌더러: ${L.renderer} (${L.mode})`);
for (const [name, v] of VIEWS) {
  const { page } = await openGame(L.context, `test=1&clock=manual&seed=11&view=${v}`);
  await clickStart(page);
  if (POST) await page.evaluate((o) => window.__bc.postTune(o), POST);
  if (MAT) console.log(await page.evaluate((cfg) => {
    const g = window.__bc.game(), seenM = new Set(), seenT = new Set(); let nN = 0, nT = 0, skip = 0;
    const lc = (cv) => {
      const ctx = cv.getContext && cv.getContext('2d'); if (!ctx) { skip++; return; }
      const w = cv.width, h = cv.height, im = ctx.getImageData(0, 0, w, h), d = im.data, r = cfg.r || 6;
      const blur = (src) => { const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
        for (let y = 0; y < h; y++) { let acc = 0; for (let x = -r; x <= r; x++) acc += src[y * w + ((x % w) + w) % w];
          for (let x = 0; x < w; x++) { tmp[y * w + x] = acc / (2 * r + 1); acc += src[y * w + (x + r + 1) % w] - src[y * w + ((x - r) % w + w) % w]; } }
        for (let x = 0; x < w; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += tmp[(((y % h) + h) % h) * w + x];
          for (let y = 0; y < h; y++) { out[y * w + x] = acc / (2 * r + 1); acc += tmp[((y + r + 1) % h) * w + x] - tmp[(((y - r) % h + h) % h) * w + x]; } }
        return out; };
      for (let c = 0; c < 3; c++) {
        const ch = new Float32Array(w * h); for (let i = 0; i < w * h; i++) ch[i] = d[i * 4 + c];
        const b1 = blur(blur(ch));
        for (let i = 0; i < w * h; i++) d[i * 4 + c] = Math.max(0, Math.min(255, ch[i] + cfg.lc * (ch[i] - b1[i])));
      }
      ctx.putImageData(im, 0, 0); nT++;
    };
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
        if (!m || seenM.has(m)) continue; seenM.add(m);
        if (cfg.normal && m.normalMap && m.normalScale) { m.normalScale.multiplyScalar(cfg.normal); nN++; }
        if (cfg.lc && m.map && !seenT.has(m.map)) { seenT.add(m.map); if (m.map.image) { lc(m.map.image); m.map.needsUpdate = true; } }
      }
    });
    return `재질 ${seenM.size}, 노멀 ${nN}, 색 텍스처 ${nT}, 캔버스 아님 ${skip}`;
  }, MAT));
  await page.evaluate((n) => window.__bc.step(n), 156);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  await page.close();
}
await L.browser.close();
console.log(`저장: ${out} (${VIEWS.length}장)`);
