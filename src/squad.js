// 분대 조율(2026-12-03 '봇이 넷이서 한꺼번에 빨리 다가옴'): 소리로만 알아챈 봇들이 같은 시각에 출발해 같은 빠르기로 몰려오지 않게,
// 플레이어 쪽으로 다가가는 '차례'를 나눈다. 전에는 봇 넷이 각자 판단했고 몇 명이 이미 가고 있는지 보는 자리가 없었다.
//  - 차례를 받은 봇만 소리 난 쪽으로 간다(조사·수색). 나머지는 제자리에서 경계한다(bots.js 'alert').
//  - 동시에 차례를 가진 봇은 DIFF.squad.press명까지, 차례를 줄 때마다 gap + 난수×gapSpread초 쉰다.
//  - 차례는 봇이 플레이어를 보거나(닿음) 쓰러지면 돌아온다. leash초가 지나도 못 찾으면 시간이 다 되어 돌아온다(그 봇은 하던 수색을 이어 간다).
// 난수는 판마다 따로 둔다(게임 공용 난수는 플레이어 탄 퍼짐과 같은 열이라, 분대 판단이 그 흐름을 밀지 않게 한다).
import { DIFF } from './difficulty.js';

export class Squad {
  constructor(game) { this.g = game; this.reset(); }

  reset() {
    let a = (0x51ed27 ^ Math.imul((this.g.round ?? 0) + 7, 0x9e3779b1)) >>> 0;
    this.rng = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    this.turns = new Map();   // 봇 → 차례를 받은 시각
    this.nextGrant = 0;
  }

  has(bot) { return this.turns.has(bot); }

  // 소리로만 알아챈 봇이 그 자리에서 경계하다가 다가가기로 마음먹기까지의 시간(역할마다 다르다)
  decide(bot) {
    const D = DIFF.squad.decide[bot.role === 'flank' ? 'flank' : 'hold'];
    return D[0] + this.rng() * (D[1] - D[0]);
  }
  retry() { const R = DIFF.squad.retry; return R[0] + this.rng() * (R[1] - R[0]); }

  // 다가갈 차례를 청한다. 주면 true
  request(bot, now) {
    this.prune(now);
    if (this.turns.has(bot)) return true;
    const S = DIFF.squad;
    if (this.turns.size >= S.press || now < this.nextGrant) return false;
    this.turns.set(bot, now);
    this.nextGrant = now + S.gap + this.rng() * S.gapSpread;
    return true;
  }

  release(bot) { this.turns.delete(bot); }

  prune(now) {
    for (const [b, t] of this.turns) if (!b.alive || now - t > DIFF.squad.leash) this.turns.delete(b);
  }
}
