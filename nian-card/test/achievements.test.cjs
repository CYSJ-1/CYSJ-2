// 年兽牌 v3 成就与星级单测（无浏览器）：node test/achievements.test.cjs
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'achievements.js'), 'utf8'), ctx);
const A = ctx.NianAchievements;

let pass = 0, fail = 0;
const fails = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS  ' + name + (extra !== undefined ? '  [' + extra + ']' : '')); }
  else { fail++; fails.push(name); console.log('FAIL  ' + name + (extra !== undefined ? '  [' + extra + ']' : '')); }
}
function baseMatch(over) {
  return Object.assign({
    won: false, level: 1, players: 1, hp: [30], maxHp: 30, hpLost: 0,
    firecrackers: 0, doubles: 0, maxTurnCards: 0, attackCards: 0, maxTurnAttacks: 0, blocked: 0,
    trapsTriggered: 0, fieldsPlayed: 0, equipsPlayed: 0, condPasses: 0,
    healedOther: 0, cardsPlayed: 0, damageDealt: 0,
  }, over || {});
}

// 1. 成就表
ok(A.LIST.length === 20, '成就共 20 条（含 v3 新 4 条：陷阱/场地/装备/条件）', A.LIST.length);
ok(new Set(A.LIST.map(a => a.id)).size === 20, '成就 id 不重复');
ok(A.LIST.every(a => a.name && a.desc && a.icon), '每条都有名称/描述/图标');
ok(A.LIST.some(a => a.id === 'coop' && a.name === '并肩守岁'), '有「并肩守岁」');
ok(A.LIST.some(a => a.id === 'healer' && a.name === '妙手回春'), '有「妙手回春」');
ok(A.LIST.some(a => a.id === 'practice' && a.name === '勤学苦练'), '有「勤学苦练」');
ok(A.LIST.some(a => a.id === 'crackers' && a.name === '鞭炮齐鸣'), '有「鞭炮齐鸣」');
ok(A.LIST.some(a => a.id === 'trap' && a.name === '陷阱大师'), '有「陷阱大师」');
ok(A.LIST.some(a => a.id === 'field' && a.name === '风水宝地'), '有「风水宝地」');
ok(A.LIST.some(a => a.id === 'equip' && a.name === '披挂上阵'), '有「披挂上阵」');
ok(A.LIST.some(a => a.id === 'cond' && a.name === '妙算'), '有「妙算」');
ok(A.LIST.some(a => a.id === 'suiwang' && a.name === '岁王'), '有「岁王」');
ok(A.LIST.some(a => a.id === 'lasthit' && a.name === '一锤定音'), '有「一锤定音」');
ok(A.LIST.some(a => a.id === 'thief' && a.name === '窃岁高手'), '有「窃岁高手」');
ok(A.LIST.some(a => a.id === 'gremlin' && a.name === '拆台王'), '有「拆台王」');

// 2. 星级
ok(A.starsFor(baseMatch({ won: false })) === 0, '输 → 0 星');
ok(A.starsFor(baseMatch({ won: true, hp: [1] })) === 1, '通关只剩 1 血 → 1★');
ok(A.starsFor(baseMatch({ won: true, hp: [14] })) === 1, '通关 14 血（不到一半）→ 1★');
ok(A.starsFor(baseMatch({ won: true, hp: [15] })) === 2, '通关 15 血（一半）→ 2★');
ok(A.starsFor(baseMatch({ won: true, hp: [30] })) === 3, '通关满血 → 3★');
ok(A.starsFor(baseMatch({ won: true, hp: [30], hpLost: 1 })) === 2, '掉过血又补满 → 只算 2★');
ok(A.starsFor(baseMatch({ won: true, players: 2, hp: [15, 30] })) === 2, '双人 [15,30] → 2★');
ok(A.starsFor(baseMatch({ won: true, players: 2, hp: [30, 30] })) === 3, '双人满血 → 3★');
ok(A.starsFor(baseMatch({ won: true, players: 2, hp: [14, 30] })) === 1, '双人有人不到一半 → 1★');
ok(A.starsFor(baseMatch({ won: true, players: 4, hp: [30, 30, 30, 30] })) === 3, '4 人满血 → 3★');

