// npm run browsers: 설치된 브라우저마다 게임이 끝까지 도는지 본다(4단계 ②).
// 브라우저: BC_BROWSERS(쉼표로 구분, 기본 chromium,chrome,msedge). chromium은 Playwright 내장, chrome·msedge는 이 PC에 설치된 것.
// Firefox와 Safari(WebKit)는 사용자 결정(2026-11-21)으로 내려받지 않아 검사하지 않는다.
//  (브1) 테스트 진입 경로로 불러오기(GPU 렌더러), 한글 상태 키로 이동, 자동 플레이 완주(교전 → 전원 제압 → 판 종료 → 재시작), 콘솔 오류와 외부 요청 없음
//  (브2) 실제 사용자 경로(테스트 진입 경로 없이, 창 모드): 시작하면 포인터 잠금과 소리, Esc(잠금 풀림)면 일시정지와 소리 멈춤,
//        곧바로 '계속'을 눌러도 잠금 없이 플레이로 넘어가지 않는다
//  (브3) WebGL2가 없으면 잡히지 않은 예외 없이 한국어로 이유를 알린다. (브3나) 플레이 중 그래픽 장치를 잃어도 같다
//  (브4) 플레이 중 창 크기를 바꾸면 화면 버퍼가 창을 따라가고 오류가 없다
// 결과는 out/browsers.json. 하나라도 실패하면 종료 코드 1
import fs from 'node:fs';
import path from 'node:path';
import { OUT, ensureDir, build, launch, openGame, clickStart, makeMouse, makeAutoPilot, sleep, distUrl } from './lib.mjs';

