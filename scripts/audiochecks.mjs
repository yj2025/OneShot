// 소리 검사: __bc.audioTest()가 오프라인으로 렌더링한 통계(out/audio.json과 같은 것)를 받아 검사 목록을 돌려준다.
// npm run audio와 npm run check(CHECK_ONLY=sound)가 같이 쓴다.
// (음1)~(음4)는 소리 음색 묶음(2026-11-23)에서 고치기 전에 만들었다. 기준은 PROGRESS.md 그 절에 있다.

const shareOf = (be, bands) => bands.reduce((a, b) => a + 10 ** (be[b] / 10), 0);
const share = (s, bands) => shareOf(s.bandEnergyDb, bands);
// 변종을 따로 잰 소리(variantBands)는 모든 변종을 본다
const variants = s => s.variantBands || [s.bandEnergyDb];
const pct = v => `${Math.round(v * 100)}%`;
// 재장전 소리를 재는 총 넷(audio.js offlineStats의 reload_<kind>, 빈 탄창 재장전 한 번)
export const RELOADS = ['carbine', 'akm', 'scar', 'pistol'];
const RNAME = { carbine: 'C5', akm: 'R47', scar: 'H17', pistol: '권총' };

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
  const others = ['footstep_concrete', 'footstep_gravel', 'footstep_metal', 'footstep_tile', 'footstep_water', ...RELOADS.flatMap((k) => ['reload_' + k, 'reload_' + k + '_v1']), 'breathing_heavy', 'gear_rustle', 'casing_concrete', 'casing_metal'].map(need);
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

  // (재1)~(재3) 재장전 소리(2026-12-06 사용자 지시 '총 장전할때 소리 추가'). 고치기 전 빌드에서 실패하는 것을 먼저 확인했다(PROGRESS.md 2026-12-06 19:37)
  //  20 ms RMS 엔벨로프(env20Db)로 잰다. 기준은 실외 주변음(가장 시끄러운 바탕)이다.
  //  처음 정한 (재1) '주변음 최댓값 + 10 dB'와 (재2) 문턱 '주변음 RMS + 6 dB'는 (음2)(몸 소리 봉우리 ≤ −10.1 dBFS)와 함께 만족할 수 없어 새 소리를 재기 전에 고쳤다
  //  (딸깍의 봉우리와 20 ms RMS는 약 10 dB 차이라, 20 ms RMS −14.5 dB는 봉우리 약 −5 dBFS다. PROGRESS.md 2026-12-06)
  //  게임은 동작마다 변종 둘 중 하나를 고른다: (재1)(재2)는 두 변종(reload_<kind>, reload_<kind>_v1) 가운데 나쁜 쪽으로, (재3)은 변종 0으로 판단한다
  const amb = by('ambient_outdoor'), rl = RELOADS.map((k) => [k, by('reload_' + k), by('reload_' + k + '_v1')]);
  const missing = rl.filter(([, s, s1]) => !s?.env20Db || !s1?.env20Db).map(([k]) => RNAME[k]);
  if (missing.length || !amb?.env20Db) {
    for (const n of ['(재1)', '(재2)', '(재3)']) checks.push({ name: `${n} 재장전 소리`, ok: false, detail: `잴 수 없음: 재장전 렌더 없음 [${missing.join(', ')}]${amb?.env20Db ? '' : ', 주변음 엔벨로프 없음'}` });
  } else {
    const ambMax = Math.max(...amb.env20Db), thr = amb.rmsDb + 3;
    const r1 = rl.map(([k, s, s1]) => ({ k, max: Math.min(Math.max(...s.env20Db), Math.max(...s1.env20Db)) }));
    checks.push({ name: '(재1) 네 총의 빈 탄창 재장전 소리가 실외 주변음보다 크다(20 ms RMS 최댓값이 주변음의 같은 값보다 4 dB 이상)', ok: r1.every((x) => x.max >= ambMax + 4),
      detail: r1.map((x) => `${RNAME[x.k]} ${x.max.toFixed(1)} dB`).join(', ') + ` / 주변음 ${ambMax.toFixed(1)} dB, 기준 ${(ambMax + 4).toFixed(1)} dB` });
    // (재2) 따로 들리는 소리 덩어리(주변음 RMS + 3 dB를 넘는 20 ms 창이 이어진 구간, 40 ms 미만의 틈은 잇는다)의 수와 그 창들의 합친 길이
    const seg = (s) => { const on = s.env20Db.map((v) => v > thr); let n = 0, gap = 99, secs = 0;
      for (const o of on) { if (o) { if (gap >= 2) n++; gap = 0; secs += 0.02; } else gap++; }
      return { n, secs }; };
    const r2 = rl.map(([k, s, s1]) => {
      const a = seg(s), b = seg(s1), n = Math.min(a.n, b.n), secs = Math.min(a.secs, b.secs);
      const need = k === 'pistol' ? [4, 0.25] : [5, 0.35];
      return { k, n, secs, ok: n >= need[0] && secs >= need[1] - 1e-9, need };
    });
    checks.push({ name: '(재2) 재장전 동안 소리가 이어진다(소리 덩어리 소총 5개·권총 4개 이상, 주변음 RMS + 3 dB를 넘는 시간 소총 0.35초·권총 0.25초 이상)', ok: r2.every((x) => x.ok),
      detail: r2.map((x) => `${RNAME[x.k]} ${x.n}개 ${x.secs.toFixed(2)}초`).join(', ') + ` / 문턱 ${thr.toFixed(1)} dB` });
    // (재3) 대역 분포(소리 전체, 옥타브 대역 dB, −40 dB 아래는 −40으로)의 차이: 대역별 차이의 RMS
    const bd = (s) => Object.values(s.bandEnergyAllDb).map((v) => Math.max(-40, v)), pairs = [];
    for (let i = 0; i < rl.length; i++) for (let j = i + 1; j < rl.length; j++) { const a = bd(rl[i][1]), b = bd(rl[j][1]); pairs.push({ p: `${RNAME[rl[i][0]]}–${RNAME[rl[j][0]]}`, d: Math.sqrt(a.reduce((s, v, q) => s + (v - b[q]) ** 2, 0) / a.length) }); }
    checks.push({ name: '(재3) 네 총의 재장전 소리가 서로 다르다(모든 쌍의 대역 분포 차이 ≥ 3 dB)', ok: pairs.every((x) => x.d >= 3), detail: pairs.map((x) => `${x.p} ${x.d.toFixed(1)}`).join(', ') });
  }

  const clipped = stats.sounds.filter(s => s.clipped).map(s => s.name);
  checks.push({ name: '최종 출력 클리핑(0 dBFS 초과) 없음', ok: clipped.length === 0, detail: clipped.join(', ') || '없음' });
  checks.push({ name: '콘솔 오류 없음', ok: errors.length === 0, detail: errors.join(' | ') });
  return checks;
}
