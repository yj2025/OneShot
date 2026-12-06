// 검증 스크립트 공용 도구: GPU 브라우저 실행, 빌드, 페이지 열기
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { guardBrowser, progress } from './guard.mjs';
export { progress };

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = path.join(ROOT, 'out');
// BC_DIST를 주면 그 빌드를 연다. 다른 빌드(예: 빛은 옛것, 계조만 새것)를 찍어 기준선으로 저장할 때 쓴다: BC_DIST=경로 node scripts/shots.mjs --nobuild
export const DIST = process.env.BC_DIST ? path.resolve(process.env.BC_DIST) : path.join(ROOT, 'dist', 'index.html');

export function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); return p; }

// 다른 게임과 GPU 부하(2026-12-04 작업 방식 점검). 같은 PC에서 게임(League of Legends, TFT, Hearthstone)이 돌면 로딩과 프레임 시간이
// 고르게 1.5배쯤 늘어 (로1)과 교전 성능이 실패했고, 그때마다 약 1시간짜리 전체 check를 다시 돌렸다(Ctrl 묶음 네 번, 다가옴 묶음 한 번).
// 알려진 게임은 이름(tasklist)으로, 모르는 게임은 GPU 사용(nvidia-smi pmon, 이 검사의 크롬 말고 SM 20% 이상)으로 본다.
// 런처와 겹쳐 그리기(NexonPlug 1~6%, Epic의 EOSOverlayRenderer-Win64-Shipping)는 늘 떠 있고 이것들이 있을 때도 check가 통과했으므로 세지 않는다. League는 SM 7%로도 결과를 흔들어 이름으로 잡는다.
// Apex(r5apex)도 이름으로 잡는다: GPU 27%로 잡혀 2분 기다린 뒤 20% 밑으로 내려가 '조용함'으로 쟀는데, 바꾸지 않은 로딩 단계가 모두 10~25% 느렸다((로1) 21.9초, 2026-12-06)
const GAME_RE = /^(League of Legends\.exe|TFTClient.*\.exe|Hearthstone\.exe|VALORANT.*\.exe|r5apex.*\.exe)$/i;
export function otherLoad() {
  const games = [];
  try {
    const out = execSync('tasklist /FO CSV /NH', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 });
    for (const line of out.split(/\r?\n/)) { const name = line.split('","')[0].replace(/^"/, ''); if (GAME_RE.test(name) && !games.includes(name)) games.push(name); }
  } catch (e) { /* tasklist가 없는 OS에서는 이름으로 보지 않는다 */ }
  let gpu = [];
  try {
    const out = execSync('nvidia-smi pmon -c 1 -s u', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 });
    gpu = out.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.trim().split(/\s+/))
      .filter((c) => c.length >= 10 && c[3] !== '-' && +c[3] >= 20 && !/chrom|headless/i.test(c.slice(9).join(' ')))
      .map((c) => ({ name: c.slice(9).join(' '), sm: +c[3] }));
  } catch (e) { /* nvidia-smi가 없으면 GPU로는 보지 않는다 */ }
  return { games, gpu, busy: games.length > 0 || gpu.length > 0, text: [...games, ...gpu.map((p) => `${p.name} GPU ${p.sm}%`)].join(', ') };
}
// 시간을 재는 작업(check의 (로1), perf) 앞에서 부른다. 다른 게임이 quietS초 동안 보이지 않을 때까지 기다린다(최대 BC_QUIET_MAX_S초, 기본 1시간).
// BC_QUIET=0이면 기다리지 않는다. 기다려도 조용해지지 않으면 그대로 재고 그 사실을 남긴다
export async function waitQuiet(label, { quietS = 60 } = {}) {
  const maxS = +(process.env.BC_QUIET_MAX_S || 3600);
  let l = otherLoad();
  if (!l.busy || process.env.BC_QUIET === '0') return l;
  console.log(`${label}: 다른 게임이나 GPU 부하가 있다(${l.text}). ${quietS}초 동안 없을 때까지 기다린다(최대 ${Math.round(maxS / 60)}분, BC_QUIET=0이면 기다리지 않음)`);
  const t0 = Date.now(); let quietSince = 0, note = t0;
  while ((Date.now() - t0) / 1000 < maxS) {
    await sleep(10000);
    l = otherLoad();
    if (l.busy) quietSince = 0; else if (!quietSince) quietSince = Date.now();
    if (quietSince && (Date.now() - quietSince) / 1000 >= quietS) { console.log(`${label}: 조용해짐(${((Date.now() - t0) / 60000).toFixed(0)}분 기다림)`); return l; }
    if (Date.now() - note > 300000) { note = Date.now(); console.log(`  … ${label} 기다리는 중: ${l.text || '조용함, 확인 중'}`); }
  }
  console.log(`${label}: ${Math.round(maxS / 60)}분 기다려도 조용해지지 않아 그대로 잰다(${l.text}). 시간을 재는 값에 기기 부하가 들어간다`);
  return l;
}

