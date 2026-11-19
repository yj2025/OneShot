// 화면 회귀 확인(3단계 ③): 기준선의 정지 화면과 연속 프레임 묶음이 지금 out/shots/와 화소 단위로 얼마나 다른지 잰다.
// 수동 시계라 같은 빌드는 같은 화면을 찍는다. 사용: node scripts/_shotdiff.mjs <기준선 이름>
// 출력: 파일마다 평균 절대 차이(0~255)와 8 넘게 다른 화소 비율, 그리고 가장 다른 파일
import fs from 'node:fs';
import sharp from 'sharp';
const base = process.argv[2];
const files = fs.readdirSync(`out/baseline/${base}`).filter((f) => f.endsWith('.png'));
const rows = [];
for (const f of files) {
  if (!fs.existsSync(`out/shots/${f}`)) { rows.push({ f, miss: true }); continue; }
  const A = await sharp(`out/baseline/${base}/${f}`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const B = await sharp(`out/shots/${f}`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (A.info.width !== B.info.width || A.info.height !== B.info.height) { rows.push({ f, size: true }); continue; }
  const a = A.data, b = B.data; let d = 0, n = 0;
  for (let i = 0; i < a.length; i += 3) { const e = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3; d += e; if (e > 8) n++; }
  rows.push({ f, mean: d / (a.length / 3), frac: n / (a.length / 3) });
}
const ok = rows.filter((r) => r.mean !== undefined).sort((x, y) => y.mean - x.mean);
console.log(`파일 ${rows.length}, 비교 ${ok.length}, 빠짐 ${rows.filter((r) => r.miss).length}, 크기 다름 ${rows.filter((r) => r.size).length}`);
console.log(`같은 파일(차이 0) ${ok.filter((r) => r.mean === 0).length}, 평균 차이 최대 ${ok[0]?.mean.toFixed(3)} (${ok[0]?.f}), 8 넘게 다른 화소 최대 ${(Math.max(...ok.map((r) => r.frac)) * 100).toFixed(3)}%`);
for (const r of ok.slice(0, 8)) console.log(`  ${r.f}: 평균 ${r.mean.toFixed(3)}, 8 넘게 다른 화소 ${(r.frac * 100).toFixed(3)}%`);
