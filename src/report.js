// 공개용 빌드의 도구(4단계 ④): 프레임 시간 통계, 플레이 기록 글, 처음 품질 고르기.
// 플레이 기록은 받는 사람(외부 플레이어)이 보고 복사해 직접 보내는 글이다. 아무 데도 전송하지 않는다.
// three.js를 가져오지 않는다

// 플레이 중 프레임 시간(ms). 판 전체의 평균·95퍼센타일·33 ms 넘은 비율은 0.25 ms 칸의 막대그래프로, 최근 몇 초는 고리 버퍼로 본다
export class FrameStats {
  constructor() { this.hist = new Uint32Array(800); this.ring = new Float32Array(4096); this.reset(); }
  reset() { this.hist.fill(0); this.n = 0; this.sum = 0; this.over = 0; this.worst = 0; this.ri = 0; this.rn = 0; }
  add(ms) {
    if (!(ms > 0)) return;
    this.n++; this.sum += ms; if (ms > 33.4) this.over++; if (ms > this.worst) this.worst = ms;
    this.hist[Math.min(this.hist.length - 1, Math.floor(ms * 4))]++;
    this.ring[this.ri] = ms; this.ri = (this.ri + 1) % this.ring.length; this.rn = Math.min(this.rn + 1, this.ring.length);
  }
  // 판 전체
  summary() {
    if (!this.n) return null;
    const want = this.n * 0.95; let c = 0, p95 = 0;
    for (let i = 0; i < this.hist.length; i++) { c += this.hist[i]; if (c >= want) { p95 = (i + 1) / 4; break; } }
    return { n: this.n, avg: this.sum / this.n, p95, overPct: this.over / this.n * 100, worst: this.worst };
  }
  // 최근 seconds초(프레임 시간을 거꾸로 더해 간다)의 95퍼센타일. 프레임이 너무 적으면 null
  recent(seconds = 10) {
    const a = []; let t = 0;
    for (let k = 1; k <= this.rn && t < seconds * 1000; k++) { const v = this.ring[(this.ri - k + this.ring.length) % this.ring.length]; a.push(v); t += v; }
    if (a.length < 120 || t < seconds * 500) return null;
    a.sort((x, y) => x - y);
    return { n: a.length, seconds: t / 1000, p95: a[Math.min(a.length - 1, Math.floor(a.length * 0.95))], avg: t / a.length };
  }
}

// GPU 가속이 꺼진 브라우저(소프트웨어 렌더러)의 이름
export function isSoftwareRenderer(name) { return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name || ''); }
// 저장된 설정이 없을 때의 처음 품질
export function defaultQuality(renderer) { return isSoftwareRenderer(renderer) ? 'low' : 'high'; }

// 최근 프레임이 느리면 품질을 낮추라는 안내(일시정지·종료 화면에만 보인다. 플레이 화면에는 글자를 얹지 않는다)
export const SLOW_P95_MS = 20;
export function slowHint(stats, quality) {
  if (quality === 'low') return '';
  const r = stats.recent(10);
  if (!r || r.p95 <= SLOW_P95_MS) return '';
  return `최근 ${Math.round(r.seconds)}초 동안 화면이 느렸습니다(느린 쪽 5% 프레임이 ${r.p95.toFixed(0)} ms, 초당 약 ${Math.round(1000 / r.p95)}장). 설정에서 품질을 한 단계 낮춰 보세요.`;
}

const QNAME = { high: '높음', medium: '보통', low: '낮음' };
// 브라우저 이름과 버전(사용자 에이전트에서)
export function browserName(ua = navigator.userAgent) {
  const m = ua.match(/Edg\/([\d]+)/) ? ['Edge', ua.match(/Edg\/([\d]+)/)[1]]
    : ua.match(/OPR\/([\d]+)/) ? ['Opera', ua.match(/OPR\/([\d]+)/)[1]]
    : ua.match(/Firefox\/([\d]+)/) ? ['Firefox', ua.match(/Firefox\/([\d]+)/)[1]]
    : ua.match(/Chrome\/([\d]+)/) ? ['Chrome', ua.match(/Chrome\/([\d]+)/)[1]]
    : ua.match(/Version\/([\d.]+).*Safari/) ? ['Safari', ua.match(/Version\/([\d.]+).*Safari/)[1]] : ['알 수 없음', ''];
  const os = /Windows NT 10/.test(ua) ? 'Windows 10/11' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : '';
  return `${m[0]} ${m[1]}${os ? ' (' + os + ')' : ''}`;
}

const pad = (n) => String(n).padStart(2, '0');
// 플레이 기록 글. 줄마다 '이름: 값'
export function reportText(i) {
  const f = i.frames, t = i.playTime || 0, d = new Date();
  const L = [
    '잿빛 훈련장 플레이 기록',
    `버전: ${i.version}`,
    `브라우저: ${browserName()}`,
    `GPU: ${i.renderer || '알 수 없음'}${isSoftwareRenderer(i.renderer) ? ' (소프트웨어 렌더링)' : ''}`,
    `품질: ${QNAME[i.quality] || i.quality}`,
    `화면: 창 ${i.view[0]}×${i.view[1]}, 렌더 ${i.render[0]}×${i.render[1]}, 기기 배율 ${+(i.dpr || 1).toFixed(2)}`,
    `판: ${i.round + 1}번째 판, 제압 ${i.kills}/${i.bots}, 쓰러짐 ${i.deaths}회(이번 접속), 이번 판 ${Math.floor(t / 60)}분 ${Math.floor(t % 60)}초, 발사 ${i.shots}발, 피격 ${i.hits}회`,
    f ? `프레임: 평균 ${f.avg.toFixed(1)} ms(초당 ${Math.round(1000 / f.avg)}장), 느린 쪽 5% ${f.p95.toFixed(1)} ms, 33 ms 넘음 ${f.overPct.toFixed(2)}%, 가장 긴 ${f.worst.toFixed(0)} ms (${f.n}프레임)` : '프레임: 아직 플레이하지 않음',
    `설정: 감도 ${(+i.settings.sens).toFixed(2)}, 흔들림 ${Math.round(i.settings.shake * 100)}%, 모션 블러 ${Math.round(i.settings.blur * 100)}%`,
    `시각: ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
  ];
  if (i.error) L.push(`오류: ${i.error}`);
  return L.join('\n');
}

// 복사: 클립보드 API, 안 되면 글 상자를 골라 execCommand
export async function copyText(text, textarea) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* 아래로 */ }
  try { textarea.focus(); textarea.select(); return document.execCommand('copy'); } catch (e) { return false; }
}
