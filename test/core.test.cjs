// 年兽牌 v3（牌库扩充：攻/防/具/场/陷/扰 + 条件牌）核心规则单测（无浏览器）：node test/core.test.cjs
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const code = fs.readFileSync(path.join(__dirname, '..', 'core.js'), 'utf8');
const ctx = { console };
vm.createContext(ctx);
vm.runInContext(code, ctx);
const Core = ctx.NianCore;

let uid = 0;
let pass = 0, fail = 0;
const fails = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS  ' + name + (extra !== undefined ? '  [' + extra + ']' : '')); }
  else { fail++; fails.push(name); console.log('FAIL  ' + name + (extra !== undefined ? '  [' + extra + ']' : '')); }
}
function card(id) { return { id: id, uid: ++uid }; }
function setHand(p, ids) { p.hand = ids.map(card); }
function drain(g) { return g.events.splice(0); }
function ids(p) { return p.hand.map(c => c.id); }
function countIds(list) {
  const m = {};
  for (const id of list) m[id] = (m[id] || 0) + 1;
  return m;
}
function deckCounts(g, p) {
  const all = p.hand.concat(p.drawPile, p.discard, p.traps);
  if (p.equip) all.push({ id: p.equip.id });
  if (g.field) all.push({ id: g.field.id });
  return countIds(all.map(c => c.id));
}
function evFind(g, type) { return g.events.find(e => e.type === type); }

