// npm run release: 공개용 빌드. 같은 소스를 공개 모드(vite --mode release)로 빌드해 release/에 버전이 붙은 html 파일 하나를 둔다.
// 공개 모드는 시험용 진입 경로(?test=1, clock, view, tour, vp …)와 window.__bc를 열지 않는다. 검사는 check의 (공1)~(공6)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { ROOT } from './lib.mjs';
const tmp = path.join(ROOT, 'out', 'release-build'), dir = path.join(ROOT, 'release');
execSync(`npx vite build --mode release --outDir "${tmp}" --emptyOutDir`, { cwd: ROOT, stdio: 'pipe' });
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
let rev = 'nogit';
try { rev = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(); if (execSync('git status --porcelain --untracked-files=no', { cwd: ROOT }).toString().trim()) rev += '-dirty'; } catch (e) {}
const name = `jaetbit-training-${pkg.version}-${rev}.html`;
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
fs.copyFileSync(path.join(tmp, 'index.html'), path.join(dir, name));
const buf = fs.readFileSync(path.join(dir, name));
console.log(`release/${name}  ${(buf.length / 1024).toFixed(0)} KB  sha256 ${crypto.createHash('sha256').update(buf).digest('hex')}`);
