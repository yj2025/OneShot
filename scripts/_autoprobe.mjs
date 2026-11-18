// 자동 플레이가 마지막 봇을 못 찾는 판을 들여다본다(3단계 ②). node scripts/_autoprobe.mjs <시드,...> [초]
import { launch, openGame, clickStart, makeMouse, makeAutoPilot, sleep } from './lib.mjs';
const seeds = (process.argv[2] || '7').split(','), LIMIT = +(process.argv[3] || 150) * 1000;
const W = 1280, H = 720;
const L = await launch({ width: W, height: H });
async function run(seed) {
  // '시드:판' 꼴이면 그 판의 배치로 시작한다(판 번호는 다시 시작할 때마다 오른다)
  const [sd, rd = 0] = String(seed).split(':').map(Number);
  const { page } = await openGame(L.context, `test=1&seed=${sd}`);
  await clickStart(page);
  for (let i = 0; i < rd; i++) await page.evaluate(() => window.__bc.ai('layout', { rounds: 1, sim: 0.02 }));
  const mouse = makeMouse(page, W, H); await mouse.center();
  const pilot = makeAutoPilot(page, mouse);
  const t0 = Date.now(); let s, last = 0;
  while (Date.now() - t0 < LIMIT) {
    s = await pilot.step(Date.now() - t0);
    if (s.phase === 'won') break;
    if (Date.now() - last > 10000) {
      last = Date.now();
      const x = await page.evaluate(() => { const g = window.__bc; const st = g.state(); return { p: [st.player.x, st.player.z].map((v) => +v.toFixed(1)), round: g.layoutStats().round, plan: g.autoplan(), bots: st.bots.filter((b) => b.alive).map((b) => [+b.x.toFixed(1), +b.z.toFixed(1), b.state]) }; });
      if (s.kills >= 3) console.log('  계획', JSON.stringify(x.plan));
      if (process.env.DIAG && s.kills >= 2) console.log('진단', JSON.stringify(await page.evaluate(() => window.__bc.diag && window.__bc.diag())));
      console.log(`seed ${seed} ${((Date.now() - t0) / 1000).toFixed(0)}s 판 ${x.round} 제압 ${s.kills} 사망 ${s.stats.deaths} 플레이어 ${x.p} 계획 ${x.plan.mode} 남은 봇 ${JSON.stringify(x.bots)}`);
    }
    await sleep(30);
  }
  await pilot.releaseAll();
  console.log(`seed ${seed} 끝: ${s.phase} ${((Date.now() - t0) / 1000).toFixed(0)}s 제압 ${s.kills} 사망 ${s.stats.deaths}`);
  await page.close();
}
await Promise.all(seeds.map(run));
await L.browser.close();
