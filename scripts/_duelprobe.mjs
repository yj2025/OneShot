// 교전 표(3단계 ④)를 살펴본다. node scripts/_duelprobe.mjs [n] [시드] [JSON 옵션]
import { launch, openGame, clickStart } from './lib.mjs';
const n = +(process.argv[2] || 12), seed = +(process.argv[3] || 1), extra = JSON.parse(process.argv[4] || '{}');
const L = await launch({ width: 640, height: 360 });
const { page } = await openGame(L.context, `test=1&clock=manual&seed=${seed}`);
await clickStart(page);
const t0 = Date.now();
const R = await page.evaluate(([n, seed, extra]) => window.__bc.ai('duel', { n, seed, ...extra }), [n, seed, extra]);
console.log(`걸린 시간 ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log('상황+거리  판 승/패/비김  승률  처음본뒤쓰러짐(중앙)  1초안에쓰러짐  봇명중률  내명중률  끝(중앙)  봇봄  첫피격');
for (const [k, v] of Object.entries(R.table)) console.log(`${k.padEnd(9)} ${String(v.n).padStart(3)}  ${v.win}/${v.lose}/${v.draw}  ${v.winRate}  ${v.deathAfterSeen?.toFixed(2) ?? '-'}  ${v.quickDeath}  ${v.botAcc}  ${v.acc}  ${v.endT}  ${v.seenT}  ${v.firstHit}`);
if (R.trace?.length) for (const x of R.trace) console.log('T', JSON.stringify(x));
if (process.env.ROWS) for (const r of R.rows) console.log(JSON.stringify(r));
await L.browser.close();