const CHANNELS = (process.env.BC_BROWSERS || 'chromium,chrome,msedge').split(',').map((s) => s.trim()).filter(Boolean);
const ONLY = process.env.BC_ONLY ? new Set(process.env.BC_ONLY.split(',')) : null;   // 예: BC_ONLY=2,3
const want = (k) => !ONLY || ONLY.has(String(k));
if (!process.argv.includes('--nobuild')) build();
const results = [];
const rec = (browser, name, ok, detail = '') => { results.push({ browser, name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  [${browser}] ${name}${detail ? ' — ' + detail : ''}`); };

for (const ch of CHANNELS) {
  // ---- 헤드리스: (브1)(브4)(브3) ----
  if (want(1) || want(3) || want(4)) {
    const W = 1280, H = 720;
    const L = await launch({ width: W, height: H, channel: ch });
    const tag = `${ch} ${L.browserVersion}`;
    console.log(`[${tag}] 렌더러: ${L.renderer} (${L.mode})`);
    if (want(1) || want(4)) {
      const { page, errors, external } = await openGame(L.context, 'test=1&seed=7');
      await clickStart(page);
      if (want(1)) {
        const cdp = await page.context().newCDPSession(page);
        const before = (await page.evaluate(() => window.__bc.state())).player;
        await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ㅈ', code: 'KeyW', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 });
        for (let i = 0; i < 8; i++) { await sleep(100); await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ㅈ', code: 'KeyW', windowsVirtualKeyCode: 87, autoRepeat: true }); }
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ㅈ', code: 'KeyW', windowsVirtualKeyCode: 87 });
        await sleep(200);
        const after = (await page.evaluate(() => window.__bc.state())).player;
        const moved = Math.hypot(after.x - before.x, after.z - before.z);
        const mouse = makeMouse(page, W, H); await mouse.center();
        const pilot = makeAutoPilot(page, mouse);
        const t0 = Date.now(); let s;
        while (Date.now() - t0 < 9 * 60 * 1000) { s = await pilot.step(Date.now() - t0); if (s.phase === 'won') break; await sleep(30); }
        await pilot.releaseAll();
        let restarted = false;
        if (s.phase === 'won') {
          await page.waitForSelector('#btn-restart', { state: 'visible', timeout: 15000 });
          await page.click('#btn-restart');
          restarted = await page.waitForFunction(() => { const s = window.__bc.state(); return s.phase === 'playing' && s.kills === 0 && s.bots.every((b) => b.alive); }, null, { timeout: 15000 }).then(() => true, () => false);
        }
        const gpu = !L.software && L.renderer !== 'no-webgl2';
        const ok = gpu && moved > 0.4 && s.phase === 'won' && s.stats.hits > 0 && s.stats.botShots > 0 && restarted;
        rec(tag, '(브1) 불러오기, 한글 키 이동, 자동 플레이 완주와 재시작', ok,
          `렌더러 ${gpu ? 'GPU' : '소프트웨어/없음'}, 한글 키로 ${moved.toFixed(2)} m, ${((Date.now() - t0) / 1000).toFixed(0)}초 ${s.phase} 제압 ${s.kills}/4 명중 ${s.stats.hits} 봇 발사 ${s.stats.botShots} 사망 ${s.stats.deaths}, 재시작 ${restarted}`);
      }
      if (want(4)) {
        const sizes = [[800, 600], [1600, 680], [1280, 720]], bad = [];
        const errs0 = errors.length;
        for (const [w, h] of sizes) {
          await page.setViewportSize({ width: w, height: h }); await sleep(600);
          const r = await page.evaluate(() => { const c = document.getElementById('view'), ri = window.__bc.renderInfo(); return { cw: c.width, ch: c.height, iw: innerWidth, ih: innerHeight, scale: ri.scale, phase: window.__bc.state().phase }; });
          // 화면 버퍼는 창 크기 그대로(렌더 배율은 내부 렌더 타깃에서 적용)
          if (Math.abs(r.cw - r.iw) > 1 || Math.abs(r.ch - r.ih) > 1) bad.push(`${w}x${h}: 버퍼 ${r.cw}x${r.ch}`);
        }
        const frames = await page.evaluate(async () => { const t = performance.now(); let n = 0; await new Promise((res) => { const f = () => { n++; if (performance.now() - t < 500) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); }); return n; });
        const newErr = errors.slice(errs0);
        rec(tag, '(브4) 플레이 중 창 크기 바꾸기', bad.length === 0 && newErr.length === 0 && frames > 10, `${sizes.map((s) => s.join('x')).join(' → ')}, 어긋남 ${bad.join(', ') || '없음'}, 0.5초 프레임 ${frames}, 새 오류 ${newErr.length}`);
      }
      rec(tag, '콘솔 오류와 외부 요청 없음', errors.length === 0 && external.length === 0, `오류 ${errors.length}${errors.length ? ' ' + errors.slice(0, 3).join(' | ') : ''}, 외부 요청 ${external.length}`);
      await page.close();
    }
    if (want(3)) {
      const page = await L.context.newPage();
      await page.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return t === 'webgl2' ? null : g.call(this, t, ...a); }; });
      const pageErrors = [], consoleErrors = [];
      page.on('pageerror', (e) => pageErrors.push(String(e)));
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
      await page.goto(distUrl(''));
      await sleep(3000);
      const shown = await page.evaluate(() => [...document.querySelectorAll('.screen.on, .screen.show')].map((e) => e.innerText).join(' / ') || document.body.innerText.slice(0, 200));
      const korean = /WebGL ?2/.test(shown) && /[가-힣]/.test(shown) && !/불러오는 중|불러오기 실패: (?:Error|undefined)/.test(shown);
      rec(tag, '(브3) WebGL2가 없으면 한국어로 알린다', pageErrors.length === 0 && korean, `잡히지 않은 예외 ${pageErrors.length}${pageErrors.length ? ' ' + pageErrors[0].slice(0, 120) : ''}, 화면 "${shown.replace(/\s+/g, ' ').slice(0, 120)}"`);
      await page.close();
      {
        // (브3다) 부동소수 렌더 타깃 확장이 없으면(일부 Safari·모바일) 까만 화면 대신 이유를 알린다
        const pg = await L.context.newPage();
        await pg.addInitScript(() => { const g = WebGL2RenderingContext.prototype.getExtension; WebGL2RenderingContext.prototype.getExtension = function (n) { return /^EXT_color_buffer_(half_)?float$/.test(n) ? null : g.call(this, n); }; });
        const pe = []; pg.on('pageerror', (e) => pe.push(String(e)));
        await pg.goto(distUrl('')); await sleep(3000);
        const msg = await pg.evaluate(() => document.getElementById('load-msg').innerText);
        rec(tag, '(브3다) 부동소수 렌더 타깃이 없으면 알린다', pe.length === 0 && /EXT_color_buffer_float/.test(msg), `예외 ${pe.length}, "${msg.slice(0, 70)}"`);
        await pg.close();
      }
      {
        // (브3나) 플레이 중에 그래픽 장치를 잃으면(WEBGL_lose_context로 흉내) 잡히지 않은 예외 없이 멈추고 새로 고치라고 알린다
        const g = await openGame(L.context, 'test=1&seed=7'); await clickStart(g.page); await sleep(800);
        await g.page.evaluate(() => document.getElementById('view').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
        await sleep(1500);
        const r = await g.page.evaluate(() => ({ msg: document.getElementById('load-msg').innerText, on: document.getElementById('loading').classList.contains('on'), phase: window.__bc.state().phase }));
        const unc = g.errors.filter((e) => !/CONTEXT_LOST_WEBGL|context lost/i.test(e));
        rec(tag, '(브3나) 플레이 중 그래픽 장치를 잃으면 멈추고 알린다', r.on && /새로 고쳐/.test(r.msg) && r.phase !== 'playing' && unc.length === 0,
          `화면 ${r.on ? '알림' : '그대로'} "${r.msg.slice(0, 60)}", ${r.phase}, 오류 ${unc.length}${unc.length ? ' ' + unc[0].slice(0, 120) : ''}`);
        await g.page.close();
      }
    }
    await L.browser.close();
  }

  // ---- 창 모드: (브2) 실제 사용자 경로 ----
  // 실제 잠금은 창이 OS의 앞 창일 때만 된다(아니면 Chrome이 WrongDocumentError로 거부한다). 그래서 둘로 나눈다.
  //  가. 실제 잠금: 잠기면 플레이·Esc 일시정지·계속까지, 거부되면 플레이로 넘어가지 않고 알리는지까지 본다(둘 다 맞는 동작)
  //  나. 흉내 낸 잠금: 잠금 허락과 거부를 정해 두고 게임의 처리(시작 거부, 계속 거부, 다시 눌러 들어가기)를 본다
  if (want(2)) {
    const L = await launch({ width: 1280, height: 720, channel: ch, headed: true });
    const tag = `${ch} ${L.browserVersion}`;
    const init = ({ stub }) => {
      const A = window.AudioContext; window.__ctxs = [];
      window.AudioContext = class extends A { constructor(...a) { super(...a); window.__ctxs.push(this); } };
      window.__lk = []; window.__lockFail = false;
      document.addEventListener('pointerlockchange', () => window.__lk.push('잠금 ' + (document.pointerLockElement?.id || '풀림')));
      document.addEventListener('pointerlockerror', () => window.__lk.push('잠금 오류'));
      if (!stub) return;
      let el = null;
      Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get() { return el; } });
      const change = () => document.dispatchEvent(new Event('pointerlockchange'));
      Element.prototype.requestPointerLock = function () {
        if (window.__lockFail) { window.__lk.push('거부'); queueMicrotask(() => document.dispatchEvent(new Event('pointerlockerror'))); return Promise.reject(new DOMException('The user has exited the lock before this request was completed.', 'SecurityError')); }
        el = this; queueMicrotask(change); return Promise.resolve();
      };
      Document.prototype.exitPointerLock = function () { if (el) { el = null; queueMicrotask(change); } };
    };
    const open = async (stub) => {
      const page = await L.context.newPage(); await page.addInitScript(init, { stub });
      const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(distUrl('')); await page.bringToFront();
      await page.waitForSelector('#btn-start', { state: 'visible', timeout: 120000 });
      return { page, errors };
    };
    const look = (page) => page.evaluate(() => ({ locked: document.pointerLockElement?.id || null, audio: (window.__ctxs || []).map((c) => c.state).join(','), phase: window.__bc.state().phase,
      screen: ['menu', 'pause'].find((id) => document.getElementById(id).classList.contains('on')) || null,
      note: [...document.querySelectorAll('.screen.on .lock-note')].map((e) => e.innerText).join(' ').trim(), lk: window.__lk.join(',') }));
    const clickIf = async (page, sel) => { if (await page.isVisible(sel)) { await page.click(sel); return true; } return false; };
    const refusedOk = (x, screen) => x.phase === (screen === 'menu' ? 'menu' : 'paused') && x.screen === screen && !!x.note && !x.locked;
    {
      const { page, errors } = await open(false);
      await page.click('#btn-start'); await sleep(800);
      const a = await look(page);
      let ok, detail;
      if (a.locked === 'view') {
        await page.keyboard.press('Escape'); await sleep(400);
        let esc = 'Esc';
        if ((await look(page)).locked) { await page.evaluate(() => document.exitPointerLock()); await sleep(400); esc = 'exitPointerLock'; }
        const b = await look(page);
        await clickIf(page, '#btn-resume'); await sleep(500);
        const c = await look(page);
        await sleep(1500); await clickIf(page, '#btn-resume'); await sleep(600);
        const d = await look(page);
        ok = a.audio.includes('running') && a.phase === 'playing' && !b.locked && b.screen === 'pause' && b.phase === 'paused' && !b.audio.includes('running')
          && ((c.locked === 'view' && c.phase === 'playing') || refusedOk(c, 'pause')) && ((d.locked === 'view' && d.phase === 'playing' && d.audio.includes('running')) || refusedOk(d, 'pause'));
        detail = `잠김, 소리 ${a.audio} / ${esc} 뒤 화면 ${b.screen} 소리 ${b.audio} / 곧바로 계속 잠금 ${c.locked} ${c.phase}${c.note ? ' "' + c.note + '"' : ''} / 1.5초 뒤 계속 잠금 ${d.locked} ${d.phase} 소리 ${d.audio}`;
      } else {
        ok = refusedOk(a, 'menu');
        detail = `브라우저가 잠금을 거부함(창이 앞 창이 아님, 실제 잠금은 확인 못함): ${a.phase} 화면 ${a.screen} "${a.note}"`;
      }
      rec(tag, '(브2가) 실제 잠금: 시작, Esc 일시정지, 곧바로 계속', ok && errors.length === 0, `${detail} / 잠금 사건 ${(await look(page)).lk} / 오류 ${errors.length}${errors.length ? ' ' + errors[0].slice(0, 100) : ''}`);
      await page.close();
    }
    {
      const { page, errors } = await open(true);
      await page.evaluate(() => { window.__lockFail = true; });
      await page.click('#btn-start'); await sleep(600);
      const a = await look(page);
      await page.evaluate(() => { window.__lockFail = false; });
      await clickIf(page, '#btn-start'); await sleep(800);
      const b = await look(page);
      await page.evaluate(() => document.exitPointerLock()); await sleep(400);
      const b2 = await look(page);
      await page.evaluate(() => { window.__lockFail = true; });
      await clickIf(page, '#btn-resume'); await sleep(600);
      const c = await look(page);
      await page.evaluate(() => { window.__lockFail = false; });
      await clickIf(page, '#btn-resume'); await sleep(800);
      const d = await look(page);
      const ok = refusedOk(a, 'menu') && b.phase === 'playing' && b.locked === 'view' && b.audio.includes('running')
        && b2.phase === 'paused' && b2.screen === 'pause' && !b2.audio.includes('running') && refusedOk(c, 'pause') && d.phase === 'playing' && d.locked === 'view' && d.audio.includes('running') && errors.length === 0;
      rec(tag, '(브2나) 흉내 낸 잠금: 거부되면 플레이로 넘어가지 않고 알리고, 다시 누르면 들어간다', ok,
        `시작 거부: ${a.phase} 화면 ${a.screen} "${a.note}" / 다시 시작: ${b.phase} 잠금 ${b.locked} 소리 ${b.audio} / 잠금 풀림: ${b2.phase} 소리 ${b2.audio} / 계속 거부: ${c.phase} 화면 ${c.screen} "${c.note}" / 다시 계속: ${d.phase} 잠금 ${d.locked} 소리 ${d.audio} / 오류 ${errors.length}${errors.length ? ' ' + errors[0].slice(0, 100) : ''}`);
      await page.close();
    }
    await L.browser.close();
  }
}
ensureDir(OUT);
fs.writeFileSync(path.join(OUT, 'browsers.json'), JSON.stringify({ measuredAt: new Date().toISOString(), results }, null, 2));
const fail = results.filter((r) => !r.ok);
console.log(`\n결과: ${results.length - fail.length}/${results.length} 통과${fail.length ? ' — 실패: ' + fail.map((r) => `[${r.browser}] ${r.name}`).join(', ') : ''}`);
process.exit(fail.length ? 1 : 0);
