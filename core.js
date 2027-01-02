/* 年兽牌 · 除夕守岁（抢岁版 v13 · 手牌保留＋年兽牌组扩充＋五行） —— 核心逻辑（无 DOM，可在 Node 里用 vm 测试）
 * 1–4 人同屏合作打年兽：凶气打光全队过关，但每人各记「岁」；多人可相互拆台；到 deadline 年兽进村全员输。
 * v5：年兽形态（每 3 年换一种，5 种循环，带凶气补偿）。
 * v6（C 案）：盖牌 3 张 / 反制 2 张 / 开福袋三选一 / 意图条件提示。
 * v7（B 案·流派）：44 张牌分 4 流派（爆·守·机·岁）；每张牌带 school，核心牌带「联」动词（def.link）——
 * 本回合已出过同流派牌后再出同流派牌，联动词触发（dmg 并入同一次伤害，其余出牌后结算）；recommendDeck 按流派推荐 30 张。
 * v12（C1·回合内交替行动）：一轮一个共享行动阶段——出攻击牌/伤害条件牌/宣布结束＝战斗行动（全员各行动一次后年兽行动，每轮 2 次均分意图），其余＝快速行动（可连出）。
 * v13（苍云试玩反馈）：手牌保留到下一轮、上限 5、每轮开始自动抽 2；年兽牌组 18 张 6 种（加破盾/偷岁）；四派五行相生相克（顺位相生抽 1、对位相克 +1 岁）。
 * v13.1（补平衡，苍云选 D）：五行相生时另 +1 力气。
 * v13.2（苍云试玩 v13.1 反馈）：开局随机发 4 张手牌（首轮抽 2＋额外抽 2；之后每轮仍抽 2）。
 * 纯逻辑，无定时器、无外部随机（内置 LCG，seed 固定可复现）。
 */