// 3. 单局成就
{
  const p = A.emptyProfile();
  const newly = A.applyMatch(baseMatch({ won: true, hp: [30], cardsPlayed: 5, damageDealt: 40 }), p);
  ok(newly.includes('first-win') && newly.includes('nohurt'), '首胜解锁「初战告捷」「无伤守岁」', newly.join(','));
  ok(!newly.includes('lv3') && !newly.includes('practice') && !newly.includes('coop'), '未达条件不解锁其他');
  ok(p.stats.totalGames === 1 && p.stats.totalWins === 1 && p.stats.bestLevel === 1, '统计：1 局 1 胜', JSON.stringify(p.stats));
  ok(p.stats.totalCards === 5 && p.stats.totalDamage === 40, '累计出牌/伤害', p.stats.totalCards + '/' + p.stats.totalDamage);
}
{
  const p = A.emptyProfile();
  const newly = A.applyMatch(baseMatch({
    won: true, level: 3, hp: [10], hpLost: 20, attackCards: 6, maxTurnAttacks: 3, maxTurnCards: 4,
    blocked: 15, trapsTriggered: 2, fieldsPlayed: 2, equipsPlayed: 2, condPasses: 2,
    healedOther: 3, cardsPlayed: 20, damageDealt: 80,
  }), p);
  const want = ['first-win', 'lv3', 'crackers', 'doubles', 'streak', 'shield', 'trap', 'field', 'equip', 'cond', 'healer'];
  ok(want.every(id => newly.includes(id)), '11 个条件成就同时解锁', newly.join(','));
  ok(!newly.includes('nohurt'), '掉过血不给无伤守岁');
  ok(!newly.includes('coop'), '单人不给并肩守岁');
}
// 3b. 新成就阈值边界
{
  const p = A.emptyProfile();
  const n = A.applyMatch(baseMatch({ won: false, attackCards: 5, maxTurnAttacks: 2, trapsTriggered: 1, fieldsPlayed: 1, equipsPlayed: 1, condPasses: 1 }), p);
  ok(!n.includes('crackers') && !n.includes('doubles') && !n.includes('trap') && !n.includes('field') && !n.includes('equip') && !n.includes('cond'), '差 1 点都不解锁这些成就', n.join(',') || '(空)');
  const n2 = A.applyMatch(baseMatch({ won: false, attackCards: 6, maxTurnAttacks: 3, trapsTriggered: 2, fieldsPlayed: 2, equipsPlayed: 2, condPasses: 2 }), p);
  ok(n2.includes('crackers') && n2.includes('doubles') && n2.includes('trap') && n2.includes('field') && n2.includes('equip') && n2.includes('cond'), '输的局也能拿新单局成就', n2.join(','));
}
// 4. 跨局累计与去重
{
  const p = A.emptyProfile();
  A.applyMatch(baseMatch({ won: true }), p);
  const n2 = A.applyMatch(baseMatch({ won: true }), p);
  ok(!n2.includes('first-win') && !n2.includes('nohurt'), '第二次通关不重复解锁', n2.join(',') || '(空)');
  const n3 = A.applyMatch(baseMatch({ won: true }), p);
  ok(p.stats.totalWins === 3, '三次通关 totalWins=3', p.stats.totalWins);
  ok(n3.includes('practice'), '第三次解锁勤学苦练', n3.join(','));
  ok(A.countUnlocked(p) === 3, '已解锁 = 3（初战/无伤/勤学）', A.countUnlocked(p));
}
// 5. 高关卡
{
  const p = A.emptyProfile();
  let n = A.applyMatch(baseMatch({ won: true, level: 5 }), p);
  ok(n.includes('lv3') && n.includes('lv5') && !n.includes('lv10'), '通关第 5 年 → 三阳开泰+五福临门，不到十年', n.join(','));
  n = A.applyMatch(baseMatch({ won: true, level: 10 }), p);
  ok(n.includes('lv10'), '通关第 10 年 → 十年守岁', n.join(','));
  ok(p.stats.bestLevel === 10, 'bestLevel=10', p.stats.bestLevel);
}
// 6. 多人
{
  const p = A.emptyProfile();
  const n = A.applyMatch(baseMatch({ won: true, players: 2, hp: [20, 30], hpLost: 10, healedOther: 5 }), p);
  ok(n.includes('coop') && n.includes('healer'), '双人通关 → 并肩守岁；给队友回血 → 妙手回春', n.join(','));
  ok(!n.includes('nohurt'), '掉过血不给无伤守岁');
  const n3 = A.applyMatch(baseMatch({ won: true, players: 4, hp: [30, 30, 30, 30] }), p);
  ok(n3.includes('coop') === false, '已解锁的并肩守岁不重复', n3.join(','));
}
// 6b. 抢岁版新成就：岁王 / 一锤定音 / 窃岁高手 / 拆台王
{
  const p = A.emptyProfile();
  const n = A.applyMatch(baseMatch({
    won: true, players: 2, hp: [20, 30], perf: [{ score: 12, stolen: 0, interrupts: 0, lastHit: false }, { score: 20, stolen: 4, interrupts: 3, lastHit: true }], winnerId: 1,
  }), p);
  ok(n.includes('suiwang'), '多人通关且 winnerId 有效 → 岁王', n.join(','));
  ok(n.includes('lasthit'), 'perf 有人 lastHit → 一锤定音', n.join(','));
  ok(n.includes('thief'), 'perf 有人偷 4 岁 → 窃岁高手', n.join(','));
  ok(n.includes('gremlin'), 'perf 有人出 3 张干扰牌 → 拆台王', n.join(','));
  const p2 = A.emptyProfile();
  const n2 = A.applyMatch(baseMatch({ won: true, players: 1, perf: [{ score: 30, stolen: 0, interrupts: 0, lastHit: false }], winnerId: 0 }), p2);
  ok(!n2.includes('suiwang'), '单人不给岁王', n2.join(','));
  const n3 = A.applyMatch(baseMatch({ won: true, players: 2, perf: [{ score: 10, stolen: 0, interrupts: 0, lastHit: false }, { score: 10, stolen: 0, interrupts: 0, lastHit: false }], winnerId: -1 }), p2);
  ok(!n3.includes('suiwang'), '岁数并列（winnerId=-1）不给岁王', n3.join(','));
  const n4 = A.applyMatch(baseMatch({ won: false, players: 2, perf: [{ score: 10, stolen: 4, interrupts: 3, lastHit: false }, { score: 20, stolen: 0, interrupts: 0, lastHit: true }], winnerId: 1 }), p2);
  ok(!n4.includes('suiwang') && n4.includes('thief') && n4.includes('gremlin') && n4.includes('lasthit'), '输的局：岁王不给，但偷岁/拆台/最后一击照给', n4.join(','));
  const p3 = A.emptyProfile();
  const n5 = A.applyMatch(baseMatch({ won: false, players: 2, perf: [{ score: 10, stolen: 2, interrupts: 1, lastHit: false }, { score: 8, stolen: 0, interrupts: 0, lastHit: false }], winnerId: -1 }), p3);
  ok(!n5.includes('thief') && !n5.includes('gremlin') && !n5.includes('lasthit'), '偷 2 岁/1 张干扰/没最后一击 → 都不解锁', n5.join(',') || '(空)');
  const p4 = A.emptyProfile();
  const n6 = A.applyMatch(baseMatch({ won: true, players: 2, hp: [30, 30] }), p4);
  ok(!n6.includes('suiwang') && !n6.includes('thief') && !n6.includes('lasthit') && !n6.includes('gremlin'), '旧 match 无 perf 不误解锁新成就', n6.join(',') || '(空)');
}
// 7. 输的局也能拿单局类成就，但不给通关类
{
  const p = A.emptyProfile();
  const n = A.applyMatch(baseMatch({
    won: false, level: 5, hp: [0], hpLost: 30, attackCards: 6, maxTurnAttacks: 3, maxTurnCards: 4,
    blocked: 15, trapsTriggered: 2, fieldsPlayed: 2, equipsPlayed: 2, condPasses: 2, healedOther: 3,
  }), p);
  ok(n.includes('crackers') && n.includes('doubles') && n.includes('streak') && n.includes('shield') && n.includes('trap') && n.includes('field') && n.includes('equip') && n.includes('cond') && n.includes('healer'), '输的局可解锁单局类成就', n.join(','));
  ok(!n.includes('first-win') && !n.includes('lv3') && !n.includes('lv5') && !n.includes('nohurt') && !n.includes('coop'), '输的局不给通关类成就');
  ok(p.stats.totalGames === 1 && p.stats.totalWins === 0 && p.stats.bestLevel === 0, '输的局不记胜场', JSON.stringify(p.stats));
}
// 8. 坏输入
{
  let threw = false;
  try { A.applyMatch(null, null); } catch (e) { threw = true; }
  ok(!threw, '空输入不抛错');
  ok(A.countUnlocked(null) === 0, '空存档 count=0');
  ok(typeof A.emptyProfile().unlocked === 'object' && typeof A.emptyProfile().stats === 'object', 'emptyProfile 结构完整');
  ok(A.get('coop') && A.get('coop').name === '并肩守岁' && A.get('nope') === null, 'get 查得到/查不到');
}