// 1. 初始状态、牌库与新意图结构
{
  const g = Core.createGame();
  ok(g.phase === 'playing' && g.level === 1 && g.playerCount === 1, '初始 phase/level/players 正确', [g.phase, g.level, g.playerCount].join('/'));
  ok(g.boss.maxHp === 40 && g.boss.hp === 40, '第 1 年单人凶气 40', g.boss.maxHp);
  ok(g.players[0].hp === 40 && g.players[0].maxHp === 40 && g.players[0].score === 0, '福娃灯火 40（30+单人补偿10）、岁 0', g.players[0].hp);
  ok(g.turn === 0 && g.round === 1 && g.deadline === 11, 'P0 回合、第 1 轮、单人第 1 年倒计时 11 轮', [g.round, g.deadline].join('/'));
  ok(g.players[0].energy === 3 && g.players[0].hand.length === 4 && g.players[0].drawPile.length === 28, '开局：力气 3、手牌 4、牌库 28（单人 32 张；单人每回合抽 4）', [g.players[0].energy, g.players[0].hand.length, g.players[0].drawPile.length].join('/'));
  const m = deckCounts(g, g.players[0]);
  const total = Object.keys(m).reduce((s, k) => s + m[k], 0);
  ok(total === 32 && Core.DECK_SOLO.length === 32, '单人牌库共 32 张', total);
  ok(m.firecracker === 1 && m.double === 1 && m.thunder === 1 && m.rain === 1 && m.kick === 1 && m.rocket === 1 && m.borrow === 1, '攻 7 张各 1', JSON.stringify(m));
  ok(m.redpaper === 1 && m.cake === 1 && m.door === 1 && m.spring === 1 && !m.lantern, '单人防 4 张（无灯会）');
  ok(m.money === 1 && m.fu === 1 && m.mirror === 1 && m.gong === 1 && m.sword === 1 && m.luckybag === 1 && !m.lamp, '单人具 6 张（无灯笼，有开福袋）');
  ok(m.lanternst === 1 && m.stall === 1 && m.shrine === 1 && !m.fair, '单人场 3 张（无庙会）');
  ok(m.trap_fire === 1 && m.trap_snare === 1 && m.trap_sub === 1 && !m.trap_city, '单人陷 3 张（无空城计）');
  ok(m.sec_ward === 1 && m.sec_charge === 1 && m.sec_quiet === 1 && !m.negate && !m.reflect, '单人秘 3 张、无 反制牌');
  ok(m.openfire === 1 && m.charcoal === 1 && m.laststand === 1 && m.yearend === 1 && m.latecomer === 1 && m.icing === 1 && !m.readmind && !m.insight && !m.exploit, '单人条 6 张');
  ok(!m.trip && !m.steal && !m.divert, '单人无干扰牌');
  ok(Object.keys(Core.CARDS).length === 44, '总共 44 种牌', Object.keys(Core.CARDS).length);
  ok(g.boss.candidates.length === 2 && new Set(g.boss.candidates.map(c => c.type)).size === 2, '年兽候选意图 2 张且类型不同', g.boss.candidates.map(c => c.type).join(','));
  ok(g.boss.realIndex >= 0 && g.boss.realIndex <= 1 && g.boss.intent === g.boss.candidates[g.boss.realIndex], 'intent === 候选里的真意图');
  ok(g.boss.revealed === false, '开局意图未翻开');
  const it = g.boss.intent;
  if (it.type === 'charge') ok(it.value === 0 && it.target === -1, '真意图=蓄力：0 伤');
  if (it.type === 'roar') ok(it.value === 3 && it.target === -1, '真意图=怒吼：全体 3');
  if (it.type === 'swipe') ok(it.value === 5 && it.target === 0, '真意图=拍击：P0 5', JSON.stringify(it));
  if (it.type === 'slam') ok(it.value === 11 && it.target === 0, '真意图=冲撞：P0 11', JSON.stringify(it));
  ok(Core.levelParams(1, 1).bossHp === 40 && Core.levelParams(1, 2).bossHp === 72 && Core.levelParams(1, 4).bossHp === 136, '人数缩放凶气 40/72/136', [Core.levelParams(1, 1).bossHp, Core.levelParams(1, 2).bossHp, Core.levelParams(1, 4).bossHp].join('/'));
  ok(Core.levelParams(1, 1).swipe === 5 && Core.levelParams(1, 2).swipe === 7 && Core.levelParams(1, 4).swipe === 11, '人数缩放拍击 5/7/11');
  ok(Core.levelParams(1, 1).roar === 3 && Core.levelParams(1, 2).roar === 4 && Core.levelParams(1, 4).roar === 6, '人数缩放怒吼 3/4/6');
  ok(Core.levelParams(1, 1).slam === 11 && Core.levelParams(1, 2).slam === 15 && Core.levelParams(1, 4).slam === 23, '人数缩放冲撞 11/15/23');
  ok(Core.levelParams(5, 1).swipe === 6 && Core.levelParams(5, 1).roar === 4 && Core.levelParams(5, 1).slam === 13, '第 5 年单人：拍 6 / 吼 4 / 撞 13');
  ok(Core.levelParams(30, 4).swipe === 16 && Core.levelParams(30, 4).roar === 9 && Core.levelParams(30, 4).slam === 28, '第 30 年 4 人上限：16/9/28');
  ok(Core.levelParams(30, 4).bossHp === 339, '第 30 年 4 人凶气 339', Core.levelParams(30, 4).bossHp);
  ok(Core.levelParams(1, 1).deadline === 11 && Core.levelParams(1, 2).deadline === 13 && Core.levelParams(5, 1).deadline === 15 && Core.levelParams(30, 4).deadline === 23, '倒计时：1 年单 11 / 1 年双 13 / 5 年单 15 / 30 年 4 人 23（短更减半）', [Core.levelParams(1, 1).deadline, Core.levelParams(1, 2).deadline, Core.levelParams(5, 1).deadline, Core.levelParams(30, 4).deadline].join('/'));
  const g4 = Core.createGame({ players: 9 });
  ok(g4.players.length === 4 && g4.players[3].hand.length === 0 && g4.players[3].drawPile.length === 42, '人数封顶 4（未轮到的人牌库 42 张多人牌）', g4.players[0].hand.length + '/' + g4.players[3].drawPile.length);
  const m4 = deckCounts(g4, g4.players[0]);
  const t4 = Object.keys(m4).reduce((s, k) => s + m4[k], 0);
  ok(t4 === 42 && Core.DECK_MULTI.length === 42, '多人牌库共 42 张', t4);
  ok(m4.negate === 1 && m4.reflect === 1 && m4.luckybag === 1 && m4.sec_ward === 1 && m4.sec_charge === 1 && m4.sec_quiet === 1, '多人有反制 2 / 开福袋 1 / 盖牌 3');
  ok(m4.trip === 1 && m4.steal === 2 && m4.divert === 1 && m4.firecracker === 1, '多人有绊脚 1/窃岁 2/引祸 1、鞭炮不再重复', JSON.stringify({ trip: m4.trip, steal: m4.steal, divert: m4.divert, firecracker: m4.firecracker }));
  ok(m4.lantern === 1 && m4.lamp === 1 && m4.fair === 1 && m4.trap_city === 1 && m4.readmind === 1 && m4.insight === 1 && m4.exploit === 1, '多人专属牌齐全（灯会/灯笼/庙会/空城计/料事如神/看破一切/趁虚而入）');
  ok(m4.icing === undefined && m4.latecomer === undefined, '多人牌库没有 锦上添花/后来居上（单人有）', JSON.stringify(ids(g4.players[0])));
  // 单人+多人的并集覆盖全部 44 种
  const un = new Set(Core.DECK_SOLO.concat(Core.DECK_MULTI));
  ok(un.size === 44, '单人+多人牌库并集 = 全部 44 种', un.size);
  const gLv = Core.createGame({ level: 99 });
  ok(gLv.level === 30, '关卡封顶 30', gLv.level);
}
// 2. 同 seed 可复现
{
  const a = Core.createGame({ seed: 7, players: 2 });
  const b = Core.createGame({ seed: 7, players: 2 });
  ok(JSON.stringify(ids(a.players[0])) === JSON.stringify(ids(b.players[0])), '同 seed 同手牌', ids(a.players[0]).join(','));
  ok(JSON.stringify(a.boss.candidates) === JSON.stringify(b.boss.candidates), '同 seed 同候选意图', JSON.stringify(a.boss.candidates.map(c => c.type)));
  const c = Core.createGame({ seed: 8, players: 1 });
  ok(JSON.stringify(ids(a.players[0])) !== JSON.stringify(ids(c.players[0])) || JSON.stringify(a.players[0].drawPile.map(x => x.id)) !== JSON.stringify(c.players[0].drawPile.map(x => x.id)), '不同 seed 牌序不同');
}
// 3. 出牌校验与伤害→岁数
{
  const g = Core.createGame();
  const p = g.players[0];
  setHand(p, ['firecracker', 'firecracker']);
  p.energy = 3;
  drain(g);
  ok(Core.canPlay(g, 0) === true, 'canPlay 真');
  ok(Core.playCard(g, 0) === true, '打出鞭炮');
  ok(g.boss.hp === 36 && p.energy === 2 && p.hand.length === 1 && p.discard.length === 1, '鞭炮 4 伤/耗 1 力气/进弃牌', [g.boss.hp, p.energy, p.hand.length].join('/'));
  ok(p.score === 4 && p.stats.damage === 4, '鞭炮打 4 伤 → P0 +4 岁', p.score);
  ok(g.stats.firecrackers === 1 && g.stats.cardsPlayed === 1 && g.stats.damageDealt === 4 && g.stats.turnCards === 1, '统计累计鞭炮/出牌/伤害');
  ok(g.stats.attackCards === 1 && g.stats.turnAttacks === 1 && g.stats.maxTurnAttacks === 1, '攻击牌/本回合攻击计数', g.stats.attackCards + '/' + g.stats.turnAttacks);
  const ev = drain(g);
  ok(ev.some(e => e.type === 'bossDamage' && e.amount === 4 && e.hp === 36 && e.by === 0), 'bossDamage 事件带 by');
  ok(ev.some(e => e.type === 'play' && e.id === 'firecracker' && e.target === 'boss'), 'play 事件');
  ok(Core.playCard(g, 99) === false, '越界手牌 → false');
  p.energy = 0;
  ok(Core.canPlay(g, 0) === false && Core.playCard(g, 0) === false, '力气不够 → false');
}
// 4. 攻击加成：借火/铜锣（本回合）、爆竹摊（场地）、桃木剑（装备）、叠加、回合清零、雷公炮条件
{
  const g = Core.createGame(); const p = g.players[0]; p.energy = 5;
  setHand(p, ['borrow', 'firecracker']); drain(g);
  Core.playCard(g, 0);
  ok(g.boss.hp === 38 && p.atkBonus === 1 && p.score === 2, '借火：2 伤、本回合攻击 +1', [g.boss.hp, p.atkBonus, p.score].join('/'));
  drain(g);
  p.schoolUsed = {}; // 测试隔离：这里只测攻击加成，不让流派联动词叠加
  Core.playCard(g, 0);
  ok(g.boss.hp === 33 && g.events.some(e => e.type === 'bossDamage' && e.amount === 5 && e.hp === 33), '借火后的鞭炮 4+1=5 伤', g.boss.hp);
  ok(p.score === 7, '借火+鞭炮共 7 岁', p.score);
  const g2 = Core.createGame(); const p2 = g2.players[0]; p2.energy = 6;
  setHand(p2, ['gong', 'double']); drain(g2);
  Core.playCard(g2, 0);
  ok(p2.atkBonus === 2 && p2.energy === 5, '铜锣：本回合攻击 +2、耗 1', p2.atkBonus);
  p2.schoolUsed = {}; // 测试隔离：只测铜锣加成
  Core.playCard(g2, 0);
  ok(g2.boss.hp === 40 - 11, '铜锣后的双响 9+2=11 伤', g2.boss.hp);
  // 叠加：爆竹摊 +1、桃木剑 +1、借火 +1、铜锣 +2 → 鞭炮 9
  const g3 = Core.createGame(); const p3 = g3.players[0]; p3.energy = 10;
  setHand(p3, ['stall', 'sword', 'borrow', 'gong', 'firecracker']);
  Core.playCard(g3, 0);
  Core.playCard(g3, 0);
  Core.playCard(g3, 0);
  Core.playCard(g3, 0);
  drain(g3);
  Core.playCard(g3, 0);
  // v7 流派联动：前面已经出了爆竹摊/借火/铜锣（都是爆），借火联动词再 +1 攻、铜锣联动词再 +1 攻、鞭炮联动词伤害 +1
  ok(g3.boss.hp === 40 - 4 - 12 && p3.atkBonus === 5 && g3.events.some(e => e.type === 'bossDamage' && e.amount === 12 && e.src === 'firecracker'), '叠加（含爆竹联动词）：摊+1 剑+1 借火+1+联1 锣+2+联1 → 鞭炮 4+1+1+5+联1=12 伤（借火自己吃摊剑加成 4 伤）', g3.boss.hp);
  // 雷公炮：真意图蓄力 7+4=11；否则 7
  const g4 = Core.createGame(); const p4 = g4.players[0]; p4.energy = 3;
  Core.forceIntent(g4, 'charge'); setHand(p4, ['thunder']); drain(g4);
  Core.playCard(g4, 0);
  ok(g4.boss.hp === 29 && g4.events.some(e => e.type === 'bossDamage' && e.amount === 11), '雷公炮对蓄力意图：11 伤', g4.boss.hp);
  const g5 = Core.createGame(); const p5 = g5.players[0]; p5.energy = 3;
  Core.forceIntent(g5, 'swipe', 0); setHand(p5, ['thunder']); drain(g5);
  Core.playCard(g5, 0);
  ok(g5.boss.hp === 33 && g5.events.some(e => e.type === 'bossDamage' && e.amount === 7), '雷公炮对非蓄力：7 伤', g5.boss.hp);
  // 攻击加成回合清零
  const g6 = Core.createGame(); const p6 = g6.players[0]; p6.energy = 3;
  setHand(p6, ['borrow']); Core.playCard(g6, 0); p6.hand = [];
  Core.forceIntent(g6, 'charge'); Core.endTurn(g6);
  ok(g6.round === 2 && p6.atkBonus === 0, '新回合：atkBonus 清零', p6.atkBonus);
}
// 5. 防御 / 治疗 / 灯会 / 回春汤 / 灯笼 / 祠堂
{
  const g = Core.createGame(); const p = g.players[0]; p.energy = 12;
  setHand(p, ['redpaper']); Core.playCard(g, 0);
  ok(p.shield === 5, '红纸：+5 盾', p.shield);
  p.energy = 3; setHand(p, ['door']); p.schoolUsed = {}; Core.playCard(g, 0);
  ok(p.shield === 13 && p.energy === 1, '门神：+8 盾、耗 2', [p.shield, p.energy].join('/'));
  p.energy = 3; p.hp = 20; setHand(p, ['spring']); p.schoolUsed = {}; drain(g);
  Core.playCard(g, 0);
  ok(p.hp === 25 && g.stats.healed === 5 && p.score === 5, '回春汤：+5 灯火、治疗者 +5 岁', p.hp + '/' + p.score);
  // 灯会：全体存活 +3 盾
  const g2 = Core.createGame({ players: 2 }); const a = g2.players[0], b = g2.players[1]; a.energy = 5;
  setHand(a, ['lantern']); Core.playCard(g2, 0);
  ok(a.shield === 3 && b.shield === 3 && a.energy === 3, '灯会：所有存活福娃 +3 盾', [a.shield, b.shield].join('/'));
  // 灯笼装备：每轮开始 +2 盾
  const g3 = Core.createGame(); const p3 = g3.players[0]; p3.energy = 3;
  setHand(p3, ['lamp']); Core.playCard(g3, 0);
  ok(p3.equip && p3.equip.id === 'lamp' && p3.discard.length === 0, '灯笼进装备区（不留在弃牌堆）', JSON.stringify(p3.equip));
  p3.hand = []; Core.forceIntent(g3, 'charge'); Core.endTurn(g3);
  ok(g3.round === 2 && p3.shield === 2, '第 2 轮开始：灯笼 +2 盾', p3.shield);
  // 灯笼可以装备给队友
  const g4 = Core.createGame({ players: 2 }); const c = g4.players[0], d = g4.players[1]; c.energy = 3;
  setHand(c, ['lamp']); Core.playCard(g4, 0, 1);
  ok(c.equip === null && d.equip && d.equip.id === 'lamp', '灯笼可装备给队友', JSON.stringify(d.equip));
  // 祠堂：治疗 +2
  const g5 = Core.createGame(); const p5 = g5.players[0]; p5.energy = 6; p5.hp = 20;
  setHand(p5, ['shrine', 'cake']); Core.playCard(g5, 0, 0);
  ok(g5.field && g5.field.id === 'shrine', '祠堂成为场地');
  p5.schoolUsed = {}; // 测试隔离：只测祠堂加成
  Core.playCard(g5, 0, 0);
  ok(p5.hp === 25 && p5.score === 5, '祠堂下年糕：3+2=5 灯火', p5.hp + '/' + p5.score);
  // 年糕溢出封顶
  const g6 = Core.createGame(); const p6 = g6.players[0]; p6.hp = 39; p6.energy = 3;
  setHand(p6, ['cake']); drain(g6);
  Core.playCard(g6, 0);
  ok(p6.hp === 40 && g6.stats.healed === 1, '年糕回复不超上限（实际 +1，healed=1）', p6.hp + ' / ' + g6.stats.healed);
}
// 6. 道具：压岁钱 / 福字 / 照妖镜 / 桃木剑 / 装备替换
{
  const g = Core.createGame(); const p = g.players[0]; p.energy = 2;
  setHand(p, ['money']); Core.playCard(g, 0);
  ok(p.energy === 3, '压岁钱：0 费 +1 力气 → 3', p.energy);
  p.energy = 5; setHand(p, ['fu']); p.schoolUsed = {}; const h0 = p.drawPile.length; drain(g);
  Core.playCard(g, 0);
  ok(p.hand.length === 2 && p.energy === 4 && p.drawPile.length === h0 - 2, '福字：抽 2、耗 1', [p.hand.length, p.energy].join('/'));
  p.energy = 3; setHand(p, ['mirror']); p.schoolUsed = {}; g.boss.revealed = false; drain(g);
  Core.playCard(g, 0);
  ok(g.boss.revealed === true && p.energy === 3, '照妖镜：0 费翻开真意图', [g.boss.revealed, p.energy].join('/'));
  ok(drain(g).some(e => e.type === 'reveal' && e.by === 0), 'reveal 事件带 by');
  // 桃木剑：装备后攻击 +1
  const g2 = Core.createGame(); const p2 = g2.players[0]; p2.energy = 6;
  setHand(p2, ['sword', 'firecracker']); Core.playCard(g2, 0);
  ok(p2.equip && p2.equip.id === 'sword' && g2.stats.equipsPlayed === 1, '桃木剑进装备区、equipsPlayed=1');
  Core.playCard(g2, 0);
  ok(g2.boss.hp === 40 - 5, '桃木剑后鞭炮 4+1=5 伤', g2.boss.hp);
  // 装备替换：旧装备回原主人弃牌堆
  const g3 = Core.createGame({ players: 2 }); const e0 = g3.players[0], e1 = g3.players[1]; e0.energy = 6;
  setHand(e0, ['lamp', 'sword']); Core.playCard(g3, 0, 0);
  Core.playCard(g3, 0, 0);
  ok(e0.equip && e0.equip.id === 'sword' && e0.discard.some(c => c.id === 'lamp'), '替换装备：灯笼回到弃牌堆', JSON.stringify(e0.equip));
  // 装备给队友：剑给队友
  const g4 = Core.createGame({ players: 2 }); const f0 = g4.players[0], f1 = g4.players[1]; f0.energy = 6;
  setHand(f0, ['sword']); Core.playCard(g4, 0, 1);
  ok(f0.equip === null && f1.equip && f1.equip.id === 'sword', '桃木剑可装备给队友', JSON.stringify(f1.equip));
}
// 7. 场地：灯笼街 / 爆竹摊 / 祠堂 / 庙会 / 替换 / 跨轮保留
{
  const g = Core.createGame(); const p = g.players[0]; p.energy = 6;
  setHand(p, ['lanternst', 'stall']); drain(g);
  Core.playCard(g, 0, 0);
  ok(g.field && g.field.id === 'lanternst' && g.stats.fieldsPlayed === 1, '打出场地：灯笼街', JSON.stringify(g.field));
  ok(g.events.some(e => e.type === 'field' && e.id === 'lanternst' && e.replaced === null), 'field 事件');
  drain(g); Core.playCard(g, 0, 0);
  ok(g.field.id === 'stall' && g.events.some(e => e.type === 'field' && e.replaced === 'lanternst'), '换场地：灯笼街→爆竹摊（replaced 记旧场地）', JSON.stringify(g.field));
  // 灯笼街轮开始 +1 盾
  const g2 = Core.createGame(); const p2 = g2.players[0]; p2.energy = 3;
  setHand(p2, ['lanternst']); Core.playCard(g2, 0);
  p2.hand = []; Core.forceIntent(g2, 'charge');
  Core.endTurn(g2);
  ok(g2.round === 2 && p2.shield === 1, '第 2 轮开始：灯笼街全体 +1 盾', p2.shield);
  // 灯笼街多人：所有存活者都 +1
  const g3 = Core.createGame({ players: 2 }); const a = g3.players[0], b = g3.players[1]; a.energy = 3; a.hand = [];
  Core.forceIntent(g3, 'charge'); Core.endTurn(g3); // to B turn
  a.hand = []; b.hand = []; b.energy = 3; setHand(b, ['lanternst']); Core.playCard(g3, 0);
  Core.forceIntent(g3, 'charge'); Core.endTurn(g3); // B end → boss → round2 → A turn
  ok(g3.round === 2 && a.shield === 1 && b.shield === 1, '灯笼街轮开始：A、B 都 +1 盾', [a.shield, b.shield].join('/'));
  // 庙会：每轮开始所有存活者抽 1
  const g4 = Core.createGame(); const p4 = g4.players[0]; p4.energy = 5;
  setHand(p4, ['fair']); Core.playCard(g4, 0);
  p4.hand = []; Core.forceIntent(g4, 'charge'); Core.endTurn(g4);
  ok(p4.hand.length === 5 && g4.round === 2, '庙会：第 2 轮开始抽 1（+正常抽 4 = 5 张）', p4.hand.length);
  // 爆竹摊：攻击 +1
  const g5 = Core.createGame(); const p5 = g5.players[0]; p5.energy = 5;
  setHand(p5, ['stall', 'firecracker']); Core.playCard(g5, 0, 0);
  p5.schoolUsed = {}; // 测试隔离：只测爆竹摊加成
  drain(g5); Core.playCard(g5, 0);
  ok(g5.boss.hp === 40 - 5 && g5.events.some(e => e.type === 'bossDamage' && e.amount === 5), '爆竹摊：鞭炮 4+1=5 伤', g5.boss.hp);
  // 场地跨轮保留
  const g6 = Core.createGame(); const p6 = g6.players[0]; p6.energy = 3;
  setHand(p6, ['shrine']); Core.playCard(g6, 0, 0); p6.hand = [];
  Core.forceIntent(g6, 'charge'); Core.endTurn(g6);
  ok(g6.field && g6.field.id === 'shrine' && g6.round === 2, '场地跨轮保留', JSON.stringify(g6.field));
}
// 8. 陷阱：盖牌、爆竹陷/绊马索/替身符/空城计、上限 2
{
  const g = Core.createGame(); const p = g.players[0]; p.energy = 6;
  setHand(p, ['trap_fire']); drain(g);
  Core.playCard(g, 0);
  ok(p.traps.length === 1 && p.traps[0].id === 'trap_fire' && p.discard.length === 0 && g.stats.trapSets === 1, '陷阱盖进陷阱区（不进弃牌堆）', p.traps.length);
  ok(g.events.some(e => e.type === 'trapSet' && e.player === 0 && e.count === 1) && !g.events.some(e => e.type === 'trapSet' && e.trap === undefined), 'trapSet 事件');
  // 爆竹陷：年兽打到时对它 5 伤
  p.hand = []; Core.forceIntent(g, 'swipe', 0); g.boss.hp = 40; p.shield = 0;
  drain(g); Core.endTurn(g);
  ok(g.events.some(e => e.type === 'trapTrigger' && e.trap === 'trap_fire' && e.value === 5), '爆竹陷触发');
  ok(g.boss.hp === 35 && p.score === 5 && p.hp === 35, '爆竹陷：年兽 −5、福娃掉 5 血', [g.boss.hp, p.hp, p.score].join('/'));
  ok(p.traps.length === 0 && p.discard.some(c => c.id === 'trap_fire') && g.stats.trapsTriggered === 1, '触发后陷阱进弃牌堆');
  // 绊马索：单体重击 −4
  const g2 = Core.createGame(); const p2 = g2.players[0]; p2.energy = 3;
  setHand(p2, ['trap_snare']); Core.playCard(g2, 0); p2.hand = [];
  Core.forceIntent(g2, 'swipe', 0); drain(g2); Core.endTurn(g2);
  ok(p2.hp === 39 && g2.events.some(e => e.type === 'trapTrigger' && e.trap === 'trap_snare' && e.value === 4), '绊马索：拍击 5−4=1，只掉 1 血', p2.hp);
  // 替身符：致死改为回 3 灯
  const g3 = Core.createGame(); const p3 = g3.players[0]; p3.energy = 3; p3.hp = 2;
  setHand(p3, ['trap_sub']); Core.playCard(g3, 0); p3.hand = [];
  Core.forceIntent(g3, 'slam', 0); drain(g3); Core.endTurn(g3);
  ok(p3.down === false && p3.hp === 3 && g3.phase === 'playing', '替身符：致死改回 3 灯火、不倒', [p3.hp, p3.phase].join('/'));
  ok(g3.events.some(e => e.type === 'trapTrigger' && e.trap === 'trap_sub') && p3.traps.length === 0, '替身符触发并消耗');
  ok(g3.stats.hpLost === 0, '替身符不倒：hpLost 不记负值', g3.stats.hpLost);
  // 空城计：对手拆台牌无效 +2 岁
  const g4 = Core.createGame({ players: 2 }); const a4 = g4.players[0], b4 = g4.players[1];
  g4.turn = 1; b4.energy = 3; setHand(b4, ['trap_city']); Core.playCard(g4, 0);
  ok(b4.traps.length === 1 && b4.traps[0].id === 'trap_city', '空城计盖好');
  g4.turn = 0; a4.energy = 3; setHand(a4, ['trip']); drain(g4);
  ok(Core.playCard(g4, 0, 1) === true, '对空城计对手出绊脚');
  ok(b4.energyPenalty === 0 && b4.score === 2 && a4.energy === 2, '空城计：绊脚无效、B +2 岁', [b4.energyPenalty, b4.score].join('/'));
  ok(g4.events.some(e => e.type === 'trapTrigger' && e.trap === 'trap_city' && e.bonus === 2) && g4.events.some(e => e.type === 'play' && e.id === 'trip') && !g4.events.some(e => e.type === 'trip'), '空城计触发事件、无 trip 生效事件');
  // 空城计对窃岁/引祸也无效
  const g5 = Core.createGame({ players: 2 }); const a5 = g5.players[0], b5 = g5.players[1];
  g5.turn = 1; b5.energy = 3; setHand(b5, ['trap_city']); Core.playCard(g5, 0); b5.score = 5;
  g5.turn = 0; a5.energy = 3; setHand(a5, ['steal']); Core.playCard(g5, 0, 1);
  ok(a5.score === 0 && b5.score === 7 && a5.stats.stolen === 0, '空城计挡窃岁：窃岁没偷到、B 反而 +2 岁', [a5.score, b5.score].join('/'));
  // 陷阱上限 2
  const g6 = Core.createGame(); const p6 = g6.players[0]; p6.energy = 9;
  setHand(p6, ['trap_fire', 'trap_snare', 'trap_sub']);
  Core.playCard(g6, 0); Core.playCard(g6, 0);
  ok(p6.traps.length === 2, '陷阱上限 2 张');
  ok(Core.canPlay(g6, 0) === false && Core.playCard(g6, 0) === false, '陷阱区满 → 不能再盖');
  // 对手的陷阱不挡自己的攻击
  const g7 = Core.createGame({ players: 2 }); const a7 = g7.players[0], b7 = g7.players[1];
  g7.turn = 1; b7.energy = 3; setHand(b7, ['trap_snare']); Core.playCard(g7, 0);
  g7.turn = 0; a7.energy = 3; a7.hp = 30; setHand(a7, ['redpaper']); Core.playCard(g7, 0, 1);
  ok(b7.shield === 5 && a7.shield === 0 && b7.traps.length === 1, '红纸给有陷阱的队友：只加盾、不触发陷阱', b7.shield);
}
// 9. 条件牌：9 种，成立/不成立两套效果
{
  // 开门炮：还没出过攻击牌 → 8，否则 2
  const g = Core.createGame(); const p = g.players[0]; p.energy = 3;
  setHand(p, ['openfire']); drain(g);
  Core.playCard(g, 0);
  ok(g.boss.hp === 32 && p.score === 8 && g.events.some(e => e.type === 'cond' && e.id === 'openfire' && e.pass === true), '开门炮：本回合还没出攻击牌 → 8 伤', g.boss.hp);
  ok(g.stats.attackCards === 0 && g.stats.turnAttacks === 0, '条件牌不算攻击牌（不加攻击统计）', g.stats.attackCards);
  const g1b = Core.createGame(); const p1b = g1b.players[0]; p1b.energy = 3;
  setHand(p1b, ['firecracker', 'openfire']); Core.playCard(g1b, 0); drain(g1b);
  p1b.schoolUsed = {}; // 测试隔离：只测条件不成立那套效果
  Core.playCard(g1b, 0);
  ok(g1b.boss.hp === 40 - 4 - 2 && g1b.events.some(e => e.type === 'cond' && e.pass === false), '开门炮：已有攻击牌 → 2 伤', g1b.boss.hp);
  // 雪中送炭：目标灯火 ≤15 → 回 6，否则回 1
  const g2 = Core.createGame(); const p2 = g2.players[0]; p2.energy = 3; p2.hp = 15;
  setHand(p2, ['charcoal']); drain(g2); Core.playCard(g2, 0);
  ok(p2.hp === 21 && p2.score === 6 && g2.events.some(e => e.type === 'cond' && e.id === 'charcoal' && e.pass === true), '雪中送炭：灯火 15 ≤15 → 回 6', p2.hp);
  const g2b = Core.createGame({ players: 2 }); const a2 = g2b.players[0], b2 = g2b.players[1];
  a2.energy = 3; b2.hp = 20; setHand(a2, ['charcoal']); drain(g2b); Core.playCard(g2b, 0, 1);
  ok(b2.hp === 21 && b2.score === 0 && g2b.events.some(e => e.type === 'cond' && e.pass === false), '雪中送炭：目标灯火 20 → 回 1', b2.hp);
  // 背水一战：目标灯火 ≤10 → 9 盾，否则 2 盾
  const g3 = Core.createGame(); const p3 = g3.players[0]; p3.energy = 3; p3.hp = 10;
  setHand(p3, ['laststand']); Core.playCard(g3, 0);
  ok(p3.shield === 9, '背水一战：灯火 10 → 9 盾', p3.shield);
  const g3b = Core.createGame(); const p3b = g3b.players[0]; p3b.energy = 3;
  setHand(p3b, ['laststand']); Core.playCard(g3b, 0);
  ok(p3b.shield === 2, '背水一战：灯火 30 → 2 盾', p3b.shield);
  // 年关炮：凶气不超过一半 → 14，否则 6
  const g4 = Core.createGame(); const p4 = g4.players[0]; p4.energy = 3;
  g4.boss.hp = 20; setHand(p4, ['yearend']); Core.playCard(g4, 0);
  ok(g4.boss.hp === 6, '年关炮：凶气 20/40 → 14 伤', g4.boss.hp);
  const g4b = Core.createGame(); const p4b = g4b.players[0]; p4b.energy = 3;
  g4b.boss.hp = 21; setHand(p4b, ['yearend']); Core.playCard(g4b, 0);
  ok(g4b.boss.hp === 15, '年关炮：凶气 21/40 → 6 伤', g4b.boss.hp);
  // 后来居上：岁数落后 → +2 力气抽 1；否则 +1 力气
  const g5 = Core.createGame(); const p5 = g5.players[0]; p5.energy = 3;
  p5.drawPile = ['firecracker', 'cake'].map(card);
  setHand(p5, ['latecomer']); Core.playCard(g5, 0);
  ok(p5.energy === 3 && p5.hand.length === 0 && g5.boss.hp === 40, '后来居上（单人没落后）：+1 力气、不抽', p5.energy + '/' + p5.hand.length);
  const g5b = Core.createGame({ players: 2 }); const a5 = g5b.players[0], b5 = g5b.players[1];
  a5.energy = 3; b5.score = 5; a5.drawPile = ['firecracker', 'cake'].map(card);
  setHand(a5, ['latecomer']); Core.playCard(g5b, 0);
  ok(a5.energy === 4 && a5.hand.length === 1 && g5b.events.some(e => e.type === 'cond' && e.pass === true), '后来居上（落后 5 岁）：+2 力气、抽 1', a5.energy + '/' + a5.hand.length);
  // 锦上添花：岁数领先（并列算）→ 抽 3 +1 力气；否则抽 1
  const g6 = Core.createGame(); const p6 = g6.players[0]; p6.energy = 3;
  p6.drawPile = ['firecracker', 'cake', 'fu', 'double'].map(card);
  setHand(p6, ['icing']); Core.playCard(g6, 0);
  ok(p6.energy === 3 && p6.hand.length === 3 && g6.events.some(e => e.type === 'cond' && e.pass === true), '锦上添花（单人视为领先）：抽 3、+1 力气', p6.energy + '/' + p6.hand.length);
  const g6b = Core.createGame({ players: 2 }); const a6 = g6b.players[0], b6 = g6b.players[1];
  a6.energy = 3; b6.score = 5; a6.drawPile = ['firecracker', 'cake', 'fu'].map(card);
  setHand(a6, ['icing']); Core.playCard(g6b, 0);
  ok(a6.energy === 2 && a6.hand.length === 1 && g6b.events.some(e => e.type === 'cond' && e.pass === false), '锦上添花（落后）：只抽 1', a6.energy + '/' + a6.hand.length);
  // 料事如神：真意图非单体重击 → 5 伤；否则 +5 盾
  const g7 = Core.createGame(); const p7 = g7.players[0]; p7.energy = 3;
  Core.forceIntent(g7, 'roar'); setHand(p7, ['readmind']); Core.playCard(g7, 0);
  ok(g7.boss.hp === 35 && p7.shield === 0, '料事如神：怒吼（非单体重击）→ 5 伤', g7.boss.hp);
  const g7b = Core.createGame(); const p7b = g7b.players[0]; p7b.energy = 3;
  Core.forceIntent(g7b, 'swipe', 0); setHand(p7b, ['readmind']); Core.playCard(g7b, 0);
  ok(g7b.boss.hp === 40 && p7b.shield === 5, '料事如神：拍击（单体重击）→ 自己 +5 盾', p7b.shield);
  // 看破一切：真意图已翻开 → 10，否则 4
  const g8 = Core.createGame(); const p8 = g8.players[0]; p8.energy = 3;
  setHand(p8, ['insight']); Core.playCard(g8, 0);
  ok(g8.boss.hp === 36, '看破一切：未翻开 → 4 伤', g8.boss.hp);
  const g8b = Core.createGame(); const p8b = g8b.players[0]; p8b.energy = 3;
  Core.revealIntent(g8b, 0); setHand(p8b, ['insight']); Core.playCard(g8b, 0);
  ok(g8b.boss.hp === 30, '看破一切：已翻开 → 10 伤', g8b.boss.hp);
  // 趁虚而入：有场地 → 8，否则 3
  const g9 = Core.createGame(); const p9 = g9.players[0]; p9.energy = 3;
  setHand(p9, ['exploit']); Core.playCard(g9, 0);
  ok(g9.boss.hp === 37, '趁虚而入：无场地 → 3 伤', g9.boss.hp);
  const g9b = Core.createGame(); const p9b = g9b.players[0]; p9b.energy = 6;
  setHand(p9b, ['stall', 'exploit']); Core.playCard(g9b, 0); drain(g9b); p9b.schoolUsed = {}; Core.playCard(g9b, 0);
  ok(g9b.boss.hp === 32 && g9b.events.some(e => e.type === 'cond' && e.pass === true), '趁虚而入：有场地 → 8 伤', g9b.boss.hp);
}
// 10. 多人目标与干扰：绊脚/窃岁/引祸 + 友方目标
{
  const g = Core.createGame({ players: 2 }); const p0 = g.players[0], p1 = g.players[1];
  p0.energy = 5; setHand(p0, ['redpaper', 'redpaper', 'cake', 'trip', 'steal', 'divert']);
  ok(Core.canPlay(g, 0, 1) === true, '红纸可指定队友');
  Core.playCard(g, 0, 1);
  ok(p1.shield === 5 && p0.shield === 0, '红纸给 P2 +5 盾，P1 不加', [p0.shield, p1.shield].join('/'));
  ok(Core.canPlay(g, 1, 99) === false && Core.playCard(g, 1, 99) === false, '非法目标 → false');
  p1.down = true;
  ok(Core.canPlay(g, 1, 1) === false, '倒地队友不能当目标');
  p1.down = false;
  setHand(p0, ['cake']); p0.energy = 3; p0.schoolUsed = {}; p1.hp = 20; drain(g);
  Core.playCard(g, 0, 1);
  ok(p1.hp === 23 && g.stats.healedOther === 3 && p0.score === 3, '给队友年糕：P2 +3、P1 +3 岁、healedOther=3', p1.hp + '/' + g.stats.healedOther + '/' + p0.score);
  // 绊脚
  p0.energy = 3; setHand(p0, ['trip']); drain(g);
  ok(Core.canPlay(g, 0, 0) === false, '绊脚不能选自己');
  ok(Core.canPlay(g, 0, undefined) === false, '绊脚必须选对手');
  ok(Core.playCard(g, 0, 1) === true, '绊脚 → 指定 P2');
  ok(p1.energyPenalty === 1 && p0.energy === 2 && drain(g).some(e => e.type === 'trip' && e.from === 0 && e.to === 1), 'P2 被绊：下回合力气 -1', p1.energyPenalty);
  p0.energy = 3; p0.schoolUsed = {}; setHand(p0, ['steal']); p1.score = 3; const sc0 = p0.score;
  ok(Core.playCard(g, 0, 1) === true, '窃岁 → 指定 P2');
  ok(p1.score === 1 && p0.score === sc0 + 2 && p0.stats.stolen === 2 && g.events.some(e => e.type === 'steal' && e.from === 0 && e.to === 1 && e.amount === 2), '窃岁：P2 3→1、P1 +2 岁', p1.score + '/' + p0.score);
  p0.energy = 3; setHand(p0, ['steal']); p1.score = 1;
  Core.playCard(g, 0, 1);
  ok(p1.score === 0 && p0.stats.stolen === 3, '窃岁：对手只有 1 岁就只偷 1', p1.score + '/' + p0.stats.stolen);
  p0.energy = 3; setHand(p0, ['steal']); p1.score = 0;
  Core.playCard(g, 0, 1);
  ok(p1.score === 0 && p0.stats.stolen === 3, '窃岁：对手 0 岁偷不到（不崩）', p0.stats.stolen);
  // 引祸：单体重击 → 改打对手并翻开
  Core.forceIntent(g, 'swipe', 0);
  p0.energy = 5; setHand(p0, ['divert']); p0.energy = 5;
  ok(Core.canPlay(g, 0, 1) === true, '引祸可指定对手');
  ok(Core.playCard(g, 0, 1) === true, '引祸 → P2');
  ok(g.boss.intent.target === 1 && g.boss.revealed === true && p0.energy === 3, '引祸：拍击目标 0→1、翻开、耗 2', g.boss.intent.target + '/' + g.boss.revealed + '/' + p0.energy);
  ok(g.boss.candidates[g.boss.realIndex].target === 1, '候选里真意图目标同步改为 1');
  // 引祸：非单体重击 → 只翻开、不改目标
  Core.forceIntent(g, 'roar');
  p0.energy = 5; setHand(p0, ['divert']);
  Core.playCard(g, 0, 1);
  ok(g.boss.revealed === true && g.boss.intent.target === -1 && g.boss.intent.type === 'roar', '引祸：怒吼只翻开、不转移', g.boss.revealed);
}
// 11. 护盾挡伤加岁、回合流转、抽牌弃牌
{
  const g = Core.createGame(); const p = g.players[0];
  const h = p.hand.length;
  g.boss.intent = { type: 'swipe', value: 5, target: 0 };
  g.boss.revealed = true;
  p.shield = 3; p.hp = 30;
  drain(g);
  Core.endTurn(g);
  const ev = drain(g);
  const pd = ev.find(e => e.type === 'playerDamage');
  ok(pd && pd.blocked === 3 && pd.amount === 2 && pd.hp === 28, '盾 3 挡拍击 5 → 掉 2 血', JSON.stringify(pd));
  ok(p.score === 3 && p.stats.blocked === 3 && g.stats.blocked === 3 && g.stats.hpLost === 2, '挡掉 3 点 → 持盾者 +3 岁', p.score + '/' + g.stats.blocked);
  ok(p.shield === 0 && p.hand.length === 4 && p.discard.length === h, '新轮：盾清空、手牌全弃、重抽 4（单人）', [p.shield, p.hand.length, p.discard.length].join('/'));
  ok(g.round === 2 && g.turn === 0 && p.energy === 3 && g.boss.revealed === false, '进入第 2 轮、力气回满、意图重新藏起来', [g.round, p.energy, g.boss.revealed].join('/'));
  ok(g.boss.candidates.length === 2 && new Set(g.boss.candidates.map(c => c.type)).size === 2, '新轮有新候选 2 张');
  ok(g.stats.turnAttacks === 0 && g.stats.turnCards === 0, '新回合统计清零');
}
{
  // 盾够全挡 + 盾 10 挡 5 → 只加 5 岁
  const g = Core.createGame(); const p = g.players[0];
  g.boss.intent = { type: 'swipe', value: 5, target: 0 }; g.boss.revealed = true;
  p.shield = 10; p.hp = 28;
  Core.endTurn(g);
  ok(p.hp === 28 && p.score === 5 && g.stats.blocked === 5, '盾 10 挡拍击 5：不掉血、只加 5 岁', p.hp + '/' + p.score);
}
// 12. 年兽四种意图 + 目标倒地改打
{
  const g = Core.createGame({ players: 2 });
  Core.forceIntent(g, 'roar'); g.boss.intent.value = 4; g.boss.hp = 999;
  g.turn = 1; g.players[1].hand = [];
  Core.endTurn(g); // P1 结束 → 年兽怒吼
  ok(g.players[0].hp === 26 && g.players[1].hp === 26, '怒吼 4：两名福娃都掉 4', [g.players[0].hp, g.players[1].hp].join('/'));
  const g2 = Core.createGame({ players: 2 });
  Core.forceIntent(g2, 'slam', 0); g2.boss.hp = 999;
  g2.players[0].down = true; g2.players[0].hp = 0;
  g2.turn = 1; g2.players[1].hp = 30; g2.players[1].shield = 0; g2.players[1].hand = [];
  Core.endTurn(g2);
  ok(g2.players[1].hp === 15, '冲撞 15 原目标倒地 → 改打 P2 掉 15', g2.players[1].hp);
  const g3 = Core.createGame();
  Core.forceIntent(g3, 'charge'); const hp0 = g3.players[0].hp;
  Core.endTurn(g3);
  ok(g3.players[0].hp === hp0, '蓄力轮：年兽不打人', g3.players[0].hp);
  ok(g3.phase === 'playing' && g3.round === 2, '蓄力轮后进入第 2 轮');
}
// 13. 倒地、跳过回合、全员倒地 → 输
{
  const g = Core.createGame({ players: 2 });
  g.players[0].hp = 5; g.players[0].shield = 0;
  Core.forceIntent(g, 'swipe', 0); g.boss.hp = 999;
  g.boss.intent.value = 7;
  g.turn = 1; g.players[1].hand = [];
  Core.endTurn(g); // P1 结束 → 年兽拍击 P0
  ok(g.players[0].down === true && g.players[0].hp === 0 && g.phase === 'playing', 'P0 被打倒，P1 还在 → 继续', g.phase);
  ok(g.turn === 1 && g.round === 2, 'P0 倒地 → 新轮跳过 P0，仍轮到 P1', [g.turn, g.round].join('/'));
  Core.forceIntent(g, 'roar'); g.boss.intent.value = 50; g.players[1].hand = [];
  drain(g);
  Core.endTurn(g); // P1 结束 → 怒吼 50 杀 P1
  ok(g.players[1].down && g.phase === 'lost', '全员倒地 → lost', g.phase);
  ok(drain(g).some(e => e.type === 'lose' && e.reason === 'down'), 'lose reason=down');
  ok(Core.playCard(g, 0) === false && Core.endTurn(g) === false, '已输不能再操作');
}
// 14. 倒计时（年兽进村）：到 deadline 轮结束还没打死 → 全员输
{
  const g = Core.createGame();
  g.deadline = 2;
  Core.forceIntent(g, 'charge'); g.boss.hp = 999;
  Core.endTurn(g);
  ok(g.phase === 'playing' && g.round === 2, '第 2 轮还没到顶：继续', g.round);
  Core.forceIntent(g, 'charge'); g.boss.hp = 999;
  drain(g);
  Core.endTurn(g);
  ok(g.phase === 'lost' && g.round === 2, '第 2 轮年兽行动后到了 top → lost', g.phase + '/' + g.round);
  ok(drain(g).some(e => e.type === 'lose' && e.reason === 'deadline'), 'lose reason=deadline');
  ok(Core.playCard(g, 0) === false && Core.endTurn(g) === false, '到点后不能再操作');
  const g2 = Core.createGame(); g2.deadline = 1; g2.boss.hp = 1;
  setHand(g2.players[0], ['firecracker']); g2.players[0].energy = 3;
  Core.playCard(g2, 0);
  ok(g2.phase === 'won', '倒计时当轮打死 → won 优先');
}
// 15. 最后一击 +5 岁；只有实际伤害计岁
{
  const g = Core.createGame(); const p = g.players[0];
  g.boss.hp = 3; setHand(p, ['firecracker']); p.energy = 3; drain(g);
  Core.playCard(g, 0);
  ok(g.phase === 'won' && g.lastHitBy === 0 && p.stats.lastHit === true, '凶气打到 0 → won、lastHitBy=0');
  ok(p.score === 3 + 5 && p.stats.damage === 3, '最后一击：3 伤 + 3 岁 + 5 岁 = 8', p.score);
  const ev = drain(g);
  ok(ev.some(e => e.type === 'bossDamage' && e.amount === 3) && ev.some(e => e.type === 'lastHit' && e.player === 0) && ev.some(e => e.type === 'win'), '超杀只记实际 3 点并出 lastHit/win 事件');
  ok(Core.playCard(g, 0) === false && Core.endTurn(g) === false, '已赢不能再操作');
  const g2 = Core.createGame({ players: 2 });
  g2.boss.hp = 1; g2.turn = 1; g2.players[0].score = 10; g2.players[1].score = 0;
  setHand(g2.players[1], ['firecracker']); g2.players[1].energy = 3;
  Core.playCard(g2, 0);
  ok(g2.phase === 'won' && g2.players[1].score === 6 && g2.players[0].score === 10 && g2.lastHitBy === 1, '双人 P2 最后一击：P2 +1+5 岁、P1 不变', g2.players[1].score + '/' + g2.players[0].score);
}
// 16. 牌库空洗弃牌、手牌上限 8
{
  const g = Core.createGame(); const p = g.players[0];
  p.drawPile = [];
  p.discard = ['firecracker', 'cake', 'fu'].map(card);
  p.hand = [];
  const n = Core.drawCards(g, p, 2);
  ok(n === 2 && p.hand.length === 2 && p.discard.length === 0 && p.drawPile.length === 1, '牌库空时洗弃牌继续抽（抽 2，剩 1）', [n, p.hand.length, p.discard.length, p.drawPile.length].join('/'));
  const n2 = Core.drawCards(g, p, 5);
  ok(n2 === 1 && p.hand.length === 3, '没牌可抽时停止（不崩）', n2);
  p.hand = ['firecracker', 'firecracker', 'firecracker', 'firecracker', 'firecracker', 'firecracker', 'firecracker'].map(card);
  p.drawPile = ['cake'].map(card);
  ok(Core.drawCards(g, p, 3) === 1 && p.hand.length === 8, '手牌上限 8', p.hand.length);
  ok(Core.drawCards(g, p, 1) === 0, '满 8 张不再抽', p.hand.length);
}
// 17. 绊脚：消耗在目标下回合开始（跨轮生效也测）
{
  const g = Core.createGame({ players: 2 }); const p0 = g.players[0], p1 = g.players[1];
  p0.energy = 3; setHand(p0, ['trip']);
  Core.playCard(g, 0, 1);
  ok(p1.energyPenalty === 1, 'P1 被绊 1');
  p0.hand = [];
  Core.endTurn(g); // → P1 回合
  ok(p1.energy === 2 && p1.energyPenalty === 0, 'P1 回合开始：力气 3-1=2，惩罚清零', [p1.energy, p1.energyPenalty].join('/'));
  p1.energy = 3; setHand(p1, ['trip']);
  Core.playCard(g, 0, 0);
  p1.hand = [];
  Core.endTurn(g); // 年兽 → P0 回合（第 2 轮）
  ok(p0.energy === 2 && p0.energyPenalty === 0, '跨轮的绊脚在 P0 下回合生效：力气 2', p0.energy);
}
// 18. 隐藏意图：200 种子覆盖 4 种真意图、候选永不相同
{
  const seen = {};
  let bad = 0;
  for (let s = 0; s < 200; s++) {
    const g = Core.createGame({ seed: 1000 + s, players: 1 });
    seen[g.boss.intent.type] = (seen[g.boss.intent.type] || 0) + 1;
    const t = g.boss.candidates.map(c => c.type);
    if (t[0] === t[1] || g.boss.revealed !== false || g.boss.intent !== g.boss.candidates[g.boss.realIndex]) bad++;
    for (const c of g.boss.candidates) {
      if ((c.type === 'swipe' || c.type === 'slam') && (c.target !== 0 || c.value <= 0)) bad++;
      if (c.type === 'roar' && (c.target !== -1 || c.value !== 3)) bad++;
      if (c.type === 'charge' && (c.target !== -1 || c.value !== 0)) bad++;
    }
  }
  ok(bad === 0, '200 种子候选结构/目标合法', 'bad=' + bad);
  ok(seen.swipe > 0 && seen.roar > 0 && seen.slam > 0 && seen.charge > 0, '真意图 4 种都出现过', JSON.stringify(seen));
}
// 19. 调试钩子
{
  const g = Core.createGame();
  Core.debugWin(g);
  ok(g.phase === 'won' && g.players[0].score === 0 && g.lastHitBy === -1, 'debugWin：不算岁、无最后一击', g.players[0].score);
  const g2 = Core.createGame({ players: 3 });
  Core.debugLose(g2);
  ok(g2.phase === 'lost' && g2.players.every(p => p.down), 'debugLose 全员倒地');
  const g3 = Core.createGame({ players: 2 });
  Core.forceIntent(g3, 'roar');
  ok(g3.boss.candidates.length === 2 && g3.boss.realIndex === 0 && g3.boss.revealed === false && g3.boss.intent.type === 'roar', 'forceIntent：候选 2 张、真的在第 0 位、未翻开');
}
// 20. 自动对局：简单策略能打赢第 1 年（单人与双人）
{
  function handIdxFor(g, pred) {
    const p = g.players[g.turn];
    for (let i = 0; i < p.hand.length; i++) if (pred(Core.CARDS[p.hand[i].id])) return i;
    return -1;
  }
  function dangerOf(g, q) {
    const b = g.boss;
    const cands = b.revealed ? [b.intent] : b.candidates;
    let d = 0;
    for (const it of cands) {
      if (it.type === 'roar') d = Math.max(d, it.value);
      else if ((it.type === 'swipe' || it.type === 'slam') && it.target === q.id) d = Math.max(d, it.value);
    }
    return d;
  }
  function botTurn(g) {
    let guard = 0;
    while (g.phase === 'playing' && guard++ < 30) {
      const p = g.players[g.turn];
      let i = handIdxFor(g, d => d.id === 'money');
      if (i >= 0) { Core.playCard(g, i); continue; }
      i = handIdxFor(g, d => d.id === 'mirror');
      if (i >= 0 && !g.boss.revealed) { Core.playCard(g, i); continue; }
      i = handIdxFor(g, d => d.id === 'gong');
      if (i >= 0) { Core.playCard(g, i); continue; }
      i = handIdxFor(g, d => d.id === 'sword');
      if (i >= 0 && !p.equip) { Core.playCard(g, i, p.id); continue; }
      i = handIdxFor(g, d => d.id === 'stall');
      if (i >= 0 && (!g.field || g.field.id !== 'stall') && p.energy >= 1) { Core.playCard(g, i, p.id); continue; }
      i = handIdxFor(g, d => d.id === 'borrow');
      if (i >= 0) { Core.playCard(g, i); continue; }
      const alive = g.players.filter(q => !q.down).sort((a, b) => (dangerOf(g, b) - b.shield) - (dangerOf(g, a) - a.shield));
      const most = alive[0];
      if (most && dangerOf(g, most) > most.shield) {
        i = handIdxFor(g, d => d.id === 'redpaper' || d.id === 'door' || d.id === 'laststand');
        if (i >= 0) {
          const need = dangerOf(g, most) - most.shield;
          const id = p.hand[i].id;
          if (id === 'laststand' && most.hp > 10) { /* 不划算时跳过 */ }
          else { Core.playCard(g, i, most.id); continue; }
        }
      }
      i = handIdxFor(g, d => d.id === 'rain' || d.id === 'double');
      if (i >= 0) { Core.playCard(g, i); continue; }
      i = handIdxFor(g, d => d.id === 'thunder');
      if (i >= 0) { Core.playCard(g, i); continue; }
      i = handIdxFor(g, d => d.id === 'openfire');
      if (i >= 0 && g.stats.turnAttacks === 0) { Core.playCard(g, i); continue; }
      i = handIdxFor(g, d => d.id === 'yearend' || d.id === 'exploit');
      if (i >= 0) { Core.playCard(g, i); continue; }
      i = handIdxFor(g, d => d.id === 'firecracker' || d.id === 'rocket' || d.id === 'kick');
      if (i >= 0) { Core.playCard(g, i); continue; }
      i = handIdxFor(g, d => d.id === 'insight' || d.id === 'readmind');
      if (i >= 0) { Core.playCard(g, i); continue; }
      const hurtP = alive.find(q => q.hp < q.maxHp);
      i = handIdxFor(g, d => d.id === 'cake' || d.id === 'spring' || d.id === 'charcoal');
      if (i >= 0 && hurtP) { Core.playCard(g, i, hurtP.id); continue; }
      i = handIdxFor(g, d => d.id === 'fu' || d.id === 'icing' || d.id === 'latecomer');
      if (i >= 0) { Core.playCard(g, i, p.id); continue; }
      i = handIdxFor(g, d => d.id === 'luckybag');
      if (i >= 0 && p.energy >= 1 && p.hand.length <= 7) {
        Core.playCard(g, i, p.id);
        if (p.discover && p.discover.length) {
          const k = p.discover.findIndex(id => Core.CARDS[id].cat === '攻' || Core.CARDS[id].cat === '具');
          Core.chooseDiscover(g, k >= 0 ? k : 0);
        }
        continue;
      }
      i = handIdxFor(g, d => d.id === 'sec_ward' || d.id === 'sec_charge' || d.id === 'sec_quiet' || d.id === 'trap_fire' || d.id === 'trap_snare' || d.id === 'trap_sub');
      if (i >= 0 && p.traps.length < 2) { Core.playCard(g, i, p.id); continue; }
      i = handIdxFor(g, d => d.id === 'lanternst' || d.id === 'shrine' || d.id === 'fair');
      if (i >= 0) { Core.playCard(g, i, p.id); continue; }
      i = handIdxFor(g, d => d.id === 'lamp' || d.id === 'lantern');
      if (i >= 0) { Core.playCard(g, i, p.id); continue; }
      break;
    }
    if (g.phase === 'playing') Core.endTurn(g);
  }
  function autoWin(level, players, seed) {
    const g = Core.createGame({ level, players, seed });
    let guard = 0;
    while (g.phase === 'playing' && guard++ < 200) botTurn(g);
    return g;
  }
  const r1 = autoWin(1, 1, 1000);
  ok(r1.phase === 'won' && r1.round <= 11, '自动对局：单人第 1 年能赢（≤11 轮）', 'phase=' + r1.phase + ' round=' + r1.round + ' hp=' + r1.players[0].hp + ' score=' + r1.players[0].score);
  const r2 = autoWin(1, 2, 1001);
  ok(r2.phase === 'won' && r2.round <= 12, '自动对局：双人第 1 年能赢', 'phase=' + r2.phase + ' round=' + r2.round);
  let wins = 0, lostDeadline = 0; const detail = [];
  const autoSeeds = 10;
  for (let s = 0; s < autoSeeds; s++) {
    const r = autoWin(1, 1, 1000 + s);
    if (r.phase === 'won') wins++;
    else if (r.events.some(e => e.type === 'lose' && e.reason === 'deadline')) lostDeadline++;
    detail.push((r.phase) + '/r' + r.round + '/hp' + r.players[0].hp + '/sc' + r.players[0].score);
  }
  ok(wins >= 6, '自动对局：单人第 1 年 10 个种子至少 6 胜（v6 牌库 32 张，500 种子 sim 实测 77%）', wins + '/' + autoSeeds + ', deadline 输 ' + lostDeadline + ', ' + detail.join(' '));
  const r5 = autoWin(5, 1, 1000);
  ok(r5.phase === 'won' || r5.phase === 'lost', '自动对局：第 5 年能正常跑到结算（不卡死）', 'phase=' + r5.phase + ' round=' + r5.round);
}

