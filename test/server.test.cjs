/* 年兽牌 · 对抗 联机服务测试 —— node test\server.test.cjs（需 ws；启动随机端口服务） */
'use strict';
const path = require('path');
const http = require('http');
const WebSocket = require('ws');
const Core = require(path.join(__dirname, '..', 'duel-core.js'));
const { makeServer } = require(path.join(__dirname, '..', 'server.js'));

let total = 0, fails = 0;
function ok(cond, msg) { total++; if (!cond) { fails++; console.error('  FAIL:', msg); } }
function eq(a, b, msg) { ok(a === b, msg + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); }

class Client {
  constructor(url) { this.url = url; this.msgs = []; this.waiters = []; this.ws = null; }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.url);
      this.ws.on('open', () => resolve());
      this.ws.on('error', reject);
      this.ws.on('message', (d) => { const m = JSON.parse(d.toString()); this.msgs.push(m); this._flush(); });
    });
  }
  _flush() { for (let i = 0; i < this.waiters.length; i++) { const w = this.waiters[i]; const idx = this.msgs.findIndex(w.pred); if (idx >= 0) { const m = this.msgs.splice(idx, 1)[0]; this.waiters.splice(i, 1); i--; w.resolve(m); } } }
  send(o) { this.ws.send(JSON.stringify(o)); }
  wait(pred, timeout = 5000) {
    const idx = this.msgs.findIndex(pred); if (idx >= 0) return Promise.resolve(this.msgs.splice(idx, 1)[0]);
    return new Promise((resolve, reject) => {
      const w = { pred, resolve }; this.waiters.push(w);
      setTimeout(() => { const i = this.waiters.indexOf(w); if (i >= 0) { this.waiters.splice(i, 1); reject(new Error('wait timeout')); } }, timeout);
    });
  }
  waitType(t, timeout) { return this.wait(pred => pred.t === t, timeout); }
  close() { try { this.ws.close(); } catch (e) { } }
}
function get(url) { return new Promise((resolve, reject) => { http.get(url, (res) => { let s = ''; res.on('data', d => s += d); res.on('end', () => resolve({ status: res.statusCode, body: s })); }).on('error', reject); }); }
const D = Core.DEFAULT_DECK, B = Core.recommendDeck('bao');
function findPlayable(state) { const me = state.players[state.you]; if (!me.hand) return -1; for (let i = 0; i < me.hand.length; i++) { const c = Core.CARD[me.hand[i]]; if (c.cost <= me.energy && !(Core.isSecret(c) && me.secrets.length >= Core.MAX_SECRETS)) return i; } return -1; }

