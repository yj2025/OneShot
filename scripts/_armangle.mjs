// 렌즈에서 본 팔뚝의 각(장갑 묶음 2026-11-25, 검사가 아니다): 렌즈 → 손목 선과 팔뚝(팔꿈치 → 손목)이 이루는 각. 0°면 팔뚝을 길이 방향으로 보아 손이 소매 뒤에 숨는다
//   node scripts/_armangle.mjs [--dist=<html>] [--tune={...}]
import { launch, openGame, clickStart } from './lib.mjs';
const dist = (process.argv.find((a) => a.startsWith('--dist=')) || '').split('=')[1];
if (dist) process.env.BC_DIST = dist;
const tuneArg = (process.argv.find((a) => a.startsWith('--tune=')) || '').slice(7);
const extra = tuneArg ? JSON.parse(tuneArg) : {};
const L = await launch({ width: 960, height: 540 });
const CASES = [['소총 낮춤 마당', 0, 'rifle', 0], ['소총 낮춤 복도', 2, 'rifle', 0], ['소총 쏘기 방', 7, 'rifle', 1], ['권총 쏘기', 12, 'pistol', 1]];
const deg = (a, b) => { const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2], n = Math.hypot(...a) * Math.hypot(...b); return Math.acos(Math.min(1, Math.max(-1, d / n))) * 180 / Math.PI; };
for (const [name, view, wpn, alert] of CASES) {
  const g = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}`); const P = g.page; await clickStart(P);
  const step = (k) => P.evaluate((n) => window.__bc.step(n), k);
  if (wpn === 'pistol') { await P.keyboard.down('Digit2'); await step(2); await P.keyboard.up('Digit2'); }
  await P.evaluate((a) => window.__bc.vmTune(a), { alert, carry: 0, ...extra });
  await step(156);
  const A = await P.evaluate(() => window.__bc.vmArms());
  const row = ['L', 'R'].map((k) => {
    const { e, w } = A[k].drawn; const fore = [w[0] - e[0], w[1] - e[1], w[2] - e[2]];
    return `${k} 각 ${deg(w, fore).toFixed(0)}° 손목 ${Math.hypot(...w).toFixed(2)} m`;
  });
  console.log(`${name}: ${row.join(' · ')}`);
  await P.close();
}
await L.browser.close();