// 21. 自定义卡组（卡组仓库）：校验与使用
{
  ok(Core.MIN_DECK === 24 && Core.MAX_DECK === 42 && Core.MAX_COPIES === 2, '卡组规则：24–42 张、每种最多 2 张');
  ok(Core.validateDeck(Core.DECK_SOLO, 1).ok && Core.validateDeck(Core.DECK_MULTI, 2).ok, '默认卡组（单人 32 / 多人 42）合法');
  ok(Core.validateDeck(Core.DECK_SOLO, 2).ok && Core.validateDeck(Core.DECK_MULTI, 4).ok, '默认多人卡组在 2 人/4 人下也合法');
  ok(!Core.validateDeck(Core.DECK_SOLO.slice(0, 23), 1).ok, '23 张 → 不合格');
  { const d = Core.DECK_SOLO.concat(Core.DECK_SOLO.slice(0, 11)); ok(d.length === 43 && !Core.validateDeck(d, 1).ok, '43 张 → 不合格'); }
  { const d = Core.DECK_SOLO.concat(['firecracker', 'firecracker']); const v = Core.validateDeck(d, 1); ok(!v.ok && d.filter(x => x === 'firecracker').length === 3 && v.errors.some(e => e.includes('最多 2 张')), '同种 3 张 → 不合格'); }
  { const d = Core.DECK_SOLO.concat(['trip']); const v = Core.validateDeck(d, 1); ok(!v.ok && v.errors.some(e => e.includes('单人不能带对手牌')), '单人带绊脚 → 不合格'); }
  { const v = Core.validateDeck(Core.DECK_SOLO.concat(['negate']), 1); ok(!v.ok && v.errors.some(e => e.includes('单人不能带对手牌')), '单人带无懈 → 不合格'); }
  ok(Core.validateDeck(Core.DECK_SOLO.concat(['negate', 'reflect']), 2).ok, '多人带无懈/回敬 → 合法');
  ok(Core.soloBlocked('negate') && Core.soloBlocked('reflect') && Core.soloBlocked('trip') && !Core.soloBlocked('sec_ward'), 'soloBlocked：反制牌和对手牌单人禁用、盖牌不禁');
  ok(Core.validateDeck(Core.DECK_SOLO.concat(['trip']), 2).ok, '多人带绊脚 → 合法');
  ok(Core.validateDeck(Core.DECK_SOLO.concat(['nope']), 1).errors.some(e => e.includes('未知卡牌')), '未知牌 → 不合格');
  ok(!Core.validateDeck('x', 1).ok, '非数组 → 不合格');
  const custom = Core.DECK_SOLO.slice(0, 24);
  const g = Core.createGame({ deck: custom, seed: 5 });
  const m = deckCounts(g, g.players[0]); const total = Object.keys(m).reduce((s, k) => s + m[k], 0);
  ok(total === 24 && g.players[0].hand.length + g.players[0].drawPile.length === 24, '自定义 24 张卡组：牌堆总 24、开局手牌 3', total);
  const probe = ['firecracker', 'double', 'rocket', 'kick', 'thunder', 'rain', 'borrow', 'redpaper', 'cake', 'door', 'spring', 'money'];
  const custom2 = probe.concat(probe);
  ok(Core.validateDeck(custom2, 1).ok, '12 种各 2 张 = 24 张 → 合法');
  const g2 = Core.createGame({ deck: custom2, seed: 7 });
  const m2 = deckCounts(g2, g2.players[0]);
  ok(m2.firecracker === 2 && m2.double === 2 && m2.money === 2 && !m2.mirror && !m2.fu, '自定义卡组成分生效（12 种×2，无照妖镜/福字）', JSON.stringify({ a: m2.firecracker, b: m2.double, c: m2.money }));
  const g3 = Core.createGame({ deck: custom2, players: 2, seed: 7 });
  const m3 = deckCounts(g3, g3.players[0]);
  ok(m3.firecracker === 2 && g3.players[1].drawPile.length === 24, '双人自定义卡组每人一副 24 张', g3.players[1].drawPile.length);
  let threw = false;
  try { Core.createGame({ deck: Core.DECK_SOLO.slice(0, 5) }); } catch (e) { threw = /卡组不合格/.test(e.message); }
  ok(threw, '非法卡组（太少）→ 抛错');
  let threw2 = false;
  try { Core.createGame({ deck: Core.DECK_SOLO.concat(['steal']) }); } catch (e) { threw2 = /卡组不合格/.test(e.message); }
  ok(threw2, '单人带对手牌 → createGame 抛错');
  const g4 = Core.createGame({ level: 1, players: 1, seed: 3 });
  const m4 = deckCounts(g4, g4.players[0]);
  ok(m4.firecracker === 1 && Object.keys(m4).reduce((s, k) => s + m4[k], 0) === 32, '不传 deck 时仍用默认单人 32 张');
  const a = Core.createGame({ deck: custom2, seed: 11 });
  const b = Core.createGame({ deck: custom2, seed: 11 });
  ok(JSON.stringify(ids(a.players[0])) === JSON.stringify(ids(b.players[0])), '自定义卡组同 seed 同手牌');
}

