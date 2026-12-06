// 사람이 들어 볼 소리를 WAV로 뽑는다(2026-12-06 재장전 소리 다시 만들기). 게임과 같은 오프라인 렌더링(audioTest)의 마이크 사슬 뒤 소리다.
// 사용: node scripts/wav.mjs <출력 폴더> [이름 정규식, 기본 ^reload_] — BC_DIST로 빌드를 고른다. 각 소리를 <이름>.wav(48 kHz, 16비트, 모노)로 쓰고,
//  모두 이어 붙인 all.wav(사이 0.6초 쉼)도 쓴다
import fs from 'node:fs';
import path from 'node:path';
import { launch, openGame } from './lib.mjs';
const [outDir = 'out/wav', pattern = '^reload_'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const L = await launch({ width: 640, height: 360 });
const g = await openGame(L.context, 'test=1');
await g.page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 180000 });
const stats = await g.page.evaluate((p) => window.__bc.audioTest({ capture: p }), pattern);
const names = stats.sounds.map((s) => s.name).filter((n) => new RegExp(pattern).test(n));
const SR = 48000;
const wav = (x) => { const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2); return b; };
const all = [];
for (const n of names) {
  const x = await g.page.evaluate((k) => window.__bc.captured(k), n);
  if (!x) continue;
  fs.writeFileSync(path.join(outDir, n + '.wav'), wav(x));
  for (const v of x) all.push(v);
  for (let i = 0; i < SR * 0.6; i++) all.push(0);
  console.log(`${n}.wav ${(x.length / SR).toFixed(2)}초`);
}
fs.writeFileSync(path.join(outDir, 'all.wav'), wav(all));
console.log(`all.wav ${(all.length / SR).toFixed(1)}초 → ${outDir}`);
await L.browser.close();
