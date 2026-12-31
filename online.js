/* 年兽牌 · 对抗（联机对战）界面逻辑
 * 服务端权威：server.js + duel-core.js（不改）；本文件只做界面与 WebSocket 客户端。
 * 协议见 server.js 顶部注释；战斗画面每次从 state 整体重画，不保留旧视图。
 * 卡组与 pvp.html 共用 localStorage niancard.pvpDeck；昵称 niancard.pvpName；重连凭证 niancard.pvpSession。
 */
(function () {
  'use strict';

  var Core = window.DuelCore;
  if (!Core) throw new Error('duel-core.js 没有加载');

  var DECK_KEY = 'niancard.pvpDeck';
  var NAME_KEY = 'niancard.pvpName';
  var SESSION_KEY = 'niancard.pvpSession';
  var DEFAULT_NAME = '福娃';
  var SCREENS = ['home', 'room', 'battle'];
  var SCHOOLS = Core.SCHOOLS;
  var SCHOOL_MAP = {};
  SCHOOLS.forEach(function (s) { SCHOOL_MAP[s.id] = s; });

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function cardOf(id) { return Core.CARD[id]; }
  function isFilePage() { return window.location.protocol === 'file:'; }
  function storageGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function storageDel(k) { try { window.localStorage.removeItem(k); } catch (e) { /* 忽略 */ } }
  function errMsg(e) { return e && e.message ? e.message : String(e); }

  // ---------------- 卡组（与 pvp.html 共用 niancard.pvpDeck） ----------------
  var deck = Core.DEFAULT_DECK.slice();
  var deckNotice = '';
  (function loadStoredDeck() {
    var raw = storageGet(DECK_KEY);
    if (raw === null || raw === undefined) return;
    var why = '';
    try {
      var parsed = JSON.parse(raw);
      var v = Core.validateDeck(parsed);
      if (v.ok) { deck = parsed.slice(); return; }
      why = v.error || '';
    } catch (e) { why = '不是有效的 JSON'; }
    deckNotice = '本机保存的卡组不合法（' + why + '），已改用默认卡组。';
    storageSet(DECK_KEY, JSON.stringify(deck));
  })();
  function saveDeck() { return storageSet(DECK_KEY, JSON.stringify(deck)); }
  function sameDeck(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    var ca = {}, cb = {}, k, i;
    for (i = 0; i < a.length; i++) ca[a[i]] = (ca[a[i]] || 0) + 1;
    for (i = 0; i < b.length; i++) cb[b[i]] = (cb[b[i]] || 0) + 1;
    var ka = Object.keys(ca), kb = Object.keys(cb);
    if (ka.length !== kb.length) return false;
    for (k = 0; k < ka.length; k++) if (ca[ka[k]] !== cb[ka[k]]) return false;
    return true;
  }
  function schoolCounts(d) {
    var cnt = { bao: 0, shou: 0, ji: 0, sui: 0 };
    for (var i = 0; i < d.length; i++) {
      var c = Core.CARD[d[i]];
      if (c) cnt[c.school] = (cnt[c.school] || 0) + 1;
    }
    return cnt;
  }
  function deckNameOf(d) {
    if (sameDeck(d, Core.DEFAULT_DECK)) return '默认卡组（爆 + 守）';
    for (var i = 0; i < SCHOOLS.length; i++) {
      if (sameDeck(d, Core.recommendDeck(SCHOOLS[i].id))) return '推荐卡组 · ' + SCHOOLS[i].name;
    }
    return '自定义卡组';
  }
  function deckSummaryOf(d) {
    var c = schoolCounts(d);
    return SCHOOLS.map(function (s) { return s.tag + ' ' + (c[s.id] || 0); }).join(' · ') + ' ｜ ' + d.length + ' 张';
  }
  function applySchool(school) {
    if (!SCHOOL_MAP[school]) return;
    deck = Core.recommendDeck(school);
    saveDeck();
    deckNotice = '';
    renderHome();
    toast('已选用「' + SCHOOL_MAP[school].name + '」推荐卡组');
  }
  function clearStoredDeck() {
    storageDel(DECK_KEY);
    deck = Core.DEFAULT_DECK.slice();
    deckNotice = '';
    renderHome();
    toast('已清空本机卡组存档，改用默认卡组');
  }
  function resetDefaultDeck() {
    deck = Core.DEFAULT_DECK.slice();
    saveDeck();
    deckNotice = '';
    renderHome();
    toast('已恢复默认卡组（爆 + 守）');
  }

  // ---------------- 昵称 ----------------
  var nick = DEFAULT_NAME;
  (function loadName() {
    var raw = storageGet(NAME_KEY);
    if (typeof raw === 'string' && raw.trim()) nick = raw.trim().slice(0, 16);
  })();
  function currentName() {
    var input = $('#nickInput');
    var v = input && input.value ? String(input.value).trim().slice(0, 16) : '';
    return v || nick || DEFAULT_NAME;
  }

  // ---------------- 重连凭证 ----------------
  // localStorage niancard.pvpSession：最近一次 joined 的 {code, token}（协议要求）。
  // 另在 sessionStorage 存一份「本标签页自己的座位」，刷新时优先用它：同一浏览器开两个标签页双打时
  // 各认各的座位，不会互相顶掉；新标签页只有在原主标签页确实已关闭时才接回 localStorage 的座位。
  var SESSION_TAB_KEY = 'niancard.pvpSession.tab';
  var TAB_ID_KEY = 'niancard.pvpTabId';
  var SESSION_OWNER_KEY = 'niancard.pvpSessionOwner';

  function ssGet(k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { window.sessionStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function ssDel(k) { try { window.sessionStorage.removeItem(k); } catch (e) { /* 忽略 */ } }
  function parseSession(raw) {
    if (!raw) return null;
    try {
      var o = JSON.parse(raw);
      if (o && typeof o.code === 'string' && typeof o.token === 'string' && o.code && o.token) return { code: o.code, token: o.token };
    } catch (e) { /* 忽略 */ }
    return null;
  }
  var tabId = (function () {
    var t = ssGet(TAB_ID_KEY);
    if (!t) { t = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); ssSet(TAB_ID_KEY, t); }
    return t;
  })();
  var tabSession = parseSession(ssGet(SESSION_TAB_KEY));
  var probeChan = null;
  try { probeChan = typeof window.BroadcastChannel === 'function' ? new window.BroadcastChannel('niancard.pvpSessionProbe') : null; } catch (e) { probeChan = null; }
  if (probeChan) {
    probeChan.onmessage = function (ev) {
      var d = ev.data;
      if (d && d.t === 'ping' && d.target === tabId) {
        try { probeChan.postMessage({ t: 'pong', tabId: tabId }); } catch (e) { /* 忽略 */ }
      }
    };
  }
  function probeSessionOwner(owner, cb) {
    if (!probeChan) { cb(false); return; }
    var done = false;
    var timer = window.setTimeout(function () { finish(false); }, 400);
    function onMsg(ev) {
      var d = ev.data;
      if (d && d.t === 'pong' && d.tabId === owner) finish(true);
    }
    function finish(alive) {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      try { probeChan.removeEventListener('message', onMsg); } catch (e) { /* 忽略 */ }
      cb(alive);
    }
    probeChan.addEventListener('message', onMsg);
    try { probeChan.postMessage({ t: 'ping', target: owner }); } catch (e) { finish(false); }
  }

  var session = null;   // 本标签页当前会话（resume 成功或 joined 后才有）
  function saveSession() {
    if (!session) return;
    storageSet(SESSION_KEY, JSON.stringify(session));
    storageSet(SESSION_OWNER_KEY, tabId);
    ssSet(SESSION_TAB_KEY, JSON.stringify(session));
    tabSession = { code: session.code, token: session.token };
  }
  function clearSession() {
    session = null;
    storageDel(SESSION_KEY);
    if (storageGet(SESSION_OWNER_KEY) === tabId) storageDel(SESSION_OWNER_KEY);
    ssDel(SESSION_TAB_KEY);
    tabSession = null;
  }

  // ---------------- 运行状态 ----------------
  var ws = null;
  var connState = 'idle';       // idle | connecting | open | closed | blocked
  var awaitingResume = false;   // 已连上就发 resume，等 joined / error
  var retryCount = 0;
  var reconnectTimer = null;
  var waiters = [];             // ensureOpen 的等待者
  var pendingReq = null;        // 'create' | 'join'（防连点）
  var acting = false;           // 已发出 action、还没收到 state/error（防连点）
  var actionSeq = 0;            // 本连接内动作序号（服务端按 seq 丢弃重复/过期动作）
  var mySeat = null;            // 服务端给我的座位（joined/state/lobby.you）
  var lobby = null;             // {code, started, you, players[]}
  var state = null;             // 最近一次服务端 state（已按我脱敏）
  var oppOnline = true;
  var currentScreen = 'home';
  var rematchLock = false;
  var sentDeck = Core.DEFAULT_DECK.slice(); // 本次 create/join 实际提交的卡组（房间页展示用）

  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = String(msg);
    t.classList.add('show');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { t.classList.remove('show'); toastTimer = null; }, 2400);
  }
  function setConn(text, cls) {
    var n = $('#connStatus');
    if (!n) return;
    n.textContent = text;
    n.className = 'conn' + (cls ? ' ' + cls : '');
  }
  function setHomeStatus(text) {
    var n = $('#homeStatus');
    if (n) n.textContent = text || '';
  }
  function setPending(req) {
    pendingReq = req;
    var b1 = $('#btnCreate'), b2 = $('#btnJoin');
    if (b1) b1.disabled = !!req;
    if (b2) b2.disabled = !!req;
  }
  function clearPending() {
    if (pendingReq) setPending(null);
    setHomeStatus('');
  }

  // ---------------- WebSocket ----------------
  function wsUrl() {
    var proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return proto + '//' + window.location.host + '/ws';
  }
  function sendRaw(obj) {
    if (!ws || ws.readyState !== 1) return false;
    try { ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
  }
  function send(obj) {
    if (sendRaw(obj)) return true;
    // 自动重连定时器挂起期间不要抢先 connect() 把定时器清掉：等定时器到点统一重连并 resume
    if (reconnectTimer !== null) { toast('正在重连服务器，请稍候…'); return false; }
    toast('还没连上服务器，请稍候再试');
    if (!isFilePage() && !ws) connect();
    return false;
  }
  function ensureOpen() {
    if (isFilePage()) {
      return Promise.reject(new Error('请运行 node server.js 后访问 http://127.0.0.1:38471/online.html（file:// 不能联机）'));
    }
    if (ws && ws.readyState === 1) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = window.setTimeout(function () { finish(new Error('连接服务器超时，请确认已运行 node server.js')); }, 6000);
      function finish(err) {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        var i = waiters.indexOf(w);
        if (i >= 0) waiters.splice(i, 1);
        if (err) reject(err); else resolve();
      }
      var w = { resolve: function () { finish(); }, reject: function (e) { finish(e); } };
      waiters.push(w);
      if (!ws || ws.readyState > 1) { connect(); }
      else if (ws.readyState === 1) { finish(); }
    });
  }
  function scheduleReconnect() {
    if (reconnectTimer !== null) return;
    if (retryCount >= 5) {
      // 保留 awaitingResume：用户再点操作时 connect() 仍会发 resume，而不是连上却不认房
      awaitingResume = !!session;
      setConn('● 连接已断开，请刷新页面重试', 'bad');
      return;
    }
    retryCount++;
    // 统一条件：一掉线（有 session）就进入待恢复，connect()/onopen 据此补发 resume
    if (session) awaitingResume = true;
    setConn('● 连接断开，正在重连（' + retryCount + '/5）…', 'bad');
    reconnectTimer = window.setTimeout(function () {
      reconnectTimer = null;
      if (!session) { awaitingResume = false; setConn('● 未连接服务器', ''); return; }
      awaitingResume = true;
      connect();
    }, 1500);
  }
  function connect() {
    if (isFilePage()) {
      connState = 'blocked';
      setConn('● 本地文件打开，无法联机：请运行 node server.js 后访问它打印的 http 地址', 'bad');
      return;
    }
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    if (reconnectTimer !== null) { window.clearTimeout(reconnectTimer); reconnectTimer = null; }
    connState = 'connecting';
    setConn('● 正在连接服务器…', 'connecting');
    var sock;
    try { sock = new WebSocket(wsUrl()); }
    catch (e) {
      connState = 'closed';
      setConn('● 无法连接服务器，请确认已运行 node server.js', 'bad');
      if (awaitingResume) scheduleReconnect();
      return;
    }
    ws = sock;
    sock.onopen = function () {
      if (ws !== sock) return;
      connState = 'open';
      retryCount = 0;
      var resuming = !!(session && awaitingResume);
      setConn(resuming ? '● 已连接，正在恢复房间…' : '● 已连接服务器', 'ok');
      waiters.splice(0).forEach(function (w) { w.resolve(); });
      if (resuming) sendRaw({ t: 'resume', code: session.code, token: session.token });
    };
    sock.onmessage = function (ev) {
      if (ws !== sock) return;
      var m = null;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      handle(m);
    };
    sock.onerror = function () { /* 后面 onclose 统一处理 */ };
    sock.onclose = function () {
      if (ws !== sock) return;
      ws = null;
      connState = 'closed';
      acting = false;
      if (pendingReq) { setPending(null); }
      var w = waiters.splice(0);
      w.forEach(function (x) { x.reject(new Error('连接服务器失败，请确认已运行 node server.js')); });
      // 一掉线就置 awaitingResume：即使重连还没到点被触发，连上后 onopen 也会补发 resume
      if (session) { awaitingResume = true; scheduleReconnect(); }
      else { awaitingResume = false; setConn('● 未连接服务器', 'bad'); }
    };
  }
  function forceResume() {
    // 座位变了但老连接上的服务端 ws._seat 还停在旧值（server.js:146-155 只重排 room.players，
    // 不改 ws._seat）。这里自己断开重连一次，让 resume 按 token 重新绑定座位；不改服务端。
    if (!session) return;
    awaitingResume = true;
    var old = ws;
    ws = null;
    try { if (old) old.close(); } catch (e) { /* 忽略 */ }
    connect();
  }
  function beginResume() {
    if (!session) return;
    retryCount = 0;
    awaitingResume = true;
    setHomeStatus('正在恢复上次的房间…');
    if (ws && ws.readyState === 1) sendRaw({ t: 'resume', code: session.code, token: session.token });
    else connect();
  }
  function initSessionAndConnect() {
    if (tabSession) { session = tabSession; beginResume(); return; }
    var localSess = parseSession(storageGet(SESSION_KEY));
    connect();
    if (!localSess) return;
    var owner = storageGet(SESSION_OWNER_KEY);
    if (owner === tabId) {
      session = localSess;
      ssSet(SESSION_TAB_KEY, JSON.stringify(session));
      beginResume();
      return;
    }
    // localStorage 里的座位属于别的标签页：它还活着就不抢；已关闭就把座位接回来（关掉标签页后重开也能回对局）
    probeSessionOwner(owner, function (alive) {
      if (alive || session || pendingReq) return;
      session = localSess;
      ssSet(SESSION_TAB_KEY, JSON.stringify(session));
      storageSet(SESSION_OWNER_KEY, tabId);
      beginResume();
    });
  }

  // ---------------- 消息分发 ----------------
  function handle(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'joined') onJoined(m);
    else if (m.t === 'room') onRoom(m);
    else if (m.t === 'state') onState(m);
    else if (m.t === 'presence') onPresence(m);
    else if (m.t === 'error') onError(m);
    else if (m.t === 'left') onLeftRoom();
    // pong 等忽略
  }
  function onJoined(m) {
    awaitingResume = false;
    acting = false;
    mySeat = m.seat;
    session = { code: m.code, token: m.token };
    saveSession();
    clearPending();
    setConn('● 已连接服务器', 'ok');
  }
  function onRoom(m) {
    var prev = lobby;
    var seatChanged = (typeof m.you === 'number' && mySeat !== null && m.you !== mySeat);
    lobby = {
      code: m.code,
      started: !!m.started,
      you: m.you,
      players: Array.isArray(m.players) ? m.players : []
    };
    if (typeof m.you === 'number') mySeat = m.you;
    if (session && session.code !== m.code) { session.code = m.code; saveSession(); }
    var opp = lobby.players.find(function (p) { return p.seat !== mySeat; });
    if (opp) oppOnline = !!opp.connected;
    if (!m.started) {
      var wasInside = currentScreen === 'room' || currentScreen === 'battle';
      if (currentScreen === 'battle') {
        state = null;
        rematchLock = false;
        hideOverlays();
      }
      renderRoom();
      showScreen('room');
      if (wasInside && prev && prev.players && prev.players.length === 2 && lobby.players.length === 1) {
        toast('对手离开了房间');
      }
      if (seatChanged) forceResume();
    } else {
      renderRoom();
    }
  }
  function onState(m) {
    if (!m.state) return;
    state = m.state;
    acting = false;
    if (state.you === 0 || state.you === 1) mySeat = state.you;
    if (lobby && lobby.players) {
      var lp = lobby.players.find(function (p) { return p.seat !== state.you; });
      if (lp) oppOnline = !!lp.connected;
    }
    rematchLock = false;
    renderBattle();
    if (currentScreen !== 'battle') showScreen('battle');
  }
  function onPresence(m) {
    var players = Array.isArray(m.players) ? m.players : [];
    var opp = players.find(function (p) { return p.seat !== mySeat; });
    if (opp) oppOnline = !!opp.connected;
    if (state) updatePresenceUI();
  }
  function onError(m) {
    var msg = m.msg ? String(m.msg) : '操作失败';
    acting = false;
    if (awaitingResume) {
      awaitingResume = false;
      retryCount = 0;
      setPending(null);
      clearSession();
      resetToHome();
      toast('重连失败：' + msg + '，已回到大厅');
      return;
    }
    setPending(null);
    rematchLock = false;
    var rb = $('#btnRematch');
    if (rb) rb.disabled = false;
    toast(msg);
  }
  function onLeftRoom() {
    clearSession();
    awaitingResume = false;
    acting = false;
    resetToHome();
    toast('已离开房间');
  }

  // ---------------- 画面切换 ----------------
  function showScreen(name) {
    currentScreen = name;
    SCREENS.forEach(function (id) {
      var sec = document.getElementById(id);
      if (sec) sec.classList.toggle('hidden', id !== name);
    });
    document.body.classList.toggle('battle-open', name === 'battle');
    window.scrollTo(0, 0);
  }
  function hideOverlays() {
    var d = $('#discoverModal'), r = $('#resultModal');
    if (d) d.classList.add('hidden');
    if (r) r.classList.add('hidden');
  }
  function resetToHome() {
    lobby = null;
    state = null;
    mySeat = null;
    oppOnline = true;
    rematchLock = false;
    acting = false;
    pendingReq = null;
    hideOverlays();
    var b1 = $('#btnCreate'), b2 = $('#btnJoin');
    if (b1) b1.disabled = false;
    if (b2) b2.disabled = false;
    showScreen('home');
    renderHome();
    setHomeStatus('');
  }

  // ================= 首页 =================
  function renderHome() {
    var nickInput = $('#nickInput');
    if (nickInput && document.activeElement !== nickInput) nickInput.value = nick;
    var nameEl = $('#homeDeckName'), sumEl = $('#homeDeckSummary'), warn = $('#homeDeckWarn');
    if (nameEl) nameEl.textContent = deckNameOf(deck);
    if (sumEl) sumEl.textContent = deckSummaryOf(deck);
    if (warn) {
      if (deckNotice) { warn.textContent = '⚠ ' + deckNotice; warn.classList.remove('hidden'); }
      else { warn.textContent = ''; warn.classList.add('hidden'); }
    }
    $$('.recbtn').forEach(function (b) {
      var on = sameDeck(deck, Core.recommendDeck(b.dataset.school));
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function onCreate() {
    if (pendingReq || awaitingResume) { if (awaitingResume) toast('正在恢复上次的房间，请稍候…'); return; }
    var v = Core.validateDeck(deck);
    if (!v.ok) { toast('卡组不合法：' + v.error); return; }
    setPending('create');
    setHomeStatus('正在连接服务器并创建房间…');
    ensureOpen().then(function () {
      if (!sendRaw({ t: 'create', name: currentName(), deck: deck.slice() })) throw new Error('还没连上服务器，请稍候再试');
      sentDeck = deck.slice();
    }).catch(function (e) {
      setPending(null);
      setHomeStatus('');
      toast(errMsg(e));
    });
  }
  function onJoin() {
    if (pendingReq || awaitingResume) { if (awaitingResume) toast('正在恢复上次的房间，请稍候…'); return; }
    var code = String(($('#codeInput') && $('#codeInput').value) || '').trim();
    if (!/^\d{4}$/.test(code)) {
      toast('请输入 4 位数字房间码');
      if ($('#codeInput')) $('#codeInput').focus();
      return;
    }
    var v = Core.validateDeck(deck);
    if (!v.ok) { toast('卡组不合法：' + v.error); return; }
    setPending('join');
    setHomeStatus('正在加入房间 ' + code + '…');
    ensureOpen().then(function () {
      if (!sendRaw({ t: 'join', code: code, name: currentName(), deck: deck.slice() })) throw new Error('还没连上服务器，请稍候再试');
      sentDeck = deck.slice();
    }).catch(function (e) {
      setPending(null);
      setHomeStatus('');
      toast(errMsg(e));
    });
  }

  // ================= 房间等待页 =================
  function inviteLinkFor(code) {
    if (!code) return '';
    return window.location.origin + window.location.pathname + '?room=' + encodeURIComponent(code);
  }
  function roomHintText() {
    if (!lobby) return '';
    var me = lobby.players.find(function (p) { return p.seat === lobby.you; });
    var others = lobby.players.filter(function (p) { return p.seat !== lobby.you; });
    if (lobby.players.length < 2) return '等待对手加入… 把房间码或邀请链接发给对方';
    var opp = others[0];
    if (me && me.ready && opp && opp.ready) return '双方都已准备，正在开局…';
    if (opp && !opp.connected && !opp.ready) return '对手掉线了，等待重连…';
    if (me && me.ready) return '你已准备，等对手也点「开始准备」…';
    if (opp && opp.ready) return '对手已准备，点「开始准备」就能开局。';
    return '双方到齐了，点「开始准备」就能开局。';
  }
  function renderRoom() {
    if (!lobby) return;
    var codeEl = $('#roomCode');
    if (codeEl) codeEl.textContent = lobby.code || '----';
    var link = inviteLinkFor(lobby.code);
    var linkBox = $('#inviteLink');
    if (linkBox && linkBox.value !== link) linkBox.value = link;

    var box = $('#roomPlayers');
    if (box) {
      box.innerHTML = '';
      lobby.players.slice().sort(function (a, b) { return a.seat - b.seat; }).forEach(function (p) {
        var isMe = p.seat === lobby.you;
        var row = el('div', 'rplayer' + (isMe ? ' me' : ''));
        row.dataset.seat = String(p.seat);
        row.appendChild(el('span', 'rbadge', isMe ? '你' : '对手'));
        row.appendChild(el('span', 'rname', p.name || ('玩家' + (p.seat + 1))));
        var tags = el('span', 'rtags');
        tags.appendChild(el('span', 'rtag' + (p.ready ? ' ok' : ''), p.ready ? '已准备' : '未准备'));
        tags.appendChild(el('span', 'rtag ' + (p.connected ? 'on' : 'off'), p.connected ? '在线' : '掉线'));
        row.appendChild(tags);
        box.appendChild(row);
      });
      if (lobby.players.length < 2) {
        box.appendChild(el('div', 'rplayer empty', '等待对手加入…'));
      }
    }

    var me = lobby.players.find(function (p) { return p.seat === lobby.you; });
    var ready = !!(me && me.ready);
    var btn = $('#btnReady');
    if (btn) {
      btn.textContent = ready ? '取消准备' : '开始准备';
      btn.disabled = lobby.players.length < 2 || !me;
      btn.setAttribute('aria-pressed', ready ? 'true' : 'false');
    }
    var hint = $('#roomHint');
    if (hint) hint.textContent = roomHintText();
    var deckEl = $('#roomDeck');
    if (deckEl) deckEl.textContent = '我提交的卡组：' + deckNameOf(sentDeck) + ' · ' + deckSummaryOf(sentDeck);
  }
  function onReady() {
    if (!lobby) return;
    if (lobby.players.length < 2) { toast('等另一位玩家进房间'); return; }
    send({ t: 'ready' });
  }
  function onRoomDeck() {
    if (!lobby) return;
    var v = Core.validateDeck(deck);
    if (!v.ok) { toast('卡组不合法：' + v.error); return; }
    if (send({ t: 'deck', deck: deck.slice() })) {
      sentDeck = deck.slice();
      toast('已把当前卡组发进房间');
    }
  }
  function onRoomLeave() {
    if (!lobby) { resetToHome(); return; }
    if (!send({ t: 'leave' })) return;
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }
  function copyText(text) {
    return new Promise(function (resolve) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          function () { resolve(true); },
          function () { resolve(fallbackCopy(text)); }
        );
      } else resolve(fallbackCopy(text));
    });
  }
  function onCopyLink() {
    var link = inviteLinkFor(lobby ? lobby.code : '');
    if (!link) return;
    copyText(link).then(function (ok) {
      toast(ok ? '已复制邀请链接' : '复制失败，请手动选中链接复制');
    });
  }

  // ================= 对战 =================
  function chip(key, icon, label, value, cls) {
    var c = el('span', 'chip' + (cls ? ' ' + cls : ''));
    c.dataset.k = key;
    c.appendChild(el('i', 'chipicon', icon));
    c.appendChild(el('span', 'chiplbl', label));
    c.appendChild(el('b', 'chipval', String(value)));
    return c;
  }
  function renderChips(box, p) {
    box.innerHTML = '';
    box.appendChild(chip('hp', '❤️', '灯火', p.hp + '/' + p.maxHp));
    box.appendChild(chip('shield', '🛡️', '护盾', p.shield, p.shield > 0 ? 'shield' : 'zero'));
    box.appendChild(chip('energy', '⚡', '力气', p.energy, p.energy > 0 ? 'energy' : 'zero'));
    box.appendChild(chip('fire', '🔥', '火', p.fire, p.fire > 0 ? 'fire' : 'zero'));
    box.appendChild(chip('hand', '🃏', '手牌', p.handCount));
    box.appendChild(chip('deck', '📚', '牌库', p.deckCount));
    box.appendChild(chip('secrets', '🎴', '盖牌', p.secretsCount + '/' + Core.MAX_SECRETS, p.secretsCount > 0 ? 'secret' : 'zero'));
    box.appendChild(chip('equip', '🗡️', '装备', p.equip ? p.equip.name : '无', p.equip ? 'equip' : 'zero'));
    box.appendChild(chip('field', '🏯', '场地', p.field ? p.field.name : '无', p.field ? 'field' : 'zero'));
  }
  function renderHp(fillSel, textSel, p) {
    var pct = p.maxHp > 0 ? Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100)) : 0;
    $(fillSel).style.width = pct.toFixed(1) + '%';
    $(textSel).textContent = p.hp + ' / ' + p.maxHp;
  }
  function renderReveal(opp) {
    var box = $('#oppReveal');
    if (opp.hand === null || opp.hand === undefined) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');
    box.innerHTML = '';
    box.appendChild(el('span', 'rlbl', '🔮 照妖镜 · 对手手牌'));
    var list = el('span', 'rlist');
    if (!opp.hand.length) {
      list.appendChild(el('span', 'rempty', '对手没有手牌'));
    } else {
      opp.hand.forEach(function (id) {
        var c = cardOf(id);
        if (!c) return;
        var t = el('span', 'rmini' + (c.cat === '攻' ? ' atk' : ''));
        t.appendChild(el('b', 'rmcost', String(c.cost)));
        t.appendChild(document.createTextNode(c.name));
        list.appendChild(t);
      });
    }
    box.appendChild(list);
  }
  function renderSecrets(me) {
    var box = $('#meSecrets');
    box.innerHTML = '';
    box.appendChild(el('span', 'slbl', '🎴 我的盖牌：'));
    if (!me.secrets || !me.secrets.length) {
      box.appendChild(el('span', 'snone', '无'));
    } else {
      me.secrets.forEach(function (id) {
        if (id === '?') { box.appendChild(el('span', 'schip', '盖牌')); return; }
        var c = cardOf(id);
        if (!c) return;
        var s = el('span', 'schip');
        s.appendChild(el('b', 'scost', String(c.cost)));
        s.appendChild(document.createTextNode(c.name));
        box.appendChild(s);
      });
    }
    box.appendChild(el('span', 'stip', '（对手只看到数量）'));
  }
  function canPlay(me, c) {
    if (!c || c.cost > me.energy) return false;
    if (Core.isSecret(c) && (me.secretsCount || 0) >= Core.MAX_SECRETS) return false;
    return true;
  }
  function renderHand(s) {
    var me = s.players[s.you];
    var box = $('#hand');
    box.innerHTML = '';
    var myTurn = s.phase === 'playing' && s.current === s.you && !s.pending && !acting;
    var hand = Array.isArray(me.hand) ? me.hand : [];
    hand.forEach(function (id, i) {
      var c = cardOf(id);
      if (!c) return;
      var card = el('button', 'card');
      card.type = 'button';
      card.dataset.idx = String(i);
      card.dataset.id = id;
      card.dataset.cat = c.cat;
      if (!canPlay(me, c)) card.classList.add('disabled');
      if (myTurn && canPlay(me, c)) card.classList.add('playable');
      if (!myTurn) card.classList.add('locked');
      card.appendChild(el('span', 'cost', String(c.cost)));
      card.appendChild(el('span', 'ccat', c.cat));
      var crow = el('span', 'crow');
      crow.appendChild(el('span', 'cschool', SCHOOL_MAP[c.school] ? SCHOOL_MAP[c.school].tag : '?'));
      crow.appendChild(el('span', 'cname', c.name));
      card.appendChild(crow);
      card.appendChild(el('span', 'cdesc', c.desc));
      card.setAttribute('aria-label', c.name + '，费用 ' + c.cost + '，' + c.cat + '：' + c.desc);
      box.appendChild(card);
    });
    if (!hand.length) {
      box.appendChild(el('div', 'emptyhand', s.phase === 'ended' ? '对局结束' : (myTurn ? '手牌打空了，结束回合抽牌' : '没有手牌')));
    }
  }
  function logClass(line) {
    if (line.indexOf('——') === 0) return 'lsep';
    if (line.indexOf('获胜') >= 0) return 'lwin';
    if (line.indexOf('受到') >= 0 || line.indexOf('伤害') >= 0) return 'ldmg';
    if (line.indexOf('护盾') >= 0) return 'lshield';
    if (line.indexOf('回复') >= 0) return 'lheal';
    if (line.indexOf('火') >= 0) return 'lfire';
    if (line.indexOf('盖下') >= 0 || line.indexOf('盖牌') >= 0 || line.indexOf('陷阱') >= 0) return 'lsecret';
    if (line.indexOf('偷') >= 0 || line.indexOf('弃') >= 0 || line.indexOf('引祸') >= 0 || line.indexOf('少抽') >= 0) return 'ldisrupt';
    return '';
  }
  function renderLog(lines) {
    var box = $('#logBox');
    box.innerHTML = '';
    var arr = Array.isArray(lines) ? lines : [];
    arr.forEach(function (line, i) {
      var cls = logClass(line);
      box.appendChild(el('div', 'lline' + (cls ? ' ' + cls : '') + (i === arr.length - 1 ? ' last' : ''), line));
    });
    box.scrollTop = box.scrollHeight;
  }
  function renderTurn(s) {
    var ind = $('#turnInd');
    var cls = 'you', txt = '';
    if (s.phase === 'ended') { cls = 'ended'; txt = '🏁 对局结束'; }
    else if (s.pending && s.pending.player === s.you) { cls = 'pending'; txt = '🎁 请先选福袋的牌'; }
    else if (s.pending) { cls = 'pending'; txt = '🎁 对手正在开福袋选牌…'; }
    else if (s.current === s.you) { cls = 'you'; txt = '🟢 你的回合 · 力气 ' + s.players[s.you].energy; }
    else {
      cls = 'opp';
      var cur = s.players[s.current];
      txt = '⏳ 等对手行动…（' + (cur && cur.name ? cur.name : '对手') + ' 的回合）';
    }
    ind.className = 'turnind ' + cls;
    ind.textContent = txt;
    var canEnd = s.phase === 'playing' && s.current === s.you && !s.pending && !acting;
    var btnEnd = $('#btnEndTurn');
    if (btnEnd) btnEnd.disabled = !canEnd;
    var btnConcede = $('#btnConcede');
    if (btnConcede) btnConcede.disabled = s.phase !== 'playing';
  }
  function renderDiscover(s) {
    var modal = $('#discoverModal');
    var pd = s.pending;
    var mine = !!(s.phase === 'playing' && pd && pd.type === 'discover' && pd.player === s.you && Array.isArray(pd.options));
    if (!mine) {
      if (!modal.classList.contains('hidden')) modal.classList.add('hidden');
      return;
    }
    var grid = $('#discoverGrid');
    grid.innerHTML = '';
    pd.options.forEach(function (id, i) {
      var c = cardOf(id);
      if (!c) return;
      var b = el('button', 'dchoice');
      b.type = 'button';
      b.dataset.idx = String(i);
      b.dataset.id = id;
      b.dataset.school = c.school;
      var head = el('span', 'dhead');
      head.appendChild(el('span', 'dcost', String(c.cost)));
      head.appendChild(el('span', 'dname', c.name));
      head.appendChild(el('span', 'dccat', c.cat));
      head.appendChild(el('span', 'dsch', SCHOOL_MAP[c.school] ? SCHOOL_MAP[c.school].tag : '?'));
      b.appendChild(head);
      b.appendChild(el('span', 'ddesc', c.desc));
      grid.appendChild(b);
    });
    modal.classList.remove('hidden');
  }
  function renderResult(s) {
    var modal = $('#resultModal');
    if (s.phase !== 'ended' || s.winner === null || s.winner === undefined) {
      if (!modal.classList.contains('hidden')) modal.classList.add('hidden');
      return;
    }
    var win = s.winner === s.you;
    var me = s.players[s.you], opp = s.players[1 - s.you];
    var lastLine = s.log && s.log.length ? s.log[s.log.length - 1] : '';
    var conceded = lastLine.indexOf('认输') >= 0;
    $('#resEmoji').textContent = win ? '🎉' : '💀';
    $('#resTitle').textContent = win ? '你赢了！' : '你输了……';
    if (win) $('#resSub').textContent = conceded ? '对手认输了，干得漂亮！' : '对手的灯火熄灭了，干得漂亮！';
    else $('#resSub').textContent = conceded ? '你认输了，再来一局。' : '你的灯火熄灭了，再来一局。';
    $('#resStats').textContent = '剩余灯火：你 ' + me.hp + ' / ' + me.maxHp + ' · ' + opp.name + ' ' + opp.hp + ' / ' + opp.maxHp;
    var rb = $('#btnRematch');
    if (rb && !rematchLock) rb.disabled = false;
    modal.classList.remove('hidden');
  }
  function updatePresenceUI() {
    var banner = $('#presenceBanner');
    if (banner) banner.classList.toggle('hidden', !!oppOnline);
    var tag = $('#oppConnTag');
    if (tag) {
      tag.textContent = oppOnline ? '在线' : '掉线';
      tag.className = 'ptag ' + (oppOnline ? 'on' : 'off');
    }
  }
  function renderBattle() {
    if (!state) return;
    var s = state;
    var me = s.players[s.you], opp = s.players[1 - s.you];
    if (!me || !opp) return;
    $('#oppName').textContent = opp.name || '对手';
    renderHp('#oppHpFill', '#oppHpText', opp);
    renderChips($('#oppChips'), opp);
    renderReveal(opp);
    $('#meName').textContent = me.name || '我';
    renderHp('#meHpFill', '#meHpText', me);
    renderChips($('#meChips'), me);
    renderSecrets(me);
    $('#handInfo').textContent = '手牌 ' + me.handCount + ' / ' + Core.HAND_MAX;
    $('#pileInfo').textContent = '牌库 ' + me.deckCount + ' · 弃牌 ' + (me.discard ? me.discard.length : 0);
    renderHand(s);
    renderLog(s.log);
    renderTurn(s);
    renderDiscover(s);
    renderResult(s);
    updatePresenceUI();
  }
  function canAct() {
    return !!state && state.phase === 'playing' && state.current === state.you && !state.pending && !acting;
  }
  // 发出一条动作并上锁：收到下一条 state 或 error 才放开（防连点打错牌）
  function sendAction(a) {
    if (acting) return false;
    actionSeq++;
    var ok = send({ t: 'action', seq: actionSeq, a: a });
    if (ok) {
      acting = true;
      renderBattle();
    }
    return ok;
  }
  function onHandClick(e) {
    if (!state || acting) return;
    var card = e.target && e.target.closest ? e.target.closest('.card') : null;
    if (!card) return;
    if (state.phase !== 'playing') { toast('对局已结束'); return; }
    if (state.pending) { toast(state.pending.player === state.you ? '先选完福袋的牌' : '对手正在开福袋，请稍等'); return; }
    if (state.current !== state.you) { toast('还没轮到你'); return; }
    var i = Number(card.dataset.idx);
    if (!Number.isInteger(i)) return;
    sendAction({ type: 'play', handIndex: i });
  }
  function onDiscoverClick(e) {
    if (!state || !state.pending || acting) return;
    var b = e.target && e.target.closest ? e.target.closest('.dchoice') : null;
    if (!b) return;
    var i = Number(b.dataset.idx);
    if (!Number.isInteger(i)) return;
    sendAction({ type: 'discover', idx: i });
  }
  function onEndTurn() {
    if (!canAct()) return;
    sendAction({ type: 'end' });
  }
  function onConcede() {
    if (!state || state.phase !== 'playing') return;
    send({ t: 'action', a: { type: 'concede' } });
  }
  function onRematch() {
    if (!state || state.phase !== 'ended' || rematchLock) return;
    rematchLock = true;
    var b = $('#btnRematch');
    if (b) b.disabled = true;
    if (!send({ t: 'rematch' })) rematchLock = false;
  }
  function onResultLobby() {
    if (!session) { resetToHome(); return; }
    send({ t: 'leave' });
  }

  // ---------------- URL ?room=1234 ----------------
  function readQueryRoom() {
    try {
      var q = new URLSearchParams(window.location.search || '');
      var v = q.get('room');
      if (v && /^\d{4}$/.test(v)) return v;
    } catch (e) { /* 忽略 */ }
    return '';
  }

  // ---------------- 初始化 ----------------
  function init() {
    var nickInput = $('#nickInput');
    if (nickInput) {
      nickInput.value = nick;
      nickInput.addEventListener('input', function () {
        var v = String(nickInput.value || '').trim().slice(0, 16);
        if (v) { nick = v; storageSet(NAME_KEY, v); }
        else storageDel(NAME_KEY);
      });
      nickInput.addEventListener('blur', function () {
        if (!String(nickInput.value || '').trim()) nickInput.value = nick;
      });
    }
    var codeInput = $('#codeInput');
    var qr = readQueryRoom();
    if (codeInput) {
      if (qr) codeInput.value = qr;
      codeInput.addEventListener('input', function () {
        var v = String(codeInput.value || '').replace(/\D+/g, '').slice(0, 4);
        if (v !== codeInput.value) codeInput.value = v;
      });
      codeInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') onJoin(); });
    }

    // 首页
    $('#btnCreate').addEventListener('click', onCreate);
    $('#btnJoin').addEventListener('click', onJoin);
    $$('.recbtn').forEach(function (b) {
      b.addEventListener('click', function () { applySchool(b.dataset.school); });
    });
    $('#btnDeckClear').addEventListener('click', clearStoredDeck);
    $('#btnDeckDefault').addEventListener('click', resetDefaultDeck);

    // 房间
    $('#btnCopyLink').addEventListener('click', onCopyLink);
    $('#btnReady').addEventListener('click', onReady);
    $('#btnRoomDeck').addEventListener('click', onRoomDeck);
    $('#btnRoomLeave').addEventListener('click', onRoomLeave);

    // 对战
    $('#hand').addEventListener('click', onHandClick);
    $('#discoverGrid').addEventListener('click', onDiscoverClick);
    $('#btnEndTurn').addEventListener('click', onEndTurn);
    $('#btnConcede').addEventListener('click', onConcede);
    $('#btnRematch').addEventListener('click', onRematch);
    $('#btnResultLobby').addEventListener('click', onResultLobby);

    // 离开页面的提示（只点链接、且在房间/对局里时）；不用 beforeunload，刷新自动重连不弹窗
    $$('a[href="pvp.html"], a[href="play.html"]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        if (currentScreen !== 'room' && currentScreen !== 'battle') return;
        if (!window.confirm('离开页面会掉线（房间会保留几分钟，回来可自动重连），确定离开？')) e.preventDefault();
      });
    });

    renderHome();
    if (isFilePage()) {
      connState = 'blocked';
      setConn('● 本地文件打开，无法联机：请运行 node server.js 后访问它打印的 http 地址', 'bad');
      setHomeStatus('联机需要先运行 node server.js，再用它打印的 http 地址打开本页。');
    } else {
      initSessionAndConnect();
    }

    // 自测/调试用（只读）
    window.__nianOnline = {
      screen: function () { return currentScreen; },
      state: function () { return state; },
      lobby: function () { return lobby; },
      session: function () { return session ? { code: session.code, token: session.token } : null; },
      deck: function () { return deck.slice(); },
      sentDeck: function () { return sentDeck.slice(); },
      conn: function () { return connState; },
      seat: function () { return mySeat; },
      oppOnline: function () { return oppOnline; },
      waitingResume: function () { return awaitingResume; },
      acting: function () { return acting; }
    };
  }

  init();
})();
