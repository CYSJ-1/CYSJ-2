/* 年兽牌 · 对抗 联机房间服务（Node + ws，服务端权威）
 * 用法：node server.js [端口]   （默认 38471；打印局域网地址）
 * 协议（JSON over WebSocket）：
 *   客户端→服务端：create{name,deck} / join{code,name,deck} / resume{code,token} / deck{deck} / ready{} /
 *                 action{seq?,a:{type:'play',handIndex}|{type:'end'}|{type:'discover',idx}|{type:'concede'}} / rematch{} / leave{}
 *   服务端→客户端：joined{code,seat,token} / room{code,started,you,players[]} / state{state} / presence{players[]} / error{msg} / pong
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const DuelCore = require('./duel-core.js');

const ROOT = __dirname;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const ALLOW = new Set(['play.html', 'index.html', 'pvp.html', 'online.html', 'style.css', 'pvp.css', 'online.css', 'core.js', 'game.js', 'achievements.js', 'duel-core.js', 'duel-ai.js', 'pvp.js', 'online.js']);
const ROOM_TTL = 30 * 60 * 1000, EMPTY_TTL = 5 * 60 * 1000, MAX_MSG = 8 * 1024;

function makeServer(opts) {
  opts = opts || {};
  const rooms = new Map();

  const server = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, 'http://x');
      let p = decodeURIComponent(u.pathname);
      if (p === '/' || p === '') p = '/play.html';
      const name = p.replace(/^\/+/, '');
      if (!ALLOW.has(name)) { res.writeHead(404); res.end('not found'); return; }
      const file = path.join(ROOT, name);
      if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      fs.readFile(file, (err, buf) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(name)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        res.end(buf);
      });
    } catch (e) { res.writeHead(500); res.end('err'); }
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG });
  const send = (ws, obj) => { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); } catch (e) { } } };
  const err = (ws, msg) => send(ws, { t: 'error', msg: String(msg) });
  function newCode() { let c; do { c = String(1000 + crypto.randomInt(9000)); } while (rooms.has(c)); return c; }
  function lobby(room, seat) {
    return { t: 'room', code: room.code, started: !!room.game, you: seat, players: room.players.map(p => ({ seat: p.seat, name: p.name, ready: p.ready, connected: p.connected })) };
  }
  function broadcastLobby(room) { room.players.forEach(p => send(p.ws, lobby(room, p.seat))); }
  function sendState(room) {
    if (!room.game) return;
    room.players.forEach(p => { if (p.connected && p.ws) send(p.ws, { t: 'state', state: DuelCore.stateFor(room.game, p.seat) }); });
  }
  function broadcastPresence(room) {
    if (!room.game) return;
    room.players.forEach(p => send(p.ws, { t: 'presence', players: room.players.map(q => ({ seat: q.seat, connected: q.connected, name: q.name })) }));
  }
  function startGame(room) {
    const [a, b] = room.players;
    room.game = DuelCore.createGame({ p1: { name: a.name, deck: a.deck }, p2: { name: b.name, deck: b.deck }, seed: (Date.now() >>> 0) || 1 });
    room.players.forEach(p => { p.ready = false; });
    room.startedAt = Date.now();
    sendState(room);
  }
  function bind(ws, room, seat, token) {
    room.players[seat].ws = ws; room.players[seat].connected = true;
    ws._roomCode = room.code; ws._seat = seat;
    ws._lastSeq = 0; // 每次（重）绑定清空动作序号；客户端 action 带 seq 去重
    send(ws, { t: 'joined', code: room.code, seat, token });
    send(ws, lobby(room, seat));
    if (room.game) { send(ws, { t: 'state', state: DuelCore.stateFor(room.game, seat) }); broadcastPresence(room); }
  }
  function applyAction(room, seat, a) {
    const g = room.game;
    if (!g) throw new Error('对局还没开始');
    if (g.phase !== 'playing') throw new Error('对局已结束');
    if (!a || typeof a !== 'object') throw new Error('无效动作');
    if (a.type === 'play') DuelCore.playCard(g, seat, a.handIndex);
    else if (a.type === 'end') DuelCore.endTurn(g, seat);
    else if (a.type === 'discover') DuelCore.chooseDiscover(g, seat, a.idx);
    else if (a.type === 'concede') DuelCore.concede(g, seat);
    else throw new Error('未知动作');
  }

  wss.on('connection', (ws) => {
    ws._alive = true;
    ws.on('pong', () => { ws._alive = true; });
    ws.on('message', (buf) => {
      let m; try { m = JSON.parse(buf.toString('utf8')); } catch (e) { return err(ws, '消息不是 JSON'); }
      if (!m || typeof m.t !== 'string') return err(ws, '消息缺少 t');
      try {
        if (m.t === 'ping') return send(ws, { t: 'pong' });
        if (m.t === 'create') {
          if (ws._roomCode) throw new Error('你已在房间里');
          const name = String(m.name || '玩家').slice(0, 16) || '玩家';
          const v = DuelCore.validateDeck(m.deck); if (!v.ok) throw new Error('卡组不合法：' + v.error);
          const code = newCode();
          const room = { code, createdAt: Date.now(), lastSeen: Date.now(), players: [{ seat: 0, name, deck: m.deck.slice(), ready: false, connected: true, ws, token: crypto.randomBytes(12).toString('hex') }], game: null };
          rooms.set(code, room); bind(ws, room, 0, room.players[0].token); return;
        }
        if (m.t === 'join' || m.t === 'resume') {
          if (ws._roomCode) throw new Error('你已在房间里');
          const room = rooms.get(String(m.code || '').trim());
          if (!room) throw new Error('房间不存在或已过期');
          room.lastSeen = Date.now();
          if (m.t === 'resume') {
            const idx = room.players.findIndex(p => p.token === m.token);
            if (idx < 0) throw new Error('房间或座位凭证不对');
            if (room.players[idx].connected && room.players[idx].ws && room.players[idx].ws.readyState === 1) { try { room.players[idx].ws.close(); } catch (e) { } }
            bind(ws, room, idx, room.players[idx].token); return;
          }
          if (room.game) throw new Error('对局已开始，不能加入');
          if (room.players.length >= 2) throw new Error('房间已满');
          const name = String(m.name || '玩家').slice(0, 16) || '玩家';
          const v = DuelCore.validateDeck(m.deck); if (!v.ok) throw new Error('卡组不合法：' + v.error);
          const seat = room.players.length;
          room.players.push({ seat, name, deck: m.deck.slice(), ready: false, connected: true, ws, token: crypto.randomBytes(12).toString('hex') });
          bind(ws, room, seat, room.players[seat].token); broadcastLobby(room); return;
        }
        if (!ws._roomCode) throw new Error('你还没进房间');
        const room = rooms.get(ws._roomCode); const seat = ws._seat;
        if (!room || !room.players[seat]) throw new Error('房间已关闭');
        room.lastSeen = Date.now();
        if (m.t === 'deck') {
          if (room.game) throw new Error('对局已开始，不能换卡组');
          const v = DuelCore.validateDeck(m.deck); if (!v.ok) throw new Error('卡组不合法：' + v.error);
          room.players[seat].deck = m.deck.slice(); broadcastLobby(room); return;
        }
        if (m.t === 'ready') {
          if (room.game) throw new Error('对局已开始');
          if (room.players.length < 2) throw new Error('等另一位玩家进房间');
          const v = DuelCore.validateDeck(room.players[seat].deck); if (!v.ok) throw new Error('卡组不合法：' + v.error);
          room.players[seat].ready = !room.players[seat].ready;
          if (room.players.every(p => p.ready)) startGame(room); else broadcastLobby(room);
          return;
        }
        if (m.t === 'action') {
          if (!room.game) throw new Error('对局还没开始');
          // 同一连接内 seq 必须递增：重复/过期直接丢弃
          if (m.seq !== undefined) {
            if (!Number.isInteger(m.seq) || m.seq <= 0) throw new Error('无效的动作序号');
            // 重复/过期的 seq 直接丢弃（不报错、不回 state）：第一次的 state 已经回给客户端
            if (m.seq <= (ws._lastSeq || 0)) return;
            ws._lastSeq = m.seq;
          }
          try { applyAction(room, seat, m.a); } catch (e) { err(ws, e.message); sendState(room); return; }
          sendState(room); return;
        }
        if (m.t === 'rematch') {
          if (!room.game) throw new Error('还没开局');
          if (room.game.phase === 'playing') throw new Error('对局还在进行');
          room.players.forEach(p => { p.ready = false; });
          room.game = null; broadcastLobby(room); return;
        }
        if (m.t === 'leave') {
          if (room.game && room.game.phase === 'playing') { try { DuelCore.concede(room.game, seat); } catch (e) { } sendState(room); }
          const idx = room.players.findIndex(p => p.seat === seat);
          if (idx >= 0) room.players.splice(idx, 1);
          room.players.forEach((p, i) => { p.seat = i; if (p.ws) p.ws._seat = i; });
          ws._roomCode = null; ws._seat = null;
          send(ws, { t: 'left' });
          if (!room.players.length) rooms.delete(room.code);
          else { room.game = null; room.players.forEach(p => { p.ready = false; }); broadcastLobby(room); }
          return;
        }
        throw new Error('未知消息类型');
      } catch (e) { err(ws, e.message || e); }
    });
    ws.on('close', () => {
      if (!ws._roomCode) return;
      const room = rooms.get(ws._roomCode); if (!room) return;
      const p = room.players.find(q => q.seat === ws._seat);
      if (p && p.ws === ws) { p.connected = false; p.ws = null; }
      room.lastSeen = Date.now();
      if (room.game) broadcastPresence(room); else broadcastLobby(room);
    });
  });

  // 心跳 + 房间清理
  const timer = setInterval(() => {
    const now = Date.now();
    for (const ws of wss.clients) { if (ws._alive === false) { try { ws.terminate(); } catch (e) { } continue; } ws._alive = false; try { ws.ping(); } catch (e) { } }
    for (const [code, room] of rooms) {
      const anyOnline = room.players.some(p => p.connected);
      if ((!anyOnline && now - room.lastSeen > EMPTY_TTL) || now - room.createdAt > ROOM_TTL) { room.players.forEach(p => { if (p.ws) try { p.ws.close(); } catch (e) { } }); rooms.delete(code); }
    }
  }, 30000);
  timer.unref && timer.unref();

  function listen(port, host) { return new Promise((resolve) => server.listen(port, host || '0.0.0.0', () => resolve(server.address()))); }
  function close() { clearInterval(timer); return new Promise((resolve) => { wss.clients.forEach(c => { try { c.terminate(); } catch (e) { } }); wss.close(() => server.close(() => resolve())); }); }
  return { server, wss, rooms, listen, close };
}

module.exports = { makeServer, ALLOW };

if (require.main === module) {
  const port = Number(process.argv[2] || process.env.PORT || 38471);
  const s = makeServer();
  s.listen(port).then((addr) => {
    const os = require('os'); const ips = [];
    for (const list of Object.values(os.networkInterfaces())) for (const ni of list || []) if (ni.family === 'IPv4' && !ni.internal) ips.push(ni.address);
    console.log('年兽牌·对抗 联机服务已启动，端口 ' + addr.port);
    console.log('本机：http://127.0.0.1:' + addr.port + '/online.html');
    ips.forEach(ip => console.log('局域网：http://' + ip + ':' + addr.port + '/online.html'));
    console.log('（同一 Wi-Fi / 热点下，把局域网地址发给另一位玩家，或用房间码加入）');
  }).catch(e => { console.error('启动失败：', e.message); process.exit(1); });
}
