/* 年兽牌 · 对抗（duel）核心规则 v0.1 —— 两人各拿一套 30 张卡组对打（人机/联机共用）
 * 规则：双方 30 灯火；轮到谁抽 2 张、力气 3（后手首回合 +1 力气、开局 +3 护盾），手牌保留（上限 8），可用牌任意顺序出；
 * 牌库抽空后每少抽 1 张扣 1 灯火（疲劳）；把对手灯火打到 0 获胜。
 * 关键词：连击（本回合已出过攻牌）、火（对手回合结束受火层数伤害，每回合减 1 层）、护盾、盖牌（陷阱/反制，最多 3 张）。
 * 纯逻辑、无定时器、无外部随机（内置种子 LCG，可复现）；服务端权威与本地人机共用本文件。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DuelCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HP = 30, ENERGY = 3, DRAW = 2, HAND_MAX = 8, MAX_SECRETS = 3, DECK_SIZE = 30, MAX_COPIES = 2;
  const SECOND_SHIELD = 3; // 后手开局补偿：+3 护盾（AI 对 AI 3000 局：先手胜率 59.4% → 50.1%）

  const SCHOOLS = [
    { id: 'bao', name: '爆 · 爆竹', tag: '爆' },
    { id: 'shou', name: '守 · 守岁', tag: '守' },
    { id: 'ji', name: '机 · 机关', tag: '机' },
    { id: 'sui', name: '岁 · 岁时', tag: '岁' },
  ];
  const SCHOOL_NAME = { bao: '爆 · 爆竹', shou: '守 · 守岁', ji: '机 · 机关', sui: '岁 · 岁时' };

  // ---------- 卡池：4 流派 × 15 张 = 60 张 ----------
  const CARDS = [];
  const CARD = {};
  function def(c) { CARDS.push(c); CARD[c.id] = c; return c; }

  // 爆 · 爆竹 —— 连击（本回合已出过攻牌加伤）、火（回合结束灼烧）
  def({ id: 'kicker', name: '二踢脚', cost: 0, school: 'bao', cat: '攻', dmg: 2, combo: 2, desc: '造成 2 点伤害。连击：本回合已出过攻牌时，额外 +2 伤。' });
  def({ id: 'firecracker', name: '鞭炮', cost: 1, school: 'bao', cat: '攻', dmg: 5, desc: '造成 5 点伤害。' });
  def({ id: 'monkey', name: '窜天猴', cost: 1, school: 'bao', cat: '攻', dmg: 3, draw: 1, desc: '造成 3 点伤害；抽 1 张牌。' });
  def({ id: 'double', name: '双响炮', cost: 2, school: 'bao', cat: '攻', dmg: 6, combo: 3, desc: '造成 6 点伤害。连击：本回合已出过攻牌时，额外 +3 伤。' });
  def({ id: 'thunder', name: '雷公炮', cost: 2, school: 'bao', cat: '攻', dmg: 6, ifFireDmg: 4, desc: '造成 6 点伤害；若对手有「火」，额外 +4 伤。' });
  def({ id: 'rain', name: '爆竹雨', cost: 3, school: 'bao', cat: '攻', dmg: 8, burn: 1, desc: '造成 8 点伤害；给对手 1 层「火」。' });
  def({ id: 'openfire', name: '开门炮', cost: 1, school: 'bao', cat: '攻', dmg: 3, combo: 4, desc: '造成 3 点伤害。连击：本回合已出过攻牌时，额外 +4 伤。' });
  def({ id: 'rocket', name: '冲天炮', cost: 3, school: 'bao', cat: '攻', dmg: 7, combo: 4, desc: '造成 7 点伤害。连击：本回合已出过攻牌时，额外 +4 伤。' });
  def({ id: 'firestart', name: '引火', cost: 1, school: 'bao', cat: '具', burn: 2, burnExtraIfFire: 1, desc: '给对手 2 层「火」；若对手已有火，再 +1 层。' });
  def({ id: 'firetree', name: '火树银花', cost: 2, school: 'bao', cat: '攻', consumeFireX: 3, minDmg: 2, desc: '消耗对手全部「火」，每层造成 3 点伤害（至少 2）。' });
  def({ id: 'borrow', name: '借火', cost: 1, school: 'bao', cat: '具', nextAtkBonus: 3, draw: 1, desc: '本回合下一张攻牌伤害 +3；抽 1 张牌。' });
  def({ id: 'gong', name: '铜锣', cost: 1, school: 'bao', cat: '具', atkBuff: 1, desc: '本回合你的攻牌伤害 +1。' });
  def({ id: 'powder', name: '火药桶', cost: 2, school: 'bao', cat: '场', field: { id: 'powder', name: '火药桶', attackBonus: 1, secondAttackDmg: 2 }, desc: '场地：你的攻牌伤害 +1；每回合你打出第 2 张攻牌时，对对手造成 2 点伤害。' });
  def({ id: 'chain', name: '连环炮', cost: 2, school: 'bao', cat: '具', comboDraw: 2, desc: '本回合你每打出一张攻牌，抽 1 张牌（最多 2 次）。' });
  def({ id: 'lucky', name: '压岁', cost: 0, school: 'bao', cat: '具', energy: 1, nextAtkBonus: 1, desc: '本回合 +1 力气；本回合下一张攻牌伤害 +1。' });

  // 守 · 守岁 —— 护盾联动、回复、反打
  def({ id: 'redpaper', name: '红纸', cost: 1, school: 'shou', cat: '防', shield: 4, desc: '获得 4 点护盾。' });
  def({ id: 'door', name: '门神', cost: 2, school: 'shou', cat: '防', shield: 6, desc: '获得 6 点护盾。' });
  def({ id: 'cake', name: '年糕', cost: 1, school: 'shou', cat: '防', heal: 3, healIfShield: 5, desc: '回复 3 灯火；若你有护盾，改为回复 5。' });
  def({ id: 'soup', name: '回春汤', cost: 1, school: 'shou', cat: '防', heal: 4, desc: '回复 4 灯火。' });
  def({ id: 'lampfair', name: '灯会', cost: 2, school: 'shou', cat: '防', shield: 3, draw: 1, desc: '获得 3 点护盾；抽 1 张牌。' });
  def({ id: 'fortify', name: '固若金汤', cost: 2, school: 'shou', cat: '防', shield: 5, shieldIfHas: 2, desc: '获得 5 点护盾；若你已有护盾，再 +2。' });
  def({ id: 'shieldbash', name: '盾击', cost: 1, school: 'shou', cat: '攻', shieldSlam: true, minDmg: 2, desc: '消耗你全部护盾，对对手造成等量伤害（至少 2）。' });
  def({ id: 'ward', name: '守岁符', cost: 1, school: 'shou', cat: '陷', secret: true, desc: '盖牌：对手下一次攻击你的伤害减半（向上取整）。' });
  def({ id: 'peach', name: '桃木剑', cost: 1, school: 'shou', cat: '具', equip: { id: 'peach', name: '桃木剑', atkBonus: 1 }, desc: '装备：你的攻牌伤害 +1。' });
  def({ id: 'lantern', name: '灯笼', cost: 2, school: 'shou', cat: '具', equip: { id: 'lantern', name: '灯笼', turnStartShield: 1 }, desc: '装备：你回合开始时 +1 盾。' });
  def({ id: 'lanternst', name: '灯笼街', cost: 2, school: 'shou', cat: '场', field: { id: 'lanternst', name: '灯笼街', turnStartShield: 1, shieldSlamBonus: 2 }, desc: '场地：你回合开始时 +1 盾；你的「盾击」伤害 +2。' });
  def({ id: 'hideblade', name: '藏锋', cost: 1, school: 'shou', cat: '防', shield: 2, nextAtkBonus: 2, desc: '获得 2 盾；本回合下一张攻牌伤害 +2。' });
  def({ id: 'incense', name: '香火', cost: 1, school: 'shou', cat: '具', heal: 2, draw: 1, desc: '回复 2 灯火；抽 1 张牌。' });
  def({ id: 'suilamp', name: '岁灯', cost: 0, school: 'shou', cat: '防', shield: 1, firstCardShield: 2, desc: '获得 1 盾；若这是你本回合第一张牌，再 +2 盾。' });
  def({ id: 'laststand', name: '最后一搏', cost: 2, school: 'shou', cat: '防', shield: 3, lowShield: 10, lowHp: 15, desc: '灯火 ≤15 时 +10 盾，否则 +3 盾。' });

  // 机 · 机关 —— 盖牌、陷阱、装备、抽牌
  def({ id: 'cash', name: '压岁钱', cost: 0, school: 'ji', cat: '具', energy: 1, desc: '本回合 +1 力气。' });
  def({ id: 'fu', name: '福字', cost: 1, school: 'ji', cat: '具', draw: 2, desc: '抽 2 张牌。' });
  def({ id: 'luckybag', name: '开福袋', cost: 1, school: 'ji', cat: '具', discover: true, desc: '发现：从 3 张随机牌中选 1 张加入手牌。' });
  def({ id: 'mirror', name: '照妖镜', cost: 0, school: 'ji', cat: '具', reveal: true, desc: '查看对手手牌，直到你的下回合开始。' });
  def({ id: 'crackerstall', name: '爆竹摊', cost: 2, school: 'ji', cat: '场', field: { id: 'crackerstall', name: '爆竹摊', trapOnPlay: 2 }, desc: '场地：每当你盖下一张牌，对对手造成 2 点伤害。' });
  def({ id: 'fair', name: '庙会', cost: 2, school: 'ji', cat: '场', field: { id: 'fair', name: '庙会', turnStartDraw: 1 }, desc: '场地：你回合开始时抽 1 张牌。' });
  def({ id: 'snare', name: '绊马索', cost: 1, school: 'ji', cat: '陷', secret: true, reduce: 4, desc: '盖牌：对手下一次攻击伤害 −4。' });
  def({ id: 'firetrap', name: '爆竹陷', cost: 1, school: 'ji', cat: '陷', secret: true, reflect: 8, desc: '盖牌：对手攻击你时，对其造成 8 点伤害。' });
  def({ id: 'standin', name: '替身符', cost: 1, school: 'ji', cat: '陷', secret: true, keepHp: 3, desc: '盖牌：你受到致命伤害时，改为剩 3 灯火。' });
  def({ id: 'emptycity', name: '空城计', cost: 1, school: 'ji', cat: '陷', secret: true, draw: 1, desc: '盖牌：对手下一张「扰」牌无效，你抽 1 张牌。' });
  def({ id: 'caltrop', name: '铁蒺藜', cost: 1, school: 'ji', cat: '陷', secret: true, reflect: 2, desc: '盖牌：对手攻击你后，对其造成 2 点伤害。' });
  def({ id: 'box', name: '机关匣', cost: 2, school: 'ji', cat: '具', draw: 2, energy: 1, desc: '抽 2 张牌；若你有盖牌，本回合 +1 力气。' });
  def({ id: 'craft', name: '巧手', cost: 1, school: 'ji', cat: '具', maxDraw: 2, desc: '你每有 1 张盖牌，抽 1 张牌（最多 2 张）。' });
  def({ id: 'oldman', name: '老匠人', cost: 2, school: 'ji', cat: '具', draw: 1, desc: '从牌库随机取一张「陷」牌盖下；抽 1 张牌。' });
  def({ id: 'bird', name: '机关鸟', cost: 1, school: 'ji', cat: '攻', dmg: 4, ifSecretDmg: 3, desc: '造成 4 点伤害；若你有盖牌，额外 +3 伤。' });

  // 岁 · 岁时 —— 拆台、手牌与力气干扰、条件牌
  def({ id: 'trip', name: '绊脚', cost: 1, school: 'sui', cat: '扰', drainEnergy: 1, desc: '对手下回合力气 −1。' });
  def({ id: 'steal', name: '窃岁', cost: 2, school: 'sui', cat: '扰', stealHand: 1, desc: '随机偷取对手 1 张手牌。' });
  def({ id: 'divert', name: '引祸', cost: 1, school: 'sui', cat: '扰', redirect: true, desc: '对手下回合第一张攻牌改为攻击自己。' });
  def({ id: 'watch', name: '打更', cost: 1, school: 'sui', cat: '具', draw: 3, bonusDraw: 1, desc: '抽 3 张牌；若对手手牌比你多，再抽 1 张。' });
  def({ id: 'exploit', name: '趁虚而入', cost: 1, school: 'sui', cat: '攻', dmg: 4, ifNoShieldDmg: 3, desc: '造成 4 点伤害；若对手没有护盾，额外 +3 伤。' });
  def({ id: 'snatch', name: '顺手牵羊', cost: 1, school: 'sui', cat: '扰', discardOpp: 1, desc: '对手随机弃 1 张手牌。' });
  def({ id: 'wuxie', name: '无懈', cost: 0, school: 'sui', cat: '反', secret: true, desc: '盖牌（反制）：对手下一张「扰」牌无效。' });
  def({ id: 'retort', name: '回敬', cost: 0, school: 'sui', cat: '反', secret: true, dmg: 2, desc: '盖牌（反制）：对手下一张「扰」牌无效，并对其造成 2 点伤害。' });
  def({ id: 'icing', name: '锦上添花', cost: 1, school: 'sui', cat: '条', drawHigh: 2, drawLow: 1, desc: '你的灯火不低于对手时抽 2 张，否则抽 1 张。' });
  def({ id: 'charcoal', name: '雪中送炭', cost: 1, school: 'sui', cat: '条', healLow: 8, healHigh: 3, desc: '你的灯火 ≤15 时回复 8 灯火，否则回复 3。' });
  def({ id: 'latecomer', name: '后来居上', cost: 2, school: 'sui', cat: '条', energyLow: 2, energyHigh: 1, drawLow: 1, desc: '灯火低于对手时：本回合 +2 力气并抽 1 张；否则 +1 力气。' });
  def({ id: 'yearend', name: '年关', cost: 2, school: 'sui', cat: '攻', dmg: 6, ifLowHpDmg: 4, lowHp: 15, desc: '造成 6 点伤害；若对手灯火 ≤15，额外 +4 伤。' });
  def({ id: 'cutdraw', name: '断更', cost: 2, school: 'sui', cat: '扰', drawPenalty: 1, desc: '对手下回合少抽 1 张牌。' });
  def({ id: 'borrowyear', name: '借岁', cost: 0, school: 'sui', cat: '具', energy: 1, energyExtra: 1, desc: '本回合 +1 力气；若你本回合出过「扰」牌，再 +1 力气。' });
  def({ id: 'drum', name: '更鼓楼', cost: 2, school: 'sui', cat: '场', field: { id: 'drum', name: '更鼓楼', disruptOnPlay: 6 }, desc: '场地：每当你打出一张「扰」牌，对对手造成 6 点伤害。' });

  // v8.2 平衡：默认卡组（爆+守）不再是「爆守 30 张各 1 张」，改为少 3 张弱牌（连环炮/火药桶/火树银花）、多 3 张强牌第 2 张（鞭炮/双响炮/雷公炮）
  const DEFAULT_DECK = ['kicker', 'firecracker', 'monkey', 'double', 'thunder', 'rain', 'openfire', 'rocket', 'firestart', 'borrow', 'gong', 'lucky',
    'redpaper', 'door', 'cake', 'soup', 'lampfair', 'fortify', 'shieldbash', 'ward', 'peach', 'lantern', 'lanternst', 'hideblade', 'incense', 'suilamp', 'laststand',
    'firecracker', 'double', 'thunder'];
  // 流派推荐卡组（30 张）：本派牌全带 1 张 + 通用攻防底子；爆派两种全 ×2
  const RECOMMEND = {
    bao: CARDS.filter(c => c.school === 'bao').flatMap(c => [c.id, c.id]),
    shou: ['firecracker', 'firecracker', 'kicker', 'kicker', 'openfire', 'openfire', 'double', 'double', 'thunder', 'thunder', 'monkey', 'monkey', 'gong', 'gong', 'borrow']
      .concat(CARDS.filter(c => c.school === 'shou').map(c => c.id)),
    ji: ['firecracker', 'firecracker', 'kicker', 'kicker', 'openfire', 'openfire', 'monkey', 'monkey', 'thunder', 'thunder', 'redpaper', 'redpaper', 'door', 'cake', 'cake']
      .concat(CARDS.filter(c => c.school === 'ji').map(c => c.id)),
    sui: ['firecracker', 'firecracker', 'kicker', 'kicker', 'openfire', 'openfire', 'double', 'double', 'thunder', 'thunder', 'redpaper', 'redpaper', 'door', 'soup', 'soup']
      .concat(CARDS.filter(c => c.school === 'sui').map(c => c.id)),
  };
  function recommendDeck(schoolId) {
    return (RECOMMEND[schoolId] || []).slice();
  }

  // ---------- 小工具 ----------
  function rngNext(g) {
    let t = (g.rng = (g.rng + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function randInt(g, n) { return Math.floor(rngNext(g) * n); }
  function shuffle(g, arr) {
    for (let i = arr.length - 1; i > 0; i--) { const j = randInt(g, i + 1); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  }
  function log(g, text) { g.log.push(text); if (g.log.length > 200) g.log.shift(); }
  function isSecret(def) { return def.cat === '陷' || def.cat === '反'; }
  function hasCard(id) { return typeof id === 'string' && Object.prototype.hasOwnProperty.call(CARD, id); }
  function validateDeck(deck) {
    if (!Array.isArray(deck)) return { ok: false, error: '卡组必须是数组' };
    if (deck.length !== DECK_SIZE) return { ok: false, error: '卡组必须正好 ' + DECK_SIZE + ' 张（现在 ' + deck.length + ' 张）' };
    const cnt = Object.create(null);
    for (const id of deck) {
      if (!hasCard(id)) return { ok: false, error: '未知牌：' + id };
      cnt[id] = (cnt[id] || 0) + 1;
      if (cnt[id] > MAX_COPIES) return { ok: false, error: '每种牌最多 ' + MAX_COPIES + ' 张：' + CARD[id].name };
    }
    return { ok: true, error: null };
  }

  function newPlayer(idx, input, deck) {
    return {
      id: idx, name: input.name || ('玩家' + (idx + 1)), hp: HP, maxHp: HP, shield: 0, energy: 0,
      hand: [], deck: deck.slice(), discard: [], secrets: [], equip: null, field: null, fire: 0,
      nextAtkBonus: 0, attackBuff: 0, comboDrawLeft: 0, energyMod: 0, drawMod: 0,
      redirectNextAttack: false, revealOpp: false,
      attacksThisTurn: 0, cardsPlayedThisTurn: 0, disruptPlayedThisTurn: 0, turnsTaken: 0,
    };
  }

  function createGame(opts) {
    opts = opts || {};
    const p1 = opts.p1 || {}, p2 = opts.p2 || {};
    const v1 = validateDeck(p1.deck), v2 = validateDeck(p2.deck);
    if (!v1.ok) throw new Error('先手卡组：' + v1.error);
    if (!v2.ok) throw new Error('后手卡组：' + v2.error);
    const g = {
      seed: (opts.seed >>> 0) || 1, rng: ((opts.seed >>> 0) || 1) | 0, phase: 'playing', winner: null,
      current: 0, turnNo: 0, players: [newPlayer(0, p1, p1.deck), newPlayer(1, p2, p2.deck)],
      pending: null, log: [],
    };
    shuffle(g, g.players[0].deck); shuffle(g, g.players[1].deck);
    beginTurn(g, 0);
    g.players[1].shield += SECOND_SHIELD;
    return g;
  }

  function beginTurn(g, idx) {
    const p = g.players[idx];
    p.attacksThisTurn = 0; p.cardsPlayedThisTurn = 0; p.disruptPlayedThisTurn = 0; p.comboDrawLeft = 0;
    p.revealOpp = false;
    const firstBonus = (idx === 1 && p.turnsTaken === 0) ? 1 : 0;
    p.energy = Math.max(0, ENERGY + firstBonus + p.energyMod); p.energyMod = 0;
    const drawN = Math.max(0, DRAW + p.drawMod); p.drawMod = 0;
    p.turnsTaken++; g.turnNo++;
    log(g, '—— ' + p.name + ' 的回合（力气 ' + p.energy + '）——');
    drawCards(g, p, drawN);
    if (g.phase === 'playing' && p.field && p.field.turnStartDraw) drawCards(g, p, p.field.turnStartDraw);
    if (g.phase === 'playing' && p.equip && p.equip.turnStartShield) gainShield(g, p, p.equip.turnStartShield);
    if (g.phase === 'playing' && p.field && p.field.turnStartShield) gainShield(g, p, p.field.turnStartShield);
  }

  function drawCards(g, p, n) {
    for (let k = 0; k < n && g.phase === 'playing'; k++) {
      if (!p.deck.length) {
        log(g, p.name + ' 牌库已空，疲劳扣 1 灯火');
        dealDamage(g, p.id, 1, { bypassShield: true });
        continue;
      }
      const id = p.deck.shift();
      if (p.hand.length >= HAND_MAX) { p.discard.push(id); log(g, p.name + ' 手牌已满，抽到的牌爆掉了'); }
      else p.hand.push(id);
    }
  }

  function gainShield(g, p, n) {
    if (!n) return;
    p.shield += n; log(g, p.name + ' 获得 ' + n + ' 点护盾（共 ' + p.shield + '）');
  }
  function healPlayer(g, p, n) {
    const before = p.hp; p.hp = Math.min(p.maxHp, p.hp + n);
    if (p.hp > before) log(g, p.name + ' 回复 ' + (p.hp - before) + ' 点灯火（' + p.hp + '/' + p.maxHp + '）');
    return p.hp - before;
  }
  function takeSecret(p, id) {
    const i = p.secrets.findIndex(s => s.id === id);
    if (i < 0) return false;
    const s = p.secrets.splice(i, 1)[0]; p.discard.push(s.id); return true;
  }

  function dealDamage(g, idx, amount, opts) {
    opts = opts || {};
    if (g.phase !== 'playing') return 0;
    const t = g.players[idx];
    let amt = Math.max(0, Math.floor(amount || 0));
    if (!amt) return 0;
    let absorbed = 0;
    if (!opts.bypassShield) { absorbed = Math.min(t.shield, amt); t.shield -= absorbed; amt -= absorbed; }
    if (amt > 0) {
      if (t.hp - amt <= 0) {
        if (takeSecret(t, 'standin')) {
          t.hp = CARD.standin.keepHp || 3; log(g, t.name + ' 的替身符生效：灯火保留 ' + t.hp + ' 点');
        } else {
          t.hp = 0; g.phase = 'ended'; g.winner = 1 - idx;
          log(g, t.name + ' 灯火熄灭！' + g.players[1 - idx].name + ' 获胜');
        }
      } else t.hp -= amt;
    }
    if (absorbed) log(g, t.name + ' 的护盾挡下 ' + absorbed + ' 点（剩 ' + t.shield + '）');
    if (amt > 0) log(g, t.name + ' 受到 ' + amt + ' 点伤害（' + t.hp + '/' + t.maxHp + '）');
    return absorbed + amt;
  }

  function attackBonusOf(p) {
    // 攻牌增伤：下一张攻牌 +N、本回合攻牌 +N、装备、场地（对普通攻牌与盾击/火树银花一视同仁）
    let b = (p.nextAtkBonus || 0) + (p.attackBuff || 0);
    if (p.equip && p.equip.atkBonus) b += p.equip.atkBonus;
    if (p.field && p.field.attackBonus) b += p.field.attackBonus;
    return b;
  }

  function previewAttack(g, pIdx, cardOrId) {
    const def = typeof cardOrId === 'string' ? CARD[cardOrId] : cardOrId;
    const p = g.players[pIdx], opp = g.players[1 - pIdx];
    const self = p.redirectNextAttack;
    const tgt = self ? p : opp;
    const bonus = attackBonusOf(p);
    if (def.shieldSlam) {
      const d = p.shield + ((p.field && p.field.shieldSlamBonus) || 0);
      return { dmg: Math.max(0, Math.max(def.minDmg || 0, d) + bonus), targetIdx: tgt.id, self: self };
    }
    if (def.consumeFireX) {
      return { dmg: Math.max(0, Math.max(def.minDmg || 0, tgt.fire * def.consumeFireX) + bonus), targetIdx: tgt.id, self: self };
    }
    let dmg = def.dmg || 0;
    if (def.combo && p.attacksThisTurn > 0) dmg += def.combo;
    if (def.ifFireDmg && tgt.fire > 0) dmg += def.ifFireDmg;
    if (def.ifNoShieldDmg && tgt.shield <= 0) dmg += def.ifNoShieldDmg;
    if (def.ifLowHpDmg && tgt.hp <= (def.lowHp || 15)) dmg += def.ifLowHpDmg;
    if (def.ifSecretDmg && p.secrets.length > 0) dmg += def.ifSecretDmg;
    dmg += bonus;
    return { dmg: Math.max(0, dmg), targetIdx: tgt.id, self: self };
  }

  function resolveAttack(g, p, pIdx, opp, def) {
    const pv = previewAttack(g, pIdx, def);
    const targetIdx = pv.targetIdx, target = g.players[targetIdx];
    let dmg = pv.dmg;
    // 消耗增益/资源
    p.nextAtkBonus = 0;
    if (p.redirectNextAttack) p.redirectNextAttack = false;
    if (def.shieldSlam) p.shield = 0;
    if (def.consumeFireX) target.fire = 0;
    if (def.burn) target.fire += def.burn;
    // 防守方盖牌：绊马索 → 守岁符（仅当目标是对方本人）
    if (targetIdx !== pIdx) {
      if (takeSecret(target, 'snare')) { const red = CARD.snare.reduce || 4; dmg = Math.max(0, dmg - red); log(g, target.name + ' 的绊马索让伤害 −' + red); }
      if (takeSecret(target, 'ward')) { dmg = Math.ceil(dmg / 2); log(g, target.name + ' 的守岁符让伤害减半'); }
    }
    const who = targetIdx === pIdx ? p.name + '（引祸反噬）' : target.name;
    log(g, p.name + ' 打出「' + def.name + '」→ ' + who + '，伤害 ' + dmg);
    dealDamage(g, targetIdx, dmg, {});
    // 命中后触发的陷阱（目标仍是对方且双方存活）
    if (targetIdx !== pIdx && g.phase === 'playing') {
      if (takeSecret(target, 'firetrap')) { const rd = CARD.firetrap.reflect || 5; log(g, target.name + ' 的爆竹陷反击 ' + rd + ' 点'); dealDamage(g, pIdx, rd, {}); }
      if (g.phase === 'playing' && takeSecret(target, 'caltrop')) { const rd = CARD.caltrop.reflect || 2; log(g, target.name + ' 的铁蒺藜反击 ' + rd + ' 点'); dealDamage(g, pIdx, rd, {}); }
    }
  }

  function tryCounter(g, p, pIdx, opp, def) {
    const i = opp.secrets.findIndex(s => s.id === 'retort' || s.id === 'wuxie' || s.id === 'emptycity');
    if (i < 0) return false;
    const s = opp.secrets.splice(i, 1)[0]; opp.discard.push(s.id);
    if (s.id === 'retort') { const rd = CARD.retort.dmg || 2; log(g, opp.name + ' 的「回敬」反制了「' + def.name + '」并造成 ' + rd + ' 点伤害'); dealDamage(g, pIdx, rd, {}); }
    else if (s.id === 'wuxie') log(g, opp.name + ' 的「无懈」反制了「' + def.name + '」');
    else { log(g, opp.name + ' 的「空城计」反制了「' + def.name + '」并抽 1 张牌'); drawCards(g, opp, CARD.emptycity.draw || 1); }
    return true;
  }

  function applyDisrupt(g, p, pIdx, opp, def) {
    if (def.drainEnergy) { opp.energyMod -= def.drainEnergy; log(g, opp.name + ' 下回合力气 −' + def.drainEnergy); }
    if (def.stealHand) {
      for (let k = 0; k < def.stealHand; k++) {
        if (!opp.hand.length) { log(g, opp.name + ' 没有手牌可偷'); break; }
        const i = randInt(g, opp.hand.length); const id = opp.hand.splice(i, 1)[0];
        if (p.hand.length >= HAND_MAX) { p.discard.push(id); log(g, p.name + ' 手牌已满，偷来的牌进了弃牌堆'); }
        else { p.hand.push(id); log(g, p.name + ' 偷走了 ' + opp.name + ' 一张手牌'); }
      }
    }
    if (def.discardOpp) {
      for (let k = 0; k < def.discardOpp; k++) {
        if (!opp.hand.length) { log(g, opp.name + ' 没有手牌可弃'); break; }
        const i = randInt(g, opp.hand.length); const id = opp.hand.splice(i, 1)[0]; opp.discard.push(id);
        log(g, p.name + ' 让 ' + opp.name + ' 随机弃掉一张手牌');
      }
    }
    if (def.redirect) { opp.redirectNextAttack = true; log(g, opp.name + ' 中了引祸：下回合第一张攻牌会打向自己'); }
    if (def.drawPenalty) { opp.drawMod -= def.drawPenalty; log(g, opp.name + ' 下回合少抽 ' + def.drawPenalty + ' 张牌'); }
  }

  function discoverOptions(g) {
    const pool = CARDS.filter(c => c.id !== 'luckybag').map(c => c.id);
    const out = [];
    while (out.length < 3 && pool.length) { const i = randInt(g, pool.length); out.push(pool.splice(i, 1)[0]); }
    return out;
  }

  function resolveUtility(g, p, pIdx, opp, def) {
    if (def.equip) {
      if (p.equip) p.discard.push(p.equip.id);
      p.equip = Object.assign({}, def.equip); log(g, p.name + ' 装备了「' + p.equip.name + '」'); return;
    }
    if (def.field) {
      if (p.field) p.discard.push(p.field.id);
      p.field = Object.assign({}, def.field); log(g, p.name + ' 布置场地「' + p.field.name + '」'); return;
    }
    switch (def.id) {
      case 'luckybag': g.pending = { type: 'discover', player: pIdx, options: discoverOptions(g) }; log(g, p.name + ' 开福袋：三选一'); return;
      case 'mirror': p.revealOpp = true; log(g, p.name + ' 用照妖镜查看对手手牌'); return;
      case 'oldman': {
        if (p.secrets.length >= MAX_SECRETS) {
          log(g, p.name + ' 的盖牌区已满，老匠人没能盖下陷阱');
          drawCards(g, p, def.draw || 1); return;
        }
        const idxs = []; p.deck.forEach((c, i) => { if (hasCard(c) && CARD[c].cat === '陷') idxs.push(i); });
        if (idxs.length) {
          const i = idxs[randInt(g, idxs.length)]; const cid = p.deck.splice(i, 1)[0]; p.secrets.push({ id: cid });
          log(g, p.name + ' 的老匠人盖下一张陷阱');
          if (p.field && p.field.trapOnPlay) dealDamage(g, 1 - pIdx, p.field.trapOnPlay, {});
        } else log(g, p.name + ' 的牌库里没有陷阱牌');
        drawCards(g, p, def.draw || 1); return;
      }
      case 'firestart': {
        const extra = opp.fire > 0 ? (def.burnExtraIfFire || 0) : 0;
        opp.fire += (def.burn || 0) + extra; log(g, p.name + ' 给 ' + opp.name + ' 叠加 ' + ((def.burn || 0) + extra) + ' 层火（共 ' + opp.fire + ' 层）'); return;
      }
      case 'cake': { const before = p.shield > 0; healPlayer(g, p, before ? def.healIfShield : def.heal); return; }
      case 'lampfair': gainShield(g, p, def.shield); drawCards(g, p, def.draw); return;
      case 'fortify': { gainShield(g, p, def.shield + (p.shield > 0 ? def.shieldIfHas : 0)); return; }
      case 'hideblade': gainShield(g, p, def.shield); p.nextAtkBonus += def.nextAtkBonus; log(g, p.name + ' 下一张攻牌伤害 +' + def.nextAtkBonus); return;
      case 'suilamp': gainShield(g, p, def.shield + (p.cardsPlayedThisTurn === 1 ? def.firstCardShield : 0)); return;
      case 'laststand': gainShield(g, p, p.hp <= def.lowHp ? def.lowShield : def.shield); return;
      case 'incense': healPlayer(g, p, def.heal); drawCards(g, p, def.draw); return;
      case 'watch': { const more = opp.hand.length > p.hand.length; drawCards(g, p, def.draw || 1); if (more) drawCards(g, p, def.bonusDraw || 1); return; }
      case 'box': drawCards(g, p, def.draw || 2); if (p.secrets.length > 0) { const e = def.energy || 1; p.energy += e; log(g, p.name + ' 机关匣生效：本回合 +' + e + ' 力气'); } return;
      case 'craft': drawCards(g, p, Math.min(def.maxDraw || 2, p.secrets.length)); return;
      case 'borrowyear': { let e = def.energy || 1; if (p.disruptPlayedThisTurn) e += def.energyExtra || 1; p.energy += e; log(g, p.name + ' 获得 ' + e + ' 点力气'); return; }
      case 'icing': drawCards(g, p, p.hp >= opp.hp ? (def.drawHigh || 2) : (def.drawLow || 1)); return;
      case 'charcoal': healPlayer(g, p, p.hp <= 15 ? (def.healLow || 6) : (def.healHigh || 2)); return;
      case 'latecomer': {
        if (p.hp < opp.hp) {
          const e = def.energyLow || 2, d = def.drawLow || 1;
          p.energy += e; drawCards(g, p, d); log(g, p.name + ' 后来居上：+' + e + ' 力气并抽 ' + d + ' 张');
        } else { const e = def.energyHigh || 1; p.energy += e; log(g, p.name + ' 后来居上：+' + e + ' 力气'); }
        return;
      }
    }
    // 通用：数值型效果
    if (def.shield) gainShield(g, p, def.shield + (def.shieldIfHas && p.shield > 0 ? def.shieldIfHas : 0));
    if (def.heal) healPlayer(g, p, def.heal);
    if (def.draw) drawCards(g, p, def.draw);
    if (def.energy) p.energy += def.energy;
    if (def.nextAtkBonus) { p.nextAtkBonus += def.nextAtkBonus; log(g, p.name + ' 下一张攻牌伤害 +' + def.nextAtkBonus); }
    if (def.atkBuff) { p.attackBuff += def.atkBuff; log(g, p.name + ' 本回合攻牌伤害 +' + def.atkBuff); }
    if (def.comboDraw) { p.comboDrawLeft = def.comboDraw; log(g, p.name + ' 本回合打出攻牌可抽牌（最多 ' + def.comboDraw + ' 次）'); }
    if (!def.shield && !def.heal && !def.draw && !def.energy && !def.nextAtkBonus && !def.atkBuff && !def.comboDraw) log(g, p.name + ' 打出「' + def.name + '」');
  }

  function assertPlaying(g) {
    if (!g || g.phase !== 'playing') throw new Error('对局已结束');
    if (g.pending) throw new Error('请先处理「' + (g.pending.type === 'discover' ? '开福袋三选一' : g.pending.type) + '」');
  }

  function playCard(g, pIdx, handIndex) {
    assertPlaying(g);
    if (g.current !== pIdx) throw new Error('还没轮到你出牌');
    const p = g.players[pIdx], opp = g.players[1 - pIdx];
    if (!Number.isInteger(handIndex) || handIndex < 0 || handIndex >= p.hand.length) throw new Error('没有这张手牌');
    const id = p.hand[handIndex];
    if (!hasCard(id)) throw new Error('未知牌');
    const def = CARD[id];
    if (!Number.isFinite(p.energy)) p.energy = 0;
    if (def.cost > p.energy) throw new Error('力气不够（需要 ' + def.cost + '，有 ' + p.energy + '）');
    if (isSecret(def) && p.secrets.length >= MAX_SECRETS) throw new Error('盖牌区已满（最多 ' + MAX_SECRETS + ' 张）');
    p.hand.splice(handIndex, 1);
    p.energy -= def.cost;
    p.cardsPlayedThisTurn++;

    if (isSecret(def)) {
      p.secrets.push({ id });
      log(g, p.name + ' 盖下一张牌（对手看不到是什么）');
      if (p.field && p.field.trapOnPlay) { log(g, p.name + ' 的爆竹摊触发'); dealDamage(g, 1 - pIdx, p.field.trapOnPlay, {}); }
      return g;
    }
    if (def.cat === '攻') {
      resolveAttack(g, p, pIdx, opp, def);
      p.attacksThisTurn++;
      if (g.phase === 'playing' && p.field && p.field.secondAttackDmg && p.attacksThisTurn === 2) {
        log(g, p.name + ' 的火药桶触发：对手受到 ' + p.field.secondAttackDmg + ' 点伤害');
        dealDamage(g, 1 - pIdx, p.field.secondAttackDmg, {});
      }
      if (g.phase === 'playing' && def.draw) drawCards(g, p, def.draw);
      if (g.phase === 'playing' && p.comboDrawLeft > 0) { p.comboDrawLeft--; drawCards(g, p, 1); log(g, p.name + ' 的连环炮抽 1 张牌'); }
      p.discard.push(id);
      return g;
    }
    if (def.cat === '扰') {
      const countered = tryCounter(g, p, pIdx, opp, def);
      if (!countered) applyDisrupt(g, p, pIdx, opp, def);
      p.disruptPlayedThisTurn = true;
      if (g.phase === 'playing' && p.field && p.field.disruptOnPlay) {
        log(g, p.name + ' 的更鼓楼触发：对手受到 ' + p.field.disruptOnPlay + ' 点伤害');
        dealDamage(g, 1 - pIdx, p.field.disruptOnPlay, {});
      }
      p.discard.push(id);
      return g;
    }
    resolveUtility(g, p, pIdx, opp, def);
    p.discard.push(id);
    return g;
  }

  function chooseDiscover(g, pIdx, idx) {
    if (!g || g.phase !== 'playing') throw new Error('对局已结束');
    if (!g.pending || g.pending.type !== 'discover') throw new Error('现在没有待选牌');
    if (g.pending.player !== pIdx) throw new Error('不是你的选牌');
    if (!Number.isInteger(idx) || idx < 0 || idx >= g.pending.options.length) throw new Error('没有这个选项');
    const id = g.pending.options[idx]; const p = g.players[pIdx];
    g.pending = null;
    if (p.hand.length >= HAND_MAX) { p.discard.push(id); log(g, p.name + ' 手牌已满，福袋选到的牌进了弃牌堆'); }
    else { p.hand.push(id); log(g, p.name + ' 从福袋里选了一张牌'); }
    return g;
  }

  function endTurn(g, pIdx) {
    assertPlaying(g);
    if (g.current !== pIdx) throw new Error('还没轮到你结束回合');
    const p = g.players[pIdx];
    if (p.fire > 0) {
      log(g, p.name + ' 身上的火造成 ' + p.fire + ' 点伤害');
      dealDamage(g, pIdx, p.fire, { bypassShield: true });
      p.fire = Math.max(0, p.fire - 1);
    }
    if (g.phase !== 'playing') return g;
    p.attackBuff = 0; p.nextAtkBonus = 0; p.comboDrawLeft = 0;
    p.redirectNextAttack = false; // 引祸只作用于对手的下一个回合：本回合没打攻牌也随回合结束过期
    g.current = 1 - pIdx;
    beginTurn(g, g.current);
    return g;
  }

  function concede(g, pIdx) {
    if (!g || g.phase !== 'playing') throw new Error('对局已结束');
    g.phase = 'ended'; g.winner = 1 - pIdx;
    g.pending = null;
    log(g, g.players[pIdx].name + ' 认输，' + g.players[1 - pIdx].name + ' 获胜');
    return g;
  }

  // 给某个玩家看的脱敏状态（联机用；本地人机也用它，藏住 AI 手牌/盖牌）
  function stateFor(g, viewer) {
    const me = g.players[viewer];
    const mkP = (p, i) => {
      const own = i === viewer;
      return {
        id: p.id, name: p.name, hp: p.hp, maxHp: p.maxHp, shield: p.shield, energy: p.energy, fire: p.fire,
        handCount: p.hand.length, deckCount: p.deck.length, discard: p.discard.slice(),
        secrets: own ? p.secrets.map(s => s.id) : p.secrets.map(() => '?'),
        secretsCount: p.secrets.length,
        equip: p.equip ? { id: p.equip.id, name: p.equip.name } : null,
        field: p.field ? { id: p.field.id, name: p.field.name } : null,
        attacksThisTurn: p.attacksThisTurn, turnsTaken: p.turnsTaken,
        hand: (own || me.revealOpp) ? p.hand.slice() : null,
      };
    };
    let pending = null;
    if (g.pending) pending = g.pending.player === viewer ? g.pending : { type: g.pending.type, player: g.pending.player, waiting: true };
    return {
      phase: g.phase, winner: g.winner, current: g.current, you: viewer,
      players: [mkP(g.players[0], 0), mkP(g.players[1], 1)],
      pending: pending, log: g.log.slice(-30),
    };
  }

  return {
    HP, ENERGY, DRAW, HAND_MAX, MAX_SECRETS, DECK_SIZE, MAX_COPIES, SECOND_SHIELD,
    SCHOOLS, SCHOOL_NAME, CARDS, CARD, DEFAULT_DECK, recommendDeck, validateDeck,
    createGame, playCard, endTurn, chooseDiscover, concede, previewAttack, stateFor,
    isSecret,
  };
});
