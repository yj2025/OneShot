// 잿빛 훈련장 — 바디캠 스타일 1인칭 슈터
import { controlsHTML, CONTROLS } from './controls.js';
import { FrameStats, reportText, defaultQuality, isSoftwareRenderer, slowHint, copyText } from './report.js';
import THREE_LICENSE from '../node_modules/three/LICENSE?raw';
import { GpuTimer } from './gputime.js';
import * as THREE from 'three';
import { mulberry32 } from './rng.js';
import { DIFF } from './difficulty.js';
import { Squad } from './squad.js';
import { buildTextures } from './textures.js';
import { Level, FL } from './level.js';
import { FX } from './fx.js';
import { Viewmodel, BUTT, RIFLES, WEAPONS, reloadTimeline } from './weapons.js';
import { Range, LINE } from './range.js';
import { Player, GAIT } from './player.js';
import { Bot, angDiff } from './bots.js';
import { prepareBody } from './body.js';
import { AIAUDIT } from './aiaudit.js';
import { makeLayout, prepareLayout } from './layout.js';
import { Sound, MIX, reloadSounds } from './audio.js';
import { Post, OVERSCAN } from './post.js';
import { ScopeView } from './scope.js';
import { LocalProbe } from './localprobe.js';
import { OSD } from './osd.js';
import { bakeLight, skyGain, volUniforms, probeLight } from './lightbake.js';
import { bcMaterial, setBodyArms, setHandCaps, handUniforms, gloveDust, gloveSpec, markCoreMaterials, microOn, botK } from './materials.js';
import { GLOVE_PANELS } from './hands.js';

// 공개용 빌드(npm run release, 4단계 ④)는 주소의 매개변수를 읽지 않는다: 시험용 진입 경로(test, clock, view, tour, vp …)와 window.__bc가 열리지 않는다
const RELEASE = __RELEASE__;
const VERSION = __VERSION__;
const Q = new URLSearchParams(RELEASE ? '' : location.search);
const TEST = Q.get('test') === '1';
// 수동 시계(테스트 촬영 전용): 게임 시간이 __bc.step()으로만 흐른다. 같은 빌드가 매번 같은 화면을 내게 하려는 것이다.
const MANUAL = TEST && Q.get('clock') === 'manual';
const SEED = +(Q.get('seed') || 1);
const VIEW = Q.has('view') ? +Q.get('view') : null;
const TOUR = Q.get('tour') === '1';
// 살펴보기용 임의 시점(테스트 진입 경로 전용): ?vp=x,z,yaw,pitch
const VP = TEST && Q.get('vp') ? Q.get('vp').split(',').map(Number) : null;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const $ = (id) => document.getElementById(id);

// ---------------- 입력 (event.code 기준) ----------------
class Input {
  constructor(canvas) {
    this.down = new Set(); this.edge = new Set(); this.dx = 0; this.dy = 0; this.lmb = false; this.rmb = false; this.wheel = 0;
    this.lastX = null; this.lastY = null; this.virtual = null;
    addEventListener('keydown', (e) => {
      if (!e.code) return;
      if (['Space', 'Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) this.edge.add(e.code);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => { this.down.delete(e.code); });
    addEventListener('blur', () => { this.down.clear(); this.lmb = this.rmb = false; });
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas) { this.dx += e.movementX; this.dy += e.movementY; return; }
      if (!TEST) return;
      // 테스트 진입 경로: 포인터 잠금 없이 커서 이동량을 쓴다. Alt를 누른 이동은 커서 되돌리기라 무시.
      if (this.lastX !== null && !e.altKey) { this.dx += e.clientX - this.lastX; this.dy += e.clientY - this.lastY; }
      this.lastX = e.clientX; this.lastY = e.clientY;
    });
    addEventListener('mousedown', (e) => { if (e.target.closest && e.target.closest('.screen')) return; if (e.button === 0) this.lmb = true; if (e.button === 2) this.rmb = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.lmb = false; if (e.button === 2) this.rmb = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
  }
  key(c) { if (this.virtual && this.virtual.keys?.has(c)) return true; return this.down.has(c); }
  pressed(c) { return this.edge.has(c); }
  endFrame() { this.edge.clear(); this.dx = 0; this.dy = 0; this.wheel = 0; }
}

// ---------------- 설정 ----------------
// optic: 소총 조준기. 'scope'(4배 조준경) 또는 'iron'(조준경을 빼고 가늠자·가늠쇠). 주소의 optic=…이 저장한 값보다 앞선다
// vol: 전체 소리 크기 0~1(2026-11-29 외부 피드백, SPEC 설정 목록). 기본 1은 이전 소리와 같다
// fullscreen: 플레이 중 전체 화면과 키 잠금(2026-12-07, Ctrl+W 막기). 끄면 창 모드에서 하고, Ctrl+W에는 나가기 확인만 뜬다
const DEFAULTS = { sens: 1.0, shake: 1.0, blur: 1.0, quality: 'high', optic: 'scope', vol: 1.0, primary: 'carbine', fullscreen: true };
function loadSettings() {
  let s = { ...DEFAULTS };
  try { const j = JSON.parse(localStorage.getItem('bc-settings') || '{}'); s = { ...s, ...j }; } catch (e) {}
  if (Q.get('quality')) s.quality = Q.get('quality');
  if (Q.get('optic')) s.optic = Q.get('optic');
  s.optic = s.optic === 'iron' ? 'iron' : 'scope';
  s.vol = Number.isFinite(+s.vol) ? Math.min(1, Math.max(0, +s.vol)) : 1;
  s.fullscreen = s.fullscreen !== false;
  // 고른 주무기(무기 창). 시험 진입 경로는 저장된 값을 읽지 않는다(한 브라우저에서 도는 검사끼리 고른 총이 넘어가지 않게). ?primary=akm으로 고른다
  s.primary = TEST ? (RIFLES[Q.get('primary')] ? Q.get('primary') : 'carbine') : RIFLES[s.primary] ? s.primary : 'carbine';
  return s;
}
function hasSavedSettings() { try { return !!localStorage.getItem('bc-settings'); } catch (e) { return false; } }
function saveSettings(s) { try { localStorage.setItem('bc-settings', JSON.stringify(s)); } catch (e) {} }
const SCALE = { high: 1.0, medium: 0.8, low: 0.62 };
// 렌즈 기울기(rad, applyLensTilt, 렌즈 앞 소총과 손 묶음 2026-12-08): 가슴 카메라의 렌즈 축이 몸통 정면보다 9° 아래를 본다.
//  레퍼런스의 겨누지 않은 장면은 소실점이 화면 높이 0.3~0.42(렌즈 축 8~12° 아래)이고, 이 기울기가 없을 때 정지 화면은 0.42~0.5였다.
//  낮춰 든 소총의 손목은 렌즈 축에서 34~47° 아래인데 최종 화면(어안 뒤)의 아래 끝은 37°라, 기울기 없이는 손이 화면 밖이었다(검사 (손1))
const LENS_TILT = 0.16;
const TILT_M = new THREE.Matrix4();
// 키 잠금(enterFullscreen): 지원하는 브라우저의 navigator.keyboard, 잠글 키(게임 키 + Ctrl과 함께 탭·창을 여닫는 W·T·N + Esc).
//  Ctrl·Shift·Alt·Windows 키는 잠그지 않는다. Windows에서 이 키를 잠그면 Chrome이 운영체제 단계의 키 가로채기를 걸어 Alt+Tab·Windows 키·Ctrl+Shift+Esc까지 페이지가 가져간다.
//  Ctrl+W를 잡는 데는 W만 잠그면 된다(잠근 키는 어떤 수식 키와 눌러도 페이지로 온다). Tab도 잠그지 않는다(Alt+Tab)
const KB = () => (navigator.keyboard && typeof navigator.keyboard.lock === 'function') ? navigator.keyboard : null;
const LOCK_KEYS = [...new Set([...CONTROLS.flatMap((c) => c.input).filter((k) => !k.startsWith('mouse:') && !/^(Control|Shift|Alt|Meta)/.test(k) && k !== 'Tab'), 'KeyW', 'KeyT', 'KeyN', 'Escape'])];
// 가늠자 고리의 흐림 배율(렌즈 앞 흐림 계수 0.0035에 곱한다)
const NEAR_K = 0.55;

// ---------------- 하늘 ----------------
function makeSky() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uGain: { value: skyGain } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `varying vec3 vDir; uniform float uTime; uniform float uGain;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.1; a*=.5; } return s; }
      void main(){
        vec3 d = normalize(vDir);
        float up = clamp(d.y, -0.2, 1.0);
        vec3 horizon = vec3(2.5, 2.55, 2.6), zenith = vec3(1.75, 1.82, 1.95);
        vec3 c = mix(horizon, zenith, smoothstep(0.0, 0.7, up));
        vec2 uv = d.xz / max(d.y + 0.15, 0.05) * 0.6 + uTime * 0.004;
        float cl = fbm(uv * 1.3);
        c *= 0.82 + 0.3 * cl;
        // 해가 있는 쪽이 조금 밝은 흐린 하늘
        vec3 sunDir = normalize(vec3(-0.6, 0.25, 0.75));
        c += vec3(1.0, 0.95, 0.85) * pow(max(dot(d, sunDir), 0.0), 6.0) * 1.2;
        c = mix(vec3(1.6, 1.6, 1.6), c, smoothstep(-0.1, 0.05, d.y));
        // 밝기 배율은 빛 굽기(lightbake.js)의 하늘빛과 같은 값을 쓴다. 보이는 하늘과 그 하늘이 비추는 땅의 비율을 맞추려는 것이다
        gl_FragColor = vec4(c * uGain, 1.0);
      }`,
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), m);
  s.frustumCulled = false; s.renderOrder = -1;
  return s;
}

