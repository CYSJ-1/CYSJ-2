// 单机平衡模拟（team bot，和早期 sim-c 同策略；bot 不会按形态改打法，只作难度参考）
// 用法：node tools/sim-v7.cjs [seeds=200]（5 套牌 × 1/2/4 人 × 5 年份 × N 种子）
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const code = fs.readFileSync(path.join(__dirname, '..', 'core.js'), 'utf8');
const ctx = { console };
vm.createContext(ctx);
vm.runInContext(code, ctx);
const Core = ctx.NianCore;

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
function teamTurn(g) {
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
        const id = p.hand[i].id;
        if (id === 'laststand' && most.hp > 10) { /* skip */ }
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
function autoPlay(level, players, seed, deck) {
  const g = Core.createGame({ level, players, seed, deck });
  let guard = 0;
  while (g.phase === 'playing' && guard++ < 200) teamTurn(g);
  return g;
}

// v7 流派平衡模拟：5 套牌（默认 + 4 流派推荐 30 张）× 3 种人数 × 5 个年份 × N 种子
const seeds = Number(process.argv[2] || 200);
const modes = [1, 2, 4];
const levels = [1, 4, 7, 10, 13];
const rows = [];
const decks = [{ key: 'default' }].concat(Core.SCHOOLS.map(s => ({ key: s.id })));
for (const players of modes) {
  for (const dk of decks) {
    const deck = dk.key === 'default' ? undefined : Core.recommendDeck(dk.key, players);
    for (const level of levels) {
      let wins = 0, deadline = 0, down = 0, rd = 0;
      for (let s = 0; s < seeds; s++) {
        const r = autoPlay(level, players, 1000 + s, deck);
        if (r.phase === 'won') wins++;
        else if (r.events.some(e => e.type === 'lose' && e.reason === 'deadline')) deadline++;
        else down++;
        rd += r.round;
      }
      rows.push({
        players, deck: dk.key, level, form: Core.formFor(level).id,
        winRate: +(wins / seeds).toFixed(2), deadline, down, avgRound: +(rd / seeds).toFixed(1),
      });
    }
  }
}
console.table(rows);
