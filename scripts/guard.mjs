// 진행 감시(검사 도구 정비, 2026-11-22): 브라우저가 대답하지 않아 측정 스크립트가 영원히 기다리는 일을 막는다.
// lib.mjs의 launch가 띄운 브라우저마다 guardBrowser()를 부른다. 그 브라우저에서 만든 문맥·페이지의 호출(evaluate, screenshot,
// goto, close, 키보드·마우스 …)을 감싸 시작과 끝을 적고, 한 호출이 BC_IDLE_S초(기본 240) 넘게 끝나지 않으면
// '멈춤' 줄(기다리던 호출, 장면, 마지막 출력)을 찍고 종료 코드 124로 끝낸다. 호출 없이 쉬는 동안(sleep, 자식 프로세스)은 세지 않는다. 끝낼 때 Playwright가 띄운 브라우저 프로세스는 Playwright의 종료 처리가 닫는다.
// 4단계 ④에서 npm run shots가 한 장면에서 2시간 넘게 멈춘 뒤에 넣었다. 그때는 어디서 멈췄는지도 찍히지 않았다
const IDLE_S = Math.max(5, +(process.env.BC_IDLE_S || 240));
const TICK_MS = 1000;

const pending = new Map();       // 끝나지 않은 호출: id → { name, t }
let seq = 0, label = '', lastLine = '', timer = null, prevTick = Date.now();

// 스크립트가 지금 무엇을 하는지(장면 이름 등). 멈춤 줄에 같이 찍는다
export function progress(l) { label = String(l); }

// 스크립트가 마지막으로 찍은 줄을 기억한다(멈춤 줄에 같이 찍는다)
for (const k of ['log', 'error', 'warn']) {
  const orig = console[k].bind(console);
  console[k] = (...a) => {
    const s = a.map(x => typeof x === 'string' ? x : String(x)).join(' ').trim().split('\n').pop();
    if (s) lastLine = s;
    orig(...a);
  };
}

function describe(target, name, args) {
  const a = args[0];
  const arg = typeof a === 'function' ? a.toString().replace(/\s+/g, ' ').slice(0, 70)
    : typeof a === 'string' ? a.slice(0, 70) : '';
  return `${target}.${name}(${arg})`;
}

function track(target, name, args, result) {
  if (!result || typeof result.then !== 'function') return result;
  const id = ++seq;
  pending.set(id, { name: describe(target, name, args), t: Date.now() });
  const done = () => { pending.delete(id); };
  result.then(done, done);
  return result;
}

function wrap(obj, target, names, after = {}) {
  for (const n of names) {
    const f = obj[n];
    if (typeof f !== 'function' || f.__guarded) continue;
    const g = function (...args) {
      let r = f.apply(obj, args);
      if (after[n]) r = r.then(after[n]);
      return track(target, n, args, r);
    };
    g.__guarded = true;
    obj[n] = g;
  }
  return obj;
}

const PAGE = ['evaluate', 'evaluateHandle', 'waitForFunction', 'waitForSelector', 'waitForTimeout', 'waitForLoadState', 'screenshot',
  'goto', 'reload', 'click', 'dblclick', 'fill', 'press', 'type', 'hover', 'focus', 'close', 'addInitScript', 'setViewportSize',
  'bringToFront', 'title', 'content', '$', '$$', '$eval', '$$eval', 'exposeFunction', 'emulateMedia'];
function guardPage(page) {
  wrap(page, 'page', PAGE);
  wrap(page.keyboard, 'keyboard', ['down', 'up', 'press', 'type', 'insertText']);
  wrap(page.mouse, 'mouse', ['move', 'down', 'up', 'click', 'dblclick', 'wheel']);
  return page;
}
function guardContext(ctx) {
  wrap(ctx, 'context', ['close', 'addInitScript', 'grantPermissions', 'clearCookies', 'route'], { newPage: guardPage });
  wrap(ctx, 'context', ['newPage'], { newPage: guardPage });
  for (const p of ctx.pages()) guardPage(p);
  return ctx;
}

export function guardBrowser(browser) {
  wrap(browser, 'browser', ['close']);
  wrap(browser, 'browser', ['newContext'], { newContext: guardContext });
  wrap(browser, 'browser', ['newPage'], { newPage: guardPage });
  if (!timer) { timer = setInterval(tick, TICK_MS); timer.unref(); }
  return browser;
}

function tick() {
  const now = Date.now(), gap = now - prevTick;
  prevTick = now;
  // 노드 쪽이 동기 작업(빌드 등)으로 막혀 있던 시간은 브라우저가 멈춘 것이 아니다: 기다린 시간에서 뺀다
  if (gap > TICK_MS * 5) for (const p of pending.values()) p.t += gap - TICK_MS;
  // 기다리는 호출이 없으면 스크립트가 다른 일(sleep, 자식 프로세스, 이미지 합성)을 하는 중이다. 멈춤은 늘 끝나지 않는 호출로 드러난다
  const oldest = [...pending.values()].sort((a, b) => a.t - b.t)[0];
  if (!oldest) return;
  const waited = (now - oldest.t) / 1000;
  if (waited < IDLE_S) return;
  process.stderr.write(`
멈춤: ${oldest.name}을(를) ${Math.round(waited)}초 동안 기다림${label ? `, 장면: ${label}` : ''}${lastLine ? `, 마지막 출력: ${lastLine.slice(0, 160)}` : ''} (감시 ${IDLE_S}초, BC_IDLE_S로 바꿈)
`);
  clearInterval(timer);
  process.exit(124);
}
