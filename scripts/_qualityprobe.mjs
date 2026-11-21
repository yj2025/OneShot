// 품질 단계의 효과(4단계 ①): 같은 경로(?tour=1)를 큰 해상도에서 돌아 GPU가 바쁠 때 품질마다 프레임 시간이 얼마나 줄어드는지 본다.
// 그리고 메뉴에서 품질을 바꿨을 때 처음부터 그 품질로 불러온 것과 같은 일을 하는지(삼각형 수, 그리기 호출) 본다.
// node scripts/_qualityprobe.mjs [폭x높이] [초]
import { launch, openGame, clickStart, sleep } from './lib.mjs';
const [W, H] = (process.argv[2] || '3840x2160').split('x').map(Number), SEC = +(process.argv[3] || 12);
const L = await launch({ width: W, height: H });
console.log(`렌더러: ${L.renderer} (${L.mode}), ${W}x${H}`);
const info = (page) => page.evaluate(() => window.__bc.renderInfo());
const out = {};
for (const q of ['high', 'medium', 'low']) {
  const { page } = await openGame(L.context, `test=1&seed=5&tour=1&quality=${q}`);
  await clickStart(page); await sleep(1500);
  await page.evaluate(() => window.__bc.perfStart()); await sleep(SEC * 1000);
  const r = await page.evaluate(() => window.__bc.perfStop());
  const f = r.frames.slice().sort((a, b) => a - b), mean = f.reduce((a, b) => a + b, 0) / f.length;
  out[q] = { mean, p95: f[Math.floor(f.length * 0.95)], info: await info(page) };
  console.log(`${q}: 평균 ${mean.toFixed(2)} ms, p95 ${out[q].p95.toFixed(2)}, ${JSON.stringify(out[q].info)}`);
  await page.close();
}
console.log(`medium/high ${(out.medium.mean / out.high.mean).toFixed(2)}, low/high ${(out.low.mean / out.high.mean).toFixed(2)}`);
// 메뉴에서 high → low로 바꾼 경우
{
  const { page } = await openGame(L.context, `test=1&seed=5&tour=1&quality=high`);
  await clickStart(page); await sleep(800);
  await page.evaluate(() => window.__bc.setQuality('low'));
  await sleep(1500);
  await page.evaluate(() => window.__bc.perfStart()); await sleep(SEC * 1000);
  const r = await page.evaluate(() => window.__bc.perfStop());
  const f = r.frames.slice().sort((a, b) => a - b), mean = f.reduce((a, b) => a + b, 0) / f.length;
  console.log(`메뉴에서 high→low: 평균 ${mean.toFixed(2)} ms, ${JSON.stringify(await info(page))} (처음부터 low ${out.low.mean.toFixed(2)} ms)`);
}
await L.browser.close();
