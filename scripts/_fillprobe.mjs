// 장면 패스의 GPU 시간이 어디서 나는지(4단계 ②): 정한 시점에서 물체 묶음을 하나씩 숨기며 장면 패스 GPU 시간을 잰다
// node scripts/_fillprobe.mjs [vp] [quality]
import { launch, openGame, clickStart } from './lib.mjs';
const vp = process.argv[2] || '0,16,0,0', quality = process.argv[3] || 'high';
const L = await launch({ width: 1920, height: 1080, channel: process.env.BC_CHANNEL || 'chromium' });
const { page } = await openGame(L.context, `test=1&clock=manual&seed=7&vp=${vp}&quality=${quality}`);
await clickStart(page);
await page.evaluate(() => window.__bc.step(60));
const out = await page.evaluate(async () => {
  const g = window.__bc.game(), T = async (n = 40) => { window.__bc.perfStart({ gpu: true }); g.perf.cpu = []; for (let i = 0; i < n; i++) { g.tick(1 / 60); if (i % 8 === 7) await new Promise((r) => setTimeout(r, 30)); } for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 60)); g.tick(0); } const ids = n; const r = window.__bc.perfStop().gpu.filter((x) => x[0] >= 4 && x[0] < ids - 1); const m = (k) => r.reduce((a, x) => a + (x[2][k] || 0), 0) / Math.max(1, r.length); return { scene: +m('장면').toFixed(2), total: +(r.reduce((a, x) => a + x[1], 0) / Math.max(1, r.length)).toFixed(2), n: r.length }; };
  const meshes = []; g.scene.traverse((o) => { if (o.isMesh || o.isInstancedMesh || o.isPoints) meshes.push(o); });
  const tri = (o) => { const gg = o.geometry; if (!gg) return 0; const n = gg.index ? gg.index.count / 3 : (gg.attributes.position?.count || 0) / 3; return n * (o.isInstancedMesh ? o.count : 1); };
  const mat = (o) => Array.isArray(o.material) ? o.material[0] : o.material;
  const groups = {
    'alphaTest 재질': (o) => (mat(o)?.alphaTest || 0) > 0,
    '투명 재질': (o) => !!mat(o)?.transparent,
    '양면 재질': (o) => mat(o)?.side === 2,
    '인스턴스': (o) => !!o.isInstancedMesh,
    '삼각형 5만 넘는 물체': (o) => tri(o) > 50000,
    '삼각형 5만 이하 물체': (o) => tri(o) <= 50000,
  };
  const base = await T(), res = { base, meshes: meshes.length };
  for (const [name, f] of Object.entries(groups)) {
    const hid = meshes.filter((o) => o.visible && f(o)); hid.forEach((o) => (o.visible = false));
    const t = await T(); hid.forEach((o) => (o.visible = true));
    res[name] = { 숨긴수: hid.length, 삼각형: Math.round(hid.reduce((a, o) => a + tri(o), 0)), 장면: t.scene, 줄어든: +(base.scene - t.scene).toFixed(2) };
  }
  // 가장 큰 물체 10개를 하나씩
  const big = meshes.filter((o) => o.visible).sort((a, b) => tri(b) - tri(a)).slice(0, 10);
  res.big = []; for (const o of big) { o.visible = false; const t = await T(24); o.visible = true; const m = mat(o); res.big.push({ 삼각형: Math.round(tri(o)), 재질: m?.type + (m?.alphaTest ? ' alphaTest' : '') + (m?.transparent ? ' 투명' : '') + (m?.side === 2 ? ' 양면' : ''), 자리: [o.position.x, o.position.y, o.position.z].map((v) => +v.toFixed(1)).join(','), 부모: o.parent?.type, 줄어든: +(base.scene - t.scene).toFixed(2) }); }
  return res;
});
console.log(JSON.stringify(out, null, 1));
await L.browser.close();
