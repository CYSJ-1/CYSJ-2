/* 对抗版 AI 对 AI 平衡模拟：5 套卡组（默认 + 4 流派推荐）两两对战，各先手/后手 n 局
 * 用法：node tools/sim-duel.cjs [每对局数=90]（默认 5 套牌两两、先后手各 n 局；如 1000 → 20000 局）
 */
'use strict';
const path = require('path');
const Core = require(path.join(__dirname, '..', 'duel-core.js'));
const AI = require(path.join(__dirname, '..', 'duel-ai.js'));
const n = Number(process.argv[2] || 90);
const decks = { default: Core.DEFAULT_DECK };
for (const s of Core.SCHOOLS) decks[s.id] = Core.recommendDeck(s.id);
const names = Object.keys(decks);
const win = {}; names.forEach(a => { win[a] = { w: 0, g: 0 }; });
// first[a][b] = a 先手对 b 的 {w,g}；second[a][b] = a 后手对 b 的 {w,g}
const first = {}, second = {};
names.forEach(a => { first[a] = {}; second[a] = {}; names.forEach(b => { first[a][b] = { w: 0, g: 0 }; second[a][b] = { w: 0, g: 0 }; }); });
const fw = { w: 0, g: 0 };
const turns = [];
let seed = 1;
for (const a of names) for (const b of names) {
  if (a === b) continue;
  for (let i = 0; i < n; i++) {
    // a 先手
    let g = Core.createGame({ p1: { name: 'P1', deck: decks[a].slice() }, p2: { name: 'P2', deck: decks[b].slice() }, seed: seed++ });
    let guard = 0;
    while (g.phase === 'playing' && guard++ < 1000) { if (g.pending) { AI.chooseDiscover(g, g.current); continue; } AI.takeTurn(g, g.current); }
    if (g.phase === 'ended') {
      const aw = g.winner === 0;
      win[a].g += 1; win[b].g += 1; if (aw) win[a].w++; else win[b].w++;
      first[a][b].g++; if (aw) first[a][b].w++;
      second[b][a].g++; if (!aw) second[b][a].w++;
      fw.g++; if (aw) fw.w++;
      turns.push(g.turnNo);
    }
  }
}
const fmt = x => (100 * x).toFixed(1) + '%';
console.log('非内战对局数 ' + (names.length * (names.length - 1) * n) + '（种子 1..' + (seed - 1) + '），每对先后手各 ' + n + ' 局');
console.log('先手胜率 ' + fmt(fw.w / fw.g) + '（' + fw.w + '/' + fw.g + '）');
console.log('卡组总胜率（不含内战）：');
names.forEach(x => console.log('  ' + x.padEnd(8) + fmt(win[x].w / win[x].g) + '（' + win[x].w + '/' + win[x].g + '）'));
console.log('两两对局（行 先手 对 列 后手 的胜率 | 行 后手 对 列 先手）：');
let head = '          '; names.forEach(b => head += b.padEnd(22)); console.log(head);
for (const a of names) {
  let row = a.padEnd(10);
  for (const b of names) {
    if (a === b) { row += '-'.padEnd(22); continue; }
    const f1 = first[a][b], s2 = second[a][b];
    row += (fmt(f1.w / f1.g) + ' | ' + fmt(s2.w / s2.g)).padEnd(22);
  }
  console.log(row);
}
turns.sort((x, y) => x - y);
console.log('回合数 中位 ' + turns[Math.floor(turns.length / 2)] + ' 平均 ' + (turns.reduce((s, x) => s + x, 0) / turns.length).toFixed(1));