// 22. 年兽形态（v5）：每 3 年一换、5 形态循环、铁甲/贪吃/双头/短更
{
  // 形态表与映射
  ok(Core.FORMS.length === 5 && new Set(Core.FORMS.map(f => f.id)).size === 5, '5 种形态、id 不重复', Core.FORMS.map(f => f.id).join(','));
  ok(Core.FORMS.every(f => f.id && f.name && f.desc), '每种形态都有 id/name/desc');
  const seq = [];
  for (let l = 1; l <= 30; l += 3) seq.push(Core.formFor(l).id);
  ok(seq.join(',') === 'plain,armor,glutton,twin,short,plain,armor,glutton,twin,short', '每 3 年一换、5 形态循环（1/4/7/10/13/16/19/22/25/28 年）', seq.join(','));
  ok(Core.formFor(1).id === 'plain' && Core.formFor(4).id === 'armor' && Core.formFor(7).id === 'glutton' && Core.formFor(10).id === 'twin' && Core.formFor(13).id === 'short' && Core.formFor(16).id === 'plain', '第 1/4/7/10/13/16 年形态正确');
  ok(Core.formFor(4).name === '铁甲年' && Core.formFor(7).name === '贪吃年' && Core.formFor(10).name === '双头年' && Core.formFor(13).name === '短更年', '形态名：铁甲/贪吃/双头/短更');
  ok(Core.levelParams(4, 1).form === 'armor' && Core.levelParams(7, 1).form === 'glutton' && Core.levelParams(10, 1).form === 'twin' && Core.levelParams(13, 1).form === 'short' && Core.levelParams(1, 1).form === 'plain', 'levelParams 带 form 字段');
  ok(Core.levelParams(4, 1).formName === '铁甲年' && typeof Core.levelParams(4, 1).formDesc === 'string' && Core.levelParams(4, 1).formDesc.length > 0, 'levelParams 带 formName/formDesc');
  ok(Core.levelParams(1, 1).deadline === 11 && Core.levelParams(13, 1).deadline === 12 && Core.levelParams(13, 2).deadline === 13 && Core.levelParams(15, 1).deadline === 13 && Core.levelParams(16, 1).deadline === 26, '短更年倒计时减半（13 年单 12 / 双 13、15 年 13；16 年回 26）', [Core.levelParams(13, 1).deadline, Core.levelParams(13, 2).deadline, Core.levelParams(15, 1).deadline, Core.levelParams(16, 1).deadline].join('/'));
  ok(Core.levelParams(28, 1).deadline === 19 && Core.levelParams(30, 4).deadline === 23, '高年短更：28 年单 19 / 30 年 4 人 23');
  ok(Core.levelParams(4, 1).bossHp === 34 && Core.levelParams(4, 1).swipe === 6 && Core.levelParams(7, 1).bossHp === 65 && Core.levelParams(10, 1).bossHp === 62 && Core.levelParams(4, 2).bossHp === 51 && Core.levelParams(7, 2).bossHp === 97 && Core.levelParams(10, 2).bossHp === 81, '形态补偿（sim 实测）：4 年 34/51、7 年 65/97、10 年 62/81，攻击数值不变 swipe=6');
  const gf = Core.createGame({ level: 4, players: 1 });
  ok(gf.form === 'armor' && gf.boss.bothReal === false, 'createGame：第 4 年 form=armor、bothReal=false');
  ok(Core.createGame({ level: 10, players: 1 }).boss.bothReal === true, 'createGame：第 10 年 bothReal=true');
  ok(Core.createGame({ level: 13, players: 1 }).deadline === 12, 'createGame：第 13 年倒计时 12');
  ok(Core.createGame({ level: 1, players: 1 }).form === 'plain', 'createGame：第 1 年平年');

  // 铁甲年：每次最多受 4 伤（攻击/加成/条件/陷阱都受上限）
  {
    const g = Core.createGame({ level: 4, players: 1, seed: 1 });
    const p = g.players[0];
    p.energy = 10;
    setHand(p, ['double', 'rain', 'firecracker', 'double', 'gong', 'firecracker']);
    drain(g);
    p.schoolUsed = {}; Core.playCard(g, 0);               // 双响 9 → 4（每次出牌前清 schoolUsed：本段只测铁甲上限，不叠流派联动词）
    ok(g.boss.hp === 30, '铁甲：双响 9 → 只受 4（34→30）', g.boss.hp);
    p.schoolUsed = {}; Core.playCard(g, 0);               // 爆竹雨 12 → 4
    ok(g.boss.hp === 26, '铁甲：爆竹雨 12 → 只受 4（30→26）', g.boss.hp);
    p.schoolUsed = {}; Core.playCard(g, 0);               // 鞭炮 4 → 4
    ok(g.boss.hp === 22, '铁甲：鞭炮 4 照常 4（26→22）', g.boss.hp);
    p.schoolUsed = {}; Core.playCard(g, 0);               // 双响 9 → 4
    p.schoolUsed = {}; Core.playCard(g, 0);               // 铜锣：本回合攻击 +2
    ok(p.atkBonus === 2 && g.boss.hp === 18, '铁甲：铜锣后攻击 +2', p.atkBonus + '/' + g.boss.hp);
    p.schoolUsed = {}; Core.playCard(g, 0);               // 鞭炮 4+2=6 → 4
    ok(g.boss.hp === 14, '铁甲：加成的 6 也封顶 4（18→14）', g.boss.hp);
    ok(p.score === 20 && p.stats.damage === 20 && g.stats.damageDealt === 20, '铁甲：岁/伤害统计按实际 4×5=20', p.score + '/' + g.stats.damageDealt);
    const evs = drain(g);
    const armors = evs.filter(e => e.type === 'armor');
    ok(armors.length === 4 && armors.some(e => e.want === 9 && e.cap === 4) && armors.some(e => e.want === 12) && armors.some(e => e.want === 6), '铁甲：armor 事件 4 次（9/12/9/6 都被封 4）', armors.map(e => e.want).join(','));
  }
  {
    const g = Core.createGame({ level: 4, players: 1, seed: 2 });
    const p = g.players[0];
    p.traps = [card('trap_fire')];
    Core.forceIntent(g, 'swipe', 0);
    setHand(p, []); p.energy = 0;
    drain(g);
    const before = g.boss.hp;
    Core.endTurn(g);
    const evs = drain(g);
    ok(g.boss.hp === before - 4, '铁甲：爆竹陷 5 伤也封顶 4', before + '→' + g.boss.hp);
    ok(evs.some(e => e.type === 'armor' && e.want === 5) && evs.some(e => e.type === 'bossDamage' && e.amount === 4 && e.src === 'trap_fire'), '铁甲：陷阱触发 armor(5→4) + bossDamage 4');
    ok(evs.some(e => e.type === 'armor' && e.src === 'trap_fire'), '铁甲：armor 事件带 src');
  }
  {
    const gw = Core.createGame({ level: 4, players: 1 });
    Core.debugWin(gw);
    ok(gw.phase === 'won', '铁甲年 debugWin 能直接判胜（绕过上限）', gw.phase);
  }

  // 贪吃年：每轮结束偷岁数最高者 2 岁 + 回复等量凶气（封顶）
  {
    const g = Core.createGame({ level: 7, players: 2, seed: 3 });
    g.boss.hp = g.boss.maxHp - 10;
    g.players[0].score = 10; g.players[1].score = 4;
    g.players.forEach(q => { setHand(q, []); q.energy = 0; });
    Core.forceIntent(g, 'charge');
    drain(g);
    Core.endTurn(g);
    ok(g.round === 1 && g.turn === 1, '贪吃：P1 结束只轮到 P2，还没偷', g.round + '/' + g.turn);
    Core.endTurn(g);
    const evs = drain(g);
    const gl = evs.find(e => e.type === 'glutton');
    ok(!!gl && gl.player === 0 && gl.stole === 2 && gl.healed === 2 && gl.hp === 89, '贪吃：偷岁数最高 P1 的 2 岁、回 2 凶气（87→89）', JSON.stringify(gl));
    ok(g.players[0].score === 8 && g.players[1].score === 4 && g.boss.hp === 89, '贪吃：P1 10→8、P2 不动、凶气 87→89', [g.players[0].score, g.players[1].score, g.boss.hp].join('/'));
    ok(g.round === 2, '贪吃：偷完进第 2 轮', g.round);
  }
  {
    const g = Core.createGame({ level: 7, players: 2, seed: 4 });
    g.boss.hp = g.boss.maxHp - 1;
    g.players[0].score = 5; g.players[1].score = 5;
    g.players.forEach(q => { setHand(q, []); q.energy = 0; });
    Core.forceIntent(g, 'charge'); drain(g);
    Core.endTurn(g); Core.endTurn(g);
    const gl = drain(g).find(e => e.type === 'glutton');
    ok(!!gl && gl.player === 0 && gl.stole === 2 && gl.healed === 1 && g.boss.hp === g.boss.maxHp, '贪吃：并列时偷先手 P1；凶气回 1 封顶', JSON.stringify(gl));
    ok(g.players[0].score === 3 && g.players[1].score === 5, '贪吃：并列只偷被选中的那个', g.players[0].score + '/' + g.players[1].score);
  }
  {
    const g = Core.createGame({ level: 7, players: 1, seed: 5 });
    g.boss.hp = g.boss.maxHp - 10;
    g.players[0].score = 1;
    setHand(g.players[0], []); g.players[0].energy = 0;
    Core.forceIntent(g, 'charge'); drain(g);
    Core.endTurn(g);
    const gl = drain(g).find(e => e.type === 'glutton');
    ok(!!gl && gl.stole === 1 && gl.healed === 1 && g.players[0].score === 0, '贪吃：只有 1 岁就偷 1 岁、回 1', JSON.stringify(gl));
  }
  {
    const g = Core.createGame({ level: 7, players: 1, seed: 6 });
    g.boss.hp = g.boss.maxHp - 10;
    g.players[0].score = 0;
    setHand(g.players[0], []); g.players[0].energy = 0;
    Core.forceIntent(g, 'charge'); drain(g);
    Core.endTurn(g);
    const evs = drain(g);
    ok(!evs.some(e => e.type === 'glutton') && g.boss.hp === g.boss.maxHp - 10, '贪吃：没岁可偷就不触发、不回血', g.boss.hp);
  }

  // 双头年：两个候选都生效，真意图全效 + 另一个半效（向下取整）
  {
    const g = Core.createGame({ level: 10, players: 2, seed: 5 });
    ok(g.form === 'twin' && g.boss.bothReal === true, '双头：form=twin、bothReal=true');
    g.boss.candidates = [{ type: 'swipe', value: 5, target: 0 }, { type: 'roar', value: 4, target: -1 }];
    g.boss.realIndex = 0; g.boss.intent = g.boss.candidates[0]; g.boss.revealed = false;
    g.players.forEach(q => { setHand(q, []); q.energy = 0; q.hp = 30; q.shield = 0; });
    drain(g);
    Core.endTurn(g); Core.endTurn(g);
    const evs = drain(g);
    const turns = evs.filter(e => e.type === 'bossTurn');
    const main = turns.find(e => !e.sub), sub = turns.find(e => e.sub);
    ok(!!main && main.intent === 'swipe' && main.value === 5, '双头：主意图拍击 5（全效）', JSON.stringify(main));
    ok(!!sub && sub.intent === 'roar' && sub.value === 2, '双头：副意图怒吼 4 → 半效 2', JSON.stringify(sub));
    ok(g.players[0].hp === 23 && g.players[1].hp === 28, '双头：P1 受拍 5＋吼半 2＝7（23）、P2 受吼半 2（28）', g.players[0].hp + '/' + g.players[1].hp);
    ok(g.round === 2, '双头：结算后进第 2 轮', g.round);
  }
  {
    // 双头 + 引祸：主意图与副意图（单体的）都改打指定对手
    const g = Core.createGame({ level: 10, players: 2, seed: 6 });
    g.boss.candidates = [{ type: 'swipe', value: 5, target: 0 }, { type: 'roar', value: 4, target: -1 }];
    g.boss.realIndex = 0; g.boss.intent = g.boss.candidates[0];
    const p = g.players[0];
    setHand(p, ['divert']); p.energy = 2;
    drain(g);
    Core.playCard(g, 0, 1);
    const evs0 = drain(g);
    ok(g.boss.candidates[0].target === 1 && g.boss.revealed === true, '双头+引祸：主意图拍击改打 P2、翻开意图', g.boss.candidates[0].target);
    ok(evs0.some(e => e.type === 'divert' && e.intent === 'swipe' && e.to === 1), '双头+引祸：divert 事件（主意图）');
    g.players.forEach(q => { setHand(q, []); q.energy = 0; q.hp = 30; q.shield = 0; });
    Core.endTurn(g); Core.endTurn(g);
    ok(g.players[0].hp === 28 && g.players[1].hp === 23, '双头+引祸：拍击 5 + 怒吼半效 2（全场）→ P1 28/P2 23（30→23）', g.players[0].hp + '/' + g.players[1].hp);
  }
  {
    const g = Core.createGame({ level: 10, players: 2, seed: 7 });
    g.boss.candidates = [{ type: 'roar', value: 4, target: -1 }, { type: 'swipe', value: 5, target: 0 }];
    g.boss.realIndex = 0; g.boss.intent = g.boss.candidates[0];
    const p = g.players[0];
    setHand(p, ['divert']); p.energy = 2;
    drain(g);
    Core.playCard(g, 0, 1);
    const evs0 = drain(g);
    ok(g.boss.candidates[1].target === 1, '双头+引祸：副意图（单体）也改打 P2', g.boss.candidates[1].target);
    ok(evs0.some(e => e.type === 'divert' && e.sub === true && e.intent === 'swipe'), '双头+引祸：divert 事件带 sub');
    g.players.forEach(q => { setHand(q, []); q.energy = 0; q.hp = 30; q.shield = 0; });
    Core.endTurn(g); Core.endTurn(g);
    ok(g.players[0].hp === 26 && g.players[1].hp === 24, '双头+引祸：主怒吼 4 打全场（各 4）＋副拍击 5 半效 2 打 P2（P1 26/P2 24）', g.players[0].hp + '/' + g.players[1].hp);
  }
  {
    // 雷公炮：双头年副意图是蓄力时也算「蓄力」+4
    const g = Core.createGame({ level: 10, players: 1, seed: 9 });
    g.boss.candidates = [{ type: 'swipe', value: 5, target: 0 }, { type: 'charge', value: 0, target: -1 }];
    g.boss.realIndex = 0; g.boss.intent = g.boss.candidates[0];
    const p = g.players[0];
    setHand(p, ['thunder']); p.energy = 2;
    drain(g);
    const before = g.boss.hp;
    Core.playCard(g, 0);
    ok(before - g.boss.hp === 11, '双头+雷公炮：副意图蓄力 → 7+4=11 伤', before - g.boss.hp);
  }
  {
    // 料事如神：双头年只要任一意图是单体重击，条件就不成立
    const g = Core.createGame({ level: 10, players: 1, seed: 10 });
    g.boss.candidates = [{ type: 'swipe', value: 5, target: 0 }, { type: 'roar', value: 4, target: -1 }];
    g.boss.realIndex = 0; g.boss.intent = g.boss.candidates[0];
    const p = g.players[0];
    setHand(p, ['readmind']); p.energy = 1;
    drain(g);
    Core.playCard(g, 0);
    ok(p.shield === 5 && p.score === 0, '双头+料事如神：有单体重击 → 条件不成立 +5 盾', p.shield);
    const g2 = Core.createGame({ level: 10, players: 1, seed: 11 });
    g2.boss.candidates = [{ type: 'charge', value: 0, target: -1 }, { type: 'roar', value: 4, target: -1 }];
    g2.boss.realIndex = 0; g2.boss.intent = g2.boss.candidates[0];
    const p2 = g2.players[0];
    setHand(p2, ['readmind']); p2.energy = 1;
    drain(g2);
    const before = g2.boss.hp;
    Core.playCard(g2, 0);
    ok(before - g2.boss.hp === 5 && p2.shield === 0, '双头+料事如神：两意图都非单体 → 成立 5 伤', before - g2.boss.hp);
  }
  {
    const g = Core.createGame({ level: 10, players: 1 });
    Core.forceIntent(g, 'swipe', 0);
    ok(g.boss.bothReal === true && g.boss.candidates[1].type === 'charge', '双头 forceIntent：bothReal 仍为 true');
  }

  // 短更年：倒计时 −2；到点照样输
  {
    const g = Core.createGame({ level: 13, players: 1, seed: 12 });
    ok(g.deadline === 12, '短更：第 13 年单人倒计时 12（23 减半向上取整）', g.deadline);
    let turns = 0;
    while (g.phase === 'playing' && turns < 25) {
      Core.forceIntent(g, 'charge');
      Core.endTurn(g);
      turns++;
    }
    ok(turns === 12 && g.phase === 'lost' && g.round === 12, '短更：第 12 轮结束年兽进村（12 次结束回合就输）', turns + '/' + g.phase + '/' + g.round);
    ok(g.events.some(e => e.type === 'lose' && e.reason === 'deadline'), '短更：lose 事件 reason=deadline');
  }
}

