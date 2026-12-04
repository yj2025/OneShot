// 다가오는 봇(2026-12-03)을 살펴본다. node scripts/_approachprobe.mjs [판 수] [시드] [JSON 옵션]. BC_DIST로 얼려 둔 빌드를 연다
//  판마다 따로 부른다(한 번에 여러 판을 돌리면 감시 시간을 넘는다). 판 번호는 이어진다(같은 시드면 같은 배치 순서)
import { launch, openGame, clickStart } from './lib.mjs';
const rounds = +(process.argv[2] || 8), seed = +(process.argv[3] || 11), extra = JSON.parse(process.argv[4] || '{}');
const L = await launch({ width: 640, height: 360 });
const { page } = await openGame(L.context, `test=1&clock=manual&seed=${seed}`);
await clickStart(page);
const t0 = Date.now(), D = [];
for (let k = 0; k < rounds; k++) D.push((await page.evaluate((extra) => window.__bc.ai('approach', { ...extra, rounds: 1 }), extra)).detail[0]);
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
console.log(`걸린 시간 ${((Date.now() - t0) / 1000).toFixed(0)} s, 시드 ${seed}, 판 ${rounds}, 옵션 ${JSON.stringify(extra)}`);
console.log(`몰림(10초 창 안 최대) 최대 ${Math.max(...D.map((o) => o.bunch))}, 중앙 ${med(D.map((o) => o.bunch))}, 3명 이상인 판 ${D.filter((o) => o.bunch >= 3).length} / 동시에 본 봇 최대 ${Math.max(...D.map((o) => o.maxSee))}, 3명 이상인 판 ${D.filter((o) => o.maxSee >= 3).length}, 2명 이상인 판 ${D.filter((o) => o.maxSee >= 2).length}`);
console.log(`첫 닿음 중앙 ${med(D.map((o) => o.first ?? 999))} s / 닿은 봇 최소 ${Math.min(...D.map((o) => o.reached))} / 30초 안 피격 중앙 ${med(D.map((o) => o.hits30))} / 빠르기 중앙 ${med(D.map((o) => o.speed))} m/s / 다 쓰러뜨림 ${D.filter((o) => o.clearT !== null).length}판, 시간 중앙 ${med(D.map((o) => o.clearT ?? 999))} s / 경계하고 오지 않은 봇 ${D.reduce((s, o) => s + o.stall, 0)}`);
for (const o of D) console.log(`  출발 ${o.start} 역할 ${o.roles.join(',')} 닿음 ${o.arrive.map((a) => a ?? '-').join('/')} 몰림 ${o.bunch} 동시 ${o.maxSee} 30초피격 ${o.hits30} 빠르기 ${o.speed} 끝 ${o.clearT ?? '-'} 경계만 ${o.stall}`);
await L.browser.close();
