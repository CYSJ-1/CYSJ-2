/* 年兽牌 · 对抗（人机测试）界面逻辑
 * 规则与 AI 在 duel-core.js / duel-ai.js（不改）；本文件只做界面。
 * 所有战斗画面都从 DuelCore.stateFor(g, 0) 每次重画，不保留旧视图。
 * 人机：玩家 0（先手，福娃），电脑 1（后手，电脑）；AI 用 DuelAI.takeTurn(g, 1)。
 * 可选 URL 参数 ?seed=123 固定随机种子（调试/复现用）。
 */
(function () {
  'use strict';

  var Core = window.DuelCore;
  var AI = window.DuelAI;
  if (!Core || !AI) {
    throw new Error('duel-core.js / duel-ai.js 没有加载');
  }

  var STORE_KEY = 'niancard.pvpDeck';
  var SCHOOL_KEY = 'niancard.pvpSchool';
  var SCREENS = ['home', 'deck', 'battle'];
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

  // ---------------- URL 种子（可选） ----------------
  var forcedSeed = null;
  (function readSeed() {
    try {
      var q = new URLSearchParams(window.location.search || '');
      var n = Number(q.get('seed'));
      if (Number.isFinite(n) && n > 0) forcedSeed = n >>> 0;
    } catch (e) { /* 忽略 */ }
  })();

  // ---------------- 卡组读写 ----------------
  var deck = Core.DEFAULT_DECK.slice();
  var deckNotice = '';
  (function loadStoredDeck() {
    var raw = null;
    try { raw = window.localStorage.getItem(STORE_KEY); } catch (e) { raw = null; }
    if (raw === null || raw === undefined) return;
    var ok = false;
    var why = '';
    try {
      var parsed = JSON.parse(raw);
      var v = Core.validateDeck(parsed);
      ok = v.ok;
      why = v.error || '';
      if (ok) { deck = parsed.slice(); return; }
    } catch (e) {
      why = '不是有效的 JSON';
    }
    deckNotice = '本机保存的卡组不合法（' + why + '），已改用默认卡组。';
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(deck)); } catch (e) { /* 忽略 */ }
  })();

  function saveDeck() {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(deck));
      return true;
    } catch (e) {
      return false;
    }
  }

  function sameDeck(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    var ca = {}, cb = {}, k;
    for (var i = 0; i < a.length; i++) ca[a[i]] = (ca[a[i]] || 0) + 1;
    for (var j = 0; j < b.length; j++) cb[b[j]] = (cb[b[j]] || 0) + 1;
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

  // ---------------- 对手流派 ----------------
  var oppSchool = 'default';
  (function loadSchool() {
    try {
      var v = window.localStorage.getItem(SCHOOL_KEY);
      if (v === 'default' || SCHOOL_MAP[v]) oppSchool = v;
    } catch (e) { /* 忽略 */ }
  })();
  function aiDeckFor(school) {
    return school === 'default' ? Core.DEFAULT_DECK.slice() : Core.recommendDeck(school);
  }
  function schoolShort(school) {
    if (school === 'default') return '爆+守';
    return SCHOOL_MAP[school] ? SCHOOL_MAP[school].tag : '?';
  }

  // ---------------- 对局状态 ----------------
  var g = null;
  var aiBusy = false;
  var aiTimer = null;
  var gameMeta = null;
  var currentScreen = 'home';
  var toastTimer = null;
  var handLockUntil = 0;      // 出牌后 ~300ms 防连点：期间不受理手牌点击
  var handLockTimer = null;
  var discoverLockUntil = 0;  // 福袋选牌后 ~300ms 防连点

  function clearAiTimer() {
    if (aiTimer !== null) { window.clearTimeout(aiTimer); aiTimer = null; }
  }
  function handLocked() { return Date.now() < handLockUntil; }
  function lockHand(ms) {
    handLockUntil = Date.now() + (ms || 300);
    if (handLockTimer !== null) window.clearTimeout(handLockTimer);
    handLockTimer = window.setTimeout(function () {
      handLockTimer = null; handLockUntil = 0;
      if (g && currentScreen === 'battle') renderBattle();
    }, ms || 300);
  }
  function clearHandLock() {
    if (handLockTimer !== null) window.clearTimeout(handLockTimer);
    handLockTimer = null; handLockUntil = 0; discoverLockUntil = 0;
  }

  function toast(msg) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = String(msg);
    t.classList.add('show');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { t.classList.remove('show'); toastTimer = null; }, 2000);
  }

  // ---------------- 画面切换 ----------------
  function showScreen(name) {
    currentScreen = name;
    SCREENS.forEach(function (id) {
      var sec = document.getElementById(id);
      if (sec) sec.classList.toggle('hidden', id !== name);
    });
    document.body.classList.toggle('battle-open', name === 'battle');
    if (name !== 'battle') {
      var t = $('#toast');
      if (t) t.classList.remove('show');
    }
    window.scrollTo(0, 0);
  }

  // ================= 首页 =================
  function renderHome() {
    $('#homeDeckName').textContent = deckNameOf(deck);
    $('#homeDeckSummary').textContent = deckSummaryOf(deck);
    var warn = $('#homeDeckWarn');
    if (deckNotice) {
      warn.textContent = '⚠ ' + deckNotice;
      warn.classList.remove('hidden');
    } else {
      warn.textContent = '';
      warn.classList.add('hidden');
    }
    $$('#oppPicker .oppbtn').forEach(function (b) {
      var on = b.dataset.school === oppSchool;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var desc = $('#oppDesc');
    if (oppSchool === 'default') desc.textContent = 'AI 用默认卡组：爆 + 守 混合 30 张。';
    else desc.textContent = 'AI 用「' + SCHOOL_MAP[oppSchool].name + '」推荐卡组：本派牌 + 通用攻防底子，共 30 张。';
  }

  // ================= 卡组仓库 =================
  var editCounts = {};
  var deckFilter = 'all';
  var FILTERS = [{ id: 'all', label: '全部' }].concat(SCHOOLS.map(function (s) { return { id: s.id, label: s.tag }; }));

  function openDeckEditor() {
    editCounts = {};
    for (var i = 0; i < deck.length; i++) editCounts[deck[i]] = (editCounts[deck[i]] || 0) + 1;
    deckFilter = 'all';
    showScreen('deck');
    renderFilters();
    renderDeckGrid();
    updateDeckStatus();
  }

  function deriveDeck() {
    var out = [];
    Core.CARDS.forEach(function (c) {
      var n = editCounts[c.id] || 0;
      for (var i = 0; i < n; i++) out.push(c.id);
    });
    return out;
  }
  function deckValidity() {
    var d = deriveDeck();
    var v = Core.validateDeck(d);
    return { ok: v.ok, error: v.error, total: d.length, deck: d };
  }
  function validityText(v) {
    if (v.ok) return '✓ 卡组合法';
    if (v.total < Core.DECK_SIZE) return '还差 ' + (Core.DECK_SIZE - v.total) + ' 张';
    if (v.total > Core.DECK_SIZE) return '多了 ' + (v.total - Core.DECK_SIZE) + ' 张，请减到 ' + Core.DECK_SIZE + ' 张';
    return v.error || '卡组不合法';
  }
  function renderFilters() {
    var box = $('#deckFilters');
    box.innerHTML = '';
    FILTERS.forEach(function (f) {
      var b = el('button', 'dfbtn' + (deckFilter === f.id ? ' sel' : ''), f.label);
      b.type = 'button';
      b.dataset.filter = f.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', deckFilter === f.id ? 'true' : 'false');
      box.appendChild(b);
    });
  }
  function tileEl(c) {
    var n = editCounts[c.id] || 0;
    var tile = el('div', 'dtile' + (n > 0 ? ' in' : ''));
    tile.dataset.id = c.id;
    tile.dataset.school = c.school;
    tile.dataset.cat = c.cat;
    var head = el('div', 'dhead');
    head.appendChild(el('span', 'dcost', String(c.cost)));
    head.appendChild(el('span', 'dname', c.name));
    head.appendChild(el('span', 'dccat', c.cat));
    head.appendChild(el('span', 'dsch', SCHOOL_MAP[c.school].tag));
    tile.appendChild(head);
    tile.appendChild(el('div', 'ddesc', c.desc));
    var foot = el('div', 'dfoot');
    foot.appendChild(el('span', 'dmax', '每张最多 ' + Core.MAX_COPIES));
    foot.appendChild(el('span', 'dcount', 'x' + n));
    var minus = el('button', 'dminus', '−');
    minus.type = 'button';
    minus.disabled = n <= 0;
    minus.setAttribute('aria-label', '减少 ' + c.name);
    var plus = el('button', 'dplus', '＋');
    plus.type = 'button';
    plus.disabled = n >= Core.MAX_COPIES;
    plus.setAttribute('aria-label', '增加 ' + c.name);
    foot.appendChild(minus);
    foot.appendChild(plus);
    tile.appendChild(foot);
    return tile;
  }
  function renderDeckGrid() {
    var grid = $('#deckGrid');
    grid.innerHTML = '';
    var list = deckFilter === 'all' ? Core.CARDS : Core.CARDS.filter(function (c) { return c.school === deckFilter; });
    list.forEach(function (c) { grid.appendChild(tileEl(c)); });
  }
  function syncTile(id) {
    var tile = $('#deckGrid .dtile[data-id="' + id + '"]');
    if (!tile) return;
    var n = editCounts[id] || 0;
    tile.classList.toggle('in', n > 0);
    tile.querySelector('.dcount').textContent = 'x' + n;
    tile.querySelector('.dminus').disabled = n <= 0;
    tile.querySelector('.dplus').disabled = n >= Core.MAX_COPIES;
  }
  function updateDeckStatus() {
    var v = deckValidity();
    var cnt = { bao: 0, shou: 0, ji: 0, sui: 0 };
    Object.keys(editCounts).forEach(function (id) {
      var c = Core.CARD[id];
      if (c) cnt[c.school] = (cnt[c.school] || 0) + (editCounts[id] || 0);
    });
    var breakdown = SCHOOLS.map(function (s) { return s.tag + ' ' + (cnt[s.id] || 0); }).join(' · ');
    var validText = validityText(v);
    $('#deckCount').innerHTML = '已选 <b>' + v.total + '</b>/' + Core.DECK_SIZE;
    var st = $('#deckStatus');
    st.textContent = validText + ' ｜ ' + breakdown;
    st.classList.toggle('ok', v.ok);
    st.classList.toggle('bad', !v.ok);
    var foot = $('#deckFootStatus');
    foot.textContent = '已选 ' + v.total + ' / ' + Core.DECK_SIZE + ' · ' + validText;
    foot.classList.toggle('ok', v.ok);
    foot.classList.toggle('bad', !v.ok);
    var done = $('#btnDeckDone');
    done.disabled = !v.ok;
    done.classList.toggle('disabled', !v.ok);
  }

  // ================= 对战 =================
  function startBattle() {
    clearAiTimer();
    clearHandLock();
    aiBusy = false;
    var v = Core.validateDeck(deck);
    if (!v.ok) {
      deck = Core.DEFAULT_DECK.slice();
      deckNotice = '当前卡组不合法（' + (v.error || '') + '），已改用默认卡组。';
      saveDeck();
    }
    var seed = forcedSeed !== null
      ? forcedSeed
      : (((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0) || 1);
    g = Core.createGame({
      p1: { name: '福娃', deck: deck.slice() },
      p2: { name: '电脑', deck: aiDeckFor(oppSchool) },
      seed: seed
    });
    gameMeta = { aiSchool: oppSchool, seed: seed };
    showScreen('battle');
    renderBattle();
  }

  function goHome() {
    clearAiTimer();
    clearHandLock();
    aiBusy = false;
    g = null;
    gameMeta = null;
    renderHome();
    showScreen('home');
  }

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
    if (!me.secrets.length) {
      box.appendChild(el('span', 'snone', '无'));
    } else {
      me.secrets.forEach(function (id) {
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
    var me = s.players[0];
    var box = $('#hand');
    box.innerHTML = '';
    var myTurn = s.phase === 'playing' && s.current === 0 && !s.pending && !aiBusy && !handLocked();
    me.hand.forEach(function (id, i) {
      var c = cardOf(id);
      if (!c) return;
      var card = el('button', 'card');
      card.type = 'button';
      card.dataset.idx = String(i);
      card.dataset.id = id;
      card.dataset.cat = c.cat;
      if (!canPlay(me, c)) card.classList.add('disabled');
      if (myTurn && canPlay(me, c)) card.classList.add('playable');
      if (aiBusy || handLocked() || s.phase !== 'playing' || s.current !== 0) card.classList.add('locked');
      card.appendChild(el('span', 'cost', String(c.cost)));
      card.appendChild(el('span', 'ccat', c.cat));
      var crow = el('span', 'crow');
      crow.appendChild(el('span', 'cschool', SCHOOL_MAP[c.school].tag));
      crow.appendChild(el('span', 'cname', c.name));
      card.appendChild(crow);
      card.appendChild(el('span', 'cdesc', c.desc));
      if (myTurn && c.cat === '攻') {
        try {
          var pv = Core.previewAttack(g, 0, c);
          card.appendChild(el('span', 'cprev', pv.self ? '⚔ 反噬 ' + pv.dmg : '⚔ 约 ' + pv.dmg + ' 伤'));
        } catch (e) { /* 预览失败不影响出牌 */ }
      }
      box.appendChild(card);
    });
    if (!me.hand.length) {
      box.appendChild(el('div', 'emptyhand', s.phase === 'ended' ? '对局结束' : '手牌打空了，结束回合抽牌'));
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
    lines.forEach(function (line) {
      var cls = logClass(line);
      box.appendChild(el('div', 'lline' + (cls ? ' ' + cls : ''), line));
    });
    box.scrollTop = box.scrollHeight;
  }
  function renderTurn(s) {
    var ind = $('#turnInd');
    var cls = 'you', txt = '';
    if (s.phase === 'ended') { cls = 'ended'; txt = '🏁 对局结束'; }
    else if (aiBusy || s.current === 1) { cls = 'opp'; txt = '🤖 电脑行动中…'; }
    else if (s.pending) { cls = 'pending'; txt = '🎁 请先选福袋的牌'; }
    else { cls = 'you'; txt = '🟢 你的回合 · 力气 ' + s.players[0].energy; }
    ind.className = 'turnind ' + cls;
    ind.textContent = txt;
    var canEnd = s.phase === 'playing' && s.current === 0 && !s.pending && !aiBusy;
    var btnEnd = $('#btnEndTurn');
    btnEnd.disabled = !canEnd;
    var btnConcede = $('#btnConcede');
    btnConcede.disabled = s.phase !== 'playing' || aiBusy;
  }
  function renderDiscover(s) {
    var modal = $('#discoverModal');
    var pd = s.pending;
    var mine = !!(s.phase === 'playing' && pd && pd.type === 'discover' && pd.player === 0 && Array.isArray(pd.options));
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
      head.appendChild(el('span', 'dsch', SCHOOL_MAP[c.school].tag));
      b.appendChild(head);
      b.appendChild(el('span', 'ddesc', c.desc));
      grid.appendChild(b);
    });
    modal.classList.remove('hidden');
  }
  function renderResult(s) {
    var modal = $('#resultModal');
    if (s.phase !== 'ended' || s.winner === null) {
      if (!modal.classList.contains('hidden')) modal.classList.add('hidden');
      return;
    }
    var win = s.winner === 0;
    var lastLine = s.log.length ? s.log[s.log.length - 1] : '';
    var conceded = lastLine.indexOf('认输') >= 0;
    $('#resEmoji').textContent = win ? '🎉' : '💀';
    $('#resTitle').textContent = win ? '胜利！' : '失败……';
    if (win) $('#resSub').textContent = '电脑的灯火熄灭了，干得漂亮！';
    else if (conceded) $('#resSub').textContent = '你认输了，再来一局。';
    else $('#resSub').textContent = '你的灯火熄灭了，再来一局。';
    $('#resStats').textContent = '剩余灯火：你 ' + s.players[0].hp + ' / ' + s.players[0].maxHp + ' · 电脑 ' + s.players[1].hp + ' / ' + s.players[1].maxHp;
    modal.classList.remove('hidden');
  }
  function renderBattle() {
    if (!g) return;
    var s = Core.stateFor(g, 0);
    var me = s.players[0], opp = s.players[1];
    $('#oppName').textContent = '🤖 ' + opp.name;
    $('#oppSchoolTag').textContent = schoolShort(gameMeta ? gameMeta.aiSchool : 'default');
    renderHp('#oppHpFill', '#oppHpText', opp);
    renderChips($('#oppChips'), opp);
    renderReveal(opp);
    $('#meName').textContent = '🀄 ' + me.name;
    renderHp('#meHpFill', '#meHpText', me);
    renderChips($('#meChips'), me);
    renderSecrets(me);
    $('#handInfo').textContent = '手牌 ' + me.handCount + ' / ' + Core.HAND_MAX;
    $('#pileInfo').textContent = '牌库 ' + me.deckCount + ' · 弃牌 ' + me.discard.length;
    renderHand(s);
    renderLog(s.log);
    renderTurn(s);
    renderDiscover(s);
    renderResult(s);
  }

  function onHandClick(e) {
    if (!g || aiBusy) return;
    var card = e.target && e.target.closest ? e.target.closest('.card') : null;
    if (!card) return;
    var i = Number(card.dataset.idx);
    if (!Number.isInteger(i)) return;
    if (handLocked()) {
      // 防连点期间不实际出牌；但「力气不够/盖牌已满」这类错误照常提示，不让点击看起来没反应
      var st = Core.stateFor(g, 0), me = st.players[0], def = cardOf(card.dataset.id);
      if (def && st.phase === 'playing' && st.current === 0 && !st.pending) {
        if (def.cost > me.energy) toast('力气不够（需要 ' + def.cost + '，有 ' + me.energy + '）');
        else if (Core.isSecret(def) && me.secretsCount >= Core.MAX_SECRETS) toast('盖牌区已满（最多 ' + Core.MAX_SECRETS + ' 张）');
      }
      return;
    }
    try {
      Core.playCard(g, 0, i);
    } catch (err) {
      toast(err && err.message ? err.message : String(err));
      return;
    }
    lockHand(300);
    renderBattle();
  }

  function onDiscoverClick(e) {
    if (!g || Date.now() < discoverLockUntil) return;
    var b = e.target && e.target.closest ? e.target.closest('.dchoice') : null;
    if (!b) return;
    var i = Number(b.dataset.idx);
    try {
      Core.chooseDiscover(g, 0, i);
    } catch (err) {
      toast(err && err.message ? err.message : String(err));
      return;
    }
    discoverLockUntil = Date.now() + 300;
    lockHand(300); // 浮层消失后的第二下别误点到手牌
    renderBattle();
  }

  function onEndTurn() {
    if (!g || aiBusy) return;
    var s = Core.stateFor(g, 0);
    if (s.phase !== 'playing' || s.current !== 0 || s.pending) return;
    try {
      Core.endTurn(g, 0);
    } catch (err) {
      toast(err && err.message ? err.message : String(err));
      return;
    }
    if (g.phase === 'playing') {
      aiBusy = true;
      clearAiTimer();
      aiTimer = window.setTimeout(runAiTurn, 400);
    }
    renderBattle();
  }

  // AI 打完整个回合（内部会处理自己的发现牌并结束回合，切回玩家 0）
  function runAiTurn() {
    aiTimer = null;
    if (!g) return;
    var guard = 0;
    try {
      while (g.phase === 'playing' && g.current === 1 && guard++ < 3) {
        if (g.pending && g.pending.player === 1) { AI.chooseDiscover(g, 1); continue; }
        AI.takeTurn(g, 1);
      }
    } catch (err) {
      if (window.console && window.console.error) window.console.error(err);
      toast('电脑行动出错：' + (err && err.message ? err.message : err));
    }
    aiBusy = false;
    if (!g) return;
    renderBattle();
    if (g.phase === 'playing' && g.current === 1) toast('电脑行动异常，请返回首页重开一局');
  }

  function onConcede() {
    if (!g || aiBusy) return;
    var s = Core.stateFor(g, 0);
    if (s.phase !== 'playing') return;
    try {
      Core.concede(g, 0);
    } catch (err) {
      toast(err && err.message ? err.message : String(err));
      return;
    }
    renderBattle();
  }

  function onEditFromResult() {
    clearAiTimer();
    clearHandLock();
    aiBusy = false;
    g = null;
    gameMeta = null;
    openDeckEditor();
  }

  // ================= 初始化 =================
  function init() {
    // 首页
    $('#btnStart').addEventListener('click', startBattle);
    $('#btnEditDeck').addEventListener('click', openDeckEditor);
    $('#oppPicker').addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('.oppbtn') : null;
      if (!b) return;
      oppSchool = b.dataset.school;
      try { window.localStorage.setItem(SCHOOL_KEY, oppSchool); } catch (err) { /* 忽略 */ }
      renderHome();
    });

    // 卡组仓库
    $('#deckFilters').addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('.dfbtn') : null;
      if (!b) return;
      deckFilter = b.dataset.filter;
      renderFilters();
      renderDeckGrid();
      updateDeckStatus();
    });
    $('#deckGrid').addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!btn) return;
      var tile = btn.closest('.dtile');
      if (!tile) return;
      var id = tile.dataset.id;
      var cur = editCounts[id] || 0;
      var next = cur;
      if (btn.classList.contains('dplus')) next = Math.min(Core.MAX_COPIES, cur + 1);
      else if (btn.classList.contains('dminus')) next = Math.max(0, cur - 1);
      else return;
      if (next === cur) return;
      editCounts[id] = next;
      syncTile(id);
      updateDeckStatus();
    });
    $$('.recbtn').forEach(function (b) {
      b.addEventListener('click', function () {
        var sid = b.dataset.school;
        editCounts = {};
        Core.recommendDeck(sid).forEach(function (id) { editCounts[id] = (editCounts[id] || 0) + 1; });
        deckFilter = sid;
        renderFilters();
        renderDeckGrid();
        updateDeckStatus();
        toast('已按「' + SCHOOL_MAP[sid].name + '」推荐填充 30 张');
      });
    });
    $('#btnDeckClear').addEventListener('click', function () {
      editCounts = {};
      renderDeckGrid();
      updateDeckStatus();
    });
    $('#btnDeckDefault').addEventListener('click', function () {
      editCounts = {};
      Core.DEFAULT_DECK.forEach(function (id) { editCounts[id] = (editCounts[id] || 0) + 1; });
      deckFilter = 'all';
      renderFilters();
      renderDeckGrid();
      updateDeckStatus();
    });
    $('#btnDeckDone').addEventListener('click', function () {
      var v = deckValidity();
      if (!v.ok) { toast(validityText(v)); return; }
      deck = v.deck;
      deckNotice = '';
      if (!saveDeck()) toast('卡组保存失败：浏览器不允许本地存储，本页内仍可用');
      renderHome();
      showScreen('home');
    });
    $('#btnDeckBack').addEventListener('click', function () {
      renderHome();
      showScreen('home');
    });

    // 对战
    $('#hand').addEventListener('click', onHandClick);
    $('#discoverGrid').addEventListener('click', onDiscoverClick);
    $('#btnEndTurn').addEventListener('click', onEndTurn);
    $('#btnConcede').addEventListener('click', onConcede);
    $('#btnAgain').addEventListener('click', startBattle);
    $('#btnResultHome').addEventListener('click', goHome);
    $('#btnResultDeck').addEventListener('click', onEditFromResult);

    renderHome();
    showScreen('home');

    // 只读调试入口（自测脚本用；不改变游戏逻辑）
    window.__pvp = {
      state: function () { return g ? Core.stateFor(g, 0) : null; },
      deck: function () { return deck.slice(); },
      screen: function () { return currentScreen; },
      aiBusy: function () { return aiBusy; },
      seed: function () { return gameMeta ? gameMeta.seed : null; }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