// 23. C 案（v6）：盖牌 3 张、反制 2 张、发现三选一、意图提示
{
  ok(Core.intentHint({ type: 'charge' }).includes('雷公炮') && Core.intentHint({ type: 'roar' }).includes('静音符') && Core.intentHint({ type: 'swipe' }).includes('守岁符') && Core.intentHint({ type: 'slam' }).includes('单体'), 'intentHint：蓄力/怒吼/单体重击各有条件提示');

  // 守岁符：盖牌后年兽拍击 5 → 减半向上取整 3
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 21 });
    Core.forceIntent(g, 'swipe', 0);
    const p = g.players[0];
    setHand(p, ['sec_ward']); p.energy = 3;
    drain(g);
    ok(Core.playCard(g, 0, p.id) && p.traps.length === 1 && p.traps[0].id === 'sec_ward', '守岁符：盖进盖牌区（traps）');
    ok(g.stats.trapSets === 1 && evFind(g, 'trapSet'), '守岁符：trapSet 事件');
    Core.endTurn(g);
    ok(p.hp === 37 && p.traps.length === 0, '守岁符：拍击 5 减半向上取整 3 → 灯火 37', p.hp);
    const tt = evFind(g, 'trapTrigger');
    ok(tt && tt.trap === 'sec_ward' && tt.before === 5 && tt.after === 3, '守岁符：trapTrigger 记录 before 5 / after 3', JSON.stringify(tt));
  }
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 22 });
    Core.forceIntent(g, 'roar');
    const p = g.players[0];
    setHand(p, ['sec_ward']); p.energy = 3;
    Core.playCard(g, 0, p.id);
    Core.endTurn(g);
    ok(p.hp === 38, '守岁符：怒吼 3 减半向上取整 2 → 灯火 38', p.hp);
  }
  // 截胡炮：真蓄力 → 8 伤；不蓄力不触发继续盖着
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 23 });
    Core.forceIntent(g, 'charge');
    const p = g.players[0];
    const hp0 = g.boss.hp;
    setHand(p, ['sec_charge']); p.energy = 3;
    Core.playCard(g, 0, p.id);
    Core.endTurn(g);
    ok(g.boss.hp === hp0 - 8 && p.traps.length === 0, '截胡炮：蓄力结算 → 年兽 −8（40→32）', g.boss.hp);
  }
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 24 });
    Core.forceIntent(g, 'swipe', 0);
    const p = g.players[0];
    const hp0 = g.boss.hp;
    setHand(p, ['sec_charge']); p.energy = 3;
    Core.playCard(g, 0, p.id);
    Core.endTurn(g);
    ok(g.boss.hp === hp0 && p.traps.length === 1 && p.traps[0].id === 'sec_charge', '截胡炮：不蓄力 → 不触发，继续盖着', g.boss.hp + '/' + p.traps.length);
  }
  // 静音符：怒吼被挡且全员免伤（2 人）
  {
    const g = Core.createGame({ level: 1, players: 2, seed: 25 });
    Core.forceIntent(g, 'roar');
    const p = g.players[0];
    const hp1 = g.players[1].hp;
    setHand(p, ['sec_quiet']); p.energy = 3;
    Core.playCard(g, 0, p.id);
    Core.endTurn(g);
    p.hand = [];
    Core.endTurn(g);
    ok(g.players[0].hp === 30 && g.players[1].hp === hp1 && p.traps.length === 0, '静音符：怒吼被挡，全员不掉血', g.players[0].hp + '/' + g.players[1].hp);
    ok(g.events.some(e => e.type === 'trapTrigger' && e.trap === 'sec_quiet'), '静音符：trapTrigger 事件');
  }

  // 反制牌：无懈取消窃岁；回敬取消并反偷 1 岁
  {
    const g = Core.createGame({ level: 1, players: 2, seed: 26 });
    const p0 = g.players[0], p1 = g.players[1];
    p0.score = 3; p1.score = 2;
    setHand(p0, ['steal']); p0.energy = 3;
    setHand(p1, ['negate']);
    const r = Core.playCard(g, 0, 1);
    ok(r && p0.score === 3 && p1.score === 2 && !p1.hand.some(c => c.id === 'negate') && p1.discard.some(c => c.id === 'negate'), '无懈：对手窃岁被取消、无懈进弃牌堆', p0.score + '/' + p1.score);
    ok(g.events.some(e => e.type === 'counter' && e.player === 1 && e.card === 'negate' && e.by === 0), '无懈：counter 事件');
  }
  {
    const g = Core.createGame({ level: 1, players: 2, seed: 27 });
    const p0 = g.players[0], p1 = g.players[1];
    p0.score = 3; p1.score = 2;
    setHand(p0, ['trip']); p0.energy = 3;
    setHand(p1, ['reflect']);
    Core.playCard(g, 0, 1);
    ok(p0.energyPenalty === 0 && p0.score === 2 && p1.score === 3, '回敬：绊脚被取消，反偷攻击者 1 岁（3/2 → 2/3）', p0.score + '/' + p1.score + ' pen=' + p0.energyPenalty);
    ok(g.events.some(e => e.type === 'counterSteal' && e.from === 1 && e.to === 0 && e.amount === 1), '回敬：counterSteal 事件');
  }
  {
    // 空城计优先于手牌反制
    const g = Core.createGame({ level: 1, players: 2, seed: 28 });
    const p0 = g.players[0], p1 = g.players[1];
    p0.score = 3; p1.score = 2;
    setHand(p0, ['steal']); p0.energy = 3;
    setHand(p1, ['negate']);
    p1.traps.push({ id: 'trap_city', uid: 999 });
    Core.playCard(g, 0, 1);
    ok(p1.score === 4 && p1.hand.some(c => c.id === 'negate') && p1.traps.length === 0, '空城计先触发：+2 岁，手牌无懈不动', p1.score + '/' + p1.hand.length);
  }

  // 开福袋：三选一
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 29 });
    const p = g.players[0];
    setHand(p, ['luckybag']); p.energy = 3;
    drain(g);
    const before = p.hand.length;
    ok(Core.playCard(g, 0, p.id), '开福袋：能打出');
    ok(Array.isArray(p.discover) && p.discover.length === 3 && new Set(p.discover).size === 3, '开福袋：生成 3 张不同候选', JSON.stringify(p.discover));
    ok(p.hand.length === before - 1 && g.stats.discoveries === 1 && evFind(g, 'discover'), '开福袋：进弃牌堆、discoveries+1、discover 事件');
    ok(p.discover.every(id => id !== 'luckybag' && id !== 'negate' && id !== 'reflect' && id !== 'trip'), '开福袋：单人池不含福袋本身/反制/对手牌', p.discover.join(','));
    const pickId = p.discover[1];
    ok(Core.chooseDiscover(g, 1) && p.discover === null && p.hand[p.hand.length - 1].id === pickId, 'chooseDiscover(1)：选中的牌进手牌、discover 清空', pickId);
    ok(g.events.some(e => e.type === 'discoverPick' && e.id === pickId), 'discoverPick 事件');
    ok(Core.chooseDiscover(g, 0) === false, '没有待选 discover 时 chooseDiscover 返回 false');
  }
  {
    // 不选直接结束回合 → 自动选第一张
    const g = Core.createGame({ level: 1, players: 1, seed: 30 });
    Core.forceIntent(g, 'charge');
    const p = g.players[0];
    setHand(p, ['luckybag']); p.energy = 3;
    Core.playCard(g, 0, p.id);
    const pick = p.discover[0];
    Core.endTurn(g);
    ok(p.discover === null && p.discard.some(c => c.id === pick), '发现未选就结束回合：自动选第 1 张并进弃牌堆', pick);
  }
}