(function (root) {
  'use strict';

  const MAX_PLAYERS = 4;
  const PLAYER_HP = 30;
  const ENERGY_MAX = 3;
  const HAND_DRAW = 2;      // v13：每轮开始自动抽 2 张（手牌保留到下一轮，不弃）
  const HAND_LIMIT = 5;     // v13：手牌上限 5（原 8）
  const OPENING_BONUS = 2;  // v13.2：开局额外抽 2（首轮 beginRound 抽 2＋这 2＝开局 4 张手牌；之后每轮仍抽 2）
  const MAX_LEVEL = 30;
  const LAST_HIT_BONUS = 5;
  const STEAL_AMOUNT = 2;
  const MAX_TRAPS = 2;
  const MAX_EQUIP = 1;
  const MAX_SUMMONS = 3; // v19.2 召唤物：每人召唤区最多 3 个
  // 单人补偿（v8.1 平衡，sim 实测调）：1 人时年兽只盯一个人，7 年起胜率断崖、10–15 年打不过 → 单人开局灯火 +10、
  // 每回合多抽 1 张；短更年单人凶气 ×0.6；双头年单人副意图按 1/3 折算（多人半效不变）。
  const SOLO_HP_BONUS = 10;
  const SOLO_DRAW_BONUS = 0; // v13：每轮统一抽 2（原单人多抽 1 已取消，保留常量导出）
  const SOLO_SHORT_HP_MUL = 0.6;
  // 自定义卡组（卡组仓库）规则
  const MIN_DECK = 15;
  const MAX_DECK = 35;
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

  // v21：年兽牌组——年兽和福娃一样有整副牌（攻/护/术/场/装/隐/召 七类）：
  // 攻/护/术 打出即结算；场→年兽场地牌区、装→年兽装备区、隐→年兽阴影牌区（盖牌）、召→年兽召唤物区（最多 3 个）。
  const BOSS_CARDS = {
    // v21.4：年兽牌一律不对外显示牌名（苍云「意图名也去掉」），只用类别名
    swipe: { id: 'swipe', name: '攻击', art: '拍', group: '攻', kind: 'attack' },
    roar: { id: 'roar', name: '攻击', art: '吼', group: '攻', kind: 'attack' },
    slam: { id: 'slam', name: '攻击', art: '撞', group: '攻', kind: 'attack' },
    pierce: { id: 'pierce', name: '攻击', art: '破', group: '攻', kind: 'attack' },
    snatch: { id: 'snatch', name: '攻击', art: '偷', group: '攻', kind: 'attack' },
    guard: { id: 'guard', name: '护盾', art: '护', group: '护', kind: 'shield' },
    charge: { id: 'charge', name: '法术', art: '蓄', group: '术', kind: 'charge' },
    // v21.3：非攻击类的年兽牌不对外显示牌名（苍云：年兽卡牌上不要出现「年鼓」「獠牙」这类词），只用类别名
    fog: { id: 'fog', name: '场地', art: '雾', group: '场', kind: 'field' },
    altar: { id: 'altar', name: '场地', art: '祭', group: '场', kind: 'field' },
    hide: { id: 'hide', name: '装备', art: '皮', group: '装', kind: 'equip' },
    fang: { id: 'fang', name: '装备', art: '牙', group: '装', kind: 'equip' },
    trapbite: { id: 'trapbite', name: '盖牌', art: '咬', group: '隐', kind: 'trap' },
    trapcurse: { id: 'trapcurse', name: '盖牌', art: '晦', group: '隐', kind: 'trap' },
    imp: { id: 'imp', name: '召唤物', art: '犊', group: '召', kind: 'summon' },
    ghost: { id: 'ghost', name: '召唤物', art: '鬼', group: '召', kind: 'summon' },
    drum: { id: 'drum', name: '召唤物', art: '鼓', group: '召', kind: 'summon' },
  };
  const INTENT_NAMES = { swipe: '攻击', roar: '攻击', charge: '法术', slam: '攻击', pierce: '攻击', snatch: '攻击',
    guard: '护盾', fog: '场地', altar: '场地', hide: '装备', fang: '装备',
    trapbite: '盖牌', trapcurse: '盖牌', imp: '召唤物', ghost: '召唤物', drum: '召唤物' };
  const INTENT_WEIGHTS = { swipe: 6, roar: 4, slam: 3, charge: 2, pierce: 2, snatch: 1 };
  // 年兽卡组（v21，E4 平衡版）：26 张 16 种——攻 15（拍击×6/怒吼×4/冲撞×3/破盾×1/偷岁×1）、护 1（铁布衫×1）、术 1（蓄力×1）、
  // 场 2（弥天雾/荒年祭坛）、装 2（铁皮/獠牙）、隐 2（反咬/晦气）、召 3（小年兽/岁鬼/年鼓）。
  // 每轮从年兽牌库抽 2 张当候选（可为同类型），随机一张是真意图；上轮 2 张候选进弃牌堆，牌库抽空洗回弃牌。
  // 平衡依据（2027-01-02，v21-grid10.cjs，同 bot 90 种子 lv1）：E4-noONCE 78/90=87%，种子 1001 第 7 轮胜；v20 旧核 38/40=95%。
  const BOSS_DECK = ['swipe', 'swipe', 'swipe', 'swipe', 'swipe', 'swipe',
    'roar', 'roar', 'roar', 'roar', 'slam', 'slam', 'slam', 'pierce', 'snatch',
    'guard', 'charge', 'fog', 'altar', 'hide', 'fang', 'trapbite', 'trapcurse', 'imp', 'ghost', 'drum'];
  const SINGLE_TARGET = { swipe: 1, slam: 1 };
  // 回合内交替行动（v12）：年兽每轮最多行动 BOSS_ACTIONS 次，每次按意图均分（合计＝旧一轮全值）。
  const BOSS_ACTIONS = 2;
  // ---------- v22（炉石研究 10 条建议全落）----------
  // 1 意图透明度分层：重击（slam）公开预告；隐藏的单体攻击 ≤ 1/3 血
  const HIDDEN_HIT_FRAC = 3;
  // 2 半血狂暴阶段：凶气 ≤ 一半 → 清场 + 换狂暴意图池 + 年兽攻击 +1（一局一次）
  const RAGE_POOL = ['swipe', 'swipe', 'swipe', 'slam', 'slam', 'slam', 'slam', 'roar', 'roar', 'roar', 'pierce', 'pierce', 'charge', 'snatch'];
  const RAGE_RULE = '狂暴：年兽每次攻击 +1；意图改抽狂暴池（重击更多）';
  // 3 非血线胜利：连续 GUARD_WIN_ROUNDS 轮无人掉灯火 → 「守岁成功」提前获胜
  const GUARD_WIN_ROUNDS = 3;
  // 4 行动次数预告：第 21 年起年兽每轮行动 3 次（界面提前写明）
  const BOSS_ACTIONS_LATE_FROM = 21;
  const BOSS_ACTIONS_LATE = 3;
  // 10 资源预算：3 力气/轮 × 11 轮 = 33 点总预算；攻牌 ≈ 1.8 伤/力气、守牌 ≈ 2 盾/力气是上限，超线牌必须带限制（once＝每回合限 1 次 / 条件触发 / 0 费带限制）
  const RESOURCE_BUDGET = { energyPerTurn: ENERGY_MAX, rounds: 11, atkPerEnergy: 1.8, guardPerEnergy: 2.0 };
  // ---------- v23：岁变真资源（苍云 21:11「这个岁有啥用啊」→ 选 A「岁高加伤/换力气」）----------
  const SUI_DMG_STEP = 5;      // 每 5 岁，对年兽伤害 +1
  const SUI_DMG_CAP = 3;       // 岁加成最多 +3
  const SUI_ENERGY_COST = 5;   // 花 5 岁 → 力气 +1（每回合 1 次）
  const SUI_ENERGY_GAIN = 1;
  function suiBonus(p) {
    if (!p) return 0;
    return Math.min(SUI_DMG_CAP, Math.floor(Math.max(0, p.score || 0) / SUI_DMG_STEP));
  }
  function suiExchange(g) {
    if (!g || g.phase !== 'playing') return false;
    const p = g.players[g.turn];
    if (!p || p.down || p.passed) return false;
    if (p.suiExchangeRound === g.round) return false;
    if ((p.score || 0) < SUI_ENERGY_COST) return false;
    p.score -= SUI_ENERGY_COST;
    p.energy += SUI_ENERGY_GAIN;
    p.suiExchangeRound = g.round;
    g.events.push({ type: 'suiEnergy', player: p.id, cost: SUI_ENERGY_COST, gain: SUI_ENERGY_GAIN, score: p.score, energy: p.energy });
    return true;
  }
  function bossActionsFor(level) {
    return (Math.floor(level || 1) >= BOSS_ACTIONS_LATE_FROM) ? BOSS_ACTIONS_LATE : BOSS_ACTIONS;
  }
  const MAX_BOSS_TRAPS = 2;    // v21：年兽阴影牌区最多 2 张盖牌
  const MAX_BOSS_SUMMONS = 3;  // v21：年兽召唤物区最多 3 个

  const CARDS = {
    // ---------- 攻击牌（攻） ----------
    firecracker: { id: 'firecracker', name: '鞭炮', art: '鞭', cat: '攻', cost: 1, target: 'boss', dmg: 4, once: true, desc: '造成 4 点伤害（每回合限 1 次）' },
    double: { id: 'double', name: '双响', art: '响', cat: '攻', cost: 2, target: 'boss', dmg: 9, once: true, desc: '造成 9 点伤害（每回合限 1 次）' },
    rocket: { id: 'rocket', name: '窜天猴', art: '窜', cat: '攻', cost: 1, target: 'boss', dmg: 3, draw: 1, once: true, desc: '造成 3 点伤害，抽 1 张（每回合限 1 次）' },
    kick: { id: 'kick', name: '二踢脚', art: '踢', cat: '攻', cost: 0, target: 'boss', dmg: 2, once: true, desc: '免费，造成 2 点伤害（0 费，每回合限 1 次）' },
    thunder: { id: 'thunder', name: '雷公炮', art: '雷', cat: '攻', cost: 2, target: 'boss', dmg: 7, condCharge: 4, once: true, desc: '造成 7 点伤害；对方强化时再 +4（每回合限 1 次）' },
    rain: { id: 'rain', name: '爆竹雨', art: '雨', cat: '攻', cost: 3, target: 'boss', dmg: 12, once: true, desc: '造成 12 点伤害（每回合限 1 次）' },
    chain: { id: 'chain', name: '连环炮', art: '环', cat: '攻', cost: 2, target: 'boss', dmg: 7, once: true, desc: '造成 7 点伤害（每回合限 1 次）' },
    borrow: { id: 'borrow', name: '借火', art: '借', cat: '攻', cost: 1, target: 'boss', dmg: 2, buff: { atk: 1 }, once: true, desc: '2 点伤害；本回合你的攻击牌 +1（每回合限 1 次）' },
    // ---------- 防御牌（防） ----------
    redpaper: { id: 'redpaper', name: '红纸', art: '纸', cat: '防', cost: 1, target: 'ally', shield: 5, once: true, desc: '一名福娃获得 5 点护盾（每回合限 1 次）' },
    cake: { id: 'cake', name: '年糕', art: '糕', cat: '防', cost: 1, target: 'ally', heal: 3, once: true, desc: '一名福娃回复 3 点灯火（每回合限 1 次）' },
    door: { id: 'door', name: '门神', art: '门', cat: '防', cost: 2, target: 'ally', shield: 8, once: true, desc: '一名福娃获得 8 点护盾（每回合限 1 次）' },
    lantern: { id: 'lantern', name: '灯会', art: '灯', cat: '防', cost: 2, target: 'all', shield: 3, desc: '所有存活福娃 +3 点护盾' },
    spring: { id: 'spring', name: '回春汤', art: '汤', cat: '防', cost: 2, target: 'ally', heal: 5, once: true, desc: '一名福娃回复 5 点灯火（每回合限 1 次）' },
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
    sec_ward: { id: 'sec_ward', name: '守岁符', art: '守', cat: '秘', cost: 1, target: 'self', trap: 'sec_ward', desc: '盖牌：本轮年兽每次行动对你造成的伤害都减半（向上取整）' },
    sec_charge: { id: 'sec_charge', name: '截胡炮', art: '截', cat: '秘', cost: 1, target: 'self', trap: 'sec_charge', desc: '盖牌：年兽本轮若强化，强化时对它造成 8 点伤害（否则继续盖着）' },
    sec_quiet: { id: 'sec_quiet', name: '静音符', art: '静', cat: '秘', cost: 2, target: 'self', trap: 'sec_quiet', desc: '盖牌：年兽本轮第一次群攻时触发，本轮它的群攻全部被挡下' },
    // ---------- 反制牌（反，v6，多人专属）—— 握在手里自动生效，不耗力气 ----------
    negate: { id: 'negate', name: '无懈', art: '挡', cat: '反', cost: 0, target: 'self', counter: 'cancel', desc: '反制：对手对你打出拆台牌时自动弃掉，令其无效' },
    reflect: { id: 'reflect', name: '回敬', art: '敬', cat: '反', cost: 0, target: 'self', counter: 'steal', desc: '反制：对手对你打出拆台牌时自动弃掉，令其无效并反偷 1 岁' },
    // ---------- 干扰牌（扰，多人牌组才有） ----------
    trip: { id: 'trip', name: '绊脚', art: '绊', cat: '扰', cost: 1, target: 'rival', status: 'trip', desc: '指定对手下回合力气 −1' },
    steal: { id: 'steal', name: '窃岁', art: '窃', cat: '扰', cost: 1, target: 'rival', steal: 2, desc: '偷对手 2 岁（不够就偷到 0）' },
    divert: { id: 'divert', name: '引祸', art: '祸', cat: '扰', cost: 2, target: 'rival', divert: 1, desc: '翻开意图；单体重击改打指定对手' },
    // ---------- 召唤物牌（召，v19.2）—— 打出占召唤物区一格，每轮开始自动动一次，撑到周期尽 ----------
    pet_kid: { id: 'pet_kid', name: '小福娃', art: '娃', cat: '召', cost: 1, target: 'self', summon: { atk: 2, cycles: 2 }, once: true, desc: '召唤：每轮开始对年兽 2 伤，撑 2 轮（每回合限 1 次）' },
    pet_fire: { id: 'pet_fire', name: '爆竹偶', art: '偶', cat: '召', cost: 2, target: 'self', summon: { atk: 4, cycles: 2 }, once: true, desc: '召唤：每轮开始对年兽 4 伤，撑 2 轮（每回合限 1 次）' },
    pet_guard: { id: 'pet_guard', name: '守岁童', art: '童', cat: '召', cost: 2, target: 'self', summon: { shield: 2, cycles: 3 }, once: true, desc: '召唤：每轮开始所有福娃 +2 盾，撑 3 轮（每回合限 1 次）' },
    // ---------- 条件牌（条）：条件成立 / 不成立两套效果，出牌时按当前局面判 ----------
    openfire: { id: 'openfire', name: '开门炮', art: '开', cat: '条', cost: 1, target: 'boss', cond: 'firstAttack', ok: { dmg: 8 }, fail: { dmg: 2 }, desc: '本回合还没出过攻击牌（含伤害条件牌）：8 伤；否则 2 伤' },
    charcoal: { id: 'charcoal', name: '雪中送炭', art: '炭', cat: '条', cost: 1, target: 'ally', cond: 'targetLow', ok: { heal: 6 }, fail: { heal: 1 }, desc: '灯火≤15：回 6；否则回 1' },
    laststand: { id: 'laststand', name: '背水一战', art: '背', cat: '条', cost: 1, target: 'ally', cond: 'targetLow10', ok: { shield: 9 }, fail: { shield: 2 }, desc: '灯火≤10：+9 盾；否则 +2 盾' },
    yearend: { id: 'yearend', name: '年关炮', art: '关', cat: '条', cost: 2, target: 'boss', cond: 'bossLow', ok: { dmg: 14 }, fail: { dmg: 6 }, desc: '凶气不超过一半：14 伤；否则 6 伤' },
    latecomer: { id: 'latecomer', name: '后来居上', art: '追', cat: '条', cost: 1, target: 'self', cond: 'notLeader', ok: { energy: 2, draw: 1 }, fail: { energy: 1 }, desc: '岁数落后：+2 力气抽 1；否则 +1 力气（单人按成立）' },
    icing: { id: 'icing', name: '锦上添花', art: '花', cat: '条', cost: 1, target: 'self', cond: 'leading', ok: { draw: 3, energy: 1 }, fail: { draw: 1 }, desc: '岁数领先(并列算)：抽 3+1 力气；否则抽 1（单人按成立）' },
    readmind: { id: 'readmind', name: '料事如神', art: '料', cat: '条', cost: 1, target: 'self', cond: 'notSingle', ok: { dmg: 5 }, fail: { shield: 5 }, desc: '真意图非单体重击：5 伤；否则 +5 盾' },
    insight: { id: 'insight', name: '看破一切', art: '破', cat: '条', cost: 1, target: 'boss', cond: 'revealed', ok: { dmg: 10 }, fail: { dmg: 4 }, desc: '真意图已翻开：10 伤；否则 4 伤' },
    exploit: { id: 'exploit', name: '趁虚而入', art: '趁', cat: '条', cost: 1, target: 'boss', cond: 'hasField', ok: { dmg: 8 }, fail: { dmg: 3 }, desc: '场上有场地：8 伤；否则 3 伤' },
  };

  // ---------- 流派（v7 · B 案）：44 张牌分 4 流派，每派 2 张核心牌；同流派本回合第 2 张起触发「联」动词 ----------
  const SCHOOLS = [
    { id: 'bao', name: '爆竹', tag: '爆', desc: '打伤害：联动词多为伤害加成', sheng: 'shou', ke: 'ji' },
    { id: 'shou', name: '守岁', tag: '守', desc: '护灯火：联动词多为护盾或回复', sheng: 'ji', ke: 'sui' },
    { id: 'ji', name: '机关', tag: '机', desc: '道具与陷阱：联动词多为抽牌或力气', sheng: 'sui', ke: 'bao' },
    { id: 'sui', name: '岁时', tag: '岁', desc: '岁数与拆台：联动词多为 +岁、抽牌、回力', sheng: 'bao', ke: 'shou' },
  ];
  const SCHOOL_CORE = {
    bao: ['double', 'rain'],
    shou: ['door', 'spring'],
    ji: ['fu', 'luckybag'],
    sui: ['steal', 'icing'],
  };
  const SCHOOL_OF = {
    // 爆 14
    firecracker: 'bao', double: 'bao', rocket: 'bao', pet_fire: 'bao', kick: 'bao', thunder: 'bao', rain: 'bao', chain: 'bao', borrow: 'bao',
    gong: 'bao', stall: 'bao', openfire: 'bao', yearend: 'bao', readmind: 'bao', insight: 'bao', exploit: 'bao',
    // 守 8
    redpaper: 'shou', cake: 'shou', pet_kid: 'shou', pet_guard: 'shou', door: 'shou', lantern: 'shou', spring: 'shou', shrine: 'shou', charcoal: 'shou', laststand: 'shou',
    // 机 14
    money: 'ji', fu: 'ji', mirror: 'ji', sword: 'ji', lamp: 'ji', luckybag: 'ji', lanternst: 'ji', fair: 'ji',
    trap_fire: 'ji', trap_snare: 'ji', trap_sub: 'ji', sec_ward: 'ji', sec_charge: 'ji', sec_quiet: 'ji',
    // 岁 8
    trap_city: 'sui', negate: 'sui', reflect: 'sui', trip: 'sui', steal: 'sui', divert: 'sui', latecomer: 'sui', icing: 'sui',
  };
  // ---------- v19 类型（照炉石：随从/法术/武器/英雄/地标 → 攻/护/术/场/装/隐 六类）----------
  // 六类对四区一一对应：场→场地牌区、装→装备区、隐→阴影牌区；攻/护/术打出即结算进弃牌堆、不进区；召唤物区暂无牌类响应（留给以后的召唤牌）。
  // 注：cat 仍是引擎内部的微类（攻防具场陷秘反扰条），不再对外；对外只认 group。
  const GROUPS = [
    { tag: '攻', name: '攻击', zone: '', desc: '直接打年兽的伤害牌（含带条件的伤害牌）' },
    { tag: '护', name: '守护', zone: '', desc: '护住福娃灯火：护盾与回复' },
    { tag: '术', name: '施术', zone: '', desc: '不直接造伤害的快捷牌：抽牌、力气、发现、照妖' },
    { tag: '场', name: '场地', zone: '场地牌区', desc: '打出后横在场地牌区，全场持续生效' },
    { tag: '装', name: '装备', zone: '装备区', desc: '打出后挂在装备区，只对那一个福娃生效' },
    { tag: '召', name: '召唤', zone: '召唤物区', desc: '打出后占召唤物区，每轮开始自动行动，撑到周期尽' },
    { tag: '隐', name: '隐伏', zone: '阴影牌区', desc: '盖在阴影牌区等触发：陷阱、盖牌、反制、干扰' },
  ];
  const GROUP_OF = {
    '攻': ['firecracker', 'double', 'rocket', 'kick', 'thunder', 'chain', 'rain', 'borrow', 'openfire', 'yearend', 'readmind', 'insight', 'exploit'],
    '护': ['redpaper', 'cake', 'door', 'lantern', 'spring', 'laststand', 'charcoal'],
    '术': ['money', 'fu', 'mirror', 'gong', 'luckybag', 'latecomer', 'icing'],
    '场': ['lanternst', 'stall', 'shrine', 'fair'],
    '装': ['sword', 'lamp'],
    '召': ['pet_kid', 'pet_fire', 'pet_guard'],
    '隐': ['trap_fire', 'trap_snare', 'trap_sub', 'trap_city', 'sec_ward', 'sec_charge', 'sec_quiet', 'negate', 'reflect', 'trip', 'steal', 'divert'],
  };
  for (const g of GROUPS) {
    for (const id of GROUP_OF[g.tag]) {
      if (CARDS[id]) CARDS[id].group = g.tag;
    }
  }
  function groupOf(id) { return (CARDS[id] && CARDS[id].group) || ''; }

  // 联动词表：同流派本回合已出过一张后，再出的该流派牌额外得到这些（dmg 并入同一次伤害，其余出牌后结算）
  const LINK_OF = {
    firecracker: { dmg: 1 }, double: { dmg: 1 }, rocket: { dmg: 1 }, kick: { dmg: 1 }, thunder: { dmg: 1 }, chain: { dmg: 1 }, rain: { dmg: 2 }, borrow: { atk: 1 },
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

  // ---------- v22 资源预算审计（研究建议 10）----------
  // 直接数值牌：攻＝dmg/cost；守＝(shield 或 heal)/cost；召唤按 atk×cycles / shield×cycles 折算。
  // 超线（ratio > 上限）的牌必须有约束：once（每回合限 1 次）/ cond（条件触发）/ cost 0（0 费带限制）。
  function cardBudget(def) {
    if (!def) return null;
    let dmg = def.dmg || 0, shield = def.shield || 0, heal = def.heal || 0, summon = def.summon || null;
    if (def.cond) {
      // 条件牌：按条件成立/不成立两边取最大数值（上限按最好的情况算）
      dmg = Math.max((def.ok && def.ok.dmg) || 0, (def.fail && def.fail.dmg) || 0);
      shield = Math.max((def.ok && def.ok.shield) || 0, (def.fail && def.fail.shield) || 0);
      heal = Math.max((def.ok && def.ok.heal) || 0, (def.fail && def.fail.heal) || 0);
      summon = (def.ok && def.ok.summon) || (def.fail && def.fail.summon) || null;
    }
    let kind = '', value = 0;
    if (dmg) { kind = '攻'; value = dmg; }
    else if (shield || heal) { kind = '守'; value = shield + heal; }
    else if (summon) {
      if (summon.atk) { kind = '攻'; value = summon.atk * (summon.cycles || 1); }
      else if (summon.shield) { kind = '守'; value = summon.shield * (summon.cycles || 1); }
    }
    if (!kind) return null;
    const line = kind === '攻' ? RESOURCE_BUDGET.atkPerEnergy : RESOURCE_BUDGET.guardPerEnergy;
    const denom = def.cost > 0 ? def.cost : 0.5; // 0 费牌按 0.5 点折算（自带限制）
    const ratio = Math.round((value / denom) * 100) / 100;
    return {
      id: def.id, name: def.name, kind: kind, cost: def.cost, value: value, ratio: ratio, line: line, over: ratio > line,
      limited: !!(def.once || def.cond || def.cost === 0), cond: !!def.cond, once: !!def.once,
    };
  }
  function budgetAudit() {
    const out = [];
    for (const id in CARDS) {
      const row = cardBudget(CARDS[id]);
      if (row) out.push(row);
    }
    return out;
  }

  // 单人 32 张 / 多人 42 张；每张牌只出现一次，牌组 = 不同类别组合（单人缺多人的灯会/灯笼/庙会/空城计/干扰牌）
  const DECK_SOLO = [
    'firecracker', 'double', 'rocket', 'kick', 'thunder', 'chain', 'rain',
    'redpaper', 'cake', 'door', 'lantern', 'spring', 'laststand',
    'money', 'fu', 'sword', 'lamp', 'luckybag',
    'lanternst', 'stall', 'fair',
    'trap_fire', 'trap_snare',
    'sec_ward', 'sec_charge',
    'icing',
    'pet_kid', 'pet_fire',
  ];
  const DECK_MULTI = [
    'firecracker', 'double', 'rocket', 'kick', 'thunder', 'chain', 'rain',
    'redpaper', 'cake', 'door', 'lantern', 'spring', 'laststand',
    'money', 'fu', 'sword', 'lamp', 'luckybag',
    'lanternst', 'stall', 'fair',
    'trap_fire', 'trap_snare', 'trap_city',
    'sec_ward', 'sec_charge',
    'negate', 'reflect', 'trip',
    'icing',
    'pet_kid', 'pet_fire', 'pet_guard',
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
    sec_ward: '本轮年兽每次行动对你造成的伤害都减半（向上取整）',
    sec_charge: '年兽本轮若强化，强化时对它造成 8 点伤害（否则继续盖着）',
    sec_quiet: '年兽本轮第一次群攻时触发：本轮它的群攻全部被挡下',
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

  // 五行相生相克（v13）：四派环 岁→爆→守→机→岁 —— 顺位相邻「上一张生本张」（→ 抽 1 张，满手改 +1 岁，并 +1 力气）；
  // 对位互克 岁⇄守、爆⇄机（→ +1 岁）；逆位相邻无额外效果；同派仍走联动词。
  const ELEM_SHENG = { sui: 'bao', bao: 'shou', shou: 'ji', ji: 'sui' };
  const ELEM_KE = { sui: 'shou', shou: 'bao', bao: 'ji', ji: 'sui' };
  function elemRule(prev, cur) {
    if (!prev || !cur || prev === cur) return '';
    if (ELEM_SHENG[prev] === cur) return 'sheng';
    if (ELEM_KE[prev] === cur || ELEM_KE[cur] === prev) return 'ke';
    return '';
  }
  function elemText(rel, from, to) {
    if (rel === 'sheng') return schoolTag(from) + '生' + schoolTag(to);
    if (rel === 'ke') return schoolTag(from) + '×' + schoolTag(to) + '克';
    return '';
  }

  // v21：年兽牌的效果说明（给牌组面板/候选提示/日志用）；params 为 levelParams 的返回值
  function bossDesc(id, pr) {
    pr = pr || {};
    switch (id) {
      case 'swipe': return '单体攻击：对一名福娃造成 ' + (pr.swipe || 5) + ' 点（守岁符减半）';
      case 'roar': return '群体攻击：全体各 ' + (pr.roar || 3) + ' 点 · 静音符可挡';
      case 'slam': return '单体重击：对一名福娃 ' + (pr.slam || 11) + ' 点 · 守岁符减半';
      case 'pierce': return '单体攻击：无视护盾 ' + (pr.swipe || 5) + ' 点（守岁符仍减半、绊马索不挡）';
      case 'snatch': return '单体：偷走 ' + (pr.snatch || 2) + ' 岁（不伤灯火）';
      case 'guard': return '年兽获得 ' + (pr.guard || 5) + ' 点护盾（先吃福娃的伤害）';
      case 'charge': return '年兽下次出手 +' + (pr.charge || 3) + ' 点伤害（雷公炮 / 截胡炮照旧生效）';
      case 'fog': return '场地：福娃对年兽造成的每次伤害 −1（至少 1）';
      case 'altar': return '场地：每轮开始，年兽回复 1 点凶气';
      case 'hide': return '装备：年兽受到的每次伤害 −1（至少 1）';
      case 'fang': return '装备：年兽每次出手 +' + (pr.fang || 1) + ' 点伤害';
      case 'trapbite': return '盖牌：福娃打出攻击牌时，年兽对其造成 ' + (pr.trapbite || 2) + ' 点伤害（触发后进弃牌）';
      case 'trapcurse': return '盖牌：福娃打出本轮第 2 张牌时，该福娃自己选 1 张手牌弃掉（触发后进弃牌）';
      case 'imp': return '召唤物（撑 2 轮）：每轮开始对一名福娃造成 ' + (pr.imp || 2) + ' 点伤害';
      case 'ghost': return '召唤物（撑 3 轮）：每轮开始偷走岁数最高者 1 岁';
      case 'drum': return '召唤物（撑 3 轮）：每轮开始年兽获得 ' + (pr.drum || 1) + ' 点护盾';
      default: return '';
    }
  }

  // 候选意图的条件提示（只提示「这种意图会触发什么」，不泄露哪张是真的）；players=1 时不提示引祸（单人没有对手）
  function intentHint(it, players) {
    if (!it) return '';
    const solo = Number(players) === 1;
    switch (it.type) {
      case 'charge': return '下次出手 +' + (it.value || 0) + ' 伤 · 雷公炮 +4 · 料事如神 +5 · 截胡炮反制';
      case 'guard': return '年兽 +' + (it.value || 0) + ' 护盾（先挡伤害）';
      case 'roar': return '群体：料事如神 +5 · 静音符挡下';
      case 'pierce': return '单体：无视护盾 · 守岁符减半';
      case 'snatch': return '单体：偷 ' + (it.value || 2) + ' 岁（不伤灯火）';
      case 'fog': return '场地：福娃每次伤害 −1';
      case 'altar': return '场地：每轮开始年兽回 1 凶气';
      case 'hide': return '装备：年兽每次受伤 −1';
      case 'fang': return '装备：年兽每次出手 +' + (it.value || 1) + ' 伤';
      case 'trapbite': return '盖牌：福娃打攻击牌时年兽反击 ' + (it.value || 2) + ' 点';
      case 'trapcurse': return '盖牌：福娃本轮第 2 张牌后自弃 1 张手牌';
      case 'imp': return '召唤物：每轮开始 ' + (it.value || 2) + ' 伤 · 撑 2 轮';
      case 'ghost': return '召唤物：每轮偷 1 岁 · 撑 3 轮';
      case 'drum': return '召唤物：每轮给年兽 +' + (it.value || 1) + ' 盾 · 撑 3 轮';
      default: return solo ? '单体：守岁符减半' : '单体：引祸改目标 · 守岁符减半';
    }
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
    // v22 意图透明度分层（研究建议 1）：单人隐藏的单体攻击（拍击/破盾）伤害 ≤ 玩家最大灯火/3 → 猜错代价 ≤ 1/3 血
    const playerMaxHp = PLAYER_HP + (n === 1 ? SOLO_HP_BONUS : 0);
    const hiddenCap = Math.floor(playerMaxHp / HIDDEN_HIT_FRAC);
    const swipeRaw = Math.min(16, 5 + Math.floor((lv - 1) * 0.4) + 2 * (n - 1));
    return {
      bossHp: hp,
      swipe: (n === 1) ? Math.min(swipeRaw, hiddenCap) : swipeRaw,
      hiddenCap: hiddenCap, playerMaxHp: playerMaxHp, actions: bossActionsFor(lv),
      roar: Math.min(9, 3 + Math.floor((lv - 1) * 0.25) + (n - 1)),
      slam: Math.min(28, 11 + Math.floor((lv - 1) * 0.6) + 4 * (n - 1)),
      snatch: 2,
      guard: Math.min(8, 3 + Math.floor(lv / 3)),
      charge: Math.min(6, 2 + Math.floor(lv / 6)),
      fang: Math.min(2, 1 + Math.floor(lv / 15)),
      trapbite: Math.min(5, 2 + Math.floor(lv / 8)),
      imp: Math.min(6, 2 + Math.floor(lv / 8)),
      drum: Math.min(2, 1 + Math.floor(lv / 15)),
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
    const pr = g.params;
    if (type === 'charge') return { type: 'charge', value: pr.charge || 3, target: -1 };
    if (type === 'guard') return { type: 'guard', value: pr.guard || 5, target: -1 };
    if (type === 'roar') return { type: 'roar', value: pr.roar, target: -1 };
    if (type === 'pierce') return { type: 'pierce', value: pr.swipe, target: randomAlive(g) };
    if (type === 'snatch') return { type: 'snatch', value: pr.snatch || 2, target: randomAlive(g) };
    if (type === 'slam') return { type: 'slam', value: pr.slam, target: randomAlive(g) };
    if (type === 'swipe') return { type: 'swipe', value: pr.swipe, target: randomAlive(g) };
    if (type === 'fang') return { type: 'fang', value: pr.fang || 1, target: -1 };
    if (type === 'trapbite') return { type: 'trapbite', value: pr.trapbite || 2, target: -1 };
    if (type === 'imp') return { type: 'imp', value: pr.imp || 2, target: -1 };
    if (type === 'drum') return { type: 'drum', value: pr.drum || 1, target: -1 };
    if (type === 'fog' || type === 'hide') return { type: type, value: 1, target: -1 };
    return { type: type, value: 0, target: -1 }; // altar / trapcurse / ghost
  }

  // 从年兽牌库抽 n 张；牌库空则把弃牌堆洗回（开局用 BOSS_DECK 建库并洗牌）
  function drawBossCards(g, n, silent) {
    const b = g.boss;
    if (!b.drawPile.length && !b.discard.length) {
      const pool = (b.phase2) ? RAGE_POOL : BOSS_DECK;
      for (const type of pool) b.drawPile.push({ type: type });
      shuffle(g, b.drawPile);
    }
    const out = [];
    for (let k = 0; k < n; k++) {
      if (!b.drawPile.length) {
        if (!b.discard.length) break;
        b.drawPile = b.discard.splice(0);
        shuffle(g, b.drawPile);
        if (!silent) g.events.push({ type: 'bossReshuffle' });
      }
      out.push(b.drawPile.pop());
    }
    return out;
  }

  // 每轮从年兽卡组抽 2 张当候选（可同类型），等概率挑一张当真的，藏起来。
  // 上一轮的 2 张候选先进弃牌堆；开局第一次抽不记 bossReshuffle。
  function rollBossIntent(g) {
    const b = g.boss;
    if (b.drawn && b.drawn.length) {
      b.discard.push.apply(b.discard, b.drawn);
      b.drawn = [];
    }
    const cards = drawBossCards(g, 2, !b.dealt);
    while (cards.length < 2) cards.push({ type: 'swipe' }); // 保底：年兽牌总 18 张，正常不会补
    b.dealt = true;
    const cands = cards.map(function (c) { return makeIntent(g, c.type); });
    const realIndex = rngNext(g) < 0.5 ? 0 : 1;
    b.drawn = cards;
    b.candidates = cands;
    b.realIndex = realIndex;
    b.intent = cands[realIndex];
    b.bothReal = (g.form === 'twin');
    // v22 意图透明度分层（研究建议 1）：重击公开预告——本轮开始就亮明；中小招仍是 2 选 1 暗意图
    const slamCard = cands.find(function (c) { return c.type === 'slam'; }) || null;
    const showSlam = b.bothReal ? !!slamCard : !!(b.intent && b.intent.type === 'slam');
    b.revealed = !!showSlam;
    b.autoReveal = showSlam ? 'slam' : '';
    if (showSlam) g.events.push({ type: 'bossAnnounce', intent: 'slam', value: slamCard ? slamCard.value : 0, target: slamCard ? slamCard.target : -1 });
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
      traps: [], equip: null, discover: null, summons: [], discardDue: 0,
      passed: false, activatedRound: 0, roundCards: 0, roundAttacks: 0, roundHits: 0, wardOn: false, lastSchool: '',
      onceUsed: {},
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
        g.events.push({ type: 'playerReshuffle', player: p.id }); // v20.1：牌库抽空，弃牌洗回（前端提示）
      }
      p.hand.push(p.drawPile.pop());
      drawn++;
    }
    if (drawn > 0) g.events.push({ type: 'draw', player: p.id, n: drawn });
    // v20.1：没抽够的原因给前端（满手 / 牌库和弃牌都空）
    if (drawn < n) {
      const full = p.hand.length >= HAND_LIMIT;
      g.events.push({ type: 'drawSkipped', player: p.id, n: n - drawn, reason: full ? 'full' : 'empty' });
    }
    return drawn;
  }

  // v13：一轮开始时重置全员本轮状态（力气/加成/流派/计数/是否已宣布结束、上一张流派），并给所有存活福娃自动抽 2 张（手牌保留到下一轮，上限 5）
  function beginRound(g) {
    g.stats.turnCards = 0;
    g.stats.turnAttacks = 0;
    g.stats.turns++;
    g.bossActed = 0;
    g.roundHurt = 0; // v22 守岁：本轮无人掉灯火才累计守岁连胜
    if (g.boss) { g.boss.mainDealt = 0; g.boss.subDealt = 0; }
    for (const p of g.players) {
      p.passed = false;
      p.wardOn = false;
      p.onceUsed = {}; // v22：每回合限 1 次的牌
      if (p.down) continue;
      p.energy = Math.max(0, ENERGY_MAX - p.energyPenalty);
      p.energyPenalty = 0;
      p.atkBonus = 0;
      p.schoolUsed = {};
      p.roundCards = 0;
      p.roundAttacks = 0;
      p.roundHits = 0;
      p.lastSchool = '';
    }
    for (const p of g.players) if (!p.down) drawCards(g, p, HAND_DRAW);
    tickSummons(g);
    tickBossStart(g);
  }

  // v21：年兽侧「每轮开始」：场地·荒年祭坛回 1 凶气；召唤物各行动一次（小年兽啃人 / 岁鬼偷岁 / 年鼓加盾），周期 −1 归 0 消失
  function tickBossStart(g) {
    const b = g.boss;
    if (!b) return;
    if (b.field === 'altar' && g.phase === 'playing') {
      const before = b.hp;
      b.hp = Math.min(b.maxHp, b.hp + 1);
      g.events.push({ type: 'bossHeal', amount: b.hp - before, hp: b.hp, maxHp: b.maxHp, src: 'altar' });
    }
    if (!b.summons || !b.summons.length) return;
    const keep = [];
    for (const sm of b.summons) {
      if (g.phase !== 'playing') break;
      if (sm.id === 'imp' && sm.atk > 0) {
        const t = randomAlive(g);
        if (t >= 0) damagePlayer(g, g.players[t], sm.atk, 'bossimp');
      } else if (sm.id === 'ghost') {
        const alive = alivePlayers(g).filter(q => q.score > 0).sort((a, c) => c.score - a.score);
        if (alive.length) {
          const t = alive[0];
          t.score -= 1;
          g.events.push({ type: 'bossSnatch', player: t.id, amount: 1, value: 1, src: 'ghost' });
        }
      } else if (sm.id === 'drum' && sm.shield > 0) {
        b.shield = (b.shield || 0) + sm.shield;
        g.events.push({ type: 'bossShield', amount: sm.shield, shield: b.shield, src: 'drum' });
      }
      g.events.push({ type: 'bossSummonAct', id: sm.id, name: sm.name, atk: sm.atk, shield: sm.shield, left: sm.cycles - 1 });
      sm.cycles -= 1;
      if (sm.cycles > 0) keep.push(sm);
      else g.events.push({ type: 'bossSummonExpire', id: sm.id, name: sm.name });
    }
    b.summons = keep;
  }

  // v19.2 召唤物：每轮开始各自行动一次（打年兽或加盾），然后周期 -1，归 0 消失
  function tickSummons(g) {
    for (const p of g.players) {
      if (p.down || !p.summons || !p.summons.length) continue;
      const keep = [];
      for (const sm of p.summons) {
        if (sm.atk > 0) damageBoss(g, sm.atk, 'summon:' + sm.id, p.id);
        if (sm.shield > 0) {
          for (const q of g.players) if (!q.down) addShield(g, q, sm.shield, 'summon:' + sm.id);
        }
        g.events.push({ type: 'summonAct', player: p.id, id: sm.id, name: sm.name, atk: sm.atk, shield: sm.shield, left: sm.cycles - 1 });
        sm.cycles -= 1;
        if (sm.cycles > 0) keep.push(sm);
        else g.events.push({ type: 'summonExpire', player: p.id, id: sm.id, name: sm.name });
      }
      p.summons = keep;
      if (g.phase !== 'playing') return;
    }
  }


  // 一名福娃本轮第一次拿到行动权：只发 turnStart + 灯笼盾（v13 抽牌改到每轮开始 beginRound）
  function activate(g, idx) {
    const p = g.players[idx];
    if (!p || p.down) return;
    if (p.activatedRound === g.round) return;
    p.activatedRound = g.round;
    g.events.push({ type: 'turnStart', player: idx, round: g.round });
    if (p.equip && p.equip.id === 'lamp') addShield(g, p, 2, 'lamp');
  }

  // v12：战斗行动＝攻击牌（攻）或带伤害的条件牌；其余（防/具/场/陷/秘/扰/反/非伤害条）为快速行动
  function isCombatDef(def) {
    if (!def) return false;
    if (def.cat === '攻') return true;
    if (def.cond && ((def.ok && def.ok.dmg) || (def.fail && def.fail.dmg))) return true;
    return false;
  }

  // 卡组校验：15–30 张、每种最多 2 张、单人不能带对手牌/反制牌/空城计、不能有未知牌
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
      lastHitBy: -1, field: null, deckList: deckList, form: params.form, quietRound: 0,
      bossActions: bossActionsFor(level), guardStreak: 0, roundHurt: 0, mulliganDone: false, winBy: '',
      boss: {
        hp: params.bossHp, maxHp: params.bossHp, name: '年兽',
        candidates: [], realIndex: 0, intent: null, revealed: false, bothReal: false,
        drawPile: [], discard: [], drawn: [], dealt: false, mainDealt: 0, subDealt: 0,
        // v21：年兽自己的牌与四区（护盾、场地、装备、阴影盖牌、召唤物、蓄力加成）
        shield: 0, field: '', equip: '', traps: [], summons: [], chargeBonus: 0,
        // v22：半血狂暴阶段（清场 + 换狂暴意图池 + 攻击 +1）、公开预告标记
        phase2: false, autoReveal: '',
      },
      players: [],
      stats: emptyStats(),
    };
    for (let i = 0; i < playerCount; i++) g.players.push(buildPlayer(g, i));
    g.bossActed = 0;
    rollBossIntent(g);
    g.turn = 0;
    beginRound(g);
    for (const p of g.players) if (!p.down) drawCards(g, p, OPENING_BONUS);
    activate(g, 0);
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
    if (p.discover && p.discover.length) return false;
    if (p.discardDue > 0) return false; // v21：手牌超上限 / 晦气盖牌触发后，先由玩家自己选一张手牌弃掉
    const card = p.hand[handIndex];
    if (!card) return false;
    const def = CARDS[card.id];
    if (!def || p.energy < def.cost) return false;
    if (def.once && p.onceUsed && p.onceUsed[def.id]) return false; // v22：资源预算超线牌每回合限 1 次
    if (def.trap && p.traps.length >= MAX_TRAPS) return false;
    if (def.summon && p.summons.length >= MAX_SUMMONS) return false;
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
    const by = (byId === undefined || byId === null) ? null : g.players[byId];
    // v23：岁高加伤——按当前岁数每 5 岁 +1（最多 +3），先加再走减伤/护盾/铁甲
    let sui = 0;
    if (inc > 0 && by && !ignoreForm) {
      sui = suiBonus(by);
      if (sui > 0) inc += sui;
    }
    // v21：年兽场地·弥天雾 / 装备·铁皮 → 每次伤害 −1（至少 1）
    if (inc > 0 && !ignoreForm) {
      let cut = 0;
      if (b.field === 'fog') cut += 1;
      if (b.equip === 'hide') cut += 1;
      if (cut > 0) {
        const before = inc;
        inc = Math.max(1, inc - cut);
        g.events.push({ type: 'bossMitigate', cut: cut, before: before, after: inc, src: src, field: b.field === 'fog', equip: b.equip === 'hide' });
      }
    }
    // v21：年兽护盾（铁布衫 / 年鼓）先吃伤害
    if (inc > 0 && !ignoreForm && (b.shield || 0) > 0) {
      const absorbed = Math.min(b.shield, inc);
      b.shield -= absorbed;
      inc -= absorbed;
      g.events.push({ type: 'bossShieldHit', absorbed: absorbed, shield: b.shield, src: src });
    }
    if (!ignoreForm && g.form === 'armor' && inc > ARMOR_CAP) {
      g.events.push({ type: 'armor', cap: ARMOR_CAP, want: inc, src: src });
      inc = ARMOR_CAP;
    }
    const actual = Math.max(0, Math.min(b.hp, inc));
    b.hp -= actual;
    g.stats.damageDealt += actual;
    if (by && actual > 0) {
      by.stats.damage += actual;
      by.score += actual;
    }
    g.events.push({ type: 'bossDamage', amount: actual, hp: b.hp, maxHp: b.maxHp, src: src, by: by ? by.id : -1, sui: sui });
    if (b.hp <= 0 && g.phase === 'playing') {
      if (by) {
        by.score += LAST_HIT_BONUS;
        by.stats.lastHit = true;
        g.lastHitBy = by.id;
        g.events.push({ type: 'lastHit', player: by.id, bonus: LAST_HIT_BONUS });
      }
      g.phase = 'won';
      g.winBy = 'boss';
      g.events.push({ type: 'win', reason: 'boss' });
    } else if (b.hp > 0 && !b.phase2 && b.hp * 2 <= b.maxHp) {
      enterRage(g); // v22 半血狂暴阶段
    }
    return actual;
  }

  // v22 半血狂暴阶段（研究建议 2）：凶气 ≤ 一半 → 清场（年兽场地/装备/阴影/召唤物/护盾）+ 换狂暴意图池 + 年兽攻击 +1，一局一次
  function enterRage(g) {
    const b = g.boss;
    if (!b || b.phase2 || g.phase !== 'playing') return false;
    b.phase2 = true;
    const cleared = [];
    if (b.field) { cleared.push('field'); b.field = ''; }
    if (b.equip) { cleared.push('equip'); b.equip = ''; }
    if ((b.traps || []).length) { cleared.push('traps'); b.traps = []; }
    if ((b.summons || []).length) { cleared.push('summons'); b.summons = []; }
    if (b.shield) { cleared.push('shield'); b.shield = 0; }
    b.drawPile = [];
    b.discard = [];
    for (const t of RAGE_POOL) b.drawPile.push({ type: t });
    shuffle(g, b.drawPile);
    g.events.push({ type: 'bossPhase', phase: 2, cleared: cleared, rule: RAGE_RULE });
    return true;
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

  function damagePlayer(g, p, amount, src, opts) {
    if (p.down) return false;
    const bossHit = (src === 'swipe' || src === 'roar' || src === 'slam' || src === 'pierce');
    let amt = amount;

    // 陷阱：绊马索（单体重击 −4）→ 守岁符（减半向上取整）→ 爆竹陷（命中就对年兽 5 伤）
    if (bossHit && (src === 'swipe' || src === 'slam') && p.traps.some(t => t.id === 'trap_snare')) {
      consumeTrap(g, p, 'trap_snare');
      amt = Math.max(0, amt - 4);
      g.events.push({ type: 'trapTrigger', player: p.id, trap: 'trap_snare', value: 4 });
    }
    if (bossHit && amt > 0 && p.traps.some(t => t.id === 'sec_ward')) {
      // v12：年兽一轮行动多次 → 守岁符本轮每次命中都减半（第一次触发时记事件，轮末进弃牌堆）
      const beforeAmt = amt;
      amt = Math.ceil(amt / 2);
      if (!p.wardOn) {
        p.wardOn = true;
        g.events.push({ type: 'trapTrigger', player: p.id, trap: 'sec_ward', value: beforeAmt - amt, before: beforeAmt, after: amt });
      }
    }
    if (bossHit && amt > 0 && p.traps.some(t => t.id === 'trap_fire')) {
      consumeTrap(g, p, 'trap_fire');
      g.events.push({ type: 'trapTrigger', player: p.id, trap: 'trap_fire', value: 5 });
      damageBoss(g, 5, 'trap_fire', p.id);
    }

    const blocked = (opts && opts.ignoreShield) ? 0 : Math.min(p.shield, amt);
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
      const lostHp = oldHp - next;
      if (next <= 0 && p.traps.some(t => t.id === 'trap_sub')) {
        consumeTrap(g, p, 'trap_sub');
        next = Math.min(p.maxHp, 3);
        sub = true;
      }
      p.hp = next;
      g.stats.hpLost += lostHp;
      g.roundHurt = (g.roundHurt || 0) + lostHp; // v22 守岁：本轮掉了多少灯火（0＝守住）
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

  // v21：年兽盖牌——福娃打出牌时检查年兽阴影牌区
  //  反咬：打出攻击牌（攻 或 带伤害的条件牌）→ 年兽咬回去 value 伤害（触发后进年兽弃牌堆）
  //  晦气：本轮打出第 2 张牌 → 该福娃自己选 1 张手牌弃掉（discardDue +1，由玩家点手牌弃）
  function bossOnPlayerPlay(g, p, def) {
    const b = g.boss;
    if (!b || !b.traps || !b.traps.length) return;
    const isAttack = def.cat === '攻' || !!def.dmg || !!(def.cond && ((def.ok && def.ok.dmg) || (def.fail && def.fail.dmg)));
    if (isAttack) {
      const i = b.traps.findIndex(t => t.id === 'trapbite');
      if (i >= 0) {
        const tr = b.traps.splice(i, 1)[0];
        b.discard.push({ type: 'trapbite' });
        g.events.push({ type: 'bossTrapTrigger', id: 'trapbite', player: p.id, value: tr.value || 0 });
        if (tr.value > 0) damagePlayer(g, p, tr.value, 'trapbite');
      }
    }
    if (p.roundCards === 2) {
      const j = b.traps.findIndex(t => t.id === 'trapcurse');
      if (j >= 0) {
        b.traps.splice(j, 1);
        b.discard.push({ type: 'trapcurse' });
        g.events.push({ type: 'bossTrapTrigger', id: 'trapcurse', player: p.id, value: 1 });
        if (p.hand.length > 0) {
          p.discardDue = (p.discardDue || 0) + 1;
          g.events.push({ type: 'discardDue', player: p.id, n: p.discardDue, reason: 'trapcurse' });
        }
      }
    }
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
      case 'firstAttack': return (p.roundAttacks || 0) === 0 && (p.roundHits || 0) === 0;
      case 'targetLow': return !!target && target.hp <= Math.ceil(target.maxHp / 2);
      case 'targetLow10': return !!target && target.hp <= 10;
      case 'bossLow': return g.boss.hp * 2 <= g.boss.maxHp;
      case 'notLeader': return g.playerCount === 1 || g.players.some(q => q.id !== p.id && q.score > p.score);
      case 'leading': return g.playerCount === 1 || g.players.every(q => q.id === p.id || q.score <= p.score);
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

  // 五行奖励（v13）：相生 → 抽 1 张（手牌满/牌库弃牌皆空时改 +1 岁）＋+1 力气；相克 → +1 岁；发 elem 事件给界面飘字/日志
  function applyElemBonus(g, p, def, rel, fromSchool) {
    if (!rel) return false;
    let drew = 0, gained = 0, energy = 0;
    if (rel === 'sheng') {
      drew = drawCards(g, p, 1);
      if (!drew) { p.score += 1; gained = 1; }
      p.energy += 1;
      energy = 1;
    } else if (rel === 'ke') {
      p.score += 1; gained = 1;
    }
    g.events.push({ type: 'elem', player: p.id, rel: rel, from: fromSchool, to: def.school, name: def.name, drew: drew, score: gained, energy: energy });
    return true;
  }

  // 打出一张牌：handIndex 为当前行动玩家手牌下标；targetIdx 对「任一友方 / 任一对手」牌必填
  function playCard(g, handIndex, targetIdx) {
    if (!canPlay(g, handIndex, targetIdx)) return false;
    g.mulliganDone = true;
    const p = g.players[g.turn];
    const card = p.hand[handIndex];
    const def = CARDS[card.id];
    const target = (def.target === 'ally' || def.target === 'rival') ? targetOf(g, p, def, targetIdx) : null;
    // 流派联动（v7）：出牌前看本回合是否已有同流派牌；这张出掉后记上（每流派每回合第一次不触发）
    const linked = !!(def.school && p.schoolUsed && p.schoolUsed[def.school]);
    if (def.school) { p.schoolUsed = p.schoolUsed || {}; p.schoolUsed[def.school] = true; }
    // 五行（v13）：看本轮上一张牌与本张的流派关系（顺位相生 → 抽 1；对位相克 → +1 岁），结算后记下本张流派
    const prevSchool = p.lastSchool || '';
    const elemRel = elemRule(prevSchool, def.school || '');
    if (def.school) p.lastSchool = def.school;

    p.energy -= def.cost;
    if (def.once) { p.onceUsed = p.onceUsed || {}; p.onceUsed[def.id] = true; } // v22：每回合限 1 次
    p.hand.splice(handIndex, 1);
    p.discard.push(card);
    g.stats.cardsPlayed++;
    p.stats.cardsPlayed++;
    p.roundCards = (p.roundCards || 0) + 1;
    g.stats.turnCards = p.roundCards;
    if (p.roundCards > g.stats.maxTurnCards) g.stats.maxTurnCards = p.roundCards;
    if (COUNTER[card.id]) {
      g.stats[COUNTER[card.id]]++;
      p.stats[COUNTER[card.id]]++;
    }
    if (def.cat === '攻') {
      g.stats.attackCards++;
      p.stats.attackCards++;
      p.roundAttacks = (p.roundAttacks || 0) + 1;
      g.stats.turnAttacks = p.roundAttacks;
      p.stats.turnAttacks++;
      if (p.roundAttacks > g.stats.maxTurnAttacks) g.stats.maxTurnAttacks = p.roundAttacks;
      if (p.stats.turnAttacks > p.stats.maxTurnAttacks) p.stats.maxTurnAttacks = p.stats.turnAttacks;
    }
    if (INTERRUPT_IDS[card.id]) {
      g.stats.interrupts++;
      p.stats.interrupts++;
    }
    const targetLabel = target ? target.id : (def.target === 'boss' ? 'boss' : def.target === 'all' ? 'all' : p.id);
    g.events.push({ type: 'play', player: p.id, id: card.id, name: def.name, cat: def.cat, target: targetLabel, school: def.school || '', linked: !!(linked && def.link) });
    // v21：年兽阴影牌区盖牌（反咬 / 晦气）在福娃出牌时触发
    bossOnPlayerPlay(g, p, def);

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
      applyElemBonus(g, p, def, elemRel, prevSchool);
      if (isCombatDef(def)) p.roundHits = (p.roundHits || 0) + 1;
      if (g.phase === 'playing' && isCombatDef(def)) handover(g, p.id);
      return true;
    }

    // 召唤：叠到召唤物区（不进弃牌堆）
    if (def.summon) {
      p.discard.pop();
      p.summons.push({ id: card.id, uid: card.uid, name: def.name, atk: def.summon.atk || 0, shield: def.summon.shield || 0, cycles: def.summon.cycles || 1, by: p.id });
      g.stats.summonsPlaced = (g.stats.summonsPlaced || 0) + 1;
      g.events.push({ type: 'summonPlace', player: p.id, id: card.id, name: def.name, count: p.summons.length });
      schoolLink(g, p, target, def, linked);
      applyElemBonus(g, p, def, elemRel, prevSchool);
      return true;
    }
    // 陷阱：盖到自己的陷阱区（不进弃牌堆）

    if (def.trap) {
      p.discard.pop();
      p.traps.push(card);
      g.stats.trapSets++;
      g.events.push({ type: 'trapSet', player: p.id, trap: def.trap, count: p.traps.length });
      schoolLink(g, p, target, def, linked);
      applyElemBonus(g, p, def, elemRel, prevSchool);
      return true;
    }
    // 场地：全场唯一，替换旧的
    if (def.field) {
      const old = g.field ? g.field.id : null;
      g.field = { id: def.field, uid: card.uid, by: p.id };
      g.stats.fieldsPlayed++;
      g.events.push({ type: 'field', id: def.field, by: p.id, replaced: old });
      schoolLink(g, p, target, def, linked);
      applyElemBonus(g, p, def, elemRel, prevSchool);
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
            if (n > 0) { p.score -= n; target.score += n; target.stats.stolen += n; }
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
    if (g.phase === 'playing') applyElemBonus(g, p, def, elemRel, prevSchool);
    if (g.phase === 'playing' && isCombatDef(def)) handover(g, p.id);
    return true;
  }

  // 发现三选一：把选中的那张加入当前玩家手牌（发现牌本身已付费并进弃牌堆）。
  // v21：手牌已满 5 张时不再替玩家把新牌丢进弃牌堆——新牌照样进手牌（临时 6 张），由玩家自己点一张手牌弃掉（discardDue）。
  function chooseDiscover(g, idx) {
    if (!g || g.phase !== 'playing') return false;
    const p = g.players[g.turn];
    if (!p || !Array.isArray(p.discover) || !p.discover.length) return false;
    const i = idx | 0;
    if (i < 0 || i >= p.discover.length) return false;
    const id = p.discover[i];
    const full = p.hand.length >= HAND_LIMIT;
    const cardObj = { id: id, uid: ++g.uid };
    p.hand.push(cardObj);
    p.discover = null;
    g.events.push({ type: 'discoverPick', player: p.id, id: id, name: CARDS[id] ? CARDS[id].name : id, full: full });
    if (full) {
      p.discardDue = (p.discardDue || 0) + 1;
      g.events.push({ type: 'discardDue', player: p.id, n: p.discardDue, reason: 'discover' });
    }
    return true;
  }

  // v21：玩家自己从手牌里选一张弃掉（手牌超上限 / 晦气盖牌要求时）；handIndex 是手牌下标
  function discardHandCard(g, handIndex) {
    if (!g || g.phase !== 'playing') return false;
    const p = g.players[g.turn];
    if (!p || !p.discardDue) return false;
    const i = handIndex | 0;
    if (i < 0 || i >= p.hand.length) return false;
    const c = p.hand.splice(i, 1)[0];
    p.discard.push(c);
    p.discardDue--;
    g.events.push({ type: 'discard', player: p.id, id: c.id, name: CARDS[c.id] ? CARDS[c.id].name : c.id, left: p.discardDue });
    return true;
  }

  // v22 开局换牌（研究建议 5）：4 张起手可换任意张——换掉的牌先放一边，补等量新牌，再把换掉的洗回牌库（补牌不会立刻抽回同一张）
  function mulligan(g, indices) {
    if (!g || g.phase !== 'playing' || g.mulliganDone) return false;
    const p = g.players[g.turn];
    if (!p || p.down) return false;
    const idxs = [];
    const seen = {};
    for (const v of (indices || [])) {
      const i = v | 0;
      if (i >= 0 && i < p.hand.length && !seen[i] && idxs.length < 4) { seen[i] = 1; idxs.push(i); }
    }
    idxs.sort(function (a, b) { return b - a; });
    const back = [];
    for (const i of idxs) back.push(p.hand.splice(i, 1)[0]);
    let got = 0;
    if (back.length) got = drawCards(g, p, back.length);
    if (back.length) { p.drawPile.push.apply(p.drawPile, back); shuffle(g, p.drawPile); }
    g.mulliganDone = true;
    g.events.push({ type: 'mulligan', swapped: back.length, drawn: got, kept: p.hand.length - got });
    return true;
  }
  function skipMulligan(g) {
    if (!g || g.mulliganDone) return false;
    g.mulliganDone = true;
    const p = g.players[g.turn];
    g.events.push({ type: 'mulligan', swapped: 0, drawn: 0, kept: p ? p.hand.length : 0 });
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

  // 年兽执行一次意图；value 为这次行动的数值（v12：每次按行动次数均分；不传＝原值）
  // v21：年兽牌分七类——攻（拍击/怒吼/冲撞/破盾/偷岁）、护（铁布衫：+盾）、术（蓄力：下次出手加伤）、
  // 场（弥天雾/荒年祭坛 → 年兽场地牌区）、装（铁皮/獠牙 → 年兽装备区）、隐（反咬/晦气 → 年兽阴影牌区盖牌）、
  // 召（小年兽/岁鬼/年鼓 → 年兽召唤物区）。
  function bossAct(g, it, valueIn) {
    const b = g.boss;
    const kind = (BOSS_CARDS[it.type] || {}).kind || 'attack';
    let value = (valueIn === undefined ? it.value : valueIn) || 0;
    // 攻：年兽装备·獠牙每次出手 +X；蓄力加成加在下一次出手上，用后清零
    if (kind === 'attack' && value > 0) {
      if (b.equip === 'fang') value += (g.params.fang || 1);
      if (b.chargeBonus) {
        const cb = b.chargeBonus;
        b.chargeBonus = 0;
        value += cb;
        g.events.push({ type: 'bossChargeUse', bonus: cb, value: value });
      }
      // v22 半血狂暴（研究建议 2）：狂暴后年兽每次攻击 +1
      if (b.phase2 && (it.type === 'swipe' || it.type === 'roar' || it.type === 'slam' || it.type === 'pierce')) {
        value += 1;
        g.events.push({ type: 'rageBonus', value: 1, total: value });
      }
    }
    if (it.type === 'roar') {
      // 静音符：任一存活福娃盖着就挡下这次怒吼（消耗一张，全员免伤）；v12 触发后本轮所有怒吼都挡下
      if (g.quietRound === g.round) return;
      let quiet = null;
      for (const q of g.players) if (!q.down && q.traps.some(t => t.id === 'sec_quiet')) { quiet = q; break; }
      if (quiet) {
        consumeTrap(g, quiet, 'sec_quiet');
        g.quietRound = g.round;
        g.events.push({ type: 'trapTrigger', player: quiet.id, trap: 'sec_quiet', value: value });
        return;
      }
      for (const q of g.players) {
        if (g.phase !== 'playing') break;
        if (!q.down) damagePlayer(g, q, value, 'roar');
      }
    } else if (kind === 'charge') {
      // 蓄力（v21 真效果）：年兽下次出手 +value 伤害（跨轮保留，用掉即清）；雷公炮/料事如神/截胡炮照旧认「蓄力」
      if (value > 0) {
        b.chargeBonus = (b.chargeBonus || 0) + value;
        g.events.push({ type: 'bossCharge', value: value, bonus: b.chargeBonus });
      }
      // 截胡炮：年兽蓄力结算时，盖着它的福娃各对它 8 伤（同一次蓄力只触发一次）
      if (!it.chargeTrapped) {
        it.chargeTrapped = true;
        for (const q of g.players) {
          if (g.phase !== 'playing') break;
          if (!q.down && q.traps.some(t => t.id === 'sec_charge')) {
            consumeTrap(g, q, 'sec_charge');
            g.events.push({ type: 'trapTrigger', player: q.id, trap: 'sec_charge', value: 8 });
            damageBoss(g, 8, 'sec_charge', q.id);
          }
        }
      }
    } else if (kind === 'shield') {
      // 铁布衫：年兽获得护盾（先吃伤害，跨轮保留到被打光）
      if (value > 0) {
        b.shield = (b.shield || 0) + value;
        g.events.push({ type: 'bossShield', amount: value, shield: b.shield, src: 'guard' });
      }
    } else if (kind === 'field') {
      // 场：年兽场地牌区（全场唯一，替换旧的）
      if (!it.done) {
        it.done = true;
        const old = b.field;
        b.field = it.type;
        g.events.push({ type: 'bossField', id: it.type, replaced: old || '' });
      }
    } else if (kind === 'equip') {
      // 装：年兽装备区（唯一，替换旧的）
      if (!it.done) {
        it.done = true;
        const old = b.equip;
        b.equip = it.type;
        g.events.push({ type: 'bossEquip', id: it.type, replaced: old || '' });
      }
    } else if (kind === 'trap') {
      // 隐：年兽阴影牌区盖牌（最多 2 张）
      if (!it.done) {
        it.done = true;
        if ((b.traps || []).length >= MAX_BOSS_TRAPS) {
          g.events.push({ type: 'bossTrapFull', id: it.type });
        } else {
          b.traps.push({ id: it.type, value: it.value || 0 });
          g.events.push({ type: 'bossTrap', id: it.type, count: b.traps.length });
        }
      }
    } else if (kind === 'summon') {
      // 召：年兽召唤物区（最多 3 个）
      if (!it.done) {
        it.done = true;
        if ((b.summons || []).length >= MAX_BOSS_SUMMONS) {
          g.events.push({ type: 'bossSummonFull', id: it.type });
        } else {
          const sd = BOSS_CARDS[it.type] || {};
          const sm = {
            id: it.type, name: sd.name || it.type, art: sd.art || '兽',
            atk: it.type === 'imp' ? (g.params.imp || 2) : 0,
            shield: it.type === 'drum' ? (g.params.drum || 1) : 0,
            cycles: it.type === 'imp' ? 2 : 3,
          };
          b.summons.push(sm);
          g.events.push({ type: 'bossSummon', id: it.type, name: sm.name, count: b.summons.length });
        }
      }
    } else if (it.type === 'pierce') {
      // 破盾（v13）：单体，无视护盾；守岁符仍减半、爆竹陷仍反击；引祸/绊马索不认
      let t = g.players[it.target];
      if (!t || t.down) {
        const ai = randomAlive(g);
        t = ai >= 0 ? g.players[ai] : null;
      }
      if (t) damagePlayer(g, t, value, 'pierce', { ignoreShield: true });
    } else if (it.type === 'snatch') {
      // 偷岁（v13）：单体，偷走目标 value 点岁（不伤灯火，护盾/守岁符不参与）
      let t = g.players[it.target];
      if (!t || t.down) {
        const ai = randomAlive(g);
        t = ai >= 0 ? g.players[ai] : null;
      }
      if (t) {
        const n = Math.min(value, Math.max(0, t.score));
        if (n > 0) t.score -= n;
        g.events.push({ type: 'bossSnatch', player: t.id, amount: n, value: value });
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

  // ---------- v12：回合内交替行动 ----------
  // 战斗行动（攻击牌、带伤害的条件牌、宣布结束）之后：年兽若还有行动次数就行动一次，然后把行动权交给
  // 下一位还没宣布结束的福娃；快速行动（其余牌）不换手。全员宣布结束后：年兽用完剩余行动次数→结算→下一轮。
  function bossValueOf(it) {
    if (!it) return 0;
    const kind = (BOSS_CARDS[it.type] || {}).kind || 'attack';
    if (kind === 'field' || kind === 'equip' || kind === 'trap' || kind === 'summon') return 0;
    return it.value || 0;
  }

  // 年兽的一次行动：主意图按剩余行动次数均分（首动向上取整、末动补余，合计＝原意图值）；
  // 双头年副意图同样是均分（总值＝旧版半效/单人三分之一，向下取整）。
  function bossAction(g) {
    const b = g.boss;
    if (!b || g.phase !== 'playing') return false;
    const acts = g.bossActions || BOSS_ACTIONS;
    if (g.bossActed >= acts) return false;
    const left = acts - g.bossActed;
    const it = b.intent;
    const mainTotal = bossValueOf(it);
    const mainRemain = Math.max(0, mainTotal - (b.mainDealt || 0));
    const mainPart = left <= 1 ? mainRemain : Math.ceil(mainRemain / left);
    if (mainTotal > 0) b.mainDealt = (b.mainDealt || 0) + mainPart;
    g.events.push({ type: 'bossTurn', intent: it.type, value: mainPart, target: it.target, revealed: b.revealed, act: g.bossActed + 1, acts: acts });
    bossAct(g, it, mainPart);
    if (g.phase !== 'playing') { g.bossActed++; return true; }
    if (g.form === 'twin') {
      const sub = b.candidates[1 - b.realIndex];
      if (sub) {
        const sole = g.playerCount === 1;
        const subTotal = Math.floor(bossValueOf(sub) / (sole ? 3 : 2));
        const subRemain = Math.max(0, subTotal - (b.subDealt || 0));
        const subPart = left <= 1 ? subRemain : Math.ceil(subRemain / left);
        if (subTotal > 0) b.subDealt = (b.subDealt || 0) + subPart;
        g.events.push({ type: 'bossTurn', intent: sub.type, value: subPart, target: sub.target, revealed: b.revealed, sub: true, act: g.bossActed + 1, acts: acts });
        bossAct(g, sub, subPart);
      }
    }
    g.bossActed++;
    return true;
  }

  function activeCount(g) {
    let n = 0;
    for (const q of g.players) if (!q.down && !q.passed) n++;
    return n;
  }
  function nextActiveFrom(g, cur) {
    const n = g.players.length;
    for (let k = 1; k <= n; k++) {
      const i = (cur + k) % n;
      const q = g.players[i];
      if (q && !q.down && !q.passed) return i;
    }
    return -1;
  }
  // 一次行动结束后推进行动者：座位顺序 P0→P1→…→P(n-1)→(年兽)→P0…；年兽在每个「全员各行动一次」的末尾出手一次
  // （最多 BOSS_ACTIONS 次）；已宣布结束/倒地的福娃跳过；年兽次数用完后就福娃之间继续轮转。
  // 单人（1 名福娃）时就是「福娃↔年兽」交替。
  function handover(g, cur) {
    if (g.phase !== 'playing') return;
    const n = g.players.length;
    for (let i = cur + 1; i < n; i++) {
      const q = g.players[i];
      if (q && !q.down && !q.passed) { setActive(g, i); return; }
    }
    // 轮到年兽席位（前提：年兽本轮还有行动次数）
    if (g.bossActed < (g.bossActions || BOSS_ACTIONS)) {
      bossAction(g);
      if (g.phase !== 'playing') return;
      for (let i = 0; i < n; i++) {
        const q = g.players[i];
        if (q && !q.down && !q.passed) { setActive(g, i); return; }
      }
      finishRound(g);
      return;
    }
    // 年兽次数用完：绕过已结束的福娃继续轮转（跳过 cur 自己，最后再回到 cur）
    for (let i = 0; i < cur; i++) {
      const q = g.players[i];
      if (q && !q.down && !q.passed) { setActive(g, i); return; }
    }
    const c = g.players[cur];
    if (c && !c.down && !c.passed) { setActive(g, cur); return; }
    finishRound(g);
  }
  function setActive(g, idx) {
    g.turn = idx;
    const np = g.players[idx];
    g.stats.turnCards = np.roundCards || 0;
    g.stats.turnAttacks = np.roundAttacks || 0;
    activate(g, idx);
  }

  // 本轮结算：年兽用完剩余行动 → 贪吃年偷岁 → 倒计时 → 新一轮（重置→摸意图→场地→首位福娃行动）
  function finishRound(g) {
    const acts = g.bossActions || BOSS_ACTIONS;
    while (g.phase === 'playing' && g.bossActed < acts) bossAction(g);
    if (g.phase !== 'playing') return;
    // 守岁符：本轮已触发过的进弃牌堆；没被命中过则继续盖着
    for (const q of g.players) {
      if (q.wardOn) {
        q.wardOn = false;
        const wi = q.traps.findIndex(t => t.id === 'sec_ward');
        if (wi >= 0) q.discard.push(q.traps.splice(wi, 1)[0]);
      }
    }
    gluttonSteal(g);
    if (g.phase !== 'playing') return;
    // v22 非血线胜利（研究建议 3）：本轮无人掉灯火 → 守岁 +1；连续 GUARD_WIN_ROUNDS 轮 → 守岁成功（提前获胜）
    if (g.roundHurt === 0) g.guardStreak = (g.guardStreak || 0) + 1;
    else g.guardStreak = 0;
    if (g.guardStreak > 0) g.events.push({ type: 'guardStreak', n: g.guardStreak, need: GUARD_WIN_ROUNDS });
    if (g.guardStreak >= GUARD_WIN_ROUNDS) {
      g.phase = 'won';
      g.winBy = 'shousui';
      g.events.push({ type: 'guardWin', rounds: g.guardStreak });
      g.events.push({ type: 'win', reason: 'shousui' });
      return;
    }
    if (g.round >= g.deadline) {
      g.phase = 'lost';
      g.events.push({ type: 'lose', reason: 'deadline' });
      return;
    }
    g.round++;
    for (const q of g.players) { q.shield = 0; q.energy = 0; }
    beginRound(g);
    rollBossIntent(g);
    applyFieldStart(g);
    const first = firstAliveFrom(g, 0);
    if (first < 0) {
      g.phase = 'lost';
      g.events.push({ type: 'lose', reason: 'down' });
      return;
    }
    g.turn = first;
    activate(g, first);
  }

  function endTurn(g) {
    if (!g || g.phase !== 'playing') return false;
    const p = g.players[g.turn];
    if (!p || p.down || p.passed) return false;
    if (p.discardDue > 0) return false;
    g.mulliganDone = true;
    if (p.discover && p.discover.length) chooseDiscover(g, 0);
    if (p.discardDue > 0) return false;
    p.passed = true;
    g.events.push({ type: 'endTurn', player: p.id });
    if (g.phase !== 'playing') return true;
    if (activeCount(g) === 0) { finishRound(g); return true; }
    handover(g, p.id);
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
    if ((type === 'swipe' || type === 'slam' || type === 'pierce' || type === 'snatch') && targetIdx !== undefined && targetIdx !== null) it.target = targetIdx | 0;
    g.boss.candidates = [it, makeIntent(g, type === 'charge' ? 'roar' : 'charge')];
    g.boss.realIndex = 0;
    g.boss.intent = g.boss.candidates[0];
    g.boss.revealed = false;
    g.boss.bothReal = (g.form === 'twin');
  }

  root.NianCore = {
    MAX_PLAYERS: MAX_PLAYERS, PLAYER_HP: PLAYER_HP, ENERGY_MAX: ENERGY_MAX, HAND_DRAW: HAND_DRAW,
    SOLO_HP_BONUS: SOLO_HP_BONUS, SOLO_DRAW_BONUS: SOLO_DRAW_BONUS, SOLO_SHORT_HP_MUL: SOLO_SHORT_HP_MUL,
    HAND_LIMIT: HAND_LIMIT, OPENING_BONUS: OPENING_BONUS, MAX_LEVEL: MAX_LEVEL, LAST_HIT_BONUS: LAST_HIT_BONUS, STEAL_AMOUNT: STEAL_AMOUNT,
    MAX_TRAPS: MAX_TRAPS, MAX_EQUIP: MAX_EQUIP, MAX_SUMMONS: MAX_SUMMONS,
    MIN_DECK: MIN_DECK, MAX_DECK: MAX_DECK, MAX_COPIES: MAX_COPIES, validateDeck: validateDeck, soloBlocked: soloBlocked,
    FORMS: FORMS, FORM_SPAN: FORM_SPAN, ARMOR_CAP: ARMOR_CAP, GLUTTON_STEAL: GLUTTON_STEAL,
    ARMOR_HP_MUL: ARMOR_HP_MUL, GLUTTON_HP_OFFSET: GLUTTON_HP_OFFSET, TWIN_HP_MUL: TWIN_HP_MUL, SHORT_DEADLINE_DIV: SHORT_DEADLINE_DIV, formFor: formFor,
    CARDS: CARDS, GROUPS: GROUPS, groupOf: groupOf, DECK_SOLO: DECK_SOLO, DECK_MULTI: DECK_MULTI, deckFor: deckFor,
    SCHOOLS: SCHOOLS, SCHOOL_CORE: SCHOOL_CORE, schoolTag: schoolTag, schoolName: schoolName, linkText: linkText, recommendDeck: recommendDeck,
    ELEM_SHENG: ELEM_SHENG, ELEM_KE: ELEM_KE, elemRule: elemRule, elemText: elemText,
    FIELD_DESC: FIELD_DESC, EQUIP_DESC: EQUIP_DESC, TRAP_DESC: TRAP_DESC,
    INTENT_NAMES: INTENT_NAMES, INTENT_WEIGHTS: INTENT_WEIGHTS, BOSS_DECK: BOSS_DECK, intentHint: intentHint,
    BOSS_CARDS: BOSS_CARDS, bossDesc: bossDesc, MAX_BOSS_TRAPS: MAX_BOSS_TRAPS, MAX_BOSS_SUMMONS: MAX_BOSS_SUMMONS,
    BOSS_ACTIONS: BOSS_ACTIONS, isCombatDef: isCombatDef,
    HIDDEN_HIT_FRAC: HIDDEN_HIT_FRAC, RAGE_POOL: RAGE_POOL, RAGE_RULE: RAGE_RULE, GUARD_WIN_ROUNDS: GUARD_WIN_ROUNDS,
    BOSS_ACTIONS_LATE_FROM: BOSS_ACTIONS_LATE_FROM, BOSS_ACTIONS_LATE: BOSS_ACTIONS_LATE, bossActionsFor: bossActionsFor,
    RESOURCE_BUDGET: RESOURCE_BUDGET, cardBudget: cardBudget, budgetAudit: budgetAudit,
    SUI_DMG_STEP: SUI_DMG_STEP, SUI_DMG_CAP: SUI_DMG_CAP, SUI_ENERGY_COST: SUI_ENERGY_COST, SUI_ENERGY_GAIN: SUI_ENERGY_GAIN,
    suiBonus: suiBonus, suiExchange: suiExchange,
    levelParams: levelParams, createGame: createGame, canPlay: canPlay, evalCond: evalCond, playCard: playCard, endTurn: endTurn,
    drawCards: drawCards, revealIntent: revealIntent, chooseDiscover: chooseDiscover, discardHandCard: discardHandCard, forceIntent: forceIntent,
    mulligan: mulligan, skipMulligan: skipMulligan,
    debugWin: debugWin, debugLose: debugLose,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
