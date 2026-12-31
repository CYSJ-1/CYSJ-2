/* 年兽牌 · 除夕守岁（抢岁版 v7 · 流派） —— 核心逻辑（无 DOM，可在 Node 里用 vm 测试）
 * 1–4 人同屏合作打年兽：凶气打光全队过关，但每人各记「岁」；多人可相互拆台；到 deadline 年兽进村全员输。
 * v5：年兽形态（每 3 年换一种，5 种循环，带凶气补偿）。
 * v6（C 案）：盖牌 3 张 / 反制 2 张 / 开福袋三选一 / 意图条件提示。
 * v7（B 案·流派）：44 张牌分 4 流派（爆·守·机·岁）；每张牌带 school，核心牌带「联」动词（def.link）——
 * 本回合已出过同流派牌后再出同流派牌，联动词触发（dmg 并入同一次伤害，其余出牌后结算）；recommendDeck 按流派推荐 30 张。
 * 纯逻辑，无定时器、无外部随机（内置 LCG，seed 固定可复现）。
 */
(function (root) {
  'use strict';

  const MAX_PLAYERS = 4;
  const PLAYER_HP = 30;
  const ENERGY_MAX = 3;
  const HAND_DRAW = 3;
  const HAND_LIMIT = 8;
  const MAX_LEVEL = 30;
  const LAST_HIT_BONUS = 5;
  const STEAL_AMOUNT = 2;
  const MAX_TRAPS = 2;
  const MAX_EQUIP = 1;
  // 单人补偿（v8.1 平衡，sim 实测调）：1 人时年兽只盯一个人，7 年起胜率断崖、10–15 年打不过 → 单人开局灯火 +10、
  // 每回合多抽 1 张；短更年单人凶气 ×0.6；双头年单人副意图按 1/3 折算（多人半效不变）。
  const SOLO_HP_BONUS = 10;
  const SOLO_DRAW_BONUS = 1;
  const SOLO_SHORT_HP_MUL = 0.6;
  // 自定义卡组（卡组仓库）规则
  const MIN_DECK = 24;
  const MAX_DECK = 42;
  const MAX_COPIES = 2;
  // 单人不能带的牌：对手牌（扰）、反制牌（反）、空城计（只对对手的拆台牌生效）
  const RIVAL_IDS = { trip: 1, steal: 1, divert: 1, negate: 1, reflect: 1, trap_city: 1 };

  // 年兽形态（v5）：每 3 年换一个，循环 5 种；每形态只有一条简单规则改变整场
  const FORM_SPAN = 3;
  const ARMOR_CAP = 4;          // 铁甲年：每次最多受 4 伤
  const GLUTTON_STEAL = 2;      // 贪吃年：每轮结束偷岁数最高者 2 岁
  const ARMOR_HP_MUL = 0.55;    // 形态补偿（sim 实测调）：铁甲年凶气 ×0.55
  const GLUTTON_HP_OFFSET = 17; // 贪吃年凶气 −17（补它每轮回 2 凶气；按轮数估的固定值）
  const TWIN_HP_MUL = 0.6;      // 双头年凶气 ×0.6
  const SHORT_DEADLINE_DIV = 2; // 短更年：更漏快一倍 = 倒计时减半（向上取整）
  const FORMS = [
    { id: 'plain', name: '平年', desc: '普通年兽：没有特殊规则' },
    { id: 'armor', name: '铁甲年', desc: '甲硬气薄：每次最多受到 4 点伤害' },
    { id: 'glutton', name: '贪吃年', desc: '每轮结束偷岁数最高者 2 岁，并回复等量凶气' },
    { id: 'twin', name: '双头年', desc: '两个候选意图都生效：真意图全效，另一个半效（向下取整）' },
    { id: 'short', name: '短更年', desc: '更漏快一倍：倒计时减半（向上取整）' },
  ];

  const INTENT_NAMES = { swipe: '拍击', roar: '怒吼', charge: '蓄力', slam: '冲撞' };
  const INTENT_WEIGHTS = { swipe: 3, roar: 2, slam: 2, charge: 1 };
  const SINGLE_TARGET = { swipe: 1, slam: 1 };

  const CARDS = {
    // ---------- 攻击牌（攻） ----------
    firecracker: { id: 'firecracker', name: '鞭炮', art: '鞭', cat: '攻', cost: 1, target: 'boss', dmg: 4, desc: '造成 4 点伤害' },
    double: { id: 'double', name: '双响', art: '响', cat: '攻', cost: 2, target: 'boss', dmg: 9, desc: '造成 9 点伤害' },
    rocket: { id: 'rocket', name: '窜天猴', art: '窜', cat: '攻', cost: 1, target: 'boss', dmg: 3, draw: 1, desc: '造成 3 点伤害，抽 1 张' },
    kick: { id: 'kick', name: '二踢脚', art: '踢', cat: '攻', cost: 0, target: 'boss', dmg: 2, desc: '免费，造成 2 点伤害' },
    thunder: { id: 'thunder', name: '雷公炮', art: '雷', cat: '攻', cost: 2, target: 'boss', dmg: 7, condCharge: 4, desc: '造成 7 点伤害；真意图是蓄力则 +4' },
    rain: { id: 'rain', name: '爆竹雨', art: '雨', cat: '攻', cost: 3, target: 'boss', dmg: 12, desc: '造成 12 点伤害' },
    borrow: { id: 'borrow', name: '借火', art: '借', cat: '攻', cost: 1, target: 'boss', dmg: 2, buff: { atk: 1 }, desc: '2 点伤害；本回合你的攻击牌 +1' },
    // ---------- 防御牌（防） ----------
    redpaper: { id: 'redpaper', name: '红纸', art: '纸', cat: '防', cost: 1, target: 'ally', shield: 5, desc: '一名福娃获得 5 点护盾' },
    cake: { id: 'cake', name: '年糕', art: '糕', cat: '防', cost: 1, target: 'ally', heal: 3, desc: '一名福娃回复 3 点灯火' },
    door: { id: 'door', name: '门神', art: '门', cat: '防', cost: 2, target: 'ally', shield: 8, desc: '一名福娃获得 8 点护盾' },
    lantern: { id: 'lantern', name: '灯会', art: '灯', cat: '防', cost: 2, target: 'all', shield: 3, desc: '所有存活福娃 +3 点护盾' },
    spring: { id: 'spring', name: '回春汤', art: '汤', cat: '防', cost: 2, target: 'ally', heal: 5, desc: '一名福娃回复 5 点灯火' },
    // ---------- 道具牌（具） ----------
    money: { id: 'money', name: '压岁钱', art: '钱', cat: '具', cost: 0, target: 'self', energy: 1, desc: '获得 1 点力气' },
    fu: { id: 'fu', name: '福字', art: '福', cat: '具', cost: 1, target: 'self', draw: 2, desc: '自己抽 2 张牌' },
    mirror: { id: 'mirror', name: '照妖镜', art: '镜', cat: '具', cost: 0, target: 'self', reveal: 1, desc: '翻开年兽本轮真实意图' },
    gong: { id: 'gong', name: '铜锣', art: '锣', cat: '具', cost: 1, target: 'self', buff: { atk: 2 }, desc: '本回合你的攻击牌 +2 伤害' },
    sword: { id: 'sword', name: '桃木剑', art: '剑', cat: '具', cost: 2, target: 'ally', equip: 'sword', desc: '装备：攻击牌 +1 伤害' },
    lamp: { id: 'lamp', name: '灯笼', art: '笼', cat: '具', cost: 1, target: 'ally', equip: 'lamp', desc: '装备：每轮开始 +2 护盾' },
    luckybag: { id: 'luckybag', name: '开福袋', art: '袋', cat: '具', cost: 1, target: 'self', discover: 3, desc: '发现：从 3 张随机牌中选 1 张加入手牌' },
    // ---------- 场地牌（场） ----------
    lanternst: { id: 'lanternst', name: '灯笼街', art: '街', cat: '场', cost: 1, target: 'self', field: 'lanternst', desc: '每轮开始，所有存活福娃 +1 盾' },
    stall: { id: 'stall', name: '爆竹摊', art: '摊', cat: '场', cost: 1, target: 'self', field: 'stall', desc: '所有攻击牌伤害 +1' },
    shrine: { id: 'shrine', name: '祠堂', art: '祠', cat: '场', cost: 1, target: 'self', field: 'shrine', desc: '所有治疗 +2 灯火' },
    fair: { id: 'fair', name: '庙会', art: '会', cat: '场', cost: 3, target: 'self', field: 'fair', desc: '每轮开始，所有存活福娃抽 1 张' },
    // ---------- 陷阱牌（陷） ----------
    trap_fire: { id: 'trap_fire', name: '爆竹陷', art: '陷', cat: '陷', cost: 1, target: 'self', trap: 'trap_fire', desc: '年兽打到你时：对它 5 点伤害' },
    trap_snare: { id: 'trap_snare', name: '绊马索', art: '索', cat: '陷', cost: 1, target: 'self', trap: 'trap_snare', desc: '年兽单体重击打到你时：伤害 −4' },
    trap_sub: { id: 'trap_sub', name: '替身符', art: '身', cat: '陷', cost: 2, target: 'self', trap: 'trap_sub', desc: '你受到致死伤害时：改为回 3 灯火' },
    trap_city: { id: 'trap_city', name: '空城计', art: '城', cat: '陷', cost: 1, target: 'self', trap: 'trap_city', desc: '对手拆台牌对你无效，你 +2 岁' },
    // ---------- 盖牌（秘，v6）—— 都盖在盖牌区（与陷阱共用 2 张上限），触发才翻开 ----------
    sec_ward: { id: 'sec_ward', name: '守岁符', art: '守', cat: '秘', cost: 1, target: 'self', trap: 'sec_ward', desc: '盖牌：年兽本轮对你造成伤害时，该次伤害减半（向上取整）' },
    sec_charge: { id: 'sec_charge', name: '截胡炮', art: '截', cat: '秘', cost: 1, target: 'self', trap: 'sec_charge', desc: '盖牌：年兽本轮若蓄力，蓄力时对它造成 8 点伤害（不蓄力则继续盖着）' },
    sec_quiet: { id: 'sec_quiet', name: '静音符', art: '静', cat: '秘', cost: 2, target: 'self', trap: 'sec_quiet', desc: '盖牌：年兽本轮若怒吼，所有福娃免受这次怒吼' },
    // ---------- 反制牌（反，v6，多人专属）—— 握在手里自动生效，不耗力气 ----------
    negate: { id: 'negate', name: '无懈', art: '挡', cat: '反', cost: 0, target: 'self', counter: 'cancel', desc: '反制：对手对你打出拆台牌时自动弃掉，令其无效' },
    reflect: { id: 'reflect', name: '回敬', art: '敬', cat: '反', cost: 0, target: 'self', counter: 'steal', desc: '反制：对手对你打出拆台牌时自动弃掉，令其无效并反偷 1 岁' },
    // ---------- 干扰牌（扰，多人牌组才有） ----------
    trip: { id: 'trip', name: '绊脚', art: '绊', cat: '扰', cost: 1, target: 'rival', status: 'trip', desc: '指定对手下回合力气 −1' },
    steal: { id: 'steal', name: '窃岁', art: '窃', cat: '扰', cost: 1, target: 'rival', steal: 2, desc: '偷对手 2 岁（不够就偷到 0）' },
    divert: { id: 'divert', name: '引祸', art: '祸', cat: '扰', cost: 2, target: 'rival', divert: 1, desc: '翻开意图；单体重击改打指定对手' },
    // ---------- 条件牌（条）：条件成立 / 不成立两套效果，出牌时按当前局面判 ----------
    openfire: { id: 'openfire', name: '开门炮', art: '开', cat: '条', cost: 1, target: 'boss', cond: 'firstAttack', ok: { dmg: 8 }, fail: { dmg: 2 }, desc: '还没出过攻击牌：8 伤；否则 2 伤' },
    charcoal: { id: 'charcoal', name: '雪中送炭', art: '炭', cat: '条', cost: 1, target: 'ally', cond: 'targetLow', ok: { heal: 6 }, fail: { heal: 1 }, desc: '灯火≤15：回 6；否则回 1' },
    laststand: { id: 'laststand', name: '背水一战', art: '背', cat: '条', cost: 1, target: 'ally', cond: 'targetLow10', ok: { shield: 9 }, fail: { shield: 2 }, desc: '灯火≤10：+9 盾；否则 +2 盾' },
    yearend: { id: 'yearend', name: '年关炮', art: '关', cat: '条', cost: 2, target: 'boss', cond: 'bossLow', ok: { dmg: 14 }, fail: { dmg: 6 }, desc: '凶气不超过一半：14 伤；否则 6 伤' },
    latecomer: { id: 'latecomer', name: '后来居上', art: '追', cat: '条', cost: 1, target: 'self', cond: 'notLeader', ok: { energy: 2, draw: 1 }, fail: { energy: 1 }, desc: '岁数落后：+2 力气抽 1；否则 +1 力气' },
    icing: { id: 'icing', name: '锦上添花', art: '花', cat: '条', cost: 1, target: 'self', cond: 'leading', ok: { draw: 3, energy: 1 }, fail: { draw: 1 }, desc: '岁数领先(并列算)：抽 3+1 力气；否则抽 1' },
    readmind: { id: 'readmind', name: '料事如神', art: '料', cat: '条', cost: 1, target: 'self', cond: 'notSingle', ok: { dmg: 5 }, fail: { shield: 5 }, desc: '真意图非单体重击：5 伤；否则 +5 盾' },
    insight: { id: 'insight', name: '看破一切', art: '破', cat: '条', cost: 1, target: 'boss', cond: 'revealed', ok: { dmg: 10 }, fail: { dmg: 4 }, desc: '真意图已翻开：10 伤；否则 4 伤' },
    exploit: { id: 'exploit', name: '趁虚而入', art: '趁', cat: '条', cost: 1, target: 'boss', cond: 'hasField', ok: { dmg: 8 }, fail: { dmg: 3 }, desc: '场上有场地：8 伤；否则 3 伤' },
  };

  // ---------- 流派（v7 · B 案）：44 张牌分 4 流派，每派 2 张核心牌；同流派本回合第 2 张起触发「联」动词 ----------
  const SCHOOLS = [
    { id: 'bao', name: '爆竹', tag: '爆', desc: '打伤害：联动词多为伤害加成' },
    { id: 'shou', name: '守岁', tag: '守', desc: '护灯火：联动词多为护盾或回复' },
    { id: 'ji', name: '机关', tag: '机', desc: '道具与陷阱：联动词多为抽牌或力气' },
    { id: 'sui', name: '岁时', tag: '岁', desc: '岁数与拆台：联动词多为 +岁、抽牌、回力' },
  ];
  const SCHOOL_CORE = {
    bao: ['double', 'rain'],
    shou: ['door', 'spring'],
    ji: ['fu', 'luckybag'],
    sui: ['steal', 'icing'],
  };
  const SCHOOL_OF = {
    // 爆 14
    firecracker: 'bao', double: 'bao', rocket: 'bao', kick: 'bao', thunder: 'bao', rain: 'bao', borrow: 'bao',
    gong: 'bao', stall: 'bao', openfire: 'bao', yearend: 'bao', readmind: 'bao', insight: 'bao', exploit: 'bao',
    // 守 8
    redpaper: 'shou', cake: 'shou', door: 'shou', lantern: 'shou', spring: 'shou', shrine: 'shou', charcoal: 'shou', laststand: 'shou',
    // 机 14
    money: 'ji', fu: 'ji', mirror: 'ji', sword: 'ji', lamp: 'ji', luckybag: 'ji', lanternst: 'ji', fair: 'ji',
    trap_fire: 'ji', trap_snare: 'ji', trap_sub: 'ji', sec_ward: 'ji', sec_charge: 'ji', sec_quiet: 'ji',
    // 岁 8
    trap_city: 'sui', negate: 'sui', reflect: 'sui', trip: 'sui', steal: 'sui', divert: 'sui', latecomer: 'sui', icing: 'sui',
  };
  // 联动词表：同流派本回合已出过一张后，再出的该流派牌额外得到这些（dmg 并入同一次伤害，其余出牌后结算）
  const LINK_OF = {
    firecracker: { dmg: 1 }, double: { dmg: 1 }, rocket: { dmg: 1 }, kick: { dmg: 1 }, thunder: { dmg: 1 }, rain: { dmg: 2 }, borrow: { atk: 1 },
    gong: { atk: 1 }, openfire: { dmg: 1 }, yearend: { dmg: 2 }, insight: { dmg: 1 }, exploit: { dmg: 1 },
    redpaper: { shield: 1 }, cake: { heal: 1 }, door: { shield: 1 }, lantern: { shield: 1 }, spring: { heal: 1 },
    charcoal: { heal: 1 }, laststand: { shield: 1 },
    money: { draw: 1 }, fu: { draw: 1 }, mirror: { energy: 1 }, luckybag: { draw: 1 },
    trip: { score: 1 }, steal: { score: 1 }, divert: { score: 1 }, latecomer: { energy: 1 }, icing: { draw: 1 },
  };
  for (const id in SCHOOL_OF) {
    if (CARDS[id]) {
      CARDS[id].school = SCHOOL_OF[id];
      if (LINK_OF[id]) CARDS[id].link = LINK_OF[id];
    }
  }

  // 单人 32 张 / 多人 42 张；每张牌只出现一次，牌组 = 不同类别组合（单人缺多人的灯会/灯笼/庙会/空城计/干扰牌）
  const DECK_SOLO = [
    'firecracker', 'double', 'rocket', 'kick', 'thunder', 'rain', 'borrow',
    'redpaper', 'cake', 'door', 'spring',
    'money', 'fu', 'mirror', 'gong', 'sword', 'luckybag',
    'lanternst', 'stall', 'shrine',
    'trap_fire', 'trap_snare', 'trap_sub',
    'sec_ward', 'sec_charge', 'sec_quiet',
    'openfire', 'charcoal', 'laststand', 'yearend', 'latecomer', 'icing',
  ];
  const DECK_MULTI = [
    'firecracker', 'double', 'rocket', 'kick', 'thunder', 'rain', 'borrow',
    'redpaper', 'cake', 'door', 'lantern', 'spring',
    'money', 'fu', 'mirror', 'gong', 'sword', 'lamp', 'luckybag',
    'lanternst', 'stall', 'shrine', 'fair',
    'trap_fire', 'trap_snare', 'trap_city',
    'sec_ward', 'sec_charge', 'sec_quiet',
    'negate', 'reflect',
    'trip', 'steal', 'steal', 'divert',
    'openfire', 'charcoal', 'laststand', 'yearend', 'readmind', 'insight', 'exploit',
  ];

  const FIELD_DESC = {
    lanternst: '每轮开始，所有存活福娃 +1 盾',
    stall: '所有攻击牌伤害 +1',
    shrine: '所有治疗 +2 灯火',
    fair: '每轮开始，所有存活福娃抽 1 张',
  };
  const EQUIP_DESC = {
    sword: '攻击牌 +1 伤害',
    lamp: '每轮开始 +2 护盾',
  };
  const TRAP_DESC = {
    trap_fire: '年兽打到你时，对它造成 5 点伤害',
    trap_snare: '年兽单体重击打到你时，伤害 −4',
    trap_sub: '受到致死伤害时，改为回 3 灯火',
    trap_city: '对手的拆台牌对你无效，你 +2 岁',
    sec_ward: '年兽本轮对你造成伤害时，该次伤害减半（向上取整）',
    sec_charge: '年兽本轮若蓄力，蓄力时对它造成 8 点伤害（不蓄力则继续盖着）',
    sec_quiet: '年兽本轮若怒吼，所有福娃免受这次怒吼',
  };

  const COUNTER = {
    firecracker: 'firecrackers', double: 'doubles', rocket: 'rockets', kick: 'kicks', thunder: 'thunders', rain: 'rains', borrow: 'borrows',
    redpaper: 'redPapers', cake: 'cakes', door: 'doors', lantern: 'lanterns', spring: 'springs',
    money: 'moneys', fu: 'fus', mirror: 'mirrors', gong: 'gongs', sword: 'swords', lamp: 'lamps', luckybag: 'luckybags',
    lanternst: 'lanternsts', stall: 'stalls', shrine: 'shrines', fair: 'fairs',
    trap_fire: 'trapFires', trap_snare: 'trapSnares', trap_sub: 'trapSubs', trap_city: 'trapCities',
    sec_ward: 'secWards', sec_charge: 'secCharges', sec_quiet: 'secQuiets',
    negate: 'negates', reflect: 'reflects',
    trip: 'trips', steal: 'steals', divert: 'diverts',
    openfire: 'openfires', charcoal: 'charcoals', laststand: 'laststands', yearend: 'yearends', latecomer: 'latecomers',
    icing: 'icings', readmind: 'readminds', insight: 'insights', exploit: 'exploits',
  };
  const INTERRUPT_IDS = { trip: 1, steal: 1, divert: 1 };
  const TRAP_TRIGGERABLE = { trap_fire: 1, trap_snare: 1, trap_sub: 1, trap_city: 1, sec_ward: 1, sec_charge: 1, sec_quiet: 1 };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function deckFor(players) {
    return (players > 1 ? DECK_MULTI : DECK_SOLO).slice();
  }

  // 单人不能带的牌：对手牌（扰）、反制牌（反，只对对手生效）、空城计（只挡对手拆台牌，单人无用）
  function soloBlocked(id) {
    const d = CARDS[id];
    return !!(d && (d.target === 'rival' || d.counter || RIVAL_IDS[id]));
  }

  function schoolDef(id) { return SCHOOLS.find(s => s.id === id) || null; }
  function schoolTag(id) { const s = schoolDef(id); return s ? s.tag : ''; }
  function schoolName(id) { const s = schoolDef(id); return s ? s.name : ''; }
  // 牌面用的联动词文字（如「伤害 +2」「护盾 +3」「抽 1 张」）
  function linkText(def) {
    if (!def || !def.link) return '';
    const lk = def.link;
    if (lk.dmg) return '伤害 +' + lk.dmg;
    if (lk.shield) return '护盾 +' + lk.shield;
    if (lk.heal) return '灯火 +' + lk.heal;
    if (lk.draw) return '抽 ' + lk.draw + ' 张';
    if (lk.energy) return '力气 +' + lk.energy;
    if (lk.atk) return '攻击牌 +' + lk.atk;
    if (lk.score) return '岁 +' + lk.score;
    return '';
  }

  // 候选意图的条件提示（只提示「这种意图会触发什么」，不泄露哪张是真的）；players=1 时不提示引祸（单人没有对手）
  function intentHint(it, players) {
    if (!it) return '';
    const solo = Number(players) === 1;
    if (it.type === 'charge') return '蓄力：雷公炮 +4 · 料事如神 +5 · 截胡炮反制';
    if (it.type === 'roar') return '群体：料事如神 +5 · 静音符挡下';
    return solo ? '单体：守岁符减半' : '单体：引祸改目标 · 守岁符减半';
  }

  // 第 lv 年是什么形态：每 3 年一换，循环 5 种（1–3 平年、4–6 铁甲、7–9 贪吃、10–12 双头、13–15 短更、之后循环）
  function formFor(level) {
    const lv = clamp(Math.floor(level || 1), 1, MAX_LEVEL);
    return FORMS[Math.floor((lv - 1) / FORM_SPAN) % FORMS.length];
  }

  function levelParams(level, players) {
    const lv = clamp(Math.floor(level || 1), 1, MAX_LEVEL);
    const n = clamp(Math.floor(players || 1), 1, MAX_PLAYERS);
    const form = formFor(lv);
    let hp = 40 + 7 * (lv - 1) + 32 * (n - 1);
    let deadline = 10 + lv + 2 * (n - 1);
    if (form.id === 'armor') hp = Math.round(hp * ARMOR_HP_MUL);
    else if (form.id === 'glutton') hp = Math.max(20, hp - GLUTTON_HP_OFFSET);
    else if (form.id === 'twin') hp = Math.round(hp * TWIN_HP_MUL);
    else if (form.id === 'short') {
      deadline = Math.ceil(deadline / SHORT_DEADLINE_DIV);
      if (n === 1) hp = Math.round(hp * SOLO_SHORT_HP_MUL); // 单人短更：倒计时少一半，凶气也打 6 折
    }
    return {
      bossHp: hp,
      swipe: Math.min(16, 5 + Math.floor((lv - 1) * 0.4) + 2 * (n - 1)),
      roar: Math.min(9, 3 + Math.floor((lv - 1) * 0.25) + (n - 1)),
      slam: Math.min(28, 11 + Math.floor((lv - 1) * 0.6) + 4 * (n - 1)),
      deadline: deadline,
      form: form.id, formName: form.name, formDesc: form.desc,
    };
  }

  function rngNext(g) {
    g.rng = (Math.imul(g.rng, 1664525) + 1013904223) >>> 0;
    return g.rng / 4294967296;
  }
  function shuffle(g, arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rngNext(g) * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function alivePlayers(g) {
    const out = [];
    for (let i = 0; i < g.players.length; i++) if (!g.players[i].down) out.push(g.players[i]);
    return out;
  }
  function firstAliveFrom(g, start) {
    for (let i = start; i < g.players.length; i++) if (!g.players[i].down) return i;
    for (let i = 0; i < start; i++) if (!g.players[i].down) return i;
    return -1;
  }
  function randomAlive(g) {
    const a = alivePlayers(g);
    if (!a.length) return -1;
    return a[Math.floor(rngNext(g) * a.length)].id;
  }

  function makeIntent(g, type) {
    if (type === 'charge') return { type: 'charge', value: 0, target: -1 };
    if (type === 'roar') return { type: 'roar', value: g.params.roar, target: -1 };
    if (type === 'slam') return { type: 'slam', value: g.params.slam, target: randomAlive(g) };
    return { type: 'swipe', value: g.params.swipe, target: randomAlive(g) };
  }

  // 每轮抽 2 张不同意图当候选（按权重），再等概率挑一张当真的，藏起来
  function rollBossIntent(g) {
    const avail = Object.keys(INTENT_WEIGHTS);
    const picked = [];
    for (let k = 0; k < 2; k++) {
      let total = 0;
      for (const t of avail) total += INTENT_WEIGHTS[t];
      let r = rngNext(g) * total;
      let chosen = avail[avail.length - 1];
      for (const t of avail) {
        r -= INTENT_WEIGHTS[t];
        if (r < 0) { chosen = t; break; }
      }
      picked.push(chosen);
      avail.splice(avail.indexOf(chosen), 1);
    }
    const cands = picked.map(function (t) { return makeIntent(g, t); });
    const realIndex = rngNext(g) < 0.5 ? 0 : 1;
    g.boss.candidates = cands;
    g.boss.realIndex = realIndex;
    g.boss.intent = cands[realIndex];
    g.boss.revealed = false;
    g.boss.bothReal = (g.form === 'twin');
  }

  function counterBase() {
    const o = {};
    for (const k in COUNTER) o[COUNTER[k]] = 0;
    return o;
  }
  function emptyStats() {
    return Object.assign(counterBase(), {
      cardsPlayed: 0, damageDealt: 0, blocked: 0, hpLost: 0, healed: 0, healedOther: 0,
      attackCards: 0, turnAttacks: 0, maxTurnAttacks: 0, interrupts: 0, trapsTriggered: 0,
      fieldsPlayed: 0, equipsPlayed: 0, trapSets: 0, condPasses: 0, discoveries: 0,
      maxTurnCards: 0, turnCards: 0, turns: 0,
    });
  }
  function emptyPlayerStats() {
    return Object.assign(counterBase(), {
      damage: 0, blocked: 0, healed: 0, healedOther: 0, cardsPlayed: 0,
      attackCards: 0, turnAttacks: 0, maxTurnAttacks: 0, condPasses: 0,
      stolen: 0, interrupts: 0, trapsTriggered: 0, discoveries: 0, lastHit: false,
    });
  }

  function buildPlayer(g, id) {
    const deck = g.deckList || deckFor(g.playerCount);
    const pile = [];
    for (const cid of deck) pile.push({ id: cid, uid: ++g.uid });
    shuffle(g, pile);
    const soloHp = g.playerCount === 1 ? SOLO_HP_BONUS : 0;
    return {
      id: id, hp: PLAYER_HP + soloHp, maxHp: PLAYER_HP + soloHp, shield: 0, energy: 0, energyPenalty: 0, score: 0,
      atkBonus: 0, schoolUsed: {}, hand: [], drawPile: pile, discard: [], down: false,
      traps: [], equip: null, discover: null,
      stats: emptyPlayerStats(),
    };
  }

  function drawCards(g, p, n) {
    let drawn = 0;
    for (let k = 0; k < n; k++) {
      if (p.hand.length >= HAND_LIMIT) break;
      if (!p.drawPile.length) {
        if (!p.discard.length) break;
        p.drawPile = p.discard.splice(0);
        shuffle(g, p.drawPile);
      }
      p.hand.push(p.drawPile.pop());
      drawn++;
    }
    if (drawn > 0) g.events.push({ type: 'draw', player: p.id, n: drawn });
    return drawn;
  }

  function beginTurn(g, idx) {
    g.turn = idx;
    const p = g.players[idx];
    p.energy = Math.max(0, ENERGY_MAX - p.energyPenalty);
    p.energyPenalty = 0;
    p.atkBonus = 0;
    p.schoolUsed = {};
    g.stats.turnCards = 0;
    g.stats.turnAttacks = 0;
    g.stats.turns++;
    g.events.push({ type: 'turnStart', player: idx, round: g.round });
    if (p.equip && p.equip.id === 'lamp') addShield(g, p, 2, 'lamp');
    drawCards(g, p, HAND_DRAW + (g.playerCount === 1 ? SOLO_DRAW_BONUS : 0));
  }

  // 卡组校验：24–42 张、每种最多 2 张、单人不能带对手牌/反制牌/空城计、不能有未知牌
  function validateDeck(deck, players) {
    const errs = [];
    if (!Array.isArray(deck)) return { ok: false, errors: ['卡组不是数组'] };
    if (deck.length < MIN_DECK || deck.length > MAX_DECK) {
      errs.push('卡组需 ' + MIN_DECK + '–' + MAX_DECK + ' 张，当前 ' + deck.length + ' 张');
    }
    const n = clamp(Math.floor(players || 1), 1, MAX_PLAYERS);
    const cnt = {};
    for (const id of deck) {
      if (!CARDS[id]) { errs.push('未知卡牌：' + id); continue; }
      cnt[id] = (cnt[id] || 0) + 1;
    }
    for (const id in cnt) {
      if (cnt[id] > MAX_COPIES) errs.push(CARDS[id].name + ' 最多 ' + MAX_COPIES + ' 张');
      if (n === 1 && soloBlocked(id)) errs.push('单人不能带对手牌、反制牌或空城计：' + CARDS[id].name);
    }
    return { ok: errs.length === 0, errors: errs };
  }

  // 按流派推荐卡组（v7）：该流派牌先各塞 2 张（凑到 16 张），不够 30 张用该模式默认牌库补（同样每种 ≤2 张、单人跳过对手/反制牌）
  function recommendDeck(school, players) {
    const n = clamp(Math.floor(players || 1), 1, MAX_PLAYERS);
    const target = 30;
    const out = [];
    for (const id in CARDS) {
      if (CARDS[id].school !== school) continue;
      if (n === 1 && soloBlocked(id)) continue;
      if (out.length >= 16) break;
      const k = Math.min(MAX_COPIES, 16 - out.length);
      for (let j = 0; j < k; j++) out.push(id);
    }
    const fill = (n === 1 ? DECK_SOLO : DECK_MULTI).slice();
    for (const id of fill) {
      if (out.length >= target) break;
      if (n === 1 && soloBlocked(id)) continue;
      while (out.filter(x => x === id).length < MAX_COPIES && out.length < target) out.push(id);
    }
    return out.slice(0, target);
  }

  function createGame(opts) {
    opts = opts || {};
    const level = clamp(Math.floor(opts.level || 1), 1, MAX_LEVEL);
    const playerCount = clamp(Math.floor(opts.players || 1), 1, MAX_PLAYERS);
    let deckList = null;
    if (opts.deck) {
      const dv = validateDeck(opts.deck, playerCount);
      if (!dv.ok) throw new Error('卡组不合格：' + dv.errors.join('；'));
      deckList = opts.deck.map(id => String(id));
    }
    const params = levelParams(level, playerCount);
    const g = {
      level: level, playerCount: playerCount, round: 1, turn: 0, phase: 'playing',
      deadline: params.deadline, params: params, rng: (opts.seed >>> 0) || 20261231, uid: 0, events: [],
      lastHitBy: -1, field: null, deckList: deckList, form: params.form,
      boss: {
        hp: params.bossHp, maxHp: params.bossHp, name: '年兽',
        candidates: [], realIndex: 0, intent: null, revealed: false, bothReal: false,
      },
      players: [],
      stats: emptyStats(),
    };
    for (let i = 0; i < playerCount; i++) g.players.push(buildPlayer(g, i));
    rollBossIntent(g);
    beginTurn(g, 0);
    return g;
  }

  function targetOf(g, p, def, targetIdx) {
    if (def.target === 'ally') {
      const ti = (targetIdx === undefined || targetIdx === null) ? p.id : (targetIdx | 0);
      const tp = g.players[ti];
      if (!tp || tp.down) return null;
      return tp;
    }
    if (def.target === 'rival') {
      if (targetIdx === undefined || targetIdx === null) return null;
      const tp = g.players[targetIdx | 0];
      if (!tp || tp.down || tp.id === p.id) return null;
      return tp;
    }
    return null;
  }

  function canPlay(g, handIndex, targetIdx) {
    if (!g || g.phase !== 'playing') return false;
    const p = g.players[g.turn];
    if (!p || p.down) return false;
    const card = p.hand[handIndex];
    if (!card) return false;
    const def = CARDS[card.id];
    if (!def || p.energy < def.cost) return false;
    if (def.trap && p.traps.length >= MAX_TRAPS) return false;
    if (def.target === 'ally' || def.target === 'rival') {
      if (!targetOf(g, p, def, targetIdx)) return false;
    }
    return true;
  }

  function addShield(g, p, amount, src) {
    p.shield += amount;
    g.events.push({ type: 'shield', player: p.id, amount: amount, shield: p.shield, src: src });
  }

  function healPlayer(g, p, amount, byId) {
    const bonus = (g.field && g.field.id === 'shrine') ? 2 : 0;
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + amount + bonus);
    const actual = p.hp - before;
    g.stats.healed += actual;
    const by = (byId === undefined || byId === null) ? null : g.players[byId];
    if (by && actual > 0) {
      by.stats.healed += actual;
      by.score += actual;
      if (p.id !== by.id) {
        by.stats.healedOther += actual;
        g.stats.healedOther += actual;
      }
    }
    g.events.push({ type: 'heal', player: p.id, amount: actual, hp: p.hp, maxHp: p.maxHp, by: by ? by.id : -1 });
    return actual;
  }

  function damageBoss(g, amount, src, byId, ignoreForm) {
    const b = g.boss;
    let inc = Math.max(0, amount | 0);
    if (!ignoreForm && g.form === 'armor' && inc > ARMOR_CAP) {
      g.events.push({ type: 'armor', cap: ARMOR_CAP, want: inc, src: src });
      inc = ARMOR_CAP;
    }
    const actual = Math.max(0, Math.min(b.hp, inc));
    b.hp -= actual;
    g.stats.damageDealt += actual;
    const by = (byId === undefined || byId === null) ? null : g.players[byId];
    if (by && actual > 0) {
      by.stats.damage += actual;
      by.score += actual;
    }
    g.events.push({ type: 'bossDamage', amount: actual, hp: b.hp, maxHp: b.maxHp, src: src, by: by ? by.id : -1 });
    if (b.hp <= 0 && g.phase === 'playing') {
      if (by) {
        by.score += LAST_HIT_BONUS;
        by.stats.lastHit = true;
        g.lastHitBy = by.id;
        g.events.push({ type: 'lastHit', player: by.id, bonus: LAST_HIT_BONUS });
      }
      g.phase = 'won';
      g.events.push({ type: 'win' });
    }
    return actual;
  }

  function consumeTrap(g, p, id) {
    const i = p.traps.findIndex(t => t.id === id);
    if (i < 0) return false;
    const tr = p.traps.splice(i, 1)[0];
    p.discard.push(tr);
    g.stats.trapsTriggered++;
    p.stats.trapsTriggered++;
    return true;
  }

  function damagePlayer(g, p, amount, src) {
    if (p.down) return false;
    const bossHit = (src === 'swipe' || src === 'roar' || src === 'slam');
    let amt = amount;

    // 陷阱：绊马索（单体重击 −4）→ 守岁符（减半向上取整）→ 爆竹陷（命中就对年兽 5 伤）
    if (bossHit && (src === 'swipe' || src === 'slam') && p.traps.some(t => t.id === 'trap_snare')) {
      consumeTrap(g, p, 'trap_snare');
      amt = Math.max(0, amt - 4);
      g.events.push({ type: 'trapTrigger', player: p.id, trap: 'trap_snare', value: 4 });
    }
    if (bossHit && amt > 0 && p.traps.some(t => t.id === 'sec_ward')) {
      consumeTrap(g, p, 'sec_ward');
      const beforeAmt = amt;
      amt = Math.ceil(amt / 2);
      g.events.push({ type: 'trapTrigger', player: p.id, trap: 'sec_ward', value: beforeAmt - amt, before: beforeAmt, after: amt });
    }
    if (bossHit && amt > 0 && p.traps.some(t => t.id === 'trap_fire')) {
      consumeTrap(g, p, 'trap_fire');
      g.events.push({ type: 'trapTrigger', player: p.id, trap: 'trap_fire', value: 5 });
      damageBoss(g, 5, 'trap_fire', p.id);
    }

    const blocked = Math.min(p.shield, amt);
    p.shield -= blocked;
    const dealt = amt - blocked;
    g.stats.blocked += blocked;
    if (blocked > 0) {
      p.stats.blocked += blocked;
      p.score += blocked;
    }
    let sub = false;
    if (dealt > 0) {
      const oldHp = p.hp;
      let next = Math.max(0, p.hp - dealt);
      if (next <= 0 && p.traps.some(t => t.id === 'trap_sub')) {
        consumeTrap(g, p, 'trap_sub');
        next = Math.min(p.maxHp, 3);
        sub = true;
      }
      p.hp = next;
      g.stats.hpLost += Math.max(0, oldHp - p.hp);
    }
    g.events.push({
      type: 'playerDamage', player: p.id, amount: dealt, blocked: blocked,
      hp: p.hp, maxHp: p.maxHp, shield: p.shield, src: src,
    });
    if (sub) g.events.push({ type: 'trapTrigger', player: p.id, trap: 'trap_sub', hp: p.hp });
    if (p.hp <= 0) {
      p.down = true;
      p.discard.push.apply(p.discard, p.hand);
      p.hand = [];
      g.events.push({ type: 'down', player: p.id });
      // 年兽已被这一击的同一次陷阱打死（phase 已是 won）时，不再把结局翻成 lost
      if (g.phase === 'playing' && !alivePlayers(g).length) {
        g.phase = 'lost';
        g.events.push({ type: 'lose', reason: 'down' });
      }
    }
    return true;
  }

  function revealIntent(g, byId) {
    if (g.boss.revealed) return;
    g.boss.revealed = true;
    const it = g.boss.intent;
    g.events.push({ type: 'reveal', intent: it.type, value: it.value, target: it.target, by: byId });
  }

  function applyFieldStart(g) {
    if (!g.field) return;
    if (g.field.id === 'lanternst') {
      for (const q of g.players) if (!q.down) addShield(g, q, 1, 'field:lanternst');
    } else if (g.field.id === 'fair') {
      for (const q of g.players) if (!q.down) drawCards(g, q, 1);
    }
  }

  // 条件牌判定：看的是出牌那一刻的局面
  function evalCond(g, p, target, cond) {
    switch (cond) {
      case 'firstAttack': return g.stats.turnAttacks === 0;
      case 'targetLow': return !!target && target.hp <= Math.ceil(target.maxHp / 2);
      case 'targetLow10': return !!target && target.hp <= 10;
      case 'bossLow': return g.boss.hp * 2 <= g.boss.maxHp;
      case 'notLeader': return g.players.some(q => q.id !== p.id && q.score > p.score);
      case 'leading': return g.players.every(q => q.id === p.id || q.score <= p.score);
      case 'notSingle': {
        if (g.form === 'twin') {
          const sub = g.boss.candidates[1 - g.boss.realIndex];
          return !SINGLE_TARGET[g.boss.intent.type] && !(sub && SINGLE_TARGET[sub.type]);
        }
        return !SINGLE_TARGET[g.boss.intent.type];
      }
      case 'revealed': return !!g.boss.revealed;
      case 'hasField': return !!g.field;
      default: return false;
    }
  }

  // 条件牌效果（ok / fail 两套都走这里；字段：dmg/shield/heal/draw/energy/buff）
  function applyCondEffect(g, p, target, eff, cardId) {
    if (!eff) return;
    if (eff.dmg) damageBoss(g, eff.dmg, cardId, p.id);
    if (eff.shield) addShield(g, target || p, eff.shield, cardId);
    if (eff.heal) healPlayer(g, target || p, eff.heal, p.id);
    if (eff.draw) drawCards(g, p, eff.draw);
    if (eff.energy) {
      p.energy += eff.energy;
      g.events.push({ type: 'energy', player: p.id, energy: p.energy });
    }
    if (eff.buff) {
      p.atkBonus += eff.buff.atk;
      g.events.push({ type: 'buff', player: p.id, atk: p.atkBonus });
    }
  }

  // 联动词（v7）：同流派本回合已出过之后，再出的牌触发 def.link 的额外效果；dmg 在伤害公式里并入，这里结算其余字段
  function schoolLink(g, p, target, def, linked) {
    if (!linked || !def.link) return false;
    const lk = def.link;
    let any = false;
    if (lk.shield) {
      if (def.target === 'all') {
        for (const q of g.players) if (!q.down) addShield(g, q, lk.shield, 'link:' + def.id);
      } else {
        addShield(g, target || p, lk.shield, 'link:' + def.id);
      }
      any = true;
    }
    if (lk.heal) { healPlayer(g, target || p, lk.heal, p.id); any = true; }
    if (lk.draw) { drawCards(g, p, lk.draw); any = true; }
    if (lk.energy) {
      p.energy += lk.energy;
      g.events.push({ type: 'energy', player: p.id, energy: p.energy });
      any = true;
    }
    if (lk.atk) {
      p.atkBonus += lk.atk;
      g.events.push({ type: 'buff', player: p.id, atk: p.atkBonus });
      any = true;
    }
    if (lk.score) { p.score += lk.score; any = true; }
    if (any) {
      g.events.push({ type: 'link', player: p.id, school: def.school, schoolName: schoolName(def.school), id: def.id, name: def.name });
    }
    return any;
  }

  // 打出一张牌：handIndex 为当前行动玩家手牌下标；targetIdx 对「任一友方 / 任一对手」牌必填
  function playCard(g, handIndex, targetIdx) {
    if (!canPlay(g, handIndex, targetIdx)) return false;
    const p = g.players[g.turn];
    const card = p.hand[handIndex];
    const def = CARDS[card.id];
    const target = (def.target === 'ally' || def.target === 'rival') ? targetOf(g, p, def, targetIdx) : null;
    // 流派联动（v7）：出牌前看本回合是否已有同流派牌；这张出掉后记上（每流派每回合第一次不触发）
    const linked = !!(def.school && p.schoolUsed && p.schoolUsed[def.school]);
    if (def.school) { p.schoolUsed = p.schoolUsed || {}; p.schoolUsed[def.school] = true; }

    p.energy -= def.cost;
    p.hand.splice(handIndex, 1);
    p.discard.push(card);
    g.stats.cardsPlayed++;
    p.stats.cardsPlayed++;
    g.stats.turnCards++;
    if (g.stats.turnCards > g.stats.maxTurnCards) g.stats.maxTurnCards = g.stats.turnCards;
    if (COUNTER[card.id]) {
      g.stats[COUNTER[card.id]]++;
      p.stats[COUNTER[card.id]]++;
    }
    if (def.cat === '攻') {
      g.stats.attackCards++;
      p.stats.attackCards++;
      g.stats.turnAttacks++;
      p.stats.turnAttacks++;
      if (g.stats.turnAttacks > g.stats.maxTurnAttacks) g.stats.maxTurnAttacks = g.stats.turnAttacks;
      if (p.stats.turnAttacks > p.stats.maxTurnAttacks) p.stats.maxTurnAttacks = p.stats.turnAttacks;
    }
    if (INTERRUPT_IDS[card.id]) {
      g.stats.interrupts++;
      p.stats.interrupts++;
    }
    const targetLabel = target ? target.id : (def.target === 'boss' ? 'boss' : def.target === 'all' ? 'all' : p.id);
    g.events.push({ type: 'play', player: p.id, id: card.id, name: def.name, cat: def.cat, target: targetLabel, school: def.school || '', linked: !!(linked && def.link) });

    // 条件牌：按出牌那一刻的局面判条件，成立走 ok 一套，不成立走 fail 一套
    if (def.cond) {
      const passed = evalCond(g, p, target, def.cond);
      if (passed) {
        g.stats.condPasses++;
        p.stats.condPasses++;
      }
      g.events.push({ type: 'cond', player: p.id, id: card.id, cond: def.cond, pass: passed });
      const eff = passed ? def.ok : def.fail;
      if (linked && def.link && def.link.dmg) {
        applyCondEffect(g, p, target, Object.assign({}, eff, { dmg: (eff.dmg || 0) + def.link.dmg }), card.id);
        g.events.push({ type: 'link', player: p.id, school: def.school, schoolName: schoolName(def.school), id: card.id, name: def.name });
      } else {
        applyCondEffect(g, p, target, eff, card.id);
      }
      schoolLink(g, p, target, def, linked);
      return true;
    }

    // 陷阱：盖到自己的陷阱区（不进弃牌堆）
    if (def.trap) {
      p.discard.pop();
      p.traps.push(card);
      g.stats.trapSets++;
      g.events.push({ type: 'trapSet', player: p.id, trap: def.trap, count: p.traps.length });
      schoolLink(g, p, target, def, linked);
      return true;
    }
    // 场地：全场唯一，替换旧的
    if (def.field) {
      const old = g.field ? g.field.id : null;
      g.field = { id: def.field, uid: card.uid, by: p.id };
      g.stats.fieldsPlayed++;
      g.events.push({ type: 'field', id: def.field, by: p.id, replaced: old });
      schoolLink(g, p, target, def, linked);
      return true;
    }
    // 装备：每人 1 件，替换时旧装备回到原主人的弃牌堆
    if (def.equip) {
      p.discard.pop();
      const pt = target || p;
      if (pt.equip) {
        const oldOwner = g.players[pt.equip.by] || pt;
        oldOwner.discard.push({ id: pt.equip.id, uid: pt.equip.uid });
      }
      pt.equip = { id: def.equip, uid: card.uid, by: p.id };
      g.stats.equipsPlayed++;
      g.events.push({ type: 'equip', player: pt.id, id: def.equip, by: p.id });
    }

    // 攻击：基础伤害 + 爆竹摊 + 桃木剑 + 本回合攻击加成 + 雷公炮条件
    if (def.dmg) {
      let amount = def.dmg;
      if (g.field && g.field.id === 'stall') amount += 1;
      if (p.equip && p.equip.id === 'sword') amount += 1;
      if (p.atkBonus) amount += p.atkBonus;
      if (def.condCharge && hasCharge(g)) amount += def.condCharge;
      if (linked && def.link && def.link.dmg) {
        amount += def.link.dmg;
        g.events.push({ type: 'link', player: p.id, school: def.school, schoolName: schoolName(def.school), id: card.id, name: def.name });
      }
      damageBoss(g, amount, card.id, p.id);
    }
    if (def.shield) {
      if (def.target === 'all') {
        for (const q of g.players) if (!q.down) addShield(g, q, def.shield, card.id);
      } else {
        addShield(g, target, def.shield, card.id);
      }
    }
    if (def.heal) healPlayer(g, target, def.heal, p.id);
    if (def.draw) drawCards(g, p, def.draw);
    if (def.energy) {
      p.energy += def.energy;
      g.events.push({ type: 'energy', player: p.id, energy: p.energy });
    }
    if (def.buff) {
      p.atkBonus += def.buff.atk;
      g.events.push({ type: 'buff', player: p.id, atk: p.atkBonus });
    }
    if (def.reveal) revealIntent(g, p.id);
    if (def.target !== 'rival') schoolLink(g, p, target, def, linked);

    // 发现牌：生成三选一（随后由玩家 chooseDiscover 选一张；不选就结束回合会自动选第一张）
    if (def.discover) {
      const pool = [];
      for (const id in CARDS) {
        if (id === card.id) continue;
        if (g.playerCount === 1 && soloBlocked(id)) continue;
        pool.push(id);
      }
      const opts = [];
      for (let k = 0; k < def.discover && pool.length; k++) {
        const j = Math.floor(rngNext(g) * pool.length);
        opts.push(pool.splice(j, 1)[0]);
      }
      p.discover = opts;
      g.stats.discoveries++;
      p.stats.discoveries++;
      g.events.push({ type: 'discover', player: p.id, options: opts.slice() });
    }

    // 对手牌：空城计（盖牌）或手牌里的反制牌可以把它整个作废
    if (def.target === 'rival') {
      let nullified = false;
      if (target.traps.some(t => t.id === 'trap_city')) {
        consumeTrap(g, target, 'trap_city');
        target.score += 2;
        g.events.push({ type: 'trapTrigger', player: target.id, trap: 'trap_city', by: p.id, bonus: 2 });
        nullified = true;
      }
      if (!nullified) {
        // 反制牌握在手里自动生效：优先「回敬」，其次任意反制牌
        let hit = target.hand.findIndex(c => c.id === 'reflect');
        if (hit < 0) hit = target.hand.findIndex(c => CARDS[c.id] && CARDS[c.id].counter);
        if (hit >= 0) {
          const cc = target.hand.splice(hit, 1)[0];
          target.discard.push(cc);
          const cdef = CARDS[cc.id];
          if (COUNTER[cc.id]) { g.stats[COUNTER[cc.id]]++; target.stats[COUNTER[cc.id]]++; }
          g.events.push({ type: 'counter', player: target.id, by: p.id, card: cc.id, name: cdef.name, against: card.id });
          if (cdef.counter === 'steal') {
            const n = Math.min(1, Math.max(0, p.score));
            if (n > 0) { p.score -= n; target.score += n; }
            g.events.push({ type: 'counterSteal', from: target.id, to: p.id, amount: n });
          }
          nullified = true;
        }
      }
      if (!nullified) {
        if (def.status === 'trip') {
          target.energyPenalty = Math.min(5, target.energyPenalty + 1);
          g.events.push({ type: 'trip', from: p.id, to: target.id });
        }
        if (def.steal) {
          const n = Math.min(def.steal, Math.max(0, target.score));
          target.score -= n;
          p.score += n;
          p.stats.stolen += n;
          g.events.push({ type: 'steal', from: p.id, to: target.id, amount: n });
        }
        if (def.divert) {
          const it = g.boss.intent;
          if (SINGLE_TARGET[it.type]) {
            it.target = target.id;
            g.events.push({ type: 'divert', from: p.id, to: target.id, intent: it.type });
          }
          if (g.form === 'twin') {
            const sub = g.boss.candidates[1 - g.boss.realIndex];
            if (sub && SINGLE_TARGET[sub.type]) {
              sub.target = target.id;
              g.events.push({ type: 'divert', from: p.id, to: target.id, intent: sub.type, sub: true });
            }
          }
          revealIntent(g, p.id);
        }
        schoolLink(g, p, target, def, linked);
      }
    }
    return true;
  }

  // 发现三选一：把选中的那张加入当前玩家手牌（发现牌本身已付费并进弃牌堆）
  function chooseDiscover(g, idx) {
    if (!g || g.phase !== 'playing') return false;
    const p = g.players[g.turn];
    if (!p || !Array.isArray(p.discover) || !p.discover.length) return false;
    const i = idx | 0;
    if (i < 0 || i >= p.discover.length) return false;
    const id = p.discover[i];
    p.hand.push({ id: id, uid: ++g.uid });
    p.discover = null;
    g.events.push({ type: 'discoverPick', player: p.id, id: id, name: CARDS[id] ? CARDS[id].name : id });
    return true;
  }

  // 双头年两候选都生效：真意图或副意图是蓄力都算「蓄力」（雷公炮条件）
  function hasCharge(g) {
    const b = g.boss;
    if (b.intent && b.intent.type === 'charge') return true;
    if (g.form === 'twin') {
      const sub = b.candidates[1 - b.realIndex];
      if (sub && sub.type === 'charge') return true;
    }
    return false;
  }

  // 年兽执行一个意图；scale=0.5 时伤害/数值向下取整（双头年的副意图）
  function bossAct(g, it, scale) {
    const value = it.type === 'charge' ? 0 : Math.floor(it.value * scale);
    if (it.type === 'roar') {
      // 静音符：任一存活福娃盖着就挡下这次怒吼（消耗一张，全员免伤）
      let quiet = null;
      for (const q of g.players) if (!q.down && q.traps.some(t => t.id === 'sec_quiet')) { quiet = q; break; }
      if (quiet) {
        consumeTrap(g, quiet, 'sec_quiet');
        g.events.push({ type: 'trapTrigger', player: quiet.id, trap: 'sec_quiet', value: value });
        return;
      }
      for (const q of g.players) {
        if (g.phase !== 'playing') break;
        if (!q.down) damagePlayer(g, q, value, 'roar');
      }
    } else if (it.type === 'charge') {
      g.events.push({ type: 'bossCharge', value: 0 });
      // 截胡炮：年兽蓄力结算时，盖着它的福娃各对它 8 伤
      for (const q of g.players) {
        if (g.phase !== 'playing') break;
        if (!q.down && q.traps.some(t => t.id === 'sec_charge')) {
          consumeTrap(g, q, 'sec_charge');
          g.events.push({ type: 'trapTrigger', player: q.id, trap: 'sec_charge', value: 8 });
          damageBoss(g, 8, 'sec_charge', q.id);
        }
      }
    } else {
      let t = g.players[it.target];
      if (!t || t.down) {
        const ai = randomAlive(g);
        t = ai >= 0 ? g.players[ai] : null;
      }
      if (t) damagePlayer(g, t, value, it.type);
    }
  }

  // 贪吃年：每轮结束偷走岁数最高者 2 岁，并回复等量凶气（不超过上限）
  function gluttonSteal(g) {
    if (g.form !== 'glutton') return;
    const alive = alivePlayers(g);
    if (!alive.length) return;
    let best = alive[0];
    for (const q of alive) if (q.score > best.score) best = q;
    const stole = Math.min(GLUTTON_STEAL, Math.max(0, best.score));
    if (stole <= 0) return;
    best.score -= stole;
    const before = g.boss.hp;
    g.boss.hp = Math.min(g.boss.maxHp, g.boss.hp + stole);
    g.events.push({ type: 'glutton', player: best.id, stole: stole, hp: g.boss.hp, healed: g.boss.hp - before });
  }

  function bossTurn(g) {
    const b = g.boss;
    const it = b.intent;
    g.events.push({ type: 'bossTurn', intent: it.type, value: it.value, target: it.target, revealed: b.revealed });
    bossAct(g, it, 1);
    if (g.phase !== 'playing') return;
    // 双头年：另一个候选意图也生效，半效向下取整（单人时按 1/3 折算，见 SOLO_HP_BONUS 注释）
    if (g.form === 'twin') {
      const sub = b.candidates[1 - b.realIndex];
      if (sub) {
        const sole = g.playerCount === 1;
        const sv = sub.type === 'charge' ? 0 : Math.floor(sub.value / (sole ? 3 : 2));
        g.events.push({ type: 'bossTurn', intent: sub.type, value: sv, target: sub.target, revealed: b.revealed, sub: true });
        bossAct(g, sub, sole ? 1 / 3 : 0.5);
        if (g.phase !== 'playing') return;
      }
    }
    // 贪吃年：每轮结束偷岁
    gluttonSteal(g);
    if (g.phase !== 'playing') return;
    if (g.round >= g.deadline) {
      g.phase = 'lost';
      g.events.push({ type: 'lose', reason: 'deadline' });
      return;
    }
    g.round++;
    for (const q of g.players) {
      q.shield = 0;
      q.energy = 0;
    }
    rollBossIntent(g);
    applyFieldStart(g);
    const first = firstAliveFrom(g, 0);
    if (first < 0) {
      g.phase = 'lost';
      g.events.push({ type: 'lose', reason: 'down' });
      return;
    }
    beginTurn(g, first);
  }

  function endTurn(g) {
    if (!g || g.phase !== 'playing') return false;
    const p = g.players[g.turn];
    if (!p || p.down) return false;
    if (p.discover && p.discover.length) chooseDiscover(g, 0);
    if (p.hand.length) {
      p.discard.push.apply(p.discard, p.hand);
      p.hand = [];
    }
    g.events.push({ type: 'endTurn', player: p.id });
    let next = -1;
    for (let i = g.turn + 1; i < g.players.length; i++) {
      if (!g.players[i].down) { next = i; break; }
    }
    if (next >= 0) {
      beginTurn(g, next);
      return true;
    }
    bossTurn(g);
    return true;
  }

  // 调试/测试用（绕过铁甲，直接判胜）
  function debugWin(g) { if (g && g.phase === 'playing') damageBoss(g, g.boss.hp + 999, 'debug', -1, true); }
  function debugLose(g) {
    if (!g || g.phase !== 'playing') return;
    for (const q of g.players) {
      if (q.down) continue;
      q.shield = 0; q.hp = 1; q.traps = [];
      damagePlayer(g, q, 999, 'debug');
      if (g.phase !== 'playing') break;
    }
  }
  // 测试/E2E 用：把本轮意图强制成某一种（不改变候选/真伪显示，调用方自行决定是否 reveal）
  function forceIntent(g, type, targetIdx) {
    if (!g) return;
    const it = makeIntent(g, type);
    if ((type === 'swipe' || type === 'slam') && targetIdx !== undefined && targetIdx !== null) it.target = targetIdx | 0;
    g.boss.candidates = [it, makeIntent(g, type === 'charge' ? 'roar' : 'charge')];
    g.boss.realIndex = 0;
    g.boss.intent = g.boss.candidates[0];
    g.boss.revealed = false;
    g.boss.bothReal = (g.form === 'twin');
  }

  root.NianCore = {
    MAX_PLAYERS: MAX_PLAYERS, PLAYER_HP: PLAYER_HP, ENERGY_MAX: ENERGY_MAX, HAND_DRAW: HAND_DRAW,
    SOLO_HP_BONUS: SOLO_HP_BONUS, SOLO_DRAW_BONUS: SOLO_DRAW_BONUS, SOLO_SHORT_HP_MUL: SOLO_SHORT_HP_MUL,
    HAND_LIMIT: HAND_LIMIT, MAX_LEVEL: MAX_LEVEL, LAST_HIT_BONUS: LAST_HIT_BONUS, STEAL_AMOUNT: STEAL_AMOUNT,
    MAX_TRAPS: MAX_TRAPS, MAX_EQUIP: MAX_EQUIP,
    MIN_DECK: MIN_DECK, MAX_DECK: MAX_DECK, MAX_COPIES: MAX_COPIES, validateDeck: validateDeck, soloBlocked: soloBlocked,
    FORMS: FORMS, FORM_SPAN: FORM_SPAN, ARMOR_CAP: ARMOR_CAP, GLUTTON_STEAL: GLUTTON_STEAL,
    ARMOR_HP_MUL: ARMOR_HP_MUL, GLUTTON_HP_OFFSET: GLUTTON_HP_OFFSET, TWIN_HP_MUL: TWIN_HP_MUL, SHORT_DEADLINE_DIV: SHORT_DEADLINE_DIV, formFor: formFor,
    CARDS: CARDS, DECK_SOLO: DECK_SOLO, DECK_MULTI: DECK_MULTI, deckFor: deckFor,
    SCHOOLS: SCHOOLS, SCHOOL_CORE: SCHOOL_CORE, schoolTag: schoolTag, schoolName: schoolName, linkText: linkText, recommendDeck: recommendDeck,
    FIELD_DESC: FIELD_DESC, EQUIP_DESC: EQUIP_DESC, TRAP_DESC: TRAP_DESC,
    INTENT_NAMES: INTENT_NAMES, INTENT_WEIGHTS: INTENT_WEIGHTS, intentHint: intentHint,
    levelParams: levelParams, createGame: createGame, canPlay: canPlay, playCard: playCard, endTurn: endTurn,
    drawCards: drawCards, revealIntent: revealIntent, chooseDiscover: chooseDiscover, forceIntent: forceIntent,
    debugWin: debugWin, debugLose: debugLose,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