// ---------------- 게임 ----------------
class Game {
  constructor() {
    this.canvas = $('view');
    this.settings = loadSettings();
    this.rng = mulberry32(SEED);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(1);
    // 그래픽 장치 이름. 저장된 설정이 없으면(처음 열 때) 소프트웨어 렌더러는 품질 낮음으로 시작한다(4단계 ④)
    this.gpuName = rendererName(this.renderer.getContext());
    if (!hasSavedSettings() && !Q.get('quality')) this.settings.quality = defaultQuality(this.gpuName);
    this.frames = new FrameStats();   // 플레이 중 프레임 시간(플레이 기록과 느릴 때의 안내)
    this.gt = new GpuTimer(this.renderer.getContext());   // 성능 측정 때만 켜는 GPU 구간 시간
    // 그래픽 장치를 잃으면(드라이버 재시작, 브라우저가 GPU 프로세스를 다시 띄움) 그리기를 멈추고 새로 고치라고 알린다(4단계 ②)
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); this.contextLost = true;
      if (this.phase === 'playing') { this.phase = 'paused'; this.sound?.ctx?.suspend(); }
      if (document.pointerLockElement) document.exitPointerLock();
      this.show?.(null);
      fatal('그래픽 장치가 초기화되어 화면을 더 그릴 수 없습니다. 페이지를 새로 고쳐 주세요(F5).');
    });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(new THREE.Color(0xb4b8bb).multiplyScalar(skyGain), 0.0085);   // 안개는 하늘빛이 흩어진 것이라 하늘 밝기를 따른다
    // 세로 화각 80도. 렌즈 패스가 화면 밖을 읽을 수 있도록 OVERSCAN배 넓게 그린다(post.js)
    this.camera = new THREE.PerspectiveCamera(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(40)) * OVERSCAN) * 180 / Math.PI, 16 / 9, 0.04, 420);
    this.input = new Input(this.canvas);
    this.osd = new OSD($('osd'), SEED, TEST);
    this.phase = 'loading';
    this.mode = 'match';   // 'match'(대전) 또는 'practice'(사격 연습). 처음 '훈련 시작'이 판을 다시 놓지 않게 대전으로 시작한다
    this.stats = { shotsFired: 0, hits: 0, botShots: 0, playerHits: 0, deaths: 0, kills: 0 };
    this.events = [];
    this.time = 0; this.playTime = 0; this.lastDt = 1 / 60;
    this.perf = null;
    this.hitFx = 0; this.flash = 0; this.deadFade = 0;
    this.distance = 0;
    if (!RELEASE) window.__bc = this.api();
  }

  setLoad(p, msg) { $('load-fill').style.width = `${Math.round(p * 100)}%`; if (msg) $('load-msg').textContent = msg; }

  async load() {
    // 단계별 시간(ms): 로딩이 길어지면 어디서 늘었는지 본다(window.__bc.game().loadMs)
    const lm = this.loadMs = {}; let lt = performance.now();
    const lap = (k) => { const t = performance.now(); lm[k] = Math.round(t - lt); lt = t; };
    // 화면을 한 번 그리게 하고 이어 간다. 긴 단계 사이에 부르면 로딩 화면의 진행률과 문구가 멈추지 않는다(로딩 시간 묶음, 검사 (로2)).
    // setTimeout(0)만으로는 그 사이에 화면을 그린다는 보장이 없다. 가려진 탭에서는 rAF가 돌지 않으므로 타이머로 이어 간다
    const frame = () => new Promise((r) => { if (document.hidden) setTimeout(r, 0); else requestAnimationFrame(() => setTimeout(r, 0)); });
    const T = { concrete: '콘크리트 바닥', plaster: '회반죽 벽', ceiling: '천장 타일', block: '블록 외벽', asphalt: '아스팔트', gravel: '자갈', corrugated: '골판 강판', plywood: '합판', linoleum: '리놀륨', cardboard: '종이 상자', locker: '사물함', fabric: '천', chainlink: '철망', holes: '탄흔', puff: '먼지', weeds: '잡초', sign: '안내판', plywoodB: '합판', plywoodC: '합판', flash: '총구 화염', stain: '얼룩', paper: '서류', crack: '균열' };
    this.tex = await buildTextures(SEED, (p, k) => this.setLoad(p * 0.45, `재질 만드는 중: ${T[k] || k}`), frame); lap('texGen');
    this.sound = new Sound(SEED);
    await this.sound.generate((p) => this.setLoad(0.45 + p * 0.35, '소리 합성 중: 총성, 발소리, 공간 잔향'), frame); lap('sound');
    this.setLoad(0.8, '건물과 마당 짓는 중');
    await frame();
    this.level = new Level(this.tex, SEED, this.settings.quality);
    await this.level.finish((f) => { this.setLoad(0.8 + 0.05 * f); return frame(); }); lap('level');
    this.scene.add(this.level.group);
    this.sky = makeSky(); this.scene.add(this.sky);
    // 하늘빛과 반사광은 조도 볼륨이 맡는다(lightbake.js). 환경맵은 하늘이 비치는 반사에만 쓴다
    const pm = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const envSky = makeSky(); envScene.add(envSky);
    const gnd = new THREE.Mesh(new THREE.CircleGeometry(250, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.42 * skyGain, 0.4 * skyGain, 0.36 * skyGain) })); gnd.position.y = -2; envScene.add(gnd);
    this.scene.environment = pm.fromScene(envScene, 0.02).texture;
    this.envScene = envScene;   // 건물 밖에서는 뷰모델의 반사 프로브가 이 장면을 그린다(localprobe.js)
    pm.dispose(); lap('sky+env');
    // 총구 화염의 점광원 두 개는 FX가 만든다(형광등 뒤에 놓여야 가시도 채널이 없다)
    this.fx = new FX(this.scene, this.tex, this.level, this.rng);
    this.fx.cameraPos = this.camera.position; lap('fx');
    this.range = new Range(this); lap('range');
    this.fx.onCasingLand = (pos, mat, b) => this.sound.play('tink_' + (mat === 'metal' ? 'metal' : (mat === 'gravel' || mat === 'water') ? 'gravel' : 'concrete'), { gain: MIX.casing.gain / (b + 1), send: MIX.casing.send });
    // 빛 굽기: 하늘빛 가시도, 형광등 그림자, 반사광을 한 번 계산한다. 레벨만 쓰므로 총과 봇보다 먼저 한다.
    // 아래에서 레벨 셰이더를 맡긴 뒤에 하면, 굽기가 처음 쓰는 작은 셰이더들이 그 뒤에 줄 서서 기다린다
    this.setLoad(0.85, '빛 계산 중: 하늘빛');
    await frame();
    this.bake = await bakeLight(this.renderer, {
      casters: this.level.casters, nearCasters: this.level.nearCasters, occ: this.level.occ, lights: this.level.bakeLights(),
      onProgress: (p, k) => this.setLoad(0.85 + p * 0.05, `빛 계산 중: ${k}`),
    });
    this.level.lightBaked = this.bake.ok; lap('bake');
    if (TEST && Q.get('clay') === '1') volUniforms.uClay.value = 1;
    // 셰이더 준비를 총과 봇을 만드는 동안 GPU에 맡긴다(KHR_parallel_shader_compile). 켜진 광원 수가 셰이더를 정하므로 품질부터 맞춘다.
    // 반사 프로브의 PMREM 변환은 그 전에 한 번 해 둔다(warmProbePMREM)
    this.level.setQuality(this.settings.quality); this.fx.setQuality(this.settings.quality);
    this.probe = new LocalProbe(this.renderer);   // 뷰모델의 환경 반사(총 자리에서 그린 작은 큐브맵). 낮은 품질에서는 끈다
    if (this.settings.quality !== 'low') this.warmProbePMREM();
    this.submitShaders(); lap('submitLevel');
    this.setLoad(0.9, '총과 손 만드는 중');
    await frame();
    this.vm = await Viewmodel.create(this.scene, this.rng, frame);
    this.vm.setOptic(this.settings.optic);
    if (this.settings.primary !== 'carbine') this.vm.setPrimary(this.settings.primary, true);
    lap('viewmodel');
    this._nearP = new THREE.Vector3();
    this.player = new Player(this.level, this.rng); lap('player');
    this.setLoad(0.92, '훈련 상대 배치 중');
    await frame();
    // 살펴보기와 촬영 시점(?view, ?vp)이 쓰는 고정 배치. 판마다 바뀌는 배치는 layout.js가 만든다(3단계 ②)
    this.fixedLayout = [
      { spawn: [-15.5, 2.6, Math.PI * 0.9], patrol: [[-13, 3.0], [-16, 10.5], [-12, 12], [-20, 4]], role: 'hold' },
      { spawn: [8, -2.6, 0.2], patrol: [[8, -2.6], [5.5, -2.8], [10, -0.8], [8, -4.3]], role: 'hold' },
      { spawn: [-6, -11.4, -0.6], patrol: [[-6, -11.4], [-2, -13.6], [-10, -12.2], [-6, -9.5]], role: 'flank' },
      { spawn: [6.2, -12.3, 1.8], patrol: [[6.2, -12.3], [9.8, -13], [8, -9.5], [6.2, -14.6]], role: 'flank' },
    ];
    // 네 봇이 함께 쓰는 몸 형상(거리장에서 뽑은 면, 1.7초)은 첫 봇 안에서 한 덩어리로 만들어졌다. 미리 단계로 나눠 짓는다
    await prepareBody(frame); lap('botBody');
    const bots = [];
    for (const [i, b] of this.fixedLayout.entries()) {
      bots.push(new Bot(this, i, b.spawn, b.patrol, b.role));
      this.setLoad(0.92 + 0.03 * (i + 1) / this.fixedLayout.length);
      await frame();
    }
    this.bots = bots; lap('bots');
    this.squad = new Squad(this);
    { const t0 = performance.now(); prepareLayout(this.level); this.layoutPrepMs = performance.now() - t0; } lap('layout');
    this.round = -1;
    this.post = new Post(this.renderer); this.post.gt = this.gt;
    this.scope = new ScopeView(this.renderer);   // 소총 조준경 안의 상(조준할 때만 그린다)
    lap('post+scope');
    this.resize();
    addEventListener('resize', () => this.resize());
    this.setLoad(0.96, '셰이더 준비 중');
    this.applyQuality();
    this.reset(); lap('reset');
    await frame();
    // 플레이 중에만 보이는 물체(숨겨 둔 권총, 화염 판, 연기와 먼지, 탄흔·파편·탄피 하나씩 등)도 셰이더를 지금 만든다. compile은 보이는 물체만 다뤄서,
    // 그것들은 처음 보이는 프레임에 컴파일되며 수십 ms 멈췄다(4단계 ① 검사 (성1)). 광원은 건드리지 않는다(광원 수가 셰이더를 바꾼다)
    const hiddenWarm = this.submitShaders(true); lap('compile');
    const wait = (from, to) => this.waitShaders((k, n) => this.setLoad(from + (to - from) * k / n, `셰이더 준비 중 (${k}/${n})`), frame);
    await wait(0.96, 0.99); lap('compileWait');
    // 반사 프로브를 한 바퀴 그리고 다시 컴파일해 PMREM 셰이더까지 만들어 둔다. 안 하면 첫 갱신 프레임이 40~70 ms 걸렸다.
    // 그리는 것은 셰이더가 모두 준비된 뒤에 한다. 준비 안 된 셰이더로 그리면 그 컴파일이 끝날 때까지 메인 스레드가 멈춘다
    if (this.probe.on) {
      this.scene.updateMatrixWorld();
      this.probe.update(this.scene, this.envScene, this.vm, this.vm.nodes, (c, fn) => this.withBotsCulled(c, fn), false);
      this.renderer.compile(this.scene, this.camera);
      await wait(0.99, 0.99);
    }
    lap('probe');
    // 장면은 화면이 아니라 선형 렌더 타깃에 그린다. 그 상태(톤 매핑 없음, 선형 출력)의 셰이더는 submitShaders가 함께 맡겼다. 모든 텍스처를 여기서 올려 둔다.
    // 반사 프로브는 360°를 보므로, 아니면 처음 시야에 든 물체의 컴파일과 텍스처 업로드가 플레이 중에 한 프레임 45~55 ms를 썼다
    {
      const R = this.renderer, prevT = R.getRenderTarget();
      const seen = new Set();
      const up = (tx) => { if (tx && tx.isTexture && !tx.isRenderTargetTexture && !seen.has(tx)) { seen.add(tx); R.initTexture(tx); } };
      this.scene.traverse((o) => { for (const t of o.userData.warmTextures || []) up(t); for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []) { for (const v of Object.values(m)) up(v); if (m.uniforms) for (const u of Object.values(m.uniforms)) up(u && u.value); } });
      // 정점 버퍼도 올린다. compile과 initTexture는 지오메트리를 올리지 않아, 주 카메라가 아직 보지 않은 물체(창밖 원경 등)를 반사 프로브가
      // 처음 그리는 프레임에 그 업로드가 몰렸다(창문을 넘는 자리의 +Z 면 한 장이 45~57 ms). 절두체 컬링을 끄고 장면을 한 번 그린다(로딩 중 한 번)
      lap('textures');
      const culled = [];
      this.scene.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
      R.setRenderTarget(this.post.rtScene); R.render(this.scene, this.camera); R.setRenderTarget(prevT);
      for (const o of culled) o.frustumCulled = true;
      R.getContext().finish(); lap('drawAll');
    }
    for (const o of hiddenWarm) o.visible = false;
    this.setLoad(1, '준비 완료');
    this.bindUI();
    this.phase = 'menu';
    $('loading').classList.remove('on'); $('menu').classList.add('on');
    this.last = performance.now();
    if (MANUAL) this.tick(1 / 60); else requestAnimationFrame((t) => this.frame(t));
    if (!RELEASE) window.__bc.ready = true;
    this.prepIdle();
  }

  // 반사 프로브의 큐브맵은 three.js가 처음 볼 때(renderer.compile 안에서) PMREM으로 바꾸며 그린다. 무거운 셰이더를 맡긴 뒤에
  // 그 일이 일어나면 PMREM의 작은 셰이더가 그 뒤에 줄 서서 메인 스레드가 6초 넘게 멈췄다(로딩 시간 묶음). 맡기기 전에 작은 재질 하나로 변환해 둔다
  warmProbePMREM() {
    const m = new THREE.MeshStandardMaterial({ envMap: this.probe.rt.texture }), g = new THREE.PlaneGeometry(0.01, 0.01);
    const s = new THREE.Scene(); s.add(new THREE.Mesh(g, m));
    this.renderer.compile(s, this.camera);
    m.dispose(); g.dispose();
  }

  // 지금 장면의 셰이더를 GPU에 맡긴다(화면용과 장면 렌더 타깃용). 기다리지 않는다. 숨겨 둔 물체도 잠깐 보이게 해서 함께 맡긴다.
  // keep이면 숨겼던 물체를 보이는 채로 두고 그 목록을 돌려준다(정점 버퍼 올리기까지 마친 뒤 되돌린다)
  submitShaders(keep = false) {
    markCoreMaterials(this.scene);   // 드러난 속이 있는 형상의 재질만 그 블록을 켠다(materials.js)
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible && !o.isLight) { hidden.push(o); o.visible = true; } });
    const R = this.renderer, prevT = R.getRenderTarget();
    R.compile(this.scene, this.camera);
    if (this.post) { R.setRenderTarget(this.post.rtScene); R.compile(this.scene, this.camera); R.setRenderTarget(prevT); }
    if (!keep) for (const o of hidden) o.visible = false;
    return hidden;
  }

  // 맡긴 셰이더가 모두 준비될 때까지 화면을 그리며 기다린다. KHR_parallel_shader_compile이 있으면 준비됐는지 묻는 것이 막히지 않는다.
  // 없는 기기에서는 three.js의 isReady()가 바로 참이고, 처음 그릴 때 하나씩 기다린다(전과 같다)
  async waitShaders(onProgress, frame) {
    const progs = this.renderer.info.programs;
    for (;;) {
      let k = 0;
      for (const p of progs) if (p.isReady()) k++;
      onProgress(k, progs.length);
      if (k === progs.length) return;
      await frame();
    }
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.post?.setSize(w, h, SCALE[this.settings.quality] || 1);
    if (this.post) { this.post.aoEnabled = this.settings.quality !== 'low'; this.post.setFieldBlur(this.settings.quality !== 'low'); }
    this.osd.resize(w, h);
  }
  applyQuality() {
    this.level?.setQuality(this.settings.quality);
    // 손가락 맞닿음 가림: 낮은 품질에서는 끈다(뷰모델 화소마다 캡슐 30개를 훑는다)
    //  세기 1.5: 캡슐을 축 위의 가장 가까운 구 하나로 보면 긴 원기둥이 가리는 하늘을 덜 센다(옆에서 본 원기둥은 구보다 넓다)
    handUniforms.uHandK.value = this.settings.quality === 'low' ? 0 : 1.5;
    // 렌즈 앞 총의 고운 결(materials.js uMicro): 낮은 품질에서 끈다
    microOn.value = this.settings.quality === 'low' ? 0 : 1;
    // 봇의 몸 캡슐 가림(몸이 몸을 가린 간접광, 형광등 그림자, 팔다리마다의 바닥 그림자): 낮은 품질에서 끈다(바닥 그림자는 캡슐 하나로 돌아간다)
    //  세기 3: 캡슐을 축 위의 가장 가까운 구 하나로 보면 긴 팔다리와 몸통이 가리는 하늘을 덜 센다(손가락 uHandK 1.5와 같은 까닭, 굵은 몸통은 더 크다)
    botK.value = this.settings.quality === 'low' ? 0 : 3;
    this.scope?.setQuality(this.settings.quality);
    this.fx?.setQuality(this.settings.quality);
    if (this.probe && this.vm) this.probe.attach(this.vm.nodes, this.settings.quality !== 'low');
    this.resize();
  }

  bindUI() {
    // 조작 안내(메뉴와 일시정지)는 조작표(src/controls.js)에서 만든다
    for (const el of document.querySelectorAll('.keys')) el.innerHTML = controlsHTML();
    const S = this.settings;
    const sync = () => {
      $('set-sens').value = S.sens; $('val-sens').textContent = (+S.sens).toFixed(2);
      $('set-shake').value = S.shake; $('val-shake').textContent = Math.round(S.shake * 100) + '%';
      $('set-blur').value = S.blur; $('val-blur').textContent = Math.round(S.blur * 100) + '%';
      $('set-quality').value = S.quality;
      $('set-optic').value = S.optic;
      $('set-vol').value = S.vol; $('val-vol').textContent = Math.round(S.vol * 100) + '%';
      $('set-fullscreen').value = S.fullscreen && KB() ? 'on' : 'off'; $('set-fullscreen').disabled = !KB();
      $('fs-note').textContent = KB() ? (this.fsNote || '') : '이 브라우저에서는 전체 화면 키 잠금을 쓰지 않아 Ctrl+W를 막지 않습니다. 플레이 중 탭을 닫으려 하면 확인을 묻습니다.';
    };
    this.syncSettings = sync;
    sync();
    $('set-sens').oninput = (e) => { S.sens = +e.target.value; sync(); saveSettings(S); };
    $('set-shake').oninput = (e) => { S.shake = +e.target.value; sync(); saveSettings(S); };
    $('set-blur').oninput = (e) => { S.blur = +e.target.value; sync(); saveSettings(S); };
    $('set-vol').oninput = (e) => { S.vol = +e.target.value; sync(); saveSettings(S); this.sound?.setVolume(S.vol); };
    // 전체 화면: 끄면 바로 나온다(일시정지 중 설정). 켜면 다음 '계속'이나 시작에서 들어간다
    $('set-fullscreen').onchange = (e) => { S.fullscreen = e.target.value === 'on'; sync(); saveSettings(S); if (!S.fullscreen) this.leaveFullscreen(); };
    // 조준기는 바로 바뀐다(형상은 불러올 때 둘 다 만들어 두었다)
    $('set-optic').onchange = (e) => { S.optic = e.target.value === 'iron' ? 'iron' : 'scope'; sync(); saveSettings(S); this.vm?.setOptic(S.optic); };
    // 품질은 불러올 때 한 번 정한다. 형상의 양(닳은 모서리, 나무, 낙엽)은 레벨을 만들 때 정해져서, 메뉴에서 빛과 해상도만 바꾸면
    // 반만 적용되고 바뀐 조합의 셰이더가 플레이 중에 컴파일됐다(4단계 ① 검사 (성3)). 바꾸면 저장하고 다시 불러온다
    $('set-quality').onchange = (e) => {
      S.quality = e.target.value; sync(); saveSettings(S);
      const u = new URL(location.href); if (u.searchParams.has('quality')) u.searchParams.set('quality', S.quality);
      $('quality-note').textContent = '품질을 바꾸는 중입니다. 다시 불러옵니다…';
      this.leaving = true;   // 스스로 다시 불러올 때는 나가기 확인을 띄우지 않는다(아래 beforeunload)
      setTimeout(() => location.replace(u.toString()), 60);
    };
    let back = 'menu';
    const show = (id) => { for (const s of ['menu', 'pause', 'settings', 'end', 'about']) $(s).classList.toggle('on', s === id); };
    // 버전, 정보(라이선스), 플레이 기록 복사, 소프트웨어 렌더러 안내(4단계 ④)
    $('version').textContent = `버전 ${VERSION}`;
    for (const el of document.querySelectorAll('.ver-inline')) el.textContent = `버전 ${VERSION}`;
    document.querySelector('#about .lic').textContent = THREE_LICENSE.trim();
    $('btn-about').onclick = () => show('about');
    $('btn-about-back').onclick = () => show('menu');
    bindCopyButtons();
    $('menu').querySelector('.perf-hint').textContent = isSoftwareRenderer(this.gpuName)
      ? `이 브라우저는 GPU 가속 없이 그리고 있습니다(${this.gpuName}). 매우 느릴 수 있어 품질 낮음으로 시작합니다. 브라우저 설정에서 하드웨어 가속을 켜고 다시 열어 주세요.` : '';
    $('btn-settings').onclick = () => { back = 'menu'; show('settings'); };
    $('btn-settings2').onclick = () => { back = 'pause'; show('settings'); };
    $('btn-settings-back').onclick = () => show(back);
    $('btn-start').onclick = () => { this.setMode('match'); this.startPlay(); };
    $('btn-range').onclick = () => { this.setMode('practice'); this.startPlay(); };
    // 무기 창(B): 주무기 세 종. 고르면 닫힌다. 고른 총은 설정과 함께 저장한다(다음에 열어도 그 총으로 시작)
    const NOTE = { carbine: '가볍고 반동이 작다. 4배 조준경(설정에서 가늠자)', akm: '목재 개머리판과 휜 탄창. 레일이 없어 가늠자·가늠쇠로 조준', scar: '무겁고 반동이 크다. 탄창 20발. 4배 조준경(설정에서 가늠자)' };
    $('buy').querySelector('.guns').innerHTML = Object.values(RIFLES).map((r) => `<button class="gun" data-gun="${r.id}"><div><b>${r.name}</b><span>${r.cal} · 탄창 ${r.mag}발 · 분당 ${Math.round(60 / r.interval / 5) * 5}발 · ${r.mass} kg</span><i>${NOTE[r.id]}</i></div></button>`).join('');
    $('buy').addEventListener('click', (e) => {
      const b = e.target.closest('[data-gun]'); if (!b) return;
      this.vm.setPrimary(b.dataset.gun); this.settings.primary = b.dataset.gun; if (!TEST) saveSettings(this.settings);
      this.closeBuy();
    });
    // 무기 창을 B나 Esc로 닫는 것은 키 사건 안에서 한다(마우스 잠금을 다시 걸려면 사용자 입력 안이어야 한다). 같은 키가 update에서 창을 다시 열지 않게 표시한다
    addEventListener('keydown', (e) => { if (this.buyOpen && (e.code === 'KeyB' || e.code === 'Escape')) { e.preventDefault(); this.closeBuy(); this.buyClosedKey = e.code; } });
    // 탭 닫힘 막기(2026-12-06 사용자 지시 'ctrl + w 누르면 창 종료되는 단축키 때문에 키보드 조작할때 불편해 이거 막는거 필요'). Ctrl은 천천히 걷기라
    //  W를 누른 채 Ctrl을 누르면 W의 자동 반복이 Ctrl+W가 된다. Chrome은 Ctrl+W·Ctrl+T·Ctrl+N을 페이지가 막지 못하게 두므로, 대전·연습 중(플레이와 일시정지)에
    //  탭을 닫거나 새로 고치려 하면 나가기 확인을 띄운다. 품질을 바꿔 스스로 다시 불러올 때(leaving)와 그래픽 장치를 잃었을 때는 묻지 않는다.
    //  막을 수 있는 Ctrl 조합(Ctrl+R 새로 고침, Ctrl+S 저장, Ctrl+D 북마크 따위)은 플레이 중 게임 키와 겹치면 기본 동작을 막는다(검사 (키1)(키2)).
    //  2026-12-07(사용자 '아직도 크롬창기준으로 창 닫힘 알림문구가 보여'): 나가기 확인은 창 모드와 키 잠금이 없는 브라우저의 마지막 그물로 남기고,
    //  Chrome·Edge에서는 플레이를 전체 화면과 키 잠금으로 해서 Ctrl+W가 아예 페이지로 오게 한다(enterFullscreen, 검사 (키3))
    //  막는 키는 잠그는 키(LOCK_KEYS: 게임 키 + W·T·N·Esc)와 같다. 전체 화면에서 잠근 Ctrl+T·Ctrl+N도 페이지로 오므로 같이 막는다
    const GUARD_KEYS = new Set(LOCK_KEYS);
    //  Esc는 수식 키와 상관없이 플레이 중과 키 잠금 중에 기본 동작을 막는다. 키 잠금 전체 화면에서 Shift+Esc(달리며 멈춤)는 Chrome 작업 관리자 단축키라, 막지 않으면 작업 관리자 창이 뜬다(검사 (키3) ⓑ)
    addEventListener('keydown', (e) => {
      //  키 잠금 중에는 일시정지 화면에서도 막는다(전체 화면과 잠금이 그대로라 Ctrl+T·Ctrl+N이 페이지로 온다. 2차 검토, 검사 (키3) ⓑ')
      if ((e.ctrlKey || e.metaKey) && (this.phase === 'playing' || this.kbLocked) && GUARD_KEYS.has(e.code)) e.preventDefault();
      if (e.code === 'Escape' && (this.kbLocked || this.phase === 'playing')) e.preventDefault();
    });
    addEventListener('beforeunload', (e) => { if ((this.phase === 'playing' || this.phase === 'paused') && !this.leaving && !this.contextLost) { e.preventDefault(); e.returnValue = ''; } });
    // 전체 화면을 사용자가 나오면(Esc를 길게 누름, F11) 키 잠금도 풀린다. 플레이 중이면 일시정지한다(나가기 전과 같은 화면으로 돌아오게)
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement) return;
      this.kbLocked = false;
      if (this.phase === 'playing' && !this.buyOpen) { if (!TEST) document.exitPointerLock?.(); this.pause(); }
    });
    $('btn-resume').onclick = () => this.startPlay(true);
    $('btn-quit').onclick = () => { this.leaveFullscreen(); this.reset(); this.phase = 'menu'; show('menu'); };
    $('btn-restart').onclick = () => { this.reset(); this.startPlay(); };
    this.show = show;
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== this.canvas && this.phase === 'playing' && !TEST && !this.buyOpen) this.pause();
    });
  }

  // 플레이로 넘어가기(4단계 ②): 포인터 잠금이 된 다음에만 메뉴를 닫는다. 전에는 잠금 실패를 삼키고 넘어가서, 잠금 없이(마우스로 둘러볼 수 없이)
  // 이유도 모른 채 플레이가 되었다. 브라우저가 거절하면 지금 화면(메뉴, 일시정지, 종료)에 이유와 할 일을 적고 그대로 둔다
  async startPlay(resume = false) {
    if (this.starting) return;
    this.starting = true;
    try {
      if (!TEST) {
        const r = await this.lockPointer();
        if (!r.ok) { this.setLockNote(r.err && (r.err.name === 'SecurityError' || /exited the lock/i.test(r.err.message || ''))
          ? 'Esc로 빠져나온 직후에는 브라우저가 잠시 마우스 잠금을 막습니다. 1초쯤 뒤에 다시 눌러 주세요.'
          : '마우스를 잠그지 못했습니다. 브라우저 창을 한 번 누른 뒤 다시 눌러 주세요.'); return; }
      }
      await this.enterFullscreen();   // 마우스 잠금 다음이다: 전체 화면 요청은 클릭의 사용자 활성화를 써 버린다(거꾸로 하면 Chrome 158에서 마우스 잠금이 거절된다)
      this.setLockNote('');
      this.show(null);
      this.sound.setVolume(this.settings.vol);
      await this.sound.start();
      this.enterPlay(resume);
    } finally { this.starting = false; }
  }
  // 주무기가 아닌 소총 둘은 메뉴·일시정지 화면에서 쉬는 동안 하나씩 준비한다(굽기와 손 맞추기, 하나에 0.5~1.5초 멈춤). 판이 도는 동안은 하지 않고,
  //  그 전에 무기 창에서 고르면 고를 때 준비한다(weapons.js setPrimary). 불러오기에 넣었을 때 메뉴까지 3.4초 늘었다(검사 (로1))
  prepIdle() {
    if (this.prepTimer) return;
    this.prepTimer = setTimeout(() => {
      this.prepTimer = null;
      if (this.phase !== 'menu' && this.phase !== 'paused') { if (this.phase !== 'loading') this.prepTimer = setTimeout(() => { this.prepTimer = null; this.prepIdle(); }, 1500); return; }
      // 재장전 소리(audio.js prepNext)와 다른 두 소총의 굽기(weapons.js prepNext)를 메뉴에서 쉬는 동안 조금씩 한다
      const more = this.sound.prepNext(); if (this.vm.prepNext() || more) this.prepIdle();
    }, 400);
  }
  // 모드(2026-12-05): 'match'(봇 넷과의 대전) 또는 'practice'(사격 연습: 봇 없음, 마당 남쪽 사격선, 표적). 바뀌면 판을 새로 놓는다
  setMode(m) { if (this.mode !== m) { this.mode = m; this.reset(); } }
  // 무기 창(B, 발로란트식): 연습에서는 언제나, 대전에서는 출발 자리 6 m 안에서 첫 발을 쏘기 전까지만 열린다
  canBuy() {
    const p = this.player;
    if (!p || !p.alive || p.pk || this.phase !== 'playing') return false;
    if (this.mode === 'practice') return true;
    return !this.firedSinceSpawn && !!this.spawnPos && Math.hypot(p.pos.x - this.spawnPos.x, p.pos.z - this.spawnPos.z) <= 6;
  }
  openBuy() {
    if (this.buyOpen || !this.canBuy()) return;
    this.buyOpen = true; $('buy').classList.add('on');
    $('buy').querySelector('.where').textContent = this.mode === 'practice' ? '사격 연습에서는 언제든 바꿀 수 있습니다.' : '대전에서는 출발 자리에서 첫 발을 쏘기 전까지만 바꿀 수 있습니다.';
    for (const b of document.querySelectorAll('#buy [data-gun]')) b.classList.toggle('cur', b.dataset.gun === (this.vm.pendingPrimary || this.vm.primary));
    if (!TEST && document.pointerLockElement) document.exitPointerLock();
  }
  closeBuy(relock = true) {
    if (!this.buyOpen) return;
    this.buyOpen = false; $('buy').classList.remove('on');
    if (relock && !TEST && this.phase === 'playing') this.lockPointer().then((r) => { if (!r.ok && this.phase === 'playing' && !this.buyOpen) this.pause(); });
  }
  setLockNote(text) { for (const el of document.querySelectorAll('.lock-note')) el.textContent = text; }
  // 전체 화면과 키 잠금(2026-12-07 사용자 '그리고 ctrl + w키 누르면 아직도 크롬창기준으로 창 닫힘 알림문구가 보여').
  //  창 모드의 Chrome은 Ctrl+W·Ctrl+T·Ctrl+N을 페이지에 주지 않는다(탭을 닫는 단축키는 페이지가 막을 수 없다). 페이지가 연 전체 화면에서 navigator.keyboard.lock(키 목록)을 걸면
  //  목록의 키가 든 조합이 브라우저를 거치지 않고 페이지로 와서, 위의 keydown이 기본 동작을 막는다. 잠그는 키는 게임 키와 W·T·N(Ctrl+W 탭 닫기, Ctrl+T 새 탭, Ctrl+N 새 창)과 Esc다.
  //  Esc를 잠그면 짧게 누른 Esc는 페이지로 와서 일시정지가 되고(update), 전체 화면은 Esc를 1.5초쯤 길게 눌러야 나온다(Chrome이 들어갈 때 안내한다). 수식 키와 Tab은 잠그지 않는다(LOCK_KEYS).
  //  Esc를 잠그면 짧은 Esc는 마우스 잠금도 풀지 않으므로 게임이 스스로 푼다. 게임이 푼 잠금은 클릭 없이, 기다림 없이 다시 걸린다(브라우저가 푼 잠금은 1.25초 막힌다).
  //  시작·계속 버튼의 클릭 안에서 마우스 잠금 → 키 잠금 → 전체 화면 순서로 요청한다. 키 잠금은 사용자 활성화가 필요 없고 file://에서도 된다(Chrome 158, out/dev/ctrlw/probe.mjs).
  //  Chrome은 잠금 요청을 기억했다가 전체 화면에 들어갈 때마다 다시 건다. 그래서 메뉴로 나갈 때 unlock한다.
  //  조사와 근거(Chromium 소스, 명세): out/dev/ctrlw/research-raw.txt. 실제 Ctrl+W와 Esc 길게 누르기는 브라우저 단축키 층이라 자동 검사로 잴 수 없다(CDP 키 사건은 그 층을 건너뛴다).
  //  설정에서 끌 수 있고, navigator.keyboard가 없는 브라우저(Firefox·Safari)는 전체 화면으로 가지 않는다. 그 브라우저들의 requestFullscreen({ keyboardLock: 'browser' })
  //  (Firefox 151, Safari 26.4)는 아직 쓰지 않는다(BACKLOG.md). 거절되면 창 모드로 계속한다.
  //  시험 진입 경로(test=1)는 fs=1일 때만 이 길을 탄다(검사 (키3))
  //  키 잠금과 전체 화면은 따로 시도한다(검토 2026-12-07). 잠금이 거절돼도(틀 안에 넣은 페이지 따위) 전체 화면만으로 Chrome은 Ctrl+W를 페이지에 준다(위 keydown이 막는다).
  //  전체 화면이 거절되면(정책 따위) 창 모드로 하고, 일시정지 화면과 설정에 그 사실을 적는다(fsNote, 검사 (키3) ⑥⑦). kbLocked는 둘 다 됐을 때만 올린다
  async enterFullscreen() {
    const kb = KB();
    this.fsNote = '';
    if (!kb || !this.settings.fullscreen || (TEST && !Q.has('fs'))) { this.kbLocked = false; this.syncSettings?.(); return; }
    let locked = false;
    try { await kb.lock(LOCK_KEYS); locked = true; } catch (e) {}
    try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch (e) {}
    const fs = !!document.fullscreenElement;
    if (!fs) {
      if (locked) { try { kb.unlock(); } catch (e) {} }
      this.fsNote = '전체 화면으로 가지 못해 창 모드로 합니다. 이 상태에서는 Ctrl+W를 막지 못해, 탭을 닫으려 하면 나가기 확인이 뜹니다. 계속을 누르면 전체 화면을 다시 시도합니다.';
    }
    this.kbLocked = locked && fs;
    this.syncSettings?.();
  }
  //  전체 화면을 그만두면(메뉴로, 설정에서 끔) '계속을 누르면 다시 시도' 안내도 맞지 않으므로 지운다(2차 검토, 검사 (키3) ⑦')
  leaveFullscreen() {
    try { KB()?.unlock(); } catch (e) {}
    this.kbLocked = false;
    this.fsNote = ''; this.setLockNote(''); this.syncSettings?.();
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }
  // 포인터 잠금 요청: 결과를 pointerlockchange·pointerlockerror 사건으로 판정한다(promise를 돌려주지 않는 브라우저도 있다).
  // unadjustedMovement를 지원하지 않으면(NotSupportedError) 옵션 없이 다시 요청한다. 1.2초 안에 사건이 없으면 그때의 상태로 판정한다
  lockPointer() {
    const c = this.canvas;
    if (document.pointerLockElement === c) return Promise.resolve({ ok: true });
    return new Promise((resolve) => {
      let done = false, retry = false, err = null;
      const fin = (ok) => { if (done) return; done = true; document.removeEventListener('pointerlockchange', onChange); document.removeEventListener('pointerlockerror', onError); clearTimeout(timer); resolve({ ok, err }); };
      const onChange = () => { if (document.pointerLockElement === c) fin(true); };
      const onError = () => setTimeout(() => { if (!retry) fin(false); }, 50);
      document.addEventListener('pointerlockchange', onChange); document.addEventListener('pointerlockerror', onError);
      const timer = setTimeout(() => fin(document.pointerLockElement === c), 1200);
      const request = (opts) => { try { const p = opts ? c.requestPointerLock(opts) : c.requestPointerLock(); return p && p.then ? p : null; } catch (e) { return Promise.reject(e); } };
      request({ unadjustedMovement: true })?.catch((e) => {
        if (e && e.name === 'NotSupportedError' && !retry) { retry = true; request()?.catch((e2) => { err = e2; fin(false); }); }
        else { err = e; fin(false); }
      });
    });
  }
  enterPlay(resume) {
    if (!resume && this.phase !== 'paused') { this.post.resetExposure(); }
    this.phase = 'playing';
    this.input.down.clear(); this.input.lmb = this.input.rmb = false;
  }
  pause() { if (this.phase !== 'playing') return; this.phase = 'paused'; this.setLockNote(this.fsNote || ''); this.updateReports(); this.show('pause'); this.sound.ctx?.suspend(); }
  // 플레이 기록(4단계 ④): 일시정지·종료·오류 화면에서 보이고 복사할 수 있다. 아무 데도 보내지 않는다
  reportInfo(error = null) {
    const sc = SCALE[this.settings.quality] || 1;
    return { version: VERSION, renderer: this.gpuName, quality: this.settings.quality, view: [innerWidth, innerHeight], render: [Math.round(innerWidth * sc), Math.round(innerHeight * sc)], dpr: devicePixelRatio,
      round: Math.max(0, this.round ?? 0), kills: (this.bots || []).filter((b) => !b.alive).length, bots: (this.bots || []).length, deaths: this.stats.deaths, playTime: this.playTime,
      shots: this.stats.shotsFired, hits: this.stats.playerHits, frames: this.frames.summary(), settings: this.settings, error };
  }
  updateReports() {
    const text = reportText(this.reportInfo()), hint = slowHint(this.frames, this.settings.quality);
    for (const id of ['pause', 'end']) { $(id).querySelector('.report textarea').value = text; $(id).querySelector('.perf-hint').textContent = hint; }
  }

  reset() {
    this.fx?.clear();
    this.events = [];
    const v = VIEW !== null ? VIEWS[VIEW] : VP ? { pos: [VP[0], VP[1]], yaw: VP[2] || 0, pitch: VP[3] || 0 } : null;
    // 배치: 판(시드, 판 번호)마다 새로 만든다. 살펴보기 시점은 늘 같은 화면을 찍도록 고정 배치를 쓴다
    const tl = performance.now(), lay = v ? null : makeLayout(this.level, SEED, ++this.round);
    this.layoutMs = performance.now() - tl; this.layoutCost = lay?.cost;
    const defs = lay ? lay.bots : this.fixedLayout;
    this.bots.forEach((b, i) => { const d = defs[i]; b.spawnDef = d.spawn; b.patrolNodes = d.patrol; b.role = d.role; });
    for (const b of this.bots) b.reset();
    // 사격 연습: 봇을 치운다(보이지 않고, 생각하지 않고, 맞지 않는다). 연습장의 표적과 받침 충돌 상자는 연습 동안만 있다
    const practice = this.mode === 'practice';
    for (const b of this.bots) { b.off = practice; if (practice) { b.alive = false; b.state = 'off'; b.group.visible = false; b.blob.visible = false; } }
    this.range?.setActive(practice);
    this.squad.reset();
    this.vm.reset();
    this.threatSince = null; this.threat = false; this.threatT = 0;
    this.playTime = 0; this.stats.kills = 0; this.wonAt = null; this.deadAt = null; this.deadFade = 0;
    if (v) {
      this.player.spawn(v.pos[0], v.pos[1], v.yaw, v.pitch || 0);
      for (const b of this.bots) b.dormant = 'idle';
      if (v.bot) { const b = this.bots[v.bot.i]; b.pos.set(v.bot.pos[0], b.pos.y, v.bot.pos[1]); b.pos.y = this.level.insideBuilding(b.pos.x, b.pos.z) ? FL : 0; b.yaw = b.aimYaw = b.lookYaw = v.bot.yaw; b.dormant = v.bot.active ? null : 'idle'; if (v.bot.active) { b.alerted = true; } }
      if (v.weapon) this.vm.setWeapon(v.weapon);
      // 살펴보기용(테스트 진입 경로 전용): ?novm=1이면 총과 팔을 그리지 않는다
      if (TEST && Q.get('novm')) { this.vm.hidden = true; for (const o of this.vm.nodes) o.visible = false; }
      // 살펴보기와 촬영용 봇 배치(테스트 진입 경로 전용): ?bots=i,x,z,yaw,mode;... mode는 idle, live(경계한 채 순찰), flankout(엄폐에서 이미 플레이어를 본 채 우회하러 나섬, 3단계 ② 교착 재현), lost(플레이어를 놓치고 수색 중. 6, 7번째 값이 마지막으로 안 자리), aim(플레이어를 겨눔, 쏘지 않음), march(1.3 m/s로 곧게 걷기), run(3.3 m/s), dead(첫 프레임에 쓰러짐)
      if (TEST && Q.get('bots')) for (const s of Q.get('bots').split(';')) {
        const [i, x, z, yaw, mode = 'idle', lx, lz] = s.split(','); const b = this.bots[+i]; if (!b) continue;
        b.pos.set(+x, 0, +z); b.pos.y = this.level.insideBuilding(b.pos.x, b.pos.z) ? FL : this.level.groundHeight(b.pos.x, b.pos.z, 1.0, 0.1, 0.3);
        b.yaw = b.aimYaw = b.lookYaw = +yaw; b.dormant = mode === 'dead' || mode === 'bind' ? 'idle' : mode === 'live' ? null : mode; if (mode === 'live') { b.alerted = true; b.state = 'patrol'; b.timer = 99; } if (mode === 'lost') { b.dormant = null; b.alerted = true; b.state = 'search'; b.timer = 0.5; b.path = null; b.lastKnown = V(+lx, 0, +lz); b.lastSeen = -99; } if (mode === 'flankout') { b.dormant = null; b.alerted = true; b.seeing = true; b.state = 'investigate'; b.timer = 0.2; b.path = null; b.lastKnown = this.player.pos.clone(); } b.testKill = mode === 'dead'; b.testBind = mode === 'bind';
        b.pose(0, 0); for (let k = 0; k < 15; k++) b.prevJ[k].copy(b.J[k]); b.render(); for (const gr of b.gear || []) gr.reset();
      }
    } else {
      if (practice) this.player.spawn(LINE.x, LINE.z, LINE.yaw, -0.02);
      else if (lay) this.player.spawn(lay.start[0], lay.start[1], lay.start[2], -0.05); else this.player.spawn(0, 24.5, 0, -0.05);
      if (TOUR) for (const b of this.bots) b.dormant = 'walk';
    }
    // 떠도는 자세의 위상: 생명마다 다르다. 고정 시점은 그 자리에서 정해서 같은 시점은 늘 같게 찍힌다
    this.vm.holdPhase = v ? ((v.pos[0] * 12.9898 + v.pos[1] * 78.233) % 37 + 37) % 37 : this.rng() * 37;
    this.tourI = 0;
    this.post?.resetExposure();
    this.spawnPos = this.player.pos.clone(); this.firedSinceSpawn = false;
    if (this.buyOpen) this.closeBuy(false);
  }

  // ---------------- 사격 ----------------
  playerShot() {
    const vm = this.vm, p = this.player, r = this.rng;
    const def = vm.def;
    const origin = vm.muzzleWorld.clone();
    const dir = vm.dirWorld.clone();
    const spread = def.spread * (1 + (1 - vm.ads) * 0.8 + Math.hypot(p.vel.x, p.vel.z) * 0.25);
    dir.x += r.gauss() * spread; dir.y += r.gauss() * spread; dir.z += r.gauss() * spread; dir.normalize();
    // 몸에서 총구까지 벽이 있으면 그 벽에 맞는다
    const chest = V(p.pos.x, p.eyeSmooth + p.eyeHeight - 0.05, p.pos.z);
    const toM = origin.clone().sub(chest); const lm = toM.length();
    let start = origin;
    const block = this.level.raycast(chest, toM.normalize(), lm, true);
    if (block) start = chest;
    const hitL = this.level.bulletRay(start, dir, 200);
    const hitR = this.range?.hitTest(start, dir, hitL ? hitL.dist : 200) || null;
    this.firedSinceSpawn = true;
    let best = null, bestBot = null;
    for (const b of this.bots) { const h = b.hitTest(start, dir, hitL ? hitL.dist : 200); if (h && (!best || h.dist < best.dist)) { best = h; bestBot = b; } }
    this.stats.shotsFired++;
    const now = this.time;
    if (bestBot) {
      this.stats.hits++;
      const killed = bestBot.damage(best.part, dir, best.point, now, vm.current === 'rifle' ? def.damage : 1);
      this.fx.impact(best.point, dir.clone().negate(), 'body', dir);
      this.sound.play('bodyHit', { pos: best.point, listener: this.listener(), gain: MIX.bodyHitBot, zone: this.level.zoneAt(best.point.x, best.point.z) });
      if (killed) { this.stats.kills++; }
    } else if (hitR && hitR.target.kind !== 'paper') {
      // 철판: 판에서 멈추고 울린다(납이 튄 자국은 range.js가 판에 그린다)
      this.range.hit(hitR);
      this.fx.impact(hitR.point, hitR.normal, 'metal', dir);
      this.sound.play('steel_ring', { pos: hitR.point, listener: this.listener(), gain: MIX.impact.gain * 1.4, zone: 'outdoor' });
    } else if (hitL) {
      // 종이 표적은 구멍만 남기고 탄은 뒤로 지나간다
      if (hitR) this.range.hit(hitR);
      this.fx.hole(hitL.point, hitL.normal, hitL.mat);
      this.fx.impact(hitL.point, hitL.normal, hitL.mat, dir);
      const im = { metal: 'metal', wood: 'wood', gravel: 'gravel', water: 'gravel', cloth: 'gravel', rubber: 'gravel', fence: 'metal' }[hitL.mat] || 'concrete';
      this.sound.play('impact_' + im, { pos: hitL.point, listener: this.listener(), gain: MIX.impact.gain, zone: this.level.zoneAt(hitL.point.x, hitL.point.z), occluded: hitL.dist > 3 && !this.level.lineClear(chest, hitL.point.clone().addScaledVector(hitL.normal, 0.1)) });
    }
    // 봇: 총성 듣기, 탄이 가까이 지나가면 제압
    this.notifyBots(p.pos, start, dir, hitL ? hitL.dist : 150, now);
    // 총구 화염, 탄피, 반동, 소리. 총구가 벽 너머로 나가 있으면(벽에 바짝 붙어 쏨) 화염의 빛은 벽 이쪽에 둔다
    const lightPos = block ? chest.clone().addScaledVector(toM, Math.max(0, block.dist - 0.08)) : null;
    this.fx.muzzleFlash(origin, dir, vm.current === 'rifle' ? 'rifle' : 'pistol', 'player', lightPos);
    vm.ejectCasing(this.fx, p.vel);
    // 반동. 소총은 총마다의 성격(weapons.js RIFLES[id].kick, 반동 묶음 2026-12-05): 몸의 흔들림과 밀림, 조준이 올라가는 양, 옆 쏠림과 떠돎.
    //  권총은 이전 그대로다. 난수를 쓰는 차례는 둘 다 같다(올림 하나, 옆 하나)
    const KK = vm.current === 'rifle' ? def.kick : null, DEG = Math.PI / 180;
    p.shotKick(this.settings.shake * (KK ? KK.cam : 0.8), KK ? KK.push : 1);
    if (KK) {
      p.aimPitch += (KK.climb[0] + r() * (KK.climb[1] - KK.climb[0])) * DEG * (1 - vm.ads * 0.3);
      p.aimYaw += (-KK.drift + (r() - 0.5) * 2 * KK.wander) * DEG;   // aimYaw는 왼쪽이 +다
    } else {
      // 총이 위로 튀며 조준이 조금 올라간다
      p.aimPitch += (0.009 + r() * 0.009) * def.recoil * (1 - vm.ads * 0.3);
      p.aimYaw += (r() - 0.5) * 0.014 * def.recoil;
    }
    vm.stress = Math.min(1, vm.stress + 0.08);
    const gm = vm.current === 'rifle' ? MIX.rifle : MIX.pistol;
    this.sound.play(vm.current === 'rifle' ? def.sound || 'rifle' : 'pistol', { gain: gm.gain * (vm.current === 'rifle' ? def.loud || 1 : 1), send: gm.send });
    this.sound.duck(0.15, 1.6); this.sound.agc(gm.agc, gm.agcRecover);
  }

  // 플레이어의 총성과 탄길을 봇에게 알린다(총성 듣기, 탄이 가까이 지나가면 제압). 검사 (v)도 이 길로 탄을 지나가게 한다
  notifyBots(from, start, dir, maxD, now) {
    for (const b of this.bots) {
      if (!b.alive) continue;
      b.hear(from, 45, now);
      const c = b.chest; const t = c.clone().sub(start).dot(dir);
      // 탄이 실제로 지나간 구간(맞은 거리까지)에서만 제압한다. 벽에 막힌 탄은 벽 너머의 봇을 제압하지 않는다
      if (t > 0 && t < maxD + 0.3) { const d = start.clone().addScaledVector(dir, t).distanceTo(c); if (d < 1.6) b.suppress(0.25 + 0.4 * (1 - d / 1.6), now); }
    }
  }

  botShot(bot, m, dir) {
    const p = this.player, r = this.rng;
    this.stats.botShots++;
    const hitL = this.level.bulletRay(m, dir, 150);
    const maxD = hitL ? hitL.dist : 150;
    // 플레이어 원기둥과의 교차
    let hitP = false;
    if (p.alive) {
      const a = V(p.pos.x, p.pos.y + 0.15, p.pos.z), b = V(p.pos.x, p.pos.y + 1.7 - p.crouch * 0.5, p.pos.z);
      const res = rayCapsule(m, dir, a, b, 0.3);
      if (res !== null && res < maxD) hitP = true;
      // 근접 통과음
      const c = V(p.pos.x, p.pos.y + 1.4, p.pos.z); const t = c.clone().sub(m).dot(dir);
      // 스치는 탄: 소리는 탄이 지나간 자리에서 나고(전에는 재생 위치가 없어 좌우가 없었다), 몸이 움찔한다(3단계 ③)
      if (!hitP && t > 0 && t < maxD) { const pass = m.clone().addScaledVector(dir, t), d = pass.distanceTo(c); if (d < 2.2) { this.sound.play('snap', { pos: pass, listener: this.listener(), gain: MIX.snap * (1 - d / 2.4), send: 0.2 }); p.nearMiss(pass, d); } }
    }
    if (hitP) {
      this.stats.playerHits++;
      bot.hitPlayer = true;   // 명중 뒤 확인(difficulty.js assess)
      p.hp -= DIFF.playerDamage.base + r() * DIFF.playerDamage.spread;
      p.hit(dir, Math.min(1, Math.max(0, 1 - p.hp / 100)));
      this.hitFx = 1;
      this.sound.play('bodyHit', { gain: MIX.bodyHitSelf, send: 0.1 });
      this.sound.duck(0.2, 1.2);
      if (p.hp <= 0 && p.alive) { p.die(this.rng); this.deadAt = this.time; this.stats.deaths++; }
    } else if (hitL) {
      this.fx.hole(hitL.point, hitL.normal, hitL.mat);
      this.fx.impact(hitL.point, hitL.normal, hitL.mat, dir);
      const dl = hitL.point.distanceTo(p.pos);
      if (dl < 25) this.sound.play('impact_' + ({ metal: 'metal', wood: 'wood', gravel: 'gravel' }[hitL.mat] || 'concrete'), { pos: hitL.point, listener: this.listener(), gain: MIX.impact.near, zone: this.level.zoneAt(hitL.point.x, hitL.point.z) });
    }
    const L = this.listener();
    const occ = !this.level.lineClear(V(p.pos.x, p.pos.y + 1.4, p.pos.z), m);
    // 봇의 총구가 플레이어에게서 가려져 있으면 빛도 작게 둔다(그림자가 없어 벽 너머 바닥까지 비추지 않게)
    this.fx.muzzleFlash(m, dir, 'rifle', 'bot', null, occ ? 0.15 : 1);
    const B = MIX.botRifle, d = this.sound.play('rifle', { pos: m, listener: L, gain: B.gain, zone: this.level.zoneAt(m.x, m.z), occluded: occ, send: B.send });
    if (d !== undefined && d < B.agcNear) { this.sound.duck(0.35, 1.0); this.sound.agc(B.agc + (1 - B.agc) * d / B.agcNear, B.agcRecover); }
    for (const b of this.bots) if (b !== bot) b.hear(m, 30, this.time, true);
  }

  listener() { return { pos: this.camera.position, yaw: this.player.bodyYaw }; }

  // ---------------- 갱신 ----------------
  frame(now) {
    if (this.contextLost) return;   // 그래픽 장치를 잃으면 그리기를 멈춘다(로딩 화면에 알림)
    requestAnimationFrame((t) => this.frame(t));
    let dt = (now - this.last) / 1000; this.last = now;
    if (this.perf) this.perf.frames.push(dt * 1000);
    if (this.phase === 'playing') this.frames.add(dt * 1000);
    this.tick(Math.min(dt, 0.05));
  }

  // 한 프레임. 실시간에서는 frame()이, 수동 시계에서는 __bc.step()이 부른다
  tick(dt) {
    this.lastDt = dt;
    this.time += dt;
    // 성능 측정 중이면 프레임마다 CPU 쪽 시간을 나눠 적는다: 갱신 전체, 봇, 봇의 길 짜기, 그리기 제출(4단계 ①)
    const pf = this.perf, t0 = pf ? performance.now() : 0; this.planMs = 0; this.botMs = 0;
    if (this.phase === 'playing') this.update(dt);
    const t1 = pf ? performance.now() : 0;
    // 교전 표(3단계 ④, aiaudit 'duel')는 수천 판을 수동 시계로 돌리므로 화면을 그리지 않는다. 게임의 상태는 update에서 모두 정해진다
    if (!this.noRender) this.renderFrame(dt);
    if (pf) pf.cpu.push([t1 - t0, this.botMs, this.planMs, performance.now() - t1, this.renderer.info.programs?.length || 0, this.renderer.info.memory.geometries, this.renderer.info.memory.textures, this.player?.alive ? 1 : 0, +Math.hypot(this.player?.vel.x || 0, this.player?.vel.z || 0).toFixed(1), +(this.vm?.ads || 0).toFixed(1), this.stats.deaths, this.stats.playerHits, this.stats.shotsFired, this.phase, this.post.sceneTris || 0, this.post.sceneCalls || 0, +this.player.pos.x.toFixed(1), +this.player.pos.z.toFixed(1), +this.player.bodyYaw.toFixed(2), this.level.insideBuilding(this.player.pos.x, this.player.pos.z) ? 1 : 0, this.fx.particles.length, +this.fx.puffCover(this.camera).toFixed(2)]);
    this.input.endFrame();
  }

  update(dt) {
    const p = this.player, vm = this.vm, inp = this.input, S = this.settings;
    this.playTime += dt;
    if (TOUR) this.tourDrive(dt);
    // 입력 → 무기
    const closedKey = this.buyClosedKey; this.buyClosedKey = null;
    // 시험 경로와 키 잠금 중(Esc가 브라우저를 거치지 않고 페이지로 온다)에는 Esc로 직접 일시정지하고 마우스 잠금을 푼다. 그 밖에는 브라우저가 마우스 잠금을 풀고 pointerlockchange가 일시정지한다.
    //  쓰러져 있는 동안(다시 서기 전 2.4초)에도 멈춘다(검사 (키3) ⓐ). 시험 경로도 fs=1이면 실제와 같이 kbLocked일 때만 이 길을 탄다(검사 (키3) ②)
    if (inp.pressed('Escape') && ((TEST && !Q.has('fs')) || this.kbLocked) && closedKey !== 'Escape' && !this.buyOpen && this.phase === 'playing') { if (!TEST) document.exitPointerLock?.(); this.pause(); }
    if (p.alive) {
      if (inp.pressed('KeyB') && closedKey !== 'KeyB') this.openBuy();
      if (this.buyOpen && !this.canBuy()) this.closeBuy();
      if (inp.pressed('KeyR')) vm.startReload();
      if (!this.buyOpen) {
        if (inp.pressed('Digit1')) vm.requestSwitch('rifle');
        if (inp.pressed('Digit2')) vm.requestSwitch('pistol');
        if (inp.wheel) vm.requestSwitch(vm.current === 'rifle' ? 'pistol' : 'rifle');
      }
      vm.triggerHeld = inp.lmb && !this.buyOpen;
    } else vm.triggerHeld = false;
    const prevPos = p.pos.clone();
    p.update(dt, this.time, inp, S, vm);
    this.distance += prevPos.distanceTo(p.pos);
    const ct = p.cameraTransform(this.time, S);
    this.lastCT = ct;
    this.camera.position.copy(ct.pos); this.camera.quaternion.copy(ct.quat);
    // 벽까지 거리 (총 내리기)
    const aq = p.aimQuat(this.time);
    const aimDir = V(0, 0, -1).applyQuaternion(aq);
    const wh = this.level.raycast(ct.pos, aimDir, 1.2, true);
    let wallDist = wh ? wh.dist : 2;
    for (const b of this.bots) if (b.alive) { const h = b.hitTest(ct.pos, aimDir, 1.0); if (h) wallDist = Math.min(wallDist, h.dist + 0.2); }
    // 위협: 앞에 보이는 봇(15 m 안, 시선에서 40° 안, 가리는 것 없음)을 보면 사람처럼 0.3~0.7초 뒤에 총을 든다.
    // 15 m는 근접전 훈련장의 교전 거리다. 넓은 화각의 가슴 카메라에서 20 m 밖의 사람은 키가 화면의 5% 남짓이라
    // 든 총에 가려 보이지 않고, 그러면 총을 든 이유가 화면에 없다(마당 장면, 22.7 m의 봇).
    // 0.1초마다 한 번 본다(시선 검사 비용). 반응 시간은 게임의 난수를 쓰지 않는다(다른 난수의 순서를 바꾸지 않게)
    this.threatT = (this.threatT ?? 0) - dt;
    if (this.threatT <= 0) {
      this.threatT = 0.1;
      let seen = false;
      if (p.alive) for (const b of this.bots) {
        if (!b.alive) continue;
        const c = b.chest, to = c.clone().sub(ct.pos), d = to.length();
        if (d > 15 || d < 0.3 || to.dot(aimDir) < d * Math.cos(0.7)) continue;
        if (this.level.lineClear(ct.pos, c)) { seen = true; break; }
      }
      if (!seen) this.threatSince = null;
      else if (this.threatSince == null) {
        const h = Math.sin(this.time * 12.9898 + 78.233) * 43758.5453;
        this.threatSince = this.time; this.threatDelay = 0.3 + 0.4 * (h - Math.floor(h));
      }
    }
    this.threat = this.threatSince != null && this.time - this.threatSince >= this.threatDelay;
    vm.update(dt, this.time, {
      threat: this.threat,
      // 파쿠르 중에는 두 손으로 짚으니 총을 화면 아래로 내린다(stow). 조준과 사격은 막는다
      anchor: ct.pos, aimQuat: aq, ads: inp.rmb && p.alive && !p.pk, sprint: p.sprinting ? 1 : 0, wallDist, stow: !!p.pk, plant: p.pkHand,
      camQuat: ct.quat, aimYawOff: p.aimYaw - p.bodyYaw, aimPitchOff: p.aimPitch - p.camPitch, shake: ct.shake, camRecoil: ct.recoil,
      camYawVel: p.yawVel, camPitchVel: p.pitchVel, vy: p.vel.y, hits: this.stats.playerHits, exertion: p.exertion, moving: p.moving, stepPhase: p.stepPhaseFrac || 0, roll: ct.roll, level: this.level,
      foot: p.footIndex || 0, speed: Math.hypot(p.vel.x, p.vel.z), crouch: p.crouch,
    });
    if (p.alive && vm.tryFire(dt, !p.pk)) this.playerShot();
    // 개머리판과 손이 총에서 받은 힘의 반작용이 가슴(카메라)을 민다(carry.js). 카메라 사격 반동의 출처다
    // 소총은 몸이 받는 반작용의 몫을 총마다 정한다(weapons.js RIFLES kick.react). 총이 화면에서 튀는 크기는 그대로 두고 카메라의 흔들림만 바꾼다
    { const re = vm.carry.takeReaction(); if (p.alive) p.recoilReaction(re.rot, re.pos, this.settings.shake * (vm.current === 'rifle' ? vm.def.kick?.react ?? 1 : 1)); }
    if (inp.pressed('KeyR') && vm.ammo === 0 && !vm.reload) vm.startReload();
    // 봇
    { const tb = performance.now(); for (const b of this.bots) if (!b.off) b.update(dt, this.time); this.botMs = performance.now() - tb; }
    this.level.update(this.time, dt);
    this.range?.update(dt);
    // 사격 연습에서는 예비 탄창이 줄지 않는다
    if (this.mode === 'practice') { vm.state.rifle.spare = Math.max(vm.state.rifle.spare, WEAPONS.rifle.spareMags); vm.state.pistol.spare = Math.max(vm.state.pistol.spare, WEAPONS.pistol.spareMags); }
    this.fx.cameraQuat = this.camera.quaternion;
    this.fx.update(dt);
    // 이벤트 → 소리
    this.handleEvents();
    // 승패
    if (!p.alive && this.deadAt !== null && this.time - this.deadAt > 2.4) { this.reset(); this.post.resetExposure(); }
    if (this.mode !== 'practice' && this.wonAt == null && this.bots.every(b => !b.alive)) this.wonAt = this.time;
    if (this.wonAt != null && this.time - this.wonAt > 2.8 && VIEW === null && !TOUR) this.win();
    // 소리 갱신
    this.sound.update(dt, { zone: this.level.zoneAt(p.pos.x, p.pos.z), yawVel: p.yawVel, speed: Math.hypot(p.vel.x, p.vel.z), exertion: p.exertion, wounded: p.wound > 0 });
  }

  handleEvents() {
    const p = this.player, L = this.listener();
    for (const e of p.events) {
      if (e.type === 'step') {
        // 걸음의 크기, 장비가 스칠 확률, 봇이 듣는 거리는 걸음 종류 표(player.js GAIT, 크기는 MIX의 같은 이름 칸)가 정한다
        const g = MIX.step[e.gait] * (1 - e.crouch * 0.5);
        this.sound.play('step_' + e.mat, { gain: g, send: MIX.step.send });
        if (this.rng() < GAIT[e.gait].rustleP) this.sound.play('rustle', { gain: MIX.rustle[e.gait], send: 0.1, delay: this.rng() * 0.05 });
        // 플레이어 발소리를 봇이 듣는다
        for (const b of this.bots) b.hear(p.pos, e.hear, this.time);
      } else if (e.type === 'land') {
        this.sound.play('step_' + e.mat, { gain: MIX.step.land + e.strength * MIX.step.landK, send: MIX.step.send }); this.sound.play('rustle', { gain: MIX.rustle.land });
        for (const b of this.bots) b.hear(p.pos, 4 + e.strength * 6, this.time);
      } else if (e.type === 'jump') {
        // 디딤발이 바닥을 차는 소리와 장비가 출렁이는 소리
        this.sound.play('step_' + e.mat, { gain: MIX.step.jump, send: 0.2, rate: 1.1 }); this.sound.play('rustle', { gain: MIX.rustle.move, delay: 0.04 });
        for (const b of this.bots) b.hear(p.pos, 5, this.time);
      }
      else if (e.type === 'vault') {
        // 손바닥과 무릎이 장애물을 짚는 소리와 장비가 부딪는 소리. 봇이 듣는다
        const m = e.mat === 'metal' || e.mat === 'fence' ? 'metal' : e.mat === 'gravel' ? 'gravel' : 'concrete';
        this.sound.play('step_' + m, { gain: e.phase === 'hands' ? MIX.step.vaultHands : MIX.step.vaultFeet, send: 0.2, rate: 1.2 + this.rng() * 0.15 });
        this.sound.play('rustle', { gain: MIX.rustle.move, send: 0.1, delay: 0.03 });
        for (const b of this.bots) b.hear(p.pos, 6, this.time);
      }
      else if (e.type === 'death') { this.sound.play('bodyFall', { gain: MIX.bodyFall, send: 0.3, delay: 0.5 }); }
    }
    p.events.length = 0;
    for (const e of this.vm.events) {
      // 재장전 단계의 소리는 총마다 다른 표(audio.js RELOAD_SND)에서 온다. 측정(npm run audio)도 같은 표를 쓴다
      const RL = MIX.reload, map = { dry: ['dry', RL.dry], switch: ['rustle', MIX.rustle.switch] };
      if (e.kind) for (const [snd, gain, delay = 0] of reloadSounds(e.kind, e.type)) this.sound.play(snd, { gain, send: RL.hand, delay });
      if (map[e.type]) this.sound.play(map[e.type][0], { gain: map[e.type][1], send: RL.send });
      if (e.type === 'switch') this.sound.play('magIn', { gain: RL.switchMag, send: 0.1, delay: 0.15 });
      if (e.type === 'magDrop') this.sound.play('tink_' + (e.mat === 'metal' ? 'metal' : e.mat === 'gravel' || e.mat === 'water' ? 'gravel' : 'concrete'), { gain: MIX.reload.magDrop, rate: 0.55, send: 0.2 });
    }
    this.vm.events.length = 0;
    for (const e of this.events) {
      if (e.type === 'botStep') { const d = e.pos.distanceTo(p.pos); if (d < 22) this.sound.play('step_' + e.mat, { pos: e.pos, listener: L, gain: MIX.step.bot, zone: this.level.zoneAt(e.pos.x, e.pos.z), occluded: !this.level.lineClear(this.camera.position, e.pos.clone().add(V(0, 0.4, 0))) }); }
      if (e.type === 'botDown') this.sound.play('bodyFall', { pos: e.pos, listener: L, gain: MIX.bodyFall, zone: this.level.zoneAt(e.pos.x, e.pos.z) });
    }
    this.events.length = 0;
  }

  win() {
    this.phase = 'won';
    const t = this.playTime, m = Math.floor(t / 60), s = Math.floor(t % 60);
    $('end-text').innerHTML = `상대 네 명을 모두 제압했습니다.<br>소요 시간 ${m}분 ${s}초 · 발사 ${this.stats.shotsFired}발 · 피격 ${this.stats.playerHits}회`;
    this.updateReports();
    this.show('end');
    if (!TEST) document.exitPointerLock?.();
  }

  // 렌즈 기울기(투영에만 건다): 가슴 카메라의 렌즈 축은 몸통 정면보다 LENS_TILT만큼 아래를 본다. 총·탄·조준(aimQuat)과 카메라 회전은 그대로이고
  //  그려지는 창만 아래로 기운다. 총을 들어 겨누면(경계, 조준) 가슴이 펴져 렌즈가 몸통 정면으로 돌아온다
  applyLensTilt(dt) {
    const vm = this.vm, c = this.camera;
    const a = vm ? Math.min(1, Math.max(0, vm.alert)) : 0, raise = a * a * (3 - 2 * a);
    const want = this.tiltOverride ?? (vm ? LENS_TILT * (1 - raise) * (1 - Math.min(1, vm.ads)) : LENS_TILT);
    if (this.lensTilt === undefined || this.tiltOverride !== undefined) this.lensTilt = want;
    else this.lensTilt += (want - this.lensTilt) * (1 - Math.exp(-Math.max(0, dt) * 7));
    c.updateProjectionMatrix();
    if (this.lensTilt) { c.projectionMatrix.multiply(TILT_M.makeRotationX(this.lensTilt)); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); }
  }

  renderFrame(dt) {
    const P = this.post.params, p = this.player;
    if (this.phase !== 'playing' && this.phase !== 'paused' && this.phase !== 'won') {
      // 메뉴 뒤 배경: 시작 위치의 정지 화면
      const ct = p.cameraTransform(this.time, this.settings);
      this.camera.position.copy(ct.pos); this.camera.quaternion.copy(ct.quat);
      for (const b of this.bots) b.render();
    }
    this.applyLensTilt(dt);
    this.sky.position.copy(this.camera.position);
    this.sky.material.uniforms.uTime.value = this.time;
    // 후처리 매개변수
    const S = this.settings;
    const speed = Math.hypot(p.vel.x, p.vel.z);
    const shutter = Math.min(1, dt * 30);
    P.blurVec.set(-p.yawVel * 0.016 * shutter, p.pitchVel * 0.022 * shutter);
    // 흔들림 속도도 번짐에 반영
    P.blurVec.x += -p.camShake.v.y * 0.0006; P.blurVec.y += p.camShake.v.x * 0.0006;
    if (P.blurVec.length() > 0.05) P.blurVec.setLength(0.05);
    P.zoomBlur = Math.min(0.012, speed * 0.0018) * shutter;
    P.blur = S.blur;
    P.flash = 0;
    this.hitFx = Math.max(0, this.hitFx - dt * 2.5); P.hit = this.hitFx;
    P.rim.set(Math.sin(p.camShake.x.y * 0.02) * 0.02 * S.shake, -p.camShake.x.x * 0.0004 * S.shake);
    this.deadFade = !p.alive ? Math.min(1, this.deadFade + dt * 0.5) : Math.max(0, this.deadFade - dt * 2);
    P.dead = this.deadFade;
    P.q = Math.min(1, 0.12 + P.blurVec.length() * 25 + speed * 0.04);
    P.key = 0.28;   // 노출 목표. 화면값 중앙값을 레퍼런스(81) 가까이 둔다(85). 0.275(77)에서는 하늘을 6.0배로 밝힌 뒤 문간 장면의 실내가 기준선보다 어두웠고(A/B 라운드 28) 0.30으로 올렸다. 넓은 번짐(post.js uVeil)을 더한 뒤 실제 카메라처럼 글레어가 낀 화면을 측광한 만큼 0.28로 내렸다
    // 조준경 시점을 먼저 그린다: 본 화면에서 접안렌즈 셰이더가 이 상을 읽는다
    const vm = this.vm, cull = (cam, fn) => this.withBotsCulled(cam, fn);
    // 가늠자로 조준하면 가늠자 고리가 렌즈 앞 5 cm에 온다. 렌즈 앞 흐림(post.js defocus)과 같은 얇은 렌즈 식으로 착란원을 구해
    // 배경 위로 번지는 가까운 층으로 흐린다(post.js nearField). 착란원이 defocus의 상한(0.017)을 넘을 때만 켠다
    P.nearR = 0; P.nearZ = 0;
    const RF = vm.models.rifle;
    if (vm.optic === 'iron' && vm.current === 'rifle' && RF.group.visible && !this.vmView) {
      RF.group.updateWorldMatrix(true, false); this.camera.updateMatrixWorld();
      const z = -RF.group.localToWorld(this._nearP.copy(RF.iron.rear)).applyMatrix4(this.camera.matrixWorldInverse).z;
      const coc = NEAR_K * 0.0035 * Math.max(0, 1 / Math.max(z, 0.02) - 1 / 0.4);
      P.nearR = Math.min(0.08, coc) * THREE.MathUtils.smoothstep(coc, 0.014, 0.03); P.nearZ = z * 1.8;
    }
    // 살펴보기용(테스트): __bc.vmView({az, el, d, side})로 총과 손을 다른 각도에서 본다
    if (this.vmView && !this.vmView.fp) {
      const c = this.vmView, t = new THREE.Vector3();
      (c.side === 'L' ? vm.handL : vm.handR).localToWorld(t.set(0, -0.01, -0.06));
      const yaw = this.player.bodyYaw + (c.az || 0), el = c.el || 0, d = c.d || 0.3;
      this.camera.position.set(t.x + Math.sin(yaw) * Math.cos(el) * d, t.y + Math.sin(el) * d, t.z + Math.cos(yaw) * Math.cos(el) * d);
      this.camera.lookAt(t);
    }
    // 입은 사람의 위팔(뷰모델 빛 가림)을 이번 프레임의 팔꿈치로 옮긴다
    if (vm.elbowW) setBodyArms(this.camera, vm.elbowW, vm.shoulderW);
    // 손가락 캡슐(맞닿음 가림)도 이번 프레임의 손 자리로 옮긴다. 뷰모델을 숨기면 끈다
    if (vm.handCapsW) setHandCaps(this.camera, vm.handCapsW, vm.hidden);
    const gt = this.gt; gt.beginFrame(this.perf ? this.perf.cpu.length : 0); gt.mark('조준경');
    this.scope.update(this.scene, this.camera, vm, vm.nodes, cull);
    // 조준경 패스가 이번 프레임의 장면 행렬을 이미 갱신했으면 본 화면 패스는 다시 갱신하지 않는다(장면 전체를 한 번 더 훑는 비용)
    const auto = this.scene.matrixWorldAutoUpdate;
    if (this.probe.on && !this.scope.rendered) this.scene.updateMatrixWorld();
    if (this.scope.rendered || this.probe.on) this.scene.matrixWorldAutoUpdate = false;
    // 뷰모델의 반사 프로브: 면 하나(처음과 다시 시작 때는 여섯 면). 화염이 켜진 동안은 멈춘다
    gt.mark('반사');
    this.probe.update(this.scene, this.envScene, vm, vm.nodes, cull, this.fx.flashes.length > 0);
    if (this.vmView && this.vmView.raw) { this.renderer.setRenderTarget(null); this.renderer.render(this.scene, this.camera); }   // 살펴보기용: 렌즈와 센서 효과 없이
    else cull(this.camera, () => this.post.render(this.scene, this.camera, dt));
    this.scene.matrixWorldAutoUpdate = auto;
    gt.mark('녹화 표시');
    this.osd.draw(this.playTime, true);
    gt.endFrame();
  }

  // ---------------- 성능 측정용 순회 ----------------
  // 봇 단위 컬링: 봇 부품(한 명에 49개)은 관절 위치로 바로 놓여 부품별 컬링을 꺼 두었고, 그래서 화면 밖에서도 매 패스 그려졌다
  // (조준경 패스 그리기 호출 약 250번 중 196번). 패스의 절두체와 봇 하나를 감싸는 구를 견주어 밖이면 그 패스 동안만 통째로 숨긴다
  withBotsCulled(cam, fn) {
    const fr = this._cullFr || (this._cullFr = new THREE.Frustum()), m = this._cullM || (this._cullM = new THREE.Matrix4());
    cam.updateMatrixWorld();
    fr.setFromProjectionMatrix(m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const prev = this.bots.map((b) => [b.group.visible, b.blob.visible]);
    for (const b of this.bots) if (b.group.visible && !fr.intersectsSphere(b.bounds())) { b.group.visible = false; b.blob.visible = false; }
    try { fn(); } finally { this.bots.forEach((b, i) => { b.group.visible = prev[i][0]; b.blob.visible = prev[i][1]; }); }
  }

  tourDrive(dt) {
    const route = [[0, 16], [-7.5, 3.6], [-7.5, -0.9], [-9, -4.3], [-9, -5.8], [-8, -7.4], [-6, -9.5], [-2, -13.6], [3.7, -11], [5.3, -11], [8, -9.5], [8, -7.4], [8, -5.8], [8, -4.3], [8, -0.4], [8, 1.0], [6, 1.6], [3.3, 1.8], [0, 8], [-8, 8], [-12, 12], [0, 16]];
    const p = this.player, tgt = route[this.tourI % route.length];
    const dx = tgt[0] - p.pos.x, dz = tgt[1] - p.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.8) this.tourI++;
    const want = Math.atan2(-dx, -dz);
    const err = angDiff(want, p.aimYaw);
    this.input.dx += -err * 6 / (0.0021 * this.settings.sens);
    this.input.dx = Math.max(-40, Math.min(40, this.input.dx));
    this.input.virtual = { keys: new Set(Math.abs(err) < 0.7 ? ['KeyW'] : []) };
  }

  // ---------------- 테스트·측정 API (읽기 전용 + 측정) ----------------
  api() {
    const g = this;
    return {
      ready: false,
      bake() { return g.bake || null; },
      // 형상 도구가 만든 삼각형 수와 한 프레임에 그린 삼각형 수(살펴보기용)
      geo() { return { wearTris: g.level.wearTris, byKey: g.level.wearStat, worn: g.level.wornStat, boxes: g.level.specs.length }; },
      // 형상 점검: 재질별로 [법선이 면의 실제 방향과 어긋난 삼각형, 넓이가 0인 삼각형, 전체 삼각형]. 법선이 뒤집히면 조도 볼륨을 물체 안쪽에서 읽어 면이 검게 나온다
      normals() {
        const out = {}, keyOf = new Map(Object.entries(g.level.mats).map(([k, m]) => [m, k]));
        g.level.group.traverse((o) => {
          const ge = o.geometry; if (!o.isMesh || !ge || !ge.index || !ge.attributes.aWear) return;
          const p = ge.attributes.position.array, n = ge.attributes.normal.array, ix = ge.index.array;
          let bad = 0, zero = 0;
          for (let t = 0; t < ix.length; t += 3) {
            const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
            const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
            const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx, gl = Math.hypot(gx, gy, gz);
            if (gl < 1e-12) { zero++; continue; }
            const d = (gx * (n[a] + n[b] + n[c]) + gy * (n[a + 1] + n[b + 1] + n[c + 1]) + gz * (n[a + 2] + n[b + 2] + n[c + 2])) / (3 * gl);
            if (!(d > 0.2)) bad++;
          }
          const k = keyOf.get(o.material) || '?'; const e = out[k] || (out[k] = [0, 0, 0]); e[0] += bad; e[1] += zero; e[2] += ix.length / 3;
        });
        return out;
      },
      // 피격과 제압 검사(3단계 ③): 카메라의 실제 방향, 소리 재생 기록, 봇 탄을 플레이어에게 쏘기
      cam() { const c = g.lastCT; return c ? { yaw: c.yaw, pitch: c.pitch, roll: c.roll } : null; },
      soundLog(on = true) {
        if (!g._sndLog) { g._sndLog = []; const orig = g.sound.play.bind(g.sound); g.sound.play = (name, o = {}) => { if (g._sndOn) g._sndLog.push({ name, t: g.time, pos: o.pos ? [o.pos.x, o.pos.y, o.pos.z] : null, gain: o.gain ?? 1 }); return orig(name, o); }; }
        const out = g._sndLog.slice(); g._sndOn = on; g._sndLog.length = 0; return out;
      },
      // ang: 플레이어 몸 방향에서 반시계로 잰 쏘는 자리(0 앞, π/2 왼쪽), dist: 거리, miss: 탄이 가슴에서 옆으로 비껴가는 거리(0이면 맞는다)
      shootPlayer(ang = 0, dist = 12, miss = 0) {
        const p = g.player, y = p.bodyYaw + ang;
        const c = V(p.pos.x, p.pos.y + 1.25 - p.crouch * 0.4, p.pos.z);
        const m = V(c.x - Math.sin(y) * dist, c.y + 0.1, c.z - Math.cos(y) * dist);
        const d = c.clone().sub(m); d.y = 0; const side = V(-d.z, 0, d.x).normalize();
        const dir = c.clone().addScaledVector(side, miss).sub(m).normalize();
        g.botShot(g.bots[0], m, dir);
        return { m: [m.x, m.y, m.z], dir: [dir.x, dir.y, dir.z] };
      },
      layoutStats() { return { prepMs: g.layoutPrepMs, ms: g.layoutMs, round: g.round, cost: g.layoutCost }; },
      traceStats() { const t = g.level.trace; return t ? { ms: t.ms, tris: t.N, nodes: t.nodes } : null; },
      triStats() {
        const L = g.level, keyOf = new Map(Object.entries(L.mats).map(([k, m]) => [m, k])), out = {}; let notId = 0;
        L.group.traverse((o) => { if (!o.isMesh) return; const k = keyOf.get(o.material) || '?' + (o.name || o.material.type) + (o.isInstancedMesh ? '*' + o.count : ''); const n = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); out[k] = (out[k] || 0) + n; o.updateMatrixWorld(); if (!o.matrixWorld.equals(new THREE.Matrix4())) notId++; });
        return JSON.stringify({ out, notId });
      },
      // 탄의 가림 검사(2026-11-18): 한 시점에서 레벨의 보이는 형상만 핀홀 카메라로 거리 버퍼에 그리고, 같은 화소의 광선을
      // 탄이 쓰는 충돌 상자(level.raycast)로 쏴서 두 거리를 견준다. 보이는 면이 먼저면 '뚫림'(보이는 물체를 탄이 지나감),
      // 충돌 상자가 먼저면 '막힘'(보이는 빈틈에서 탄이 멈춤)이다. 재질 키별로 센다
      bulletMatch({ x, y, z, yaw = 0, pitch = 0, w = 160, h = 90, fov = 80, maxD = 25, skip = [] } = {}) {
        const L = g.level, R = g.renderer;
        const keys = Object.keys(L.mats), idOf = new Map(keys.map((k, i) => [L.mats[k], i + 1]));
        // 표에 없는 재질(나무, 원경 건물 등)은 메시 이름이나 재질 이름으로 따로 센다
        L.group.traverse((o) => { if (o.isMesh && !idOf.has(o.material)) { const nm = '?' + (o.name || o.material.name || o.material.type) + (o.isInstancedMesh ? '*' : ''); keys.push(nm); idOf.set(o.material, keys.length); } });
        const vs = `varying vec3 vW; void main(){ vec4 p = vec4(position, 1.0);
#ifdef USE_INSTANCING
 p = instanceMatrix * p;
#endif
 vec4 w = modelMatrix * p; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
        const fs = 'uniform vec3 uO; uniform float uId; varying vec3 vW; void main(){ gl_FragColor = vec4(distance(vW, uO), uId, 0.0, 1.0); }';
        const mats = new Map(), saved = [];
        L.group.traverse((o) => {
          if (!o.isMesh) return;
          const id = idOf.get(o.material) || 0, key = id ? keys[id - 1] : '?';
          saved.push([o, o.material, o.visible]);
          if (skip.includes(key)) { o.visible = false; return; }
          let m = mats.get(id);
          if (!m) { m = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, side: THREE.DoubleSide, uniforms: { uO: { value: new THREE.Vector3(x, y, z) }, uId: { value: id } } }); mats.set(id, m); }
          o.material = m;
        });
        const cam = new THREE.PerspectiveCamera(fov * h / w, w / h, 0.02, maxD * 2);
        cam.position.set(x, y, z); cam.rotation.set(pitch, yaw, 0, 'YXZ'); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
        const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, depthBuffer: true });
        const prevT = R.getRenderTarget(), prevC = new THREE.Color(); R.getClearColor(prevC); const prevA = R.getClearAlpha();
        const sc = new THREE.Scene(), parent = L.group.parent; sc.add(L.group);
        R.setRenderTarget(rt); R.setClearColor(0x000000, 1); R.clear(); R.render(sc, cam);
        const buf = new Float32Array(w * h * 4); R.readRenderTargetPixels(rt, 0, 0, w, h, buf);
        R.setRenderTarget(prevT); R.setClearColor(prevC, prevA); parent.add(L.group);
        for (const [o, m, v] of saved) { o.material = m; o.visible = v; }
        for (const m of mats.values()) m.dispose(); rt.dispose();
        const o = new THREE.Vector3(x, y, z), d = new THREE.Vector3();
        const out = { rays: 0, solid: 0, pass: {}, block: {}, passN: 0, blockN: 0, samples: [] };
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const k = (j * w + i) * 4, dv0 = buf[k], id = Math.round(buf[k + 1]);
          const dv = dv0 > 0 ? dv0 : Infinity;
          d.set((i + 0.5) / w * 2 - 1, (j + 0.5) / h * 2 - 1, 0.5).unproject(cam).sub(o).normalize();
          const hc = L.bulletRay(o, d, maxD, true), dc = hc ? hc.dist : Infinity;
          out.rays++;
          if (dv > maxD && dc > maxD) continue;
          out.solid++;
          const tol = 0.1 + 0.015 * Math.min(dv, dc);
          if (dv + tol < dc) { const key = keys[id - 1] || '?'; out.pass[key] = (out.pass[key] || 0) + 1; out.passN++; if (out.samples.length < 400) out.samples.push(['pass', key, +(o.x + d.x * dv).toFixed(2), +(o.y + d.y * dv).toFixed(2), +(o.z + d.z * dv).toFixed(2), +(dc - dv).toFixed(2)]); }
          else if (dc + tol < dv) { const key = hc.mat || '?'; out.block[key] = (out.block[key] || 0) + 1; out.blockN++; if (out.samples.length < 400) out.samples.push(['block', key, +(o.x + d.x * dc).toFixed(2), +(o.y + d.y * dc).toFixed(2), +(o.z + d.z * dc).toFixed(2), +(Math.min(dv, 99) - dc).toFixed(2)]); }
        }
        return out;
      },
      // 조도 볼륨을 한 점에서 읽는다(검사와 살펴보기용)
      light(x, y, z) { return probeLight(g.renderer, x, y, z); },
      state() {
        const p = g.player, vm = g.vm;
        if (!p) return { phase: g.phase };
        const d = vm.dirWorld;
        return {
          phase: g.phase, kbLocked: !!g.kbLocked, kills: g.bots.filter(b => !b.alive).length,
          player: { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.bodyYaw, pitch: p.camPitch, gunYaw: Math.atan2(-d.x, -d.z), gunPitch: Math.asin(Math.max(-1, Math.min(1, d.y))), hp: p.hp, alive: p.alive, weapon: vm.current, ammo: vm.ammo, reloading: !!vm.reload, crouch: p.crouch, aimYaw: p.aimYaw, aimPitch: p.aimPitch, alert: vm.alert, threat: !!g.threat,
            speed: Math.hypot(p.vel.x, p.vel.z), vy: p.vel.y, onGround: p.onGround, sprinting: p.sprinting, ads: vm.ads, parkour: p.pk ? p.pk.plan.kind : null,
            // 검사용: 카메라 높이, 총구와 왼손의 화면 위치(투영 좌표 -1~1, 어안 왜곡 전), 왼손이 짚은 자리
            eye: g.camera.position.y,
            gunNdc: (() => { const v = vm.muzzleWorld.clone().project(g.camera); return [v.x, v.y]; })(),
            gripNdc: (() => { const v = new THREE.Vector3(); vm.gunHolder.getWorldPosition(v); v.project(g.camera); return [v.x, v.y]; })(),
            handL: vm.handLWorld ? (() => { const v = vm.handLWorld.clone().project(g.camera); return { x: vm.handLWorld.x, y: vm.handLWorld.y, z: vm.handLWorld.z, ndc: [v.x, v.y, v.z], planted: !!vm.planted }; })() : null },
          bots: g.bots.map(b => ({ x: b.pos.x, y: b.pos.y, z: b.pos.z, alive: b.alive, state: b.state })),
          mode: g.mode, buyOpen: !!g.buyOpen, primary: vm.primary, spare: vm.state[vm.current].spare,
          stats: { ...g.stats }, radPerPixel: 0.0021 * g.settings.sens * (1 - vm.ads * 0.35),
          // 렌더러 이름은 한 번만 묻는다: gl.getParameter는 GPU를 기다리게 해서 매번 부르면 측정이 끊김을 만든다
          renderer: g.rendererName ??= (() => { const gl = g.renderer.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; })(),
        };
      },
      // 자동 플레이 도우미: 다음 목표 방향만 계산한다 (조작은 실제 입력으로)
      autoplan() {
        const p = g.player, vm = g.vm, L = g.level;
        if (!p.alive) return { mode: 'idle' };
        const m = vm.muzzleWorld.clone();
        const eye = g.camera.position.clone();
        const alive = g.bots.filter(b => b.alive);
        if (!alive.length) return { mode: 'idle' };
        let best = null;
        for (const b of alive) {
          const dist = b.pos.distanceTo(p.pos);
          if (dist > 45) continue;
          for (const [pt, kind] of [[b.chest, 'chest'], [b.headPos, 'head']]) {
            if (L.lineClear(eye, pt) && L.lineClear(m, pt)) { if (!best || dist < best.dist) best = { b, pt, dist, kind }; break; }
          }
        }
        if (best) {
          const d = best.pt.clone().sub(m);
          const dir = d.clone().normalize();
          const hl = L.raycast(m, dir, d.length() + 0.5);
          return { mode: 'engage', yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)), dist: best.dist, clear: !hl || hl.dist > d.length() - 0.3, strafe: 0, bot: best.b.idx };
        }
        // 이동: 가장 가까운 봇까지의 경로
        alive.sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos));
        const tgt = alive[0];
        const start = L.nearestNode(p.pos.x, p.pos.z, p.pos.y), goal = L.nearestNode(tgt.pos.x, tgt.pos.z, tgt.pos.y, false);
        const path = start && goal ? L.path(start, goal) : null;
        let wp = path && path.length ? path[0] : { x: tgt.pos.x, z: tgt.pos.z, y: tgt.pos.y };
        if (path) for (let i = Math.min(path.length - 1, 3); i >= 0; i--) { const n = path[i]; if (L.walkable({ x: p.pos.x, y: p.pos.y, z: p.pos.z }, n)) { wp = n; break; } }
        if (Math.hypot(wp.x - p.pos.x, wp.z - p.pos.z) < 0.4 && path && path[1]) wp = path[1];
        // 막힘 감지
        g._stuck = g._stuck || { t: g.time, x: p.pos.x, z: p.pos.z, side: 0 };
        if (g.time - g._stuck.t > 1.5) { const mv = Math.hypot(p.pos.x - g._stuck.x, p.pos.z - g._stuck.z); g._stuck = { t: g.time, x: p.pos.x, z: p.pos.z, side: mv < 0.4 ? (Math.random() < 0.5 ? -1 : 1) : 0 }; }
        const dx = wp.x - p.pos.x, dz = wp.z - p.pos.z;
        return { mode: g._stuck.side ? 'engage' : 'travel', yaw: Math.atan2(-dx, -dz), pitch: -0.08, dist: Math.hypot(dx, dz), clear: false, strafe: g._stuck.side };
      },
      // 조준경 상태: 상을 그리는지, 그린 횟수, 카메라와 사출동공의 어긋남(m)
      scope() { const s = g.scope; return { on: s.on, frames: s.frames, pupilOffset: s.pupilOffset, axialOffset: s.axialOffset, size: s.size, calls: s.calls, tris: s.tris, cpu: s.cpu, ads: g.vm.ads, weapon: g.vm.current }; },
      scopeSkip(b) { g.scope.skip = !!b; },
      // 전체 소리 크기(검사 (소1)): 설정 값, 마지막 이득 노드의 값, 그 노드가 출력에 이어졌는지
      soundVol() { const s = g.sound; return { setting: g.settings.vol, gain: s.vol ? s.vol.gain.value : NaN, routed: !!(s.vol && s.ctx) }; },
      // 소총 조준기를 바꾼다(성능 측정용. 설정에 저장하지 않는다)
      setOptic(m) { g.settings.optic = m === 'iron' ? 'iron' : 'scope'; g.vm.setOptic(g.settings.optic); },
      // 소총 조준기(조준경 빼기와 가늠자 묶음, 2026-11-25): 고른 조준기, 보이는 조준기, 가늠자 구멍 중심과 가늠쇠 끝의 카메라 좌표(m, -z가 앞),
      // 총구 방향과 화면 가운데(카메라 앞)의 각(°)
      optic() {
        const vm = g.vm, R = vm.models.rifle; vm.root.updateMatrixWorld(true); g.camera.updateMatrixWorld();
        const inv = new THREE.Matrix4().copy(g.camera.matrixWorld).invert();
        const cam = (p) => { const v = R.group.localToWorld(p.clone()).applyMatrix4(inv); return [v.x, v.y, v.z].map((x) => +x.toFixed(5)); };
        const f = new THREE.Vector3(0, 0, -1).applyQuaternion(g.camera.getWorldQuaternion(new THREE.Quaternion()));
        const d = new THREE.Vector3(0, 0, -1).applyQuaternion(R.muzzle.getWorldQuaternion(new THREE.Quaternion()));
        return { optic: vm.optic, scopeVisible: R.scope.group.visible, ironVisible: R.iron.group.visible, ads: vm.ads, weapon: vm.current,
          rear: cam(R.iron.rear), post: cam(R.iron.post), muzzleDeg: +(Math.acos(Math.min(1, f.dot(d))) * 180 / Math.PI).toFixed(4) };
      },
      // 충돌 상자 목록과 플레이어 옮기기(검사와 살펴보기용)
      boxes() { return g.level.boxes.map(b => ({ min: b.min, max: b.max, mat: b.mat, thin: !!b.thin, cover: !!b.cover })); },
      vmView(c) { g.vmView = c || null; },
      // 살펴보기용: 렌즈 기울기를 덮어쓴다(rad). null이면 게임 값
      camTilt(v) { g.tiltOverride = v ?? undefined; return g.lensTilt; },
      // 살펴보기용: 총 자세 값을 덮어쓴다({ low: { p: [x,y,z], r: [숙임,돌림,기울임] }, alert, carry, handle, handleW })
      vmTune(o) { g.vm.tune = o || null; },
      // 사격 연습과 소총 세 종(2026-12-05, 검사 (연1)(연2)(무1)~(무3))
      range() { return g.range ? g.range.info() : null; },
      // 총구에서 점 q로 총이 향하게 몸과 총의 방향을 돌린다(검사가 몇 번 되풀이해 맞춘다)
      aimAt(q) {
        const p = g.player, m = g.vm.muzzleWorld, d = g.vm.dirWorld, to = V(q[0] - m.x, q[1] - m.y, q[2] - m.z).normalize();
        let dy = Math.atan2(-to.x, -to.z) - Math.atan2(-d.x, -d.z); dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const dp = Math.asin(Math.max(-1, Math.min(1, to.y))) - Math.asin(Math.max(-1, Math.min(1, d.y)));
        p.aimYaw += dy; p.bodyYaw += dy; p.aimPitch += dp; p.camPitch += dp;
        return [dy, dp];
      },
      rifles() {
        const out = {};
        for (const [k, R] of Object.entries(g.vm.rifles)) {
          R.group.updateMatrixWorld(true);
          const inv = R.group.matrixWorld.clone().invert(), bb = new THREE.Box3();
          R.group.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); bb.union(o.geometry.boundingBox.clone().applyMatrix4(inv.clone().multiply(o.matrixWorld))); } });
          const s = RIFLES[k], mz = R.muzzle.position;
          out[k] = { name: s.name, interval: s.interval, mag: s.mag, spare: s.spareMags, recoil: s.recoil, damage: s.damage, frontZ: bb.min.z, muzzle: [mz.x, mz.y, mz.z], boreY: 0.072, hg: R.hg };
        }
        return out;
      },
      selectRifle(id) { g.vm.setPrimary(id, true); if (g.vm.current !== 'rifle') g.vm.setWeapon('rifle'); return g.vm.primary; },
      // 살펴보기용: 손가락 맞닿음 가림의 세기(0이면 끈다, 1이 게임 값)
      handOcc(k) { handUniforms.uHandK.value = k; },
      // 살펴보기용: 장갑 먼지와 닳음(세기, 문턱, 평균 보정, 솔기 반폭)
      gloveDust(v) { if (v) gloveDust.value.set(...v); return gloveDust.value.toArray(); },
      // 살펴보기용: 장갑의 결 반사(원래 값의 배수, 거칠기)와 매끈한 판의 정반사(거칠기, F0)
      gloveTune(o) {
        const m = g.vm.gloveMat; if (!m.userData.sh0) m.userData.sh0 = m.sheenColor.clone();
        if (o) { if (o.sheen != null) m.sheenColor.copy(m.userData.sh0).multiplyScalar(o.sheen); if (o.sheenR != null) m.sheenRoughness = o.sheenR; if (o.gR != null) gloveSpec.value.x = o.gR; if (o.gF0 != null) gloveSpec.value.y = o.gF0; }
        return { sheen: m.sheenColor.toArray(), sheenR: m.sheenRoughness, gSpec: gloveSpec.value.toArray() };
      },
      // 살펴보기용: vmLight의 흰 종이가 몸 가림을 받을지(1) 말지(0). 몸 가림이 손에서 빼는 빛의 몫을 잰다
      whiteBody(on) { const w = g._whiteCard; if (w) w.userData.bc.uBody.value = on ? 1 : 0; return !!w; },
      vmGrip(o) { g.vm.tuneGrip(o || null); },
      // 검사용(왼손 파지법 묶음, 2026-11-24): 지금 든 총 기준(총 좌표)으로 두 손의 손등 방향(back), 손가락 방향(dir), 손바닥 가운데(palm)
      vmHands() {
        const vm = g.vm, mdl = vm.models[vm.current]; if (!mdl) return null;
        vm.root.updateMatrixWorld(true);
        const inv = new THREE.Matrix4().copy(mdl.group.matrixWorld).invert(), gq = mdl.group.getWorldQuaternion(new THREE.Quaternion()).invert();
        const r = (v) => [v.x, v.y, v.z].map((x) => +x.toFixed(3)), out = { weapon: vm.current };
        for (const [k, h] of [['R', vm.handR], ['L', vm.handL]]) {
          const q = gq.clone().multiply(h.getWorldQuaternion(new THREE.Quaternion()));
          out[k] = { back: r(new THREE.Vector3(0, 1, 0).applyQuaternion(q)), dir: r(new THREE.Vector3(0, 0, -1).applyQuaternion(q)), palm: r(h.localToWorld(new THREE.Vector3(0, -0.019, -0.055)).applyMatrix4(inv)) };
        }
        // 개머리판 끝(카메라 = 가슴 기준, m). 검사 (받3)이 재서 적는다(조건은 아니다)
        if (BUTT[vm.current]) out.butt = r(vm.root.worldToLocal(mdl.group.localToWorld(BUTT[vm.current].clone())));
        return out;
      },
      // 검사용(파지법 묶음, 2026-11-29, 검사 (자1)): 지금 든 총의 총구 방향(총 좌표 −z)을 카메라 기준으로
      vmBore() { const vm = g.vm, mdl = vm.models[vm.current]; if (!mdl) return null; vm.root.updateMatrixWorld(true); const q = vm.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(mdl.group.getWorldQuaternion(new THREE.Quaternion())); const d = new THREE.Vector3(0, 0, -1).applyQuaternion(q); return [d.x, d.y, d.z].map((x) => +x.toFixed(4)); },
      // 살펴보기용: 지금 프레임의 팔(카메라 기준 어깨, 팔꿈치, 손목, m)
      vmArms() { const a = g.vm.armsCam; if (!a) return null; const r = (v) => [v.x, v.y, v.z].map((x) => +x.toFixed(3)); const f = (k, w) => ({ s: r(a[k].shoulder), e: r(a[k].elbow), w: r(w), ik: +a[k].ik.toFixed(2), reach: +a[k].reach.toFixed(3), near: +a[k].near.toFixed(3) }); const D = g.vm.armsDrawn, dr = (k) => ({ s: r(D[k].s), e: r(D[k].e), w: r(D[k].w), up: D[k].up, upper: +D[k].s.distanceTo(D[k].e).toFixed(3), fore: +D[k].e.distanceTo(D[k].w).toFixed(3) }); return { R: { ...f('R', a.wR), drawn: dr('R') }, L: { ...f('L', a.wL), drawn: dr('L') } }; },
      // 검사용: 그린 소매의 굵기(m). 소매 형상의 단면에서 축을 지나는 가장 긴 폭(주름 포함)을 길이 방향 자리마다 잰다. 팔꿈치 공의 지름도 함께
      vmArmSize() {
        const vm = g.vm, w = (m, t) => {
          const p = m.geometry.attributes.position, B = 72, rb = new Float32Array(B);
          for (let i = 0; i < p.count; i++) { if (Math.abs(p.getY(i) - t) > 0.012) continue; const x = p.getX(i), z = p.getZ(i), k = Math.floor(((Math.atan2(z, x) / (2 * Math.PI)) + 1) * B) % B; rb[k] = Math.max(rb[k], Math.hypot(x, z)); }
          let mx = 0; for (let k = 0; k < B / 2; k++) mx = Math.max(mx, rb[k] + rb[k + B / 2]); return +mx.toFixed(4);
        };
        const eg = vm.elR.geometry; eg.computeBoundingBox(); const eb = eg.boundingBox;
        return { fore: { wrist: w(vm.foreL, 0.92), mid: w(vm.foreL, 0.3), elbow: w(vm.foreL, 0.04) }, foreR: { wrist: w(vm.foreR, 0.92), mid: w(vm.foreR, 0.3) },
          upper: { elbow: w(vm.upL, 0.92), mid: w(vm.upL, 0.5) }, upperR: { mid: w(vm.upR, 0.5) }, elbowBall: +Math.max(eb.max.x - eb.min.x, eb.max.z - eb.min.z).toFixed(4) };
      },
      // 검사용: 총의 화면 위치(총구, 총 원점, 두 손목)와 월드에 고정한 점(배경)의 화면 위치. 투영 좌표(-1~1, 어안 왜곡 전).
      //  set이 참이면 지금 카메라 앞 8 m의 점을 배경 점으로 기억한다(그 뒤로는 카메라가 돈 만큼 그 점이 화면에서 움직인다)
      vmScreen(set) {
        const cam = g.camera, vm = g.vm, pr = (v) => { const q = v.clone().project(cam); return [+q.x.toFixed(5), +q.y.toFixed(5)]; };
        if (set) g.refPt = cam.position.clone().add(new THREE.Vector3(0, 0, -8).applyQuaternion(cam.quaternion));
        const grip = new THREE.Vector3(); vm.gunHolder.getWorldPosition(grip);
        return { muzzle: pr(vm.muzzleWorld), grip: pr(grip), wristR: pr(vm.handR.localToWorld(new THREE.Vector3(0, 0, 0.042))), wristL: pr(vm.handL.localToWorld(new THREE.Vector3(0, 0, 0.042))), bg: g.refPt ? pr(g.refPt) : null, shots: g.stats.shotsFired, time: g.time };
      },
      // 검사용: 지금 시점에서 총·손·소매가 받는 빛을 선형 HDR(노출과 센서 곡선 전)로 잰다. vmLightStats 참고
      vmLight(o) { return vmLightStats(g, o || {}); },
      // 살펴보기용: 총·손·소매 재질 값을 덮어쓴다({ env, spec, albedo, rough }). null이면 되돌린다
      vmMat(o) { return vmMatOverride(g, o); },
      // 살펴보기용: 렌즈+센서 패스의 유니폼을 바꾼다(예: { uDofK: 0.00028 }으로 실제 렌즈 값의 초점 흐림)
      // 살펴보기: 렌즈·센서(mCam)와 압축(mCodec) 단계의 값, 렌더 타깃 화소 배수(rtPix)를 바꾼다
      postTune(o) {
        const P = g.post, U = P.mCam.uniforms, C = P.mCodec.uniforms;
        if (o) { for (const k in o) { if (U[k]) U[k].value = o[k]; else if (C[k]) C[k].value = o[k]; } if (o.rtPix) { P.rtPix = o.rtPix; P.setSize(P.w, P.h, P.scale); } }
        return { uDofK: U.uDofK.value, uFocus: U.uFocus.value, uAOAmt: U.uAOAmt.value, rtPix: P.rtPix, rt: [P.rtScene.width, P.rtScene.height] };
      },
      // 불러오기 비용: 총의 자기 가림 굽기(ms)
      // 뷰모델 반사 프로브를 켜고 끈다(살펴보기와 비교용). 품질 설정을 다시 적용하면 원래대로 돌아간다
      probe(on) { g.probe.attach(g.vm.nodes, !!on); return { on: g.probe.on, mats: g.probe.mats.length }; },
      loadStats() { return { selfOccMs: g.vm.selfOccMs, probe: g.probe.stats }; },
      // 검사용: 절두체 컬링을 끄고 장면 전체를 한 번 그려, 그 전후의 GPU 지오메트리 수를 돌려준다. 로딩 예열이 정점 버퍼를 다 올렸으면 같다
      geoCheck() {
        const R = g.renderer, before = R.info.memory.geometries, culled = [], prevT = R.getRenderTarget();
        g.scene.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
        R.setRenderTarget(g.post.rtScene); R.render(g.scene, g.camera); R.setRenderTarget(prevT);
        for (const o of culled) o.frustumCulled = true;
        return { before, after: R.info.memory.geometries };
      },
      // 살펴보기와 검사용: 레벨 재질마다 반사율(텍스처의 선형 평균 × 색, 셰이더의 때와 얼룩 전). [R, G, B]
      levelAlbedo() {
        const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        const out = {};
        for (const [k, m] of Object.entries(g.level.mats)) {
          if (!m || !m.color) continue;
          let a = [1, 1, 1];
          const img = m.map && m.map.image;
          if (img && img.getContext) {
            const d = img.getContext('2d').getImageData(0, 0, img.width, img.height).data, s = [0, 0, 0];
            let n = 0;
            for (let i = 0; i < img.width * img.height; i += 7) { for (let c = 0; c < 3; c++) s[c] += lin(d[i * 4 + c]); n++; }
            a = s.map((x) => x / n);
          }
          out[k] = a.map((x, c) => +(x * [m.color.r, m.color.g, m.color.b][c]).toFixed(3));
        }
        return out;
      },
      place(x, z, yaw, pitch = 0) { g.player.spawn(x, z, yaw, pitch); g.player.crouchToggle = false; return { x: g.player.pos.x, y: g.player.pos.y, z: g.player.pos.z }; },
      scopeDiag() {
        const names = new Map([[g.level.group, 'level'], ...g.vm.nodes.map((o) => [o, 'viewmodel']), [g.sky, 'sky']]);
        g.bots.forEach((b, i) => { for (const k of ['grp', 'group', 'root', 'mesh']) if (b[k] && b[k].isObject3D) names.set(b[k], 'bot' + i); });
        if (g.fx) for (const [k, v] of Object.entries(g.fx)) if (v && v.isObject3D) names.set(v, 'fx.' + k);
        return { scope: g.scope.diag(g.scene, names), main: { calls: g.post.sceneCalls, tris: g.post.sceneTris } }; },
      // 품질 점검(4단계 ①): 메뉴의 품질 고르기를 실제 UI 경로로 바꾸고, 그리는 일의 양(레벨 삼각형, 켜진 형광등, 조준경 해상도, 렌더 배율)을 읽는다
      programIds() { return (g.renderer.info.programs || []).map((p) => p.id); },
      setQuality(q) { const el = document.getElementById('set-quality'); el.value = q; el.dispatchEvent(new Event('change')); return g.settings.quality; },
      // 성능 조사용(테스트 진입 경로에서만): 게임 객체를 그대로 돌려준다
      game() { return TEST ? g : null; },
      renderInfo() {
        let tris = 0; g.level.group.traverse((o) => { if (o.isMesh && o.visible) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); });
        return { quality: g.settings.quality, levelTris: Math.round(tris), lights: g.level.fixtures.filter((f) => f.light.visible).length, scope: g.scope.size, scale: SCALE[g.settings.quality], programs: g.renderer.info.programs?.length };
      },
      perfStart(o = {}) { g.perf = { frames: [], cpu: [], t0: performance.now(), d0: g.distance }; g.gt.on = !!o.gpu; g.gt.done = []; },
      perfStop() { const r = g.perf; g.perf = null; g.gt.on = false; return { gpu: g.gt.done.map(([i, t, p]) => [i - 1, t, p]), frames: r.frames.slice(2), cpu: r.cpu.slice(1), seconds: (performance.now() - r.t0) / 1000, renderScale: SCALE[g.settings.quality], canvas: `${innerWidth}x${innerHeight}`, distance: g.distance - r.d0 }; },
      // 재장전 소리는 총 넷의 빈 탄창 재장전 시각표(weapons.js reloadTimeline)로 렌더링한다
      // 빈 탄창 자리 검사((탄1), 2026-12-06): 총마다 탄창을 뺀 채, 탄창 윗면 가운데와 그 앞뒤 15 mm 자리 아래에서 위(총 좌표 +y)로 광선을 쏘아
      //  처음 닿는 높이를 탄창 윗면 높이와 함께 돌려준다(총 좌표, m). 보이지 않는 부품(빠진 탄창, 꺼 둔 조준기)은 빼고 잰다.
      //  광선은 탄창이 들어가는 방향(magAxis, 없으면 총 좌표 +y)으로 쏜다. 권총은 손잡이 축이다(손잡이가 15° 뒤로 누워 있어 똑바로 위로 쏘면 뒷벽에 바로 닿는다)
      magWell() {
        const out = {}, list = { ...g.vm.rifles, pistol: g.vm.models.pistol }, rc = new THREE.Raycaster();
        for (const [k, mdl] of Object.entries(list)) {
          const grp = mdl.group, vis = mdl.mag.visible;
          mdl.mag.visible = true; mdl.mag.position.copy(mdl.magPos); mdl.mag.rotation.set(0, 0, 0); grp.updateMatrixWorld(true);
          const inv = grp.matrixWorld.clone().invert(), v = new THREE.Vector3(), pts = [];
          mdl.mag.traverse((o) => { if (!o.isMesh) return; const m = inv.clone().multiply(o.matrixWorld), pa = o.geometry.attributes.position; for (let i = 0; i < pa.count; i++) pts.push(v.fromBufferAttribute(pa, i).applyMatrix4(m).clone()); });
          const top = Math.max(...pts.map((p) => p.y)), near = pts.filter((p) => p.y > top - 0.006), zc = (Math.min(...near.map((p) => p.z)) + Math.max(...near.map((p) => p.z))) / 2;
          mdl.mag.visible = false;
          // 총 그룹 자신은 숨어 있어도 잰다(들지 않은 총). 그 아래의 숨은 부품(빠진 탄창, 꺼 둔 조준기)만 뺀다
          const meshes = []; grp.traverse((o) => { if (!o.isMesh) return; for (let a = o; a && a !== grp; a = a.parent) if (!a.visible) return; meshes.push(o); });
          const hits = [-0.015, 0, 0.015].map((dz) => {
            const ax = (mdl.magAxis || new THREE.Vector3(0, 1, 0)).clone().normalize();
            const o = new THREE.Vector3(0, top, zc + dz).addScaledVector(ax, -0.08).applyMatrix4(grp.matrixWorld), d = ax.clone().transformDirection(grp.matrixWorld);
            rc.set(o, d); rc.far = 1; const h = rc.intersectObjects(meshes, false)[0];
            return h ? +h.point.clone().applyMatrix4(inv).y.toFixed(4) : null;
          });
          mdl.mag.visible = vis;
          out[k] = { magTop: +top.toFixed(4), z: +zc.toFixed(4), hits };
        }
        return out;
      },
      // 렌더링한 소리 하나(captured)를 일반 배열로 돌려준다(scripts/wav.mjs가 WAV로 쓴다)
      captured(name) { const x = g.sound.captured?.[name]; return x ? Array.from(x) : null; },
      async audioTest(o = {}) { if (typeof o.capture === 'string') o = { ...o, capture: new RegExp(o.capture) }; return g.sound.offlineStats({ shapes: true, ...o, reloads: Object.fromEntries(['carbine', 'akm', 'scar', 'pistol'].map((k) => [k, reloadTimeline(k === 'pistol' ? WEAPONS.pistol : RIFLES[k], true)])) }); },
      // 수동 시계에서 1/60초짜리 프레임을 n번 진행한다 (입력은 그 사이에 실제 이벤트로 넣는다)
      // 봇의 관절 15개와 발 디딤 상태(검사 (r)(s)용, 2단계 ②)
      vmAim() { const m = g.vm.muzzleWorld, d = g.vm.dirWorld; return { m: [m.x, m.y, m.z], d: [d.x, d.y, d.z] }; },
      ground(x, z, y) { const h = g.level.groundHeight(x, z, y, 0.05, 0.42); return h; },
      // 봇 판단 검사(3단계 ①, scripts/aiaudit 쪽): src/aiaudit.js의 측정을 부른다
      ai(name, opts = {}) { return AIAUDIT[name](g, opts); },
      botJ(i) { const b = g.bots[i]; return { J: b.J.map(v => [v.x, v.y, v.z]), pos: [b.pos.x, b.pos.y, b.pos.z], alive: b.alive, speed: b.speed }; },
      // 봇 소총의 그린 두 끝(총 메시의 앞뒤 끝), 쓰러진 뒤의 물리 막대 두 끝, 멜빵 길이(검사 (봇총1), 2026-12-07)
      botGun(i) {
        const b = g.bots[i], gun = b.gun; gun.updateMatrixWorld(true);
        let z0 = Infinity, z1 = -Infinity;
        gun.traverse((m) => { if (!m.isMesh) return; m.geometry.computeBoundingBox(); const bb = m.geometry.boundingBox; z0 = Math.min(z0, m.position.z + bb.min.z); z1 = Math.max(z1, m.position.z + bb.max.z); });
        const w = (z) => { const v = gun.localToWorld(new THREE.Vector3(0, 0.03, z)); return [v.x, v.y, v.z]; };
        const R = b.ragdoll;
        return { back: w(z1), front: w(z0), len: z1 - z0, phys: R ? [[R.gun.a.x, R.gun.a.y, R.gun.a.z], [R.gun.b.x, R.gun.b.y, R.gun.b.z]] : null, sling: b.parts.sling.scale.y, alive: b.alive };
      },
      step(n = 1) { if (!MANUAL) return null; for (let i = 0; i < n; i++) g.tick(1 / 60); return { time: g.time, phase: g.phase, playerHits: g.stats.playerHits, shotsFired: g.stats.shotsFired }; },
    };
  }
}

// 총·손·소매(뷰모델)를 이루는 객체와 재질
function vmParts(g) { return g.vm.nodes; }
function vmMaterials(g) {
  const s = new Set();
  for (const o of vmParts(g)) o.traverse((c) => { if (c.isMesh && c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => s.add(m)); });
  return [...s];
}

// 검사용 측정: 지금 카메라로 장면을 네 번 그린다. ① 선형 HDR 색 ② 모든 면의 법선 ③ 뷰모델만의 법선 ④ 뷰모델만, 흰 종이(반사율 1, 정반사 없음)로.
// ①을 ④로 나누면 화소마다 '그 자리에 떨어진 빛 가운데 카메라로 돌아온 비율'(실효 반사율)이 나온다. 조명과 노출에 상관없이 재질의 응답만 남는다.
// 실제 검은 폴리머·아노다이징은 확산 반사율 4~6%에 비스듬한 면의 정반사가 더해지고, 짙은 장갑 천은 5~8%, 올리브색 소매는 8~15%쯤이다.
// 뷰모델 화소는 면의 방향(위·옆·아래, 월드 기준)으로도 나누고, 같은 화면에서 위를 향한 바닥(뷰모델 밖, 화면 아래쪽 절반)의 밝기도 함께 낸다(노출과 센서 곡선 전의 값)
// only: 재질 이름 목록('polymer,steel')을 주면 그 재질이 보이는 화소만 센다(다른 뷰모델 부품은 깊이만 쓰고 표시만 남긴다)
// ring: 뷰모델 실루엣 바깥으로 화면 폭의 ringFrac 안에 드는 장면 화소의 밝기. '총이 둘레보다 밝게 뜨는가'를 잰다
// rgb: 채널별 실효 반사율(색 ÷ 흰 종이)의 중앙값. 빛의 색이 지워지므로 재질이 제 색을 지키는지 본다
// ringCard: 장면 전체를 몸 가림 없는 흰 종이로 한 번 더 그려 둘레가 받는 빛(ringCard)과 둘레의 실효 반사율(ringRefl)을 낸다
// noLamps: 형광등(점광원)을 끄고 잰다. 뷰모델과 둘레가 받는 빛 가운데 형광등 몫을 가린다
// solo: only와 함께 주면 고르지 않은 뷰모델 부품을 모든 그림에서 숨긴다(소매에 덮인 장갑의 판도 재려고. 실효 반사율은 같은 빛의 흰 종이로 나눈 값이라 재질의 응답은 그대로다)
// panel: 장갑 판의 이름(hands.js GLOVE_PANELS의 key)을 주면 그 판의 화소만 센다(정점의 판 번호 aPanel. 다른 판은 깊이를 쓰고 표시만 남긴다). 결과의 panel이 그 이름을 돌려준다
function vmLightStats(g, { scale = 0.5, only = null, ringFrac = 0.06, ringCard = false, noLamps = false, solo = false, panel = null } = {}) {
  const R = g.renderer, cam = g.camera, scene = g.scene;
  const w = Math.max(16, Math.floor(innerWidth * scale)), h = Math.max(16, Math.floor(innerHeight * scale));
  const mk = () => new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, depthBuffer: true });
  const rtC = mk(), rtN = mk(), rtM = mk(), rtW = mk(), rtA = ringCard ? mk() : null;
  const prevT = R.getRenderTarget(), prevO = scene.overrideMaterial, prevCC = R.getClearColor(new THREE.Color()), prevCA = R.getClearAlpha();
  const nm = new THREE.MeshNormalMaterial();
  // 흰 종이도 뷰모델과 같은 몸 가림(body)을 받는다. 나눈 값에는 빛이 지워지고 재질의 응답만 남는다
  const white = g._whiteCard || (g._whiteCard = bcMaterial({ color: 0xffffff, roughness: 1, metalness: 0, specularIntensity: 0, envMapIntensity: 0 }, { grime: 0, physical: true, body: true }));
  const parts = new Set(vmParts(g));
  // 뷰모델이 아닌 메시만 숨긴다. 장면의 자식(레벨 묶음)을 통째로 숨기면 그 안의 형광등(점광원)까지 꺼져
  // 흰 종이가 형광등 직접광 없이 그려졌다(2026-11-15, 실내 실효 반사율이 2~3배 부풀었다)
  const inVm = (o) => { for (let a = o; a; a = a.parent) if (parts.has(a)) return true; return false; };
  const hid = [], lampsOff = [];
  if (noLamps) scene.traverse((o) => { if (o.isPointLight && o.visible) { lampsOff.push(o); o.visible = false; } });
  const whiteNB = ringCard ? (g._whiteCardNB || (g._whiteCardNB = bcMaterial({ color: 0xffffff, roughness: 1, metalness: 0, specularIntensity: 0, envMapIntensity: 0 }, { grime: 0, physical: true }))) : null;
  const hideRest = () => scene.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.visible && !inVm(o)) { hid.push(o); o.visible = false; } });
  const pIdx = panel == null ? -1 : GLOVE_PANELS.findIndex((p) => p.key === panel);
  try {
    if (solo && only) { const names = only.split(','); for (const p of parts) p.traverse((m) => { if (m.isMesh && m.visible && !names.includes(m.material.name)) { hid.push(m); m.visible = false; } }); }
    R.setClearColor(0x000000, 0);
    R.setRenderTarget(rtC); R.clear(); R.render(scene, cam);
    scene.overrideMaterial = nm;
    R.setRenderTarget(rtN); R.clear(); R.render(scene, cam);
    if (rtA) { scene.overrideMaterial = whiteNB; R.setRenderTarget(rtA); R.clear(); R.render(scene, cam); scene.overrideMaterial = nm; }
    hideRest();
    const swap = [];
    if (only) {
      // 고르지 않은 부품은 알파 0.25로 표시만 남긴다(색은 세지 않고, 둘레 고리에서는 뷰모델로 뺀다)
      const names = only.split(','), hide = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0.25, blending: THREE.NoBlending });   // NoBlending이면 불투명 대기열에 남고 알파가 그대로 써진다
      scene.overrideMaterial = null;
      // panel을 주면 판 번호가 없는 형상(장갑이 아닌 부품, 판 번호를 넣기 전의 빌드)은 고른 판으로 세지 않는다
      const sel = (m) => panel == null ? nm : m.geometry.attributes.aPanel && pIdx >= 0 ? panelMask(g, pIdx) : hide;
      for (const p of parts) p.traverse((m) => { if (m.isMesh) { swap.push([m, m.material]); m.material = names.includes(m.material.name) ? sel(m) : hide; } });
    }
    R.setRenderTarget(rtM); R.clear(); R.render(scene, cam);
    for (const [m, mat] of swap) m.material = mat;
    scene.overrideMaterial = white;
    R.setRenderTarget(rtW); R.clear(); R.render(scene, cam);
  } finally {
    for (const o of hid) o.visible = true;
    for (const o of lampsOff) o.visible = true;
    scene.overrideMaterial = prevO; R.setRenderTarget(prevT); R.setClearColor(prevCC, prevCA); nm.dispose();
  }
  const C = new Float32Array(w * h * 4), N = new Float32Array(w * h * 4), M = new Float32Array(w * h * 4), W = new Float32Array(w * h * 4);
  R.readRenderTargetPixels(rtC, 0, 0, w, h, C); R.readRenderTargetPixels(rtN, 0, 0, w, h, N); R.readRenderTargetPixels(rtM, 0, 0, w, h, M); R.readRenderTargetPixels(rtW, 0, 0, w, h, W);
  const A = rtA ? new Float32Array(w * h * 4) : null;
  if (rtA) { R.readRenderTargetPixels(rtA, 0, 0, w, h, A); rtA.dispose(); }
  rtC.dispose(); rtN.dispose(); rtM.dispose(); rtW.dispose();
  const q = cam.getWorldQuaternion(new THREE.Quaternion()), n = new THREE.Vector3();
  const acc = () => ({ n: 0, sum: 0, v: [] });
  const vmAll = acc(), vmUp = acc(), vmSide = acc(), vmDown = acc(), gnd = acc(), rest = acc(), ring = acc();
  const rAll = acc(), rUp = acc(), rSide = acc(), rDown = acc(), rR = acc(), rG = acc(), rB = acc(), vCard = acc(), aCard = acc(), aRefl = acc();
  // 뷰모델 전체(고른 재질 + 표시만 남긴 부품)의 실루엣을 화면 폭의 ringFrac만큼 넓힌 고리
  const full = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) full[i] = M[i * 4 + 3] > 0.1 ? 1 : 0;
  const rad = Math.max(1, Math.round(w * ringFrac)), tmp = new Uint8Array(w * h), dil = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { let c = 0; const o = y * w;
    for (let x = 0; x < Math.min(w, rad); x++) c += full[o + x];
    for (let x = 0; x < w; x++) { if (x + rad < w) c += full[o + x + rad]; if (x - rad - 1 >= 0) c -= full[o + x - rad - 1]; tmp[o + x] = c > 0 ? 1 : 0; } }
  for (let x = 0; x < w; x++) { let c = 0;
    for (let y = 0; y < Math.min(h, rad); y++) c += tmp[y * w + x];
    for (let y = 0; y < h; y++) { if (y + rad < h) c += tmp[(y + rad) * w + x]; if (y - rad - 1 >= 0) c -= tmp[(y - rad - 1) * w + x]; dil[y * w + x] = c > 0 ? 1 : 0; } }
  const add = (a, l) => { a.n++; a.sum += l; a.v.push(l); };
  const Y = (A, k) => 0.2126 * A[k] + 0.7152 * A[k + 1] + 0.0722 * A[k + 2];
  for (let i = 0; i < w * h; i++) {
    const k = i * 4, l = Y(C, k);
    if (!(l >= 0) || !isFinite(l)) continue;
    if (M[k + 3] > 0.5) {
      n.set(M[k] * 2 - 1, M[k + 1] * 2 - 1, M[k + 2] * 2 - 1).normalize().applyQuaternion(q);
      const dir = n.y > 0.5 ? 1 : n.y < -0.5 ? -1 : 0;
      add(vmAll, l); add(dir > 0 ? vmUp : dir < 0 ? vmDown : vmSide, l);
      const lw = Y(W, k);
      if (lw > 1e-5) { const r = l / lw; add(rAll, r); add(dir > 0 ? rUp : dir < 0 ? rDown : rSide, r); add(vCard, lw); }
      if (W[k] > 1e-5 && W[k + 1] > 1e-5 && W[k + 2] > 1e-5) { add(rR, C[k] / W[k]); add(rG, C[k + 1] / W[k + 1]); add(rB, C[k + 2] / W[k + 2]); }
    } else if (full[i]) {
      continue;
    } else if (N[k + 3] > 0.5) {
      add(rest, l);
      if (dil[i]) { add(ring, l); if (A) { const la = Y(A, k); add(aCard, la); if (la > 1e-5) add(aRefl, l / la); } }
      const y = Math.floor(i / w);
      if (y < h * 0.5) { n.set(N[k] * 2 - 1, N[k + 1] * 2 - 1, N[k + 2] * 2 - 1).normalize().applyQuaternion(q); if (n.y > 0.8) add(gnd, l); }
    }
  }
  const sum = (a) => { if (!a.n) return { n: 0 }; a.v.sort((x, y) => x - y); const pc = (p) => a.v[Math.min(a.v.length - 1, Math.floor(p * a.v.length))]; return { n: a.n, frac: +(a.n / (w * h)).toFixed(4), mean: a.sum / a.n, p10: pc(0.1), p50: pc(0.5), p90: pc(0.9), p99: pc(0.99) }; };
  return { w, h, vm: sum(vmAll), up: sum(vmUp), side: sum(vmSide), down: sum(vmDown), ground: sum(gnd), scene: sum(rest), ring: sum(ring), vmCard: sum(vCard), ringCard: A ? sum(aCard) : null, ringRefl: A ? sum(aRefl) : null, refl: { all: sum(rAll), up: sum(rUp), side: sum(rSide), down: sum(rDown) }, rgb: [sum(rR).p50, sum(rG).p50, sum(rB).p50], panel: pIdx >= 0 ? GLOVE_PANELS[pIdx].key : null };
}

// 판 고르기(vmLightStats의 panel): 법선 재질에 정점의 판 번호(aPanel)를 평평하게(삼각형마다 한 판) 넘겨, 고른 판이 아닌 화소는 알파 0.25로 표시만 남긴다.
// 버리지(discard) 않고 깊이를 쓰므로 앞의 다른 판에 가린 뒤쪽 화소가 고른 판으로 세지지 않는다
function panelMask(g, idx) {
  const m = g._panelMask || (g._panelMask = (() => {
    const nm = new THREE.MeshNormalMaterial(), uPanel = { value: 0 };
    nm.onBeforeCompile = (sh) => {
      sh.uniforms.uPanel = uPanel;
      sh.vertexShader = 'attribute float aPanel;\nflat varying float vPanel;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPanel = aPanel;');
      sh.fragmentShader = 'uniform float uPanel;\nflat varying float vPanel;\n' + sh.fragmentShader.replace(/}\s*$/, '  if (abs(vPanel - uPanel) > 0.5) gl_FragColor.a = 0.25;\n}\n');
    };
    nm.customProgramCacheKey = () => 'bc-panel-mask';
    nm.userData.uPanel = uPanel;
    return nm;
  })());
  m.userData.uPanel.value = idx;
  return m;
}

// 살펴보기용: 뷰모델 재질의 반사와 반사율을 바꿔 본다. 원래 값은 처음 바꿀 때 저장하고 null이면 되돌린다.
// { only: 'glove,sleeve' }처럼 재질 이름(weapons.js 재질 표의 키)을 주면 그 재질만 바꾼다. sheen은 결 반사 색(회색 값), sheenRough는 그 거칠기, finish는 닳은 모서리 켜기(1)·끄기(0)
function vmMatOverride(g, o) {
  const only = o && o.only ? o.only.split(',') : null;
  const mats = vmMaterials(g).filter((m) => m.isMeshStandardMaterial);
  for (const m of mats) {
    const u = m.userData;
    if (!u.orig) u.orig = { env: m.envMapIntensity, spec: m.specularIntensity, color: m.color.clone(), rough: m.roughness, sheen: m.sheenColor ? m.sheenColor.clone() : null, sheenRough: m.sheenRoughness, map: m.map };
    const on = o && (!only || only.includes(m.name));
    m.envMapIntensity = on && o.env != null ? o.env : u.orig.env;
    if (m.specularIntensity !== undefined) m.specularIntensity = on && o.spec != null ? o.spec : u.orig.spec;
    m.color.copy(u.orig.color).multiplyScalar(on && o.albedo != null ? o.albedo : 1);
    m.roughness = on && o.rough != null ? o.rough : u.orig.rough;
    const map = on && o.map === 0 ? null : u.orig.map;   // map: 0이면 반사율 텍스처를 떼고 색(albedo 값)만 쓴다
    if (m.map !== map) { m.map = map; m.needsUpdate = true; }
    // vcol: 0이면 정점 색(장갑의 가죽 손바닥·고무 보호대 같은 판의 반사율 차이, 소매의 접힌 골 그늘)을 끄고 재질 표의 값만 본다(check (l) ②)
    if (u.orig.vcol === undefined) u.orig.vcol = m.vertexColors;
    const vcol = on && o.vcol === 0 ? false : u.orig.vcol;
    if (m.vertexColors !== vcol) { m.vertexColors = vcol; m.needsUpdate = true; }
    if (u.bc && u.bc.uFinish) { if (u.orig.finish === undefined) u.orig.finish = u.bc.uFinish.value; u.bc.uFinish.value = on && o.finish != null ? o.finish : u.orig.finish; }
    // gloss: 0이면 장갑의 매끈한 판(합성 가죽 손바닥과 손끝, 고무 보호대: hands.js aGloss)도 천으로 그린다(check (l) ③이 천의 응답만 보게)
    if (u.bc && u.bc.uMicro) { if (!u.orig.micro) u.orig.micro = u.bc.uMicro.value.clone(); if (on && o.micro) u.bc.uMicro.value.fromArray(o.micro); else u.bc.uMicro.value.copy(u.orig.micro); }
    if (u.bc && u.bc.uGlossOn) { if (u.orig.gloss === undefined) u.orig.gloss = u.bc.uGlossOn.value; u.bc.uGlossOn.value = on && o.gloss === 0 ? 0 : u.orig.gloss; }
    if (u.orig.sheen) { if (on && o.sheen != null) m.sheenColor.setScalar(o.sheen); else m.sheenColor.copy(u.orig.sheen); m.sheenRoughness = on && o.sheenRough != null ? o.sheenRough : u.orig.sheenRough; }
  }
  return mats.map((m) => ({ name: m.name, type: m.type, env: m.envMapIntensity, spec: m.specularIntensity, rough: m.roughness, color: m.color.getHexString(), map: !!m.map }));
}

// 광선-캡슐 교차 (거리 반환, 없으면 null)
function rayCapsule(o, d, a, b, r) {
  const ab = b.clone().sub(a), ao = o.clone().sub(a);
  let best = null;
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const c = a.clone().addScaledVector(ab, i / steps);
    const oc = o.clone().sub(c); const bb = oc.dot(d); const cc = oc.lengthSq() - r * r; const disc = bb * bb - cc;
    if (disc < 0) continue;
    const t = -bb - Math.sqrt(disc);
    if (t > 0 && (best === null || t < best)) best = t;
  }
  return best;
}

// 스크린샷용 고정 시점 (테스트 진입 경로 전용)
const VIEWS = [
  { pos: [6, 20], yaw: 0.22, pitch: 0.02 },
  { pos: [-6.6, 6.2], yaw: 0.12, pitch: 0.06 },
  { pos: [-11, -5.8], yaw: -Math.PI / 2, pitch: 0.0 },
  { pos: [2, -8.0], yaw: 1.0, pitch: 0.14 },
  { pos: [3.2, -0.8], yaw: 1.07, pitch: 0.06 },
  { pos: [1.2, 5.8], yaw: -0.84, pitch: -0.02 },
  { pos: [-7.5, -3.2], yaw: Math.PI, pitch: 0.02 },
  { pos: [8, -5.6], yaw: Math.PI, pitch: -0.02, bot: { i: 1, pos: [8.7, -2.0], yaw: -1.9 } },
  { pos: [0, -7.2], yaw: 0, pitch: 0, bot: { i: 2, pos: [-2, -12.5], yaw: -2.78, active: true } },
  // 가까운 장면(9~12): 1~2 m 안의 표면과 손과 총. 판정 시트 크기에서 작은 변화가 보이도록 A/B에 더했다(2026-11-14)
  { pos: [-6.6, -1.4], yaw: 2.28, pitch: 0.05 },
  { pos: [1.5, -2.5], yaw: 1.07, pitch: -0.75 },
  { pos: [-10, -5.9], yaw: -1.07, pitch: 0 },
  { pos: [6.8, -7.6], yaw: 0.3, pitch: -0.1, weapon: 'pistol' },
  // 13: 마당의 콘크리트 방벽(높이 0.8 m) 1 m 앞. 파쿠르(Space 두 번) 연속 프레임용(2026-11-14)
  { pos: [9.0, 10.6], yaw: 0.0, pitch: -0.08 },
];

function rendererName(gl) {
  try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch (e) { return ''; }
}
// 플레이 기록 복사 단추: 단추가 든 .report의 글 상자를 복사한다
function bindCopyButtons() {
  for (const b of document.querySelectorAll('.report button.copy')) {
    if (b.dataset.bound) continue; b.dataset.bound = '1';
    b.onclick = async () => {
      const ta = b.parentElement.querySelector('textarea'), label = '플레이 기록 복사';
      const ok = await copyText(ta.value, ta);
      if (!ok) b.parentElement.querySelector('details').open = true;
      b.textContent = ok ? '복사했습니다' : '복사하지 못했습니다. 기록을 골라 직접 복사해 주세요';
      setTimeout(() => { b.textContent = label; }, 2000);
    };
  }
}
// 잡히지 않은 오류와 거부된 promise(4단계 ④): 플레이를 멈추고 화면에 알리며, 오류가 든 플레이 기록을 복사할 수 있게 한다.
// 콘솔에는 그대로 남는다(검사가 콘솔 오류를 센다). 같은 접속에서 다섯 번까지만 띄운다
let GAME = null, errorCount = 0;
function showError(err) {
  if (++errorCount > 5) return;
  const text = String(err && (err.stack || err.message) || err || '알 수 없는 오류');
  const msg = text.split('\n').slice(0, 3).map((s) => s.trim()).join(' / ').slice(0, 400);
  try {
    if (GAME && GAME.phase === 'playing') { GAME.pause(); if (!TEST) document.exitPointerLock?.(); }
    let report;
    try { report = reportText(GAME ? GAME.reportInfo(msg) : { version: VERSION, renderer: '', quality: '', view: [innerWidth, innerHeight], render: [0, 0], dpr: devicePixelRatio, round: 0, kills: 0, bots: 0, deaths: 0, playTime: 0, shots: 0, hits: 0, frames: null, settings: { sens: 1, shake: 1, blur: 1 }, error: msg }); }
    catch (e) { report = `잿빛 훈련장 플레이 기록
버전: ${VERSION}
오류: ${msg}`; }
    const el = $('error'); el.querySelector('.msg').textContent = msg; el.querySelector('.report textarea').value = report;
    bindCopyButtons();
    el.querySelector('button.close').onclick = () => el.classList.remove('on');
    el.classList.add('on');
  } catch (e) { /* 알림을 띄우다 난 오류는 삼킨다(되풀이 방지) */ }
}
addEventListener('error', (e) => showError(e.error || e.message));
addEventListener('unhandledrejection', (e) => showError(e.reason));

// 브라우저가 못 하는 일은 로딩 화면에 이유와 할 일을 적고 멈춘다(4단계 ②). 전에는 WebGL2가 없으면 잡히지 않은 예외가 나고 '준비 중…'에 멈췄다
function fatal(text) { const m = $('load-msg'); m.textContent = text; m.classList.add('fatal'); $('loading').classList.add('on'); }
// 화면은 반정밀도 부동소수 렌더 타깃(장면, 노출, 번짐, 조준경, 빛 굽기)에 그린다. 그 렌더 타깃을 못 쓰면 오류 없이 까만 화면이 되므로 미리 확인한다
function webglSupport() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2'); if (!gl) return 'no-webgl2';
    const half = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return half ? 'ok' : 'no-half-float';
  } catch (e) { return 'no-webgl2'; }
}
const support = webglSupport();
if (support === 'no-webgl2') fatal('이 브라우저에서는 WebGL 2를 쓸 수 없어 훈련장을 열 수 없습니다. 최신 Chrome, Edge, Firefox로 열고, 브라우저 설정에서 하드웨어 가속(그래픽 가속)이 켜져 있는지 확인해 주세요.');
else if (support === 'no-half-float') fatal('이 브라우저의 WebGL 2는 부동소수 렌더 타깃(EXT_color_buffer_float)을 지원하지 않아 화면을 그릴 수 없습니다. 최신 데스크톱 Chrome, Edge, Firefox로 열어 주세요.');
else {
  let game = null;
  try { game = GAME = new Game(); } catch (e) { console.error(e); fatal('그래픽 장치를 준비하지 못해 훈련장을 열 수 없습니다(WebGL 2 초기화 실패). 브라우저를 다시 시작하거나 하드웨어 가속이 켜져 있는지 확인해 주세요.'); }
  game?.load().catch((e) => { console.error(e); fatal('불러오기 실패: ' + e.message); });
}
