// 난이도 표(3단계 ④): 교전의 길이를 정하는 수를 한곳에 둔다. 봇(bots.js)과 게임(main.js)은 이 표만 읽는다.
// 수를 고치면 check의 교전 표(난1~난3, src/aiaudit.js duel)로 교전 전체가 어떻게 바뀌는지 본다.
// 전에는 이 수들이 bots.js 세 곳과 main.js 한 곳에 흩어져 있어, 다른 묶음을 고칠 때마다 난이도가 아무도 모르게 움직였다.
export const DIFF = {
  // 봇이 플레이어를 처음 본 뒤 첫 발까지(사람의 반응 시간): base + 난수×spread, 경계하지 않았으면 +unalerted, 거리 1 m마다 +perM, slowP 확률로 +slow(딴 데 정신이 팔림)
  // 경계하지 않던 봇이 맞았을 때 놀라 멈칫하는 시간도 이 수(경계하지 않은 몫 포함)를 쓴다
  react: { base: 0.22, spread: 0.42, unalerted: 0.3, perM: 0.006, slowP: 0.12, slow: 0.35 },
  // 놀라 멈칫하는 동안 또 맞으면 적어도 again + 난수×againSpread초 더 휘청인다
  startle: { again: 0.2, againSpread: 0.2 },
  // 이미 보던 플레이어에게 교전으로 바꿀 때의 첫 발(순찰, 수색, 우회 중)
  reengage: { base: 0.15, spread: 0.25 },
  // 조준 오차(rad, 탄 방향에 더하는 정규분포의 표준편차): 처음 start + 난수×startSpread(+ 플레이어가 뛰면 sprint), 교전하는 동안 floor + 거리×floorPerM으로 초당 settle 빠르기로 줄어든다
  aim: { start: 0.05, startSpread: 0.05, sprint: 0.04, floor: 0.018, floorPerM: 0.0009, settle: 1.1,
    // 쏠 때 곱하는 배율: 플레이어가 움직이면 1 + 속도×moving, 앉아 있으면 +crouch, 봇이 엄폐 중이면 cover배
    moving: 0.22, crouch: 0.25, cover: 1.4,
    // 제압당한 봇(느낀 제압 0.3 넘음): 오차가 suppBase + 느낀 제압×suppK보다 작아지지 않는다
    suppBase: 0.03, suppK: 0.05 },
  // 점사: min + 난수×extra발(정수), 발 사이 gap + 난수×gapSpread, 점사 사이 pause + 난수×pauseSpread
  burst: { min: 2, extra: 4, gap: 0.1, gapSpread: 0.06, pause: 0.45, pauseSpread: 0.8 },
  // 명중 뒤 확인: 봇의 탄이 플레이어를 맞히면 점사를 끊고 base + 난수×spread초 뒤에 다음 발을 쏜다(사람 사수는 맞힌 뒤 상대가 어떻게 됐는지 본다).
  // 이것이 없으면 가까운 거리에서 한 번의 점사(0.1~0.16 s 간격)로 세 발이 들어가, 사람이 알아채고 돌아서기 전에 쓰러졌다(교전 표 (난2)(난3))
  assess: { base: 0.35, spread: 0.25 },
  // 맞은 봇이 바로 응사할 때: 다음 발까지 base + 난수×spread 안쪽, 조준 오차는 적어도 err
  hitReply: { base: 0.12, spread: 0.25, err: 0.06 },
  // 봇 탄이 플레이어에게 주는 피해(체력 100): base + 난수×spread
  playerDamage: { base: 36, spread: 8 },
  // 플레이어 탄이 봇에게 주는 피해(체력 100)
  botDamage: { head: 100, torso: 55, torsoSpread: 8, limb: 34, limbSpread: 4 },
  // 놓친 플레이어 찾기: 수색을 시작하고 after초가 지나거나 tries번째 수색이 넘으면 플레이어 둘레 rMin~rMax m로 몰아간다
  hunt: { after: 18, tries: 3, rMin: 2, rMax: 6 },
  // 분대(squad.js, 2026-12-03): 멀리서(closeD m 밖) 소리로만 알아챈 봇은 제자리에서 경계하다가 decide초 뒤 다가갈 차례를 청한다(못 받으면 retry초 뒤 다시).
  // 동시에 다가가는 봇은 press명까지, 차례 사이에 gap + 난수×gapSpread초. 차례는 플레이어를 보거나 쓰러지면, 또는 leash초 뒤 돌아온다.
  // 다가가는 빠르기(m/s): 소리 쪽으로 probe, 우회 역할 flank, 맞붙었던 플레이어를 쫓을 때 chase, 목표 slowD m 안에서는 slow를 넘지 않는다.
  // 전에는 들은 봇이 모두 0.3~1.1초 뒤 2.2 m/s(우회 3.3)로 곧장 와서, 총성 한 번에 셋 넷이 10초 안에 몰려 닿았다(aiaudit approach, check (다1)(다2))
  squad: { closeD: 10, decide: { flank: [1.5, 4], hold: [6, 12] }, retry: [1, 2], press: 2, gap: 9, gapSpread: 6, leash: 45,
    speed: { probe: 1.5, flank: 2.0, chase: 1.9, slow: 1.2, slowD: 8 } },
};