export function build({ quiet = true } = {}) {
  execSync('npx vite build', { cwd: ROOT, stdio: quiet ? 'pipe' : 'inherit' });
}

// BC_QUERY: 모든 시험 주소 뒤에 덧붙일 값. 예를 들어 BC_QUERY=optic=iron npm run shots 는 소총을 가늠자(조준경 뺌)로 찍는다(2026-11-25)
export function distUrl(query = '') {
  const q = [query, process.env.BC_QUERY || ''].filter(Boolean).join('&');
  return pathToFileURL(DIST).href + (q ? `?${q}` : '');
}

const GPU_ARGS = [
  '--use-angle=d3d11',
  '--enable-gpu',
  '--ignore-gpu-blocklist',
  '--enable-gpu-rasterization',
  '--disable-gpu-vsync',
  '--disable-frame-rate-limit',
  '--autoplay-policy=no-user-gesture-required',
];

export function isSoftware(name) {
  return /swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(name || '');
}

async function probeRenderer(browser) {
  const page = await browser.newPage();
  const name = await page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return 'no-webgl2';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  });
  await page.close();
  return name;
}

// 헤드리스(새 모드)로 먼저 띄우고, 소프트웨어 렌더러면 창 모드로 다시 시도한다.
// 브라우저는 channel(또는 환경 변수 BC_CHANNEL)로 고른다: chromium(Playwright 내장, 기본), chrome, msedge(설치된 것). headed: true면 처음부터 창으로 띄운다
export const CHANNEL = process.env.BC_CHANNEL || 'chromium';
export async function launch({ width = 1280, height = 720, vsync = false, channel = CHANNEL, headed = false } = {}) {
  const args = vsync ? GPU_ARGS.filter(a => !/vsync|frame-rate/.test(a)) : GPU_ARGS;
  const ch = channel === 'chromium' ? undefined : channel;
  const attempts = [
    ...(headed ? [] : [{ headless: true, channel: ch || 'chromium', label: 'headless-new' }]),
    { headless: false, channel: ch, label: 'headed' },
  ];
  let last;
  for (const a of attempts) {
    const browser = await chromium.launch({ headless: a.headless, channel: a.channel, args: [...args, `--window-size=${width},${height + 90}`] });
    guardBrowser(browser);   // 진행 감시: 브라우저가 BC_IDLE_S초(기본 240) 대답하지 않으면 멈춘 호출을 찍고 끝낸다(scripts/guard.mjs)
    const renderer = await probeRenderer(browser);
    last = { browser, renderer, mode: a.label, software: isSoftware(renderer) };
    if (!last.software) break;
    if (a !== attempts[attempts.length - 1]) await browser.close();
  }
  const context = await last.browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  last.browserVersion = last.browser.version(); last.channel = channel;
  return { ...last, context };
}