// 24. B 案（v7）：流派归属、联动词（同流派第 2 张起）、每回合重置、按流派推荐卡组
{
  ok(Core.SCHOOLS.length === 4 && Core.SCHOOLS.map(s => s.tag).join('') === '爆守机岁', '4 流派：爆/守/机/岁', Core.SCHOOLS.map(s => s.tag).join(','));
  ok(Core.SCHOOLS.map(s => s.tag + s.name).join(' ') === '爆爆竹 守守岁 机机关 岁岁时', '流派名：爆竹/守岁/机关/岁时');
  const allIds = Object.keys(Core.CARDS);
  ok(allIds.length === 44 && allIds.every(id => !!Core.CARDS[id].school), '44 张牌都有流派归属');
  const cnt = {};
  for (const id of allIds) { const s = Core.CARDS[id].school; cnt[s] = (cnt[s] || 0) + 1; }
  ok(cnt.bao === 14 && cnt.shou === 8 && cnt.ji === 14 && cnt.sui === 8, '流派张数：爆 14 / 守 8 / 机 14 / 岁 8', JSON.stringify(cnt));
  ok(Core.schoolTag('bao') === '爆' && Core.schoolName('bao') === '爆竹' && Core.schoolTag('sui') === '岁' && Core.schoolName('sui') === '岁时', 'schoolTag / schoolName');
  ok(Object.keys(Core.SCHOOL_CORE).every(s => Core.SCHOOL_CORE[s].length === 2 && Core.SCHOOL_CORE[s].every(id => Core.CARDS[id].school === s && !!Core.CARDS[id].link)), '核心牌：每流派 2 张、属于本流派且都有联动词');
  ok(Core.linkText(Core.CARDS.double) === '伤害 +1' && Core.linkText(Core.CARDS.door) === '护盾 +1' && Core.linkText(Core.CARDS.fu) === '抽 1 张' && Core.linkText(Core.CARDS.mirror) === '力气 +1' && Core.linkText(Core.CARDS.steal) === '岁 +1' && Core.linkText(Core.CARDS.borrow) === '攻击牌 +1', 'linkText：伤害/护盾/抽牌/力气/岁/攻击');
  ok(Core.linkText(Core.CARDS.trap_fire) === '' && Core.CARDS.trap_fire.link === undefined && Core.CARDS.sword.link === undefined && Core.CARDS.negate.link === undefined, '陷阱/装备/反制牌没有联动词');
  ok(Core.linkText(Core.CARDS.lanternst) === '' && Core.linkText(Core.CARDS.stall) === '', '场地牌没有联动词');

  // 第 1 张不触发、第 2 张同流派触发
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 31 }); Core.forceIntent(g, 'swipe', 0);
    const p = g.players[0]; p.energy = 5;
    setHand(p, ['kick', 'kick']); drain(g);
    Core.playCard(g, 0);
    ok(g.boss.hp === 38 && !g.events.some(e => e.type === 'link'), '联动词：第 1 张爆竹牌不触发', g.boss.hp);
    drain(g);
    Core.playCard(g, 0);
    ok(g.boss.hp === 35 && g.events.some(e => e.type === 'link' && e.id === 'kick' && e.school === 'bao'), '联动词：第 2 张爆竹牌触发（二踢脚 2+1=3）', g.boss.hp);
    const ev1 = drain(g);
    ok(ev1.find(e => e.type === 'play' && e.id === 'kick').linked === true && ev1.find(e => e.type === 'link').schoolName === '爆竹', 'play 事件带 linked、link 事件带 schoolName');
  }
  // 跨流派不触发
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 32 });
    const p = g.players[0]; p.energy = 5;
    setHand(p, ['kick', 'redpaper']); Core.playCard(g, 0); drain(g); Core.playCard(g, 0, p.id);
    ok(p.shield === 5 && !g.events.some(e => e.type === 'link'), '跨流派不触发联动词（爆→守）', p.shield);
  }
  // 联动词按玩家各记；换回合重置
  {
    const g = Core.createGame({ level: 1, players: 2, seed: 33 });
    Core.forceIntent(g, 'charge');
    const a = g.players[0], b = g.players[1];
    a.energy = 3; b.energy = 3;
    setHand(a, ['kick']); Core.playCard(g, 0);
    ok(a.schoolUsed && a.schoolUsed.bao === true, 'P1 出爆竹后 schoolUsed.bao=true');
    a.hand = []; drain(g); Core.endTurn(g);
    Core.forceIntent(g, 'charge');
    setHand(b, ['kick']); Core.playCard(g, 0);
    ok(!g.events.some(e => e.type === 'link'), '联动词按玩家各记：P2 本回合第 1 张爆竹不触发');
    b.hand = []; drain(g); Core.endTurn(g);
    ok(a.schoolUsed && !a.schoolUsed.bao, '新回合：P1 schoolUsed 重置');
  }
  // 联动词数值：双响 / 门神 / 灯会 / 福字 / 照妖镜
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 34 }); Core.forceIntent(g, 'swipe', 0);
    const p = g.players[0]; p.energy = 6; setHand(p, ['kick', 'double']); Core.playCard(g, 0); Core.playCard(g, 0);
    ok(g.boss.hp === 40 - 2 - 10, '联动词：双响 9+1=10（前有爆竹）', g.boss.hp);
  }
  {
    const g = Core.createGame({ level: 1, players: 2, seed: 35 }); Core.forceIntent(g, 'charge');
    const a = g.players[0]; a.energy = 8; setHand(a, ['redpaper', 'door', 'lantern']);
    Core.playCard(g, 0, 0); Core.playCard(g, 0, 0);
    ok(a.shield === 5 + 8 + 1, '联动词：门神 8+1=9 盾（前有守岁牌）', a.shield);
    Core.playCard(g, 0, 0);
    ok(a.shield === 14 + 4 && g.players[1].shield === 4, '联动词：灯会 3+1=4 盾，全体 +4', a.shield + '/' + g.players[1].shield);
  }
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 36 });
    const p = g.players[0]; p.energy = 5; p.drawPile = ['firecracker', 'cake', 'fu', 'double'].map(card);
    setHand(p, ['money', 'fu']); drain(g);
    Core.playCard(g, 0); drain(g);
    Core.playCard(g, 0);
    ok(p.hand.length === 3 && p.drawPile.length === 1, '联动词：福字 2+1=3 抽（前有机关牌压岁钱）', p.hand.length + '/' + p.drawPile.length);
  }
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 37 });
    const p = g.players[0]; p.energy = 3; setHand(p, ['money', 'mirror']); Core.playCard(g, 0); drain(g); Core.playCard(g, 0);
    ok(g.boss.revealed === true && p.energy === 5, '联动词：照妖镜 0 费 + 联回 1 力（3→压岁钱 4→镜 5）', p.energy);
  }
  // 借火联动词不作用在本张伤害上；与下一张鞭炮联动词叠加
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 38 }); Core.forceIntent(g, 'swipe', 0);
    const p = g.players[0]; p.energy = 5; setHand(p, ['kick', 'borrow', 'firecracker']);
    Core.playCard(g, 0); drain(g); Core.playCard(g, 0);
    ok(g.boss.hp === 40 - 2 - 2 && p.atkBonus === 2, '联动词：借火（第 2 张爆）自身 2 伤、攻击加成 1+联1=2', g.boss.hp + '/' + p.atkBonus);
    drain(g); Core.playCard(g, 0);
    ok(g.boss.hp === 36 - (4 + 2 + 1), '联动词：借火联动词 + 鞭炮联动词叠加（4+2攻+1联=7）', g.boss.hp);
  }
  // 条件牌联动词：开门炮 2+联2；锦上添花 3+联1
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 39 }); const p = g.players[0]; p.energy = 3;
    setHand(p, ['openfire']); Core.playCard(g, 0);
    ok(g.boss.hp === 32, '联动词：开门炮第 1 张不触发（8 伤）', g.boss.hp);
    const g2 = Core.createGame({ level: 1, players: 1, seed: 40 }); const q = g2.players[0]; q.energy = 5;
    setHand(q, ['kick', 'openfire']); Core.playCard(g2, 0); drain(g2); Core.playCard(g2, 0);
    ok(g2.boss.hp === 40 - 2 - 3, '联动词：开门炮条件不成 2+联1=3 伤', g2.boss.hp);
  }
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 41 }); const p = g.players[0]; p.energy = 5;
    p.drawPile = ['firecracker', 'cake', 'fu', 'double', 'kick'].map(card);
    setHand(p, ['latecomer', 'icing']); drain(g);
    Core.playCard(g, 0);
    drain(g);
    Core.playCard(g, 0);
    ok(p.energy === 5 && p.hand.length === 4 && g.events.some(e => e.type === 'link' && e.id === 'icing'), '联动词：锦上添花（第 2 张岁）抽 3+联1=4', p.energy + '/' + p.hand.length);
  }
  // 岁流联动词：窃岁 +1 岁
  {
    const g = Core.createGame({ level: 1, players: 2, seed: 42 }); const a = g.players[0], b = g.players[1];
    a.energy = 5; b.score = 3; a.score = 0;
    setHand(a, ['trip', 'steal']); Core.playCard(g, 0, 1); drain(g); Core.playCard(g, 0, 1);
    ok(b.score === 1 && a.score === 3, '联动词：窃岁（第 2 张岁）偷 2 + 联 +1 = 3 岁', a.score + '/' + b.score);
  }
  // 推荐卡组：4 流派 × 1/2/3/4 人
  {
    let allOk = true; const bad = [];
    for (const s of Core.SCHOOLS) {
      for (const n of [1, 2, 3, 4]) {
        const d = Core.recommendDeck(s.id, n);
        const v = Core.validateDeck(d, n);
        const sc = d.filter(id => Core.CARDS[id].school === s.id).length;
        if (!v.ok || d.length !== 30 || sc < 4) { allOk = false; bad.push(s.id + '/' + n + ':' + d.length + ':' + sc + ':' + v.errors.join('|')); }
      }
    }
    ok(allOk, 'recommendDeck：4 流派 × 1–4 人 → 30 张合规且含本流派牌（单人岁流 4 张起）', bad.join(' ; '));
    ok(Core.recommendDeck('bao', 1).filter(id => id === 'double').length === 2 && Core.recommendDeck('sui', 1).every(id => !Core.soloBlocked(id)), 'recommendDeck：爆流带 2 张核心、单人岁流不带对手/反制牌');
    ok(Core.recommendDeck('shou', 2).filter(id => Core.CARDS[id].school === 'shou').length === 16 && Core.recommendDeck('ji', 2).filter(id => Core.CARDS[id].school === 'ji').length === 16, 'recommendDeck：守/机流多人都能凑 16 张本流派牌');
  }
}

