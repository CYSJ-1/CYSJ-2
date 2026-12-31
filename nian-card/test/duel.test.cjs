/* 年兽牌 · 对抗（duel）核心测试 —— node test\duel.test.cjs */
'use strict';
const path = require('path');
const Core = require(path.join(__dirname, '..', 'duel-core.js'));
const AI = require(path.join(__dirname, '..', 'duel-ai.js'));

let total = 0, fails = 0;
function ok(cond, msg) { total++; if (!cond) { fails++; console.error('  FAIL:', msg); } }
function eq(actual, expected, msg) { ok(actual === expected, msg + ' (got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(expected) + ')'); }
function throws(fn, msg) { let threw = false; try { fn(); } catch (e) { threw = true; } ok(threw, msg + ' 应抛错'); }
const pad = id => new Array(30).fill(id); // 先用一种牌凑 30 张（测试手牌会手动覆盖）
function G(p1Deck, p2Deck, seed) {
  return Core.createGame({ p1: { name: 'P1', deck: p1Deck || Core.DEFAULT_DECK }, p2: { name: 'P2', deck: p2Deck || Core.DEFAULT_DECK }, seed: seed || 1 });
}
function give(g, idx, ids) { g.players[idx].hand = ids.map(cid); }
function cid(name) { const c = Core.CARDS.find(c => c.name === name || c.id === name); if (!c) throw new Error('no card ' + name); return c.id; }
function play(g, idx, name) { const i = g.players[idx].hand.indexOf(cid(name)); if (i < 0) throw new Error('手上没有 ' + name + '（现在 ' + g.players[idx].hand.map(id => Core.CARD[id].name).join(',') + '）'); Core.playCard(g, idx, i); }
function goTurn(g, idx, keepOpp) { // 把场面硬切到 idx 的回合（清空上一家手牌避免干扰）
  g.current = idx; g.players[idx].energy = 3; g.players[idx].hand = []; g.players[idx].attacksThisTurn = 0; g.players[idx].cardsPlayedThisTurn = 0;
  g.players[idx].attackBuff = 0; g.players[idx].nextAtkBonus = 0; if (!keepOpp) { g.players[1 - idx].shield = 0; g.players[1 - idx].fire = 0; }
}
function handByName(g, idx, name) { return g.players[idx].hand.indexOf(cid(name)); }

// ---------- 1. 卡池 ----------
console.log('1. 卡池与卡组');
eq(Core.CARDS.length, 60, '60 张牌');
ok(new Set(Core.CARDS.map(c => c.id)).size === 60, 'id 唯一');
for (const s of Core.SCHOOLS) eq(Core.CARDS.filter(c => c.school === s.id).length, 15, s.id + ' 流派 15 张');
ok(Core.CARDS.every(c => c.cost >= 0 && c.cost <= 3), '费用 0-3');
ok(Core.CARDS.every(c => c.name && c.desc && c.cat), '都有名字/描述/类别');
ok(Core.CARDS.filter(c => c.cat === '攻').length === 13, '13 张攻牌');
ok(Core.CARDS.filter(c => c.cat === '陷').length === 6, '6 张陷阱');
ok(Core.CARDS.filter(c => c.cat === '反').length === 2, '2 张反制');
ok(Core.CARDS.filter(c => c.cat === '扰').length === 5, '5 张扰牌');
eq(Core.DEFAULT_DECK.length, 30, '默认卡组 30 张');
ok(Core.validateDeck(Core.DEFAULT_DECK).ok, '默认卡组合法');
for (const s of Core.SCHOOLS) ok(Core.validateDeck(Core.recommendDeck(s.id)).ok, '推荐 ' + s.id + ' 合法');
ok(!Core.validateDeck(Core.DEFAULT_DECK.slice(0, 29)).ok, '29 张不合法');
ok(!Core.validateDeck(Core.DEFAULT_DECK.concat('firecracker')).ok, '31 张不合法');
ok(!Core.validateDeck(pad('firecracker')).ok, '3 张同种不合法');
ok(!Core.validateDeck(['nope'].concat(Core.DEFAULT_DECK.slice(1))).ok, '未知牌不合法');
ok(!Core.validateDeck('x').ok, '非数组不合法');
throws(() => Core.createGame({ p1: { deck: Core.DEFAULT_DECK.slice(0, 5) }, p2: { deck: Core.DEFAULT_DECK }, seed: 1 }), '非法卡组不能开局');

// ---------- 2. 开局/回合 ----------
console.log('2. 开局与回合');
{
  const g = G(); eq(g.players[0].hp, 30, 'HP 30'); eq(g.players[0].hand.length, 2, '先手开局 2 张'); eq(g.players[1].hand.length, 0, '后手还没抽');
  eq(g.players[0].energy, 3, '先手首回合力气 3'); eq(g.current, 0, '先手先动'); eq(g.phase, 'playing', '进行中');
  eq(g.players[1].shield, Core.SECOND_SHIELD, '后手开局 +3 护盾'); eq(g.players[0].shield, 0, '先手开局无护盾');
  Core.endTurn(g, 0); eq(g.current, 1, '切到后手'); eq(g.players[1].energy, 4, '后手首回合 +1 力气'); eq(g.players[1].hand.length, 2, '后手抽 2');
  Core.endTurn(g, 1); eq(g.current, 0, '回到先手'); eq(g.players[0].energy, 3, '先手第 2 回合力气 3'); eq(g.players[0].hand.length, 4, '手牌保留+抽 2');
  throws(() => Core.endTurn(g, 1), '不是自己回合不能结束');
  throws(() => Core.playCard(g, 1, 0), '不是自己回合不能出牌');
  const g2 = G(); const s1 = JSON.stringify(g2.players[0].deck), g3 = G(); eq(JSON.stringify(g3.players[0].deck), s1, '同 seed 同牌序');
}

// ---------- 3. 爆：连击/火/增益 ----------
console.log('3. 爆·连击与火');
{
  const g = G(); goTurn(g, 0); give(g, 0, ['二踢脚', '二踢脚']);
  play(g, 0, '二踢脚'); eq(g.players[1].hp, 28, '二踢脚 2 伤');
  play(g, 0, '二踢脚'); eq(g.players[1].hp, 24, '二踢脚连击 +2 = 4 伤');
  eq(g.players[0].attacksThisTurn, 2, '本回合攻牌数 2');
}
{
  const g = G(); goTurn(g, 0); give(g, 0, ['借火', '鞭炮']); g.players[0].deck = [];
  // 借火会抽 1（牌库空吃疲劳 1，先扣自己 1 血）—— 用非空牌库避免干扰
  g.players[0].deck = Core.DEFAULT_DECK.slice(0, 5);
  play(g, 0, '借火'); play(g, 0, '鞭炮'); eq(g.players[1].hp, 22, '借火 +3：鞭炮 5+3=8 伤');
  eq(g.players[0].nextAtkBonus, 0, '下一张加成已消耗');
}
{
  const g = G(); goTurn(g, 0); give(g, 0, ['铜锣', '鞭炮', '鞭炮']);
  play(g, 0, '铜锣'); play(g, 0, '鞭炮'); eq(g.players[1].hp, 24, '铜锣 +1：6 伤'); play(g, 0, '鞭炮'); eq(g.players[1].hp, 18, '铜锣持续本回合');
}
{
  const g = G(); goTurn(g, 0); give(g, 0, ['压岁', '鞭炮']);
  play(g, 0, '压岁'); eq(g.players[0].energy, 4, '压岁 0 费 +1 力气'); play(g, 0, '鞭炮'); eq(g.players[1].hp, 24, '压岁 +1 伤：6 伤');
}
{
  const g = G(); goTurn(g, 0); give(g, 0, ['引火', '雷公炮']);
  play(g, 0, '引火'); eq(g.players[1].fire, 2, '引火 2 层火'); play(g, 0, '雷公炮'); eq(g.players[1].hp, 20, '雷公炮 6+4=10 伤');
  Core.endTurn(g, 0); eq(g.players[1].fire, 2, '火在受火者自己回合结束才结算');
  // P2 回合结束受火伤 2（无视护盾）
  g.current = 1; g.players[1].energy = 3; g.players[1].hand = []; Core.endTurn(g, 1);
  eq(g.players[1].hp, 18, '火伤 2 点（无视护盾）'); eq(g.players[1].fire, 1, '结算后火 −1 层');
}
{
  const g = G(); goTurn(g, 0); g.players[1].fire = 3; give(g, 0, ['火树银花']);
  play(g, 0, '火树银花'); eq(g.players[1].hp, 21, '火树银花 3 层 = 9 伤'); eq(g.players[1].fire, 0, '火被消耗');
  const g2 = G(); goTurn(g2, 0); give(g2, 0, ['火树银花']); play(g2, 0, '火树银花'); eq(g2.players[1].hp, 28, '火树银花 0 层也至少 2 伤');
}
{
  const g = G(); goTurn(g, 0); give(g, 0, ['引火', '引火']);
  play(g, 0, '引火'); eq(g.players[1].fire, 2, '引火 2'); play(g, 0, '引火'); eq(g.players[1].fire, 5, '已有火时引火 +3 = 5');
}

// ---------- 4. 守：护盾/回复/盾击 ----------
console.log('4. 守·护盾与盾击');
{
  const g = G(); goTurn(g, 0); give(g, 0, ['红纸', '年糕', '固若金汤', '岁灯', '最后一搏', '盾击']);
  play(g, 0, '红纸'); eq(g.players[0].shield, 4, '红纸 +4 盾');
  g.players[0].hp = 20; play(g, 0, '年糕'); eq(g.players[0].hp, 25, '年糕有盾回复 5');
  g.players[0].energy = 3; play(g, 0, '固若金汤'); eq(g.players[0].shield, 4 + 5 + 2, '固若金汤 5+2');
  g.players[0].energy = 3; give(g, 0, ['岁灯', '岁灯']);
  // 岁灯：本回合第一张牌 +2（前面已出牌，故此处第一张不出额外）；新回合测
  const g2 = G(); goTurn(g2, 0); g2.players[0].cardsPlayedThisTurn = 0; give(g2, 0, ['岁灯']); play(g2, 0, '岁灯'); eq(g2.players[0].shield, 3, '岁灯本回合第一张 +2（共 3）');
  const g3 = G(); g3.players[0].cardsPlayedThisTurn = 1; give(g3, 0, ['岁灯']); play(g3, 0, '岁灯'); eq(g3.players[0].shield, 1, '岁灯不是第一张只有 1');
  g3.players[0].hp = 15; g3.players[0].energy = 3; give(g3, 0, ['最后一搏']); g3.players[0].cardsPlayedThisTurn = 2; play(g3, 0, '最后一搏'); eq(g3.players[0].shield, 1 + 10, '最后一搏 hp≤15 +10');
  g3.players[0].hp = 25; g3.players[0].energy = 3; give(g3, 0, ['最后一搏']); play(g3, 0, '最后一搏'); eq(g3.players[0].shield, 1 + 10 + 3, '最后一搏 hp>15 +3');
}
{
  const g = G(); goTurn(g, 0); give(g, 0, ['盾击']); g.players[0].shield = 7;
  play(g, 0, '盾击'); eq(g.players[1].hp, 23, '盾击 7 伤'); eq(g.players[0].shield, 0, '盾被消耗');
  const g2 = G(); goTurn(g2, 0); give(g2, 0, ['盾击']); play(g2, 0, '盾击'); eq(g2.players[1].hp, 28, '盾击 0 盾也 2 伤');
  const g3 = G(); goTurn(g3, 0); g3.players[0].field = { id: 'lanternst', name: '灯笼街', turnStartShield: 1, shieldSlamBonus: 2 }; g3.players[0].shield = 6; give(g3, 0, ['盾击']); play(g3, 0, '盾击'); eq(g3.players[1].hp, 22, '灯笼街盾击 6+2=8');
}
{
  const g = G(); goTurn(g, 0); give(g, 0, ['桃木剑', '鞭炮']); play(g, 0, '桃木剑'); eq(g.players[0].equip && g.players[0].equip.id, 'peach', '装备桃木剑'); play(g, 0, '鞭炮'); eq(g.players[1].hp, 24, '桃木剑 +1：6 伤');
  // 灯笼/灯笼街回合开始盾
  const g2 = G(); goTurn(g2, 0); g2.players[0].field = { id: 'lanternst', name: '灯笼街', turnStartShield: 1, shieldSlamBonus: 2 }; g2.players[0].equip = { id: 'lantern', name: '灯笼', turnStartShield: 1 };
  g2.current = 1; g2.players[1].hand = []; Core.endTurn(g2, 1);
  eq(g2.players[0].shield, 2, '回合开始 灯笼+灯笼街 共 +2 盾');
}
{
  const g = G(); goTurn(g, 0); give(g, 0, ['门神']); play(g, 0, '门神'); eq(g.players[0].shield, 6, '门神 +6 盾');
  const g2 = G(); goTurn(g2, 0); give(g2, 0, ['灯会']); g2.players[0].deck = Core.DEFAULT_DECK.slice(0, 5); play(g2, 0, '灯会'); eq(g2.players[0].shield, 3, '灯会 +3 盾'); eq(g2.players[0].hand.length, 1, '灯会抽 1');
  const g3 = G(); goTurn(g3, 0); give(g3, 0, ['香火']); g3.players[0].deck = Core.DEFAULT_DECK.slice(0, 5); g3.players[0].hp = 20; play(g3, 0, '香火'); eq(g3.players[0].hp, 22, '香火回 2'); eq(g3.players[0].hand.length, 1, '香火抽 1');
  const g4 = G(); goTurn(g4, 0); give(g4, 0, ['回春汤', '藏锋']); g4.players[0].hp = 20; play(g4, 0, '回春汤'); eq(g4.players[0].hp, 24, '回春汤回 4'); play(g4, 0, '藏锋'); eq(g4.players[0].shield, 2, '藏锋 2 盾'); eq(g4.players[0].nextAtkBonus, 2, '藏锋下张攻 +2');
}

// ---------- 5. 陷阱/反制 ----------
console.log('5. 陷阱与反制');
{
  const g = G(); goTurn(g, 0); give(g, 0, ['绊马索', '门神']); play(g, 0, '绊马索'); play(g, 0, '门神');
  eq(g.players[0].secrets.length, 1, '盖牌 1 张'); eq(g.players[0].shield, 6, '门神 6 盾');
  goTurn(g, 1, true); give(g, 1, ['双响炮']); g.players[1].attacksThisTurn = 1; play(g, 1, '双响炮'); // 6+3=9, snare −4 = 5, shield 6 → 1 left
  eq(g.players[0].hp, 30, '绊马索减 4 后 5 伤被 6 盾挡住'); eq(g.players[0].shield, 1, '盾剩 1');
  eq(g.players[0].secrets.length, 0, '绊马索已消耗'); eq(g.players[0].discard.includes('snare'), true, '绊马索进弃牌');
}
{
  const g = G(); goTurn(g, 0); give(g, 0, ['守岁符']); play(g, 0, '守岁符');
  goTurn(g, 1); give(g, 1, ['鞭炮']); play(g, 1, '鞭炮'); eq(g.players[0].hp, 27, '守岁符减半 5→3');
}
{
  const g = G(); goTurn(g, 0); give(g, 0, ['爆竹陷', '铁蒺藜']); play(g, 0, '爆竹陷'); play(g, 0, '铁蒺藜');
  goTurn(g, 1); give(g, 1, ['鞭炮']); play(g, 1, '鞭炮'); eq(g.players[1].hp, 20, '爆竹陷反 8 + 铁蒺藜反 2 = 10');
  eq(g.players[0].secrets.length, 0, '两个陷阱都消耗');
  const g2 = G(); goTurn(g2, 0); give(g2, 0, ['爆竹陷']); play(g2, 0, '爆竹陷'); goTurn(g2, 1, true); g2.players[1].shield = 10; give(g2, 1, ['鞭炮']); play(g2, 1, '鞭炮'); eq(g2.players[1].hp, 30, '爆竹陷 8 伤被 10 盾全挡，hp 不变'); eq(g2.players[1].shield, 2, '爆竹陷打掉 8 盾剩 2');
}
{
  const g = G(); g.players[0].hp = 4; g.players[0].secrets = [{ id: 'standin' }]; goTurn(g, 1); give(g, 1, ['鞭炮']);
  play(g, 1, '鞭炮'); eq(g.players[0].hp, 3, '替身符：致命伤害改为 3 灯火'); eq(g.players[0].secrets.length, 0, '替身符消耗');
  // 不靠替身符会死
  const g2 = G(); g2.players[0].hp = 4; goTurn(g2, 1); give(g2, 1, ['鞭炮']); play(g2, 1, '鞭炮'); eq(g2.phase, 'ended', '4 血被 5 伤打死'); eq(g2.winner, 1, 'P2 胜');
}
{
  const g = G(); goTurn(g, 0); g.players[0].secrets = [{ id: 'emptycity' }]; goTurn(g, 1); g.players[1].deck = Core.DEFAULT_DECK.slice(0, 5); give(g, 1, ['绊脚']);
  const p0e = g.players[0].energy; play(g, 1, '绊脚'); eq(g.players[0].energyMod, 0, '空城计取消绊脚'); eq(g.players[0].hand.length, 1, '空城计抽 1'); eq(g.players[0].secrets.length, 0, '空城计消耗');
  const g2 = G(); goTurn(g2, 0); g2.players[0].secrets = [{ id: 'wuxie' }]; goTurn(g2, 1); give(g2, 1, ['绊脚', '顺手牵羊']); play(g2, 1, '绊脚'); eq(g2.players[0].energyMod, 0, '无懈取消绊脚');
  const g3 = G(); goTurn(g3, 0); g3.players[0].secrets = [{ id: 'retort' }]; goTurn(g3, 1); give(g3, 1, ['绊脚']); play(g3, 1, '绊脚'); eq(g3.players[1].hp, 28, '回敬反 2 伤');
  const g4 = G(); goTurn(g4, 0); g4.players[0].secrets = [{ id: 'snare' }, { id: 'ward' }, { id: 'caltrop' }]; g4.players[0].energy = 3; give(g4, 0, ['守岁符']);
  throws(() => Core.playCard(g4, 0, 0), '盖牌区满 3 张不能再盖');
  // 隐藏：stateFor 对手看不到盖牌 id
  const v = Core.stateFor(g4, 1); eq(v.players[0].secrets[0], '?', '对手视角盖牌是 ?');
  eq(v.players[0].secrets.length, 3, '对手能看到盖牌数量'); eq(v.players[0].hand, null, '对手手牌隐藏');
}

// ---------- 6. 扰与岁时 ----------
console.log('6. 扰与岁时');
{
  const g = G(); goTurn(g, 0); give(g, 0, ['绊脚']); play(g, 0, '绊脚'); eq(g.players[1].energyMod, -1, '绊脚下回合力气 -1');
  Core.endTurn(g, 0); eq(g.players[1].energy, 3, '后手首回合 4-1=3 力气');
  const g2 = G(); goTurn(g2, 0); give(g2, 0, ['断更']); play(g2, 0, '断更'); Core.endTurn(g2, 0);
  eq(g2.players[1].hand.length, 1, '断更下场抽 1（2-1）');
  const g3 = G(); goTurn(g3, 0); give(g3, 1, ['鞭炮', '红纸']); give(g3, 0, ['顺手牵羊']); play(g3, 0, '顺手牵羊'); eq(g3.players[1].hand.length, 1, '顺手牵羊弃 1'); eq(g3.players[1].discard.length, 1, '弃进弃牌堆');
  const g4 = G(); goTurn(g4, 0); give(g4, 1, ['鞭炮', '红纸']); give(g4, 0, ['窃岁']); play(g4, 0, '窃岁'); eq(g4.players[1].hand.length, 1, '对手手牌 -1'); eq(g4.players[0].hand.length, 1, '偷来的牌到手'); eq(g4.players[0].hand.indexOf(cid('窃岁')), -1, '窃岁已打出入弃牌');
  const g5 = G(); goTurn(g5, 0); give(g5, 0, ['引祸']); play(g5, 0, '引祸'); eq(g5.players[1].redirectNextAttack, true, '引祸标记');
  goTurn(g5, 1); give(g5, 1, ['鞭炮']); play(g5, 1, '鞭炮'); eq(g5.players[1].hp, 25, '引祸：对手打到自己（5 伤）'); eq(g5.players[0].hp, 30, 'P1 没受伤'); eq(g5.players[1].redirectNextAttack, false, '引祸消耗');
  const g6 = G(); goTurn(g6, 0); give(g6, 0, ['打更']); g6.players[0].deck = Core.DEFAULT_DECK.slice(0, 5); give(g6, 1, ['鞭炮', '红纸', '鞭炮']); play(g6, 0, '打更'); eq(g6.players[0].hand.length, 4, '打更：抽 3，对手手牌多再抽 1 共 4');
  const g7 = G(); goTurn(g7, 0); give(g7, 0, ['借岁']); g7.players[0].disruptPlayedThisTurn = false; play(g7, 0, '借岁'); eq(g7.players[0].energy, 4, '借岁 0 费 +1 力气（3+1）');
}

// ---------- 7. 机：装备/场地/发现/陷阱辅助 ----------
console.log('7. 机·发现与辅助');
{
  const g = G(); goTurn(g, 0); give(g, 0, ['开福袋']); play(g, 0, '开福袋');
  ok(g.pending && g.pending.type === 'discover' && g.pending.player === 0, '开福袋进入 pending'); eq(g.pending.options.length, 3, '3 个选项'); eq(new Set(g.pending.options).size, 3, '选项不重复'); ok(!g.pending.options.includes('luckybag'), '选项不含开福袋');
  throws(() => Core.playCard(g, 0, 0), 'pending 时不能再出牌');
  const pick = g.pending.options[0]; Core.chooseDiscover(g, 0, 0); eq(g.players[0].hand[g.players[0].hand.length - 1], pick, '选的牌进手牌'); eq(g.pending, null, 'pending 清空');
  const g2 = G(); goTurn(g2, 0); eq(Core.stateFor(g2, 0).players[1].hand, null, '照妖镜之前对手手牌隐藏'); give(g2, 0, ['照妖镜']); play(g2, 0, '照妖镜'); eq(g2.players[0].revealOpp, true, '照妖镜'); g2.players[1].hand = ['firecracker', 'redpaper']; ok(Array.isArray(Core.stateFor(g2, 0).players[1].hand), '照妖镜后能看到对手手牌');
  const g3 = G(); goTurn(g3, 0); g3.players[0].secrets = [{ id: 'snare' }, { id: 'ward' }]; give(g3, 0, ['巧手']); g3.players[0].deck = Core.DEFAULT_DECK.slice(0, 5); play(g3, 0, '巧手'); eq(g3.players[0].hand.length, 2, '巧手 2 张盖牌抽 2');
  const g4 = G(); goTurn(g4, 0); g4.players[0].secrets = [{ id: 'snare' }]; give(g4, 0, ['机关匣']); g4.players[0].deck = Core.DEFAULT_DECK.slice(0, 5); play(g4, 0, '机关匣'); eq(g4.players[0].hand.length, 2, '机关匣抽 2'); eq(g4.players[0].energy, 3 - 2 + 1, '机关匣有盖牌 +1 力气');
  const g5 = G(); goTurn(g5, 0); g5.players[0].deck = ['snare'].concat(Core.CARDS.filter(c => c.cat !== '陷' && c.cat !== '反').slice(0, 29).map(c => c.id)); give(g5, 0, ['老匠人']); play(g5, 0, '老匠人'); eq(g5.players[0].secrets.length, 1, '老匠人盖 1 张陷阱'); eq(g5.players[0].secrets[0].id, 'snare', '盖的是牌库里的陷'); eq(g5.players[0].hand.length, 1, '老匠人抽 1');
  const g6 = G(); goTurn(g6, 0); give(g6, 0, ['爆竹摊', '绊马索']); g6.players[0].secrets = []; play(g6, 0, '爆竹摊'); play(g6, 0, '绊马索'); eq(g6.players[1].hp, 28, '爆竹摊：盖牌时对手受 2 伤');
  const g7 = G(); goTurn(g7, 0); give(g7, 0, ['机关鸟']); play(g7, 0, '机关鸟'); eq(g7.players[1].hp, 26, '机关鸟无盖牌 4 伤'); g7.players[0].energy = 3; g7.players[0].secrets = [{ id: 'snare' }]; g7.players[0].attacksThisTurn = 0; give(g7, 0, ['机关鸟']); play(g7, 0, '机关鸟'); eq(g7.players[1].hp, 19, '机关鸟有盖牌 4+3=7 伤');
  const g8 = G(); goTurn(g8, 0); g8.players[0].field = { id: 'fair', name: '庙会', turnStartDraw: 1 }; Core.endTurn(g8, 0); g8.current = 1; g8.players[1].hand = []; Core.endTurn(g8, 1); // 回到 P1 回合抽 2+1
  eq(g8.players[0].hand.length, 3, '庙会回合开始多抽 1（2+1）');
  const g9 = G(); goTurn(g9, 0); give(g9, 0, ['更鼓楼', '绊脚']); play(g9, 0, '更鼓楼'); play(g9, 0, '绊脚'); eq(g9.players[1].hp, 24, '更鼓楼：扰牌 6 伤');
  const g10 = G(); goTurn(g10, 0); g10.players[0].field = { id: 'powder', name: '火药桶', attackBonus: 1, secondAttackDmg: 2 }; give(g10, 0, ['鞭炮', '鞭炮']); play(g10, 0, '鞭炮'); eq(g10.players[1].hp, 24, '火药桶：鞭炮 5+1=6'); eq(g10.players[1].hp, 24, '第一张攻不触发'); play(g10, 0, '鞭炮'); eq(g10.players[1].hp, 16, '第二张攻 +1 且火药桶 2 伤（6+2=8）');
}

// ---------- 8. 条/条件牌与其它 ----------
console.log('8. 条件牌/其他');
{
  const g = G(); goTurn(g, 0); g.players[0].hp = 25; g.players[1].hp = 20; give(g, 0, ['锦上添花']); g.players[0].deck = Core.DEFAULT_DECK.slice(0, 5); play(g, 0, '锦上添花'); eq(g.players[0].hand.length, 2, '锦上添花（灯火≥对手）抽 2');
  const g2 = G(); goTurn(g2, 0); g2.players[0].hp = 15; g2.players[1].hp = 20; give(g2, 0, ['锦上添花']); g2.players[0].deck = Core.DEFAULT_DECK.slice(0, 5); play(g2, 0, '锦上添花'); eq(g2.players[0].hand.length, 1, '锦上添花（灯火<对手）抽 1');
  const g3 = G(); goTurn(g3, 0); g3.players[0].hp = 15; give(g3, 0, ['雪中送炭']); play(g3, 0, '雪中送炭'); eq(g3.players[0].hp, 23, '雪中送炭 ≤15 回 8');
  const g4 = G(); goTurn(g4, 0); g4.players[0].hp = 25; give(g4, 0, ['雪中送炭']); play(g4, 0, '雪中送炭'); eq(g4.players[0].hp, 28, '雪中送炭 >15 回 3');
  const g5 = G(); goTurn(g5, 0); g5.players[0].hp = 15; g5.players[1].hp = 20; give(g5, 0, ['后来居上']); g5.players[0].deck = Core.DEFAULT_DECK.slice(0, 5); play(g5, 0, '后来居上'); eq(g5.players[0].energy, 3 - 2 + 2, '后来居上落后 +2 力气（3-2+2）'); eq(g5.players[0].hand.length, 1, '后来居上落后抽 1');
  const g6 = G(); goTurn(g6, 0); g6.players[0].hp = 25; g6.players[1].hp = 20; give(g6, 0, ['后来居上']); play(g6, 0, '后来居上'); eq(g6.players[0].energy, 3 - 2 + 1, '后来居上不落后 +1 力气');
  const g7 = G(); goTurn(g7, 0); g7.players[1].hp = 15; give(g7, 0, ['年关']); play(g7, 0, '年关'); eq(g7.players[1].hp, 5, '年关 6+4=10 伤（对手≤15）');
  const g8 = G(); goTurn(g8, 0); give(g8, 0, ['趁虚而入']); play(g8, 0, '趁虚而入'); eq(g8.players[1].hp, 23, '趁虚而入无盾 4+3=7 伤');
  const g9 = G(); goTurn(g9, 0); g9.players[1].shield = 4; give(g9, 0, ['趁虚而入']); play(g9, 0, '趁虚而入'); eq(g9.players[1].shield, 0, '趁虚而入有盾 4 伤全被盾挡'); eq(g9.players[1].hp, 30, '有盾 hp 不变');
  const g10 = G(); goTurn(g10, 0); give(g10, 0, ['压岁钱', '福字']); g10.players[0].deck = Core.DEFAULT_DECK.slice(0, 5); play(g10, 0, '压岁钱'); eq(g10.players[0].energy, 4, '压岁钱 +1 力气'); play(g10, 0, '福字'); eq(g10.players[0].hand.length, 2, '福字抽 2');
}

// ---------- 9. 疲劳/手牌上限/胜负 ----------
console.log('9. 疲劳/手牌/胜负');
{
  const g2 = G(); g2.players[0].deck = []; g2.current = 1; g2.players[1].hand = [];
  Core.endTurn(g2, 1); eq(g2.players[0].hp, 28, '疲劳 2 张扣 2 血'); eq(g2.players[0].shield, 0, '初始盾 0');
  const g3 = G(); g3.players[0].shield = 5; g3.players[0].deck = []; g3.current = 1; g3.players[1].hand = []; Core.endTurn(g3, 1);
  eq(g3.players[0].hp, 28, '疲劳无视护盾扣 2 血'); eq(g3.players[0].shield, 5, '护盾还在');
  const g4 = G(); goTurn(g4, 0); g4.players[0].hand = new Array(8).fill('firecracker'); g4.players[0].deck = ['firecracker', 'firecracker'].concat(Core.DEFAULT_DECK.slice(2)); g4.current = 1; g4.players[1].hand = []; Core.endTurn(g4, 1);
  eq(g4.players[0].hand.length, 8, '手牌上限 8'); eq(g4.players[0].discard.length, 2, '抽不到的 2 张进弃牌（爆牌）');
  const g5 = G(); g5.players[1].hp = 3; g5.players[1].shield = 0; give(g5, 0, ['鞭炮']); Core.playCard(g5, 0, handByName(g5, 0, '鞭炮')); eq(g5.phase, 'ended', '打死结束'); eq(g5.winner, 0, 'P1 胜');
  const g6 = G(); Core.concede(g6, 0); eq(g6.phase, 'ended', '认输结束'); eq(g6.winner, 1, '认输算对手胜');
}

// ---------- 10. 审查修复回归（R-02/03/04/05/11/16） ----------
console.log('10. 审查修复回归');
{
  // R-02：原型键不是合法牌
  ok(!Core.validateDeck(new Array(30).fill('__proto__')).ok, '30 张 __proto__ 不合法');
  ok(!Core.validateDeck(new Array(30).fill('constructor')).ok, '30 张 constructor 不合法');
  ok(!Core.validateDeck(new Array(30).fill('toString')).ok, '30 张 toString 不合法');
  ok(!Core.validateDeck(Core.DEFAULT_DECK.slice(0, 28).concat(['__proto__', '__proto__'])).ok, '28 真牌 + 2 张 __proto__ 不合法');
  ok(Core.validateDeck(Core.DEFAULT_DECK).ok, '默认卡组仍然合法');
  const gp = G(); goTurn(gp, 0); gp.players[0].hand = ['__proto__']; gp.players[0].energy = 3;
  throws(() => Core.playCard(gp, 0, 0), '手牌里的 __proto__ 不能出');
  eq(gp.players[0].energy, 3, '出未知牌不会让力气变 NaN');
}
{
  // R-03：盾击/火树银花吃攻牌增伤，并消耗「下一张攻牌 +N」
  const g = G(); goTurn(g, 0); give(g, 0, ['借火', '盾击']); g.players[0].shield = 5;
  play(g, 0, '借火'); play(g, 0, '盾击');
  eq(g.players[1].hp, 22, '借火 +3：盾击 5+3=8 伤'); eq(g.players[0].nextAtkBonus, 0, '盾击消耗下一张攻牌加成');
  const g2 = G(); goTurn(g2, 0); give(g2, 0, ['借火', '火树银花']); g2.players[1].fire = 3;
  play(g2, 0, '借火'); play(g2, 0, '火树银花');
  eq(g2.players[1].hp, 18, '借火 +3：火树银花 9+3=12 伤'); eq(g2.players[0].nextAtkBonus, 0, '火树银花消耗下一张攻牌加成');
  const g3 = G(); goTurn(g3, 0); give(g3, 0, ['铜锣', '盾击']); g3.players[0].shield = 5;
  play(g3, 0, '铜锣'); play(g3, 0, '盾击'); eq(g3.players[1].hp, 24, '铜锣 +1：盾击 6 伤');
  const g4 = G(); goTurn(g4, 0); g4.players[0].shield = 5;
  g4.players[0].equip = { id: 'peach', name: '桃木剑', atkBonus: 1 };
  g4.players[0].field = { id: 'powder', name: '火药桶', attackBonus: 1, secondAttackDmg: 2 };
  eq(Core.previewAttack(g4, 0, Core.CARD['shieldbash']).dmg, 7, '盾击吃桃木剑 + 火药桶');
  const g5 = G(); goTurn(g5, 0); g5.players[1].fire = 2; g5.players[0].attackBuff = 1;
  g5.players[0].equip = { id: 'peach', name: '桃木剑', atkBonus: 1 };
  g5.players[0].field = { id: 'powder', name: '火药桶', attackBonus: 1, secondAttackDmg: 2 };
  eq(Core.previewAttack(g5, 0, Core.CARD['firetree']).dmg, 9, '火树银花吃铜锣 + 桃木剑 + 火药桶');
  const g6 = G(); goTurn(g6, 0); give(g6, 0, ['压岁', '盾击']); play(g6, 0, '压岁'); g6.players[0].shield = 4;
  play(g6, 0, '盾击'); eq(g6.players[1].hp, 25, '压岁 +1：盾击 4+1=5 伤');
  const g7 = G(); goTurn(g7, 0); g7.players[0].shield = 2; g7.players[0].nextAtkBonus = 2;
  eq(Core.previewAttack(g7, 0, Core.CARD['shieldbash']).dmg, 4, '藏锋 +2：盾击 2+2=4 伤');
}
{
  // R-04：引祸只作用于对手的下一个回合
  const g = G(); goTurn(g, 0); give(g, 0, ['引祸']); play(g, 0, '引祸');
  eq(g.players[1].redirectNextAttack, true, '引祸标记生效');
  goTurn(g, 1); Core.endTurn(g, 1);
  eq(g.players[1].redirectNextAttack, false, '引祸：对手下回合没出攻牌，结束回合即过期');
  goTurn(g, 1); give(g, 1, ['鞭炮']); play(g, 1, '鞭炮');
  eq(g.players[0].hp, 25, '过期后的攻牌打对手'); eq(g.players[1].hp, 30, '过期后不再自伤');
}
{
  // R-05：老匠人不能越过 3 张盖牌上限
  const g = G(); goTurn(g, 0);
  g.players[0].secrets = [{ id: 'snare' }, { id: 'ward' }, { id: 'caltrop' }];
  const nonTrap = Core.CARDS.filter(c => c.cat !== '陷' && c.cat !== '反').slice(0, 29).map(c => c.id);
  g.players[0].deck = nonTrap.concat('snare');
  give(g, 0, ['老匠人']);
  const deckBefore = g.players[0].deck.length;
  play(g, 0, '老匠人');
  eq(g.players[0].secrets.length, 3, '盖牌满 3 张时老匠人不能盖第 4 张');
  eq(g.players[0].deck.indexOf('snare') >= 0, true, '满盖时陷阱留在牌库（不丢牌）');
  eq(g.players[0].hand.length, 1, '老匠人仍抽 1 张');
  eq(g.players[0].deck.length, deckBefore - 1, '牌库只少抽走的 1 张');
}
{
  // R-11：AI 被引祸时不出会反噬自己的攻牌
  const g = G(); g.players[1].hp = 4; g.players[1].shield = 0; g.players[1].redirectNextAttack = true;
  goTurn(g, 1); give(g, 1, ['鞭炮']);
  ok(AI.scoreDef(g, 1, Core.CARD['firecracker']) <= 0, '引祸自伤时 AI 不给攻牌正分');
  AI.takeTurn(g, 1);
  eq(g.players[1].hp, 4, 'AI 没有把自己打死');
  eq(g.phase, 'playing', '对局继续');
  eq(g.players[1].hand.length, 1, 'AI 没打那张会反噬自己的鞭炮');
}
{
  // R-16：认输清 pending
  const g = G(); goTurn(g, 0); give(g, 0, ['开福袋']); g.players[0].deck = Core.DEFAULT_DECK.slice(0, 5);
  play(g, 0, '开福袋');
  ok(g.pending && g.pending.type === 'discover', '认输前处于福袋 pending');
  Core.concede(g, 0);
  eq(g.phase, 'ended', '认输结束'); eq(g.pending, null, '认输清掉 pending（不残留福袋浮层）');
}

// ---------- 11. AI 自动对局 ----------
console.log('11. AI 对局');
{
  let ended = 0, w = [0, 0], turns = [];
  for (let seed = 1; seed <= 40; seed++) {
    const g = G(Core.DEFAULT_DECK, Core.DEFAULT_DECK, seed);
    AI.runGame(g);
    if (g.phase === 'ended' && (g.winner === 0 || g.winner === 1)) { ended++; w[g.winner]++; turns.push(g.turnNo); }
    ok(g.players.every(p => p.hp >= 0 && p.hp <= p.maxHp), 'seed ' + seed + ' 血量合法');
  }
  eq(ended, 40, '40 局都正常结束'); ok(w[0] + w[1] === 40, '胜负数相加 40');
  console.log('   默认 vs 默认 40 局：先手胜 ' + w[0] + ' / 后手胜 ' + w[1] + '，平均半回合 ' + (turns.reduce((a, b) => a + b, 0) / turns.length).toFixed(1));
  const schoolWins = {};
  for (const s of Core.SCHOOLS) {
    let aw = 0, n = 0;
    for (let seed = 1; seed <= 15; seed++) {
      const g = G(Core.recommendDeck(s.id), Core.DEFAULT_DECK, seed); AI.runGame(g); if (g.phase === 'ended') { n++; if (g.winner === 0) aw++; }
    }
    schoolWins[s.id] = aw + '/' + n;
    ok(n === 15, s.id + ' 推荐 vs 默认 15 局都结束');
  }
  console.log('   流派推荐（先手）vs 默认（后手）胜场：' + JSON.stringify(schoolWins));
}

console.log('\n' + (total - fails) + '/' + total + ' passed' + (fails ? ' (' + fails + ' failed)' : ''));
process.exit(fails ? 1 : 0);
