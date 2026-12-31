/* 年兽牌 · 除夕守岁 —— 成就与星级（纯函数，无 DOM；浏览器挂 window.NianAchievements，Node 用 vm 加载）
 * 用法：const newly = NianAchievements.applyMatch(match, profile);
 *   match = { won, level, players, hp:[..], maxHp, hpLost, firecrackers, doubles, maxTurnCards, attackCards,
 *             maxTurnAttacks, blocked, healedOther, cardsPlayed, damageDealt,
 *             trapsTriggered, fieldsPlayed, equipsPlayed, condPasses,
 *             perf:[{score, stolen, interrupts, lastHit}], winnerId }   // 抢岁版新增，旧字段可缺省
 *   profile = { unlocked:{id:true}, stats:{ totalGames, totalWins, totalCards, totalDamage, bestLevel } }
 *   winnerId：多人通关时岁数唯一最高者的下标；并列或单人 = -1。
 */
(function (root) {
  'use strict';

  const LIST = [
    { id: 'first-win', name: '初战告捷', icon: '🎆', desc: '第一次把年兽的凶气打光' },
    { id: 'lv3', name: '三阳开泰', icon: '🏮', desc: '通关第 3 年' },
    { id: 'lv5', name: '五福临门', icon: '🎊', desc: '通关第 5 年' },
    { id: 'lv10', name: '十年守岁', icon: '🎇', desc: '通关第 10 年' },
    { id: 'nohurt', name: '无伤守岁', icon: '🛡️', desc: '通关时没有掉过灯火' },
    { id: 'crackers', name: '鞭炮齐鸣', icon: '🧨', desc: '单局打出 ≥ 6 张攻击牌' },
    { id: 'doubles', name: '连珠炮', icon: '💥', desc: '单回合打出 ≥ 3 张攻击牌' },
    { id: 'streak', name: '连招', icon: '🔥', desc: '单回合打出 ≥ 4 张牌' },
    { id: 'shield', name: '固若金汤', icon: '🧱', desc: '单局护盾挡掉 ≥ 15 点伤害' },
    { id: 'trap', name: '陷阱大师', icon: '🪤', desc: '单局触发 ≥ 2 次陷阱' },
    { id: 'field', name: '风水宝地', icon: '⛩️', desc: '单局打出 ≥ 2 张场地牌' },
    { id: 'equip', name: '披挂上阵', icon: '⚔️', desc: '单局打出 ≥ 2 件装备' },
    { id: 'cond', name: '妙算', icon: '🧠', desc: '单局让 ≥ 2 张条件牌条件成立' },
    { id: 'coop', name: '并肩守岁', icon: '🤝', desc: '多人（≥2 人）合作通关' },
    { id: 'healer', name: '妙手回春', icon: '💖', desc: '单局给队友回复 ≥ 3 点灯火' },
    { id: 'practice', name: '勤学苦练', icon: '📜', desc: '累计通关 3 次' },
    { id: 'suiwang', name: '岁王', icon: '👑', desc: '多人通关且岁数第一' },
    { id: 'lasthit', name: '一锤定音', icon: '🎯', desc: '单局有人打出最后一击（+5 岁）' },
    { id: 'thief', name: '窃岁高手', icon: '🥷', desc: '单局有人从对手那里偷走 ≥ 4 岁' },
    { id: 'gremlin', name: '拆台王', icon: '😈', desc: '单局有人出 ≥ 3 张干扰牌（绊脚/窃岁/引祸）' },
  ];

  function emptyProfile() {
    return {
      unlocked: {},
      stats: { totalGames: 0, totalWins: 0, totalCards: 0, totalDamage: 0, bestLevel: 0 },
    };
  }

  // 星级：1★ 通关；2★ 通关且全员灯火 ≥ 一半；3★ 通关且全员满灯火、一滴没掉
  function starsFor(match) {
    if (!match || !match.won) return 0;
    const hp = Array.isArray(match.hp) ? match.hp : [];
    const maxHp = match.maxHp || 30;
    if (hp.length && hp.every(h => h >= maxHp) && (match.hpLost || 0) === 0) return 3;
    const half = Math.ceil(maxHp / 2);
    if (hp.length && hp.every(h => h >= half)) return 2;
    return 1;
  }

  const TESTS = {
    'first-win': (m, p) => p.stats.totalWins >= 1,
    'lv3': (m) => !!m.won && m.level >= 3,
    'lv5': (m) => !!m.won && m.level >= 5,
    'lv10': (m) => !!m.won && m.level >= 10,
    'nohurt': (m) => !!m.won && (m.hpLost || 0) === 0,
    'crackers': (m) => (m.attackCards || 0) >= 6,
    'doubles': (m) => (m.maxTurnAttacks || 0) >= 3,
    'streak': (m) => (m.maxTurnCards || 0) >= 4,
    'shield': (m) => (m.blocked || 0) >= 15,
    'trap': (m) => (m.trapsTriggered || 0) >= 2,
    'field': (m) => (m.fieldsPlayed || 0) >= 2,
    'equip': (m) => (m.equipsPlayed || 0) >= 2,
    'cond': (m) => (m.condPasses || 0) >= 2,
    'coop': (m) => !!m.won && (m.players || 1) >= 2,
    'healer': (m) => (m.healedOther || 0) >= 3,
    'practice': (m, p) => p.stats.totalWins >= 3,
    'suiwang': (m) => !!m.won && (m.players || 1) >= 2 && m.winnerId >= 0,
    'lasthit': (m) => Array.isArray(m.perf) && m.perf.some(x => x && x.lastHit),
    'thief': (m) => Array.isArray(m.perf) && m.perf.some(x => x && x.stolen >= 4),
    'gremlin': (m) => Array.isArray(m.perf) && m.perf.some(x => x && x.interrupts >= 3),
  };

  function isPlainObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function num(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
  const STAT_KEYS = ['totalGames', 'totalWins', 'totalCards', 'totalDamage', 'bestLevel'];

  // 把存档规范成可用的结构（坏存档不抛错）：unlocked 必须是普通对象、stats 必须是普通对象且各计数是有限数字
  function normalizeProfile(profile) {
    const p = isPlainObj(profile) ? profile : emptyProfile();
    if (!isPlainObj(p.unlocked)) p.unlocked = {};
    if (!isPlainObj(p.stats)) p.stats = emptyProfile().stats;
    for (const k of STAT_KEYS) if (typeof p.stats[k] !== 'number' || !Number.isFinite(p.stats[k])) p.stats[k] = 0;
    return p;
  }

  // 把一局结果并入存档，返回本局新解锁的成就 id 列表（顺序同 LIST）
  function applyMatch(match, profile) {
    profile = normalizeProfile(profile);
    const m = (match && typeof match === 'object') ? match : {};
    const st = profile.stats;
    st.totalGames += 1;
    if (m.won) {
      st.totalWins += 1;
      st.bestLevel = Math.max(st.bestLevel, num(m.level));
    }
    st.totalCards += num(m.cardsPlayed);
    st.totalDamage += num(m.damageDealt);
    const newly = [];
    for (const a of LIST) {
      if (profile.unlocked[a.id]) continue;
      const test = TESTS[a.id];
      if (test && test(m, profile)) {
        profile.unlocked[a.id] = true;
        newly.push(a.id);
      }
    }
    return newly;
  }

  function countUnlocked(profile) {
    let n = 0;
    for (const a of LIST) if (profile && profile.unlocked && profile.unlocked[a.id]) n++;
    return n;
  }
  function get(id) {
    for (const a of LIST) if (a.id === id) return a;
    return null;
  }

  root.NianAchievements = {
    LIST: LIST, emptyProfile: emptyProfile, starsFor: starsFor, applyMatch: applyMatch,
    countUnlocked: countUnlocked, get: get,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
