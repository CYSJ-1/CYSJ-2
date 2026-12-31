/* 年兽牌 · 对抗 人机 AI —— 简单启发式：算伤害/斩杀、按血量估值防守、按手牌配合估值增益，逐张出牌直到不能/不值得再出 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./duel-core.js'));
  else root.DuelAI = factory(root.DuelCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';

  function scoreDef(g, idx, d) {
    const p = g.players[idx], opp = g.players[1 - idx];
    if (d.cost > p.energy) return -1;
    if (Core.isSecret(d) && p.secrets.length >= Core.MAX_SECRETS) return -1;
    if (d.cat === '攻') {
      const pv = Core.previewAttack(g, idx, d);
      // 引祸反噬时这张攻牌打的是自己：不参与斩杀计分，直接不出（自伤永远不划算）
      if (pv.self) return -1;
      const tgt = opp;
      const eff = Math.min(pv.dmg, tgt.shield + tgt.hp);
      let s = eff * 1.6;
      if (pv.dmg >= tgt.shield + tgt.hp) s += 1000;
      s += (d.draw || 0) * 2;
      s += (d.burn || 0) * 2;
      if (d.consumeFireX) s += opp.fire * 1.5;
      return s;
    }
    if (d.cat === '陷' || d.cat === '反') return 4;
    const hp = p.hp, missing = p.maxHp - p.hp;
    const atkInHand = p.hand.reduce((n, id) => n + (Core.CARD[id].cat === '攻' ? 1 : 0), 0);
    let s = 0;
    if (d.shield) {
      let sh = d.shield;
      if (d.shieldIfHas && p.shield > 0) sh += d.shieldIfHas;
      if (d.firstCardShield && p.cardsPlayedThisTurn === 0) sh += d.firstCardShield;
      s += sh * (hp < 20 ? 1.4 : 0.8);
    }
    if (d.lowShield) s += (hp <= (d.lowHp || 15) ? d.lowShield : (d.shield || 0)) * (hp < 20 ? 1.4 : 0.8);
    if (d.heal) s += Math.min(d.heal, missing) * (hp < 20 ? 1.5 : 0.5);
    if (d.healIfShield) s += (p.shield > 0 ? Math.min(d.healIfShield - (d.heal || 0), missing) : 0) * (hp < 20 ? 1.5 : 0.5);
    if (d.draw) s += d.draw * 2.2;
    if (d.energy) s += d.energy * 2.5;
    if (d.nextAtkBonus) s += atkInHand > 0 ? d.nextAtkBonus * 0.9 : 0.3;
    if (d.atkBuff) s += atkInHand * 0.9;
    if (d.comboDraw) s += 3;
    if (d.discover) s += 4;
    if (d.reveal) s += 0.2;
    if (d.equip) s += 4 + (d.equip.atkBonus ? 1 : 0);
    if (d.field) s += 4.5;
    if (d.drainEnergy) s += 2;
    if (d.stealHand) s += 3;
    if (d.discardOpp) s += 2.5;
    if (d.redirect) s += 2;
    if (d.drawPenalty) s += 2;
    if (d.burn) s += 2.5;
    if (d.burnExtraIfFire && opp.fire > 0) s += 2;
    if (d.id === 'oldman') s += 2;
    if (d.id === 'box') s += p.secrets.length > 0 ? 2 : 0;
    if (d.id === 'craft') s += Math.min(2, p.secrets.length) * 2;
    if (d.id === 'icing') s += (p.hp >= opp.hp ? 2 : 0) * 2.2;
    if (d.id === 'charcoal') s += (Math.min(hp <= 15 ? (d.healLow || 6) : (d.healHigh || 2), missing) - Math.min(d.heal || 0, missing)) * (hp < 20 ? 1.5 : 0.5);
    if (d.id === 'latecomer') s += (p.hp < opp.hp ? 5 : 0) + (p.hp < opp.hp ? 2.2 : 0);
    if (d.id === 'borrowyear') s += p.disruptPlayedThisTurn ? 2.5 : 0;
    if (d.id === 'watch') s += (opp.hand.length > p.hand.length ? 1 : 0) * 2.2;
    if (d.id === 'firestart') { } // burn already counted
    return s + 0.5;
  }

  function chooseDiscover(g, idx) {
    const pd = g.pending;
    if (!pd || !pd.options || !pd.options.length) return g;
    let best = 0, bs = -Infinity;
    pd.options.forEach((id, i) => { const s = scoreDef(g, idx, Core.CARD[id]); if (s > bs) { bs = s; best = i; } });
    Core.chooseDiscover(g, idx, best);
    return g;
  }

  function takeTurn(g, idx) {
    let guard = 0;
    while (g.phase === 'playing' && g.current === idx && guard++ < 80) {
      if (g.pending) {
        if (g.pending.player === idx) { chooseDiscover(g, idx); continue; }
        return g;
      }
      let best = -1, bs = -Infinity;
      const hand = g.players[idx].hand;
      for (let i = 0; i < hand.length; i++) {
        const s = scoreDef(g, idx, Core.CARD[hand[i]]);
        if (s > bs) { bs = s; best = i; }
      }
      if (best < 0 || bs <= 0.6) break;
      try { Core.playCard(g, idx, best); } catch (e) { break; }
    }
    if (g.phase === 'playing' && g.current === idx && !g.pending) Core.endTurn(g, idx);
    return g;
  }

  // 让 AI 操纵第 idx 位，一直打到游戏结束（供测试/模拟）
  function runGame(g, idx) {
    let guard = 0;
    while (g.phase === 'playing' && guard++ < 500) {
      if (g.pending) { if (g.pending.player === (g.current)) chooseDiscover(g, g.current); continue; }
      // 两位都按 AI 打（若 idx 不是当前玩家也照打，测试用）
      takeTurn(g, g.current);
    }
    return g;
  }

  return { scoreDef, chooseDiscover, takeTurn, runGame };
});
