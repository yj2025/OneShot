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

  // (음2) 가까운 총성은 마이크를 끝까지 채우고, 몸 가까이의 다른 소리보다 한참 크게 들린다.
  //  2026-12-07 사용자 결정('지금 진행')으로 봉우리 차이(10 dB)를 들리는 크기(K-가중 400 ms, audio.js loudness) 차이로 바꿨다. 가까운 딸깍은 봉우리가 총성만큼
  //  솟을 수 있고 총성과 가르는 것은 길이와 울림이다(조사 out/dev/loud/research.txt). 봉우리 차이를 지키느라 재장전과 숨이 거의 들리지 않게 됐다
  //  (사용자 '숨소리랑 탄창 교체 소리 둘다 거의 안들릴정도로 작아졌어'). 봉우리는 참고로 적는다
  const others = ['footstep_concrete', 'footstep_gravel', 'footstep_metal', 'footstep_tile', 'footstep_water', ...RELOADS.flatMap((k) => ['reload_' + k, 'reload_' + k + '_v1']), 'breathing_heavy', 'gear_rustle', 'casing_concrete', 'casing_metal'].map(need);
  const loudOther = others.reduce((a, s) => (s.loud400 > a.loud400 ? s : a)), peakOther = others.reduce((a, s) => (s.peakDb > a.peakDb ? s : a));
  const quietShot = shots.reduce((a, s) => (s.loud400 < a.loud400 ? s : a)), lowPeak = shots.reduce((a, s) => (s.peakDb < a.peakDb ? s : a));
  checks.push({ name: '(음2) 가까운 총성이 마이크를 채우고(피크 ≥ −1.5 dBFS) 다른 몸 소리보다 9 dB 이상 크게 들린다(K-가중 400 ms)', ok: lowPeak.peakDb >= -1.5 && quietShot.loud400 - loudOther.loud400 >= 9,
    detail: `가장 작은 총성 피크 ${lowPeak.name} ${lowPeak.peakDb} dBFS / 400 ms 크기: 가장 작은 총성 ${quietShot.name} ${quietShot.loud400}, 가장 큰 다른 소리 ${loudOther.name} ${loudOther.loud400} LUFS, 차이 ${(quietShot.loud400 - loudOther.loud400).toFixed(1)} dB` +
      ` (참고: 가장 높은 다른 봉우리 ${peakOther.name} ${peakOther.peakDb} dBFS)` });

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
  //  2026-12-06 23:01(재장전 소리 다시 만들기): (재1)(재2)를 1~8 kHz 대역 엔벨로프(env20HiDb)로 바꿨다. 전 대역으로 재면 실외 주변음의 125~500 Hz가 기준을 정해,
  //  봉우리 상한((음2)) 아래에서 넘으려면 소리를 crest 6~9 dB로 눌러야 했고(tame), 사용자가 그 소리를 '별로'라 했다. 1~8 kHz는 딸깍과 쇠 울림의 대역이고
  //  주변음은 이 대역에서 12~14 dB 작다. 기준은 처음 정했던 '주변음 최댓값 + 10 dB'와 '주변음 RMS + 6 dB'로 돌렸다. 전 대역 값은 참고로 적는다
  const amb = by('ambient_outdoor'), rl = RELOADS.map((k) => [k, by('reload_' + k), by('reload_' + k + '_v1')]);
  const missing = rl.filter(([, s, s1]) => !s?.env20HiDb || !s1?.env20HiDb).map(([k]) => RNAME[k]);
  if (missing.length || !amb?.env20HiDb) {
    for (const n of ['(재1)', '(재2)', '(재3)']) checks.push({ name: `${n} 재장전 소리`, ok: false, detail: `잴 수 없음: 재장전 렌더 없음 [${missing.join(', ')}]${amb?.env20HiDb ? '' : ', 주변음 엔벨로프 없음'}` });
  } else {
    const ambMax = Math.max(...amb.env20HiDb), thr = amb.rmsHiDb + 6;
    const r1 = rl.map(([k, s, s1]) => ({ k, max: Math.min(Math.max(...s.env20HiDb), Math.max(...s1.env20HiDb)), full: Math.min(Math.max(...s.env20Db), Math.max(...s1.env20Db)) }));
    checks.push({ name: '(재1) 네 총의 빈 탄창 재장전 소리가 실외 주변음보다 크다(1~8 kHz 20 ms RMS 최댓값이 주변음의 같은 값보다 10 dB 이상)', ok: r1.every((x) => x.max >= ambMax + 10),
      detail: r1.map((x) => `${RNAME[x.k]} ${x.max.toFixed(1)} dB`).join(', ') + ` / 주변음 ${ambMax.toFixed(1)} dB, 기준 ${(ambMax + 10).toFixed(1)} dB (참고: 전 대역 ${r1.map((x) => x.full.toFixed(1)).join('·')}, 주변음 ${Math.max(...amb.env20Db).toFixed(1)})` });
    // (재2) 따로 들리는 소리 덩어리(1~8 kHz에서 주변음 RMS + 6 dB를 넘는 20 ms 창이 이어진 구간, 40 ms 미만의 틈은 잇는다)의 수와 그 창들의 합친 길이
    const seg = (s) => { const on = s.env20HiDb.map((v) => v > thr); let n = 0, gap = 99, secs = 0;
      for (const o of on) { if (o) { if (gap >= 2) n++; gap = 0; secs += 0.02; } else gap++; }
      return { n, secs }; };
    const r2 = rl.map(([k, s, s1]) => {
      const a = seg(s), b = seg(s1), n = Math.min(a.n, b.n), secs = Math.min(a.secs, b.secs);
      const need = k === 'pistol' ? [4, 0.25] : [5, 0.35];
      return { k, n, secs, ok: n >= need[0] && secs >= need[1] - 1e-9, need };
    });
    checks.push({ name: '(재2) 재장전 동안 소리가 이어진다(소리 덩어리 소총 5개·권총 4개 이상, 1~8 kHz에서 주변음 RMS + 6 dB를 넘는 시간 소총 0.35초·권총 0.25초 이상)', ok: r2.every((x) => x.ok),
      detail: r2.map((x) => `${RNAME[x.k]} ${x.n}개 ${x.secs.toFixed(2)}초`).join(', ') + ` / 문턱 ${thr.toFixed(1)} dB` });
    // (재3) 대역 분포(소리 전체, 옥타브 대역 dB, −40 dB 아래는 −40으로)의 차이: 대역별 차이의 RMS
    const bd = (s) => Object.values(s.bandEnergyAllDb).map((v) => Math.max(-40, v)), pairs = [];
    for (let i = 0; i < rl.length; i++) for (let j = i + 1; j < rl.length; j++) { const a = bd(rl[i][1]), b = bd(rl[j][1]); pairs.push({ p: `${RNAME[rl[i][0]]}–${RNAME[rl[j][0]]}`, d: Math.sqrt(a.reduce((s, v, q) => s + (v - b[q]) ** 2, 0) / a.length) }); }
    checks.push({ name: '(재3) 네 총의 재장전 소리가 서로 다르다(모든 쌍의 대역 분포 차이 ≥ 3 dB)', ok: pairs.every((x) => x.d >= 3), detail: pairs.map((x) => `${x.p} ${x.d.toFixed(1)}`).join(', ') });
  }

  // (재5)(재6) 동작 소리의 모양(2026-12-06 23:01 재장전 소리 다시 만들기, 사용자 '총 장전소리 별론데? 실제 총장전소리 참고해서 다시 만들어').
  //  동작 소리 하나씩을 울림 없이 마이크 사슬 뒤에서 잰다(audio.js partShape, offlineStats shapes). 두 변종 모두 본다. 고치기 전 빌드의 값은 out/dev/reload2/shapes-before.log
  //  (재5) 탄창이 걸리는 딸깍과 노리쇠가 닫히는 소리는 쇠끼리 0.1 ms 안팎으로 부딪는 충격이다: 봉우리가 20 ms 평균보다 12 dB 넘게 솟고, 꼭대기가 눌리지 않는다(봉우리 1 dB 안 표본 8개 이하)
  //  (재6) 탄창이 빠지고 들어가는 소리, 장전 손잡이를 당기는 소리는 표면이 걸렸다 풀리는 잔 충격이 부품을 울리는 것이다: 첨도 6 이상(가우스 잡음은 3), 스펙트럼 평탄도 0.3 이하(모드가 보인다)
  const shapes = stats.sounds.filter((s) => s.name.startsWith('shape_rl_'));
  const shp = (k, part) => shapes.filter((s) => s.name === `shape_rl_${k}_${part}` || s.name === `shape_rl_${k}_${part}_v1`);
  if (!shapes.length) for (const n of ['(재5)', '(재6)']) checks.push({ name: `${n} 재장전 동작 소리의 모양`, ok: false, detail: '잴 수 없음: shape_ 렌더 없음(audioTest({ shapes: true }))' });
  else {
    const hits5 = RELOADS.flatMap((k) => ['seat', 'slam'].flatMap((part) => shp(k, part).map((s) => ({ k, part, s }))));
    const bad5 = hits5.filter(({ s }) => !(s.crestDb >= 12 && s.top <= 8));
    checks.push({ name: '(재5) 탄창 걸림과 노리쇠 닫힘이 눌리지 않은 충격이다(봉우리 − 20 ms 최댓값 ≥ 12 dB, 봉우리 1 dB 안 표본 ≤ 8)', ok: hits5.length === 16 && bad5.length === 0,
      detail: (bad5.length ? `못 넘음 ${bad5.length}/${hits5.length}: ` : `모두 넘음 ${hits5.length}: `) + (bad5.length ? bad5 : hits5).map(({ k, part, s }) => `${RNAME[k]} ${part}${s.name.endsWith('_v1') ? "'" : ''} ${s.crestDb} dB·${s.top}`).join(', ') });
    const sl6 = RELOADS.flatMap((k) => (k === 'pistol' ? ['out', 'enter'] : ['out', 'enter', 'pull']).flatMap((part) => shp(k, part).map((s) => ({ k, part, s }))));
    const bad6 = sl6.filter(({ s }) => !(s.kurt >= 6 && s.flat <= 0.3));
    checks.push({ name: '(재6) 탄창 빠짐·들어감과 장전 손잡이 당김이 잡음이 아니라 걸렸다 풀리는 잔 충격이다(첨도 ≥ 6, 평탄도 ≤ 0.3)', ok: sl6.length === 22 && bad6.length === 0,
      detail: (bad6.length ? `못 넘음 ${bad6.length}/${sl6.length}: ` : `모두 넘음 ${sl6.length}: `) + (bad6.length ? bad6 : sl6).map(({ k, part, s }) => `${RNAME[k]} ${part}${s.name.endsWith('_v1') ? "'" : ''} ${s.kurt}·${s.flat}`).join(', ') });
  }

  // (재7) 재장전 소리가 거친 숨보다 크게 들린다(2026-12-06 사용자 '장전 소리 자체는 괜찮은 것 같은데 전체적인? 숨소리랑 같이 비교해보면 작다고 느껴져').
  //  크기는 K-가중 순간 크기(audio.js loudness)로 잰다. 봉우리로는 재장전(−11 dBFS)이 거친 숨(−21 dBFS)보다 10 dB 크지만, 딸깍은 몇 ms라 0.5초 이어지는 숨보다 작게 들린다.
  //  기준은 가장 큰 숨(게임에서 가장 가쁜 숨 1.8의 거친 들숨·날숨, 변종 셋 모두, 네 구역의 울림 모두 가운데 큰 쪽. 2026-12-07 검토: 변종 0과 숨 가쁨 1.0만 보면 게임이 내는 더 큰 숨을 놓쳤고, 2차 검토: 숨은 플레이어가 선 구역의 울림으로 가는데 실외만 쟀다)이다. 재장전 한 번(두 변종 중 작은 쪽)의 400 ms 크기는 그보다 6 dB 이상,
  //  탄창 걸림과 노리쇠 닫힘 딸깍(울림 없이 게임 이득, 두 변종 모두)의 100 ms 크기는 그보다 2 dB 이상 커야 한다. 가슴의 마이크에서 손과 총은 30 cm 안이고
  //  입은 그보다 멀며 옆을 향한다. 수는 정한 값이다(PROGRESS.md 2026-12-06 23:47)
  const bh = stats.sounds.filter((s) => /^breathing_heavy(_out)?(_v\d)?(_(room|corridor|hall))?$/.test(s.name) && s.loud400 != null);
  const rq = RELOADS.map((k) => [k, stats.sounds.find((s) => s.name === 'reload_' + k), stats.sounds.find((s) => s.name === 'reload_' + k + '_v1')]);
  const clicks7 = shapes.filter((s) => /^shape_rl_\w+_(seat|slam)(_v1)?$/.test(s.name));
  if (bh.length < 24 || rq.some(([, a, b]) => a?.loud400 == null || b?.loud400 == null) || clicks7.length !== 16 || clicks7.some((s) => s.loud100 == null)) {
    checks.push({ name: '(재7) 재장전 소리가 거친 숨보다 크게 들린다', ok: false, detail: `잴 수 없음: 숨 ${bh.length}/24(들숨·날숨 × 변종 셋 × 구역 넷), 재장전 ${rq.filter(([, a, b]) => a?.loud400 != null && b?.loud400 != null).length}/4, 딸깍 ${clicks7.filter((s) => s.loud100 != null).length}/16` });
  } else {
    const r400 = Math.max(...bh.map((s) => s.loud400)), r100 = Math.max(...bh.map((s) => s.loud100));
    const zoneOf = (s) => (s.name.match(/_(room|corridor|hall)$/) || [, '실외'])[1], z400 = zoneOf(bh.find((s) => s.loud400 === r400)), z100 = zoneOf(bh.find((s) => s.loud100 === r100));
    const seq7 = rq.map(([k, a, b]) => ({ k, v: Math.min(a.loud400, b.loud400) })), bad7a = seq7.filter((x) => x.v < r400 + 6);
    const cl7 = clicks7.map((s) => { const m = s.name.match(/^shape_rl_(\w+)_(seat|slam)(_v1)?$/); return { k: m[1], part: m[2], v1: !!m[3], v: s.loud100 }; }), bad7b = cl7.filter((x) => x.v < r100 + 2);
    checks.push({ name: '(재7) 재장전 소리가 거친 숨보다 크게 들린다(K-가중 크기: 재장전 한 번 400 ms ≥ 거친 숨 + 6 dB, 탄창 걸림·노리쇠 닫힘 100 ms ≥ 거친 숨 + 2 dB)', ok: !bad7a.length && !bad7b.length,
      detail: `거친 숨 400 ms ${r400}(${z400}), 100 ms ${r100}(${z100}) LUFS / 재장전 400 ms ${seq7.map((x) => `${RNAME[x.k]} ${x.v}`).join(', ')}` +
        ` / 딸깍 100 ms ${cl7.map((x) => `${RNAME[x.k]} ${x.part}${x.v1 ? "'" : ''} ${x.v}`).join(', ')}` + (bad7a.length || bad7b.length ? ` / 못 넘음: ${[...bad7a.map((x) => RNAME[x.k] + ' 재장전'), ...bad7b.map((x) => `${RNAME[x.k]} ${x.part}${x.v1 ? "'" : ''}`)].join(', ')}` : '') });
  }

  // (숨1) 숨이 가쁠수록 숨소리가 커진다(2026-12-07 검토: 거친 숨을 낮추며 한 발 맞은 몸의 숨이 걷는 숨과 거의 같아졌다. 몸 상태는 숨소리로만 드러난다, PLAN.md).
  //  들숨·날숨과 변종 셋의 400 ms 크기 평균으로, 한 발 맞음 ≥ 걷기(0.3, 보통 숨) + 2 dB, 달리기(1.0) ≥ 한 발 맞음 + 0.5 dB. 한 발 맞음은 가장 약한 한 발(봇 피해의 바닥)로 다친 몸이 가만히 있을 때의 숨 가쁨이다(2차 검토: 평균 피해 0.54만 재서 0.496에 머무는 몸이 보통 숨으로 돌아가는 것을 놓쳤다)
  const lvl = (lv) => { const xs = stats.sounds.filter((s) => s.name.startsWith(`breath_lvl_${lv}_`) && s.loud400 != null).map((s) => 10 ** (s.loud400 / 10)); return xs.length ? +(10 * Math.log10(xs.reduce((a, b) => a + b, 0) / xs.length)).toFixed(1) : null; };
  {
    const [w, h, f] = ['walk', 'hit', 'full'].map(lvl);
    checks.push({ name: '(숨1) 숨이 가쁠수록 숨소리가 커진다(400 ms 크기: 가장 약한 한 발 맞음 ≥ 걷기 + 2 dB, 달리기 ≥ 한 발 맞음 + 0.5 dB)', ok: w != null && h != null && f != null && h >= w + 2 && f >= h + 0.5,
      detail: w == null || h == null || f == null ? '잴 수 없음(breath_lvl_* 없음)' : `걷기(0.3) ${w}, 가장 약한 한 발 맞음 ${h}, 달리기(1.0) ${f} LUFS / 차이 ${(h - w).toFixed(1)}, ${(f - h).toFixed(1)} dB` });
  }

  // (들1)(들2) 숨과 재장전이 총성과 주변음 사이에서 들린다(2026-12-07 사용자 '숨소리랑 탄창 교체 소리 둘다 거의 안들릴정도로 작아졌어. 총소리에 맞춰서 좀 더 들리면 좋을 것 같아').
  //  기준은 조사(out/dev/loud/research.txt: 실제 바디캠 영상의 크기 비교, 몸 가까운 소리의 측정값, 1인칭 게임의 섞기 관행)에서 왔다. 크기는 K-가중 400 ms 최댓값.
  //  숨은 가장 약한 한 발 맞은 몸(breath_lvl_hit, 들숨·날숨 × 변종 셋 평균)과 걷는 숨(breath_lvl_walk)으로 본다. 재장전은 네 총의 두 변종 모두
  //  (들1) 실외의 바탕(가장 시끄러운 바탕: 주변음 + 걷는 동안 마이크를 스치는 바람, 두 400 ms 크기의 전력 합) 대비: 재장전 ≥ 바탕 + 10 dB, 한 발 맞은 숨 ≥ 바탕 + 2 dB, 걷는 숨 ≥ 바탕 − 3 dB.
  //  바람은 2026-12-07 독립 검토로 더했다: 게임에서 실외를 걸으면 늘 나는데 바탕에 없었다
  //  (들2) 실외 총성(가장 작게 들리는 총성) 대비: 총성 − 15 dB ≤ 재장전 ≤ 총성 − 9 dB, 한 발 맞은 숨 ≥ 총성 − 26 dB
  {
    const ambA = by('ambient_outdoor')?.loud400, windL = by('wind_walk_outdoor')?.loud400;
    const ambL = ambA == null || windL == null ? null : +(10 * Math.log10(10 ** (ambA / 10) + 10 ** (windL / 10))).toFixed(1), shotL = by('gunshot_outdoor')?.loud400, hit = lvl('hit'), walk = lvl('walk');
    const rls = RELOADS.flatMap((k) => [['', by('reload_' + k)], ["'", by('reload_' + k + '_v1')]].map(([v, s]) => ({ n: RNAME[k] + v, v: s?.loud400 })));
    if (ambL == null || shotL == null || hit == null || walk == null || rls.some((x) => x.v == null)) {
      for (const n of ['(들1)', '(들2)']) checks.push({ name: `${n} 숨과 재장전이 들린다`, ok: false, detail: '잴 수 없음(주변음·걷는 바람·총성·breath_lvl·재장전의 loud400)' });
    } else {
      const rmin = Math.min(...rls.map((x) => x.v)), rmax = Math.max(...rls.map((x) => x.v)), lo = rls.filter((x) => x.v < ambL + 10);
      const ok1 = !lo.length && hit >= ambL + 2 && walk >= ambL - 3;
      checks.push({ name: '(들1) 숨과 재장전이 실외 바탕 위로 들린다(400 ms 크기, 바탕 = 주변음 + 걷는 바람: 재장전 ≥ 바탕 + 10 dB, 한 발 맞은 숨 ≥ 바탕 + 2 dB, 걷는 숨 ≥ 바탕 − 3 dB)', ok: ok1,
        detail: `실외 바탕 ${ambL} LUFS(주변음 ${ambA}, 걷는 바람 ${windL}) / 재장전 ${rmin}~${rmax} (바탕 + ${(rmin - ambL).toFixed(1)}~${(rmax - ambL).toFixed(1)} dB) / 한 발 맞은 숨 ${hit} (${(hit - ambL).toFixed(1)} dB), 걷는 숨 ${walk} (${(walk - ambL).toFixed(1)} dB)` + (lo.length ? ` / 못 넘음: ${lo.map((x) => x.n).join(', ')}` : '') });
      const out2 = rls.filter((x) => x.v < shotL - 15 || x.v > shotL - 9);
      checks.push({ name: '(들2) 숨과 재장전이 총성에 맞는 크기로 들린다(400 ms 크기: 실외 총성 − 15 dB ≤ 재장전 ≤ 총성 − 9 dB, 한 발 맞은 숨 ≥ 총성 − 26 dB)', ok: !out2.length && hit >= shotL - 26,
        detail: `실외 총성 ${shotL} LUFS / 재장전 ${rls.map((x) => `${x.n} ${x.v}`).join(', ')} (총성 − ${(shotL - rmax).toFixed(1)}~${(shotL - rmin).toFixed(1)} dB) / 한 발 맞은 숨 총성 − ${(shotL - hit).toFixed(1)} dB` + (out2.length ? ` / 벗어남: ${out2.map((x) => x.n).join(', ')}` : '') });
    }
  }

  // (음6) 게임의 소리 길(play)과 측정(offlineStats render)이 같은 크기를 낸다(400 ms 크기와 봉우리 ±0.5 dB). 다르면 모든 소리 검사가 게임과 다른 것을 잰다(2026-12-07)
  {
    const pc = stats.pathCheck || [];
    const bad = pc.filter((x) => !(Math.abs(x.game400 - x.measure400) <= 0.5 && Math.abs(x.gamePeak - x.measurePeak) <= 0.5));
    checks.push({ name: '(음6) 게임의 소리 길과 측정의 길이 같은 크기를 낸다(400 ms 크기·봉우리 ±0.5 dB)', ok: pc.length >= 3 && !bad.length,
      detail: pc.length ? pc.map((x) => `${x.name} 게임 ${x.game400}/${x.gamePeak} dBFS, 측정 ${x.measure400}/${x.measurePeak}`).join(' / ') : '잴 수 없음(pathCheck 없음)' });
  }

  const clipped = stats.sounds.filter(s => s.clipped).map(s => s.name);
  checks.push({ name: '최종 출력 클리핑(0 dBFS 초과) 없음', ok: clipped.length === 0, detail: clipped.join(', ') || '없음' });
  checks.push({ name: '콘솔 오류 없음', ok: errors.length === 0, detail: errors.join(' | ') });
  return checks;
}
