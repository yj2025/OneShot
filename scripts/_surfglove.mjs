// 장갑 표면 층 살펴보기(장갑 형태 묶음, 2026-11-28): 검사 (표1)과 같은 장면, 같은 가리개, 같은 띠 1+2 세기를 재고,
// 표면 층을 끈 화면과 켠 화면의 장갑 밝기도 함께 적는다(표면 층이 장갑을 평균으로 밝히거나 어둡게 하는지). 검사가 아니다
//   node scripts/_surfglove.mjs [--rep=2]
import sharp from 'sharp';
import { launch, openGame, clickStart } from './lib.mjs';
const REP = +((process.argv.find((a) => a.startsWith('--rep=')) || '').split('=')[1] || 1);
// --dust=x,y,z,w: 먼지와 닳음 값(__bc.gloveDust). --shot=<접두사>: 켠 화면의 장갑 둘레를 저장
const DUST = (process.argv.find((a) => a.startsWith('--dust=')) || '').split('=')[1];
const SHOT = (process.argv.find((a) => a.startsWith('--shot=')) || '').split('=')[1];
const L = await launch({ width: 1280, height: 720 });
const blur = (Y, w, h) => {
  const k = [1, 4, 6, 4, 1], t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -2; i <= 2; i++) s += k[i + 2] * Y[y * w + Math.min(w - 1, Math.max(0, x + i))]; t[y * w + x] = s / 16; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -2; i <= 2; i++) s += k[i + 2] * t[Math.min(h - 1, Math.max(0, y + i)) * w + x]; o[y * w + x] = s / 16; }
  return o;
};
const band12 = (img, M0) => {
  let w = img.w, h = img.h, Y = img.Y, M = M0, mean = 0, n = 0; const e = [];
  for (let i = 0; i < Y.length; i++) if (M[i]) { mean += Y[i]; n++; }
  for (let lv = 0; lv < 3; lv++) {
    const b = blur(Y, w, h);
    if (lv > 0) { let s = 0, c = 0; for (let i = 0; i < Y.length; i++) if (M[i]) { s += Math.abs(Y[i] - b[i]); c++; } e.push(c > 30 ? s / c : NaN); }
    const w2 = w >> 1, h2 = h >> 1, Y2 = new Float32Array(w2 * h2), M2 = new Uint8Array(w2 * h2);
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { Y2[y * w2 + x] = b[2 * y * w + 2 * x]; M2[y * w2 + x] = M[2 * y * w + 2 * x] & M[2 * y * w + 2 * x + 1] & M[(2 * y + 1) * w + 2 * x] & M[(2 * y + 1) * w + 2 * x + 1]; }
    Y = Y2; M = M2; w = w2; h = h2;
  }
  return { e: e[0] + e[1], e1: e[0], e2: e[1], mean: n ? mean / n : NaN, n };
};
const luma = ({ data, info }) => { const Y = new Float32Array(info.width * info.height); for (let i = 0, j = 0; i < Y.length; i++, j += info.channels) Y[i] = 0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2]; return { Y, w: info.width, h: info.height }; };
const CASES = [['방 소총 낮춤', 7, 0], ['마당 소총 쏘기', 0, 1], ['권총', 12, 0]];
for (const [name, view, alert] of CASES) {
  const g = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}`), Q = g.page; await clickStart(Q);
  if (alert) await Q.evaluate((a) => window.__bc.vmTune({ alert: a, carry: 0 }), alert);
  await Q.evaluate(() => window.__bc.step(179));
  if (DUST) await Q.evaluate((v) => window.__bc.gloveDust(v), DUST.split(',').map(Number));
  const set = (o) => Q.evaluate((o) => {
    const vm = window.__bc.game().vm, mats = new Set();
    for (const p of [vm.root, vm.foreR, vm.foreL, vm.upR, vm.upL, vm.elR, vm.elL].filter(Boolean)) p.traverse((x) => { if (x.isMesh && x.material && !Array.isArray(x.material)) mats.add(x.material); });
    for (const m of mats) {
      if (m.name !== 'sleeve' && m.name !== 'glove') continue;
      if (o.surf !== undefined) {
        if (!m.userData.n0) m.userData.n0 = m.normalScale.clone();
        if (o.surf) m.normalScale.copy(m.userData.n0); else m.normalScale.set(0, 0);
        if (m.userData.surf) m.userData.surf.value = o.surf ? 1 : 0;
      }
      if (o.paint) {
        const c = o.paint[m.name === 'sleeve' ? 0 : 1];
        m.map = null; m.normalMap = null; m.vertexColors = false; m.color.setRGB(0, 0, 0); m.envMapIntensity = 0;
        if (m.sheenColor) m.sheenColor.setRGB(0, 0, 0); m.specularIntensity = 0;
        if (m.userData.surf) m.userData.surf.value = 0;
        m.emissive.setRGB(c[0], c[1], c[2]); m.emissiveIntensity = 0.6; m.needsUpdate = true;
      }
    }
  }, o);
  const raw = async () => {
    await Q.evaluate(() => window.__bc.step(1)); await Q.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    return sharp(await Q.screenshot({ type: 'png' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  };
  const frames = [];
  let shotBuf = null;
  for (let r = 0; r < REP; r++) {
    await set({ surf: false }); frames.push(['off', luma(await raw())]);
    await set({ surf: true }); const rb = await raw(); frames.push(['on', luma(rb)]);
    if (SHOT && !shotBuf) shotBuf = await sharp(rb.data, { raw: { width: rb.info.width, height: rb.info.height, channels: rb.info.channels } }).png().toBuffer();
  }
  await set({ surf: false }); frames.push(['off', luma(await raw())]);
  await Q.evaluate(() => window.__bc.postTune({ uDofK: 0, uDQ: 0, uSharp: 0, uNoise: 0, uFB: 0 }));
  await set({ paint: [[0, 1, 0], [1, 0, 0]] }); const A = await raw();
  await set({ paint: [[1, 0, 0], [0, 1, 0]] }); const B = await raw();
  await Q.close();
  const W = A.info.width, H = A.info.height, ch = A.info.channels, MG = new Uint8Array(W * H);
  const grn = (d, j) => d[j + 1] > d[j] + 25 && d[j + 1] > d[j + 2] + 25, red = (d, j) => d[j] > d[j + 1] + 25 && d[j] > d[j + 2] + 25;
  for (let i = 0, j = 0; i < W * H; i++, j += ch) if (red(A.data, j) && grn(B.data, j)) MG[i] = 1;
  let a = MG; for (let k = 0; k < 3; k++) { const b = new Uint8Array(W * H); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; b[i] = a[i] & a[i - 1] & a[i + 1] & a[i - W] & a[i + W]; } a = b; }
  const res = frames.map(([k, f]) => [k, band12(f, a)]);
  const avg = (k, f) => { const v = res.filter((r) => r[0] === k).map((r) => r[1][f]); return v.reduce((x, y) => x + y, 0) / v.length; };
  const onE = avg('on', 'e'), offE = avg('off', 'e'), onM = avg('on', 'mean'), offM = avg('off', 'mean');
  if (SHOT) {
    let x0 = W, y0 = H, x1 = 0, y1 = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (MG[y * W + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const pad = 20; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
    await sharp(shotBuf).extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }).toFile(`${SHOT}-${view}.png`);
  }
  console.log(`${name} 장갑: rel ${((onE - offE) / onM * 100).toFixed(2)}%  띠1+2 ${offE.toFixed(2)} → ${onE.toFixed(2)} (띠1 ${avg('off', 'e1').toFixed(2)}→${avg('on', 'e1').toFixed(2)}, 띠2 ${avg('off', 'e2').toFixed(2)}→${avg('on', 'e2').toFixed(2)})  밝기 ${offM.toFixed(1)} → ${onM.toFixed(1)} (${((onM / offM - 1) * 100).toFixed(1)}%)  ${res[0][1].n}화소`);
}
await L.browser.close();