// 9. 坏存档（P2-13）：applyMatch 遇到坏结构不抛、存档被规范化、有效存档行为不变
{
  // profile 本身是原始值
  let threw = false, n1 = null;
  try { n1 = A.applyMatch(baseMatch({ won: true }), 'x'); } catch (e) { threw = true; }
  ok(!threw && Array.isArray(n1) && n1.includes('first-win'), 'applyMatch(profile="x") 不抛错、照常算解锁', Array.isArray(n1) ? n1.join(',') : String(n1));

  // unlocked 是字符串、stats 是数字：规范化成对象后继续
  const p = { unlocked: 'oops', stats: 42 };
  let threw2 = false, n2 = null;
  try { n2 = A.applyMatch(baseMatch({ won: true, level: 2, cardsPlayed: 3, damageDealt: 10 }), p); } catch (e) { threw2 = true; }
  ok(!threw2, 'applyMatch(unlocked=字符串, stats=数字) 不抛错');
  ok(!!n2 && n2.includes('first-win') && typeof p.unlocked === 'object' && p.unlocked['first-win'] === true, '坏 unlocked 被换成普通对象并写入解锁', JSON.stringify(p.unlocked));
  ok(typeof p.stats === 'object' && p.stats.totalGames === 1 && p.stats.totalWins === 1 && p.stats.totalCards === 3 && p.stats.totalDamage === 10 && p.stats.bestLevel === 2, '坏 stats 被换成空统计后累加本局', JSON.stringify(p.stats));

  // unlocked 是数组；stats 各值是坏类型
  const p2 = { unlocked: [], stats: { totalGames: 'x', totalWins: null, totalCards: undefined, totalDamage: {}, bestLevel: NaN } };
  let threw3 = false, n3 = null;
  try { n3 = A.applyMatch(baseMatch({ won: true, level: 4, cardsPlayed: '7', damageDealt: 'oops' }), p2); } catch (e) { threw3 = true; }
  ok(!threw3, 'applyMatch(unlocked=数组, stats 值为坏类型) 不抛错');
  ok(!Array.isArray(p2.unlocked) && p2.unlocked['first-win'] === true, '数组 unlocked 被换成普通对象、能存住解锁', JSON.stringify(p2.unlocked));
  ok(p2.stats.totalGames === 1 && p2.stats.totalWins === 1 && p2.stats.bestLevel === 4, '坏计数被归零后重算：局 1 / 胜 1 / 最高 4 年', JSON.stringify(p2.stats));
  ok(p2.stats.totalCards === 7 && p2.stats.totalDamage === 0, '数字字符串计入、非数字按 0', p2.stats.totalCards + '/' + p2.stats.totalDamage);

  // 有效存档行为不变：已解锁不重复、计数照常累加
  const p3 = { unlocked: { 'first-win': true }, stats: { totalGames: 2, totalWins: 1, totalCards: 10, totalDamage: 50, bestLevel: 3 } };
  const n4 = A.applyMatch(baseMatch({ won: true, level: 3, cardsPlayed: 1, damageDealt: 5 }), p3);
  ok(!n4.includes('first-win') && n4.includes('lv3') && p3.stats.totalGames === 3 && p3.stats.totalWins === 2 && p3.stats.totalCards === 11 && p3.stats.totalDamage === 55 && p3.stats.bestLevel === 3, '有效存档行为不变：已解锁不重复、计数照常累加', JSON.stringify(p3.stats));

  // starsFor 遇到坏 hp 不抛
  let threw4 = false, s = -1;
  try { s = A.starsFor({ won: true, hp: '30', maxHp: 30, hpLost: 0 }); } catch (e) { threw4 = true; }
  ok(!threw4 && s === 1, 'starsFor(hp=字符串) 不抛错、按无灯火数据给 1★', s);
}

console.log('\n' + pass + '/' + (pass + fail) + ' passed');
if (fail) { console.log('FAILED: ' + fails.join(' ; ')); process.exit(1); }
