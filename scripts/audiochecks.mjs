// 소리 검사: __bc.audioTest()가 오프라인으로 렌더링한 통계(out/audio.json과 같은 것)를 받아 검사 목록을 돌려준다.
// npm run audio와 npm run check(CHECK_ONLY=sound)가 같이 쓴다.
// (음1)~(음4)는 소리 음색 묶음(2026-11-23)에서 고치기 전에 만들었다. 기준은 PROGRESS.md 그 절에 있다.

const shareOf = (be, bands) => bands.reduce((a, b) => a + 10 ** (be[b] / 10), 0);
const share = (s, bands) => shareOf(s.bandEnergyDb, bands);
// 변종을 따로 잰 소리(variantBands)는 모든 변종을 본다
const variants = s => s.variantBands || [s.bandEnergyDb];
const pct = v => `${Math.round(v * 100)}%`;

export function audioChecks(stats, errors = []) {
  const checks = [];
  const by = n => stats.sounds.find(s => s.name === n);
  const need = n => { const s = by(n); if (!s) throw new Error(`audioTest에 ${n}이 없다`); return s; };

  // 공간별 울림, 재질별 발소리(첫 빌드부터 있던 검사)
  const hallT = need('gunshot_indoor_hall').tailMs, roomT = need('gunshot_indoor_room').tailMs, outT = need('gunshot_outdoor').tailMs;
  checks.push({ name: '실내(홀) 총성 울림 > 실외', ok: hallT > outT * 1.5, detail: `홀 ${hallT} ms, 방 ${roomT} ms, 실외 ${outT} ms (-40 dB 감쇠 시간)` });
  checks.push({ name: '실내(방) 총성 울림 > 실외', ok: roomT > outT * 1.2, detail: `방 ${roomT} ms vs 실외 ${outT} ms` });
  const steps = stats.sounds.filter(s => s.name.startsWith('footstep_'));
  let minGap = Infinity;
  for (let i = 0; i < steps.length; i++) for (let j = i + 1; j < steps.length; j++) minGap = Math.min(minGap, Math.abs(Math.log2(steps[i].centroidHz / steps[j].centroidHz)));
  checks.push({ name: '재질별 발소리의 주파수 분포가 서로 다름', ok: minGap > 0.15, detail: steps.map(s => `${s.name.replace('footstep_', '')} ${s.centroidHz} Hz`).join(', ') + ` / 무게중심 최소 간격 ${minGap.toFixed(2)} 옥타브` });

  // (음1) 총성의 저음: 작은 캡슐은 150 Hz 아래를 잘 받지 못한다
  const shots = ['gunshot_outdoor', 'gunshot_indoor_room', 'gunshot_corridor', 'gunshot_indoor_hall', 'pistol_indoor_room'].map(need);
  const low = shots.map(s => share(s, [63, 125])), mid = shots.map(s => share(s, [500, 1000, 2000, 4000]));
  checks.push({ name: '(음1) 총성의 에너지가 저음에 몰리지 않는다(63·125 Hz ≤ 35%, 500 Hz~4 kHz ≥ 35%)', ok: low.every(v => v <= 0.35) && mid.every(v => v >= 0.35),
    detail: shots.map((s, i) => `${s.name.replace('gunshot_', '')} 저음 ${pct(low[i])} 중고음 ${pct(mid[i])}`).join(', ') });

  // (음2) 가까운 총성은 마이크를 끝까지 채우고, 몸 가까이의 다른 소리보다 한참 크다
  const others = ['footstep_concrete', 'footstep_gravel', 'footstep_metal', 'footstep_tile', 'footstep_water', 'reload_rifle', 'breathing_heavy', 'gear_rustle', 'casing_concrete', 'casing_metal'].map(need);
  const loudOther = others.reduce((a, s) => (s.peakDb > a.peakDb ? s : a));
  const quietShot = shots.reduce((a, s) => (s.peakDb < a.peakDb ? s : a));
  checks.push({ name: '(음2) 가까운 총성이 마이크를 채우고(피크 ≥ −1.5 dBFS) 다른 몸 소리보다 10 dB 이상 크다', ok: quietShot.peakDb >= -1.5 && quietShot.peakDb - loudOther.peakDb >= 10,
    detail: `가장 작은 총성 ${quietShot.name} ${quietShot.peakDb} dBFS, 가장 큰 다른 소리 ${loudOther.name} ${loudOther.peakDb} dBFS, 차이 ${(quietShot.peakDb - loudOther.peakDb).toFixed(1)} dB` });

  // (음3) 부딪는 소리는 순음이 아니다: 한 대역이 60% 이하, 가장 센 대역에서 10 dB 안의 대역이 셋 이상
  const hits = ['casing_concrete', 'casing_metal', 'footstep_concrete', 'footstep_gravel', 'footstep_metal', 'footstep_tile', 'footstep_water', 'impact_concrete', 'impact_metal', 'impact_wood', 'mag_in'].map(need);
  // 변종 가운데 가장 나쁜 것(가장 센 대역이 가장 큰 것, 10 dB 안의 대역이 가장 적은 것)으로 판단한다
  const spread = hits.map(s => { const vs = variants(s).map(be => { const v = Object.values(be), m = Math.max(...v); return { top: 10 ** (m / 10), n: v.filter(x => x >= m - 10).length }; });
    return { s, top: Math.max(...vs.map(x => x.top)), n: Math.min(...vs.map(x => x.n)), nv: vs.length }; });
  const badSpread = spread.filter(x => x.top > 0.6 || x.n < 3);
  checks.push({ name: '(음3) 부딪는 소리가 한 대역에 몰리지 않는다(가장 센 대역 ≤ 60%, 10 dB 안의 대역 ≥ 3개)', ok: badSpread.length === 0,
    detail: (badSpread.length ? '못 넘음: ' : '모두 넘음: ') + (badSpread.length ? badSpread : spread).map(x => `${x.s.name} ${pct(x.top)}·${x.n}개${x.nv > 1 ? `(변종 ${x.nv})` : ''}`).join(', ') });

  // (음4) 단단한 면의 접촉에는 넓은 대역 딸깍임이 있다
  const hard = ['footstep_concrete', 'footstep_metal', 'footstep_tile', 'casing_concrete', 'casing_metal', 'impact_concrete', 'impact_metal'].map(need);
  const hf = hard.map(s => Math.min(...variants(s).map(be => shareOf(be, [4000, 8000]))));   // 변종 가운데 가장 작은 것
  checks.push({ name: '(음4) 단단한 면의 접촉에 4 kHz 이상 성분이 있다(4k·8k 대역 ≥ 5%)', ok: hf.every(v => v >= 0.05),
    detail: hard.map((s, i) => `${s.name} ${pct(hf[i])}`).join(', ') });

  const clipped = stats.sounds.filter(s => s.clipped).map(s => s.name);
  checks.push({ name: '최종 출력 클리핑(0 dBFS 초과) 없음', ok: clipped.length === 0, detail: clipped.join(', ') || '없음' });
  checks.push({ name: '콘솔 오류 없음', ok: errors.length === 0, detail: errors.join(' | ') });
  return checks;
}
