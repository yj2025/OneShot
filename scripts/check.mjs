// npm run check: 빌드, 단일 파일, 외부 요청, 자동 플레이 완주(교전→전원 제압→판 종료→재시작), 콘솔 오류, 한글 입력 이동
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, build, launch, openGame, clickStart, makeMouse, makeAutoPilot, sleep, waitQuiet } from './lib.mjs';
import { measure as botVisMeasure, visSummary, VIS_POS, VIS_MIN } from './botvis.mjs';

const W = 1280, H = 720;
const results = [], skipped = [];
// 걸린 시간: 앞 기록에서 이 기록까지(대략 그 검사가 걸린 시간). 끝에 오래 걸린 순으로 적는다(2026-12-04 작업 방식 점검: 전체 check 한 번이 55~60분이었다)
const T0 = Date.now(); let lastT = T0;
function rec(name, ok, detail = '') { const t = Date.now(); results.push({ name, ok, detail, secs: (t - lastT) / 1000 }); lastT = t; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); }
function skip(name, detail) { lastT = Date.now(); skipped.push(name); console.log(`SKIP  ${name} — ${detail}`); }

let browser;
async function main() {
  // 전체 check는 다른 게임이 없을 때 시작한다((로1) 앞에서 한 번 더 본다). 게임이 돌던 때의 전체 check는 (로1)에서 실패해 통째로 다시 돌렸다
  if (!process.env.CHECK_ONLY) await waitQuiet('check');
  // 1. 빌드. 얼려 둔 다른 빌드(BC_DIST)로 검사 하나만 돌릴 때(CHECK_ONLY)는 빌드하지 않는다. 촬영이 도는 동안 dist를 지우지 않게 한다(2026-11-25)
  if (process.env.BC_DIST && process.env.CHECK_ONLY) console.log(`빌드 건너뜀: ${process.env.BC_DIST}`);
  else try {
    fs.rmSync(path.join(ROOT, 'dist'), { recursive: true, force: true });
    build();
    const files = fs.readdirSync(path.join(ROOT, 'dist'), { recursive: true }).filter(f => fs.statSync(path.join(ROOT, 'dist', f)).isFile());
    const size = fs.statSync(path.join(ROOT, 'dist', 'index.html')).size;
    rec('빌드: dist/index.html 하나', files.length === 1 && files[0] === 'index.html', `파일 ${files.length}개 [${files.join(', ')}], ${(size / 1024).toFixed(0)} KB`);
  } catch (e) { rec('빌드', false, String(e).slice(0, 300)); return; }

  const L = await launch({ width: W, height: H });
  browser = L.browser;
  console.log(`렌더러: ${L.renderer} (${L.mode}${L.software ? ', 소프트웨어' : ''})`);

  // 1-1. 점프 높이와 파쿠르. 수동 시계(?clock=manual)라 같은 입력이면 같은 결과가 나온다. 고치기 전에 실패하는 것을 먼저 확인했다(2026-11-14)
  //  점프: 50 ms 누른 점프의 최고 높이가 400 ms 누른 점프의 65% 이하이고, 400 ms 누르면 0.4 m 넘게 뜬다
  //  파쿠르: W를 누른 채 Space를 두 번(0.13초 간격) 누르면 (a) 마당의 0.8 m 방벽을 넘어 반대편 땅에 서고 (b) 0.7 m 하역장 위에 오르고
  //  (c) 바깥에서 1.6 m 높이 창문(비닐이 찢겨 걸린 창)을 넘어 실내 바닥(0.7 m)에 선다. (d) 방벽 앞에서 Space를 한 번만 누르면(길게 눌러도) 넘지 못한다.
  //  (e) 방범창과 합판으로 막은 창은 Space 두 번으로도 넘지 못한다(창살과 합판은 그림만 있고 충돌 상자가 없어서 처음에는 지나갔다).
  //  끝난 자리에서 몸(반경 0.28 m, 발에서 1.2 m까지)이 막는 상자(발보다 0.42 m 넘게 솟은 것)와 겹치지 않는다
  //  CHECK_ONLY=move 이면 여기까지만 돈다(파쿠르를 고칠 때 빠르게 돌려 보는 용도). CHECK_ONLY=surface 이면 (k)와 (l)만 돈다(BC_DIST로 고치기 전 빌드를 열어 실패를 확인할 때도 쓴다)
  const extraErrors = [], extraExternal = [];

  // (n) 연사 때 총의 화면 움직임이 되풀이되지 않는다, (o) 걷고 뛸 때 총과 몸이 움직인다(2단계 ④, 2026-11-17).
  //  18라운드부터 판정자들이 '연사 묶음의 1과 5, 2와 6 … 프레임이 거의 똑같다', '걷거나 넘어질 때 총이 화면 같은 자리에 붙어 있다'고 적었다.
  //  __bc.vmScreen()이 총구, 받침손 손목, 월드에 고정한 배경 점의 화면 위치(투영 좌표)를 준다. 1280×720 화소로 바꿔 잰다.
  //  '총의 화면 위치 차'는 총구와 받침손 손목 가운데 많이 움직인 쪽이다(연사의 ①은 총 원점까지 셋 가운데). 고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 2단계 ④)
  //  (n) 시점 7에서 첫 발을 쏘고 0.7초 쉰 뒤 방아쇠를 1초(60프레임) 누른다(연속 프레임 'firing-burst'와 같은 절차)
  //   ① 0.5초(30프레임) 떨어진 두 프레임의 총 화면 위치 차의 중앙값 27 px 이상(판정자가 보는 띠 한 칸 480 px에서 10 px)
  //     연사에서는 총 원점(권총손잡이 윗부분)도 센다(2026-11-28 받침손 묶음, 사용자 결정 (가)). 소총은 개머리판 끝을 축으로 돌아, 렌즈에서 먼 총구(23.6 px)와
  //     받침손은 적게 움직이고 렌즈에 가까운 총 원점(33.5 px)은 많이 움직인다. 받침손 손목은 쥐는 손의 방향만 바꿔도 25.3 → 22.9 px로 바뀌었다
  //   ② 이웃한 두 발의 화면 궤적(발사 뒤 5프레임 동안 총구·받침손·배경의 변위, 발사 직전 프레임 기준) 상관의 중앙값 0.6 이하
  //  (o) ① 복도(시점 2)를 0.5초 걸은 뒤 1초 동안 0.5초 떨어진 두 프레임의 총 화면 위치 차 중앙값 8 px 이상(띠 한 칸에서 3 px, 판정자가 '고정'이라 쓴 크기)
  //   ② 같은 1초 동안 배경 점이 움직인 범위 12 px 이상(몸통이 걸음마다 ±0.8° 돌고 기우는 크기)
  //   ③ 마당에서 Space를 0.25초 누른 점프부터 착지 뒤 0.5초까지 총의 화면 위치가 서 있을 때보다 27 px 넘게 움직인다
  //  CHECK_ONLY=motion 이면 이 검사만 돈다
  async function motionChecks() {
    const pxOf = (n) => [n[0] * W / 2, n[1] * H / 2];
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
    const gunMove = (a, b) => Math.max(dist(pxOf(a.muzzle), pxOf(b.muzzle)), dist(pxOf(a.wristL), pxOf(b.wristL)));
    const gunMoveN = (a, b) => Math.max(gunMove(a, b), dist(pxOf(a.grip), pxOf(b.grip)));
    const corr = (a, b) => {
      const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
      let sab = 0, saa = 0, sbb = 0;
      for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
      return sab / Math.sqrt(saa * sbb + 1e-12);
    };
    const open = async (view) => { const g = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}`); await clickStart(g.page); return g; };
    const close = async (g) => { extraErrors.push(...g.errors); extraExternal.push(...g.external); await g.page.close(); };
    const stepQ = (Q, n) => Q.evaluate((k) => window.__bc.step(k), n);
    const record = async (Q, n, per) => {
      const out = [];
      for (let f = 0; f < n; f++) { if (per) await per(f); await stepQ(Q, 1); out.push(await Q.evaluate(() => window.__bc.vmScreen())); }
      return out;
    };
    {
      const g = await open(7), Q = g.page;
      await stepQ(Q, 156);
      const mouse = makeMouse(Q, W, H); await mouse.center();
      await stepQ(Q, 1);
      const b0 = (await stepQ(Q, 0)).shotsFired;
      await mouse.down('left');
      for (let i = 0; i < 36; i++) { const s = await stepQ(Q, 1); if (s.shotsFired > b0) break; }
      await mouse.up('left'); await stepQ(Q, 42);
      await Q.evaluate(() => window.__bc.vmScreen(true));
      await mouse.down('left');
      const fr = await record(Q, 60);
      await mouse.up('left');
      await close(g);
      const apart = [];
      for (let f = 0; f + 30 < fr.length; f++) apart.push(gunMoveN(fr[f], fr[f + 30]));
      const shotF = [];
      for (let f = 1; f < fr.length; f++) if (fr[f].shots > fr[f - 1].shots) shotF.push(f);
      const traj = shotF.filter((f) => f + 4 < fr.length).map((f) => {
        const v = [];
        for (let j = 0; j < 5; j++) for (const k of ['muzzle', 'wristL', 'bg']) { const a = pxOf(fr[f + j][k]), b = pxOf(fr[f - 1][k]); v.push(a[0] - b[0], a[1] - b[1]); }
        return v;
      });
      const cs = [];
      for (let i = 0; i + 1 < traj.length; i++) cs.push(corr(traj[i], traj[i + 1]));
      const A = med(apart), C = med(cs);
      rec('(n) 연사 때 총의 화면 움직임이 되풀이되지 않는다', A >= 27 && C <= 0.6 && shotF.length >= 8,
        `① 0.5초 떨어진 프레임의 총 위치 차 중앙값 ${A.toFixed(1)} px(27 이상) ② 이웃한 두 발의 궤적 상관 중앙값 ${C.toFixed(2)}(0.6 이하, ${cs.length}쌍), 1초 동안 ${shotF.length}발`);
    }
    let walkApart = NaN, bgRange = NaN, jumpMove = NaN;
    {
      const g = await open(2), Q = g.page;
      await stepQ(Q, 156);
      await Q.keyboard.down('KeyW'); await stepQ(Q, 30);
      await Q.evaluate(() => window.__bc.vmScreen(true));
      const fr = await record(Q, 60);
      await Q.keyboard.up('KeyW');
      await close(g);
      const apart = [];
      for (let f = 0; f + 30 < fr.length; f++) apart.push(gunMove(fr[f], fr[f + 30]));
      walkApart = med(apart);
      const bg = fr.map((r) => pxOf(r.bg));
      bgRange = Math.max(...[0, 1].map((k) => Math.max(...bg.map((v) => v[k])) - Math.min(...bg.map((v) => v[k]))));
    }
    {
      const g = await open(13), Q = g.page;
      await Q.evaluate(() => { window.__bc.place(0, 21, 0); window.__bc.step(90); });
      const s0 = await Q.evaluate(() => window.__bc.vmScreen(true));
      await Q.keyboard.down('Space');
      const fr = await record(Q, 70, async (f) => { if (f === 15) await Q.keyboard.up('Space'); });
      await close(g);
      jumpMove = Math.max(...fr.map((r) => gunMove(s0, r)));
    }
    rec('(o) 걷고 뛸 때 총과 몸이 움직인다', walkApart >= 8 && bgRange >= 12 && jumpMove > 27,
      `① 걷는 1초 동안 0.5초 떨어진 프레임의 총 위치 차 중앙값 ${walkApart.toFixed(1)} px(8 이상) ② 배경 점의 움직임 범위 ${bgRange.toFixed(1)} px(12 이상) ③ 점프와 착지 동안 총이 서 있을 때보다 움직인 최대 ${jumpMove.toFixed(1)} px(27 초과)`);
  }
  // (p) 팔이 사람 팔의 치수로 이어진다(2단계 ④ 마무리, 2026-11-17).
  //  2단계 ③부터 판정자들이 '어깨로 이어지지 않는 원통 끝의 작은 덩어리 손', '두 손이 화면 아래를 바위처럼 덮는다'고 적었다(A/B 54·55·57, critic 38~43).
  //  어깨에서 닿지 않는 손(소총 받침손, 렌즈 앞을 지나는 권총 팔)은 팔꿈치 없이 손목에서 0.38~0.5 m짜리 원통 하나로 그려졌고, 권총은 두 손이 렌즈 0.34 m 앞에 모였다.
  //  __bc.vmArms()의 drawn이 실제로 그린 어깨, 팔꿈치, 손목(카메라 기준, m)이다. 소총 낮춤·쏘기, 권총 낮춤·쏘기의 여덟 장면, 두 팔 모두에서
  //   ① 그린 팔뚝(팔꿈치~손목)이 0.27 ± 0.02 m, 위팔(어깨~팔꿈치)이 0.31 ± 0.03 m이고 위팔이 그려진다
  //   ② 팔꿈치가 렌즈 높이보다 아래이고 손목보다 3 cm 넘게 높지 않다(팔이 화면 위쪽을 덮지 않는다)
  //   ③ 권총 쏘기 자세에서 두 손목이 렌즈에서 0.42 m 넘게 앞에 있다(팔을 뻗어 든다)
  //  CHECK_ONLY=arms 이면 이 검사만 돈다
  async function armChecks() {
    const CASES = [['소총 낮춤 마당', 0, 'rifle', 0], ['소총 낮춤 복도', 2, 'rifle', 0], ['소총 쏘기 방', 7, 'rifle', 1], ['소총 쏘기 마당', 0, 'rifle', 1], ['소총 쏘기 홀', 3, 'rifle', 1],
      ['권총 낮춤', 12, 'pistol', 0], ['권총 쏘기', 12, 'pistol', 1], ['권총 쏘기 방', 7, 'pistol', 1]];
    const bad1 = [], bad2 = [], bad3 = [];
    let foreR = [Infinity, -Infinity], upR = [Infinity, -Infinity];
    for (const [name, view, wpn, alert] of CASES) {
      const g = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}`), Q = g.page; await clickStart(Q);
      const stepQ = (k) => Q.evaluate((m) => window.__bc.step(m), k);
      await Q.evaluate((a) => window.__bc.vmTune({ alert: a, carry: 0 }), alert);
      await stepQ(60);
      if (wpn === 'pistol' && (await Q.evaluate(() => window.__bc.state())).player.weapon !== 'pistol') { await Q.keyboard.down('Digit2'); await stepQ(2); await Q.keyboard.up('Digit2'); }
      await stepQ(120);
      const a = await Q.evaluate(() => window.__bc.vmArms());
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await Q.close();
      for (const k of ['R', 'L']) {
        const d = a[k].drawn;
        foreR = [Math.min(foreR[0], d.fore), Math.max(foreR[1], d.fore)]; upR = [Math.min(upR[0], d.upper), Math.max(upR[1], d.upper)];
        if (Math.abs(d.fore - 0.27) > 0.02 || Math.abs(d.upper - 0.31) > 0.03 || !d.up) bad1.push(`${name} ${k} 팔뚝 ${d.fore} 위팔 ${d.upper}${d.up ? '' : '(안 그림)'}`);
        if (d.e[1] >= 0 || d.e[1] > d.w[1] + 0.03) bad2.push(`${name} ${k} 팔꿈치 높이 ${d.e[1]} 손목 ${d.w[1]}`);
        if (wpn === 'pistol' && alert && d.w[2] > -0.42) bad3.push(`${name} ${k} 손목 앞 ${(-d.w[2]).toFixed(2)} m`);
      }
    }
    rec('(p) 팔이 사람 팔의 치수로 이어진다', !bad1.length && !bad2.length && !bad3.length,
      `① 팔뚝 ${foreR[0].toFixed(2)}~${foreR[1].toFixed(2)} m, 위팔 ${upR[0].toFixed(2)}~${upR[1].toFixed(2)} m${bad1.length ? ` (벗어남 ${bad1.length}: ${bad1.slice(0, 3).join('; ')})` : ' (모두 안)'}` +
      ` ② 팔꿈치${bad2.length ? ` 벗어남 ${bad2.length}: ${bad2.slice(0, 3).join('; ')}` : ' 모두 렌즈 아래'}` +
      ` ③ 권총 쏘기 손목${bad3.length ? ` 벗어남: ${bad3.join('; ')}` : ' 모두 0.42 m 넘게 앞'}`);
    // (손1) 소매 굵기 검사(총과 손 묶음, 2026-11-23)는 뺐다. 소매를 사람 팔 치수(+3.5 cm, +5 cm)로 줄인 빌드가 A/B 79(0–49)와 80(5–31)에서 졌고,
    //  기준선 굵기의 빌드가 A/B 81(22–5)에서 이겼다. 굵기가 원인이라는 가설이 반박돼 검사도 근거를 잃었다(묶음은 미달로 되돌렸다, PROGRESS.md). __bc.vmArmSize()는 살펴보기용으로 남긴다.
  }
  // (조1)~(조3) 소총 조준기를 설정에서 고른다: 4배 조준경(기본) 또는 가늠자(조준경 빼기와 가늠자 묶음, 2026-11-25. 사용자 지시 '스코프는 설정에서 뺄 수 있게,
  //  가늠자를 영상의 화면처럼'). 고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md). CHECK_ONLY=optic 이면 이 검사만 돈다
  //   (조1) 설정 화면에 소총 조준기 선택(#set-optic: scope, iron)이 있고, 고르면 저장되어 다시 불러와도 남는다. 주소의 optic 값이 저장된 값보다 앞선다
  //   (조2) 가늠자로 조준하면 조준경을 그리지 않는다(보이지 않고 조준경 시점 0번). 가늠자 구멍 중심과 가늠쇠 끝이 서로 0.3° 안에 겹치고 화면 가운데에서 1° 안이며,
  //         가늠자는 렌즈 앞 5 cm보다 멀다(카메라의 가까운 면 4 cm)
  //   (조3) 가늠자로 조준했을 때 총구 방향이 화면 가운데에서 0.3° 안이다(탄은 가늠쇠가 가리키는 곳으로 간다)
  async function opticChecks() {
    // (조1)은 따로 연 브라우저 문맥에서 한다(저장한 설정이 다른 검사에 남지 않게)
    const ctx = await L.browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    let ok1 = false, why1 = '';
    try {
      const g = await openGame(ctx, 'test=1&clock=manual&seed=11'), Q = g.page;
      const opts = await Q.evaluate(() => { const el = document.getElementById('set-optic'); return el ? [...el.options].map((o) => o.value) : null; });
      if (!opts) why1 = '설정에 소총 조준기 선택(#set-optic)이 없다';
      else {
        await Q.click('#btn-settings'); await Q.selectOption('#set-optic', 'iron'); await Q.click('#btn-settings-back');
        const a = await Q.evaluate(() => ({ optic: window.__bc.optic ? window.__bc.optic().optic : null, saved: JSON.parse(localStorage.getItem('bc-settings') || '{}').optic }));
        await Q.reload(); await Q.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
        const b = await Q.evaluate(() => ({ optic: window.__bc.optic ? window.__bc.optic().optic : null, sel: document.getElementById('set-optic').value }));
        const g2 = await openGame(ctx, 'test=1&clock=manual&seed=11&optic=scope');
        const c = await g2.page.evaluate(() => (window.__bc.optic ? window.__bc.optic().optic : null));
        extraErrors.push(...g2.errors); extraExternal.push(...g2.external); await g2.page.close();
        ok1 = opts.includes('scope') && opts.includes('iron') && a.optic === 'iron' && a.saved === 'iron' && b.optic === 'iron' && b.sel === 'iron' && c === 'scope';
        why1 = `선택지 ${opts.join('·')}, 고른 뒤 ${a.optic}(저장 ${a.saved}), 다시 불러온 뒤 ${b.optic}(선택 ${b.sel}), 주소 optic=scope이면 ${c}`;
      }
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await Q.close();
    } finally { await ctx.close(); }
    rec('(조1) 설정에서 소총 조준기(4배 조준경, 가늠자)를 고르고 저장한다', ok1, why1);
    // (조2)(조3) 가늠자로 조준(흔들림 몫은 끈다: carry 0은 낮춰 든 자세의 떠돎, still은 조준 중의 떠돎과 숨·손떨림. 조준선이 맞는지만 잰다)
    const res = [];
    for (const [name, view] of [['방', 4], ['마당', 0], ['복도', 2]]) {
      const g = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}&optic=iron`), Q = g.page; await clickStart(Q);
      const stepQ = (k) => Q.evaluate((m) => window.__bc.step(m), k);
      await Q.evaluate(() => window.__bc.vmTune({ carry: 0, still: 1 })); await stepQ(60);
      const s0 = await Q.evaluate(() => window.__bc.scope());
      await Q.mouse.down({ button: 'right' }); await stepQ(90);
      const o = await Q.evaluate(() => (window.__bc.optic ? window.__bc.optic() : null));
      const s1 = await Q.evaluate(() => window.__bc.scope());
      await Q.mouse.up({ button: 'right' }); await stepQ(5);
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await Q.close();
      res.push({ name, o, sf: s1.frames - s0.frames, son: s1.on });
    }
    const deg = (v) => (v ? Math.atan2(Math.hypot(v[0], v[1]), -v[2]) * 180 / Math.PI : NaN);
    const sep = (a, b) => (a && b ? Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b))) * 180 / Math.PI : NaN);
    const ok2 = res.every(({ o, sf, son }) => o && o.optic === 'iron' && o.ads > 0.95 && !o.scopeVisible && o.ironVisible && sf === 0 && !son
      && sep(o.rear, o.post) <= 0.3 && deg(o.rear) <= 1 && deg(o.post) <= 1 && -o.rear[2] > 0.05);
    rec('(조2) 가늠자로 조준하면 조준경을 그리지 않고 가늠자 구멍과 가늠쇠가 화면 가운데에 겹친다', ok2, res.map(({ name, o, sf }) => (o
      ? `${name}: 조준 ${o.ads.toFixed(2)}, 조준경 보임 ${o.scopeVisible} 시점 ${sf}번, 가늠자 보임 ${o.ironVisible}, 구멍-가늠쇠 ${sep(o.rear, o.post).toFixed(2)}°, 가운데에서 구멍 ${deg(o.rear).toFixed(2)}° 가늠쇠 ${deg(o.post).toFixed(2)}°, 구멍 거리 ${(-o.rear[2]).toFixed(3)} m`
      : `${name}: 조준기 정보 없음(__bc.optic)`)).join(' / '));
    const ok3 = res.every(({ o }) => o && o.muzzleDeg <= 0.3);
    rec('(조3) 가늠자로 조준하면 총구 방향이 화면 가운데에서 0.3° 안이다', ok3, res.map(({ name, o }) => `${name} ${o ? o.muzzleDeg.toFixed(3) + '°' : '정보 없음'}`).join(', '));
  }
  // (소1)(소2) 소매 속(소매 속 묶음, 2026-11-25). A/B 90의 한 판정이 재장전 연속 프레임에서 '장갑 가운데가 검은 구멍처럼 비어 보인다', 맞는 장면에서
  //  '장갑 위의 검은 원반 형체'를 적었다. 소매는 양끝이 열린 원통이고 손목 끝 반지름(5.6 cm)이 장갑 소맷부리(3.2 × 2.4 cm)보다 커서, 팔뚝 축이 렌즈 쪽을
  //  향하면 소매 안쪽 뒷면이 보인다. 팔 풀이는 손의 방향을 보지 않아 손목이 사람 손목보다 크게 꺾인다(가만히 든 받침손 114°).
  //  다섯 장면(소총 재장전, 권총 재장전, 소총 낮춤 가만히, 파쿠르 짚기, 피격)의 프레임마다 뷰모델을 색칠해 렌즈·센서 효과 없이 그리고
  //   (소1) 소매와 장갑의 안쪽 뒷면이 화면의 0.05% 이하다
  //   (소2) 그린 팔뚝 축과 장갑 축(손바닥 → 소맷부리)이 벌어진 각이 두 손 모두 90° 이하다(사람 손목은 굽힘 80°, 젖힘 70°, 옆으로 20~40°까지 꺾인다)
  //   (소3) 장갑 소맷부리가 팔뚝 소매를 뚫고 나오지 않는다(소맷부리 묶음, 2026-11-28). 천 소매는 윗면이 팔에 얹혀 손목 쪽으로 가늘어지는데,
  //        그보다 굵은 소맷부리가 천을 2~3 mm 뚫고 나와 A/B 111에서 '소매 위의 검은 점'으로 읽혔다. 소맷부리 쪽 장갑 꼭짓점(묶음 자세 z ≥ 0.030)을
  //        소매 좌표(길이, 각)로 옮겨 그 자리의 소매 겉면보다 0.3 mm 안쪽까지 오는 것을 센다. 두 손 모두 0개여야 한다
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md). CHECK_ONLY=sleeve 이면 이 검사만 돈다
  async function sleeveChecks() {
    const sharp = (await import('sharp')).default;
    const paint = (Q) => Q.evaluate(() => {
      const g = window.__bc.game(), vm = g.vm;
      const under = (o, anc) => { for (let x = o; x; x = x.parent) if (x === anc) return true; return false; };
      const mk = (src, rgb, side) => { const m = src.clone(); m.vertexColors = false; m.map = null; m.normalMap = null; m.color.setRGB(0, 0, 0); m.emissive.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255); m.emissiveIntensity = 1; m.envMapIntensity = 0; if (m.sheenColor) m.sheenColor.setRGB(0, 0, 0); m.specularIntensity = 0; m.roughness = 1; m.metalness = 0; m.side = side; m.needsUpdate = true; return m; };
      const meshes = [];
      for (const p of [vm.root, ...vm.arms].filter(Boolean)) p.traverse((o) => { if (o.isMesh && o.material && !Array.isArray(o.material) && o.name !== 'sleevecheck-back') meshes.push(o); });
      for (const o of meshes) {
        const n = o.material.name, src = o.material;
        if (o.userData.sleeveCheck || (n !== 'sleeve' && n !== 'glove') || !src.emissive) continue;
        o.userData.sleeveCheck = true;
        o.material = mk(src, n === 'sleeve' ? [0, 255, 0] : under(o, vm.handL) ? [255, 0, 0] : [255, 255, 0], 0);   // 앞면
        const twin = new o.constructor(o.geometry, mk(src, n === 'sleeve' ? [255, 0, 255] : [255, 140, 0], 1));   // 뒷면(안쪽)
        if (o.isSkinnedMesh) twin.bind(o.skeleton, o.bindMatrix);
        twin.name = 'sleevecheck-back'; twin.frustumCulled = false; o.add(twin);
      }
      window.__bc.vmView({ fp: true, raw: true });
    });
    const sample = async (Q) => {
      await Q.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const png = await Q.screenshot({ type: 'png' }), raw = await sharp(png).raw().toBuffer({ resolveWithObject: true });
      const dt = raw.data, ch = raw.info.channels, px = raw.info.width * raw.info.height;
      let inside = 0;
      for (let i = 0; i < dt.length; i += ch) { const R = dt[i], G = dt[i + 1], B = dt[i + 2]; if ((R > 200 && B > 200 && G < 60) || (R > 200 && G > 100 && G < 180 && B < 60)) inside++; }
      const geo = await Q.evaluate(() => {
        const vm = window.__bc.game().vm;
        const deg = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * 180 / Math.PI;
        const one = (hand, cuff, elbow) => {
          const w = hand.localToWorld(hand.position.clone().set(0, 0, cuff));
          const back = hand.localToWorld(hand.position.clone().set(0, 0, cuff + 0.1)).sub(w).normalize();
          return deg(back, elbow.clone().sub(w).normalize());
        };
        // (소3): 소맷부리 쪽 장갑 꼭짓점이 팔뚝 소매(120 × 110 관) 겉면 밖으로 나온 수
        const M = vm.foreL.matrixWorld.constructor, p = vm.foreL.position.clone();
        let poke = 0, out = 0;
        for (const [hand, fore] of [[vm.handL, vm.foreL], [vm.handR, vm.foreR]]) {
          if (!hand || !fore || !fore.visible) continue;
          const sp = fore.geometry.attributes.position, COLS = 120, ROWS = 110;
          if (sp.count !== (COLS + 1) * (ROWS + 1)) continue;
          fore.updateMatrixWorld(true); const inv = new M().copy(fore.matrixWorld).invert();
          const rs = (x, y) => Math.hypot(sp.getX(y * (COLS + 1) + x), sp.getZ(y * (COLS + 1) + x));
          const gl = []; hand.traverse((o) => { if (o.isMesh && o.material && o.material.name === 'glove' && o.visible && o.name !== 'sleevecheck-back') gl.push(o); });
          for (const m of gl) {
            m.updateMatrixWorld(true);
            const pos = m.geometry.attributes.position;
            for (let i = 0; i < pos.count; i++) {
              if (pos.getZ(i) < 0.030) continue;
              m.getVertexPosition(i, p); p.applyMatrix4(m.matrixWorld).applyMatrix4(inv);
              if (p.y < 0.01 || p.y > 0.99) continue;
              const r = Math.hypot(p.x, p.z), u = ((Math.atan2(p.x, p.z) / (Math.PI * 2)) % 1 + 1) % 1;
              const fx = u * COLS, x0 = Math.floor(fx) % COLS, tx = fx - Math.floor(fx), fy = (1 - p.y) * ROWS, y0 = Math.min(ROWS - 1, Math.floor(fy)), ty = fy - y0;
              const R = (rs(x0, y0) * (1 - tx) + rs(x0 + 1, y0) * tx) * (1 - ty) + (rs(x0, y0 + 1) * (1 - tx) + rs(x0 + 1, y0 + 1) * tx) * ty;
              if (r > R - 0.0003) { poke++; out = Math.max(out, r - R); }
            }
          }
        }
        return { L: one(vm.handL, vm.cuffL ?? 0.042, vm.elbowW[1]), R: one(vm.handR, 0.042, vm.elbowW[0]), poke, out };
      });
      return { inside: inside / px * 100, ...geo, png };
    };
    const CASES = [
      { name: '소총 재장전', q: 'view=4', settle: 60, frames: 150, every: 3, at: { 0: ['down', 'KeyR'], 2: ['up', 'KeyR'] } },
      { name: '권총 재장전', q: 'view=4', settle: 60, pistol: true, frames: 120, every: 3, at: { 0: ['down', 'KeyR'], 2: ['up', 'KeyR'] } },
      { name: '소총 낮춤 가만히', q: 'view=0', settle: 150, frames: 60, every: 10, at: {} },
      { name: '파쿠르 짚기', q: 'vp=1.92,-15.4,-1.5708,-0.12', settle: 156, frames: 70, every: 2, at: { 4: ['down', 'Space'], 7: ['up', 'Space'], 13: ['down', 'Space'], 16: ['up', 'Space'] } },
      { name: '피격', q: 'view=8', settle: 0, hit: true, frames: 40, every: 2, at: {} },
    ];
    // (소3)은 꺼 둔 천 소매를 켠 페이지(window.__clothOpt = { on: true })에서도 잰다. 기본 소매(함수 소매, 반지름 5 cm 넘음)만 재면
    // 얇은 소맷부리가 늘 그 안에 들어 검사가 아무것도 지키지 못한다(2026-11-28 천 소매를 다시 끔)
    const runCases = async (cloth) => { const res = [];
    for (const c of CASES) {
      const g = await openGame(L.context, `test=1&clock=manual&seed=11&${c.q}`, cloth ? { init: [(o) => { window.__clothOpt = o; }, cloth] } : {}), Q = g.page; await clickStart(Q);
      const stepQ = (k) => Q.evaluate((m) => window.__bc.step(m), k);
      if (c.settle) await stepQ(c.settle);
      if (c.pistol) { await Q.keyboard.down('Digit2'); await stepQ(2); await Q.keyboard.up('Digit2'); await stepQ(60); }
      let hit = !c.hit;
      for (let i = 0; i < 1500 && !hit; i++) hit = (await stepQ(1)).playerHits > 0;
      await paint(Q);
      let worst = { inside: 0, f: -1 }, bendL = 0, bendR = 0, poke = { n: 0, out: 0, f: -1 };
      for (let f = 0; f <= c.frames; f++) {
        const a = c.at[f]; if (a) await (a[0] === 'down' ? Q.keyboard.down(a[1]) : Q.keyboard.up(a[1]));
        await stepQ(1);
        if (f % c.every) continue;
        const s = await sample(Q);
        if (s.inside > worst.inside) { worst = { inside: s.inside, f }; if (process.env.SLEEVE_PNG) { fs.mkdirSync(process.env.SLEEVE_PNG, { recursive: true }); fs.writeFileSync(path.join(process.env.SLEEVE_PNG, `${c.name}.png`), s.png); } }   // 살펴보기용: 가장 많이 보인 프레임
        bendL = Math.max(bendL, s.L); bendR = Math.max(bendR, s.R);
        if (s.poke > poke.n) poke = { n: s.poke, out: s.out, f };
      }
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await Q.close();
      res.push({ name: c.name, hit, worst, bendL, bendR, poke });
    }
    return res; };
    const res = await runCases(null), resC = await runCases({ on: true });
    const ok1 = res.every((r) => r.hit && r.worst.inside <= 0.05), ok2 = res.every((r) => r.hit && r.bendL <= 90 && r.bendR <= 90);
    const ok3 = [...res, ...resC].every((r) => r.hit && r.poke.n === 0);
    const pokeTxt = (rs) => rs.map((r) => `${r.name} ${r.poke.n}개${r.poke.n ? `(f${r.poke.f}, 최대 ${(r.poke.out * 1000).toFixed(1)} mm 밖)` : ''}`).join(', ');
    rec('(소1) 소매와 장갑의 안쪽이 화면에 보이지 않는다(0.05% 이하)', ok1,
      res.map((r) => `${r.name} ${r.hit ? `최대 ${r.worst.inside.toFixed(3)}%${r.worst.f >= 0 ? `(f${r.worst.f})` : ''}` : '피격이 일어나지 않음'}`).join(', '));
    rec('(소2) 손목이 사람 손목보다 크게 꺾이지 않는다(팔뚝 축과 장갑 축 90° 이하)', ok2,
      res.map((r) => `${r.name} 왼손 ${r.bendL.toFixed(1)}° 오른손 ${r.bendR.toFixed(1)}°`).join(', '));
    rec('(소3) 장갑 소맷부리가 팔뚝 소매를 뚫고 나오지 않는다(꼭짓점 0개)', ok3, `기본 소매: ${pokeTxt(res)} / 천 소매(켬): ${pokeTxt(resC)}`);
  }
  // (받1)(받2) 소총 받침손(왼손)이 실제 쥐는 법으로, 사람 팔이 닿는 자리를 쥔다(왼손 파지법 묶음, 2026-11-24. 사용자 플레이 기록 '총기 파지법이 이상함, 왼손 위치').
  //  이전 빌드는 핸드가드 윗면을 위에서 덮어 쥐었고(손등이 위, 손가락이 윗면을 넘어 오른쪽 옆으로), 손목이 왼쪽 어깨 관절에서 0.72~0.76 m였다(docs/grip-research.md).
  //  소총 낮춤·쏘기 다섯 장면(검사 (p)와 같은 자리)에서
  //   (받1) 왼손목(소매 끝 점, __bc.vmArms()의 reach)이 실제 왼쪽 어깨 관절에서 0.65 m 안이다. 사람 팔(위팔 0.31 + 팔뚝 0.27 m)에 어깨를 앞으로 내미는 몫을 조금 더한 거리다
  //   (받2) __bc.vmHands()의 왼손(총 좌표)에서 ① 손바닥이 위를 본다(손등 방향의 높이 성분 −0.71 이하, 아래에서 45° 안)
  //         ② 손바닥 가운데가 핸드가드 아랫면(높이 0.037) 아래 8 mm 안쪽까지에 있고 핸드가드 폭(x ±0.035)과 길이(z −0.54~−0.23) 안에 있다
  //         2026-12-05 사용자 지시('총열 덮개를 왼손이 아래에서 받쳐 주듯이 잡아야 한다', 사진: 손바닥이 핸드가드 밑을 받친 사수)로 전통식(손바닥 받침)으로 바꿨다.
  //         그 전의 (받2)는 엄지 걸침 쥐기(손바닥이 핸드가드 왼쪽 옆, 손등이 바깥 위)를 요구했다(2026-11-24 조사, docs/grip-research.md). 바꾼 (받2)가
  //         고치기 전 빌드(옆 쥐기)에서 실패하는 것을 먼저 확인했다(PROGRESS.md 2026-12-05)
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md). CHECK_ONLY=grip 이면 이 검사만 돈다
  async function gripChecks() {
    const CASES = [['소총 낮춤 마당', 0, 0], ['소총 낮춤 복도', 2, 0], ['소총 쏘기 방', 7, 1], ['소총 쏘기 마당', 0, 1], ['소총 쏘기 홀', 3, 1]];
    const b1 = [], b2 = [], b3 = [], reach = [], backY = [], palms = [], butts = [], elbowUp = [];
    for (const [name, view, alert] of CASES) {
      const g = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}`), Q = g.page; await clickStart(Q);
      const stepQ = (k) => Q.evaluate((m) => window.__bc.step(m), k);
      await Q.evaluate((a) => window.__bc.vmTune({ alert: a, carry: 0 }), alert);
      await stepQ(180);
      const a = await Q.evaluate(() => window.__bc.vmArms());
      const h = await Q.evaluate(() => (window.__bc.vmHands ? window.__bc.vmHands() : null));
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await Q.close();
      reach.push(a.L.reach);
      if (a.L.reach > 0.65) b1.push(`${name} ${a.L.reach} m`);
      // (받3) 그린 받침팔의 팔꿈치가 손목보다 낮다(조사의 '팔꿈치는 핸드가드보다 아래', docs/grip-research.md). 개머리판 끝의 자리는 재서 적기만 한다.
      //  총 높이 실험 묶음(2026-11-25)에서 처음에는 개머리판 끝이 어깨 주머니(어깨 관절 0.19, 0.08, 0.10에서 안쪽 1~9 cm, 아래 12 cm~위 2 cm)에 있을 것도
      //  요구했다. 그렇게 올린 빌드가 A/B 92에서 0–36으로 졌다(조준경 접안부가 렌즈 높이 위로 솟아 '총을 하늘로 세웠다'로 읽힘). 반박된 조건이라 거뒀다(PROGRESS.md)
      const eU = +(a.L.drawn.e[1] - a.L.drawn.w[1]).toFixed(3); elbowUp.push(eU);
      if (eU >= 0) b3.push(`${name} 팔꿈치가 손목보다 ${eU} m 높음`);
      if (h && h.butt) butts.push(h.butt);
      if (!h || h.weapon !== 'rifle') { b2.push(`${name} 손 자세를 읽지 못함`); continue; }
      const hl = h.L; backY.push(hl.back[1]); palms.push(hl.palm);
      if (hl.back[1] > -0.71) b2.push(`${name} 손등 높이 성분 ${hl.back[1]}`);
      if (hl.palm[1] > 0.045 || hl.palm[1] < 0.029 || Math.abs(hl.palm[0]) > 0.035 || hl.palm[2] < -0.54 || hl.palm[2] > -0.23) b2.push(`${name} 손바닥 가운데 ${hl.palm.join(',')}`);
    }
    const rg = (v) => (v.length ? `${Math.min(...v).toFixed(3)}~${Math.max(...v).toFixed(3)}` : '잴 수 없음');
    rec('(받1) 소총 받침손이 실제 어깨에서 닿는 자리에 있다', !b1.length, `왼쪽 어깨~왼손목 ${rg(reach)} m (0.65 이하)${b1.length ? ` 벗어남: ${b1.join('; ')}` : ''}`);
    rec('(받2) 소총 받침손이 핸드가드를 아래에서 받친다(손바닥이 위를 본다)', !b2.length,
      `손등 높이 성분 ${rg(backY)} (−0.71 이하), 손바닥 가운데 x ${rg(palms.map((p) => p[0]))} y ${rg(palms.map((p) => p[1]))}${b2.length ? ` 벗어남: ${b2.slice(0, 3).join('; ')}` : ''}`);
    rec('(받3) 소총 받침팔 팔꿈치가 손목보다 낮다', !b3.length,
      `팔꿈치−손목 높이 ${rg(elbowUp)} m (0 미만), 개머리판 끝(재기만 함) x ${rg(butts.map((p) => p[0]))} y ${rg(butts.map((p) => p[1]))} z ${rg(butts.map((p) => p[2]))}${b3.length ? ` 벗어남: ${b3.slice(0, 3).join('; ')}` : ''}`);
    // (받4) 소총 받침손 장갑이 가슴 카메라에서 보인다(받침손 묶음, 2026-11-28). 이전 빌드의 왼손은 손가락이 앞 아래 27°를 향해 시선과 20° 안으로
    //  나란했고, 손목이 손목 한계(85°)에 붙어 접힌 자리에 소매 끝이 모였다. 장갑은 화면의 0~0.02%로 손목 뒤에 숨고, 판정자는 소매 끝 덩어리를 손으로 읽었다.
    //  낮춤과 쏘기 자세의 시점 0·3·7(여섯 장면)을 3초 세운 뒤 렌즈 효과 없이 그리고, 왼손 장갑을 빨강으로 칠한 화면과 파랑으로 칠한 화면에서
    //  빨강 → 파랑으로 바뀐 화소를 센다(배경의 붉은 물체는 바뀌지 않으므로 세지 않는다). 여섯 장면 모두 0.15% 이상이어야 한다.
    //  0.15%는 렌즈 0.55 m 앞의 손등(9 × 10 cm)이 다 보일 때(약 0.35%)의 절반 안쪽이다. 고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md)
    //  2026-12-05 사용자 지시로 받침손을 손바닥 받침(핸드가드 밑)으로 바꾸며 기준을 0.04%로 낮췄다(사용자 승인). 손바닥 받침은 손이 핸드가드에 가려지는 쥐는 법이라
    //  장갑이 화면의 0.057~0.116%만 보인다(A/B 151의 낮춤 장면에서 판정자 넷이 손이 숨는다고 적음). 0.04%는 이 검사를 만든 문제(장갑이 소매 끝 뒤에 숨음, 0~0.02%)를 가르는 값이다
    //  받침손 돌림(weapons.js swivelOn)은 2026-11-28 사용자 결정 (가)로 기본으로 켰다((n)이 연사 때 총 원점도 센다). 기본 빌드로 판정하고,
    //  돌림을 끈 빌드(window.__gripOpt = { swivel: false })의 값은 재기만 해서 함께 적는다
    const sharp = (await import('sharp')).default;
    const G4 = [['낮춤 마당', 0, 0], ['낮춤 홀', 3, 0], ['낮춤 방', 7, 0], ['쏘기 마당', 0, 1], ['쏘기 홀', 3, 1], ['쏘기 방', 7, 1]];
    const glove = [], gloveOff = [];
    for (const [cfgOff, list] of [[false, glove], [true, gloveOff]]) for (const [name, view, alert] of G4) {
      const g = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}`, cfgOff ? { init: [(o) => { window.__gripOpt = o; }, { swivel: false }] } : {}), Q = g.page; await clickStart(Q);
      const stepQ = (k) => Q.evaluate((m) => window.__bc.step(m), k);
      await Q.evaluate((a) => window.__bc.vmTune({ alert: a, carry: 0 }), alert);
      await stepQ(180);
      const grab = async (rgb) => {
        await Q.evaluate((c) => {
          window.__bc.game().vm.handL.traverse((o) => {
            if (!o.isMesh || !o.material || Array.isArray(o.material) || o.material.name !== 'glove') return;
            if (!o.userData.glove4) { o.material = o.material.clone(); o.userData.glove4 = true; }
            const m = o.material; m.vertexColors = false; m.map = null; m.normalMap = null; m.color.setRGB(0, 0, 0); m.emissive.setRGB(c[0], c[1], c[2]); m.emissiveIntensity = 1;
            m.envMapIntensity = 0; if (m.sheenColor) m.sheenColor.setRGB(0, 0, 0); m.specularIntensity = 0; m.roughness = 1; m.metalness = 0; m.needsUpdate = true;
          });
          window.__bc.vmView({ fp: true, raw: true });
        }, rgb);
        await stepQ(1); await Q.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        return sharp(await Q.screenshot({ type: 'png' })).raw().toBuffer({ resolveWithObject: true });
      };
      const A = await grab([1, 0, 0]), B = await grab([0, 0, 1]);
      const ch = A.info.channels, px = A.info.width * A.info.height; let n = 0;
      for (let i = 0; i < A.data.length; i += ch) if (A.data[i] > 200 && A.data[i + 1] < 60 && A.data[i + 2] < 60 && B.data[i + 2] > 200 && B.data[i] < 60 && B.data[i + 1] < 60) n++;
      list.push({ name, pct: n / px * 100 });
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await Q.close();
    }
    rec('(받4) 소총 받침손 장갑이 가슴 카메라에서 보인다(여섯 장면 모두 0.04% 이상)', glove.every((r) => r.pct >= 0.04),
      `기본 빌드(돌림 켬): ${glove.map((r) => `${r.name} ${r.pct.toFixed(3)}%`).join(', ')} / 돌림 끔(window.__gripOpt, 재기만 함): ${gloveOff.map((r) => `${r.name} ${r.pct.toFixed(3)}%`).join(', ')}`);
    // (받5) 견착한 경계 자세에서 받침손이 총열 덮개를 쥔다(견착 파지법 묶음, 2026-12-01. 사용자 피드백 '줌 없이 견착해 쏘려 할 때 왼손이 총열 덮개로 오거나
    //  사진 3처럼 잡는 게 자연스럽다', 사진 3은 받침손이 덮개 앞쪽 밑을 쥐고 팔뚝이 화면 왼쪽 아래 모서리에서 들어온다). 이전 빌드는 모든 자세에서
    //  손바닥이 덮개 뒤끝(z −0.23)에서 1.5 cm 앞, 탄창 삽입구 바로 앞을 쥐었다. 소총 쏘기 세 장면(시점 7·0·3, 경계 1)에서
    //   ① 손바닥 가운데(__bc.vmHands()의 왼손, 총 좌표)가 덮개 뒤끝에서 6 cm 넘게 앞(z −0.29 이하)이고 덮개 앞끝(z −0.54)보다 4 cm 넘게 뒤(z −0.50 이상)다
    //   ② 그린 받침팔의 팔꿈치가 손목보다 왼쪽으로 8 cm, 아래로 8 cm 넘게 떨어져 있다(팔뚝이 화면 왼쪽 아래에서 들어온다)
    //  사용자가 괜찮다고 한 달리기 자세와 낮춤 자세는 바꾸지 않는다: ③ 달리기(W+Shift 2초, 시점 0)와 낮춤(시점 0·2)에서 손바닥이 덮개 뒤끝 4 cm 안(z −0.27 이상)이다
    //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md)
    const b5 = [], fireZ = [], restZ = [], elb = [];
    for (const [name, view, alert, sprint] of [['쏘기 방', 7, 1, 0], ['쏘기 마당', 0, 1, 0], ['쏘기 홀', 3, 1, 0], ['낮춤 마당', 0, 0, 0], ['낮춤 복도', 2, 0, 0], ['달리기 마당', 0, 0, 1]]) {
      const g = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}`), Q = g.page; await clickStart(Q);
      const stepQ = (k) => Q.evaluate((m) => window.__bc.step(m), k);
      await Q.evaluate((a) => window.__bc.vmTune({ alert: a, carry: 0 }), alert);
      if (sprint) { await Q.keyboard.down('KeyW'); await Q.keyboard.down('ShiftLeft'); await stepQ(120); }
      else await stepQ(180);
      const h = await Q.evaluate(() => (window.__bc.vmHands ? window.__bc.vmHands() : null));
      const a = await Q.evaluate(() => window.__bc.vmArms());
      if (sprint) { await Q.keyboard.up('ShiftLeft'); await Q.keyboard.up('KeyW'); }
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await Q.close();
      if (!h || h.weapon !== 'rifle') { b5.push(`${name} 손 자세를 읽지 못함`); continue; }
      const z = h.L.palm[2];
      if (alert) {
        fireZ.push(z);
        if (z > -0.29 || z < -0.5) b5.push(`${name} 손바닥 z ${z}`);
        const d = a.L.drawn, dx = +(d.e[0] - d.w[0]).toFixed(3), dy = +(d.e[1] - d.w[1]).toFixed(3); elb.push(`${name} ${dx},${dy}`);
        if (dx > -0.08 || dy > -0.08) b5.push(`${name} 팔꿈치−손목 x ${dx} y ${dy}`);
      } else {
        restZ.push(z);
        if (z < -0.27) b5.push(`${name} 손바닥 z ${z}(덮개 뒤끝 4 cm 밖)`);
      }
    }
    rec('(받5) 견착한 경계 자세에서 받침손이 총열 덮개를 쥔다(낮춤과 달리기는 그대로)', !b5.length,
      `쏘기 손바닥 z ${rg(fireZ)}(−0.29 이하), 팔꿈치−손목 ${elb.join('; ')}, 낮춤·달리기 손바닥 z ${rg(restZ)}(−0.27 이상)${b5.length ? ` 벗어남: ${b5.slice(0, 4).join('; ')}` : ''}`);
  }
  // (손1) 낮춰 든 소총을 쥔 손과 팔이 최종 화면(어안 왜곡 뒤)에 보인다(렌즈 앞 소총과 손 묶음, 2026-12-08).
  //  critic 85~89 다섯 라운드의 판정 셋 모두가 '손과 팔 없이 오른쪽 아래에 떠 있는 총'을 가장 큰 격차로 꼽았다. 지난 묶음들은 손의 보임을 렌즈 효과 없는(raw) 화면에서
  //  쟀는데, 그 화면은 화각이 OVERSCAN배 넓고 가운데 확대(uNorm)가 없어 최종 화면이 자르는 아래쪽 손까지 셌다(raw 0.6~0.8%인 오른손이 최종 화면에서는 0~0.06%).
  //  그래서 이 검사는 뷰모델을 단색으로 칠해 raw로 그린 뒤 post.js lensQ와 같은 식(게임의 uK, uK2, uNorm, uOver)으로 최종 화면 좌표로 옮겨 센다. 경통 테두리 밖(상 높이 0.8 넘음)은 세지 않는다.
  //  낮춤 자세 시점 0·1·2·4·5·6(정지 화면 01·02·03·05·06·07과 같은 시점, 156프레임)에서
  //   ① 장갑(두 손)과 소매가 화면 아래 14%를 뺀 가운데 띠(x 0.035~0.965, y 0.2~0.86, critic 비교 시트가 남기는 영역)에서 띠 넓이의 1.0% 이상(여섯 시점의 중앙값)
  //   ② 권총손잡이를 쥔 오른손 장갑이 최종 화면의 0.3% 이상인 시점이 여섯 중 넷 이상
  //  기준값은 고치기 전에 정했다: 고치기 전 빌드(5d5cf33)는 ① 0.045%, ② 0개였다. 경계 자세(시점 3·7)의 띠 안 손과 소매는 4.6~4.9%다. CHECK_ONLY=handview 이면 이 검사만 돈다
  async function handViewChecks() {
    const sharp = (await import('sharp')).default;
    const W = 1280, H = 720, VIEWS = [0, 1, 2, 4, 5, 6], rows = [];
    for (const view of VIEWS) {
      const g = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}`), Q = g.page; await clickStart(Q);
      await Q.evaluate((k) => window.__bc.step(k), 156);
      const lens = await Q.evaluate(() => {
        const g = window.__bc.game(), U = g.post.mCam.uniforms;
        const col = (o, rgb) => o.traverse((c) => {
          if (!c.isMesh || !c.material || Array.isArray(c.material)) return;
          const src = c.material; if (!src.color || !src.emissive) { c.visible = false; return; }
          const m = src.clone(); m.vertexColors = false; m.map = null; m.normalMap = null; m.color.setRGB(0, 0, 0); m.emissive.setRGB(...rgb); m.emissiveIntensity = 1; m.envMapIntensity = 0; if (m.sheenColor) m.sheenColor.setRGB(0, 0, 0); m.specularIntensity = 0; m.roughness = 1; m.metalness = 0; m.needsUpdate = true; c.material = m;
        });
        const arms = [g.vm.foreR, g.vm.foreL, g.vm.upR, g.vm.upL, g.vm.elR, g.vm.elL].filter(Boolean);
        col(g.vm.root, [0, 0, 1]);
        for (const p of arms) col(p, [0, 1, 0]);
        for (const p of [g.vm.root, ...arms]) p.traverse((c) => { if (c.isMesh && c.material && (c.material.name === 'sleeve' || (c.userData && c.userData.sleeve))) c.material.emissive.setRGB(0, 1, 0); });
        col(g.vm.handL, [1, 0, 0]); col(g.vm.handR, [1, 1, 0]);
        window.__bc.vmView({ fp: true, raw: true });
        return { k: U.uK.value, k2: U.uK2.value, norm: U.uNorm.value, over: U.uOver.value, rimS: U.uRimS.value };
      });
      await Q.evaluate((k) => window.__bc.step(k), 2);
      await Q.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const { data, info } = await sharp(await Q.screenshot({ type: 'png' })).raw().toBuffer({ resolveWithObject: true });
      const AS = W / H, full = { gL: 0, gR: 0, sl: 0, gun: 0 }, band = { gL: 0, gR: 0, sl: 0, gun: 0 };
      let nF = 0, nB = 0;
      for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
        const px = ((x + 0.5) / W - 0.5) * AS, py = 0.5 - (y + 0.5) / H;
        if (Math.hypot(px * lens.rimS, py) > 0.8) continue;
        const r2 = px * px + py * py, f = (1 + lens.k * r2 + lens.k2 * r2 * r2) / lens.norm;
        const u = px * f / AS / lens.over + 0.5, v = 0.5 - py * f / lens.over;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        const i = (Math.floor(v * info.height) * info.width + Math.floor(u * info.width)) * info.channels, R = data[i], G = data[i + 1], B = data[i + 2];
        const c = (R > 200 && G < 60 && B < 60) ? 'gL' : (R > 200 && G > 200 && B < 60) ? 'gR' : (G > 200 && R < 60 && B < 60) ? 'sl' : (B > 200 && R < 60 && G < 60) ? 'gun' : null;
        const inB = x / W >= 0.035 && x / W < 0.965 && y / H >= 0.2 && y / H < 0.86;
        nF++; if (inB) nB++;
        if (c) { full[c]++; if (inB) band[c]++; }
      }
      const pc = (n, d) => n / d * 100;
      rows.push({ view, hands: pc(band.gL + band.gR + band.sl, nB), gR: pc(full.gR, nF), gL: pc(full.gL, nF), sl: pc(full.sl, nF), gunB: pc(band.gun, nB) });
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await Q.close();
    }
    const med = [...rows.map((r) => r.hands)].sort((a, b) => a - b), median = (med[2] + med[3]) / 2, nR = rows.filter((r) => r.gR >= 0.3).length;
    rec('(손1) 낮춰 든 소총을 쥔 손과 팔이 최종 화면에 보인다(띠 안 손·소매 중앙값 1.0% 이상, 오른손 0.3% 이상인 시점 넷 이상)', median >= 1.0 && nR >= 4,
      `띠 안 손·소매 중앙값 ${median.toFixed(2)}%, 오른손 0.3% 이상 ${nR}/6 | ${rows.map((r) => `시점 ${r.view}: 띠 안 ${r.hands.toFixed(2)}% 오른손 ${r.gR.toFixed(2)}% 왼손 ${r.gL.toFixed(2)}% 소매 ${r.sl.toFixed(2)}% 띠 안 총 ${r.gunB.toFixed(1)}%`).join('; ')}`);
  }
  // (표1) 소매와 장갑의 표면 결이 최종 화면의 중간 띠에 남는다(장갑과 소매 표면 묶음, 2026-11-28). A/B 117~119의 판정자와 critic 65 셋이
  //  '소매와 장갑에 천의 결, 봉제선, 마모, 손가락 마디가 없어 점토처럼 읽힌다'를 공통 격차로 들었다. 잰 원인: 화면에서 4~16화소(렌즈 0.4 m에서 3~12 mm)의
  //  표면 정보를 만드는 도구가 없었다. 천 노멀 맵(0.3~5 mm 결)은 화소 하나 안팎이라 꺼도 띠 1~4가 0.03 안에서 같았고, 솔기와 골의 선은 꼭짓점(2~2.5 mm 간격)의 정점 색뿐이었다.
  //  시점 7(방, 소총 낮춤)·0(마당, 쏘기 자세)·12(권총)를 3초 세운 뒤 이웃 프레임에서 표면 층을 끈 화면, 켠 화면, 끈 화면을 찍는다
  //  (끔 = 소매·장갑 재질의 노멀 세기 0과 표면 층 세기 userData.surf 0. 그 값이 없는 빌드는 노멀만 끈다). 가리개는 소매와 장갑을 색을 맞바꿔 두 번 칠한 화면
  //  (렌즈 앞 흐림·압축·노이즈·주변부 흐림을 끔)에서 색이 맞바뀐 화소이고, 가장자리 3화소를 깎는다. 그 안에서 띠 1(약 4화소)과 띠 2(약 8화소)의 세기
  //  (가우스 차의 평균 절댓값, 화면값) 합이 켠 화면에서 끈 두 화면의 평균보다 가리개 밝기의 1.2% 이상 커야 한다(세 장면, 소매와 장갑 모두).
  //  1.2%는 방 장면 소매의 띠 1+2(밝기 대비 3.8%)를 레퍼런스 소매(5.5~6.6%) 가까이 올리는 몫이다. 고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md).
  //  CHECK_ONLY=surf 이면 이 검사만 돈다
  async function surfChecks() {
    const sharp = (await import('sharp')).default;
    const blur = (Y, w, h) => {
      const k = [1, 4, 6, 4, 1], t = new Float32Array(w * h), o = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -2; i <= 2; i++) s += k[i + 2] * Y[y * w + Math.min(w - 1, Math.max(0, x + i))]; t[y * w + x] = s / 16; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let i = -2; i <= 2; i++) s += k[i + 2] * t[Math.min(h - 1, Math.max(0, y + i)) * w + x]; o[y * w + x] = s / 16; }
      return o;
    };
    // 띠 1 + 띠 2의 세기와 가리개 밝기. 띠 단계의 가리개는 네 화소가 모두 가리개인 자리
    const band12 = (img, M0) => {
      let w = img.w, h = img.h, Y = img.Y, M = M0, mean = 0, n = 0, e = 0;
      for (let i = 0; i < Y.length; i++) if (M[i]) { mean += Y[i]; n++; }
      for (let lv = 0; lv < 3; lv++) {
        const b = blur(Y, w, h);
        if (lv > 0) { let s = 0, c = 0; for (let i = 0; i < Y.length; i++) if (M[i]) { s += Math.abs(Y[i] - b[i]); c++; } e += c > 30 ? s / c : NaN; }
        const w2 = w >> 1, h2 = h >> 1, Y2 = new Float32Array(w2 * h2), M2 = new Uint8Array(w2 * h2);
        for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { Y2[y * w2 + x] = b[2 * y * w + 2 * x]; M2[y * w2 + x] = M[2 * y * w + 2 * x] & M[2 * y * w + 2 * x + 1] & M[(2 * y + 1) * w + 2 * x] & M[(2 * y + 1) * w + 2 * x + 1]; }
        Y = Y2; M = M2; w = w2; h = h2;
      }
      return { e, mean: n ? mean / n : NaN, n };
    };
    const luma = ({ data, info }) => { const Y = new Float32Array(info.width * info.height); for (let i = 0, j = 0; i < Y.length; i++, j += info.channels) Y[i] = 0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2]; return { Y, w: info.width, h: info.height }; };
    const CASES = [['방 소총 낮춤', 7, 0], ['마당 소총 쏘기', 0, 1], ['권총', 12, 0]];
    const rows = [];
    for (const [name, view, alert] of CASES) {
      const g = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}`), Q = g.page; await clickStart(Q);
      if (alert) await Q.evaluate((a) => window.__bc.vmTune({ alert: a, carry: 0 }), alert);
      await Q.evaluate(() => window.__bc.step(179));
      const set = (o) => Q.evaluate((o) => {
        const vm = window.__bc.game().vm, mats = new Set();
        for (const p of [vm.root, vm.foreR, vm.foreL, vm.upR, vm.upL, vm.elR, vm.elL].filter(Boolean)) p.traverse((x) => { if (x.isMesh && x.material && !Array.isArray(x.material)) mats.add(x.material); });
        for (const m of mats) {
          if (m.name !== 'sleeve' && m.name !== 'glove') continue;
          if (o.surf !== undefined) {
            if (!m.userData.n0) m.userData.n0 = m.normalScale.clone();
            if (o.surf) m.normalScale.copy(m.userData.n0); else m.normalScale.set(0, 0);
            if (m.userData.surf) m.userData.surf.value = o.surf ? 1 : 0;
          }
          if (o.paint) {
            const c = o.paint[m.name === 'sleeve' ? 0 : 1];
            m.map = null; m.normalMap = null; m.vertexColors = false; m.color.setRGB(0, 0, 0); m.envMapIntensity = 0;
            if (m.sheenColor) m.sheenColor.setRGB(0, 0, 0); m.specularIntensity = 0;
            if (m.userData.surf) m.userData.surf.value = 0;
            m.emissive.setRGB(c[0], c[1], c[2]); m.emissiveIntensity = 0.6; m.needsUpdate = true;
          }
        }
      }, o);
      const raw = async () => {
        await Q.evaluate(() => window.__bc.step(1)); await Q.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        return sharp(await Q.screenshot({ type: 'png' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      };
      await set({ surf: false }); const off1 = luma(await raw());
      await set({ surf: true }); const on = luma(await raw());
      await set({ surf: false }); const off2 = luma(await raw());
      await Q.evaluate(() => window.__bc.postTune({ uDofK: 0, uDQ: 0, uSharp: 0, uNoise: 0, uFB: 0 }));
      await set({ paint: [[0, 1, 0], [1, 0, 0]] }); const A = await raw();
      await set({ paint: [[1, 0, 0], [0, 1, 0]] }); const B = await raw();
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await Q.close();
      const W = A.info.width, H = A.info.height, ch = A.info.channels, MS = new Uint8Array(W * H), MG = new Uint8Array(W * H);
      const grn = (d, j) => d[j + 1] > d[j] + 25 && d[j + 1] > d[j + 2] + 25, red = (d, j) => d[j] > d[j + 1] + 25 && d[j] > d[j + 2] + 25;
      for (let i = 0, j = 0; i < W * H; i++, j += ch) { if (grn(A.data, j) && red(B.data, j)) MS[i] = 1; else if (red(A.data, j) && grn(B.data, j)) MG[i] = 1; }
      const erode = (M) => { let a = M; for (let k = 0; k < 3; k++) { const b = new Uint8Array(W * H); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; b[i] = a[i] & a[i - 1] & a[i + 1] & a[i - W] & a[i + W]; } a = b; } return a; };
      for (const [part, M0] of [['소매', erode(MS)], ['장갑', erode(MG)]]) {
        const bOn = band12(on, M0), b1 = band12(off1, M0), b2 = band12(off2, M0);
        const d = bOn.e - (b1.e + b2.e) / 2, rel = (d / bOn.mean) * 100;
        rows.push({ name, part, rel, d, on: bOn.e, off: (b1.e + b2.e) / 2, mean: bOn.mean, n: bOn.n });
      }
    }
    // 사용자 결정 (가)(2026-11-29 승인, 2026-11-28 장갑과 소매 표면 묶음의 수정안): 장갑 줄은 값만 적는다. 쥔 손을 가슴에서 보면 손가락 마디는 대부분 총에 가려지고, 보이는 손등 니트(반사율 0.03)와
    //  고무 보호대에서 화면 1~3화소 폭의 솔기·주름은 띠 1+2를 바꾸지 못했다(장갑 방 -0.15%, 마당 0.10%, 권총 -1.46%. 켜면 조금 어두워져 노이즈 몫이 줄어 음수가 된다).
    //  판정자는 이 화면을 0.64배로 보고, 레퍼런스의 장갑도 그 크기에서 보이는 것은 손가락 윤곽과 마디의 반사다(결이나 박음질이 아니다). 장갑의 형상은 다른 묶음이다
    const bad = rows.filter((r) => r.part === '소매' && (!(r.rel >= 1.2) || r.n < 500));
    rec('(표1) 소매의 표면 결이 최종 화면의 중간 띠에 남는다(세 장면, 소매 밝기의 1.2% 이상. 장갑은 값만 적는다)', !bad.length,
      rows.map((r) => `${r.name} ${r.part} ${r.rel.toFixed(2)}%(띠1+2 ${r.off.toFixed(2)} → ${r.on.toFixed(2)}, 밝기 ${r.mean.toFixed(0)}, ${r.n}화소)`).join(', '));
  }
  // (r) 봇이 걸을 때 디딘 발이 땅에서 미끄러지지 않는다, (s) 쓰러질 때 무릎이 거꾸로 꺾이지 않는다(2단계 ②, 2026-11-18).
  //  판정자들이 '걸음이 뻣뻣하고 기계적', '마네킹'이라 적었다(A/B 68·69). 다리를 엉덩이에 매단 진자로 그려서 디딘 발이 몸과 함께 끌려갔다.
  //  (r) 연속 프레임 bot-walk-yard, bot-run-yard, bot-walk-room과 같은 자리에서 0.5초 걸은 뒤 1.5초 동안, 땅에 닿은 발(발목이 발 밑 땅에서 0.09 m 아래. 처음에는 몸 높이 기준이라 방 장면의 0.29 m 단에서 단 아래의 든 발까지 셌다)이
  //   두 프레임 사이에 수평으로 움직인 거리의 합이 몸이 움직인 거리의 10% 이하다
  //  (s) 마당, 방, 홀에서 쓰러진 봇의 4초 동안, 무릎이 엉덩이와 발목을 잇는 선에서 몸 뒤쪽으로 3 cm 넘게 나가지 않는다
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 2단계 ②). CHECK_ONLY=bot 이면 이 검사만 돈다
  async function botMotionChecks() {
    const open = async (vp, bots) => { const g = await openGame(L.context, `test=1&clock=manual&seed=11&vp=${vp}&bots=${bots}`); await clickStart(g.page); return g; };
    const close = async (g) => { extraErrors.push(...g.errors); extraExternal.push(...g.external); await g.page.close(); };
    const WALKS = [['마당 걷기', '6,20,0.22,0', '0,2.31,17.23,-1.35,march', 0], ['마당 달리기', '6,20,0.22,0', '0,-0.13,17.78,-1.35,run', 0], ['방 걷기', '8,-5.6,3.1416,0', '1,7.4,-3.2,-1.5708,march', 1]];
    const slips = [];
    for (const [name, vp, bots, i] of WALKS) {
      const g = await open(vp, bots);
      // 발 밑 땅 높이: 실내 바닥에서 땅 함수가 바깥 땅을 주면(0.45 m 넘게 차이) 봇이 선 높이를 쓴다
      const fr = await g.page.evaluate((i) => { const gr = (j, b) => { const h = window.__bc.ground(j[0], j[2], j[1] + 0.3); return h > -0.4 && Math.abs(h - b.pos[1]) < 0.45 ? h : b.pos[1]; }; window.__bc.step(30); const o = []; for (let k = 0; k < 90; k++) { window.__bc.step(1); const b = window.__bc.botJ(i); b.g = [gr(b.J[11], b), gr(b.J[14], b)]; b.gun = window.__bc.botGun(i); o.push(b); } return o; }, i);
      await close(g);
      let foot = 0, body = 0;
      for (let k = 1; k < fr.length; k++) {
        const a = fr[k - 1], b = fr[k];
        body += Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2]);
        for (const f of [11, 14]) {
          const gi = f === 11 ? 0 : 1;
          if (a.J[f][1] - a.g[gi] < 0.09 && b.J[f][1] - b.g[gi] < 0.09) foot += Math.hypot(b.J[f][0] - a.J[f][0], b.J[f][2] - a.J[f][2]);
        }
      }
      slips.push({ name, r: foot / Math.max(body, 1e-6), body, gl: Math.max(...fr.map((b) => b.gun.len)), gs: Math.max(...fr.map((b) => b.gun.sling)) });
    }
    rec('(r) 봇이 걸을 때 디딘 발이 미끄러지지 않는다', slips.every(s => s.r <= 0.1 && s.body > 0.5),
      slips.map(s => `${s.name} ${(s.r * 100).toFixed(0)}% (몸 ${s.body.toFixed(1)} m)`).join(', ') + ' (10% 이하)');
    const FALLS = [['마당', '6,20,0.22,0', '0,4.76,17.2,1.79,dead', 0], ['방', '8,-5.6,3.1416,-0.45', '1,8.5,-4.0,-2.8,dead', 1], ['홀', '2,-8,1.0,0.05', '2,-0.62,-9.1,-2.6,dead', 2]];
    const worst = [];
    for (const [name, vp, bots, i] of FALLS) {
      const g = await open(vp, bots);
      const w = await g.page.evaluate((i) => {
        const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = (a) => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
        let worst = 0, gl = 0, ge = 0, gs = 0;
        const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        for (let k = 0; k < 240; k++) {
          window.__bc.step(1);
          const J = window.__bc.botJ(i).J;
          const G = window.__bc.botGun(i);
          gl = Math.max(gl, G.len); gs = Math.max(gs, G.sling);
          if (G.phys) ge = Math.max(ge, dist(G.back, G.phys[0]), dist(G.front, G.phys[1]));
          const fwd = nrm(cross(sub(J[1], J[0]), sub(J[6], J[3])));
          for (const [h, kn, f] of [[9, 10, 11], [12, 13, 14]]) {
            const ax = nrm(sub(J[f], J[h])), v = sub(J[kn], J[h]), t = dot(v, ax), perp = [v[0] - ax[0] * t, v[1] - ax[1] * t, v[2] - ax[2] * t];
            worst = Math.max(worst, -dot(perp, fwd));
          }
        }
        return { worst, gl, ge, gs };
      }, i);
      await close(g);
      worst.push({ name, w: w.worst, gl: w.gl, ge: w.ge, gs: w.gs });
    }
    rec('(s) 쓰러질 때 무릎이 거꾸로 꺾이지 않는다', worst.every(x => x.w <= 0.03), worst.map(x => `${x.name} ${(x.w * 100).toFixed(1)} cm`).join(', ') + ' (3 cm 이하)');
    // (봇총1) 봇의 소총이 사람 키보다 긴 막대로 보이지 않는다(2026-12-07 봇의 몸과 자세 묶음). A/B 76·133에서 판정자들이 '쓰러질 때 소총이 사람 키보다 긴 막대'라고 적었다.
    //  보이는 소총(메시의 앞뒤 끝)이 0.95 m 이하(실제 카빈 0.84~0.9 m)이고, 쓰러지는 4초 동안 보이는 두 끝이 물리 막대(바닥·몸과 부딪는 두 점)의 두 끝에서 6 cm 안이며,
    //  어깨에서 총까지 잇는 멜빵이 0.9 m 이하다(서서 걷고 달릴 때와 쓰러질 때). 고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 2026-12-07)
    const gAll = [...slips.map((s) => ({ name: s.name, gl: s.gl, gs: s.gs, ge: 0 })), ...worst.map((x) => ({ name: x.name + ' 쓰러짐', gl: x.gl, gs: x.gs, ge: x.ge }))];
    rec('(봇총1) 봇의 소총이 0.95 m 이하이고, 쓰러질 때 보이는 총이 물리 막대와 6 cm 안에서 맞으며, 멜빵이 0.9 m 이하다', gAll.every((x) => x.gl <= 0.95 && x.ge <= 0.06 && x.gs <= 0.9),
      gAll.map((x) => `${x.name}: 총 ${x.gl.toFixed(2)} m, 멜빵 최대 ${x.gs.toFixed(2)} m` + (x.name.endsWith('쓰러짐') ? `, 끝 어긋남 최대 ${(x.ge * 100).toFixed(0)} cm` : '')).join(' / '));
    // (봇총2) 낮춘 총이 몸 윤곽 밖에서 보인다(2026-12-07 봇의 정면 실루엣 묶음). A/B 168에서 판정자들이 정면에 가까운 홀 장면의 봇을
    //  '팔을 내리고 꼿꼿이 선 마네킹'이라 적었다. 낮춘 총이 어두운 몸 위에 겹쳐 보이지 않았다.
    //  봇 넷을 마당의 트인 자리에 낮춘 자세로 세우고, 5 m 거리의 가슴 높이 카메라 8방향에서 몸 밖(배경 앞)에 보이는 소총 길이 ÷ 봇의 화면 키를 잰다(scripts/botvis.mjs).
    //  세 시각 평균으로 앞왼·앞오·왼·오른 각각 0.2 이상, 정면·앞왼·앞오의 평균 0.2 이상. 고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 2026-12-07 14:44)
    const vis = [];
    for (let i = 0; i < 4; i++) {
      const g = await open('6,20,0.22,0', `${i},${VIS_POS},1.79,idle`);
      const samples = [];
      for (const n of [156, 60, 60]) { await g.page.evaluate((n) => window.__bc.step(n), n); samples.push(...await g.page.evaluate(botVisMeasure, i)); }
      await close(g);
      vis.push({ i, s: samples.length === 3 ? visSummary(samples) : null });
    }
    rec('(봇총2) 낮춘 총이 몸 윤곽 밖에서 보인다', vis.every((x) => x.s && x.s.ok),
      vis.map((x) => x.s ? `봇 ${x.i} 앞 평균 ${x.s.front.toFixed(2)}, 앞왼 ${x.s.v[1].bg.toFixed(2)} 앞오 ${x.s.v[7].bg.toFixed(2)} 왼 ${x.s.v[2].bg.toFixed(2)} 오른 ${x.s.v[6].bg.toFixed(2)}` : `봇 ${x.i} 측정 없음`).join(' / ') + ` (각 ${VIS_MIN} 이상)`);
    // (봇팔1) 팔뼈가 늘어나지 않는다(2026-12-07 봇의 정면 실루엣 묶음, 끝 독립 검토에서 나옴). 낮춤 자세를 몸통 기준으로 바꾼 뒤
    //  받침손 자리가 왼어깨에서 팔 길이(0.6 m)보다 멀어져 봇 넷 중 셋의 아래팔이 8~27% 늘어났다. 두 마디 IK가 닿지 않는 손을 뼈를 늘려 따라갔다.
    //  봇 넷을 마당에 세워 서 있기(idle)·걷기(march)·겨눔(aim)에서 1초 넘게 두고, 두 팔 모두 아래팔 ÷ 위팔이 1.03 이하인지 본다(IK가 위팔을 0.3 H로 둔다)
    const armMeasure = () => window.__bc.game().bots.filter((b) => b.alive && !b.off).map((b) => {
      const d = (a, c) => b.J[a].distanceTo(b.J[c]);
      return { i: window.__bc.game().bots.indexOf(b), l: d(5, 4) / d(4, 3), r: d(8, 7) / d(7, 6) };
    });
    const arms = [];
    for (const mode of ['idle', 'march', 'aim']) {
      const g = await open('6,20,0.22,0', [0, 1, 2, 3].map((i) => `${i},${(1.5 + i * 2.5).toFixed(1)},16,1.79,${mode}`).join(';'));
      let worst = { l: 0, r: 0 }, n = 0;
      await g.page.evaluate(() => window.__bc.step(90));
      for (let k = 0; k < 6; k++) {
        await g.page.evaluate(() => window.__bc.step(15));
        for (const x of await g.page.evaluate(armMeasure)) { n++; if (x.l > worst.l) worst = { ...worst, l: x.l, li: x.i }; if (x.r > worst.r) worst = { ...worst, r: x.r, ri: x.i }; }
      }
      await close(g);
      arms.push({ mode, n, ...worst });
    }
    rec('(봇팔1) 봇의 팔뼈가 늘어나지 않는다(아래팔 ÷ 위팔 1.03 이하, 서 있기·걷기·겨눔)', arms.every((a) => a.n >= 20 && a.l <= 1.03 && a.r <= 1.03),
      arms.map((a) => `${a.mode}: 왼 최대 ${a.l.toFixed(3)}(봇 ${a.li ?? '-'}) 오른 최대 ${a.r.toFixed(3)}(봇 ${a.ri ?? '-'}), 표본 ${a.n}`).join(' / '));
  }
  // (t)(u)(v)(w) 봇의 엄폐·시야·제압·우회가 보이는 형상과 맞는다(3단계 ①, 2026-11-18). 기준은 탄이 쓰는 보이는 삼각형(BVH)이다.
  //  봇의 지각과 엄폐와 우회가 충돌 상자로 판단해서, 상자가 없는 드럼통과 방벽 뒤를 엄폐로 여기지 않고, 선반 빈틈 너머를 못 보고, 상자보다 낮은 그림 너머로 쏠 수 있었다.
  //  (u) 시야: 길목 점의 눈 × 사람 자리(앉음/섬) 쌍에서, 봇이 보인다는데 몸 다섯 점이 모두 가린 비율 1% 이하, 안 보인다는데 머리와 가슴이 트인 비율 2% 이하
  //  (t) 엄폐: 위협에게 드러난 봇이 고른 자리에서 앉은 몸이 위협에게 하나도 보이지 않는 비율 95% 이상, 10 m 안에 가리는 자리가 있는데 못 찾은 경우 20% 이하
  //  (v) 제압: 교전 중인 봇 머리 0.7 m 옆으로 탄 4발(0.13초 간격)이 지나가면 마지막 탄 뒤 1.5초 안에 앉거나 엄폐로 가거나 시선에서 빠진다(시드 10개 중 8개 이상).
  //   벽에서 멈춘 탄은 벽 너머의 봇을 제압하지 않는다
  //  (w) 우회: 측면 역할의 길이 정면 길보다 30% 넘게 덜 드러나는 경우가, 정면 길이 20% 넘게 드러나고 돌아갈 길이 있는 시나리오(자리 격자 전체에서 찾은
  //   가장 덜 드러나는 길이 정면보다 30% 넘게 덜 드러난다)의 80% 이상. 처음에는 돌아갈 길이 있는지 따지지 않았다. 마당 한가운데의 위협처럼 어떤 길로도
  //   드러나는 시나리오가 절반을 넘어서, 그 기준은 어떤 봇도 넘을 수 없었다(PROGRESS.md 3단계 ①). 고치기 전 빌드는 바뀐 기준에서도 실패한다(33%)
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 3단계 ①). CHECK_ONLY=ai 이면 이 검사만 돈다
  async function aiChecks() {
    const open = async (q) => { const g = await openGame(L.context, `test=1&clock=manual&${q}`); await clickStart(g.page); return g; };
    const close = async (g) => { extraErrors.push(...g.errors); extraExternal.push(...g.external); await g.page.close(); };
    const pct = (x) => (x * 100).toFixed(1) + '%';
    let g = await open('seed=11&bots=0,-15.5,2.6,0,idle');
    const S = await g.page.evaluate(() => window.__bc.ai('sight'));
    const C = await g.page.evaluate(() => window.__bc.ai('cover'));
    const F = await g.page.evaluate(() => window.__bc.ai('flank'));
    await close(g);
    rec('(u) 봇의 시야가 보이는 형상과 맞는다', S.falseSeeRate <= 0.01 && S.blindRate <= 0.02,
      `쌍 ${S.pairs}, 가린 몸을 봄 ${pct(S.falseSeeRate)}(1% 이하), 트인 몸을 못 봄 ${pct(S.blindRate)}(2% 이하)` + (S.exFalseSee.length ? ` 예: 봄 ${JSON.stringify(S.exFalseSee.slice(0, 2))}` : '') + (S.exBlind.length ? ` 못 봄 ${JSON.stringify(S.exBlind.slice(0, 2))}` : ''));
    rec('(t) 봇이 고른 엄폐가 실제로 몸을 가린다', C.badRate <= 0.05 && C.missRate <= 0.2,
      `시나리오 ${C.scenarios}, 고름 ${C.chosen}, 드러난 엄폐 ${C.bad}(${pct(C.badRate)}, 5% 이하), 못 고름 ${C.none} 중 놓침 ${C.missed}(${pct(C.missRate)}, 20% 이하)` + (C.exBad.length ? ` 예 ${JSON.stringify(C.exBad.slice(0, 2))}` : ''));
    rec('(w) 우회 길이 정면 길보다 덜 드러난다', F.altRate >= 0.8,
      `시나리오 ${F.rows}, 정면이 드러나고 돌아갈 길이 있는 ${F.alt} 중 우회가 나은 ${F.altBetter}(${pct(F.altRate)}, 80% 이상). 돌아갈 길과 상관없이 ${F.better}/${F.open}. 드러난 비율 평균 정면 ${F.meanDirect} 우회 ${F.meanFlank}, 길 짜기 평균 ${F.planMs} ms 최대 ${F.planMsMax} ms`);
    const sup = [];
    for (let seed = 1; seed <= 10; seed++) {
      g = await open(`seed=${seed}&vp=6,22,0.38,0&bots=0,2,12,-2.76,live`);
      sup.push(await g.page.evaluate(() => window.__bc.ai('suppress')));
      await close(g);
    }
    g = await open('seed=3&vp=0,8,0,0&bots=1,8,-2.6,0,idle');
    const wall = await g.page.evaluate(() => window.__bc.ai('suppress', { wall: true, i: 1 }));
    await close(g);
    const ok = sup.filter(s => s.engaged && s.reacted).length;
    rec('(v) 탄이 스치면 봇이 몸을 숨기고, 벽에 막힌 탄은 제압하지 않는다', ok >= 8 && wall.stopped === wall.shots && !wall.suppressedChanged,
      `반응 ${ok}/10(8 이상, 교전 ${sup.filter(s => s.engaged).length}, 첫 탄부터 반응까지 ${sup.filter(s => s.reacted).map(s => s.rt.toFixed(2)).join('/')}), 벽 탄 ${wall.stopped}/${wall.shots} 막힘, 제압됨 ${wall.suppressedChanged}`);
  }
  // (y) 배치 변주(3단계 ②): 같은 시드로 판을 8번 다시 시작한다.
  //  ① 변주: 8판의 배치(출발 자리, 봇 자리, 역할)가 모두 다르고, 출발 자리가 2곳 이상, 봇이 6개 넘는 구역에 놓이고, 앞 판 봇 자리에서 평균 5 m 넘게 옮겨진다
  //  ② 공정: 8판 모두 봇 자리와 순찰 점이 출발 지점의 눈에서 몸이 가렸고(보이는 형상), 출발 지점에서 15 m(순찰 점 12 m) 넘게 떨어졌고, 자리 격자로 이어졌고, 봇끼리 5 m 넘게 떨어졌다. 역할은 hold와 flank가 한 명 이상씩
  //  ③ 첫 접촉: 출발 자리에 가만히 서 있으면 8초 안에 봇이 플레이어를 보거나 쏘지 않는다(8판 모두). 25초 동안 봇마다 3 m 넘게 걷는다(막혀 서 있지 않다)
  //  ④ 재현: 같은 시드로 다시 열면 첫 판의 배치가 같다
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 3단계 ②). CHECK_ONLY=layout 이면 이 검사만 돈다
  async function layoutChecks() {
    const open = async (q) => { const g = await openGame(L.context, `test=1&clock=manual&${q}`); await clickStart(g.page); return g; };
    const close = async (g) => { extraErrors.push(...g.errors); extraExternal.push(...g.external); await g.page.close(); };
    let g = await open('seed=11');
    const Y = await g.page.evaluate(() => window.__bc.ai('layout'));
    await close(g);
    g = await open('seed=11');
    const Y2 = await g.page.evaluate(() => window.__bc.ai('layout', { rounds: 1, sim: 0.1 }));
    await close(g);
    rec('(y) ① 판마다 배치가 달라진다', Y.distinct === Y.rounds && Y.starts >= 2 && Y.areas >= 6 && Y.shift >= 5,
      `${Y.rounds}판 중 다른 배치 ${Y.distinct}, 출발 자리 ${Y.starts}곳(2 이상), 봇 구역 ${Y.areas}개(6 이상: ${Y.areaList.join(' ')}), 앞 판에서 옮겨진 거리 평균 ${Y.shift} m(5 이상)`);
    rec('(y) ② 배치가 공정하다', Y.fair === Y.rounds && Y.roleOk === Y.rounds,
      `공정한 판 ${Y.fair}/${Y.rounds}: 출발 지점에서 보이는 봇 자리 ${Y.seenSpawn}, 보이는 순찰 점 ${Y.seenPatrol}, 이어지지 않은 자리 ${Y.unreach}, 15 m 안의 봇 ${Y.close}, 봇 사이 최소 ${Y.minSep} m. 역할이 섞인 판 ${Y.roleOk}/${Y.rounds}` + (Y.fair < Y.rounds ? ` 예 ${JSON.stringify(Y.detail.find((d) => d.bots.some((b) => b[4] || b[5])) || Y.detail[0]).slice(0, 300)}` : ''));
    rec('(y) ③ 시작하자마자 맞지 않고, 봇이 막혀 서 있지 않다', Y.earlyContact === 0 && Y.stuck === 0,
      `8초 안의 첫 접촉 ${Y.earlyContact}/${Y.rounds}판(접촉 시각 ${Y.contactT.map((t) => t ?? '-').join('/')}초), 25초 동안 3 m 못 걸은 봇 ${Y.stuck}(가장 적게 걸은 봇 ${Y.walkedMin} m)`);
    rec('(y) ④ 같은 시드는 같은 배치', Y2.sig0 === Y.sig0, `${Y.sig0} / ${Y2.sig0}`);
  }
  // 다가오는 봇(2026-12-03, 사용자 플레이 '봇이 너무 빨리 다가온다. 넷이서 동시에 다가오는 느낌'): 시드 21로 판을 8번 새로 시작해, 출발 자리에 선 플레이어가
  //  4초 뒤 발밑에 세 발을 쏘고 그 자리에 머문다(체력은 채운다). 1.2초 넘게 계속 보인 봇은 하나씩 쏘아 쓰러뜨린다(0.8초 간격, 그 총성도 봇들이 듣는다).
  //  봇마다 총성 뒤 처음으로 플레이어를 보거나 8 m 안에 든 시각을 '닿음'으로 적는다(src/aiaudit.js approach).
  //  (다1) 한꺼번에 오지 않는다: 8판 모두 아무 10초 창 안에 닿은 봇이 2명 이하
  //  (다2) 빠르게 오지 않는다: 판마다 플레이어 쪽으로 가는(조사·수색) 봇의 걸음 빠르기 평균 2.0 m/s 이하, 총성 뒤 첫 닿음의 중앙값 10초 이상
  //  (다3) 경계한 봇이 멈춰 서지 않는다: 총성이나 동료의 소리를 듣고 경계한 봇이 90초 안에 모두 닿는다
  //  고치기 전 빌드에서 (다1)(다2)가 실패하는 것을 먼저 확인했다(PROGRESS.md 2026-12-03). CHECK_ONLY=approach 이면 이 검사만 돈다
  async function approachChecks() {
    const g = await openGame(L.context, 'test=1&clock=manual&seed=21');
    await clickStart(g.page);
    const D = [];
    for (let k = 0; k < 8; k++) D.push((await g.page.evaluate(() => window.__bc.ai('approach', { rounds: 1 }))).detail[0]);
    extraErrors.push(...g.errors); extraExternal.push(...g.external); await g.page.close();
    const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const bunch = D.map((o) => o.bunch), speed = D.map((o) => o.speed), firstMed = med(D.map((o) => o.first ?? 999)), stall = D.reduce((s, o) => s + o.stall, 0);
    const arr = D.map((o) => o.arrive.map((a) => a ?? '-').join('/')).join(' | ');
    rec('(다1) 총성 뒤 봇들이 한꺼번에 닿지 않는다(아무 10초 창 안에 2명 이하, 8판 모두)', bunch.every((b) => b <= 2), `판별 최대 ${bunch.join(',')} / 닿은 시각(초) ${arr}`);
    rec('(다2) 봇이 빠르게 닿지 않는다(다가오는 걸음 판마다 2.0 m/s 이하, 첫 닿음 중앙값 10초 이상)', speed.every((v) => v <= 2.0) && firstMed >= 10, `걸음 ${speed.join(', ')} m/s / 첫 닿음 ${D.map((o) => o.first ?? '-').join(', ')}초(중앙 ${firstMed})`);
    rec('(다3) 경계한 봇이 멈춰 서지 않는다(90초 안에 모두 닿음)', stall === 0, `경계하고 오지 않은 봇 ${stall} / 판별 ${D.map((o) => o.stall).join(',')}`);
  }
  // (z) 보면서 다가오는 봇(3단계 ②): 엄폐에서 이미 플레이어를 본 채 우회하러 나선 봇(상태 investigate, seeing 참)을 문간과 방 안 여섯 곳에서
  //  플레이어 0.5~1.2 m(가까움)와 6~9 m(멂) 옆에 두면, 2초 안에 교전으로 바꾸거나 쏜다. 자동 플레이가 문간에서 마지막 봇과 0.5 m에 붙어 선 채
  //  9분 동안 아무도 쏘지 않은 교착(2026-11-19)을 잡는다. 처음 만든 (z)는 경계만 한 봇(live)을 둬서 고치기 전 빌드에서도 통과했다. 그 뒤
  //  flankout으로 바꿔 고치기 전 빌드에서 실패하는 것을 확인했다
  async function contactChecks() {
    const rows = [];
    // [플레이어 x, z, 방향, 봇 x, z] : 정문 문간(바깥, 안), 로비, 복도, 창고 문간
    const cases = [[-7.3, -0.1, 3.14, -7.7, -0.5], [-7.5, 0.6, 3.14, -7.5, -0.4], [-7.4, -0.3, 0, -7.6, 0.5], [-9, -3, 1.6, -9.9, -3.4], [0, -5.8, 1.6, 0.8, -5.8], [4.6, -2.8, -1.6, 5.4, -2.6],
      [-7.5, 3, 3.14, -7.5, -3.5], [0, -5.8, 1.6, 7, -5.8], [-2, -10, 1.6, 4, -10]];
    for (const [px, pz, yaw, bx, bz] of cases) {
      const g = await openGame(L.context, `test=1&clock=manual&seed=21&vp=${px},${pz},${yaw},0&bots=0,${bx},${bz},${yaw + 3.14},flankout`);
      await clickStart(g.page);
      const r = await g.page.evaluate(() => { const b = window.__bc; const s0 = b.state(); b.step(120); const s = b.state(); return { st: s.bots[0].state, shots: s.stats.botShots - s0.stats.botShots, d: Math.hypot(s.player.x - s.bots[0].x, s.player.z - s.bots[0].z) }; });
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await g.page.close();
      rows.push({ at: [px, pz], ...r, ok: r.st === 'engage' || r.st === 'tocover' || r.st === 'cover' || r.shots > 0 });
    }
    rec('(z) 플레이어를 보면서 다가오는 봇은 교전으로 바꾼다', rows.every((r) => r.ok), rows.map((r) => `${r.at}: ${r.st} 발사 ${r.shots} 거리 ${r.d.toFixed(2)}`).join(' / '));
    // (z) ② 놓친 봇(3단계 ②): 플레이어를 놓치고 수색하는 봇이 멈춰 서지 않고, 60초 안에 플레이어 12 m 안으로 오거나 플레이어를 본다.
    //  마지막으로 안 자리가 닿을 수 없는 곳(울타리 밖, 벽 속)이거나 먼 곳이어도 그렇다. 자동 플레이가 마지막 봇을 2분 넘게 못 찾은 판(시드 7, 판 1)에서
    //  그 봇이 건물 뒤(-3.8, -19)에서 수색과 조사를 오가며 서 있었다(2026-11-19). 고치기 전 빌드에서 실패하는 것을 먼저 확인했다
    const lost = [];
    for (const [bx, bz, lx, lz] of [[-3.8, -19, -3.8, -25], [-3.8, -19, -1, -12.5], [-20, -14, -26, -14], [16, -6, 5, -8]]) {
      const g = await openGame(L.context, `test=1&clock=manual&seed=7&vp=-3,0.3,3.14,0&bots=0,${bx},${bz},0,lost,${lx},${lz}`);
      await clickStart(g.page);
      const r = await g.page.evaluate(() => { const b = window.__bc; let walked = 0, minD = 1e9, seen = false, last = null;
        for (let f = 0; f < 3600; f++) { b.step(1); const s = b.state(), q = s.bots[0]; if (last) walked += Math.hypot(q.x - last[0], q.z - last[1]); last = [q.x, q.z]; minD = Math.min(minD, Math.hypot(q.x - s.player.x, q.z - s.player.z)); if (q.state === 'engage') seen = true; if (seen || minD < 12) return { walked, minD, seen, t: f / 60 }; }
        return { walked, minD, seen, t: 60 }; });
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await g.page.close();
      lost.push({ at: [bx, bz, lx, lz], ...r, ok: r.seen || r.minD < 12 });
    }
    rec('(z) ② 놓친 봇은 멈춰 서지 않고 플레이어를 찾아온다', lost.every((r) => r.ok), lost.map((r) => `${r.at}: ${r.t.toFixed(0)}초, 걸음 ${r.walked.toFixed(1)} m, 최소 거리 ${r.minD.toFixed(1)} m${r.seen ? ', 봄' : ''}`).join(' / '));
  }
  // 피격과 제압 피드백(3단계 ③). 체력 표시가 없으니 맞은 것, 맞은 방향, 다친 정도, 탄이 스친 것을 카메라와 소리로만 알 수 있어야 한다.
  //  (피1) 맞은 방향: 마당 가운데(0, 16)에서 앞·뒤·왼쪽·오른쪽 6 m에서 8번씩 맞히면, 0.4초 안의 카메라 흔들림이 탄이 민 쪽을 따른다(왼쪽에서 맞으면 시선이 오른쪽으로,
  //        앞에서 맞으면 위로). 방향이 맞는 비율 90% 이상, 크기 중앙값 1.5° 이상
  //  (피2) 다친 정도: 한 발, 두 발 맞은 뒤 8~18초 사이의 가만히 선 카메라 흔들림과 숨소리 수가 다치지 않았을 때보다 크다(두 발 1.6배, 숨 1.3배 이상).
  //        회복하지 않는 체력이라 계속 남아야 한다. 두 발은 한 발보다 숨이 잦다(한 발과 두 발이 같은 숨 12번으로 통과한 뒤 더했다. 한 발 더 맞으면 쓰러지는 상태가 읽혀야 해서다)
  //  (제1) 탄이 스침: 0.5 m 옆으로 4발이 지나가면 스치는 소리(snap)가 탄이 지나간 자리에서 나고(재생 위치가 있고 탄 길에서 0.3 m 안),
  //        0.5초 안에 카메라가 0.8° 넘게 움찔하고, 뒤 10초 동안 숨이 1.2배 넘게 잦다. 3.5 m 옆으로 지나가는 탄에는 움찔하지 않는다(쏘지 않은 같은 창의 흔들림 + 0.25° 미만). 처음에는 '0.3° 미만'이었는데,
  //        고치기 전 빌드에서 쏘지 않아도 가만히 선 흔들림만으로 0.33°가 나와 어떤 빌드도 넘을 수 없어 고치기 전에 바꿨다
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 3단계 ③). CHECK_ONLY=feedback 이면 이 검사만 돈다
  async function feedbackChecks() {
    const g = await openGame(L.context, 'test=1&clock=manual&seed=5&vp=0,21,0,0');
    const P = g.page; await clickStart(P);
    const R = await P.evaluate(() => {
      const b = window.__bc, deg = 180 / Math.PI;
      const fresh = (z = 21) => { b.place(0, z, 0); b.step(40); };
      const watch = (n, pick) => { const c0 = b.cam(); let best = 0; for (let f = 0; f < n; f++) { b.step(1); const c = b.cam(); const v = pick(c, c0); if (Math.abs(v) > Math.abs(best)) best = v; } return best; };
      // (피1)
      const dirs = { left: [Math.PI / 2, (c, c0) => c.yaw - c0.yaw, -1], right: [-Math.PI / 2, (c, c0) => c.yaw - c0.yaw, 1], front: [0, (c, c0) => c.pitch - c0.pitch, 1], back: [Math.PI, (c, c0) => c.pitch - c0.pitch, -1] };
      const hit = {};
      for (const [k, [ang, pick, sign]] of Object.entries(dirs)) {
        const v = [];
        for (let i = 0; i < 8; i++) { fresh(16); b.shootPlayer(ang, 6, 0); v.push(watch(24, pick) * deg); }   // 마당 가운데에서 6 m. (0, 21)에서 12 m 뒤는 울타리 너머라 탄이 막혔다
        hit[k] = { ok: v.filter((x) => Math.sign(x) === sign).length, mag: v.map(Math.abs).sort((a, c) => a - c)[4], v: v.map((x) => +x.toFixed(2)) };
      }
      // (피2)
      const sway = (n) => { const a = []; for (let f = 0; f < n; f++) { b.step(1); const c = b.cam(); a.push([c.yaw, c.pitch]); } const my = a.reduce((s, x) => s + x[0], 0) / n, mp = a.reduce((s, x) => s + x[1], 0) / n; return Math.sqrt(a.reduce((s, x) => s + (x[0] - my) ** 2 + (x[1] - mp) ** 2, 0) / n) * deg; };
      const breaths = (log) => log.filter((e) => e.name.startsWith('breath')).length;
      const hurt = [];
      fresh(); b.step(480);
      for (let k = 0; k <= 2; k++) {
        if (k) { b.shootPlayer(0, 12, 0); b.step(480); }
        b.soundLog(true); const sw = sway(600); const br = breaths(b.soundLog(false));
        hurt.push({ hits: k, sway: +sw.toFixed(3), breaths: br, hp: Math.round(b.state().player.hp), alive: b.state().player.alive });
      }
      // (제1)
      const supp = {};
      for (const miss of [0.5, 3.5, null]) {   // null: 쏘지 않고 같은 창을 잰다(가만히 선 흔들림의 기준)
        fresh(); b.step(480);
        b.soundLog(true); b.step(600); const br0 = breaths(b.soundLog(false));
        b.soundLog(true);
        const c0 = b.cam(); let peak = 0; const shots = [];
        for (let i = 0; i < 4; i++) { if (miss !== null) shots.push(b.shootPlayer(Math.PI / 2, 15, miss)); for (let f = 0; f < 8; f++) { b.step(1); const c = b.cam(); peak = Math.max(peak, Math.hypot(c.yaw - c0.yaw, c.pitch - c0.pitch, c.roll - c0.roll)); } }
        for (let f = 0; f < 18; f++) { b.step(1); const c = b.cam(); peak = Math.max(peak, Math.hypot(c.yaw - c0.yaw, c.pitch - c0.pitch, c.roll - c0.roll)); }
        const log = b.soundLog(true);
        b.step(600); const br1 = breaths(b.soundLog(false));
        const snaps = log.filter((e) => e.name === 'snap');
        // 스치는 소리의 재생 위치가 탄 길에서 얼마나 떨어졌나
        const off = snaps.map((e) => { if (!e.pos) return null; let best = 1e9; for (const s of shots) { const [mx, my, mz] = s.m, [dx, dy, dz] = s.dir; const t = (e.pos[0] - mx) * dx + (e.pos[1] - my) * dy + (e.pos[2] - mz) * dz; best = Math.min(best, Math.hypot(mx + dx * t - e.pos[0], my + dy * t - e.pos[1], mz + dz * t - e.pos[2])); } return best; });
        supp[miss] = { snaps: snaps.length, placed: off.filter((o) => o !== null && o < 0.3).length, peak: +(peak * deg).toFixed(2), br0, br1, alive: b.state().player.alive };
      }
      return { hit, hurt, supp };
    });
    extraErrors.push(...g.errors); extraExternal.push(...g.external); await P.close();
    const H = R.hit, dirOk = Object.values(H).reduce((s, h) => s + h.ok, 0), dirMag = Object.values(H).map((h) => h.mag).sort((a, c) => a - c)[1];
    rec('(피1) 맞은 방향이 카메라 흔들림으로 읽힌다', dirOk >= 29 && Object.values(H).every((h) => h.mag >= 1.5),
      `방향 맞음 ${dirOk}/32(29 이상), 크기 중앙값 ` + Object.entries(H).map(([k, h]) => `${k} ${h.mag.toFixed(2)}°(${h.ok}/8)`).join(', ') + ' (1.5° 이상)');
    const [h0, h1, h2] = R.hurt;
    rec('(피2) 다친 정도가 흔들림과 숨소리로 남는다', h1.alive && h2.alive && h2.sway >= h0.sway * 1.6 && h1.sway > h0.sway * 1.15 && h2.breaths >= h0.breaths * 1.3 && h1.breaths > h0.breaths && h2.breaths > h1.breaths,
      R.hurt.map((h) => `${h.hits}발(체력 ${h.hp}): 흔들림 ${h.sway}°, 숨 ${h.breaths}번/10초`).join(' / '));
    const n = R.supp[0.5], f = R.supp[3.5], q = R.supp[null];
    rec('(제1) 스치는 탄은 그 자리에서 소리가 나고 몸이 움찔한다', n.snaps >= 3 && n.placed === n.snaps && n.peak >= 0.8 && n.peak >= q.peak + 0.5 && f.peak < q.peak + 0.25 && n.br1 >= n.br0 * 1.2 && n.alive,
      `0.5 m: 스침 소리 ${n.snaps}번 중 탄 길에 놓인 것 ${n.placed}, 움찔 ${n.peak}°(0.8 이상), 숨 ${n.br0} → ${n.br1}번/10초(1.2배) / 3.5 m: 스침 소리 ${f.snaps}번, 움찔 ${f.peak}°(쏘지 않은 창 ${q.peak}° + 0.25 미만)`);
  }
  // 2-11. 난이도(3단계 ④): 교전 표. 봇 하나와 '사람 기준 플레이어'(반응 0.25~0.45 s, 0.1 s 늦은 지각으로 시선을 맞춤, 총구가 몸통에 있을 때 쏨,
  //  12 m 밖은 조준경으로 끊어 쏨)를 수동 시계로 맞붙인다(src/aiaudit.js duel). 세 상황 × 7, 14, 25 m × 시드 두 개 × 24자리.
  //  (난1) 먼저 본 쪽이 이긴다: 봇이 경계하지 않고 다른 쪽을 볼 때 거리마다 플레이어 승 80% 이상
  //  (난2) 마주친 교전은 해볼 만하다: 둘 다 경계하고 서로 화면 안(15~35° 옆)일 때 전체 플레이어 승 40~75%, 거리마다 30% 이상
  //  (난3) 기습당해도 반응할 틈이 있다: 봇은 경계하며 보고 플레이어는 100° 옆을 볼 때, 봇이 처음 본 뒤 1.0 s 안에 쓰러지는 판 10% 이하, 플레이어 승 15% 이상
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 3단계 ④). CHECK_ONLY=difficulty 이면 이 검사만 돈다
  async function difficultyChecks() {
    const T = {};
    for (const seed of [1, 2]) {
      const g = await openGame(L.context, `test=1&clock=manual&seed=${seed}`);
      await clickStart(g.page);
      const R = await g.page.evaluate((seed) => window.__bc.ai('duel', { n: 24, seed }), seed);
      for (const [k, v] of Object.entries(R.table)) { const t = T[k] || (T[k] = { n: 0, win: 0, lose: 0, draw: 0, quick: 0 }); t.n += v.n; t.win += v.win; t.lose += v.lose; t.draw += v.draw; t.quick += v.quickDeath; }
      await g.page.close();
    }
    const pct = (a, b) => Math.round(100 * a / Math.max(1, b));
    const sum = (mode, key) => [7, 14, 25].reduce((s, d) => s + T[mode + d][key], 0);
    const cell = (mode) => [7, 14, 25].map((d) => `${d} m ${pct(T[mode + d].win, T[mode + d].n)}%(${T[mode + d].win}/${T[mode + d].lose}/${T[mode + d].draw})`).join(', ');
    rec('(난1) 먼저 본 쪽이 이긴다', [7, 14, 25].every((d) => T['first' + d].win >= T['first' + d].n * 0.8), `플레이어 승(승/패/비김) ${cell('first')} (거리마다 80% 이상)`);
    const ew = sum('even', 'win'), en = sum('even', 'n');
    rec('(난2) 마주친 교전은 해볼 만하다', ew >= en * 0.4 && ew <= en * 0.75 && [7, 14, 25].every((d) => T['even' + d].win >= T['even' + d].n * 0.3), `전체 ${pct(ew, en)}%(40~75%), ${cell('even')} (거리마다 30% 이상)`);
    const aq = sum('ambush', 'quick'), an = sum('ambush', 'n'), aw = sum('ambush', 'win');
    rec('(난3) 기습당해도 반응할 틈이 있다', aq <= an * 0.1 && aw >= an * 0.15, `봇이 본 뒤 1.0 s 안에 쓰러짐 ${aq}/${an} = ${pct(aq, an)}%(10% 이하, 거리별 ${[7, 14, 25].map((d) => T['ambush' + d].quick).join('/')}), 플레이어 승 ${pct(aw, an)}%(15% 이상), ${cell('ambush')}`);
  }
  // 2-12. 품질과 끊김(4단계 ①)
  //  (성1) 플레이 중에 셰이더를 만들지 않는다: 불러온 뒤 두 무기 사격(봇, 땅, 벽, 철망에 탄흔과 파편과 화염), 조준경, 재장전, 무기 바꾸기,
  //   봇 쓰러뜨리기, 플레이어 쓰러짐과 다시 시작을 수동 시계로 거치는 동안 한 번이라도 새로 생긴 셰이더 프로그램이 0이다. 새 셰이더는 그 프레임을 수십 ms 멈춘다
  //  (성3) 메뉴에서 바꾼 품질은 처음부터 그 품질로 불러온 것과 같다(레벨 삼각형, 켜진 형광등, 조준경 해상도, 렌더 배율)
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 4단계 ①). CHECK_ONLY=quality 이면 이 검사만 돈다
  async function qualityChecks() {
    {
      const g = await openGame(L.context, 'test=1&clock=manual&seed=3&vp=0,16,0,0&bots=0,0,10,3.14159,idle');
      const P = g.page; await clickStart(P);
      const step = (n) => P.evaluate((k) => window.__bc.step(k), n);
      await step(30);
      const base = new Set(await P.evaluate(() => window.__bc.programIds()));
      const fresh = new Map();
      const watch = async (n, label) => { for (let i = 0; i < n; i += 5) { await step(5); for (const id of await P.evaluate(() => window.__bc.programIds())) if (!base.has(id) && !fresh.has(id)) fresh.set(id, label); } };
      const mouse = makeMouse(P, 1280, 720); await mouse.center();
      const fire = async (n, label) => { await P.mouse.down(); await watch(n, label); await P.mouse.up(); await watch(30, label); };
      await fire(40, '소총으로 봇');
      await mouse.move(0, 160); await fire(20, '소총으로 땅'); await mouse.move(-350, -160); await mouse.move(-350, 0); await fire(20, '소총으로 옆');
      await mouse.move(350, 0); await mouse.move(350, 0);
      await P.mouse.down({ button: 'right' }); await watch(60, '조준경'); await fire(10, '조준경 사격'); await P.mouse.up({ button: 'right' }); await watch(30, '조준경');
      await P.keyboard.press('KeyR'); await watch(180, '재장전');
      await P.keyboard.press('Digit2'); await watch(90, '권총으로 바꿈');
      for (let k = 0; k < 4; k++) { await P.mouse.down(); await watch(5, '권총'); await P.mouse.up(); await watch(15, '권총'); }
      for (let k = 0; k < 4; k++) await mouse.move(350, 0); for (let k = 0; k < 3; k++) { await P.mouse.down(); await watch(5, '권총 뒤쪽'); await P.mouse.up(); await watch(15, '권총 뒤쪽'); }
      const kills = (await P.evaluate(() => window.__bc.state())).stats.kills;   // 다시 시작하면 0이 되므로 쓰러지기 전에 읽는다
      for (let k = 0; k < 4; k++) { await P.evaluate(() => window.__bc.shootPlayer(0.4, 8, 0)); await watch(20, '맞음'); }
      await watch(240, '쓰러짐과 다시 시작');
      const st = await P.evaluate(() => window.__bc.state());
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await P.close();
      const by = {}; for (const l of fresh.values()) by[l] = (by[l] || 0) + 1;
      rec('(성1) 플레이 중에 셰이더를 새로 만들지 않는다', fresh.size === 0 && kills >= 1 && st.stats.deaths >= 1,
        `새 셰이더 ${fresh.size}개${fresh.size ? ' (' + Object.entries(by).map(([k, v]) => `${k} ${v}`).join(', ') + ')' : ''}, 불러온 뒤 ${base.size}개. 거친 일: 발사 ${st.stats.shotsFired}, 봇 쓰러짐 ${kills}, 플레이어 쓰러짐 ${st.stats.deaths}`);
    }
    {
      const read = async (q, change) => {
        const g = await openGame(L.context, `test=1&clock=manual&seed=5&quality=${q}`); const P = g.page; await clickStart(P);
        if (change) {
          await Promise.all([P.waitForEvent('framenavigated', { timeout: 8000 }).catch(() => null), P.evaluate((c) => window.__bc.setQuality(c), change)]);
          await P.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 });
          await P.evaluate(() => window.__bc.step(5));
        }
        const r = await P.evaluate(() => window.__bc.renderInfo());
        await P.evaluate(() => { try { localStorage.removeItem('bc-settings'); } catch (e) {} });   // 저장된 품질이 뒤의 검사에 남지 않게
        extraErrors.push(...g.errors); extraExternal.push(...g.external); await P.close(); return r;
      };
      const fresh = await read('low'), changed = await read('high', 'low');
      const same = ['quality', 'levelTris', 'lights', 'scope', 'scale'].every((k) => fresh[k] === changed[k]);
      rec('(성3) 메뉴에서 바꾼 품질은 처음부터 그 품질로 불러온 것과 같다', same,
        `처음부터 low: 삼각형 ${fresh.levelTris}, 형광등 ${fresh.lights}, 조준경 ${fresh.scope}, 배율 ${fresh.scale} / high에서 low로 바꿈: 품질 ${changed.quality}, 삼각형 ${changed.levelTris}, 형광등 ${changed.lights}, 조준경 ${changed.scope}, 배율 ${changed.scale}`);
    }
  }
  if (process.env.CHECK_ONLY === 'quality') { await qualityChecks(); return; }
  // 2-13. 조작표와 안내(4단계 ③). 조작은 src/controls.js 한 곳에서 정하고, 게임 안 안내와 README의 조작 부분은 그 표에서 만든다
  //  (안1) 코드가 읽는 입력(키 이름, 좌·우클릭, 휠, 마우스 이동)과 조작표가 같다
  //  (안2) 메뉴와 일시정지 화면에 조작표의 모든 항목(키와 설명)이 보인다
  //  (안3) 조작표의 항목마다 그대로 해 보면 적힌 대로 된다. 확인이 없는 항목이 있으면 실패
  //  (안4) README.md에 실행 방법, 조작, 설정, 확인한 브라우저, 성능, 개발 명령, 알려진 한계가 있고, 조작 부분은 조작표와 같으며, 적힌 npm 명령과 파일이 있다
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 4단계 ③). CHECK_ONLY=controls 이면 이 검사만 돈다
  async function controlsChecks() {
    let C = null;
    try { C = await import('../src/controls.js'); } catch (e) { /* 조작표가 없다 */ }
    const table = C?.CONTROLS || [];
    // (안1) 코드가 읽는 입력: input.key('…')·pressed('…'), 그리고 좌클릭(lmb)·우클릭(rmb)·휠(wheel)·마우스 이동(dx, dy)을 읽는 곳
    {
      const read = new Set();
      for (const f of fs.readdirSync(path.join(ROOT, 'src'))) {
        if (!f.endsWith('.js') || f === 'aiaudit.js' || f === 'controls.js') continue;   // aiaudit는 시험용 입력을 쓰기만 한다
        const t = fs.readFileSync(path.join(ROOT, 'src', f), 'utf8');
        for (const m of t.matchAll(/\b(?:input|inp)\.(?:key|pressed)\('(\w+)'\)/g)) read.add(m[1]);
        if (/\b(?:input|inp)\.lmb\b(?!\s*=(?!=))/.test(t)) read.add('mouse:left');
        if (/\b(?:input|inp)\.rmb\b(?!\s*=(?!=))/.test(t)) read.add('mouse:right');
        if (/\b(?:input|inp)\.wheel\b(?!\s*=(?!=))/.test(t)) read.add('mouse:wheel');
        if (/\b(?:input|inp)\.d[xy]\b(?!\s*[+-]?=(?!=))/.test(t)) read.add('mouse:move');
      }
      const listed = new Set(table.flatMap((c) => c.input));
      const notListed = [...read].filter((k) => !listed.has(k)), notRead = [...listed].filter((k) => !read.has(k));
      rec('(안1) 코드가 읽는 입력과 조작표가 같다', table.length > 0 && notListed.length === 0 && notRead.length === 0,
        table.length ? `읽는 입력 ${read.size}개, 표의 입력 ${listed.size}개, 표에 없음 [${notListed.join(', ')}], 읽지 않음 [${notRead.join(', ')}]` : `조작표(src/controls.js)가 없다. 코드가 읽는 입력 ${[...read].join(', ')}`);
    }
    const g = await openGame(L.context, 'test=1&clock=manual&seed=11&vp=0,16,3.14159,0');
    const P = g.page;
    // (안2) 메뉴와 일시정지 화면의 안내
    // '계속'은 소리를 다시 켠 뒤(비동기) 판으로 돌아간다. 수동 시계를 넘기기 전에 돌아온 것을 기다린다
    const waitPlaying = (Pg) => Pg.waitForFunction(() => window.__bc.state().phase === 'playing', null, { timeout: 3000 }).catch(() => {});
    {
      const text = (id) => P.evaluate((i) => { const e = document.getElementById(i); return { on: e.classList.contains('on'), t: (e.querySelector('.keys')?.innerText || '').replace(/\s+/g, ' ') }; }, id);
      await P.waitForSelector('#btn-start', { state: 'visible' });
      const menu = await text('menu');
      await clickStart(P);
      await P.keyboard.press('Escape'); await P.evaluate(() => window.__bc.step(2));
      const pause = await text('pause');
      await P.click('#btn-resume'); await waitPlaying(P); await P.evaluate(() => window.__bc.step(2));
      const norm = (x) => x.replace(/\s+/g, ' ').trim();
      const miss = (t) => table.filter((c) => !t.includes(norm(c.key)) || !t.includes(norm(c.text))).map((c) => c.id);
      const mm = miss(menu.t), pm = miss(pause.t);
      rec('(안2) 메뉴와 일시정지 화면에 조작표의 모든 항목이 보인다', table.length > 0 && menu.on && pause.on && mm.length === 0 && pm.length === 0,
        table.length ? `메뉴에 없음 [${mm.join(', ')}], 일시정지에 없음 [${pm.join(', ')}] (일시정지 화면 ${pause.on ? '뜸' : '안 뜸'})` : `조작표가 없다. 메뉴 안내 "${menu.t.slice(0, 120)}", 일시정지 안내 "${pause.t.slice(0, 60)}"`);
    }
    // (안3) 표의 항목마다 해 본다. 수동 시계라 같은 입력이면 같은 결과다
    {
      const step = (n) => P.evaluate((k) => window.__bc.step(k), n);
      const st = () => P.evaluate(() => { const s = window.__bc.state(); return { ...s.player, shots: s.stats.shotsFired, phase: s.phase }; });
      const mouse = makeMouse(P, W, H); await mouse.center();
      const hold = async (code, n) => { await P.keyboard.down(code); await step(n); await P.keyboard.up(code); };
      const fwdOf = (a, b) => { const dx = b.x - a.x, dz = b.z - a.z; return { f: -Math.sin(a.yaw) * dx - Math.cos(a.yaw) * dz, r: Math.cos(a.yaw) * dx - Math.sin(a.yaw) * dz }; };
      const TESTS = {
        async move() {
          const out = []; let ok = true;
          for (const [code, ax, sign] of [['KeyW', 'f', 1], ['KeyS', 'f', -1], ['KeyD', 'r', 1], ['KeyA', 'r', -1]]) {
            const a = await st(); await hold(code, 40); await step(20); const b = await st(); const d = fwdOf(a, b)[ax] * sign;
            out.push(`${code.slice(3)} ${d.toFixed(2)} m`); if (!(d > 0.4)) ok = false;
          }
          return [ok, out.join(', ')];
        },
        async look() { const a = await st(); await mouse.move(160, 0); await step(30); const b = await st(); const d = Math.abs(b.yaw - a.yaw); return [d > 0.1, `몸 방향 ${d.toFixed(2)} rad`]; },
        async fire() {
          await P.keyboard.press('Digit1'); await step(70);
          let a = await st(); await P.mouse.down(); await step(30); await P.mouse.up(); await step(20); let b = await st(); const rifle = b.shots - a.shots;
          await P.keyboard.press('Digit2'); await step(70);
          a = await st(); await P.mouse.down(); await step(30); await P.mouse.up(); await step(20); b = await st(); const pistol = b.shots - a.shots;
          await P.keyboard.press('Digit1'); await step(70);
          return [rifle >= 3 && pistol === 1, `0.5초 누름: 소총 ${rifle}발, 권총 ${pistol}발`];
        },
        async ads() {
          await P.mouse.down({ button: 'right' }); await step(45); const a = await st(); const sc = await P.evaluate(() => window.__bc.scope()); await P.mouse.up({ button: 'right' }); await step(45); const b = await st();
          return [a.ads > 0.8 && sc.on && b.ads < 0.2, `누른 동안 조준 ${a.ads.toFixed(2)}, 조준경 ${sc.on}, 놓은 뒤 ${b.ads.toFixed(2)}`];
        },
        async reload() { await P.mouse.down(); await step(10); await P.mouse.up(); await step(20); await P.keyboard.press('KeyR'); await step(5); const a = await st(); await step(200); const b = await st(); return [a.reloading && !b.reloading, `R 뒤 재장전 중 ${a.reloading}, 3초 뒤 ${b.reloading}`]; },
        async sprint() {
          await P.keyboard.down('KeyW'); await step(40); const w = (await st()).speed;
          await P.keyboard.down('ShiftLeft'); await step(40); const r = (await st()).speed;
          await P.keyboard.up('ShiftLeft'); await P.keyboard.up('KeyW'); await step(40);
          return [r > w * 1.6, `걷기 ${w.toFixed(2)}, 달리기 ${r.toFixed(2)} m/s`];
        },
        // 천천히 걷기(2026-12-02): Ctrl 한 번에 느려지고 다시 누르면 돌아온다. 앞으로 걸은 만큼 뒤로 걸어 제자리로 온다
        async slow() {
          const speedW = async () => { await P.keyboard.down('KeyW'); await step(40); const v = (await st()).speed; await P.keyboard.up('KeyW'); await step(20); await hold('KeyS', 45); await step(20); return v; };
          const w = await speedW(); await P.keyboard.press('ControlLeft'); await step(2);
          const s = await speedW(); await P.keyboard.press('ControlLeft'); await step(2);
          const b = await speedW();
          return [s < w * 0.8 && b > w * 0.95, `걷기 ${w.toFixed(2)}, Ctrl 뒤 ${s.toFixed(2)}, 다시 Ctrl ${b.toFixed(2)} m/s`];
        },
        async crouch() { const a = await st(); await P.keyboard.press('KeyC'); await step(50); const b = await st(); await P.keyboard.press('KeyC'); await step(50); const c = await st(); return [a.eye - b.eye > 0.2 && Math.abs(c.eye - a.eye) < 0.05, `카메라 높이 ${a.eye.toFixed(2)} → C ${b.eye.toFixed(2)} → C ${c.eye.toFixed(2)} m`]; },
        async jump() {
          let top0 = 0, top1 = 0;
          for (const [ms, k] of [[50, 0], [400, 1]]) {
            await step(40); const y0 = (await st()).y; let top = y0;
            await P.keyboard.down('Space'); for (let i = 0; i < Math.round(ms / 1000 * 60); i++) { await step(1); top = Math.max(top, (await st()).y); }
            await P.keyboard.up('Space'); for (let i = 0; i < 60; i++) { await step(1); top = Math.max(top, (await st()).y); }
            if (k) top1 = top - y0; else top0 = top - y0;
          }
          return [top1 > 0.3 && top0 < top1 * 0.8, `짧게 ${top0.toFixed(2)} m, 길게 ${top1.toFixed(2)} m`];
        },
        async parkour() {
          const q = await openGame(L.context, 'test=1&clock=manual&seed=11&view=13'); const Q = q.page; await clickStart(Q);
          const s1 = (n) => Q.evaluate((k) => window.__bc.step(k), n), sq = () => Q.evaluate(() => window.__bc.state().player);
          await s1(20); const a = await sq();
          await Q.keyboard.down('KeyW'); await s1(12); await Q.keyboard.press('Space'); await s1(8); await Q.keyboard.press('Space');
          let kind = null; for (let i = 0; i < 120; i++) { await s1(1); const p = await sq(); kind = kind || p.parkour; }
          await Q.keyboard.up('KeyW'); await s1(20); const b = await sq();
          g.errors.push(...q.errors); g.external.push(...q.external); await Q.close();
          return [!!kind && b.z < a.z - 1.2, `${kind || '하지 않음'}, 방벽 앞 z ${a.z.toFixed(2)} → ${b.z.toFixed(2)}`];
        },
        // 무기 창(2026-12-05): 사격 연습에서 B로 열고 다시 B로 닫는다(대전에서는 출발 직후에만 열려 앞의 항목들이 움직이고 쏜 뒤라 따로 연다)
        async buy() {
          const q = await openGame(L.context, 'test=1&clock=manual&seed=11'); const Q = q.page;
          const ok = await Q.waitForSelector('#btn-range', { state: 'visible', timeout: 60000 }).then(() => true).catch(() => false);
          let a = false, b = true;
          if (ok) {
            await Q.click('#btn-range'); await Q.waitForFunction(() => window.__bc.state().phase === 'playing', null, { timeout: 15000 }).catch(() => {});
            const s1 = (n) => Q.evaluate((k) => window.__bc.step(k), n), open = () => Q.evaluate(() => !!window.__bc.state().buyOpen);
            await s1(10); await Q.keyboard.press('KeyB'); await s1(2); a = await open(); await Q.keyboard.press('KeyB'); await s1(2); b = await open();
          }
          g.errors.push(...q.errors); g.external.push(...q.external); await Q.close();
          return [ok && a && !b, ok ? `B → ${a ? '열림' : '안 열림'}, 다시 B → ${b ? '열림' : '닫힘'}` : '사격 연습 버튼이 없다'];
        },
        async weapon() { await P.keyboard.press('Digit2'); await step(70); const a = await st(); await P.keyboard.press('Digit1'); await step(70); const b = await st(); return [a.weapon === 'pistol' && b.weapon === 'rifle', `2 → ${a.weapon}, 1 → ${b.weapon}`]; },
        // 휠 사건은 보낸 뒤 한 화면 주기쯤 뒤에 들어온다. 들어온 것을 보고 시계를 넘긴다
        async wheel() {
          const spin = async () => { await P.mouse.wheel(0, 120); await P.waitForFunction(() => window.__bc.game().input.wheel !== 0, null, { timeout: 2000 }).catch(() => {}); };
          const a = await st(); await spin(); await step(70); const b = await st(); await spin(); await step(70); const c = await st(); return [b.weapon !== a.weapon && c.weapon === a.weapon, `${a.weapon} → 휠 ${b.weapon} → 휠 ${c.weapon}`]; },
        async pause() { await P.keyboard.press('Escape'); await step(2); const a = await st(); const on = await P.evaluate(() => document.getElementById('pause').classList.contains('on')); await P.click('#btn-resume'); await waitPlaying(P); await step(2); const b = await st(); return [a.phase === 'paused' && on && b.phase === 'playing', `Esc → ${a.phase}(일시정지 화면 ${on ? '뜸' : '안 뜸'}), 계속 → ${b.phase}`]; },
      };
      const out = [], bad = [];
      for (const c of table) {
        const t = TESTS[c.id];
        if (!t) { bad.push(c.id); out.push(`${c.id}: 확인 없음`); continue; }
        const [ok, d] = await t(); if (!ok) bad.push(c.id); out.push(`${c.key} ${ok ? '됨' : '안 됨'}(${d})`);
      }
      rec('(안3) 조작표의 항목마다 해 보면 적힌 대로 된다', table.length > 0 && bad.length === 0, table.length ? `${bad.length ? '안 됨 [' + bad.join(', ') + '] / ' : ''}${out.join(' / ')}` : '조작표가 없다');
    }
    extraErrors.push(...g.errors); extraExternal.push(...g.external); await P.close();
    // (안4) README
    {
      const f = path.join(ROOT, 'README.md'), has = fs.existsSync(f), t = has ? fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n') : '';
      const need = ['실행', '조작', '설정', '브라우저', '성능', '개발', '한계'];
      const heads = [...t.matchAll(/^#{2,3} (.+)$/gm)].map((m) => m[1]);
      const missH = need.filter((w) => !heads.some((h) => h.includes(w)));
      const blk = t.match(/<!-- controls:start -->\n([\s\S]*?)<!-- controls:end -->/);
      const same = !!(blk && C?.controlsMarkdown && blk[1].trim() === C.controlsMarkdown().trim());
      const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
      const cmds = [...new Set([...t.matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1]))], missC = cmds.filter((c) => !pkg[c]);
      const files = [...new Set([...t.matchAll(/`((?:src|scripts|docs|dist|local)\/[\w./-]+|[A-Z]+\.md)`/g)].map((m) => m[1]))], missF = files.filter((x) => !fs.existsSync(path.join(ROOT, x)));
      rec('(안4) README가 있고 조작표·명령·파일과 맞다', has && missH.length === 0 && same && missC.length === 0 && missF.length === 0,
        has ? `빠진 절 [${missH.join(', ')}], 조작 부분 ${same ? '조작표와 같음' : blk ? '조작표와 다름(npm run readme로 다시 만든다)' : '표시(controls:start/end) 없음'}, 명령 ${cmds.length}개 중 없음 [${missC.join(', ')}], 파일 ${files.length}개 중 없음 [${missF.join(', ')}]` : 'README.md가 없다');
    }
    await closeChecks();   // (키1)(키2). 전체 실행 줄은 그대로 둔다(local/god.patch가 그 줄을 고친다)
  }
  if (process.env.CHECK_ONLY === 'controls') { await controlsChecks(); return; }
  // 2-12z. 탭 닫힘 막기(2026-12-06 사용자 지시 '웹에서 ctrl + w 누르면 창 종료되는 단축키 때문에 키보드 조작할때 불편해 이거 막는거 필요해보이고').
  //  Ctrl은 천천히 걷기 켜고 끄기라, W를 누른 채 Ctrl을 누르면 W의 자동 반복이 Ctrl+W가 되어 탭이 닫힌다. Chrome은 Ctrl+W를 페이지가 막을 수 없는 단축키로 두므로
  //  대전·연습 중에는 탭을 닫으려 할 때 나가기 확인(beforeunload)을 띄우고, 막을 수 있는 Ctrl 조합(Ctrl+R 새로 고침, Ctrl+S 저장, Ctrl+D 북마크 따위)은 기본 동작을 막는다
  //  (키1) 대전 중 탭을 닫으면(page.close의 runBeforeUnload) 나가기 확인이 뜨고, 취소하면 게임이 그대로다. 메뉴에서는(눌러 본 페이지라도) 뜨지 않는다.
  //        일시정지에서 품질을 바꿔 다시 불러올 때도 뜨지 않는다
  //  (키2) 플레이 중 Ctrl과 함께 누른 게임 키(W A S D R C B 1 2 Space)의 브라우저 기본 동작을 막는다
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 2026-12-06 19:37). 바꾼 품질이 다른 검사에 남지 않게 따로 연 문맥에서 한다. CHECK_ONLY=close 이면 이 검사만 돈다
  async function closeChecks() {
    const ctx = await L.browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
    const watch = (P) => { const d = []; P.on('dialog', async (x) => { d.push(x.type()); await x.dismiss().catch(() => {}); }); return d; };
    const tryClose = async (P) => { await P.close({ runBeforeUnload: true }).catch(() => {}); for (let i = 0; i < 20 && !P.isClosed(); i++) await sleep(100); return P.isClosed(); };
    // 나가기 확인을 취소한 페이지는 page.close()가 끝나지 않는다(Chromium, out/dev/reloadfx/closehang.mjs로 확인). 페이지는 finally의 ctx.close()가 함께 닫는다
    const done = async (g) => { extraErrors.push(...g.errors); extraExternal.push(...g.external); };
    try {
      // ① 대전 중 탭 닫기
      const g1 = await openGame(ctx, 'test=1&clock=manual&seed=11'); await clickStart(g1.page); await g1.page.evaluate(() => window.__bc.step(30));
      const d1 = watch(g1.page), closed1 = await tryClose(g1.page);
      const ph1 = closed1 ? '닫힘' : await g1.page.evaluate(() => window.__bc.state().phase);
      // ② 메뉴에서 탭 닫기(설정을 열고 닫아 사용자 활성화가 있는 페이지)
      const g2 = await openGame(ctx, 'test=1&clock=manual&seed=11');
      await g2.page.click('#btn-settings'); await g2.page.click('#btn-settings-back');
      const d2 = watch(g2.page), closed2 = await tryClose(g2.page);
      // ③ 대전 중 일시정지 → 설정 → 품질 바꾸기(다시 불러온다)
      const g3 = await openGame(ctx, 'test=1&clock=manual&seed=11'), P3 = g3.page; await clickStart(P3); await P3.evaluate(() => window.__bc.step(10));
      const d3 = watch(P3);
      await P3.evaluate(() => window.__bc.game().pause()); await P3.click('#btn-settings2');
      const next = await P3.evaluate(() => { const el = document.getElementById('set-quality'); return [...el.options].map((o) => o.value).find((v) => v !== el.value); });
      const nav = P3.waitForEvent('load', { timeout: 20000 }).then(() => true).catch(() => false);
      await P3.selectOption('#set-quality', next);
      const reloaded = await nav;
      let ph3 = '다시 불러오지 않음';
      if (reloaded) { await P3.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 }).catch(() => {}); ph3 = await P3.evaluate(() => window.__bc.state().phase).catch(() => '읽지 못함'); }
      const ok1 = !closed1 && d1.includes('beforeunload') && (ph1 === 'playing' || ph1 === 'paused') && closed2 && d2.length === 0 && reloaded && d3.length === 0 && ph3 === 'menu';
      rec('(키1) 대전 중 탭을 닫으면 나가기 확인이 뜨고 취소하면 그대로다. 메뉴와 품질 바꾸기(다시 불러오기)에서는 뜨지 않는다', ok1,
        `대전 중: 확인 창 [${d1.join(', ') || '없음'}], ${closed1 ? '탭이 닫혔다' : '취소 뒤 ' + ph1} / 메뉴: 확인 창 [${d2.join(', ') || '없음'}], ${closed2 ? '닫힘' : '닫히지 않음'} / 품질 ${next}로 바꿈: 확인 창 [${d3.join(', ') || '없음'}], ${ph3}`);
      // (키2) 대전 중 Ctrl + 게임 키. 판 ①이 닫혔으면 새 판에서
      const g4 = closed1 ? await openGame(ctx, 'test=1&clock=manual&seed=11') : g1, P4 = g4.page;
      if (closed1) await clickStart(P4);
      await P4.evaluate(() => { window.__kd = []; addEventListener('keydown', (e) => { if (e.ctrlKey) window.__kd.push([e.code, e.defaultPrevented]); }); });
      const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyC', 'KeyB', 'Digit1', 'Digit2', 'Space'];
      await P4.keyboard.down('Control');
      for (const k of KEYS) { await P4.keyboard.press(k); await P4.evaluate(() => window.__bc.step(2)); }
      await P4.keyboard.up('Control');
      const kd = await P4.evaluate(() => window.__kd);
      const open = KEYS.filter((k) => !kd.some(([c, p]) => c === k && p));
      rec('(키2) 플레이 중 Ctrl과 함께 누른 게임 키의 브라우저 기본 동작을 막는다(W A S D R C B 1 2 Space)', kd.length >= KEYS.length && open.length === 0,
        open.length ? `막지 않음 [${open.join(', ')}]` : `${KEYS.length}개 모두 막음`);
      for (const g of [g1, g2, g3, g4]) await done(g);
    } finally { await ctx.close(); }
    await lockChecks();
  }
  // (키3) 플레이 중에는 전체 화면과 키 잠금(Keyboard Lock API)으로 Ctrl+W가 탭을 닫지 못하게 한다(2026-12-06 사용자 '그리고 ctrl + w키 누르면 아직도 크롬창기준으로 창 닫힘 알림문구가 보여').
  //  창 모드의 Chrome은 Ctrl+W·Ctrl+T·Ctrl+N을 페이지에 주지 않는다. 페이지가 연 전체 화면에서 navigator.keyboard.lock(키 목록)을 걸어야 그 키가 페이지로 오고
  //  (키2)의 preventDefault가 듣는다. CDP 키 사건은 브라우저 단축키를 거치지 않아(out/dev/ctrlw/probe2.mjs: 창 모드에서도 Ctrl+W로 탭이 닫히지 않음) 실제 탭 닫힘은
  //  자동으로 잴 수 없다. 그래서 이 검사는 게임이 할 일을 본다:
  //  ① 시작 버튼을 누르면(사용자 입력) 문서가 전체 화면이 되고 keyboard.lock이 W·T·N·Esc와 글자·숫자 게임 키를 담아 성공한다. 수식 키(Ctrl·Shift·Alt·Windows)와 Tab은 잠그지 않는다
  //     (처음 쓴 이 검사는 Tab·Ctrl·Shift를 요구했는데, 구현과 조사(Chromium 소스) 중에 이것이 Alt+Tab 따위를 가두는 잘못된 요구임을 알고 바꿨다. PROGRESS.md 2026-12-06 23:01 묶음) ② Esc로 일시정지하고 '계속'을 누르면 다시 전체 화면·잠금이다
  //  ③ '처음부터'로 메뉴에 가면 전체 화면을 나오고 잠금을 푼다 ④ 설정에서 전체 화면을 끄면 시작해도 전체 화면·잠금을 하지 않는다 ⑤ keyboard.lock이 없는 브라우저(Firefox·Safari)는 전체 화면으로 가지 않는다(나가기 확인만 남는다).
  //  2026-12-07 독립 검토로 더했다(고치기 전 빌드 out/dev/ctrlw/before9에서 ⓑ ⓐ ⑥ ⑦이 실패하는 것을 먼저 봤다): 매 단계 kbLocked를 본다(시험 경로의 Esc가 kbLocked 길을 타는지)
  //  ⓑ Shift+Esc도 일시정지하고 기본 동작을 막는다(키 잠금 전체 화면에서 Chrome 작업 관리자 단축키) ⓐ 쓰러진 동안의 Esc도 일시정지
  //  ⓓ 플레이 중 전체 화면이 풀리면(Esc 길게 누르기의 길) 일시정지하고 계속에서 다시 잠근다 ⑥ lock()이 거절돼도 전체 화면은 간다 ⑦ 전체 화면이 거절되면 창 모드로 하고 일시정지 화면에 적는다.
  //  2차 검토로 더했다(before10에서 ⓑ' ⑦' 실패를 먼저 봄): ①' 플레이 중 Ctrl+W·T·N의 기본 동작을 막는다 ⓑ' 일시정지 화면에서도(전체 화면·잠금 그대로) Shift+Esc와 Ctrl+W·T·N을 막는다
  //  ⑦' 그 안내는 설정에서 전체 화면을 끄거나 '처음부터'로 메뉴에 가면 지운다(메뉴에는 '계속'이 없다).
  //  시험 진입 경로(test=1)는 마우스 잠금을 건너뛰므로 fs=1을 붙여 전체 화면·키 잠금 경로를 탄다. CHECK_ONLY=lock 이면 이 검사만 돈다
  async function lockChecks() {
    const ctx = await L.browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
    // 페이지 안의 엿보기: keyboard.lock/unlock 기록, 키 사건의 기본 동작이 막혔는지(사건이 다 돈 뒤에 읽는다). mode: 'nokb' 잠금 없는 브라우저, 'lockfail' lock()이 거절됨(틀 안 따위), 'fsfail' 전체 화면이 거절됨(정책 따위)
    const spy = (mode) => {
      window.__kl = []; window.__ku = 0; window.__kd = [];
      addEventListener('keydown', (e) => setTimeout(() => window.__kd.push({ code: e.code, shift: e.shiftKey, ctrl: e.ctrlKey, prevented: e.defaultPrevented })), true);
      if (mode === 'fsfail') Element.prototype.requestFullscreen = function () { return Promise.reject(new TypeError('전체 화면 거절(검사)')); };
      if (mode === 'nokb') { try { Object.defineProperty(Navigator.prototype, 'keyboard', { get: () => undefined, configurable: true }); } catch (e) {} return; }
      const kb = navigator.keyboard; if (!kb || !kb.lock) return;
      const lock = kb.lock.bind(kb), unlock = kb.unlock.bind(kb);
      kb.lock = (keys) => {
        const rec = { keys: keys ? [...keys] : null, ok: null }; window.__kl.push(rec);
        if (mode === 'lockfail') { rec.ok = 'InvalidStateError'; return Promise.reject(new DOMException('잠금 거절(검사)', 'InvalidStateError')); }
        return lock(keys).then((v) => { rec.ok = true; return v; }, (e) => { rec.ok = String(e && e.name); throw e; });
      };
      kb.unlock = () => { window.__ku++; return unlock(); };
    };
    const st = (P) => P.evaluate(() => { const s = window.__bc.state(); return { fs: !!document.fullscreenElement, phase: s.phase, kb: s.kbLocked, alive: s.player?.alive, locks: window.__kl.length, last: window.__kl[window.__kl.length - 1] || null, unlocks: window.__ku, note: document.querySelector('#pause .lock-note')?.textContent || '', fsNote: document.getElementById('fs-note')?.textContent || '', setOff: !!document.getElementById('set-fullscreen')?.disabled }; });
    const resume = async (P) => { await P.click('#btn-resume'); await P.waitForFunction(() => window.__bc.state().phase === 'playing', null, { timeout: 15000 }).catch(() => {}); await P.evaluate(() => window.__bc.step(4)); await sleep(300); };
    // Ctrl과 함께 W·T·N을 누르고, 그 사건의 기본 동작이 막혔는지 본다(키 잠금 전체 화면에서는 이 사건이 브라우저 단축키보다 먼저 페이지로 온다)
    const ctrlWTN = async (P) => { await P.evaluate(() => { window.__kd.length = 0; }); await P.keyboard.down('Control'); for (const k of ['KeyW', 'KeyT', 'KeyN']) await P.keyboard.press(k); await P.keyboard.up('Control'); await sleep(100); return P.evaluate(() => window.__kd.filter((k) => k.ctrl && /^Key[WTN]$/.test(k.code))); };
    const allPrev = (ks, n) => ks.length === n && ks.every((k) => k.prevented);
    const waitPhase = (P, ph) => P.waitForFunction((x) => window.__bc.state().phase === x, ph, { timeout: 5000 }).catch(() => {});
    const NEED = ['KeyW', 'KeyT', 'KeyN', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyC', 'KeyB', 'Digit1', 'Digit2', 'Space', 'Escape'];
    // 잠그면 안 되는 키: Windows에서 수식 키를 잠그면 Chrome이 운영체제 단계로 가로채 Alt+Tab·Windows 키·Ctrl+Shift+Esc를 페이지가 가져가고, Tab을 잠그면 Alt+Tab의 Tab을 가져간다
    const FREE = ['Tab', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight'];
    const gs = [], bad = [], det = [];
    const yn = (v) => (v ? '예' : '아니오');
    try {
      // ① 대전 시작: 전체 화면, 잠금 성공, 잠근 키, kbLocked
      const g = await openGame(ctx, 'test=1&clock=manual&seed=11&fs=1', { init: [spy, ''] }); gs.push(g); const P = g.page;
      await clickStart(P); await P.evaluate(() => window.__bc.step(10)); await sleep(300);
      const s1 = await st(P);
      const miss = NEED.filter((k) => !(s1.last?.keys || []).includes(k)), over = s1.last ? (s1.last.keys ? FREE.filter((k) => s1.last.keys.includes(k)) : ['모든 키']) : [];
      if (!(s1.phase === 'playing' && s1.fs && s1.last?.ok === true && !miss.length && !over.length && s1.kb === true)) bad.push('①');
      det.push(`① 시작: ${s1.phase}, 전체 화면 ${yn(s1.fs)}, 잠금 ${s1.locks}번(마지막 ${s1.last ? (s1.last.ok === true ? '성공' : s1.last.ok) : '없음'}${miss.length ? ', 빠진 키 ' + miss.join(' ') : ''}${over.length ? ', 잠그면 안 되는 키 ' + over.join(' ') : ''}), kbLocked ${s1.kb}`);
      // ①' 플레이 중 Ctrl+W·Ctrl+T·Ctrl+N의 기본 동작을 막는다
      const c1 = await ctrlWTN(P);
      if (!allPrev(c1, 3)) bad.push("①'");
      det.push(`①' 플레이 중 Ctrl+W·T·N: ${c1.length}개 중 막음 ${c1.filter((k) => k.prevented).length}`);
      // ② 짧은 Esc는 일시정지(키 잠금 중에는 브라우저가 마우스 잠금을 풀지 않으므로 게임이 kbLocked 길로 스스로 멈춘다), 계속을 누르면 다시 잠금
      await P.keyboard.press('Escape'); await P.evaluate(() => window.__bc.step(2)); await sleep(200);
      const s2 = await st(P); if (s2.phase === 'paused') await resume(P);
      const s3 = await st(P);
      if (!(s2.phase === 'paused' && s3.phase === 'playing' && s3.fs && s3.kb === true)) bad.push('②');
      det.push(`② Esc: ${s2.phase} → 계속: ${s3.phase}, 전체 화면 ${yn(s3.fs)}, kbLocked ${s3.kb}`);
      // ⓑ Shift+Esc(달리며 멈춤): 일시정지하고 기본 동작을 막는다. 키 잠금 전체 화면에서 Shift+Esc는 Chrome 작업 관리자 단축키라, 페이지가 막지 않으면 작업 관리자가 뜬다
      await P.evaluate(() => { window.__kd.length = 0; });
      await P.keyboard.down('Shift'); await P.keyboard.press('Escape'); await P.keyboard.up('Shift'); await P.evaluate(() => window.__bc.step(2)); await sleep(200);
      const sB = await st(P), kdB = await P.evaluate(() => window.__kd.find((k) => k.code === 'Escape') || null);
      // ⓑ' 일시정지 화면에서도(전체 화면·키 잠금이 그대로다) Shift+Esc와 Ctrl+W·T·N의 기본 동작을 막는다. 달리던 손으로 Shift를 쥔 채 Esc를 또 누를 수 있다
      let kdB2 = null, cB = [];
      if (sB.phase === 'paused') {
        await P.evaluate(() => { window.__kd.length = 0; });
        await P.keyboard.down('Shift'); await P.keyboard.press('Escape'); await P.keyboard.up('Shift'); await sleep(100);
        kdB2 = await P.evaluate(() => window.__kd.find((k) => k.code === 'Escape') || null);
        cB = await ctrlWTN(P);
        await resume(P);
      }
      if (!(sB.phase === 'paused' && kdB?.shift && kdB.prevented)) bad.push('ⓑ');
      if (!(kdB2?.prevented && allPrev(cB, 3))) bad.push("ⓑ'");
      det.push(`ⓑ Shift+Esc: ${sB.phase}, 기본 동작 ${kdB ? (kdB.prevented ? '막음' : '안 막음') : '사건 없음'} / ⓑ' 일시정지에서 Shift+Esc ${kdB2 ? (kdB2.prevented ? '막음' : '안 막음') : '사건 없음'}, Ctrl+W·T·N ${cB.length}개 중 막음 ${cB.filter((k) => k.prevented).length}`);
      // ⓐ 쓰러진 동안(다시 서기 전 2.4초)의 짧은 Esc도 일시정지
      await P.evaluate(() => { const g = window.__bc.game(); g.player.die(g.rng); g.deadAt = g.time; window.__bc.step(10); });
      await P.keyboard.press('Escape'); await P.evaluate(() => window.__bc.step(2)); await sleep(200);
      const sA = await st(P);
      if (sA.phase === 'paused') { await resume(P); await P.evaluate(() => window.__bc.step(170)); }
      const sA2 = await st(P);
      if (!(sA.phase === 'paused' && sA.alive === false && sA2.phase === 'playing' && sA2.alive === true)) bad.push('ⓐ');
      det.push(`ⓐ 쓰러진 동안 Esc: ${sA.phase}(살아 있음 ${yn(sA.alive)}) → 계속하고 2.8초 뒤 ${sA2.phase}, 살아 있음 ${yn(sA2.alive)}`);
      // ⓓ 플레이 중 전체 화면이 풀리면(Esc 길게 누르기와 같은 길) 일시정지하고 kbLocked를 내린다. 계속을 누르면 다시 전체 화면과 잠금
      await P.evaluate(() => document.exitFullscreen()); await waitPhase(P, 'paused'); await sleep(200);
      const sD = await st(P); if (sD.phase === 'paused') await resume(P);
      const sE = await st(P);
      if (!(sD.phase === 'paused' && !sD.fs && sD.kb === false && sE.phase === 'playing' && sE.fs && sE.kb === true && sE.locks > sD.locks && sE.last?.ok === true)) bad.push('ⓓ');
      det.push(`ⓓ 전체 화면 풀림: ${sD.phase}, 전체 화면 ${yn(sD.fs)}, kbLocked ${sD.kb} → 계속: ${sE.phase}, 전체 화면 ${yn(sE.fs)}, kbLocked ${sE.kb}, 잠금 ${sD.locks} → ${sE.locks}번`);
      // ③ 처음부터(메뉴로): 전체 화면을 나오고 잠금을 푼다
      await P.evaluate(() => window.__bc.game().pause()); await sleep(100); await P.click('#btn-quit');
      await P.waitForFunction(() => !document.fullscreenElement, null, { timeout: 5000 }).catch(() => {}); await sleep(100);
      const s4 = await st(P);
      if (!(s4.phase === 'menu' && !s4.fs && s4.unlocks > 0 && s4.kb === false)) bad.push('③');
      det.push(`③ 처음부터: ${s4.phase}, 전체 화면 ${yn(s4.fs)}, 풀기 ${s4.unlocks}번, kbLocked ${s4.kb}`);
      // ④ 설정에서 전체 화면을 끈다(저장되므로 같은 문맥의 다음 페이지에도 남는다. 이 문맥은 이 검사만 쓴다)
      const g5 = await openGame(ctx, 'test=1&clock=manual&seed=11&fs=1', { init: [spy, ''] }); gs.push(g5); const P5 = g5.page;
      await P5.click('#btn-settings'); const hasSet = await P5.$('#set-fullscreen');
      if (hasSet) await P5.selectOption('#set-fullscreen', 'off');
      await P5.click('#btn-settings-back'); await clickStart(P5); await P5.evaluate(() => window.__bc.step(4)); await sleep(300);
      const s5 = await st(P5);
      if (hasSet) { await P5.evaluate(() => window.__bc.game().pause()); await P5.click('#btn-settings2'); await P5.selectOption('#set-fullscreen', 'on'); await P5.click('#btn-settings-back'); }
      if (!(hasSet && s5.phase === 'playing' && !s5.fs && s5.locks === 0 && s5.kb === false)) bad.push('④');
      det.push(`④ 설정 끔: ${hasSet ? `${s5.phase}, 전체 화면 ${yn(s5.fs)}, 잠금 ${s5.locks}번, kbLocked ${s5.kb}` : '설정 항목(#set-fullscreen) 없음'}`);
      // ⑤ keyboard.lock이 없는 브라우저: 전체 화면으로 가지 않고, 설정 항목은 꺼져 있고 그 까닭을 적는다
      const g6 = await openGame(ctx, 'test=1&clock=manual&seed=11&fs=1', { init: [spy, 'nokb'] }); gs.push(g6); const P6 = g6.page;
      await clickStart(P6); await P6.evaluate(() => window.__bc.step(4)); await sleep(300);
      const s6 = await st(P6);
      if (!(s6.phase === 'playing' && !s6.fs && s6.kb === false && s6.setOff && s6.fsNote)) bad.push('⑤');
      det.push(`⑤ 잠금 없는 브라우저: ${s6.phase}, 전체 화면 ${yn(s6.fs)}, kbLocked ${s6.kb}, 설정 항목 ${s6.setOff ? '꺼짐' : '켜짐'}, 안내 ${s6.fsNote ? '있음' : '없음'}`);
      // ⑥ lock()이 거절되어도(틀 안에 넣은 페이지 따위) 전체 화면은 간다(Chrome은 전체 화면만으로도 Ctrl+W를 페이지에 준다). kbLocked는 내린다
      const g7 = await openGame(ctx, 'test=1&clock=manual&seed=11&fs=1', { init: [spy, 'lockfail'] }); gs.push(g7); const P7 = g7.page;
      await clickStart(P7); await P7.evaluate(() => window.__bc.step(4)); await sleep(300);
      const s7 = await st(P7);
      if (!(s7.phase === 'playing' && s7.fs && s7.kb === false && s7.locks > 0)) bad.push('⑥');
      det.push(`⑥ 잠금 거절: ${s7.phase}, 전체 화면 ${yn(s7.fs)}, kbLocked ${s7.kb}`);
      // ⑦ 전체 화면이 거절되면(정책 따위) 창 모드로 하고, 일시정지 화면에 Ctrl+W가 막히지 않는다고 적는다
      const g8 = await openGame(ctx, 'test=1&clock=manual&seed=11&fs=1', { init: [spy, 'fsfail'] }); gs.push(g8); const P8 = g8.page;
      await clickStart(P8); await P8.evaluate(() => window.__bc.step(4)); await sleep(300);
      await P8.evaluate(() => window.__bc.game().pause()); await sleep(100);
      const s8 = await st(P8);
      if (!(s8.phase === 'paused' && !s8.fs && s8.kb === false && /Ctrl\+W/.test(s8.note))) bad.push('⑦');
      det.push(`⑦ 전체 화면 거절: ${s8.phase}, 전체 화면 ${yn(s8.fs)}, kbLocked ${s8.kb}, 일시정지 안내 '${s8.note.slice(0, 40)}'`);
      // ⑦' 그 안내('계속을 누르면 다시 시도')가 맞지 않게 되면 지운다: 설정에서 전체 화면을 끄면 설정 안내와 일시정지 안내에서, '처음부터'로 메뉴에 가면 메뉴와 설정에서
      const notes = (P) => P.evaluate(() => ({ fs: document.getElementById('fs-note')?.textContent || '', pause: document.querySelector('#pause .lock-note')?.textContent || '', menu: document.querySelector('#menu .lock-note')?.textContent || '' }));
      await P8.click('#btn-settings2'); await P8.selectOption('#set-fullscreen', 'off'); await sleep(100);
      const n1 = await notes(P8); await P8.click('#btn-settings-back'); await sleep(100); const n1b = await notes(P8);
      await P8.click('#btn-settings2'); await P8.selectOption('#set-fullscreen', 'on'); await P8.click('#btn-settings-back');
      await resume(P8); await P8.evaluate(() => window.__bc.game().pause()); await sleep(100);
      const n2a = await notes(P8);
      await P8.click('#btn-quit'); await sleep(200); const n2 = await notes(P8);
      await P8.click('#btn-settings'); await sleep(100); const n2s = await notes(P8); await P8.click('#btn-settings-back');
      if (!(!n1.fs && !n1b.pause && /Ctrl\+W/.test(n2a.pause) && !n2.menu && !n2s.fs)) bad.push("⑦'");
      det.push(`⑦' 설정에서 끔: 설정 안내 '${n1.fs.slice(0, 20)}', 일시정지 안내 '${n1b.pause.slice(0, 20)}' / 다시 켜고 계속·일시정지: '${n2a.pause.slice(0, 20)}' → 처음부터: 메뉴 안내 '${n2.menu.slice(0, 20)}', 설정 안내 '${n2s.fs.slice(0, 20)}'`);
      rec('(키3) 플레이 중에는 전체 화면과 키 잠금으로 Ctrl+W를 페이지가 받는다(시작·계속에서 전체 화면 + keyboard.lock(W·T·N·Esc·게임 키, 수식 키와 Tab은 빼고), 짧은 Esc·Shift+Esc·쓰러진 동안의 Esc는 일시정지, 전체 화면이 풀리면 일시정지하고 계속에서 다시 건다, 메뉴로 가면 푼다, 설정에서 끄면 하지 않는다, 잠금이 없거나 거절되면 알맞게 물러선다)', bad.length === 0,
        (bad.length ? `실패 ${bad.join(' ')} / ` : '') + det.join(' / '));
    } finally { for (const g of gs) { extraErrors.push(...g.errors); extraExternal.push(...g.external); } await ctx.close(); }
  }
  if (process.env.CHECK_ONLY === 'lock') { await lockChecks(); return; }
  if (process.env.CHECK_ONLY === 'close') { await closeChecks(); return; }
  // 2-13a. 사격 연습장, 소총 세 종, B키 무기 고르기(2026-12-05 사용자 지시 '연습모드용으로 사격 훈련장', 'AK47, FN-SCAR 두 종류 리서치해서 추가', '총기 변경은 발로란트의 B단축키').
  //  게임 안 이름은 SPEC에 따라 새로 지었다(R47 = AKM 계열, H17 = SCAR-H 계열, docs/rifle-research.md)
  //  (연1) 메뉴의 '사격 연습'으로 들어가면 봇이 보이지도 쏘지도 않고, 사격선(마당 남쪽)에 서고, 표적이 여섯 개 이상 있다. 40초 동안 판이 끝나지 않고 예비 탄창이 줄지 않는다
  //  (연2) 표적을 맞히면 반응한다: 매단 철판은 흔들리고(0.05 rad 이상), 넘어지는 철판은 넘어갔다가 6초 안에 다시 서고, 종이 표적에는 구멍이 남는다. 맞을 때 금속 소리가 난다
  //  (무1) B(event.code KeyB. 한글 상태의 'ㅠ'도)로 무기 창이 열리고, 소총을 고르면 주무기가 그 소총이 되며 탄창이 그 총의 것으로 찬다. 창이 열린 동안 쏘지 않는다.
  //        B나 Esc로 닫힌다(Esc는 일시정지하지 않는다). 대전에서는 출발 직후 열리지만, 출발 자리에서 6 m 넘게 벗어나거나 첫 발을 쏜 뒤에는 열리지 않는다
  //  (무2) 세 소총의 발사 간격·탄창·반동이 조사값의 순서(C5 < R47 ≤ H17의 간격, 반동 C5 < R47 < H17, 탄창 30·30·20)이고, 1초 연사의 발 수가 그 간격과 맞으며(±2발),
  //        총구 점이 그 총의 형상 맨 앞(1.5 cm 안)과 총열 축(1 cm 안)에 있다
  //  (무3) 새 소총에서도 받침손이 닿는 자리를 아래에서 받친다: 낮춤·쏘기에서 왼손목이 어깨에서 0.65 m 안, 손등 높이 성분 −0.71 이하, 손바닥 가운데가 그 총 덮개 아랫면 ±8 mm와 폭·길이 안
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 2026-12-05 15:30). CHECK_ONLY=range 이면 이 검사만 돈다
  async function rangeChecks() {
    const RIF = ['carbine', 'akm', 'scar'];
    // (연1)(연2)(무1) 연습장
    {
      const g = await openGame(L.context, 'test=1&clock=manual&seed=11'), P = g.page;
      const step = (n) => P.evaluate((k) => window.__bc.step(k), n);
      const st = () => P.evaluate(() => { const s = window.__bc.state(); return { ...s.player, phase: s.phase, mode: s.mode, buyOpen: s.buyOpen, primary: s.primary, spare: s.spare, shots: s.stats?.shotsFired, botShots: s.stats?.botShots }; });
      const hasRange = await P.waitForSelector('#btn-range', { state: 'visible', timeout: 60000 }).then(() => true).catch(() => false);
      let r1 = [], r1d = '연습 버튼(#btn-range)이 없다', r2d = '연습장에 들어가지 못함', r2 = ['연습장 없음'];
      if (hasRange) {
        await P.click('#btn-range');
        await P.waitForFunction(() => window.__bc.state().phase === 'playing', null, { timeout: 15000 }).catch(() => {});
        await step(30);
        const a = await st(), R0 = await P.evaluate(() => (window.__bc.range ? window.__bc.range() : null));
        const botsOn = await P.evaluate(() => window.__bc.game().bots.filter((b) => b.alive && !b.off).length);
        await P.evaluate(() => window.__bc.vmTune({ alert: 1, carry: 0 }));
        const spare0 = a.spare;
        await P.mouse.down(); await step(150); await P.mouse.up(); await step(10);
        await P.keyboard.press('KeyR'); await step(240);
        await P.mouse.down(); await step(150); await P.mouse.up(); await P.keyboard.press('KeyR'); await step(240);
        await step(1800);
        const b = await st();
        if (a.mode !== 'practice') r1.push(`모드 ${a.mode}`);
        if (botsOn) r1.push(`살아 있는 봇 ${botsOn}`);
        if (b.botShots) r1.push(`봇이 ${b.botShots}발 쏨`);
        if (!R0 || R0.targets.length < 6) r1.push(`표적 ${R0 ? R0.targets.length : 0}개`);
        if (!(a.z > 18)) r1.push(`선 자리 z ${a.z?.toFixed(1)}`);
        if (b.phase !== 'playing') r1.push(`40초 뒤 ${b.phase}`);
        if (!(b.shots > 20) || b.spare !== spare0) r1.push(`쏜 ${b.shots}발, 예비 ${spare0} → ${b.spare}`);
        r1d = `모드 ${a.mode}, 봇 ${botsOn}, 표적 ${R0 ? R0.targets.length : 0}개(${R0 ? [...new Set(R0.targets.map((t) => t.kind))].join('·') : ''}), 선 자리 (${a.x?.toFixed(1)}, ${a.z?.toFixed(1)}), 쏜 ${b.shots}발, 예비 탄창 ${spare0} → ${b.spare}, 40초 뒤 ${b.phase}`;
        // (연2) 표적마다 겨눠 한 발씩 쏜다. 겨누기는 총구에서 표적으로(총이 카메라보다 아래 오른쪽에 있다)
        if (R0 && R0.targets.length) {
          r2 = [];
          const aimAt = async (p) => { for (let i = 0; i < 4; i++) { await P.evaluate((q) => window.__bc.aimAt(q), p); await step(20); } };
          const shoot = async () => { await P.mouse.down(); await step(2); await P.mouse.up(); await step(4); };
          const out = [];
          for (const kind of ['steel', 'popper', 'paper']) {
            const t = R0.targets.find((x) => x.kind === kind);
            if (!t) { r2.push(`${kind} 없음`); continue; }
            await aimAt(t.aim);
            const s0 = await P.evaluate(() => window.__bc.game().sound.played?.length || 0);
            await shoot(); let maxA = 0, down = false;
            for (let i = 0; i < 30; i++) { await step(2); const q = (await P.evaluate(() => window.__bc.range()))?.targets.find((x) => x.id === t.id); maxA = Math.max(maxA, Math.abs(q?.angle || 0)); down = down || !!q?.down; }
            const q1 = (await P.evaluate(() => window.__bc.range())).targets.find((x) => x.id === t.id);
            const ring = await P.evaluate((n) => (window.__bc.game().sound.played || []).slice(n).some((k) => /steel|ring|metal/.test(k)), s0);
            if (kind === 'steel') { if (!(q1.hits > 0 && maxA > 0.05 && ring)) r2.push(`철판 맞음 ${q1.hits}, 흔들림 ${maxA.toFixed(3)} rad, 금속 소리 ${ring}`); out.push(`철판 맞음 ${q1.hits}·흔들림 ${maxA.toFixed(2)} rad·소리 ${ring}`); }
            if (kind === 'popper') {
              await step(360); const q2 = (await P.evaluate(() => window.__bc.range())).targets.find((x) => x.id === t.id);
              if (!(q1.hits > 0 && down && !q2.down)) r2.push(`넘어지는 철판 맞음 ${q1.hits}, 넘어감 ${down}, 6초 뒤 ${q2.down ? '누움' : '섬'}`);
              out.push(`넘어지는 철판 맞음 ${q1.hits}·넘어감 ${down}·6초 뒤 ${q2.down ? '누움' : '다시 섬'}`);
            }
            if (kind === 'paper') { if (!(q1.holes > 0)) r2.push(`종이 구멍 ${q1.holes}`); out.push(`종이 구멍 ${q1.holes}`); }
          }
          r2d = out.join(', ');
        }
      }
      rec('(연1) 사격 연습: 봇 없이 사격선에 서고, 표적이 있고, 판이 끝나지 않고 탄창이 줄지 않는다', hasRange && !r1.length, r1d + (r1.length ? ` / 벗어남: ${r1.join('; ')}` : ''));
      rec('(연2) 표적을 맞히면 철판은 흔들리고 소리가 나며, 넘어지는 철판은 다시 서고, 종이에는 구멍이 남는다', !r2.length, r2d + (r2.length ? ` / 벗어남: ${r2.join('; ')}` : ''));
      // (무1) 무기 창
      const m1 = [], o1 = [];
      const isOpen = () => P.evaluate(() => !!document.getElementById('buy')?.classList.contains('on') && !!window.__bc.state().buyOpen);
      if (hasRange) {
        await P.keyboard.press('KeyB'); await step(2); const op = await isOpen(); o1.push(`B → ${op ? '열림' : '안 열림'}`); if (!op) m1.push('B로 열리지 않음');
        const sh0 = (await st()).shots; await P.mouse.down({ button: 'left' }); await step(30); await P.mouse.up(); const sh1 = (await st()).shots;
        if (sh1 !== sh0) m1.push(`창이 열린 동안 ${sh1 - sh0}발 나감`);
        for (const id of ['akm', 'scar', 'carbine']) {
          const el = await P.$(`#buy [data-gun="${id}"]`);
          if (!el) { m1.push(`${id} 항목 없음`); continue; }
          if (!(await isOpen())) { await P.keyboard.press('KeyB'); await step(2); }
          await el.click(); await step(80);
          const s = await st(), spec = await P.evaluate((k) => window.__bc.rifles?.()[k], id);
          o1.push(`${id} 고름 → ${s.primary}, 탄 ${s.ammo}`);
          if (s.primary !== id || s.weapon !== 'rifle' || !spec || s.ammo < spec.mag) m1.push(`${id}: 주무기 ${s.primary}, 손에 ${s.weapon}, 탄 ${s.ammo}`);
        }
        await P.keyboard.press('KeyB'); await step(2); await P.keyboard.press('Escape'); await step(2);
        const esc = await st(); if ((await isOpen()) || esc.phase !== 'playing') m1.push(`Esc 뒤 창 ${await isOpen()}, ${esc.phase}`); o1.push(`Esc → 창 닫힘 ${!(await isOpen())}, ${esc.phase}`);
        await P.evaluate(() => { for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: 'ㅠ', code: 'KeyB', bubbles: true })); }); await step(2);
        const ko = await isOpen(); o1.push(`ㅠ(KeyB) → ${ko ? '열림' : '안 열림'}`); if (!ko) m1.push('한글 상태 B로 열리지 않음');
        await P.keyboard.press('KeyB'); await step(2);
      }
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await P.close();
      // 대전: 출발 직후에만
      const h = await openGame(L.context, 'test=1&clock=manual&seed=11'), Q = h.page; await clickStart(Q);
      const stepQ = (n) => Q.evaluate((k) => window.__bc.step(k), n);
      const openQ = () => Q.evaluate(() => !!document.getElementById('buy')?.classList.contains('on'));
      await stepQ(10); await Q.keyboard.press('KeyB'); await stepQ(2); const atSpawn = await openQ(); await Q.keyboard.press('KeyB'); await stepQ(2);
      const sp = await Q.evaluate(() => window.__bc.state().player);
      await Q.evaluate((p) => window.__bc.place(p.x + 7, p.z - 3, p.yaw), sp); await stepQ(10);
      await Q.keyboard.press('KeyB'); await stepQ(2); const away = await openQ(); if (away) { await Q.keyboard.press('KeyB'); await stepQ(2); }
      await Q.evaluate((p) => window.__bc.place(p.x, p.z, p.yaw), sp); await stepQ(10);
      await Q.evaluate(() => window.__bc.vmTune({ alert: 1, carry: 0 })); await Q.mouse.down(); await stepQ(3); await Q.mouse.up(); await stepQ(20);
      await Q.keyboard.press('KeyB'); await stepQ(2); const afterShot = await openQ();
      h.errors.length && extraErrors.push(...h.errors); extraExternal.push(...h.external); await Q.close();
      o1.push(`대전: 출발 자리 ${atSpawn ? '열림' : '안 열림'}, 7.6 m 벗어나서 ${away ? '열림' : '안 열림'}, 첫 발 뒤 ${afterShot ? '열림' : '안 열림'}`);
      if (!atSpawn || away || afterShot) m1.push('대전에서 열리는 때가 틀림');
      rec('(무1) B로 무기 창이 열리고 고른 소총이 주무기가 된다(대전에서는 출발 직후에만)', hasRange && !m1.length, o1.join(', ') + (m1.length ? ` / 벗어남: ${m1.join('; ')}` : ''));
    }
    // (무2)(무3) 소총 세 종
    {
      const g = await openGame(L.context, 'test=1&clock=manual&seed=11&view=0'), P = g.page; await clickStart(P);
      const step = (n) => P.evaluate((k) => window.__bc.step(k), n);
      const spec = await P.evaluate(() => (window.__bc.rifles ? window.__bc.rifles() : null));
      const m2 = [], o2 = [], m3 = [], o3 = [];
      if (!spec || RIF.some((k) => !spec[k])) { m2.push(`소총 표 ${spec ? Object.keys(spec).join(',') : '없음'}`); m3.push('소총 표 없음'); }
      else {
        const S = RIF.map((k) => spec[k]);
        if (!(S[0].interval < S[1].interval && S[1].interval <= S[2].interval)) m2.push(`간격 ${S.map((s) => s.interval).join(' / ')}`);
        if (!(S[0].recoil < S[1].recoil && S[1].recoil < S[2].recoil)) m2.push(`반동 ${S.map((s) => s.recoil).join(' / ')}`);
        if (S[0].mag !== 30 || S[1].mag !== 30 || S[2].mag !== 20) m2.push(`탄창 ${S.map((s) => s.mag).join(' / ')}`);
        for (const k of RIF) {
          const s = spec[k];
          if (!(Math.abs(s.muzzle[2] - s.frontZ) < 0.015 && Math.hypot(s.muzzle[0], s.muzzle[1] - s.boreY) < 0.01)) m2.push(`${k} 총구 점 ${s.muzzle.map((v) => v.toFixed(3)).join(',')} / 형상 맨 앞 z ${s.frontZ.toFixed(3)}`);
          await P.evaluate((id) => window.__bc.selectRifle(id), k); await step(90);
          await P.evaluate(() => window.__bc.vmTune({ alert: 1, carry: 0 }));
          const a = (await P.evaluate(() => window.__bc.state().stats.shotsFired));
          await P.mouse.down(); await step(60); await P.mouse.up(); await step(5);
          const n = (await P.evaluate(() => window.__bc.state().stats.shotsFired)) - a, want = 1 / s.interval;
          o2.push(`${s.name} ${s.mag}발·분당 ${Math.round(60 / s.interval)}·반동 ${s.recoil} → 1초 ${n}발`);
          if (Math.abs(n - want) > 2) m2.push(`${k} 1초 ${n}발(간격으로 ${want.toFixed(1)})`);
          await P.keyboard.press('KeyR'); await step(300);
          // (무3) 낮춤·쏘기
          for (const alert of [0, 1]) {
            await P.evaluate((x) => window.__bc.vmTune({ alert: x, carry: 0 }), alert); await step(150);
            const ar = await P.evaluate(() => window.__bc.vmArms()), hd = await P.evaluate(() => window.__bc.vmHands()), hg = s.hg;
            const pl = hd?.L?.palm || [9, 9, 9], by = hd?.L?.back?.[1] ?? 1;
            o3.push(`${s.name} ${alert ? '쏘기' : '낮춤'} 어깨~손목 ${ar.L.reach.toFixed(3)}·손등 ${by.toFixed(2)}·손바닥 y ${pl[1].toFixed(3)}(덮개 밑 ${hg.y0.toFixed(3)})`);
            if (ar.L.reach > 0.65 || by > -0.71 || Math.abs(pl[1] - (hg.y0 - 0.003)) > 0.008 || Math.abs(pl[0]) > hg.halfX || pl[2] < hg.z0 || pl[2] > hg.z1) m3.push(`${k} ${alert ? '쏘기' : '낮춤'}`);
          }
        }
      }
      extraErrors.push(...g.errors); extraExternal.push(...g.external); await P.close();
      rec('(무2) 소총 세 종의 발사 간격·반동·탄창이 조사값의 순서이고 탄이 각 총의 총구에서 나간다', !m2.length, o2.join(', ') + (m2.length ? ` / 벗어남: ${m2.join('; ')}` : ''));
      rec('(무3) 새 소총에서도 받침손이 닿는 자리에서 덮개를 아래에서 받친다', !m3.length, o3.join(', ') + (m3.length ? ` / 벗어남: ${m3.join('; ')}` : ''));
    }
    await recoilChecks();   // (반1)(반2). 전체 실행 줄은 그대로 둔다(local/god.patch가 그 줄을 고친다)
  }
  if (process.env.CHECK_ONLY === 'range') { await rangeChecks(); return; }
  // 2-13a. 소총 세 종의 반동(2026-12-05 사용자 지시 '아직 총기 3개 전부 반동이 조금 큰 것 같고 3총기 전부 반동이 각각 달랐으면 좋겠어').
  //  사격선에서 수평으로 겨눈 채 마우스를 움직이지 않고 1초 연사한다. 시드 11·23·37의 중앙값(out/dev/recoil/measure.mjs와 같은 방법)
  //  climb: 1초 동안 조준이 올라간 각(°), yaw: 옆으로 간 각(°, +오른쪽), jolt: 발마다 배경 점이 5프레임 안에 튄 최대 거리(px), kick: 총구·받침손·총 원점의 같은 값,
  //  settle: 연사가 끝난 뒤 총구가 화면에서 멈출 때까지(프레임 움직임 0.5 px 아래가 5프레임)의 시간(초)
  //  (반1) 총마다 climb가 고치기 전(c440bc2)의 0.7배 이하, jolt가 0.8배 이하
  //  (반2) 세 총이 다르다: 발당 들림 C5 < R47 < H17(차이 20% 이상), R47만 오른쪽으로 쏠림(+1.0° 이상, 다른 두 총의 2배 이상),
  //        H17의 jolt와 kick이 R47의 1.15배 이상, C5가 가장 빨리 멈춤(H17의 0.8배 이하)
  async function recoilChecks() {
    const RIF = ['carbine', 'akm', 'scar'], NAME = { carbine: 'C5', akm: 'R47', scar: 'H17' }, SEEDS = [11, 23, 37];
    const BASE = { carbine: { climb: 8.981, jolt: 14.287 }, akm: { climb: 10.308, jolt: 20.594 }, scar: { climb: 13.054, jolt: 24.34 } };   // 고치기 전 빌드를 같은 방법으로 잰 값
    const px = (n) => [n[0] * W / 2, n[1] * H / 2], dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const M = {}, miss = [];
    for (const id of RIF) {
      const runs = [];
      for (const seed of SEEDS) {
        const g = await openGame(L.context, `test=1&clock=manual&seed=${seed}`), P = g.page;
        const step = (n) => P.evaluate((k) => window.__bc.step(k), n);
        const aimOf = () => P.evaluate(() => { const p = window.__bc.game().player; return [p.aimPitch, p.aimYaw]; });
        const has = await P.waitForSelector('#btn-range', { state: 'visible', timeout: 60000 }).then(() => true).catch(() => false);
        if (!has) { miss.push('연습 버튼 없음'); extraErrors.push(...g.errors); extraExternal.push(...g.external); await P.close(); break; }
        await P.click('#btn-range'); await P.waitForFunction(() => window.__bc.state().phase === 'playing', null, { timeout: 15000 }).catch(() => {});
        await P.evaluate((k) => window.__bc.selectRifle(k), id); await step(90);
        await P.evaluate(() => window.__bc.vmTune({ alert: 1, carry: 0 })); await step(120);
        await P.evaluate(() => { const p = window.__bc.game().player; p.aimPitch = p.camPitch = 0; }); await step(60);
        await P.evaluate(() => window.__bc.vmScreen(true));
        const a0 = await aimOf(), fr = [], aim = [];
        const rec1 = async () => { fr.push(await P.evaluate(() => window.__bc.vmScreen())); aim.push(await aimOf()); };
        await step(1); await rec1();
        await P.mouse.down(); for (let f = 0; f < 60; f++) { await step(1); await rec1(); } await P.mouse.up();
        for (let f = 0; f < 90; f++) { await step(1); await rec1(); }
        extraErrors.push(...g.errors); extraExternal.push(...g.external); await P.close();
        const sf = []; for (let f = 1; f < 61; f++) if (fr[f].shots > fr[f - 1].shots) sf.push(f);
        const D = 180 / Math.PI, at = sf.filter((f) => f + 4 < fr.length);
        const jolt = at.map((f) => Math.max(...[0, 1, 2, 3, 4].map((j) => dist(px(fr[f + j].bg), px(fr[f - 1].bg)))));
        const kick = at.map((f) => Math.max(...[0, 1, 2, 3, 4].map((j) => Math.max(...['muzzle', 'wristL', 'grip'].map((k) => dist(px(fr[f + j][k]), px(fr[f - 1][k])))))));
        let settle = 1.5, still = 0;
        for (let f = 62; f < fr.length; f++) { still = dist(px(fr[f].muzzle), px(fr[f - 1].muzzle)) < 0.5 ? still + 1 : 0; if (still >= 5) { settle = (f - 4 - 60) / 60; break; } }
        const climb = (aim[60][0] - a0[0]) * D;
        runs.push({ shots: sf.length, climb, per: climb / Math.max(1, sf.length), yaw: -(aim[60][1] - a0[1]) * D, jolt: med(jolt), kick: med(kick), settle });
      }
      if (runs.length < SEEDS.length) break;
      M[id] = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, med(runs.map((r) => r[k]))]));
    }
    const o = RIF.filter((k) => M[k]).map((k) => `${NAME[k]} ${M[k].shots}발 들림 ${M[k].climb.toFixed(2)}°(발당 ${M[k].per.toFixed(3)})·옆 ${M[k].yaw.toFixed(2)}°·배경 ${M[k].jolt.toFixed(1)}·총 ${M[k].kick.toFixed(1)} px·멈춤 ${M[k].settle.toFixed(2)}초`).join(', ');
    const m1 = [...miss], m2 = [...miss];
    if (!miss.length) {
      for (const k of RIF) {
        if (M[k].climb > BASE[k].climb * 0.7) m1.push(`${NAME[k]} 들림 ${M[k].climb.toFixed(2)} > ${(BASE[k].climb * 0.7).toFixed(2)}`);
        if (M[k].jolt > BASE[k].jolt * 0.8) m1.push(`${NAME[k]} 배경 ${M[k].jolt.toFixed(1)} > ${(BASE[k].jolt * 0.8).toFixed(1)}`);
      }
      const [c, a, s] = RIF.map((k) => M[k]);
      if (!(a.per >= c.per * 1.2 && s.per >= a.per * 1.2)) m2.push(`발당 들림 ${c.per.toFixed(3)} / ${a.per.toFixed(3)} / ${s.per.toFixed(3)}`);
      if (!(a.yaw >= 1.0 && a.yaw >= 2 * Math.abs(c.yaw) && a.yaw >= 2 * Math.abs(s.yaw))) m2.push(`옆 쏠림 ${c.yaw.toFixed(2)} / ${a.yaw.toFixed(2)} / ${s.yaw.toFixed(2)}`);
      if (!(s.jolt >= a.jolt * 1.15 && s.kick >= a.kick * 1.15)) m2.push(`H17/R47 배경 ${(s.jolt / a.jolt).toFixed(2)}배·총 ${(s.kick / a.kick).toFixed(2)}배`);
      if (!(c.settle <= s.settle * 0.8)) m2.push(`멈춤 C5 ${c.settle.toFixed(2)} / H17 ${s.settle.toFixed(2)}`);
    }
    rec('(반1) 소총마다 1초 연사의 들림이 고치기 전의 0.7배, 발마다 배경이 튄 거리가 0.8배 이하', !m1.length, o + (m1.length ? ` / 벗어남: ${m1.join('; ')}` : ''));
    rec('(반2) 세 소총의 반동이 다르다(발당 들림 C5<R47<H17, R47만 오른쪽 쏠림, H17이 가장 크게 튐, C5가 가장 빨리 멈춤)', !m2.length, m2.length ? `벗어남: ${m2.join('; ')}` : '네 가지 모두 만족');
  }
  if (process.env.CHECK_ONLY === 'recoil') { await recoilChecks(); return; }
  // 2-13b. Ctrl 천천히 걷기(2026-12-02 사용자 지시 '더 천천히 걷기, W보다 조금 더 느리게, 발소리가 최소화'. 누를 때마다 켜고 끄며 달리기가 끈다)
  //  (걸1) Ctrl을 한 번 누르면 W 걷기 속도가 보통 걷기의 0.55~0.8배, 다시 누르면 보통(0.95배 이상), 켠 채 Shift로 달리면 꺼진다(달리기를 멈춘 뒤 보통 걷기)
  //  (걸2) 천천히 걷는 동안 걸음당 발소리 크기가 보통 걷기의 0.4배 이하, 장비 스치는 소리의 걸음당 크기도 0.5배 이하. 발소리는 그래도 난다
  //  (걸3) 등을 돌리고 순찰하는 봇이 3 m 뒤에 있으면 보통 걷기는 듣고(조사하러 옴) 천천히 걷기는 못 듣는다
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 2026-12-02). CHECK_ONLY=slow 이면 이 검사만 돈다
  async function slowChecks() {
    // 봇 넷은 플레이어 앞 8 m에 등을 돌린 채 멈춰 세운다(정지 봇은 발소리에 반응하지 않는다). (걸3)만 봇 하나를 뒤에 순찰 상태로 둔다
    const FAR = '1,-3,8,3.14159,idle;2,0,8,3.14159,idle;3,3,8,3.14159,idle';
    const open = async (bots) => { const g = await openGame(L.context, `test=1&clock=manual&seed=3&vp=0,16,0,0&bots=${bots}`); await clickStart(g.page); return g; };
    const close = async (g) => { extraErrors.push(...g.errors); extraExternal.push(...g.external); await g.page.close(); };
    const ctl = (P) => P.keyboard.press('ControlLeft');
    // (걸1)(걸2): 앞으로 40걸음(0.67초) 걸어 속도를 읽고, 뒤로 걸어 제자리로 돌아온다
    {
      const g = await open('0,-6,8,3.14159,idle;' + FAR); const P = g.page;
      const step = (n) => P.evaluate((k) => window.__bc.step(k), n);
      const sp = () => P.evaluate(() => window.__bc.state().player.speed);
      const back = async (n) => { await P.keyboard.down('KeyS'); await step(n); await P.keyboard.up('KeyS'); await step(30); };
      const walk = async (n = 40) => { await P.keyboard.down('KeyW'); await step(n); const v = await sp(); await P.keyboard.up('KeyW'); await step(30); return v; };
      // 소리: 앞으로 120걸음(2초) 걷는 동안 재생한 발소리(step_*)와 장비 스침(rustle)의 크기
      const listen = async () => {
        await P.evaluate(() => window.__bc.soundLog(true)); await P.keyboard.down('KeyW'); await step(120); await P.keyboard.up('KeyW'); await step(20);
        const log = await P.evaluate(() => window.__bc.soundLog(false)), st = log.filter((e) => e.name.startsWith('step_')), ru = log.filter((e) => e.name === 'rustle');
        return { n: st.length, step: st.length ? st.reduce((a, e) => a + e.gain, 0) / st.length : 0, rustle: st.length ? ru.reduce((a, e) => a + e.gain, 0) / st.length : 0 };
      };
      await step(30);
      const w0 = await walk(); await back(53);
      await ctl(P); await step(2);
      const s1 = await walk(); await back(53);
      const sl = await listen(); await back(150);
      await ctl(P); await step(2);
      const w1 = await walk(); await back(53);
      const wl = await listen(); await back(150);
      await ctl(P); await step(2);
      await P.keyboard.down('KeyW'); await P.keyboard.down('ShiftLeft'); await step(40); const r = await sp(); await P.keyboard.up('ShiftLeft'); await step(40); const w2 = await sp(); await P.keyboard.up('KeyW'); await step(30);
      await close(g);
      const k = s1 / w0;
      rec('(걸1) Ctrl을 누를 때마다 천천히 걷기를 켜고 끈다(W보다 느리게, 달리면 꺼진다)', k >= 0.55 && k <= 0.8 && w1 >= w0 * 0.95 && r > w0 * 1.6 && w2 >= w0 * 0.95,
        `보통 ${w0.toFixed(2)} m/s, Ctrl 뒤 ${s1.toFixed(2)}(${k.toFixed(2)}배, 0.55~0.8), 다시 Ctrl ${w1.toFixed(2)}(${(w1 / w0).toFixed(2)}배), 켠 채 달리기 ${r.toFixed(2)} → Shift를 놓은 뒤 ${w2.toFixed(2)}(${(w2 / w0).toFixed(2)}배)`);
      const ks = wl.step ? sl.step / wl.step : 1, kr = wl.rustle ? sl.rustle / wl.rustle : 1;
      rec('(걸2) 천천히 걸으면 발소리와 장비 스치는 소리가 작다', sl.n > 0 && ks <= 0.4 && kr <= 0.5,
        `걸음당 발소리 보통 ${wl.step.toFixed(3)}(2초에 ${wl.n}걸음), 천천히 ${sl.step.toFixed(3)}(${sl.n}걸음, ${ks.toFixed(2)}배, 0.4 이하), 걸음당 장비 스침 보통 ${wl.rustle.toFixed(3)}, 천천히 ${sl.rustle.toFixed(3)}(${kr.toFixed(2)}배, 0.5 이하)`);
    }
    // (걸3): 3 m 뒤에서 등을 돌리고 순찰하는 봇. 앞으로 40걸음 걸은 뒤 봇의 상태
    {
      const heard = async (slow) => {
        const g = await open('0,0,19,3.14159,live;' + FAR); const P = g.page; const step = (n) => P.evaluate((k) => window.__bc.step(k), n);
        await step(10); const before = (await P.evaluate(() => window.__bc.state())).bots[0].state;
        if (slow) { await ctl(P); await step(2); }
        await P.keyboard.down('KeyW'); await step(40); await P.keyboard.up('KeyW'); await step(5);
        const s = (await P.evaluate(() => window.__bc.state())).bots[0]; await close(g);
        return { before, after: s.state };
      };
      const w = await heard(false), s = await heard(true);
      rec('(걸3) 천천히 걸으면 3 m 뒤의 봇이 발소리를 듣지 못한다(보통 걷기는 듣는다)', w.before === 'patrol' && w.after === 'investigate' && s.before === 'patrol' && s.after === 'patrol',
        `보통 걷기: 봇 ${w.before} → ${w.after}(investigate여야 한다), 천천히: ${s.before} → ${s.after}(patrol이어야 한다)`);
    }
  }
  if (process.env.CHECK_ONLY === 'slow') { await slowChecks(); return; }
  // 2-14. 공개용 빌드(4단계 ④). 남에게 건네는 파일은 `npm run release`가 release/에 만든다(같은 소스를 공개 모드로 빌드)
  //  (공1) release/에 파일 하나, 외부 요청·콘솔 오류 없음, 메뉴에 package.json 버전과 지금 커밋, three.js 라이선스 전문이 파일에 있고 '정보'에서 보인다
  //  (공2) 공개 빌드는 시험용 진입 경로가 듣지 않는다(__bc 없음, 보통 메뉴). 잠금 흉내로 시작, W로 걷기, Esc 일시정지, 계속이 되고 콘솔 오류가 없다
  //  (공3) 일시정지와 종료 화면의 플레이 기록: 버전·브라우저·GPU·품질·해상도·판 결과·프레임 시간. 평균 프레임 시간이 perfStart/perfStop과 20% 안. 복사 단추 = 클립보드
  //  (공4) 잡히지 않은 오류와 거부된 promise를 화면에 알리고, 그 기록에 오류 내용과 버전이 있다
  //  (공5) 처음 품질: 소프트웨어 렌더러면 낮음, GPU면 높음, 저장된 설정이 있으면 그것. 최근 프레임이 느리면 일시정지 화면에 품질 안내, 빠르면 없음
  //  (공6) README에 공개 파일로 실행하는 법과 플레이 기록을 보내는 법
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 4단계 ④). CHECK_ONLY=release 이면 이 검사만 돈다
  async function releaseChecks() {
    const { execSync } = await import('node:child_process');
    const { pathToFileURL } = await import('node:url');
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const head = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim();
    const RDIR = path.join(ROOT, 'release');
    let rfile = null, rfiles = [], rerr = '';
    try {
      if (!pkg.scripts.release) throw new Error('npm run release가 없다');
      execSync('npm run release', { cwd: ROOT, stdio: 'pipe' });
      rfiles = fs.existsSync(RDIR) ? fs.readdirSync(RDIR) : [];
      if (rfiles.length === 1 && rfiles[0].endsWith('.html')) rfile = path.join(RDIR, rfiles[0]);
    } catch (e) { rerr = String(e.message || e).split('\n')[0].slice(0, 160); }
    // 잠금 흉내: 게임이 요청하면 잠기고, exitPointerLock이면 풀린다(실제 Esc와 같은 사건)
    const lockStub = () => {
      let el = null;
      Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get() { return el; } });
      const change = () => document.dispatchEvent(new Event('pointerlockchange'));
      Element.prototype.requestPointerLock = function () { el = this; queueMicrotask(change); return Promise.resolve(); };
      Document.prototype.exitPointerLock = function () { if (el) { el = null; queueMicrotask(change); } };
    };
    const openFile = async (ctx, file, query = '', init = null) => {
      const page = await ctx.newPage(); const errors = [], external = [];
      if (init) await page.addInitScript(init.fn, init.arg);
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('request', (r) => { if (!/^(file|data|blob|about):/i.test(r.url())) external.push(r.url()); });
      await page.goto(pathToFileURL(file).href + (query ? '?' + query : ''));
      await page.waitForSelector('#btn-start', { state: 'visible', timeout: 120000 }).catch(() => {});
      return { page, errors, external };
    };
    const MIT = fs.readFileSync(path.join(ROOT, 'node_modules/three/LICENSE'), 'utf8').replace(/\r\n/g, '\n').trim();
    const flat = (s) => s.replace(/\s+/g, ' ').trim();
    // (공1)
    {
      let ok = false, d = rerr || `release/ 파일 [${rfiles.join(', ')}]`;
      if (rfile) {
        const ctx = await L.browser.newContext({ viewport: { width: W, height: H } });
        const r = await openFile(ctx, rfile);
        const ver = await r.page.evaluate(() => document.getElementById('version')?.innerText || '');
        const html = fs.readFileSync(rfile, 'utf8').replace(/\r\n/g, '\n');
        const inFile = html.includes(MIT);
        let shown = '';
        if (await r.page.isVisible('#btn-about')) { await r.page.click('#btn-about'); await sleep(300); shown = await r.page.evaluate(() => document.getElementById('about')?.innerText || ''); }
        const shownOk = flat(shown).includes(flat(MIT));
        await sleep(1500);
        ok = ver.includes(pkg.version) && ver.includes(head) && inFile && shownOk && r.errors.length === 0 && r.external.length === 0;
        d = `${rfiles[0]} ${(fs.statSync(rfile).size / 1024).toFixed(0)} KB, 메뉴 버전 "${ver}" (package ${pkg.version}, 커밋 ${head}), three.js 라이선스 전문 파일 ${inFile ? '있음' : '없음'}·정보 화면 ${shownOk ? '보임' : '안 보임'}, 콘솔 오류 ${r.errors.length}${r.errors.length ? ' ' + r.errors[0].slice(0, 100) : ''}, 외부 요청 ${r.external.length}`;
        await ctx.close();
      }
      rec('(공1) 공개 파일 하나, 버전과 라이선스가 보인다', ok, d);
    }
    // (공2)
    {
      let ok = false, d = '공개 파일이 없다';
      if (rfile) {
        const ctx = await L.browser.newContext({ viewport: { width: W, height: H } });
        const t = await openFile(ctx, rfile, 'test=1&clock=manual&view=3&tour=1&vp=0,16,0,0');
        const hooks = await t.page.evaluate(() => ({ bc: typeof window.__bc, menu: document.getElementById('menu').classList.contains('on') }));
        await t.page.close();
        const r = await openFile(ctx, rfile, '', { fn: lockStub });
        const P2 = r.page; await P2.bringToFront();
        await P2.click('#btn-start'); await sleep(1500);
        const scr = () => P2.evaluate(() => ['menu', 'pause', 'end', 'settings'].filter((id) => document.getElementById(id).classList.contains('on')).join(',') || 'play');
        const s0 = await scr();
        const shot = async () => (await P2.screenshot({ type: 'png' }));
        const A = await shot(); await P2.keyboard.down('KeyW'); await sleep(1500); await P2.keyboard.up('KeyW'); await sleep(300); const B = await shot();
        const sharp = (await import('sharp')).default;
        const ra = await sharp(A).removeAlpha().raw().toBuffer(), rb = await sharp(B).removeAlpha().raw().toBuffer();
        let diff = 0; for (let i = 0; i < ra.length; i += 3) diff += (Math.abs(ra[i] - rb[i]) + Math.abs(ra[i + 1] - rb[i + 1]) + Math.abs(ra[i + 2] - rb[i + 2])) / 3; diff /= ra.length / 3;
        await P2.evaluate(() => document.exitPointerLock()); await sleep(600); const s1 = await scr();
        if (await P2.isVisible('#btn-resume')) await P2.click('#btn-resume'); await sleep(1200); const s2 = await scr();
        ok = hooks.bc === 'undefined' && hooks.menu && s0 === 'play' && diff > 6 && s1 === 'pause' && s2 === 'play' && r.errors.length === 0 && r.external.length === 0;
        d = `시험 경로로 열면 __bc ${hooks.bc}, 메뉴 ${hooks.menu ? '뜸' : '안 뜸'} / 시작 → ${s0}, W 1.5초 화면 차이 ${diff.toFixed(1)}, Esc → ${s1}, 계속 → ${s2} / 콘솔 오류 ${r.errors.length}${r.errors.length ? ' ' + r.errors[0].slice(0, 100) : ''}, 외부 요청 ${r.external.length}`;
        await ctx.close();
      }
      rec('(공2) 공개 빌드: 시험 경로가 듣지 않고 실제 경로로 플레이된다', ok, d);
    }
    // (공3) 검사용 빌드(dist)에서 잰다. 실시간 시계
    {
      const ctx = await L.browser.newContext({ viewport: { width: W, height: H }, permissions: ['clipboard-read', 'clipboard-write'] });
      const g = await openGame(ctx, 'test=1&seed=7'); const P3 = g.page; await clickStart(P3);
      const has = await P3.evaluate(() => !!window.__bc.game()?.frames);
      let ok = false, d = '플레이 기록(프레임 통계)이 없다';
      const report = (id) => P3.evaluate((i) => document.querySelector(`#${i} .report textarea`)?.value || '', id);
      if (has) {
        await sleep(1000);
        await P3.evaluate(() => { window.__bc.game().frames.reset(); window.__bc.perfStart(); });
        await sleep(5000);
        const pf = await P3.evaluate(() => { const r = window.__bc.perfStop(); window.__bc.game().pause(); return r; });
        await sleep(300);
        const txt = await report('pause');
        const avgP = pf.frames.reduce((a, b) => a + b, 0) / pf.frames.length;
        const m = txt.match(/평균 ([\d.]+) ms/); const avgR = m ? +m[1] : NaN;
        const fields = ['버전', '브라우저', 'GPU', '품질', '화면', '판', '프레임'].filter((k) => !new RegExp(`^${k}`, 'm').test(txt));
        let clip = '';
        if (await P3.isVisible('#pause .report button')) { await P3.click('#pause .report button'); await sleep(300); clip = (await P3.evaluate(() => navigator.clipboard.readText()).catch((e) => 'ERR ' + e)).replace(/\r\n/g, '\n'); }   // Windows 클립보드는 줄바꿈을 CRLF로 바꾼다
        // 종료 화면에도 같은 기록이 나온다
        await P3.evaluate(() => window.__bc.game().win()); await sleep(300);
        const end = await report('end');
        const agree = Math.abs(avgR - avgP) / avgP <= 0.2;
        ok = fields.length === 0 && agree && clip === txt && /판/.test(end) && end.includes('버전');
        d = `빠진 줄 [${fields.join(', ')}], 기록 평균 ${avgR} ms ↔ perf 평균 ${avgP.toFixed(2)} ms (${pf.frames.length}프레임), 복사 ${clip === txt ? '같음' : '다름 "' + clip.slice(0, 40) + '"'}, 종료 화면 기록 ${end ? '있음' : '없음'} / 기록: ${txt.replace(/\n/g, ' | ').slice(0, 300)}`;
      }
      extraExternal.push(...g.external);
      rec('(공3) 플레이 기록: 필요한 사실과 맞는 프레임 통계, 복사', ok, d);
      // (공4) 같은 판에서 오류를 일으킨다(이 페이지의 콘솔 오류는 일부러 낸 것이라 집계하지 않는다)
      {
        const before = g.errors.length;
        await P3.evaluate(() => { setTimeout(() => { throw new Error('검사용 오류 ㄱ'); }, 0); });
        await sleep(500);
        const a = await P3.evaluate(() => ({ on: document.getElementById('error')?.classList.contains('on') || false, t: document.querySelector('#error .report textarea')?.value || '' }));
        if (await P3.isVisible('#error button.close')) await P3.click('#error button.close');
        await P3.evaluate(() => { Promise.reject(new Error('검사용 거부 ㄴ')); });
        await sleep(500);
        const b = await P3.evaluate(() => ({ on: document.getElementById('error')?.classList.contains('on') || false, t: document.querySelector('#error .report textarea')?.value || '' }));
        const ok4 = a.on && a.t.includes('검사용 오류 ㄱ') && a.t.includes('버전') && b.on && b.t.includes('검사용 거부 ㄴ');
        const injected = g.errors.slice(before);
        g.errors.splice(before);   // 일부러 낸 오류는 빼고, 그 밖의 오류만 남긴다
        extraErrors.push(...g.errors, ...injected.filter((e) => !/검사용 (오류 ㄱ|거부 ㄴ)/.test(e)));
        rec('(공4) 잡히지 않은 오류와 거부된 promise를 화면에 알린다', ok4, `오류: 화면 ${a.on ? '뜸' : '안 뜸'}, 기록에 내용 ${a.t.includes('검사용 오류 ㄱ')}·버전 ${a.t.includes('버전')} / 거부: 화면 ${b.on ? '뜸' : '안 뜸'}, 기록에 내용 ${b.t.includes('검사용 거부 ㄴ')}`);
      }
      await ctx.close();
    }
    // (공5) 처음 품질과 느릴 때의 안내. 저장소를 나누려고 경우마다 새 문맥을 연다
    {
      const fakeGpu = (name) => {
        for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
          const gp = C.prototype.getParameter;
          C.prototype.getParameter = function (p) { return p === 0x9246 ? name : gp.call(this, p); };
        }
      };
      const qualityOf = async (init, saved) => {
        const ctx = await L.browser.newContext({ viewport: { width: W, height: H } });
        const page = await ctx.newPage();
        if (saved) await page.addInitScript((s) => { try { localStorage.setItem('bc-settings', JSON.stringify(s)); } catch (e) {} }, saved);
        if (init) await page.addInitScript(fakeGpu, init);
        const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
        await page.goto(pathToFileURL(path.join(ROOT, 'dist', 'index.html')).href + '?test=1&seed=7');
        await page.waitForFunction(() => window.__bc && window.__bc.ready, null, { timeout: 120000 }).catch(() => {});
        const q = await page.evaluate(() => window.__bc.game()?.settings.quality || '?');
        const hint = await page.evaluate(() => document.querySelector('#menu .perf-hint')?.innerText || '');
        await ctx.close(); return { q, hint, errs: errs.length };
      };
      const sw = await qualityOf('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)');
      const llvm = await qualityOf('llvmpipe (LLVM 15.0.7, 256 bits)');
      const ms = await qualityOf('ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)');
      const gpu = await qualityOf(null);
      const kept = await qualityOf('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', { sens: 1, shake: 1, blur: 1, quality: 'medium' });
      // 느릴 때 안내: 프레임 통계에 넣은 값으로 판단을 본다
      const hintFor = async (ms) => {
        const ctx = await L.browser.newContext({ viewport: { width: W, height: H } });
        const g = await openGame(ctx, 'test=1&clock=manual&seed=7'); await clickStart(g.page);
        const r = await g.page.evaluate((v) => { const G = window.__bc.game(); if (!G?.frames) return null; G.frames.reset(); for (let i = 0; i < 700; i++) G.frames.add(v); G.pause(); return document.querySelector('#pause .perf-hint')?.innerText || ''; }, ms);
        extraErrors.push(...g.errors); await ctx.close(); return r;
      };
      const slow = await hintFor(30), fast = await hintFor(9);
      const ok = sw.q === 'low' && llvm.q === 'low' && ms.q === 'low' && gpu.q === 'high' && kept.q === 'medium' && !!sw.hint && !gpu.hint && !!slow && fast === '' && slow !== null;
      rec('(공5) 처음 품질은 렌더러를 따르고, 느리면 품질 안내가 뜬다', ok,
        `SwiftShader ${sw.q}${sw.hint ? '(안내 있음)' : ''}, llvmpipe ${llvm.q}, Basic Render ${ms.q}, 이 GPU ${gpu.q}${gpu.hint ? '(안내 있음)' : ''}, 저장된 보통 + SwiftShader → ${kept.q} / 30 ms 프레임 안내 "${(slow || '').slice(0, 60)}", 9 ms 프레임 안내 "${fast || ''}"`);
    }
    // (공6) README
    {
      const t = fs.existsSync(path.join(ROOT, 'README.md')) ? fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8') : '';
      const a = /npm run release/.test(t) && /release\//.test(t), b = /플레이 기록/.test(t) && /복사/.test(t);
      rec('(공6) README: 공개 파일과 플레이 기록 보내는 법', a && b, `공개 파일(npm run release, release/) ${a ? '있음' : '없음'}, 플레이 기록 보내는 법 ${b ? '있음' : '없음'}`);
    }
  }
  if (process.env.CHECK_ONLY === 'release') { await releaseChecks(); return; }
  // 2-16. 소리 음색(2026-11-23). critic이 out/audio.json을 보고 8번 적은 지적(총성 저음, 마이크 포화가 수치에 안 보임, 순음 같은 탄피)을 재는 검사.
  //  npm run audio와 같은 scripts/audiochecks.mjs를 쓴다. 고치기 전 빌드에서 (음1)~(음4)가 실패하는 것을 먼저 확인했다(PROGRESS.md). CHECK_ONLY=sound 이면 이 검사만 돈다
  async function soundChecks() {
    const { audioChecks } = await import('./audiochecks.mjs');
    const L = await launch({ width: 640, height: 360 });
    const { page, errors } = await openGame(L.context, 'test=1&seed=3');
    const stats = await page.evaluate(() => window.__bc.audioTest());
    await L.browser.close();
    for (const c of audioChecks(stats, errors)) rec(`소리 ${c.name}`, c.ok, c.detail);
    await reloadChecks();   // (재4)(탄1). 전체 실행 줄은 그대로 둔다(local/god.patch가 그 줄을 고친다)
  }
  // 2-16a. 게임 안 재장전 소리와 빈 탄창 자리(2026-12-06 사용자 지시 '총 장전할때 소리 추가 + 사진처럼 탄창 제거하면 3번쨰 사진처럼 빈공간 있어야지')
  //  (재4) 연습장에서 네 총(C5, R47, H17, 권총)을 빈 탄창과 남은 탄창으로 재장전한다. 탄창이 빠짐, 손이 주머니에 닿음, 탄창이 걸림, 빈 탄창이면 장전 손잡이를 놓음의
  //        순간마다 0.15초 안에 재장전 소리가 난다(숨, 발소리, 주변음, 떨어진 탄창이 바닥에 닿는 소리는 빼고 본다). 네 총이 낸 소리 이름의 묶음이 서로 다르다
  //  (탄1) 탄창을 뺀 네 총에서 탄창 윗면 가운데와 그 앞뒤 15 mm 자리 아래에서 위로 쏜 광선이 탄창 윗면보다 20 mm(권총 25 mm) 넘게 위에서 처음 총에 닿는다(__bc.magWell).
  //        광선은 탄창이 들어가는 방향이다(소총은 위, 권총은 15° 누운 손잡이 축)
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 2026-12-06 19:37). CHECK_ONLY=reload 이면 이 검사만 돈다
  async function reloadChecks() {
    const g = await openGame(L.context, 'test=1&clock=manual&seed=11'), P = g.page;
    const step = (n) => P.evaluate((k) => window.__bc.step(k), n);
    const has = await P.waitForSelector('#btn-range', { state: 'visible', timeout: 60000 }).then(() => true).catch(() => false);
    if (has) { await P.click('#btn-range'); await P.waitForFunction(() => window.__bc.state().phase === 'playing', null, { timeout: 15000 }).catch(() => {}); }
    await step(60);
    const KINDS = [['carbine', 'C5'], ['akm', 'R47'], ['scar', 'H17'], ['pistol', '권총']];
    // (탄1)
    const mw = await P.evaluate(() => (window.__bc.magWell ? window.__bc.magWell() : null));
    const NEED = { carbine: 0.02, akm: 0.02, scar: 0.02, pistol: 0.025 }, wr = [], wbad = [];
    for (const [k, nm] of KINDS) {
      const m = mw && mw[k];
      if (!m) { wbad.push(`${nm} 잴 수 없음`); continue; }
      const depth = m.hits.some((h) => h == null) ? null : Math.min(...m.hits) - m.magTop;
      wr.push(`${nm} 윗면 ${(m.magTop * 1000).toFixed(0)} mm, 닿은 높이 [${m.hits.map((h) => (h == null ? '없음' : (h * 1000).toFixed(0))).join(', ')}] mm → 깊이 ${depth == null ? '뚫림' : (depth * 1000).toFixed(1) + ' mm'}`);
      if (depth == null || depth < NEED[k]) wbad.push(nm);
    }
    rec('(탄1) 탄창을 빼면 탄창 자리가 비어 있다(위로 쏜 광선이 탄창 윗면보다 20 mm, 권총 25 mm 넘게 위에서 닿음)', !wbad.length, wr.join(' / ') + (wbad.length ? ` / 못 넘음: ${wbad.join(', ')}` : ''));
    // (재4)
    const SKIP = /^(breath|step_|amb|wind|tink_)/, rows = [], bad = [], names = {};
    for (const [kind, nm] of KINDS) {
      if (kind === 'pistol') { await P.keyboard.down('Digit2'); await step(2); await P.keyboard.up('Digit2'); await step(60); }
      else { await P.evaluate((k) => window.__bc.selectRifle(k), kind); await step(60); }
      names[kind] = new Set();
      for (const empty of [true, false]) {
        await P.evaluate((e) => { const v = window.__bc.game().vm, st = v.state[v.current]; st.ammo = e ? 0 : 5; st.spare = 3; }, empty);
        await P.evaluate(() => window.__bc.soundLog(true));
        await P.keyboard.down('KeyR'); await step(2); await P.keyboard.up('KeyR');
        const tr = await P.evaluate(() => {
          const G = window.__bc.game(), out = [];
          for (let f = 0; f < 480; f++) {
            window.__bc.step(1); const R = G.vm.reload;
            if (!R) { if (out.length) break; continue; }
            out.push({ t: G.time, u: R.t / R.dur, reach: R.reach, out: R.outDone, seat: R.slapped, charged: R.charged });
          }
          return out;
        });
        const log = (await P.evaluate(() => window.__bc.soundLog(false))).filter((e) => !SKIP.test(e.name));
        for (const e of log) names[kind].add(e.name);
        const at = (fn) => { const x = tr.find(fn); return x ? x.t : null; };
        const M = { '탄창 빠짐': at((x) => x.out), '주머니': at((x) => x.u >= x.reach), '탄창 걸림': at((x) => x.seat) };
        if (empty) M['장전'] = at((x) => x.charged);
        const miss = Object.entries(M).filter(([, m]) => m == null || !log.some((e) => Math.abs(e.t - m) <= 0.15)).map(([n]) => n);
        rows.push(`${nm} ${empty ? '빈 탄창' : '남은 탄창'} 소리 ${log.length}개${miss.length ? ` (없음: ${miss.join(', ')})` : ''}`);
        if (!tr.length) bad.push(`${nm} 재장전이 시작되지 않음`); else if (miss.length) bad.push(`${nm} ${empty ? '빈' : '남은'} ${miss.join('·')}`);
        await step(30);
      }
    }
    const same = [];
    for (let i = 0; i < KINDS.length; i++) for (let j = i + 1; j < KINDS.length; j++) { const a = names[KINDS[i][0]], b = names[KINDS[j][0]]; if (a.size === b.size && [...a].every((x) => b.has(x))) same.push(`${KINDS[i][1]}=${KINDS[j][1]}`); }
    if (same.length) bad.push(`소리 묶음이 같음 ${same.join(', ')}`);
    extraErrors.push(...g.errors); extraExternal.push(...g.external); await P.close();
    rec('(재4) 게임 안 재장전의 손 동작(탄창 빠짐, 주머니, 탄창 걸림, 장전)마다 0.15초 안에 소리가 나고, 네 총의 소리가 다르다', !bad.length,
      rows.join(', ') + ` / 소리 이름: ${KINDS.map(([k, nm]) => `${nm} [${[...names[k]].join(' ')}]`).join(' ')}` + (bad.length ? ` / 벗어남: ${bad.join('; ')}` : ''));
  }
  if (process.env.CHECK_ONLY === 'reload') { await reloadChecks(); return; }
  if (process.env.CHECK_ONLY === 'sound') { await soundChecks(); return; }
  // 2-15. 멈춘 측정이 저절로 끝난다(검사 도구 정비, 2026-11-22). 4단계 ④에서 npm run shots가 한 장면에서 멈춰 2시간 넘게 끝나지 않았다.
  //  게임 코드는 그대로 두고, dist에 '__bc의 step·state·autoplan이 N번째 호출부터 대답하지 않는' 스크립트를 붙인 사본을 out/hang/에 만들어
  //  (호출 수는 localStorage에 세어 페이지를 새로 열어도 이어진다. 장면마다 페이지를 여는 shots에서 몇 장면 안에 멈추게)
  //  측정 스크립트를 그 사본으로 돌린다(BC_DIST). 감시 시간은 BC_IDLE_S=30초로 줄인다
  //  (멈1) shots, 대답 없는 promise  (멈2) check의 한 부분(CHECK_ONLY=motion, 한 페이지에서 step만 부른다), 대답 없는 promise  (멈3) shots, 페이지가 바쁜 반복으로 멈춤
  //  셋 다 사람이 끄지 않아도(검사가 끄는 상한 300초) 0이 아닌 코드로 끝나고, 기다리던 호출을 알리는 '멈춤' 줄이 있고, 남은 브라우저 프로세스가 없어야 한다
  //  CHECK_ONLY=guard 이면 이 검사만 돈다
  async function guardChecks() {
    // 도구 검사는 도구(guard.mjs, lib.mjs, shots.mjs)가 마지막으로 셋 다 통과했을 때와 같으면 건너뛴다. 셋이 5분쯤 걸리고(일부러 멈춘 페이지를 기다린다)
    // 게임만 바꾼 묶음에서도 매번 돌았다(2026-12-04 작업 방식 점검). BC_GUARD=1이면 늘 돈다
    const { createHash } = await import('node:crypto');
    const toolHash = createHash('sha1').update(['guard.mjs', 'lib.mjs', 'shots.mjs'].map((f) => fs.readFileSync(path.join(ROOT, 'scripts', f), 'utf8').replace(/\r\n/g, '\n')).join('\0')).digest('hex').slice(0, 12);
    const passFile = path.join(ROOT, 'out', 'guard-pass.json');
    const last = fs.existsSync(passFile) ? JSON.parse(fs.readFileSync(passFile, 'utf8')) : null;
    const names = ['(멈1) shots가 대답 없는 페이지에서 저절로 끝나고 멈춘 곳을 알린다', '(멈2) check가 대답 없는 페이지에서 저절로 끝나고 멈춘 곳을 알린다', '(멈3) 페이지가 바쁜 반복으로 멈춰도 shots가 저절로 끝난다'];
    if (last && last.hash === toolHash && process.env.BC_GUARD !== '1') { for (const n of names) skip(n, `도구 파일이 ${last.at}에 통과했을 때와 같다(${toolHash}). BC_GUARD=1이면 돈다`); return; }
    const n0 = results.length;
    const { spawn, execSync, execFileSync } = await import('node:child_process');
    const LIMIT = 300, AFTER = 12;
    const dist = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8');
    const hdir = path.join(ROOT, 'out', 'hang'); fs.mkdirSync(hdir, { recursive: true });
    // 대답 없는 promise는 붙잡아 둔다. 아무도 참조하지 않으면 가비지 수집되고, 그때 Chromium은 멈춤이 아니라 '문맥이 사라짐' 예외를 낸다
    const fixture = (mode) => {
      const hang = mode === 'busy' ? 'for(;;){}' : 'return new Promise(function(r){(window.__hold=window.__hold||[]).push(r);});';
      const inj = `<script>(function(){var n,t=setInterval(function(){var b=window.__bc;if(!b||!b.step)return;clearInterval(t);['step','state','autoplan'].forEach(function(k){var f=b[k];if(!f)return;b[k]=function(){n=+(localStorage.getItem('__hangN')||0)+1;localStorage.setItem('__hangN',n);if(n>=${AFTER}){${hang}}return f.apply(this,arguments);};});},5);})();</script>`;
      const i = dist.lastIndexOf('</body>');
      const file = path.join(hdir, `${mode}.html`);
      fs.writeFileSync(file, dist.slice(0, i) + inj + dist.slice(i));
      return file;
    };
    const ps = "Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'chrome.exe' -or $_.Name -eq 'chrome-headless-shell.exe') -and $_.CommandLine -like '*playwright*' } | ForEach-Object { $_.ProcessId }";
    const chromePids = () => { try { return execFileSync('powershell', ['-NoProfile', '-Command', ps]).toString().split(/\s+/).filter(Boolean).map(Number); } catch (e) { return []; } };
    const kill = (pid) => { try { execSync(`taskkill /pid ${pid} /T /F`, { stdio: 'ignore' }); } catch (e) { /* 이미 없음 */ } };
    const run = (args, env) => new Promise((resolve) => {
      const t0 = Date.now(); let out = '', killed = false;
      const e = { ...process.env, BC_IDLE_S: '30', ...env }; if (!env.CHECK_ONLY) delete e.CHECK_ONLY;
      const ch = spawn(process.execPath, args, { cwd: ROOT, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
      ch.stdout.on('data', d => { out += d; }); ch.stderr.on('data', d => { out += d; });
      const timer = setTimeout(() => { killed = true; kill(ch.pid); }, LIMIT * 1000);
      ch.on('exit', (code) => { clearTimeout(timer); resolve({ code, killed, secs: (Date.now() - t0) / 1000, out }); });
    });
    const trial = async (name, args, env) => {
      const before = new Set(chromePids());
      const r = await run(args, env);
      await sleep(3000);
      const left = chromePids().filter(p => !before.has(p));
      for (const p of left) kill(p);
      const stop = (r.out.match(/멈춤[^\n]*/) || [''])[0].trim();
      const ok = !r.killed && r.code !== 0 && r.code !== null && !!stop && left.length === 0;
      const tail = r.out.trim().split('\n').slice(-2).join(' | ');
      rec(name, ok, `${r.killed ? `${LIMIT}초 안에 끝나지 않아 검사가 껐다` : `종료 코드 ${r.code}, ${r.secs.toFixed(0)}초`} / ${stop ? stop.slice(0, 200) : `'멈춤' 줄 없음(마지막 출력: ${tail.slice(0, 160)})`} / 남은 브라우저 프로세스 ${left.length}개`);
    };
    const promise = fixture('promise'), busy = fixture('busy');
    await trial('(멈1) shots가 대답 없는 페이지에서 저절로 끝나고 멈춘 곳을 알린다', ['scripts/shots.mjs', '--nobuild'], { BC_DIST: promise, BC_SHOTS_DIR: path.join(hdir, 'shots') });
    await trial('(멈2) check가 대답 없는 페이지에서 저절로 끝나고 멈춘 곳을 알린다', ['scripts/check.mjs'], { BC_DIST: promise, CHECK_ONLY: 'motion' });
    await trial('(멈3) 페이지가 바쁜 반복으로 멈춰도 shots가 저절로 끝난다', ['scripts/shots.mjs', '--nobuild'], { BC_DIST: busy, BC_SHOTS_DIR: path.join(hdir, 'shots') });
    if (results.slice(n0).every((r) => r.ok)) fs.writeFileSync(passFile, JSON.stringify({ hash: toolHash, at: new Date().toLocaleString('sv-SE').slice(0, 16) }));
  }
  // (벽1)(벽2) 바깥벽 겉면에는 바깥벽만 드러나고, 놓인 것은 막힌 것을 뚫지 않는다(규칙성과 반듯함, 2026-11-26).
  //  critic 59가 '벽 아랫단에 같은 간격으로 이어진 점선 같은 검은 자국'으로 본 것은 실내 낙엽 카드가 바깥벽을 뚫고 나온 것이었다(실내 바닥 높이 0.71 m).
  //  칸막이벽과 안쪽 회벽, 걸레받이, 바닥판, 천장판, 지붕의 끝면은 바깥벽 겉면과 같은 평면에 놓여 칸막이 끝이 흰 세로 띠로 보였고,
  //  건물 모서리에 심은 관목의 잎은 벽을 지나 실내에 돋았다. 놓는 도구가 둘레의 막힌 것을 보지 않은 탓이다.
  //  (벽1) 바깥벽 겉면(x ±12, z 0, −16에서 블록 벽이 있는 자리)에 놓여 바깥을 향한, 블록이 아닌 삼각형이 없다.
  //  (벽2) 바닥에 놓인 것(낙엽, 얼룩, 웅덩이, 종이, 전선)과 잎 카드가 바깥벽 겉면을 가로지르지 않고, 식물의 꼭짓점이 건물 실내에 없다.
  //   문틀, 창턱, 처마, 차양, 가지처럼 벽에 박히는 것이 겉면을 가로지르는 것은 정상이다.
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md). CHECK_ONLY=seams 이면 이 검사만 돈다
  // 2-17. 로딩 시간(로딩 시간 묶음, 2026-11-26). 셰이더 캐시가 빈 새 브라우저로 연다(같은 브라우저에서는 앞 검사가 컴파일한 셰이더를 다시 쓴다)
  //  (로1) 페이지를 열고 메뉴가 뜨기까지 20초 이하(RTX 5060 Ti. 기준선 빌드 1c0188e 19.0초, 고치기 전 26.3초)
  //  (로2) 로딩 화면이 떠 있는 동안 화면 갱신(requestAnimationFrame)이 2초 넘게 멈추지 않는다(고치기 전: 셰이더 준비 13.4초, 건물과 마당 짓기 7.6초)
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 로딩 시간). CHECK_ONLY=load 이면 이 검사만 돈다
  async function loadChecks() {
    const quiet = await waitQuiet('(로1)');
    const L2 = await launch({ width: W, height: H });
    await L2.context.addInitScript(() => {
      // 멈춤은 페이지를 연 순간(0)부터 잰다. 마지막 멈춤(메뉴가 뜨기 직전)도 넣으려고 멈춤을 먼저 적고 준비 여부를 본다
      const st = window.__ld = { gaps: [], maxGap: 0, atMsg: '', frames: 0, readyAt: 0 };
      const msg = () => { const m = document.getElementById('load-msg'); return m ? m.textContent : '(문서 읽는 중)'; };
      // 시각은 rAF가 넘기는 프레임 시각이 아니라 콜백이 실제로 돈 시각(performance.now)으로 잰다. 메인 스레드가 막혀 있는 동안 예약된 프레임은 막히기 전 시각을 넘긴다
      let last = 0, lastMsg = '(첫 화면 전)';
      const f = () => {
        const t = performance.now(), d = t - last, at = `${lastMsg} → ${msg()}`;
        if (d > st.maxGap) { st.maxGap = d; st.atMsg = at; }
        if (d > 1000) st.gaps.push([Math.round(last), Math.round(d), at]);
        if (window.__bc && window.__bc.ready) { st.readyAt = performance.now(); return; }
        last = t; lastMsg = msg(); st.frames++;
        requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
    const g = await openGame(L2.context, 'test=1&clock=manual&seed=11&view=1');
    await g.page.waitForFunction(() => window.__ld && window.__ld.readyAt > 0, null, { timeout: 10000 });
    const r = await g.page.evaluate(() => ({ ld: window.__ld, stages: window.__bc.game().loadMs, programs: window.__bc.game().renderer.info.programs.length }));
    extraErrors.push(...g.errors); extraExternal.push(...g.external);
    await L2.browser.close();
    const sec = (ms) => (ms / 1000).toFixed(1);
    rec('(로1) 페이지를 열고 메뉴가 뜨기까지 20초 이하', r.ld.readyAt <= 20000,
      `${sec(r.ld.readyAt)}초(셰이더 프로그램 ${r.programs}개, 렌더러 ${L2.renderer}, 다른 게임·GPU 부하 ${quiet.busy ? quiet.text : '없음'}), 단계별 ms ${JSON.stringify(r.stages)}`);
    rec('(로2) 로딩 화면이 2초 넘게 멈추지 않는다', r.ld.maxGap <= 2000,
      `가장 긴 멈춤 ${sec(r.ld.maxGap)}초('${r.ld.atMsg}'), 1초 넘는 멈춤 ${r.ld.gaps.length}번${r.ld.gaps.length ? ' [' + r.ld.gaps.map((x) => `${sec(x[1])}초 '${x[2]}'`).join(', ') + ']' : ''}, 화면 갱신 ${r.ld.frames}번`);
  }
  async function seamChecks() {
    const g = await openGame(L.context, 'test=1&clock=manual&seed=11&view=1');
    await clickStart(g.page);
    const r = await g.page.evaluate(() => {
      const lv = window.__bc.game().level, FL = 0.7, CA = FL + 2.8;
      const planes = [[0, -12, -1], [0, 12, 1], [2, 0, 1], [2, -16, -1]];
      const faces = planes.map(([ax, at, dir]) => lv.specs.filter((s) => s.key === 'block' && s.min && Math.abs((dir > 0 ? s.max[ax] : s.min[ax]) - at) < 1e-3)
        .map((s) => [s.min[2 - ax] + 0.03, s.max[2 - ax] - 0.03, s.min[1] + 0.03, s.max[1] - 0.03]));
      const onWall = (pi, al, y) => faces[pi].some((f) => al > f[0] && al < f[1] && y > f[2] && y < f[3]);
      const keyOf = new Map(Object.entries(lv.mats).map(([k, m]) => [m, k]));
      const LOOSE = new Set(['treeLitter', 'stain', 'puddle', 'paper', 'cable']);
      const A = {}, B = {}, C = {}, ex = [];
      const add = (o, k, s) => { o[k] = (o[k] || 0) + 1; if (ex.length < 12) ex.push(s); };
      lv.group.traverse((o) => {
        if (!o.isMesh || !o.visible || !o.geometry?.attributes?.position || o.isInstancedMesh) return;
        const k = keyOf.get(o.material) || o.name || '?';
        if (k === 'block' || k.startsWith('bg')) return;
        o.updateMatrixWorld();
        const ge = o.geometry, p = ge.attributes.position, ix = ge.index ? ge.index.array : null, n = ix ? ix.length : p.count, e = o.matrixWorld.elements;
        const W = (i) => { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; };
        const plant = /^tree|grass|weed/i.test(k) && k !== 'treeLitter', cards = plant && k !== 'treeBark';
        if (plant) for (let i = 0; i < p.count; i++) {
          const w = W(i);
          if (w[0] > -11.68 && w[0] < 11.68 && w[2] > -15.68 && w[2] < -0.32 && w[1] > FL + 0.05 && w[1] < CA - 0.05) add(C, k, `${k} 실내 ${w.map((v) => v.toFixed(2))}`);
        }
        for (let t = 0; t < n; t += 3) {
          const a = W(ix ? ix[t] : t), b = W(ix ? ix[t + 1] : t + 1), c = W(ix ? ix[t + 2] : t + 2);
          planes.forEach(([ax, at, dir], pi) => {
            const al = 2 - ax, da = (a[ax] - at) * dir, db = (b[ax] - at) * dir, dc = (c[ax] - at) * dir, lo = Math.min(da, db, dc), hi = Math.max(da, db, dc);
            if (lo > 0.006 || hi < -0.006) return;
            const ca = (a[al] + b[al] + c[al]) / 3, cy = (a[1] + b[1] + c[1]) / 3;
            if (cy < 0.1 || !onWall(pi, ca, cy)) return;
            const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], nl = Math.hypot(...nn) || 1;
            const tag = `${k} ${'xyz'[ax]}=${at} (${ca.toFixed(2)}, ${cy.toFixed(2)})`;
            if (hi - lo < 0.012 && nn[ax] / nl * dir > 0.9) add(A, k, `겉면 ${tag}`);
            else if (lo < -0.005 && hi > 0.005 && (LOOSE.has(k) || cards)) add(B, k, `가로지름 ${tag}`);
          });
        }
      });
      return { A, B, C, ex };
    });
    extraErrors.push(...g.errors); extraExternal.push(...g.external); await g.page.close();
    const tot = (o) => Object.values(o).reduce((s, x) => s + x, 0), fmt = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ') || '없음';
    rec('(벽1) 바깥벽 겉면에는 바깥벽만 드러난다', tot(r.A) === 0, `겉면에 놓인 다른 면: ${fmt(r.A)}`);
    rec('(벽2) 놓인 것과 식물이 바깥벽을 뚫지 않는다', tot(r.B) + tot(r.C) === 0, `겉면을 가로지름: ${fmt(r.B)} / 실내에 든 식물 꼭짓점: ${fmt(r.C)}${r.ex.length ? ' / 예: ' + r.ex.slice(0, 4).join('; ') : ''}`);
  }
  // (잔1) 놓인 잔해가 원인의 자리(벽·물건 밑동과 구석)에 모인다(레벨 표면의 낡음, 2026-11-29).
  //  critic 67의 셋과 68의 하나가 '고른 바탕 위에 같은 잔해를 고르게 뿌렸다'를 가장 큰 격차로 들었다. 놓는 도구(clutter)가 고른 난수로 자리를 뽑고
  //  밑동 0.35 m 안을 일부러 버려, 잔해와 깡통이 빈 바닥 가운데에 고르게 놓였다. 실제는 굴러간 것과 쓸려 간 것이 밑동과 구석에 멈춘다.
  //  놓인 것(level.looseLog. 흙더미, 방수포, 부서진 의자처럼 아무 데나 있는 것은 뺀다)마다 그 자리 바닥에 선 것(clutter 앞의 충돌 상자)까지의 거리를 재고,
  //  밑동 0.5 m 띠의 넓이당 개수를 그 밖 바닥의 넓이당 개수와 견준다(넓이는 0.25 m 격자로 잰다. 마당은 비워 둔 가운데 길을 뺀다).
  //  실내 3배 이상, 마당 2배 이상이어야 한다. 고르게 놓으면 1배 안팎이다.
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md). CHECK_ONLY=wear 이면 이 검사만 돈다
  async function wearChecks() {
    const g = await openGame(L.context, 'test=1&clock=manual&seed=11&view=1');
    await clickStart(g.page);
    const r = await g.page.evaluate(() => {
      const lv = window.__bc.game().level, FL = 0.7;
      if (!lv.looseLog || lv.clutterBoxes0 == null) return { err: 'level.looseLog 없음' };
      const B0 = lv.boxes.slice(0, lv.clutterBoxes0).filter((b) => (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]) <= 400);
      const regions = [
        { name: '실내', fy: FL, rect: [-11.6, -15.6, 11.6, -0.4], ok: (x, z) => lv.insideBuilding(x, z), need: 3 },
        { name: '마당', fy: 0, rect: [-22.5, -18.5, 22.5, 28.5], ok: (x, z) => !lv.insideBuilding(x, z) && !(Math.abs(x) < 4.2 && z > 7), need: 2 },
      ];
      const skip = new Set(['mound', 'tarp', 'chair']);
      return regions.map((R) => {
        const st = B0.filter((b) => { const fy = lv.insideBuilding((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2) ? FL : 0; return fy === R.fy && b.min[1] <= fy + 0.12 && b.max[1] >= fy + 0.12; });
        const dist = (x, z) => { let best = 9; for (const b of st) { const dx = Math.max(b.min[0] - x, 0, x - b.max[0]), dz = Math.max(b.min[2] - z, 0, z - b.max[2]); const d = Math.hypot(dx, dz); if (d < best) best = d; } return best; };
        let aN = 0, aF = 0;
        for (let x = R.rect[0] + 0.125; x < R.rect[2]; x += 0.25) for (let z = R.rect[1] + 0.125; z < R.rect[3]; z += 0.25) {
          if (!R.ok(x, z)) continue; const d = dist(x, z); if (d <= 0) continue; if (d <= 0.5) aN++; else aF++;
        }
        let iN = 0, iF = 0; const kinds = {};
        for (const it of lv.looseLog) {
          if (skip.has(it.kind) || Math.abs(it.y - R.fy) > 0.05 || !R.ok(it.x, it.z)) continue;
          const d = dist(it.x, it.z); if (d <= 0.5) iN++; else iF++; kinds[it.kind] = (kinds[it.kind] || 0) + 1;
        }
        const ratio = iF ? (iN / Math.max(aN, 1)) / (iF / Math.max(aF, 1)) : (iN ? 99 : 0);
        return { name: R.name, need: R.need, ratio, iN, iF, aN, aF, kinds };
      });
    });
    extraErrors.push(...g.errors); extraExternal.push(...g.external); await g.page.close();
    if (r.err) { rec('(잔1) 놓인 잔해가 밑동과 구석에 모인다(밑동 0.5 m 띠의 넓이당 개수가 실내 3배, 마당 2배 이상)', false, r.err); return; }
    rec('(잔1) 놓인 잔해가 밑동과 구석에 모인다(밑동 0.5 m 띠의 넓이당 개수가 실내 3배, 마당 2배 이상)', r.every((x) => x.ratio >= x.need),
      r.map((x) => `${x.name} ${x.ratio.toFixed(2)}배(띠 ${x.iN}개/${(x.aN * 0.0625).toFixed(0)} m², 그 밖 ${x.iF}개/${(x.aF * 0.0625).toFixed(0)} m², 종류 ${JSON.stringify(x.kinds)})`).join(' / '));
  }
  if (process.env.CHECK_ONLY === 'wear') { await wearChecks(); return; }
  // (음5) 설정의 전체 소리 크기(2026-11-29, 외부 플레이어 피드백 '소리 조절 설정이 필요하다', SPEC 설정 목록에 사용자 승인으로 더함).
  //  설정 화면에 소리 크기 줄이 있고, 바꾸면 마이크 체인 뒤의 마지막 이득이 그 값의 제곱(25% → 0.0625, 귀에 고르게 들리는 눈금)이 되며,
  //  다시 열어도 저장한 값이 남는다. 저장한 값이 없으면 100%, 이득 1이라 이전 소리와 같다(npm run audio와 (음1)~(음4)는 그대로).
  //  이득은 마이크 체인(찌그러짐, 자동 이득) 뒤에 둔다. 소리 크기를 줄여도 가까운 총성이 찌그러지는 정도는 같다(듣는 쪽 음량이다).
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md). CHECK_ONLY=volume 이면 이 검사만 돈다
  async function volumeChecks() {
    const notes = []; let ok = true, prev = null, g = null;
    const setVol = (P, v) => P.evaluate((v) => { const el = document.getElementById('set-vol'); if (!el) return null; el.value = String(v); el.dispatchEvent(new Event('input')); return document.getElementById('val-vol')?.textContent ?? ''; }, v);
    const read = (P) => P.evaluate(() => (window.__bc.soundVol ? window.__bc.soundVol() : null));
    const near = (a, b) => Math.abs(a - b) < 1e-3;
    const fmt = (s) => (s ? `설정 ${s.setting}, 마지막 이득 ${s.gain.toFixed(4)}, 출력에 이어짐 ${s.routed}` : '__bc.soundVol 없음');
    try {
      // 1. 메뉴에서 25%로 바꾸고 시작한다
      g = await openGame(L.context, 'test=1&clock=manual&seed=11');
      prev = await g.page.evaluate(() => localStorage.getItem('bc-settings'));
      let shown = await setVol(g.page, 0.25);
      if (shown === null) { ok = false; notes.push('설정 화면에 소리 크기 줄(#set-vol)이 없다'); }
      else {
        await clickStart(g.page);
        let s = await read(g.page);
        ok = ok && shown === '25%' && !!s && near(s.setting, 0.25) && near(s.gain, 0.0625) && s.routed;
        notes.push(`메뉴에서 25%: 표시 "${shown}", ${fmt(s)}`);
        // 2. 판 도중(일시정지 화면의 설정)에 0%
        shown = await setVol(g.page, 0); s = await read(g.page);
        ok = ok && shown === '0%' && !!s && near(s.gain, 0);
        notes.push(`판 도중 0%: 표시 "${shown}", 이득 ${s ? s.gain.toFixed(4) : '?'}`);
        // 3. 60%로 바꾸고 다시 연다: 저장한 값이 남는다
        await setVol(g.page, 0.6); await g.page.close();
        g = await openGame(L.context, 'test=1&clock=manual&seed=11');
        const ui = await g.page.evaluate(() => [document.getElementById('set-vol')?.value, document.getElementById('val-vol')?.textContent]);
        await clickStart(g.page); s = await read(g.page);
        ok = ok && ui[1] === '60%' && !!s && near(s.setting, 0.6) && near(s.gain, 0.36);
        notes.push(`다시 연 뒤: 슬라이더 ${ui[0]}, 표시 "${ui[1]}", 이득 ${s ? s.gain.toFixed(4) : '?'}`);
        // 4. 저장한 값이 없으면 100%, 이득 1
        await g.page.evaluate(() => localStorage.removeItem('bc-settings')); await g.page.close();
        g = await openGame(L.context, 'test=1&clock=manual&seed=11');
        await clickStart(g.page); s = await read(g.page);
        ok = ok && !!s && near(s.setting, 1) && near(s.gain, 1) && s.routed;
        notes.push(`저장 없음: ${fmt(s)}`);
      }
    } catch (e) { ok = false; notes.push('오류 ' + (e.message || e)); }
    finally {
      // 다른 검사(처음 품질, 저장된 설정)가 영향을 받지 않게 저장 값을 되돌린다
      try { if (g) await g.page.evaluate((v) => { if (v === null) localStorage.removeItem('bc-settings'); else localStorage.setItem('bc-settings', v); }, prev); } catch (e) {}
      try { await g?.page.close(); } catch (e) {}
    }
    rec('(음5) 설정의 소리 크기가 마지막 이득을 바꾸고 저장된다(25% → 0.0625, 0% → 0, 다시 열어 60% → 0.36, 저장 없으면 100% → 1)', ok, notes.join(' / '));
  }
  // (충1)(충2) 보이는 물체에 몸이 들어가지 않는다(흙더미·차양 묶음, 2026-12-05. 사용자 플레이 '천막 지붕 위로 파쿠르하면 몸이 지붕을 통과한다',
  //  '흙더미에 몸이 통과되고 올라서도 높이 차이가 없다'). 움직임은 충돌 상자로 막고 탄과 그림은 보이는 형상을 쓰는데, 충돌을 보이는 형상과 따로 손으로 두어
  //  기울어진 판(차양)과 상자가 아닌 형상(흙더미)은 충돌 없이 그림만 남았다.
  //  (충1) 마당과 건물 안을 0.2 m 칸으로 나눠, 칸마다 보이는 형상(탄이 쓰는 BVH)의 가장 높은 면과 그 아래의 가장 높은 충돌 면을 견준다.
  //   보이는 면이 0.25~2.35 m 높고(선 몸 1.75 m와 뛴 높이 0.66 m가 10 cm 넘게 지나는 높이) 그 면 바로 아래를 차지한 충돌 상자가 15 cm 안에 없으면 그 칸은 몸이 보이는 물체 안으로 들어가는 칸이다. 이웃한 칸을 묶어 0.3 m² 넘는 묶음이 없어야 한다.
  //   전선, 형광등 관, 간판은 몸에 걸리지 않는 얇은 것이라 그 아래를 다시 본다. 나무 껍질은 2 m 위(가지)를 뺀다
  //  (충2) 실제 움직임: ① 가장 높은 흙더미를 가운데로 걸어 넘는 동안 발이 보이는 땅보다 0.12 m 넘게 묻히지 않는다
  //   ② 차양의 낮은 쪽 밑에서 길게 뛰어도 ③ 드럼통을 넘거나 오른 뒤 그 위에서 뛰어도 머리(발 + 몸 높이)가 보이는 지붕 아랫면을 3 cm 넘게 넘지 않는다.
  //   파쿠르 중에는 몸을 웅크려 경로를 따르므로 머리를 가슴 카메라 + 0.38 m(선 자세의 카메라와 정수리 차)로 잰다
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md). CHECK_ONLY=solid 이면 이 검사만 돈다
  async function solidChecks() {
    const g = await openGame(L.context, 'test=1&clock=manual&seed=11&view=1'); const P = g.page; await clickStart(P);
    const r = await P.evaluate(() => {
      const G = window.__bc.game(), lv = G.level, V = () => G.camera.position.clone();
      const FL = 0.7, CA = FL + 2.8, S = 0.2, SKIP = new Set(['rubber', 'tubeDead', 'sign']);
      const o = V(), d = V().set(0, -1, 0), out = [], T = 0.15;
      // 보이는 면 바로 아래(0.02~0.25 m)를 차지한 충돌 상자가 15 cm 안에 있으면 몸은 그 면에 닿기 전에 막힌다(몸 반경 0.28 m). 벽 위, 문틀, 깎인 모서리가 여기에 든다
      const near = (x, z, y0, y1) => lv.boxes.some((b) => !b.thin && x > b.min[0] - T && x < b.max[0] + T && z > b.min[2] - T && z < b.max[2] + T && b.min[1] < y1 && b.max[1] > y0);
      for (const [x0, z0, x1, z1, inside] of [[-22.5, -18.5, 22.5, 28.5, false], [-11.9, -15.9, 11.9, -0.1, true]]) {
        const nx = Math.round((x1 - x0) / S), nz = Math.round((z1 - z0) / S), info = new Array(nx * nz).fill(null), seen = new Uint8Array(nx * nz);
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          const x = x0 + (i + 0.5) * S, z = z0 + (j + 0.5) * S;
          if (lv.insideBuilding(x, z) !== inside) continue;
          o.set(x, inside ? CA - 0.12 : 3.4, z);
          let h = lv.trace.ray(o, d, 5);
          for (let k = 0; h && SKIP.has(h.key) && k < 4; k++) { o.y = h.point.y - 0.01; h = lv.trace.ray(o, d, 5); }
          if (!h) continue;
          const yv = h.point.y, col = lv.groundHeight(x, z, yv, 0, 0.3), gap = yv - col;
          if (h.key === 'treeBark' && gap > 2.0) continue;
          if (gap > 0.25 && gap < 2.35 && !near(x, z, yv - 0.25, yv - 0.02)) info[i * nz + j] = [x, z, yv, gap, h.key];
        }
        for (let k = 0; k < nx * nz; k++) {
          if (!info[k] || seen[k]) continue;
          const st = [k], mem = []; seen[k] = 1;
          while (st.length) { const c = st.pop(); mem.push(info[c]); const i = Math.floor(c / nz), j = c % nz;
            for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const q = a * nz + b; if (info[q] && !seen[q]) { seen[q] = 1; st.push(q); } } }
          const keys = {}; for (const m of mem) keys[m[4]] = (keys[m[4]] || 0) + 1;
          out.push({ area: +(mem.length * S * S).toFixed(2), x: +(mem.reduce((s, m) => s + m[0], 0) / mem.length).toFixed(1), z: +(mem.reduce((s, m) => s + m[1], 0) / mem.length).toFixed(1),
            top: +Math.max(...mem.map((m) => m[2])).toFixed(2), gap: +Math.max(...mem.map((m) => m[3])).toFixed(2), key: Object.entries(keys).sort((a, b) => b[1] - a[1])[0][0] });
        }
      }
      return out.sort((a, b) => b.area - a.area);
    });
    const big = r.filter((c) => c.area >= 0.3);
    const fmtC = (c) => `${c.key} (${c.x}, ${c.z}) ${c.area} m² 위 ${c.top} m 틈 ${c.gap} m`;
    rec('(충1) 보이는 단단한 물체 안으로 몸이 들어가는 곳이 없다(0.3 m² 넘는 묶음 0개)', big.length === 0,
      `${big.length}개${big.length ? ': ' + big.slice(0, 40).map(fmtC).join('; ') : ''} / 0.3 m² 아래 작은 묶음 ${r.length - big.length}개${r.length > big.length ? '(가장 큰 것 ' + fmtC(r[big.length]) + ')' : ''}`);
    extraErrors.push(...g.errors); extraExternal.push(...g.external); await P.close();

    // (충2) 실제 움직임
    const run = async (setup, drive) => {
      const q = await openGame(L.context, 'test=1&clock=manual&seed=11&view=1'); const Q = q.page; await clickStart(Q);
      await Q.evaluate(() => window.__bc.step(10));
      const s0 = await Q.evaluate(setup);
      await Q.evaluate(() => window.__bc.step(20));
      const probe = () => Q.evaluate(() => {
        const G = window.__bc.game(), lv = G.level, p = G.player, o = G.camera.position.clone();
        o.set(p.pos.x, p.pos.y + 1.0, p.pos.z); const dn = lv.trace.ray(o, o.clone().set(0, -1, 0), 3);
        o.set(p.pos.x, p.pos.y + 0.6, p.pos.z); const up = lv.trace.ray(o, o.clone().set(0, 1, 0), 4);
        return { x: p.pos.x, y: p.pos.y, z: p.pos.z, head: p.pk ? G.camera.position.y + 0.38 : p.pos.y + 1.75 - p.crouch * 0.5, vis: dn ? dn.point.y : null, ceil: up ? up.point.y : null, ck: up ? up.key : null, pk: p.pk ? p.pk.plan.kind : null, cam: G.camera.position.y, cr: p.crouch };
      });
      const tr = []; const step = async (n) => { for (let i = 0; i < n; i++) { await Q.evaluate(() => window.__bc.step(1)); tr.push(await probe()); } };
      await drive(Q, step, s0);
      extraErrors.push(...q.errors); extraExternal.push(...q.external); await Q.close();
      return { s0, tr };
    };
    const notes = []; let ok2 = true;
    // ① 가장 높은 흙더미를 가운데로 걸어 넘는다(막는 것이 없는 방향을 고른다)
    {
      const res = await run(() => {
        const G = window.__bc.game(), lv = G.level, o = G.camera.position.clone(), dn = o.clone().set(0, -1, 0);
        const ms = (lv.looseLog || []).filter((m) => m.kind === 'mound').map((m) => { o.set(m.x, 3.4, m.z); const h = lv.trace.ray(o, dn, 5); return { ...m, top: h && h.key === 'gravel' ? h.point.y : 0 }; }).sort((a, b) => b.top - a.top);
        for (const m of ms) for (let k = 0; k < 16; k++) {
          const a = k / 16 * Math.PI * 2, ux = Math.cos(a), uz = Math.sin(a); let clear = true;
          for (let t = -3.5; t <= 3.5 && clear; t += 0.25) { const q = o.clone().set(m.x + ux * t, 0, m.z + uz * t); lv.collide(q, 0.3, 0, 1.75, 0.42); clear = Math.hypot(q.x - m.x - ux * t, q.z - m.z - uz * t) < 1e-3 && !lv.insideBuilding(q.x, q.z); }
          if (!clear) continue;
          const sx = m.x - ux * 3.5, sz = m.z - uz * 3.5; window.__bc.place(sx, sz, Math.atan2(-ux, -uz), 0);
          return { m: [+m.x.toFixed(2), +m.z.toFixed(2), +m.top.toFixed(2)], dir: [ux, uz] };
        }
        return null;
      }, async (Q, step) => { await Q.keyboard.down('KeyW'); await step(170); await Q.keyboard.up('KeyW'); await step(10); });
      if (!res.s0) { ok2 = false; notes.push('① 걸어 넘을 흙더미가 없다'); }
      else {
        const sunk = Math.max(...res.tr.map((p) => (p.vis !== null ? p.vis - p.y : 0))), maxY = Math.max(...res.tr.map((p) => p.y));
        if (sunk > 0.12) ok2 = false;
        notes.push(`① 흙더미 (${res.s0.m[0]}, ${res.s0.m[1]}) 보이는 꼭대기 ${res.s0.m[2]} m: 발의 가장 높은 자리 ${maxY.toFixed(2)} m, 보이는 땅보다 가장 깊이 묻힌 것 ${sunk.toFixed(2)} m(0.12 이하)`);
      }
    }
    const worst = (tr) => tr.reduce((w, p) => { const v = p.ceil !== null && p.ceil > p.y + 0.6 ? p.head - p.ceil : -9; return v > w.v ? { v, p } : w; }, { v: -9, p: null });
    const headOver = (tr) => worst(tr).v, at = (tr) => { const w = worst(tr).p; return w ? ` [가장 넘은 때 발 (${w.x.toFixed(2)}, ${w.y.toFixed(2)}, ${w.z.toFixed(2)}) 머리 ${w.head.toFixed(2)} 위 ${w.ck} ${w.ceil.toFixed(2)}, 카메라 ${w.cam.toFixed(2)}, 웅크림 ${w.cr.toFixed(2)}${w.pk ? ', 파쿠르 ' + w.pk + ' 중' : ''}]` : ''; };
    // ② 차양 낮은 쪽(기둥 줄 안쪽 0.3 m) 밑에서 Space를 0.4초 눌러 뛴다. ②③은 몸을 땅에 놓는다(place는 가장 높은 디딜 곳이라 지붕 위에 놓는다)
    {
      const res = await run(() => { window.__bc.place(-15.85, -9.0, Math.PI / 2, 0); const p = window.__bc.game().player; p.pos.y = 0; p.groundY = 0; p.eyeSmooth = 0; return null; },
        async (Q, step) => { await Q.keyboard.down('Space'); await step(24); await Q.keyboard.up('Space'); await step(70); });
      const o = headOver(res.tr), top = Math.max(...res.tr.map((p) => p.y)); if (o > 0.03) ok2 = false;
      notes.push(`② 차양 밑에서 뛰기: 발이 오른 높이 ${top.toFixed(2)} m, 머리가 지붕 아랫면을 넘은 것 ${o > -9 ? o.toFixed(2) : '지붕 없음'} m(0.03 이하)${at(res.tr)}`);
    }
    // ③ 차양 밑 드럼통(0.9 m)을 Space 두 번으로 넘거나 오르고, 그 위(또는 너머)에서 뛴다
    {
      const res = await run(() => { window.__bc.place(-15.2, -9.65, Math.PI, 0); const p = window.__bc.game().player; p.pos.y = 0; p.groundY = 0; p.eyeSmooth = 0; return null; },
        async (Q, step) => {
          await Q.keyboard.down('KeyW'); await step(14); await Q.keyboard.press('Space'); await step(8); await Q.keyboard.press('Space'); await step(90); await Q.keyboard.up('KeyW'); await step(20);
          await Q.keyboard.down('Space'); await step(24); await Q.keyboard.up('Space'); await step(70);
        });
      const o = headOver(res.tr), kind = res.tr.map((p) => p.pk).find((k) => k) || '하지 않음', top = Math.max(...res.tr.map((p) => p.y)); if (o > 0.03) ok2 = false;
      notes.push(`③ 드럼통 파쿠르(${kind})와 뛰기: 발이 오른 높이 ${top.toFixed(2)} m, 머리가 지붕 아랫면을 넘은 것 ${o > -9 ? o.toFixed(2) : '지붕 없음'} m(0.03 이하)${at(res.tr)}`);
    }
    rec('(충2) 흙더미를 걸어 넘으면 발이 그 위로 오르고, 차양 밑에서 뛰거나 드럼통에 올라도 머리가 지붕을 뚫지 않는다', ok2, notes.join(' / '));
  }
  if (process.env.CHECK_ONLY === 'volume') { await volumeChecks(); return; }
  if (process.env.CHECK_ONLY === 'guard') { await guardChecks(); return; }
  if (process.env.CHECK_ONLY === 'seams') { await seamChecks(); return; }
  if (process.env.CHECK_ONLY === 'load') { await loadChecks(); return; }
  if (process.env.CHECK_ONLY === 'ai') { await aiChecks(); return; }
  if (process.env.CHECK_ONLY === 'solid') { await solidChecks(); return; }
  if (process.env.CHECK_ONLY === 'difficulty') { await difficultyChecks(); return; }
  if (process.env.CHECK_ONLY === 'feedback') { await feedbackChecks(); return; }
  if (process.env.CHECK_ONLY === 'contact') { await contactChecks(); return; }
  if (process.env.CHECK_ONLY === 'layout') { await layoutChecks(); return; }
  if (process.env.CHECK_ONLY === 'approach') { await approachChecks(); return; }
  if (process.env.CHECK_ONLY === 'arms') { await armChecks(); return; }
  if (process.env.CHECK_ONLY === 'grip') { await gripChecks(); return; }
  if (process.env.CHECK_ONLY === 'handview') { await handViewChecks(); return; }
  // (자1) 팔뚝이 총을 따라 앞으로 뻗는다(파지법 묶음, 2026-11-29. 외부 플레이어 피드백 '총기 파지법이 아직도 어색하고 이상하다', 사용자가 '손과 팔의 자세'로 좁힘).
  //  그린 팔뚝(팔꿈치 → 손목, __bc.vmArms().drawn)과 총구 방향(__bc.vmBore())이 이루는 각을 잰다. 실제 사람은 받침손을 핸드가드에 두면 팔뚝이 총을 따라
  //  앞 안쪽으로 뻗고(엄지 걸침 쥐기는 팔꿈치가 아래 또는 비스듬히 바깥 아래, docs/grip-research.md), 권총을 두 손으로 들면 두 팔뚝이 앞으로 모인다.
  //  고치기 전에는 받침팔 팔뚝이 총과 거의 직각(77~90°)으로, 화면 아래 몸 앞의 가상 어깨에서 나와 총 밑을 가로질렀다.
  //  기준: 소총 받침팔(왼팔)은 낮춤·쏘기·조준 모두 55° 이하, 권총 두 팔은 쏘기·조준에서 45° 이하. 소총 쥐는 팔(오른팔)은 손잡이 밑에서 올라오므로 재기만 한다.
  //  고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md). CHECK_ONLY=posture 이면 이 검사만 돈다
  async function postureChecks() {
    const CASES = [['소총 낮춤', 'rifle', 0, false], ['소총 쏘기', 'rifle', 1, false], ['소총 조준', 'rifle', 1, true], ['권총 쏘기', 'pistol', 1, false], ['권총 조준', 'pistol', 1, true]];
    const ang = (e, w, b) => { const f = [w[0] - e[0], w[1] - e[1], w[2] - e[2]], n = Math.hypot(...f) * Math.hypot(...b); return Math.acos(Math.max(-1, Math.min(1, (f[0] * b[0] + f[1] * b[1] + f[2] * b[2]) / n))) * 180 / Math.PI; };
    const rows = [], bad = [];
    for (const [name, wpn, alert, ads] of CASES) {
      for (const view of [0, 7]) {
        const g = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}`); const P = g.page; await clickStart(P);
        const step = (k) => P.evaluate((n) => window.__bc.step(n), k);
        if (wpn === 'pistol') { await P.keyboard.down('Digit2'); await step(2); await P.keyboard.up('Digit2'); }
        await P.evaluate((a) => window.__bc.vmTune(a), { alert, carry: 0 });
        if (ads) await P.mouse.down({ button: 'right' });
        await step(156);
        const [A, B] = await P.evaluate(() => [window.__bc.vmArms(), window.__bc.vmBore ? window.__bc.vmBore() : null]);
        if (ads) await P.mouse.up({ button: 'right' });
        extraErrors.push(...g.errors); extraExternal.push(...g.external); await P.close();
        if (!A || !B) { bad.push(`${name} 시점${view} 측정 못 함`); continue; }
        const aL = ang(A.L.drawn.e, A.L.drawn.w, B), aR = ang(A.R.drawn.e, A.R.drawn.w, B);
        const lim = wpn === 'rifle' ? 55 : 45;
        rows.push(`${name}(시점${view}) 왼팔 ${aL.toFixed(0)}° 오른팔 ${aR.toFixed(0)}°`);
        if (aL > lim) bad.push(`${name} 시점${view} 왼팔 ${aL.toFixed(0)}°`);
        if (wpn === 'pistol' && aR > lim) bad.push(`${name} 시점${view} 오른팔 ${aR.toFixed(0)}°`);
      }
    }
    rec('(자1) 팔뚝이 총을 따라 앞으로 뻗는다(팔뚝과 총구 방향의 각: 소총 받침팔 55° 이하, 권총 두 팔 45° 이하)', !bad.length, rows.join(', ') + (bad.length ? ` / 넘음: ${bad.join('; ')}` : ''));
  }
  if (process.env.CHECK_ONLY === 'posture') { await postureChecks(); return; }
  if (process.env.CHECK_ONLY === 'surf') { await surfChecks(); return; }
  if (process.env.CHECK_ONLY === 'optic') { await opticChecks(); return; }
  if (process.env.CHECK_ONLY === 'sleeve') { await sleeveChecks(); return; }
  if (process.env.CHECK_ONLY === 'bot') { await botMotionChecks(); return; }
  if (process.env.CHECK_ONLY === 'motion') { await motionChecks(); return; }

  if (process.env.CHECK_ONLY !== 'surface') {
    const g = await openGame(L.context, 'test=1&clock=manual&seed=11&view=13');
    const P = g.page;
    await clickStart(P);
    const step = (n = 1) => P.evaluate((k) => window.__bc.step(k), n);
    const st = () => P.evaluate(() => window.__bc.state().player);
    const place = (x, z, yaw) => P.evaluate(([x, z, yaw]) => window.__bc.place(x, z, yaw), [x, z, yaw]);
    const boxes = await P.evaluate(() => window.__bc.boxes());
    const overlaps = (p) => boxes.filter(b => p.x + 0.28 > b.min[0] && p.x - 0.28 < b.max[0] && p.z + 0.28 > b.min[2] && p.z - 0.28 < b.max[2] && p.y + 1.2 > b.min[1] && p.y + 0.43 < b.max[1]).length;   // 0.42 m 아래 턱은 게임에서도 막지 않는다(밟고 선다)
    // 트인 마당에서 Space를 holdFrames 프레임(60 Hz) 동안 누르고 최고 높이를 잰다
    const jumpPeak = async (holdFrames) => {
      await place(0, 21, 0); await step(40);
      const y0 = (await st()).y; let top = y0;
      await P.keyboard.down('Space');
      for (let i = 0; i < 100; i++) { if (i === holdFrames) await P.keyboard.up('Space'); await step(1); top = Math.max(top, (await st()).y); }
      await step(40);
      return top - y0;
    };
    const tap = await jumpPeak(3), hold = await jumpPeak(24);
    rec('누른 시간에 따른 점프 높이 (50 ms ↔ 400 ms)', tap <= hold * 0.65 && hold > 0.4, `50 ms ${tap.toFixed(2)} m, 400 ms ${hold.toFixed(2)} m (${(tap / Math.max(hold, 1e-3) * 100).toFixed(0)}%)`);
    // W를 누른 채 다가가며 Space를 taps번 누른다(누름 3프레임, 간격 8프레임). holdLong이면 한 번을 30프레임 동안 누른다
    //  after: 파쿠르가 끝나고 2프레임 뒤(내려선 자리)의 상태. W를 계속 누르고 있으니 끝난 자리에서 더 걸어간다(방벽 뒤 1.2 m에 0.35 m 높이 천 더미가 있다).
    //  넘은 자리를 보려면 이 순간을 본다(2026-11-15: 넘기가 느려져 2.5초 뒤의 자리가 천 더미 위가 되자 (a)가 실패했다. 걸어서 턱에 오른 것은 정상)
    const run = async (x, z, taps, holdLong = false) => {
      await place(x, z, 0); await step(30);
      await P.keyboard.down('KeyW');
      let was = false, endF = -1, after = null;
      for (let f = 0; f < 150; f++) {
        if (f === 4) await P.keyboard.down('Space');
        if (f === (holdLong ? 34 : 7)) await P.keyboard.up('Space');
        if (taps >= 2 && f === 12) await P.keyboard.down('Space');
        if (taps >= 2 && f === 15) await P.keyboard.up('Space');
        await step(1);
        if (endF < 0 || f === endF + 2) { const s = await st(); if (was && !s.parkour && endF < 0) endF = f; if (s.parkour) was = true; if (f === endF + 2) after = { ...s, hit: overlaps(s) }; }
      }
      await P.keyboard.up('KeyW');
      await step(40);
      const p = await st();
      return { ...p, hit: overlaps(p), after };
    };
    const fmt = (p) => `x ${p.x.toFixed(2)}, y ${p.y.toFixed(2)}, z ${p.z.toFixed(2)}, 겹친 상자 ${p.hit}`;
    const a = await run(9.0, 10.5, 2);
    const aa = a.after || a;
    rec('파쿠르 (a) 0.8 m 방벽 넘기', aa.z < 8.2 && Math.abs(aa.y) < 0.06 && aa.hit === 0 && a.hit === 0, `내려선 자리 ${fmt(aa)} / 더 걸은 뒤 ${fmt(a)}`);
    const b = await run(6.5, 4.2, 2);
    rec('파쿠르 (b) 0.7 m 하역장 오르기', b.z < 3.0 && Math.abs(b.y - 0.7) < 0.06 && b.hit === 0, fmt(b));
    const c = await run(2.2, 1.2, 2);
    rec('파쿠르 (c) 바깥에서 1.6 m 창문 넘어 실내로', c.z < -0.5 && Math.abs(c.y - 0.7) < 0.06 && c.hit === 0, fmt(c));
    const d1 = await run(9.0, 10.5, 1), d2 = await run(9.0, 10.5, 1, true);
    rec('파쿠르 (d) Space 한 번은 방벽을 넘지 않는다', d1.z > 9.4 && d2.z > 9.4 && d1.hit === 0 && d2.hit === 0, `짧게 ${fmt(d1)} / 길게 ${fmt(d2)}`);
    const e1 = await run(-4.6, 1.2, 2), e2 = await run(-10.5, 1.2, 2);
    rec('파쿠르 (e) 방범창과 합판으로 막은 창은 넘지 않는다', e1.z > 0 && e2.z > 0 && e1.y < 0.1 && e2.y < 0.1, `방범창 ${fmt(e1)} / 합판 ${fmt(e2)}`);
    // (f) 이동 키 없이 서서 Space 두 번으로 얇은 장애물을 넘을 때 튕겨 나가지 않는다(2026-11-15 사용자 지적. 고치기 전에 실패를 확인했다)
    //  시작부터 끝난 뒤 1초까지 수평 속도 최고 3.0 m/s 이하, 끝난 뒤 1초 동안 미끄러진 거리 0.08 m 이하,
    //  넘었으면 착지 지점(몸 중심)이 장애물의 먼 면에서 0.9 m 안, 카메라가 시작 때보다 max(0.35, 높이 − 0.77) m 넘게 솟지 않는다(올라서면 높이 + 0.35 m).
    //  넘을 수 없는 자리면 하지 않아도 된다(방벽은 넘어야 한다)
    const colTop = (x, z, foot) => { let t = foot; for (const b of boxes) if (x + 0.04 > b.min[0] && x - 0.04 < b.max[0] && z + 0.04 > b.min[2] && z - 0.04 < b.max[2] && b.min[1] <= t + 0.05 && b.max[1] > t) t = b.max[1]; return t; };
    const standVault = async (x, z, yaw, mustGo) => {
      const p0 = await place(x, z, yaw); await step(30);
      const s0 = await st(), fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      // 앞쪽 장애물의 가까운 면 d0, 꼭대기, 먼 면 d1(꼭대기 높이가 0.2 m 넘게 떨어지는 곳)
      let d0 = -1, top = 0, d1 = -1;
      for (let d = 0.2; d < 3.5; d += 0.02) {
        const t = colTop(s0.x + fx * d, s0.z + fz * d, s0.y);
        if (d0 < 0) { if (t > s0.y + 0.42) { d0 = d; top = t; } }
        else if (t < top - 0.2) { d1 = d; break; } else top = Math.max(top, t);
      }
      const tr = [];
      let started = -1, ended = -1, kind = null;
      const plant = { n: 0, dy: 0, on: 0, first: null };   // (h) 왼손이 윗면을 짚은 프레임 수, 윗면과의 높이 차 최대, 화면 안 프레임 수, 짚는 첫 프레임이 화면 안인지
      for (let f = 0; f < 200 && (ended < 0 || f < ended + 61); f++) {
        if (f === 4 || f === 12) await P.keyboard.down('Space');
        if (f === 7 || f === 15) await P.keyboard.up('Space');
        await step(1);
        const s = await st(); tr.push(s);
        if (s.parkour && started < 0) { started = f; kind = s.parkour; }
        if (s.handL && s.handL.planted) {
          const vis = Math.abs(s.handL.ndc[0]) <= 1 && Math.abs(s.handL.ndc[1]) <= 1 && s.handL.ndc[2] < 1;
          plant.n++; plant.dy = Math.max(plant.dy, Math.abs(s.handL.y - top)); if (vis) plant.on++; if (plant.first === null) plant.first = vis;
        }
        if (started >= 0 && ended < 0 && !s.parkour) ended = f;
      }
      let vmax = 0, rise = 0;
      for (let f = 1; f < tr.length; f++) vmax = Math.max(vmax, Math.hypot(tr[f].x - tr[f - 1].x, tr[f].z - tr[f - 1].z) * 60);
      for (const s of tr) rise = Math.max(rise, s.eye - s0.eye);
      const h = top - s0.y;
      const res = { kind, vmax, rise, h, d0, d1, ok: true, why: [], plant };
      if (started < 0) { res.ok = !mustGo; if (mustGo) res.why.push('넘지 않음'); return res; }
      if (ended < 0) { res.ok = false; res.why.push('끝나지 않음'); return res; }
      const e = tr[ended], e60 = tr[Math.min(tr.length - 1, ended + 60)];
      res.slide = Math.hypot(e60.x - e.x, e60.z - e.z);
      res.beyond = ((e.x - s0.x) * fx + (e.z - s0.z) * fz) - d1;
      const riseMax = kind === 'climb' ? h + 0.35 : Math.max(0.35, h - 0.77);
      if (vmax > 3.0) res.why.push(`수평 속도 ${vmax.toFixed(2)} m/s`);
      if (res.slide > 0.08) res.why.push(`미끄러짐 ${res.slide.toFixed(2)} m`);
      if (kind !== 'climb' && res.beyond > 0.9) res.why.push(`먼 면 뒤 ${res.beyond.toFixed(2)} m`);
      if (rise > riseMax) res.why.push(`카메라 상승 ${rise.toFixed(2)} m > ${riseMax.toFixed(2)}`);
      res.ok = res.why.length === 0;
      return res;
    };
    const fv = [['방벽', 9.0, 10.6, 0, true], ['실내 금속 통', 1.92, -15.4, -Math.PI / 2, false], ['창 아래 벽', 2.2, 0.9, 0, false]];
    const fres = [];
    for (const [name, x, z, yaw, must] of fv) fres.push([name, await standVault(x, z, yaw, must)]);
    rec('파쿠르 (f) 서서 넘을 때 튕겨 나가지 않는다', fres.every(([, r]) => r.ok),
      fres.map(([n, r]) => `${n} ${r.kind || '안 넘음'}${r.kind ? ` 최고 ${r.vmax.toFixed(2)} m/s, 상승 ${r.rise.toFixed(2)} m(높이 ${r.h.toFixed(2)}), 미끄러짐 ${(r.slide ?? 0).toFixed(2)} m${r.kind !== 'climb' && r.beyond != null ? `, 먼 면 뒤 ${r.beyond.toFixed(2)} m` : ''}` : ''}${r.why.length ? ' ✗ ' + r.why.join(', ') : ''}`).join(' / '));
    // (h) 넘거나 오를 때 왼손이 장애물 윗면을 짚는 것이 화면에 보인다(2026-11-15 사용자 요청 "넘어가는 모션"). 짚은 손바닥은 짚는 내내 윗면에서 5 cm 안이고,
    //  짚는 첫 프레임과 그 뒤 8프레임 이상(0.13초) 화면 안에 있다. 몸이 손 위를 지나가면 손은 가슴 카메라 아래로 빠진다(실제 카메라도 그렇다).
    //  처음에는 짚는 내내 화면 안을 요구했다가 이 때문에 어느 장애물에서도 통과할 수 없는 기준이라 이렇게 정했다
    {
      const done = fres.filter(([, r]) => r.kind);
      const ok = done.length > 0 && done.every(([, r]) => r.plant.n >= 6 && r.plant.dy <= 0.05 && r.plant.first === true && r.plant.on >= 8);
      rec('파쿠르 (h) 넘을 때 왼손이 윗면을 짚는다', ok, done.map(([n, r]) => `${n} ${r.kind}: 짚은 프레임 ${r.plant.n}(화면 안 ${r.plant.on}, 첫 프레임 ${r.plant.first ? '보임' : '안 보임'}), 윗면과 차이 최대 ${(r.plant.dy * 100).toFixed(1)} cm`).join(' / ') || '넘은 곳 없음');
    }
    // (g) 제자리에서 마우스로 1.5 rad/s로 돌 때 총이 화면 위를 크게 미끄러지지 않는다(2026-11-15 사용자 지적)
    //  총구와 권총손잡이(오른손) 두 점의 가로 위치를 본다. 가까운 쪽(손잡이)은 옆으로 밀리면 화면에서 더 크게 움직인다
    //  숨과 떠도는 자세도 총을 천천히 옮긴다. 그래서 같은 시드로 새로 연 두 페이지에서 똑같이 진행하되 한쪽만 마우스를 움직이고,
    //  두 기록의 차이(돌기만의 몫)를 잰다. 돌 때 화면 폭의 6%(투영 좌표 0.12) 안, 멈춘 뒤 반대로 넘치는 폭 2%(0.04) 이하
    {
      const run = async (turn) => {
        const q = await openGame(L.context, 'test=1&clock=manual&seed=11&view=13');
        const Q = q.page; await clickStart(Q);
        const mouse = makeMouse(Q, W, H); await mouse.center();
        await Q.evaluate(([x, z, yaw]) => window.__bc.place(x, z, yaw), [3.2, -0.8, 1.07]);
        await Q.evaluate(() => window.__bc.step(90));
        const out = [];
        for (let f = 0; f < 100; f++) {
          if (turn) { if (f < 20) await mouse.move(12, 0); else if (f < 40) await mouse.move(-12, 0); }
          await Q.evaluate(() => window.__bc.step(1));
          const p = await Q.evaluate(() => window.__bc.state().player);
          out.push([p.gunNdc[0], p.gripNdc[0]]);
        }
        extraErrors.push(...q.errors); extraExternal.push(...q.external);
        await Q.close();
        return out;
      };
      const still = await run(false), turned = await run(true);
      let dev = 0, over = 0;
      for (let f = 0; f < 100; f++) {
        const gx = turned[f][0] - still[f][0], hx = turned[f][1] - still[f][1];
        if (f < 40) dev = Math.max(dev, Math.abs(gx), Math.abs(hx)); else over = Math.max(over, gx, hx);   // 마지막은 왼쪽으로 돌았다: 멈춘 뒤 오른쪽(+)으로 넘치는 폭
      }
      rec('좌우로 돌 때 총이 화면을 크게 미끄러지지 않는다 (1.5 rad/s)', dev <= 0.12 && over <= 0.04, `총구·손잡이 가로 이동 최대 ${(dev * 50).toFixed(1)}% (화면 폭 대비), 멈춘 뒤 넘침 ${(over * 50).toFixed(1)}%`);
    }
    // (i) 자세에 따라 총이 놓이는 자리가 달라진다(뷰모델 구도 세션, 2026-11-15. 15~29라운드 critic의 '모든 장면에서 같은 자리, 같은 각도')
    //  그냥 서 있을 때(낮춰 든 자세), 방아쇠를 당겨 첫 발이 나간 순간(쏘는 자세), 재장전 중(다루는 자세)의 손잡이와 총구 화면 위치를 잰다.
    //  세 자세가 서로 화면 크기의 8%(투영 좌표 0.16) 넘게 다르다(손잡이와 총구 중 큰 쪽. 재장전은 오른손이 손잡이를 쥔 채 총을 돌리므로 총구가 크게 움직인다).
    //  첫 발은 당긴 뒤 0.1~0.35초에 나간다(낮춰 든 총을 드는 시간). 마지막으로 쏜 뒤 6초가 지나면 다시 낮춰 든다(경계 0.05 이하)
    //  봇이 보이지 않는 복도(view 2)에서 잰다. 처음에는 홀(view 3)이었는데 멀리 봇이 보여, 봇을 보면 총을 드는 (j)를 넣으면서 옮겼다
    {
      const q = await openGame(L.context, 'test=1&clock=manual&seed=11&view=2');
      const Q = q.page; await clickStart(Q);
      const mouse = makeMouse(Q, W, H); await mouse.center();
      const st = () => Q.evaluate(() => window.__bc.state().player);
      const stepQ = (k) => Q.evaluate((m) => window.__bc.step(m), k);
      await stepQ(156);
      const idle = await st();
      const b0 = (await stepQ(0)).shotsFired;
      await mouse.down('left');
      let n = 0; for (; n < 40; n++) { const s2 = await stepQ(1); if (s2.shotsFired > b0) break; }
      const fire = await st();
      await mouse.up('left');
      await stepQ(360);
      const back = await st();
      await Q.keyboard.down('KeyR'); await stepQ(2); await Q.keyboard.up('KeyR'); await stepQ(73);
      const rel = await st();
      extraErrors.push(...q.errors); extraExternal.push(...q.external);
      await Q.close();
      const d = (a, b) => Math.max(Math.hypot(a.gripNdc[0] - b.gripNdc[0], a.gripNdc[1] - b.gripNdc[1]), Math.hypot(a.gunNdc[0] - b.gunNdc[0], a.gunNdc[1] - b.gunNdc[1]));
      const dIF = d(idle, fire), dIR = d(idle, rel), dFR = d(fire, rel), t = (n + 1) / 60;
      const ok = dIF > 0.16 && dIR > 0.16 && dFR > 0.16 && t >= 0.1 && t <= 0.35 && back.alert !== undefined && back.alert <= 0.05;
      rec('(i) 자세에 따라 총이 놓이는 자리가 달라진다', ok, `서 있기↔쏘기 ${(dIF * 50).toFixed(1)}%, 서 있기↔재장전 ${(dIR * 50).toFixed(1)}%, 쏘기↔재장전 ${(dFR * 50).toFixed(1)}% (화면 크기 대비, 기준 8%), 첫 발 ${(t * 1000).toFixed(0)} ms 뒤(100~350), 6초 뒤 경계 ${back.alert === undefined ? '없음' : back.alert.toFixed(2)}`);
    }
    // (j) 앞에 봇이 보이면 총을 든다(뷰모델 구도 세션, 2026-11-15). 사람은 위협을 보면 총을 든다.
    //  방 안 3.7 m 앞에 봇이 서 있는 장면(view 7, 봇은 아직 플레이어를 모른다)에서 아무것도 누르지 않고 2초가 지나면 경계 0.85 이상.
    //  봇이 보이지 않는 복도(view 2)에서는 같은 시간 뒤 경계 0.05 이하(봇이 없으면 들지 않는다)
    {
      const alertAfter = async (view) => {
        const q = await openGame(L.context, `test=1&clock=manual&seed=11&view=${view}`);
        const Q = q.page; await clickStart(Q);
        await Q.evaluate(() => window.__bc.step(120));
        const a = await Q.evaluate(() => window.__bc.state().player.alert);
        extraErrors.push(...q.errors); extraExternal.push(...q.external);
        await Q.close();
        return a;
      };
      const seen = await alertAfter(7), none = await alertAfter(2);
      rec('(j) 앞에 봇이 보이면 총을 든다', seen !== undefined && seen >= 0.85 && none !== undefined && none <= 0.05, `봇이 보이는 방 경계 ${seen === undefined ? '없음' : seen.toFixed(2)}(0.85 이상), 봇이 없는 복도 ${none === undefined ? '없음' : none.toFixed(2)}(0.05 이하), 2초 뒤`);
    }
    extraErrors.push(...g.errors); extraExternal.push(...g.external);
    await P.close();
  }
  // (k) 밝은 곳에서 총과 장갑이 장면의 빛을 받는다(총과 장갑 표면 세션, 2026-11-15. 12라운드부터 A/B 41까지 되풀이된 '빛 속에서도 새까만 총과 장갑')
  //  시점 다섯 곳(마당 0, 문간 6, 홀 3, 사무실 4, 복도 2)에서 1.5초 뒤 __bc.vmLight()로 총·손·소매 화소의 실효 반사율을 잰다.
  //  실효 반사율은 같은 자리를 흰 종이(반사율 1, 정반사 없음)로 그렸을 때 대비 카메라로 돌아온 빛의 비율이라, 조명과 노출이 아니라 재질만 본다.
  //  ① 모든 시점에서 중앙값 5% 이상(실제 검은 폴리머·아노다이징·짙은 장갑 천의 하한) ② 모든 시점에서 p90 50% 이하(형광등에 번들거려 하얗게 뜨지 않는다)
  //  ③ 마당에서 위를 향한 면의 p90 10% 이상(흐린 하늘이 윗면에 비친 띠). 고치기 전 빌드(fa7990a의 재질)에서 실패하는 것을 먼저 확인했다
  {
    const rows = [];
    for (const [v, name] of [[0, '마당'], [6, '문간'], [3, '홀'], [4, '사무실'], [2, '복도']]) {
      const q = await openGame(L.context, `test=1&clock=manual&seed=11&view=${v}`);
      const Q = q.page; await clickStart(Q);
      await Q.evaluate(() => window.__bc.step(90));
      const r = await Q.evaluate(() => (window.__bc.vmLight ? window.__bc.vmLight() : null));
      extraErrors.push(...q.errors); extraExternal.push(...q.external);
      await Q.close();
      rows.push({ name, r });
    }
    const pct = (x) => (x * 100).toFixed(1) + '%';
    const okRow = (o) => o.r && o.r.refl.all.n > 200 && o.r.refl.all.p50 >= 0.05 && o.r.refl.all.p90 <= 0.5;
    const yard = rows[0].r, sky = yard && yard.refl.up.n > 50 ? yard.refl.up.p90 : 0;
    rec('(k) 밝은 곳에서 총과 장갑이 장면의 빛을 받는다', rows.every(okRow) && sky >= 0.1,
      rows.map((o) => (o.r ? `${o.name} ${pct(o.r.refl.all.p50)}·p90 ${pct(o.r.refl.all.p90)}` : `${o.name} 잴 수 없음`)).join(', ') + ` (중앙값 5% 이상·p90 50% 이하), 마당 윗면 p90 ${pct(sky)}(10% 이상, 화소 ${yard ? yard.refl.up.n : 0})`);
  }
  // (l) 실내 면과 뷰모델이 실제 재료의 반사율을 지킨다(실내 세션 2026-11-15에 만들고, 측정 정비 2차 2026-11-17에 실효 반사율로 다시 썼다.
  //  A/B 43과 critic 31의 '형광등 아래 흰 석고 모형', '올리브색을 잃은 소매'. 원인은 둘레의 벽과 바닥이 실제의 절반쯤으로 어두웠던 것과 천의 거친 정반사였다)
  //  옛 (l)은 '뷰모델 밝기 ÷ 둘레 밝기'를 봐서 형광등까지의 거리가 다르면 재질이 맞아도 실패했다(가까운 바닥). 이제 빛을 지운 값만 본다.
  //  ① 레벨 실내 재질의 반사율(__bc.levelAlbedo(): 텍스처 평균 × 색, 선형 휘도)이 아래 실제 재료의 범위 안. level.js의 반사율 표와 따로 적어 둔다
  //  ② 시점 여섯 곳에서 뷰모델 재질의 확산 실효 반사율(정반사·결 반사·환경 반사·닳은 모서리와 장갑의 매끈한 판의 정반사를 끄고 흰 종이로 나눈 중앙값)이 재질 표(weapons.js)의 ±25% 안.
  //     장갑은 판마다(hands.js GLOVE_PANELS: 손등 천, 합성 가죽, 고무, 네오프렌, 벨크로 띠) 제 반사율과 견준다(2026-11-27, 사용자 결정 '(가) 판별 표 값').
  //     판은 정점의 판 번호(aPanel)로 고르고, 소매에 덮인 판도 재도록 장갑만 그린다(solo. 실효 반사율은 같은 빛의 흰 종이로 나눈 값이라 다른 부품을 숨겨도 재질의 응답은 같다).
  //     그 전에는 장갑 값이 손등 천 하나뿐이라 보이는 판의 섞임을 쟀다. 소매가 손을 덮으면 0.78, 천 소매로 손이 드러나면 0.59였다.
  //     매끈한 판의 정반사(materials.js BC_GLOSSON)는 specularIntensity를 보지 않아 spec: 0으로 꺼지지 않으므로 gloss: 0으로 끈다
  //  ③ 천(소매, 장갑의 손등 천·네오프렌·벨크로 띠)의 전체 실효 반사율이 표의 1.3배 이하(천에는 정반사가 없고 결 반사만 있다. 총과 장갑의 매끈한 판(합성 가죽, 고무)은
  //     정반사에 맺히는 등과 창 때문에 표와 비교하지 않고, 위쪽은 (k)가 본다)
  //  ④ 소매 채도가 확산만 그린 같은 소매의 0.8배 이상. 고치기 전 빌드(51268bb = ca642c4의 게임 + 측정 API)에서 ①과 ③이 실패하는 것을 먼저 확인했다
  {
    const RANGE = { // 실제 재료의 확산 반사율(선형)
      plaster: [0.40, 0.55], concrete: [0.25, 0.35], linoleum: [0.30, 0.40],            // 낡은 칠 회벽, 먼지 앉은 실내 콘크리트 바닥, 비닐 바닥
      plywood: [0.20, 0.45], plywoodB: [0.20, 0.45], plywoodC: [0.20, 0.45],            // 소나무 합판(바랜 것은 더 어둡다)
      pallet: [0.20, 0.30], deskTop: [0.20, 0.40], doorPaint: [0.20, 0.30],             // 바랜 팔레트 나무, 나무결 상판, 칠한 문틀
      cardboard: [0.15, 0.40], cardboardB: [0.15, 0.40], cardboardC: [0.15, 0.40],      // 골판지(젖거나 때 묻은 것 0.15~0.25)
      block: [0.20, 0.40], ceiling: [0.45, 0.85],                                        // 콘크리트 블록, 때 탄 천장 타일
    };
    const TABLE = { polymer: 0.035, steel: 0.045, scopeBody: 0.030, tan: 0.070, sleeve: 0.045 };   // weapons.js 재질 표
    const GLOVE = { knit: 0.030, leather: 0.0186, rubber: 0.026, neoprene: 0.0258, strap: 0.0375 };   // 장갑의 판(hands.js GLOVE_PANELS의 사본)
    const MATS = Object.keys(TABLE), PANELS = Object.keys(GLOVE);
    for (const p of PANELS) TABLE['glove.' + p] = GLOVE[p];
    const GLOVE_FABRIC = ['knit', 'neoprene', 'strap'];   // 천 판(정반사 없음). 합성 가죽과 고무는 매끈한 판이라 ③에서 빠진다
    const ALL = Object.keys(TABLE), FABRIC = ['sleeve', ...GLOVE_FABRIC.map((p) => 'glove.' + p)];
    const sat = (c) => (c && c.every((x) => x > 0) ? 1 - Math.min(...c) / Math.max(...c) : 0);
    let albedo = null;
    const rows = [];
    for (const [v, name] of [[2, '복도'], [4, '사무실'], [6, '문간'], [7, '방 안의 봇'], [10, '가까운 바닥'], [0, '마당']]) {
      const q = await openGame(L.context, `test=1&clock=manual&seed=11&view=${v}`);
      const Q = q.page; await clickStart(Q);
      await Q.evaluate(() => window.__bc.step(90));
      const o = await Q.evaluate(([mats, panels, fabric]) => {
        const b = window.__bc; if (!b.vmLight || !b.vmMat) return null;
        const seen = (r) => r.refl.all.n >= 100;
        const meas = (t) => {
          for (const m of mats) { const r = b.vmLight({ only: m }); t[m] = seen(r) ? { p50: r.refl.all.p50, rgb: r.rgb } : null; }
        };
        // 장갑의 판. 판 고르기를 모르는 빌드는 장갑 전체를 돌려주므로 결과의 panel이 고른 판일 때만 받는다.
        //  ②(확산): 장갑만 그려(solo) 소매에 덮인 판까지 모두 잰다. 확산은 보는 각에 따라 바뀌지 않는다. 화면 해상도 그대로 잰다(scale 1):
        //     반으로 줄이면 고무 판(마디 보호대, 패드, 당김 고리)이 어느 시점에서도 100화소가 안 된다(최대 93, 2026-11-27)
        //  ③(전체): 게임에서 보이는 화소만 잰다(다른 재질과 같은 해상도와 문턱). 장갑만 그리면 소매와 총에 가려 있던 면이 스치는 각으로 드러나
        //     결 반사가 커진다(문간 시점에서 손등 천 1.38, 2026-11-27). 어느 시점에서도 보이지 않는 판은 ③에서 건너뛴다(그 판이 잴 수 있는지는 ②가 본다)
        const pan = (t, p, o) => { const r = b.vmLight({ only: 'glove', panel: p, ...o }); t['glove.' + p] = r.panel === p && seen(r) ? { p50: r.refl.all.p50, rgb: r.rgb } : null; };
        const full = {}, diff = {};
        meas(full);
        for (const p of fabric) pan(full, p, {});
        b.vmMat({ spec: 0, env: 0, sheen: 0, finish: 0, gloss: 0 });
        try { meas(diff); for (const p of panels) pan(diff, p, { solo: true, scale: 1 }); } finally { b.vmMat(null); }
        return { full, diff, albedo: b.levelAlbedo ? b.levelAlbedo() : null };
      }, [MATS, PANELS, GLOVE_FABRIC]);
      extraErrors.push(...q.errors); extraExternal.push(...q.external);
      await Q.close();
      if (o && !albedo) albedo = o.albedo;
      rows.push({ name, o });
    }
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const f2 = (x) => x.toFixed(2), pc = (x) => (x * 100).toFixed(1);
    // ① 레벨 반사율
    const lvBad = [], lvAll = [];
    for (const [k, [lo, hi]] of Object.entries(RANGE)) {
      const a = albedo && albedo[k] ? lum(albedo[k]) : null;
      lvAll.push(`${k} ${a == null ? '없음' : f2(a)}`);
      if (a == null || a < lo || a > hi) lvBad.push(`${k} ${a == null ? '없음' : f2(a)}(${lo}~${hi})`);
    }
    // ②③④ 뷰모델: 재질마다 시점별 비(측정 ÷ 표)의 최소·최대
    const span = {}, fab = {}, satBad = [];
    for (const m of ALL) { span[m] = []; fab[m] = []; }
    for (const r of rows) {
      if (!r.o) continue;
      for (const m of ALL) {
        if (r.o.diff[m]) span[m].push(r.o.diff[m].p50 / TABLE[m]);
        if (FABRIC.includes(m) && r.o.full[m]) fab[m].push(r.o.full[m].p50 / TABLE[m]);
      }
      const s = r.o.full.sleeve, s0 = r.o.diff.sleeve;
      if (s && s0 && sat(s.rgb) < 0.8 * sat(s0.rgb)) satBad.push(`${r.name} ${f2(sat(s.rgb))}/${f2(sat(s0.rgb))}`);
    }
    const diffBad = ALL.filter((m) => !span[m].length || Math.min(...span[m]) < 0.75 || Math.max(...span[m]) > 1.25);
    // 장갑의 판은 게임에서 보이는 시점이 없으면 건너뛴다(잴 수 있는지는 ②가 본다). 소매는 보여야 한다
    const fabBad = FABRIC.filter((m) => (fab[m].length ? Math.max(...fab[m]) > 1.3 : !m.startsWith('glove.')));
    const unseen = rows.filter((r) => !r.o).map((r) => r.name);
    const rng = (a) => (a.length ? `${f2(Math.min(...a))}~${f2(Math.max(...a))}` : '잴 수 없음');
    rec('(l) 실내 면과 뷰모델이 실제 재료의 반사율을 지킨다',
      !lvBad.length && !diffBad.length && !fabBad.length && !satBad.length && !unseen.length,
      `① 레벨 반사율 ${lvBad.length ? '범위 밖 ' + lvBad.join(', ') : '모두 범위 안'} [${lvAll.join(', ')}]` +
      ` / ② 뷰모델 확산 ÷ 재질 표 ${ALL.map((m) => `${m} ${rng(span[m])}`).join(', ')} (0.75~1.25)` +
      ` / ③ 천 전체 ÷ 재질 표 ${FABRIC.map((m) => `${m} ${fab[m].length ? '최대 ' + f2(Math.max(...fab[m])) : m.startsWith('glove.') ? '보이지 않음' : '잴 수 없음'}`).join(', ')} (1.3 이하, 장갑은 보이는 판만)` +
      ` / ④ 소매 채도 ${satBad.length ? '0.8배 미만 ' + satBad.join(', ') : '모든 시점 0.8배 이상'}` +
      (unseen.length ? ` / 잴 수 없는 시점 ${unseen.join(', ')}` : ''));
  }
  if (!process.env.CHECK_ONLY) { await motionChecks(); await armChecks(); await gripChecks(); await handViewChecks(); await postureChecks(); await surfChecks(); await opticChecks(); await sleeveChecks(); await botMotionChecks(); await aiChecks(); await layoutChecks(); await contactChecks(); await approachChecks(); await feedbackChecks(); await difficultyChecks(); await qualityChecks(); await controlsChecks(); await rangeChecks(); await slowChecks(); await releaseChecks(); await soundChecks(); await guardChecks(); await seamChecks(); await wearChecks(); await volumeChecks(); await solidChecks(); await loadChecks(); }
  if (process.env.CHECK_ONLY === 'move' || process.env.CHECK_ONLY === 'surface') return;

  const { page, errors, external } = await openGame(L.context, 'test=1&seed=7');
  rec('로딩 완료', true);

  // (m) 로딩이 끝나면 장면의 정점 버퍼가 모두 GPU에 올라가 있다(실내 세션, 2026-11-16). 컬링을 끄고 장면 전체를 한 번 더 그려도
  //  새로 올라가는 지오메트리가 없어야 한다. 아니면 주 카메라가 아직 보지 않은 물체를 반사 프로브가 처음 그리는 프레임에 업로드가 몰려
  //  한 프레임이 45~57 ms 걸렸다(창문을 넘는 자리의 +Z 면). 고치기 전 빌드에서 실패하는 것을 먼저 확인했다
  {
    const r = await page.evaluate(() => window.__bc.geoCheck());
    rec('(m) 로딩이 끝나면 장면의 정점 버퍼가 모두 올라가 있다', r.after === r.before, `컬링 없이 다시 그린 뒤 GPU 지오메트리 ${r.before} → ${r.after}`);
  }

  // (q) 탄은 보이는 형상에서 멈추고 보이는 빈틈은 지나간다(2026-11-18, 사용자 요청). 탄은 레벨의 충돌 상자로 쏘는데,
  //  상자는 보이는 형상과 따로 손으로 둔 것이라 선반·의자·돌린 상자에서는 빈틈에서 탄이 멈추고(막힘), 팔레트 더미·드럼통·방벽·나무 줄기에서는
  //  보이는 물체를 탄이 지나갔다(뚫림). 교전이 벌어지는 8자리의 가슴 높이에서 네 방향으로, 레벨의 보이는 형상(잎, 낙엽, 철망, 비닐, 웅덩이,
  //  얼룩, 종이, 전선은 빼고)을 핀홀 카메라로 그린 거리와 탄의 길(level.bulletRay)이 처음 닿는 거리를 화소마다 견준다(__bc.bulletMatch).
  //  어긋남은 0.1 m + 거리의 1.5%보다 큰 차이다. 뚫림과 막힘이 각각 닿은 광선의 1% 이하여야 한다. 고치기 전 빌드에서 실패하는 것을 먼저 확인했다
  {
    const SPOTS = [[0, 16], [-12, 12], [16, 6], [-7.5, -0.9], [0.5, -2.4], [8, -2.6], [-6, -5.8], [2, -8]];
    const SKIP = ['weeds', 'sheet', 'chain', 'tube', 'puddle', 'stain', 'paper', 'cable', '?treeCards', '?treeLitter'];
    const r = await page.evaluate(({ SPOTS, SKIP }) => {
      const tot = { solid: 0, pass: 0, block: 0, pk: {}, bk: {} };
      for (const [x, z] of SPOTS) for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const m = window.__bc.bulletMatch({ x, y: 1.35, z, yaw, w: 120, h: 68, skip: SKIP });
        tot.solid += m.solid; tot.pass += m.passN; tot.block += m.blockN;
        for (const k in m.pass) tot.pk[k] = (tot.pk[k] || 0) + m.pass[k];
        for (const k in m.block) tot.bk[k] = (tot.bk[k] || 0) + m.block[k];
      }
      return tot;
    }, { SPOTS, SKIP });
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v}`).join(', ') || '없음';
    const pp = r.pass / Math.max(1, r.solid), bp = r.block / Math.max(1, r.solid);
    rec('(q) 탄은 보이는 형상에서 멈추고 보이는 빈틈은 지나간다', pp <= 0.01 && bp <= 0.01,
      `닿은 광선 ${r.solid}, 뚫림 ${(pp * 100).toFixed(2)}% [${top(r.pk)}], 막힘 ${(bp * 100).toFixed(2)}% [${top(r.bk)}] (각각 1% 이하)`);
  }
  if (process.env.CHECK_ONLY === 'bullet') return;   // (q)만 빠르게 돌려 보는 용도

  // 빛 굽기: 조도 볼륨이 구워졌고, 가려진 곳과 트인 곳이 실제로 다른 값을 갖는지 몇 점에서 읽어 본다.
  // 형상을 고치다가 빛을 가리는 메시 목록이나 격자가 어긋나면 여기서 걸린다.
  {
    const r = await page.evaluate(() => {
      const b = window.__bc.bake(), L = (x, y, z) => window.__bc.light(x, y, z);
      if (!b || !b.ok) return { ok: false, why: b ? b.error : '굽기 결과 없음' };
      return { ok: true, ms: b.ms, underDesk: L(-1.4, 0.9, -1.6), overDesk: L(-1.4, 1.7, -1.6), yard: L(0, 0.3, 12), canopy: L(-14, 0.3, -10.5), room: L(2, 0.9, -0.8) };
    });
    let ok = r.ok, detail = r.ok ? '' : String(r.why).slice(0, 200);
    if (r.ok) {
      const up = (p) => p.amb[3] + p.amb[1];   // 위를 향한 면이 받는 조도
      ok = r.underDesk.vis[1] < 0.2 && r.overDesk.vis[1] > 0.8 && r.yard.sky > 0.6 && r.canopy.sky < 0.3 && r.room.sky < 0.15 && up(r.yard) > 3 * up(r.room);
      detail = `형광등 가시도 책상 밑 ${r.underDesk.vis[1].toFixed(2)} / 책상 위 ${r.overDesk.vis[1].toFixed(2)}, 하늘 가시도 마당 ${r.yard.sky.toFixed(2)} / 차양 밑 ${r.canopy.sky.toFixed(2)} / 사무실 ${r.room.sky.toFixed(2)}, 바닥 조도 마당 ${up(r.yard).toFixed(1)} / 사무실 ${up(r.room).toFixed(1)}`;
    }
    rec('빛 굽기 (가려진 곳과 트인 곳이 구분된다)', ok, detail);
  }

  await clickStart(page);
  rec('시작 화면 → 플레이', true);

  // 2-0. 출발 지점에 선 채로 먼저 확인한다(이동한 뒤에는 회마다 서는 자리가 달라, 낮은 물체 옆이나 벽 앞에 설 수 있다.
  //      벽 앞에서는 총을 내리므로 조준경이 켜지지 않는 것이 맞는 동작이다)
  //      2-2 점프: Space(event.code)로 뛰어 0.3 m 넘게 떴다가 같은 높이로 내려온다. 누른 시간에 따라 높이가 달라지므로(1-1) 끝까지 누른 점프(0.25초)로 본다.
  //          80 ms만 누르던 때는 실제 시간이라 프레임에 따라 0.28~0.34 m가 나와 문턱(0.3 m)에 걸쳤다
  //      2-3 소총 조준경: 우클릭으로 들여다보면 카메라가 사출동공(반지름 4 mm) 안에 들어오고 조준경 시점이 매 프레임 그려진다. 놓으면 멈춘다
  {
    const st = () => page.evaluate(() => window.__bc.state().player);
    const peak = async (ms, pick) => { let best = -1e9; const t = Date.now(); while (Date.now() - t < ms) { best = Math.max(best, pick(await st())); await sleep(30); } return best; };
    const y0 = (await st()).y;
    await page.keyboard.down('Space'); await sleep(250); await page.keyboard.up('Space');
    const top = await peak(900, (p) => p.y);
    await sleep(400);
    const end = await st();
    const rise = top - y0;
    rec('Space로 점프하고 착지', rise > 0.3 && Math.abs(end.y - y0) < 0.05 && end.onGround, `최고 ${rise.toFixed(2)} m, 착지 후 높이 차 ${(end.y - y0).toFixed(2)} m`);

    // 소총 조준경
    const sc = () => page.evaluate(() => window.__bc.scope());
    await page.mouse.down({ button: 'right' }); await sleep(900);
    const a = await sc(); await sleep(500); const b = await sc();
    await page.mouse.up({ button: 'right' }); await sleep(700);
    const c = await sc(); await sleep(300); const d = await sc();
    const ok = a.weapon === 'rifle' && a.on && b.on && b.frames - a.frames >= 10 && b.pupilOffset < 0.004 && !c.on && d.frames === c.frames;
    rec('소총 조준경 (우클릭하면 조준경 시점을 그리고 놓으면 멈춘다)', ok, `조준 중 0.5초 동안 ${b.frames - a.frames}번 그림, 사출동공과 카메라의 어긋남 ${(b.pupilOffset * 1000).toFixed(1)} mm, 그리기 호출 ${b.calls}, 놓은 뒤 ${c.on ? '계속 그림' : '멈춤'}`);
  }

  // 2. 한글 입력 상태를 흉내 낸 키 이벤트로 이동 (key='ㅈ', code='KeyW')
  {
    const cdp = await page.context().newCDPSession(page);
    const before = (await page.evaluate(() => window.__bc.state())).player;
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ㅈ', code: 'KeyW', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 });
    for (let i = 0; i < 8; i++) { await sleep(100); await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ㅈ', code: 'KeyW', windowsVirtualKeyCode: 87, autoRepeat: true }); }
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ㅈ', code: 'KeyW', windowsVirtualKeyCode: 87 });
    await sleep(200);
    const after = (await page.evaluate(() => window.__bc.state())).player;
    const moved = Math.hypot(after.x - before.x, after.z - before.z);
    rec('한글 입력 상태 키(ㅈ / KeyW)로 이동', moved > 0.4, `${moved.toFixed(2)} m 이동`);
  }

  // 2-1. 걷기와 달리기: 우클릭 조준을 한 번 한 뒤에도 Shift+W가 걷기보다 확실히 빠르다.
  // 조준 값이 0으로 완전히 돌아오지 않아 달리기가 1분 넘게 막히던 버그를 잡는다(2026-11-14)
  {
    const st = () => page.evaluate(() => window.__bc.state().player);
    const peak = async (ms, pick) => { let best = -1e9; const t = Date.now(); while (Date.now() - t < ms) { best = Math.max(best, pick(await st())); await sleep(30); } return best; };
    await page.mouse.down({ button: 'right' }); await sleep(500); await page.mouse.up({ button: 'right' }); await sleep(600);
    const p0 = await st();
    await page.keyboard.down('KeyW'); await sleep(500);
    const walk = await peak(500, (p) => p.speed);
    await page.keyboard.down('ShiftLeft'); await sleep(500);
    const run = await peak(500, (p) => p.speed);
    const runSprint = (await st()).sprinting;
    await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW'); await sleep(700);
    rec('걷기와 달리기 구분 (조준을 한 번 한 뒤 Shift+W)', run > walk * 1.6, `걷기 ${walk.toFixed(2)} m/s, 달리기 ${run.toFixed(2)} m/s (${(run / Math.max(walk, 0.01)).toFixed(2)}배), 출발 x ${p0.x.toFixed(2)} z ${p0.z.toFixed(2)} 방향 ${(p0.yaw ?? 0).toFixed(2)}, 달리기 중 sprinting ${runSprint}`);
  }

  // 3. 자동 플레이: 시작 → 교전 → 전원 제압 → 판 종료
  const mouse = makeMouse(page, W, H);
  await mouse.center();
  const pilot = makeAutoPilot(page, mouse);
  const t0 = Date.now();
  const LIMIT = 9 * 60 * 1000;
  let s, lastLog = 0, deaths = 0, lastPhase = 'playing';
  while (Date.now() - t0 < LIMIT) {
    s = await pilot.step(Date.now() - t0);
    if (s.phase === 'dead' && lastPhase !== 'dead') deaths++;
    lastPhase = s.phase;
    if (s.phase === 'won') break;
    if (Date.now() - lastLog > 15000) {
      lastLog = Date.now();
      // 남은 봇의 자리와 상태, 플레이어 자리도 적는다. 마지막 봇을 몇 분 못 찾은 판(2026-12-04, 432초)을 기록이 없어 다시 돌려도 가르지 못했다
      console.log(`  … ${((Date.now() - t0) / 1000).toFixed(0)}s 제압 ${s.kills}/${s.bots.length} 발사 ${s.stats.shotsFired} 명중 ${s.stats.hits} 피격 ${s.stats.playerHits} 사망 ${s.stats.deaths} 플레이어 ${s.player.x.toFixed(1)},${s.player.z.toFixed(1)} 남은 봇 ${JSON.stringify(s.bots.filter((b) => b.alive).map((b) => [+b.x.toFixed(1), +b.z.toFixed(1), b.state]))}`);
    }
    await sleep(30);
  }
  await pilot.releaseAll();
  const engaged = s.stats.shotsFired > 0 && s.stats.hits > 0 && s.stats.botShots > 0;
  rec('교전 발생 (플레이어 명중, 봇 사격)', engaged, `플레이어 발사 ${s.stats.shotsFired}, 명중 ${s.stats.hits}, 봇 발사 ${s.stats.botShots}, 플레이어 피격 ${s.stats.playerHits}`);
  rec('봇 전원 제압 → 판 종료', s.phase === 'won', `${((Date.now() - t0) / 1000).toFixed(0)}초, 제압 ${s.kills}/${s.bots.length}, 사망 후 재시작 ${s.stats.deaths}회`);

  // 4. 재시작
  if (s.phase === 'won') {
    await page.waitForSelector('#btn-restart', { state: 'visible', timeout: 15000 });
    await page.click('#btn-restart');
    await page.waitForFunction(() => { const s = window.__bc.state(); return s.phase === 'playing' && s.kills === 0 && s.bots.every(b => b.alive); }, null, { timeout: 15000 }).then(() => rec('판 종료 후 재시작', true), () => rec('판 종료 후 재시작', false));
    await sleep(1500);
  } else rec('판 종료 후 재시작', false, '판이 끝나지 않아 확인 불가');

  errors.push(...extraErrors); external.push(...extraExternal);
  rec('콘솔 오류 없음', errors.length === 0, errors.slice(0, 5).join(' | '));
  rec('외부 네트워크 요청 없음', external.length === 0, external.slice(0, 5).join(' | '));
}

main().catch(e => rec('예외', false, String(e.stack || e).slice(0, 500))).finally(async () => {
  if (browser) await browser.close();
  const failed = results.filter(r => !r.ok);
  const slowest = results.slice().sort((a, b) => b.secs - a.secs).slice(0, 8);
  console.log(`\n걸린 시간 ${((Date.now() - T0) / 60000).toFixed(1)}분. 오래 걸린 검사: ${slowest.map((r) => `${r.name.slice(0, 18)} ${r.secs.toFixed(0)}초`).join(', ')}`);
  console.log(`결과: ${results.length - failed.length}/${results.length} 통과${skipped.length ? `, 건너뜀 ${skipped.length}` : ''}${failed.length ? ' — 실패: ' + failed.map(f => f.name).join(', ') : ''}`);
  process.exit(failed.length ? 1 : 0);
});
