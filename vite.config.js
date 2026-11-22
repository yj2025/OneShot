import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

// 버전: package.json의 버전 + 커밋(고친 것이 있으면 +수정) + 빌드 날짜. 메뉴와 플레이 기록에 찍힌다(4단계 ④)
function version() {
  const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  let rev = 'git없음';
  try {
    rev = execSync('git rev-parse --short HEAD', { stdio: 'pipe' }).toString().trim();
    if (execSync('git status --porcelain --untracked-files=no', { stdio: 'pipe' }).toString().trim()) rev += '+수정';
  } catch (e) { /* git이 없으면 그대로 */ }
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${pkg.version} (${rev}, ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())})`;
}

// mode 'release'(npm run release)는 공개용 빌드다: 시험용 진입 경로(?test=1 …)와 window.__bc를 열지 않는다
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [viteSingleFile()],
  define: { __RELEASE__: JSON.stringify(mode === 'release'), __VERSION__: JSON.stringify(version()) },
  build: { target: 'es2022', assetsInlineLimit: 100000000, chunkSizeWarningLimit: 4000, reportCompressedSize: false },
  server: { port: 5173 },
}));