// init: [함수, 값] — 페이지 스크립트보다 먼저 돌린다(예: 천 소매를 켠 페이지, window.__clothOpt)
export async function openGame(context, query, { onConsoleError, onExternal, init } = {}) {
  const page = await context.newPage();
  if (init) await page.addInitScript(init[0], init[1]);
  const errors = [];
  const external = [];
  page.on('console', m => { if (m.type() === 'error') { errors.push(m.text()); onConsoleError?.(m.text()); } });
  page.on('pageerror', e => { errors.push(String(e)); onConsoleError?.(String(e)); });
  page.on('request', r => {
    const u = r.url();
    if (!/^(file|data|blob|about):/i.test(u)) { external.push(u); onExternal?.(u); }
  });
  await page.goto(distUrl(query));
  await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
  return { page, errors, external };
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// 테스트 진입 경로의 시작 버튼을 실제 마우스 클릭으로 누른다.
export async function clickStart(page) {
  await page.waitForSelector('#btn-start', { state: 'visible', timeout: 60000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => window.__bc.state().phase === 'playing', null, { timeout: 15000 });
}

// 마우스 상대 이동: 화면 중앙 근처에서 움직이고, 가장자리에 가까워지면 Alt를 누른 채 중앙으로 되돌린다(테스트 모드에서 Alt 이동은 무시된다).
export function makeMouse(page, width, height) {
  let x = width / 2, y = height / 2;
  return {
    async move(dx, dy) {
      const nx = x + dx, ny = y + dy;
      if (nx < 40 || nx > width - 40 || ny < 40 || ny > height - 40) {
        await page.keyboard.down('Alt');
        x = width / 2; y = height / 2;
        await page.mouse.move(x, y);
        await page.keyboard.up('Alt');
      }
      x += dx; y += dy;
      await page.mouse.move(x, y, { steps: 1 });
    },
    async click(button = 'left') { await page.mouse.down({ button }); await sleep(30); await page.mouse.up({ button }); },
    async down(button = 'left') { await page.mouse.down({ button }); },
    async up(button = 'left') { await page.mouse.up({ button }); },
    async center() { await page.keyboard.down('Alt'); x = width / 2; y = height / 2; await page.mouse.move(x, y); await page.keyboard.up('Alt'); },
  };
}

export function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

// 자동 플레이 한 걸음: 디버그 상태를 읽고 실제 입력으로 조작한다.
export function makeAutoPilot(page, mouse) {
  const held = new Set();
  async function hold(code, on) {
    if (on && !held.has(code)) { held.add(code); await page.keyboard.down(code); }
    if (!on && held.has(code)) { held.delete(code); await page.keyboard.up(code); }
  }
  let lastFire = 0, aimSettle = 0, curBot = -1, acquiredAt = 0;
  return {
    held,
    async releaseAll() { for (const c of [...held]) await hold(c, false); },
    async step(now) {
      const s = await page.evaluate(() => window.__bc.state());
      if (s.phase !== 'playing') { await this.releaseAll(); return s; }
      const p = s.player;
      const plan = await page.evaluate(() => window.__bc.autoplan());
      // plan: { mode:'engage'|'travel'|'idle', yaw, pitch, dist }
      const rpp = s.radPerPixel;
      // 사람처럼 겨눈다. 총이 낮을 때는 시선(조준 방향)으로 목표를 보고, 방아쇠를 당겨 총이 올라오면(경계 0.85 이상)
      // 화면에 보이는 총구가 목표를 향하게 맞춘다. 십자선이 없으니 사람도 그렇게 한다. 올라온 총은 걸음과 고쳐 쥐기로
      // 시선에서 1~3° 벗어나 흔들리므로, 시선만 맞추면 15 m에서 30~80 cm 빗나간다(2026-11-15 뷰모델 구도 세션, 명중률 82% → 20%).
      // 경계 값이 없는 빌드는 늘 총구 방향이다
      const up = p.alert === undefined || p.alert >= 0.85;
      const dyaw = angDiff(plan.yaw, up ? p.gunYaw : p.aimYaw);
      const dpitch = plan.pitch - (up ? p.gunPitch : p.aimPitch);
      // 사람처럼: 새 목표를 잡으면 0.45초 뒤부터 쏘고, 마우스는 오차의 일부만 따라간다
      if (plan.mode === 'engage' && plan.bot !== curBot) { curBot = plan.bot; acquiredAt = now; }
      const k = plan.mode === 'engage' ? 0.3 : 0.3;
      let mx = Math.max(-140, Math.min(140, (-dyaw / rpp) * k));
      let my = Math.max(-90, Math.min(90, (-dpitch / rpp) * k));
      if (Math.abs(mx) > 0.5 || Math.abs(my) > 0.5) await mouse.move(mx, my);
      if (p.ammo === 0 && !p.reloading) { await page.keyboard.press('KeyR'); }
      if (plan.mode === 'engage') {
        await hold('KeyW', false); await hold('ShiftLeft', false);
        // 사선 확보를 위해 가끔 옆걸음
        await hold('KeyA', plan.strafe < 0); await hold('KeyD', plan.strafe > 0);
        const err = Math.hypot(dyaw, dpitch);
        if (err < Math.max(0.012, 0.35 / Math.max(plan.dist, 1))) aimSettle++; else aimSettle = 0;
        if (aimSettle >= 2 && plan.clear && now - acquiredAt > 450 && now - lastFire > 240 && !p.reloading) { await mouse.click('left'); lastFire = now; }
      } else if (plan.mode === 'travel') {
        const bodyErr = Math.abs(angDiff(plan.yaw, p.yaw));
        await hold('KeyA', false); await hold('KeyD', false);
        await hold('KeyW', bodyErr < 0.6);
        await hold('ShiftLeft', bodyErr < 0.25 && plan.dist > 6);
      } else {
        await this.releaseAll();
      }
      return s;
    },
  };
}
