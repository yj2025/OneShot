// npm run readme: README.md의 조작 표(<!-- controls:start --> ~ <!-- controls:end -->)를 조작표(src/controls.js)에서 다시 만든다.
// check의 (안4)가 둘이 같은지 본다
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';
import { controlsMarkdown } from '../src/controls.js';
const f = path.join(ROOT, 'README.md');
const t = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const re = /(<!-- controls:start -->\n)[\s\S]*?(<!-- controls:end -->)/;
if (!re.test(t)) { console.error('README.md에 <!-- controls:start --> … <!-- controls:end --> 표시가 없다'); process.exit(1); }
const next = t.replace(re, `$1${controlsMarkdown()}$2`);
fs.writeFileSync(f, next);
console.log(next === t ? 'README.md 조작 표가 이미 조작표와 같다' : 'README.md 조작 표를 다시 만들었다');