// 25. 审查修复回归（2026-12-31）：爆竹陷同归于尽、单人空城计、年关炮文案、意图提示
{
  // P0-1 爆竹陷补刀年兽、同一击打死最后一名福娃 → 判胜，不再翻成 lost
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 101 });
    const p = g.players[0];
    g.boss.hp = 5; p.hp = 5; p.traps = [{ id: 'trap_fire', uid: 7001 }]; p.hand = [];
    Core.forceIntent(g, 'slam', 0);
    drain(g);
    Core.endTurn(g);
    ok(g.phase === 'won' && g.boss.hp === 0, 'P0-1 爆竹陷同归于尽：年兽死 + 最后一名福娃倒地 → phase 仍为 won', g.phase + '/' + g.boss.hp);
    ok(g.players[0].down === true && g.players[0].hp === 0, 'P0-1 同归于尽：福娃确实倒地（hp 0）', g.players[0].hp);
    ok(g.events.some(e => e.type === 'win') && !g.events.some(e => e.type === 'lose'), 'P0-1 同归于尽：有 win 事件、无 lose(down) 事件', g.events.map(e => e.type).join(','));
  }
  {
    // 多人仅剩最后 1 人存活时同样：优先判胜
    const g = Core.createGame({ level: 1, players: 2, seed: 102 });
    const a = g.players[0], b = g.players[1];
    a.down = true; a.hp = 0;
    g.turn = 1; b.hp = 5; b.traps = [{ id: 'trap_fire', uid: 7002 }]; b.hand = [];
    g.boss.hp = 5;
    Core.forceIntent(g, 'slam', 1);
    drain(g);
    Core.endTurn(g);
    ok(g.phase === 'won' && g.events.some(e => e.type === 'win') && !g.events.some(e => e.type === 'lose'), 'P0-1 多人最后一人：爆竹陷打死年兽同时自己倒地 → 判胜不判负', g.phase + '/' + g.events.map(e => e.type).join(','));
  }
  {
    // 对照：年兽没被打死时，最后一人倒地仍判负
    const g = Core.createGame({ level: 1, players: 1, seed: 103 });
    const p = g.players[0];
    g.boss.hp = 10; p.hp = 5; p.traps = [{ id: 'trap_fire', uid: 7003 }]; p.hand = [];
    Core.forceIntent(g, 'slam', 0);
    drain(g);
    Core.endTurn(g);
    ok(g.phase === 'lost' && g.boss.hp === 5 && g.events.some(e => e.type === 'lose' && e.reason === 'down'), 'P0-1 对照：年兽没死（10→5）、福娃倒地 → 照常判负', g.phase + '/' + g.boss.hp);
  }

  // P1-2 单人空城计：校验/推荐/福袋三处统一走 soloBlocked
  ok(Core.soloBlocked('trap_city') && !Core.soloBlocked('firecracker') && !Core.soloBlocked('trap_fire'), 'P1-2 单人禁用：空城计被 soloBlocked 拦住，普通牌不受影响');
  {
    const v = Core.validateDeck(Core.DECK_SOLO.concat(['trap_city']), 1);
    ok(!v.ok && v.errors.some(e => e.includes('空城计')), 'P1-2 单人带空城计 → 卡组不合格', v.errors.join('；'));
    ok(Core.validateDeck(Core.DECK_SOLO, 1).ok && Core.validateDeck(Core.DECK_MULTI, 2).ok, 'P1-2 默认牌库仍合法（单人无空城计、多人有空城计）');
    ok(Core.validateDeck(Core.DECK_SOLO.concat(['trap_city']), 2).ok, 'P1-2 多人带空城计 → 合法');
    let threw = false;
    try { Core.createGame({ deck: Core.DECK_SOLO.concat(['trap_city']), players: 1 }); } catch (e) { threw = /卡组不合格/.test(e.message); }
    ok(threw, 'P1-2 单人用带空城计的卡组开局 → createGame 拒绝');
    const rec = Core.recommendDeck('sui', 1);
    ok(rec.length === 30 && !rec.includes('trap_city') && !rec.includes('negate') && !rec.includes('trip') && Core.validateDeck(rec, 1).ok, 'P1-2 recommendDeck("sui",1)：30 张、不含空城计/反制/对手牌、校验通过', JSON.stringify(rec.filter(id => Core.CARDS[id].school === 'sui')));
    ok(Core.recommendDeck('sui', 2).includes('trap_city'), 'P1-2 多人岁流推荐仍含空城计');
  }
  {
    // 单人福袋池：300 个种子都不出现空城计/反制/对手牌，也不再抽到福袋本身
    const bad = []; const seen = new Set();
    for (let seed = 1; seed <= 300; seed++) {
      const g = Core.createGame({ level: 1, players: 1, seed });
      const p = g.players[0];
      p.hand = [card('luckybag')]; p.energy = 3; p.drawPile = []; p.discard = [];
      if (!Core.playCard(g, 0)) { bad.push('seed' + seed + ':play'); continue; }
      for (const id of p.discover || []) {
        seen.add(id);
        if (Core.soloBlocked(id) || id === 'luckybag') bad.push('seed' + seed + ':' + id);
      }
    }
    ok(bad.length === 0, 'P1-2 单人开福袋 300 种子：候选不含空城计/反制/对手牌/福袋本身', bad.slice(0, 5).join(',') || ('抽到 ' + seen.size + ' 种'));
    ok(seen.size >= 20, 'P1-2 单人福袋池本身正常（300 种子抽到多种牌）', seen.size);
  }

  // P1-4 年关炮：牌面文案与 bossLow（hp*2 <= maxHp）一致
  ok(Core.CARDS.yearend.desc.includes('凶气不超过一半'), 'P1-4 年关炮牌面文案写「凶气不超过一半」', Core.CARDS.yearend.desc);
  ok(!Object.keys(Core.CARDS).some(id => /不到一半/.test(Core.CARDS[id].desc || '')), 'P1-4 core.js 里没有残留「不到一半」的牌面文案');
  {
    const g = Core.createGame({ level: 1, players: 1, seed: 104 }); const p = g.players[0]; p.energy = 3;
    g.boss.hp = 20; setHand(p, ['yearend']); Core.playCard(g, 0);
    ok(g.boss.hp === 6, 'P1-4 年关炮恰好一半（20/40）→ 14 伤，与「不超过一半」一致', g.boss.hp);
  }

  // P2-14 intentHint：蓄力补「料事如神 +5」、单人不提示「引祸改目标」
  ok(Core.intentHint({ type: 'charge' }).includes('料事如神 +5') && Core.intentHint({ type: 'charge' }).includes('雷公炮 +4'), 'P2-14 intentHint：蓄力提示补上「料事如神 +5」', Core.intentHint({ type: 'charge' }));
  ok(Core.intentHint({ type: 'charge' }, 1).includes('料事如神 +5'), 'P2-14 intentHint：单人蓄力提示同样完整');
  ok(!Core.intentHint({ type: 'swipe' }, 1).includes('引祸') && Core.intentHint({ type: 'swipe' }, 1).includes('守岁符减半'), 'P2-14 intentHint：单人拍击不提示引祸、保留守岁符减半', Core.intentHint({ type: 'swipe' }, 1));
  ok(!Core.intentHint({ type: 'slam' }, 1).includes('引祸') && Core.intentHint({ type: 'slam' }, 1).includes('守岁符减半'), 'P2-14 intentHint：单人冲撞同样不提示引祸');
  ok(Core.intentHint({ type: 'swipe' }, 2).includes('引祸改目标') && Core.intentHint({ type: 'slam' }).includes('引祸改目标'), 'P2-14 intentHint：多人（或未传人数）单体重击仍提示引祸改目标');
}

console.log('\n' + pass + '/' + (pass + fail) + ' passed');
if (fail) { console.log('FAILED: ' + fails.join(' ; ')); process.exit(1); }