(async () => {
  const srv = makeServer();
  const addr = await srv.listen(0, '127.0.0.1');
  const base = 'http://127.0.0.1:' + addr.port, W = 'ws://127.0.0.1:' + addr.port + '/ws';
  const A = new Client(W), Bc = new Client(W);
  let B2 = null;
  try {
    console.log('1. 静态服务');
    eq((await get(base + '/play.html')).status, 200, 'GET /play.html 200');
    eq((await get(base + '/duel-core.js')).status, 200, 'GET /duel-core.js 200');
    eq((await get(base + '/server.js')).status, 404, 'GET /server.js 404（不暴露源码）');
    eq((await get(base + '/style.css')).status, 200, 'GET /style.css 200');

    console.log('2. 建房/加入/准备/开局');
    await A.connect(); await Bc.connect();
    A.send({ t: 'create', name: '阿甲', deck: D });
    const aJ = await A.waitType('joined');
    eq(aJ.seat, 0, 'A 是 0 号座位'); ok(/^[0-9a-f]{24}$/.test(aJ.token), 'A 拿到重连 token');
    const aRoom = await A.wait(pred => pred.t === 'room'); eq(aRoom.players.length, 1, '房间 1 人');
    A.send({ t: 'ready' }); const aErr = await A.waitType('error'); ok(/等另一位玩家/.test(aErr.msg), '单人不能准备：' + aErr.msg);

    Bc.send({ t: 'join', code: aJ.code, name: '阿乙', deck: B });
    const bJ = await Bc.waitType('joined'); eq(bJ.seat, 1, 'B 是 1 号座位');
    await Bc.wait(pred => pred.t === 'room' && pred.players.length === 2);
    await A.wait(pred => pred.t === 'room' && pred.players.length === 2);

    A.send({ t: 'ready' }); await Bc.wait(pred => pred.t === 'room' && pred.players[0].ready);
    Bc.send({ t: 'ready' });
    const views = {};
    views[0] = (await A.waitType('state')).state; views[1] = (await Bc.waitType('state')).state;
    eq(views[0].you, 0, 'A 视角 you=0'); eq(views[1].you, 1, 'B 视角 you=1');
    eq(views[0].players[1].hand, null, 'A 看不到 B 手牌'); eq(views[1].players[0].hand, null, 'B 看不到 A 手牌');
    eq(views[0].players[0].hand.length, 2, 'A 开局 2 张手牌'); eq(views[1].players[1].hand.length, 0, 'B 还没抽');
    eq(views[0].phase, 'playing', '对局开始'); eq(views[0].current, 0, '先手 A 行动');

    async function syncBoth() {
      const [ma, mb] = await Promise.all([A.waitType('state'), (B2 || Bc).waitType('state')]);
      views[0] = ma.state; views[1] = mb.state;
    }

    console.log('3. 回合校验/出牌同步');
    Bc.send({ t: 'action', a: { type: 'play', handIndex: 0 } });
    const e1 = await Bc.waitType('error'); ok(/还没轮到你/.test(e1.msg), 'B 不能抢拍：' + e1.msg);
    await syncBoth(); // 非法操作后服务端会重发 state 给双方
    eq(views[0].current, 0, '非法操作不改变回合');

    console.log('4. 出牌→结束回合→B 抽牌');
    const iP = findPlayable(views[0]); ok(iP >= 0, 'A 有可出的牌');
    const pc = Core.CARD[views[0].players[0].hand[iP]];
    const playedName = pc.name;
    const beforeE = views[0].players[0].energy, beforeHpB = views[0].players[1].hp + views[0].players[1].shield;
    A.send({ t: 'action', a: { type: 'play', handIndex: iP } });
    await syncBoth();
    ok(views[0].players[0].energy !== beforeE || pc.cost === 0 || views[0].log[views[0].log.length - 1].includes('盖下'), '出牌「' + playedName + '」(费 ' + pc.cost + ') 后力气变化或盖牌（energy ' + beforeE + '→' + views[0].players[0].energy + '）');
    // 若触发了发现三选一，处理掉
    if (views[0].pending && views[0].pending.player === 0) {
      A.send({ t: 'action', a: { type: 'discover', idx: 0 } });
      await syncBoth();
    }
    A.send({ t: 'action', a: { type: 'end' } });
    await syncBoth();
    eq(views[0].current, 1, 'A 结束回合后轮到 B');
    eq(views[1].players[1].hand.length, 2, 'B 抽 2 张'); eq(views[1].players[1].energy, 4, 'B 首回合 4 力气');

    console.log('5. 断线/重连');
    Bc.close();
    await A.wait(pred => pred.t === 'presence' && pred.players.some(p => p.seat === 1 && !p.connected), 4000);
    ok(true, 'A 收到 B 掉线通知');
    B2 = new Client(W); await B2.connect();
    B2.send({ t: 'resume', code: aJ.code, token: bJ.token });
    const b2J = await B2.waitType('joined'); eq(b2J.seat, 1, 'B 重连拿回 1 号座位');
    const b2Lobby = await B2.wait(pred => pred.t === 'room'); eq(b2Lobby.you, 1, '重连回大厅信息');
    const b2s = (await B2.waitType('state')).state;
    eq(b2s.you, 1, '重连后拿到自己的状态'); eq(b2s.current, 1, '重连后还在 B 的回合'); eq(b2s.players[1].hand.length, 2, '重连后手牌还在');
    await A.wait(pred => pred.t === 'presence' && pred.players.some(p => p.seat === 1 && p.connected), 4000);
    ok(true, 'A 收到 B 重连通知');
    views[1] = b2s;

    console.log('6. 按打分自动打完（服务端权威）');
    let guard = 0, sawBFirstTurn = false;
    while (views[0].phase === 'playing' && guard++ < 600) {
      const seat = views[0].current;
      const s = views[seat];
      let action;
      if (s.pending && s.pending.player === seat) action = { type: 'discover', idx: 0 };
      else {
        const p = findPlayable(s);
        if (p >= 0) {
          action = { type: 'play', handIndex: p };
        } else action = { type: 'end' };
      }
      (seat === 0 ? A : B2).send({ t: 'action', a: action });
      await syncBoth();
      if (views[0].current === 1 && !sawBFirstTurn && views[1].players[1].energy === 4) sawBFirstTurn = true;
    }
    ok(views[0].phase === 'ended', '对局打到结束（guard=' + guard + '）');
    ok(views[0].winner === 0 || views[0].winner === 1, '胜者合法：' + views[0].winner);
    eq(views[0].winner, views[1].winner, '双方看到的胜者一致');

    console.log('7. 结算后重赛回大厅');
    A.send({ t: 'rematch' });
    const r1 = await A.wait(pred => pred.t === 'room' && pred.started === false, 4000);
    ok(r1.started === false, 'rematch 回大厅等待');

    console.log('8. 离开后剩余玩家座位重绑（leave 回归）');
    A.send({ t: 'leave' });
    await A.waitType('left', 4000);
    const lr = await B2.wait(pred => pred.t === 'room' && pred.players.length === 1, 4000);
    eq(lr.you, 0, 'B 被重排到 0 号座位');
    eq(lr.players[0].seat, 0, '房间列表只剩 B 且 seat 0');
    B2.send({ t: 'deck', deck: D });
    const lr2 = await B2.wait(pred => pred.t === 'room' && pred.players.length === 1, 4000);
    eq(lr2.you, 0, '重绑后 B 发 deck 正常（不再报「房间已关闭」）');
    const C = new Client(W); await C.connect();
    C.send({ t: 'join', code: aJ.code, name: '阿丙', deck: B });
    const cJ = await C.waitType('joined'); eq(cJ.seat, 1, '新玩家 C 加入拿到 1 号座');
    const cL = await C.wait(pred => pred.t === 'room'); eq(cL.players.length, 2, '房间重新 2 人');
    B2.send({ t: 'ready' }); C.send({ t: 'ready' });
    const bs = await B2.waitType('state'); const cs = await C.waitType('state');
    ok(bs.state && cs.state, '重绑后两人准备能正常开局');
    C.close();

    console.log('9. 原型键卡组被拒（R-02）');
    const Dc = new Client(W); await Dc.connect();
    Dc.send({ t: 'create', name: '坏', deck: new Array(30).fill('__proto__') });
    const protoErr = await Dc.waitType('error');
    ok(/卡组不合法/.test(protoErr.msg) && /未知牌/.test(protoErr.msg), '30 张 __proto__ 建房被拒：' + protoErr.msg);
    Dc.send({ t: 'create', name: '坏2', deck: Core.DEFAULT_DECK.slice(0, 28).concat(['__proto__', '__proto__']) });
    const protoErr2 = await Dc.waitType('error');
    ok(/卡组不合法/.test(protoErr2.msg), '28 真牌 + 2 张 __proto__ 建房被拒：' + protoErr2.msg);

    console.log('10. 已绑定 ws 不能再 join/resume 别的房间（R-09）');
    // 上面两次 create 都失败，Dc 还没绑定房间；先正常建一个
    Dc.send({ t: 'create', name: '阿丁', deck: D });
    const dJ = await Dc.waitType('joined'); eq(dJ.seat, 0, 'D 建新房拿到 0 号座');
    await Dc.wait(pred => pred.t === 'room');
    Dc.send({ t: 'join', code: aJ.code, name: '串房', deck: D });
    const bindErr = await Dc.waitType('error');
    ok(/你已在房间里/.test(bindErr.msg), '已绑定 ws 再 join 别的房间被拒：' + bindErr.msg);
    Dc.send({ t: 'resume', code: aJ.code, token: bJ.token });
    const bindErr2 = await Dc.waitType('error');
    ok(/你已在房间里/.test(bindErr2.msg), '已绑定 ws 再 resume 别的房间被拒：' + bindErr2.msg);
    eq(srv.rooms.get(aJ.code).players.length, 2, 'A 房没被串房：仍是 2 人');
    eq(srv.rooms.get(dJ.code).players.length, 1, 'D 的新房只有 D 一人');

    console.log('11. 动作序号去重（R-06 服务端）');
    const Ec = new Client(W); await Ec.connect();
    Ec.send({ t: 'join', code: dJ.code, name: '阿戊', deck: D });
    const eJ = await Ec.waitType('joined'); eq(eJ.seat, 1, 'E 加入 D 的房间拿 1 号座');
    await Ec.wait(pred => pred.t === 'room' && pred.players.length === 2);
    await Dc.wait(pred => pred.t === 'room' && pred.players.length === 2);
    Dc.send({ t: 'ready' }); Ec.send({ t: 'ready' });
    const dv = (await Dc.waitType('state')).state;
    await Ec.waitType('state');
    eq(dv.current, 0, 'D 先手');
    const iD = findPlayable(dv);
    ok(iD >= 0, 'D 有可出的牌');
    const playDef = Core.CARD[dv.players[0].hand[iD]];
    const handBefore = dv.players[0].hand.length, energyBefore = dv.players[0].energy;
    Dc.send({ t: 'action', seq: 1, a: { type: 'play', handIndex: iD } });
    Dc.send({ t: 'action', seq: 1, a: { type: 'play', handIndex: iD } });
    const one = (await Dc.waitType('state')).state;
    await new Promise(r => setTimeout(r, 250));
    // v8.2：默认卡组已变，抽到的牌可能带抽牌/回力气（打更类），按单次出牌的效果算期望，而不是固定 -1
    eq(one.players[0].hand.length, handBefore - 1 + (playDef.draw || 0), '重复 seq 的 play 只生效一次（手牌按单次出牌变化）');
    eq(one.players[0].energy, energyBefore - playDef.cost + (playDef.energy || 0), '力气只扣一次');
    eq(Dc.msgs.filter(m => m.t === 'state' || m.t === 'error').length, 0, '重复 seq 被静默丢弃（没有额外 state/error）');
    Dc.send({ t: 'action', seq: 2, a: { type: 'end' } });
    const two = (await Dc.waitType('state')).state;
    eq(two.current, 1, '下一个 seq 的 end 正常生效');
    Ec.close(); Dc.close();
  } catch (e) {
    fails++; console.error('  EXCEPTION:', e && e.stack || e);
  } finally {
    try { A.close(); if (B2) B2.close(); else Bc.close(); } catch (e) { }
    await srv.close();
  }
  console.log('\n' + (total - fails) + '/' + total + ' passed' + (fails ? ' (' + fails + ' failed)' : ''));
  process.exit(fails ? 1 : 0);
})();
