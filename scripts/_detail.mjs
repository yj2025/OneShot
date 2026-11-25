// 표면의 잔 대비 재기(고무찰흙 인상 묶음, 2026-11-25): 이미지의 밝기를 띠(라플라스 피라미드)로 나눠 띠마다 평균 세기를 낸다.
// 레퍼런스와 빌드를 같은 크기, 같은 띠(비교 시트와 같은 가로 3.5~96.5%, 세로 20~86%)에서 견준다. 검사가 아니다
//   node scripts/_detail.mjs <파일 또는 폴더> ...   [--json=out/dev/detail.json] [--center] [--w=650]
// 출력: 띠 0(가장 고운, 약 2화소 주기) ~ 띠 4(약 32화소 주기)의 평균 |라플라스|(화면값 0~255), 이웃 화소 밝기 차(가로·세로 평균)
// 레퍼런스 폴더를 주면 refs/sheet.json의 exclude(자막·글자가 화면 가운데에 걸린 장)를 뺀다
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

// 모든 이미지를 이 크기로 맞춘 뒤 띠를 자른다. --w=650: 판정 시트의 칸 크기(가로 약 650화소)에서 잰다
const W = +((process.argv.find((x) => x.startsWith('--w=')) || '--w=1280').slice(4)), H = Math.round(W * 9 / 16);
// --center: 주변부 흐림(렌즈 가장자리)이 닿지 않는 가운데 띠만(가로 25~75%)
const CROP = process.argv.includes('--center') ? { left: 0.25, right: 0.75, top: 0.2, bottom: 0.86 } : { left: 0.035, right: 0.965, top: 0.2, bottom: 0.86 };
const LEVELS = 5;
const files = [];
for (const a of process.argv.slice(2).filter((x) => !x.startsWith('--'))) {
  if (fs.statSync(a).isDirectory()) {
    let ex = [];
    const sj = path.join(a, 'sheet.json');
    if (fs.existsSync(sj)) ex = JSON.parse(fs.readFileSync(sj, 'utf8')).exclude || [];
    for (const f of fs.readdirSync(a).sort()) if (/\.(png|jpg)$/i.test(f) && !/^strip-/.test(f) && !ex.includes(f)) files.push(path.join(a, f));
  } else files.push(a);
}
const jsonOut = (process.argv.find((x) => x.startsWith('--json=')) || '').split('=')[1];

// 화면값(감마 그대로)의 밝기. 판정자가 보는 값이 이것이다
async function lumaOf(f) {
  const img = sharp(f).resize(W, H, { fit: 'fill' });
  const l = Math.round(CROP.left * W), t = Math.round(CROP.top * H);
  const w = Math.round((CROP.right - CROP.left) * W), h = Math.round((CROP.bottom - CROP.top) * H);
  const { data, info } = await img.extract({ left: l, top: t, width: w, height: h }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = info.width * info.height, Y = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += info.channels) Y[i] = 0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2];
  return { Y, w: info.width, h: info.height };
}
// 5탭 가우스(1 4 6 4 1)/16로 흐리고 반으로 줄인다
function blur(Y, w, h) {
  const k = [1, 4, 6, 4, 1], tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0; for (let i = -2; i <= 2; i++) { const xx = Math.min(w - 1, Math.max(0, x + i)); s += k[i + 2] * Y[y * w + xx]; } tmp[y * w + x] = s / 16;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0; for (let i = -2; i <= 2; i++) { const yy = Math.min(h - 1, Math.max(0, y + i)); s += k[i + 2] * tmp[yy * w + x]; } out[y * w + x] = s / 16;
  }
  return out;
}
function down(Y, w, h) {
  const b = blur(Y, w, h), w2 = w >> 1, h2 = h >> 1, o = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) o[y * w2 + x] = b[(2 * y) * w + 2 * x];
  return { Y: o, w: w2, h: h2 };
}
// 띠 세기: 그 단계와 그 단계를 흐린 것의 차이(가우스 차). 가장자리 2화소는 뺀다
function bandEnergy(Y, w, h) {
  const b = blur(Y, w, h); let s = 0, c = 0;
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { s += Math.abs(Y[y * w + x] - b[y * w + x]); c++; }
  return s / c;
}
function neighbor(Y, w, h) {
  let s = 0, c = 0;
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const v = Y[y * w + x]; s += Math.abs(Y[y * w + x + 1] - v) + Math.abs(Y[(y + 1) * w + x] - v); c += 2; }
  return s / c;
}
const rows = [];
for (const f of files) {
  let { Y, w, h } = await lumaOf(f);
  const nb = neighbor(Y, w, h), bands = [];
  let mean = 0; for (let i = 0; i < Y.length; i++) mean += Y[i]; mean /= Y.length;
  for (let L = 0; L < LEVELS; L++) { bands.push(bandEnergy(Y, w, h)); ({ Y, w, h } = down(Y, w, h)); }
  rows.push({ file: path.basename(path.dirname(f)) + '/' + path.basename(f), mean, nb, bands });
  console.log(`${rows.at(-1).file.padEnd(36)} 평균 ${mean.toFixed(0).padStart(3)}  이웃 차 ${nb.toFixed(2).padStart(5)}  띠 ${bands.map((b) => b.toFixed(2).padStart(5)).join(' ')}`);
}
const groups = {};
for (const r of rows) (groups[r.file.split('/')[0]] ||= []).push(r);
for (const [g, rs] of Object.entries(groups)) {
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  console.log(`[${g}] ${rs.length}장 중앙값: 이웃 차 ${med(rs.map((r) => r.nb)).toFixed(2)}  띠 ${[0, 1, 2, 3, 4].map((L) => med(rs.map((r) => r.bands[L])).toFixed(2)).join(' ')}`);
}
if (jsonOut) { fs.mkdirSync(path.dirname(jsonOut), { recursive: true }); fs.writeFileSync(jsonOut, JSON.stringify(rows, null, 1)); }
