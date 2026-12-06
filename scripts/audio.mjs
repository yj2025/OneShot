// npm run audio: 소리를 오프라인으로 렌더링해 통계를 out/audio.json에 저장하고 공간·재질 차이를 수치로 확인
import fs from 'node:fs';
import path from 'node:path';
import { OUT, ensureDir, build, launch, openGame } from './lib.mjs';
import { audioChecks } from './audiochecks.mjs';

if (!process.argv.includes('--nobuild')) build();
const L = await launch({ width: 640, height: 360 });
const { page, errors } = await openGame(L.context, 'test=1&seed=3');
const stats = await page.evaluate(() => window.__bc.audioTest());
await L.browser.close();

const checks = audioChecks(stats, errors);

ensureDir(OUT);
fs.writeFileSync(path.join(OUT, 'audio.json'), JSON.stringify({ sampleRate: stats.sampleRate, bands: stats.bands, sounds: stats.sounds, pathCheck: stats.pathCheck, checks, measuredAt: new Date().toISOString() }, null, 2));
for (const s of stats.sounds) console.log(`  ${s.name.padEnd(24)} ${String(s.durationMs).padStart(5)} ms  peak ${s.peakDb} dB  rms ${s.rmsDb} dB  tail ${s.tailMs} ms  centroid ${s.centroidHz} Hz${s.clipped ? '  CLIP' : ''}`);
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`);
process.exit(checks.every(c => c.ok) ? 0 : 1);
