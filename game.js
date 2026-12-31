/* 年兽牌 · 除夕守岁（抢岁版） —— 页面渲染与交互（DOM；规则在 core.js，成就在 achievements.js）
 * 1–4 人同屏热座：同一台设备轮流操作，不需要键盘、不需要联网。
 * v2 变化：每人有「岁」分、年兽意图 2 张候选藏 1 张真、多人拆台牌（绊脚/窃岁/引祸）、倒计时。
 */
(function () {
  'use strict';

  const Core = window.NianCore;
  const Ach = window.NianAchievements;
  const $ = (id) => document.getElementById(id);

  const yearTag = $('yearTag'), roundTag = $('roundTag'), turnTag = $('turnTag'), btnMute = $('btnMute');
  const bossZone = $('bossZone'), bossIntent = $('bossIntent');
  const bossHpFill = $('bossHpFill'), bossHpText = $('bossHpText');
  const bossForm = $('bossForm'), bossRule = $('bossRule');
  const teamList = $('teamList'), logZone = $('logZone'), fieldBar = $('fieldBar');
  const energyTag = $('energyTag'), pileTag = $('pileTag'), handEl = $('hand'), targetHint = $('targetHint');
  const btnEnd = $('btnEnd');
  const startScreen = $('startScreen'), achScreen = $('achScreen'), endScreen = $('endScreen');
  const playersSwitch = $('playersSwitch'), modeDesc = $('modeDesc'), levelRow = $('levelRow'), formLine = $('formLine');
  const btnStart = $('btnStart'), btnAch = $('btnAch'), achCount = $('achCount'), bestLine = $('bestLine');
  const achStats = $('achStats'), achList = $('achList'), btnAchClose = $('btnAchClose');
  const endEmoji = $('endEmoji'), endTitle = $('endTitle'), endSub = $('endSub');
  const endStars = $('endStars'), endStats = $('endStats'), endAch = $('endAch');
  const btnNext = $('btnNext'), btnHome = $('btnHome');
  const toastEl = $('toast');
  const btnDeck = $('btnDeck'), deckCount = $('deckCount'), deckScreen = $('deckScreen');
  const deckStatus = $('deckStatus'), deckFilters = $('deckFilters'), deckGrid = $('deckGrid'), deckWarn = $('deckWarn'), deckSchools = $('deckSchools');
  const btnDeckDefault = $('btnDeckDefault'), btnDeckClear = $('btnDeckClear'), btnDeckClose = $('btnDeckClose');
  const discoverScreen = $('discoverScreen'), discoverGrid = $('discoverGrid');

  let game = null;
  let playerCount = 1;
  let selectedLevel = 1;
  let selectedHand = -1;
  let resultRecorded = false;
  let endTimer = 0;
  let pendingEnd = null;
  let logLines = [];
  let toastTimer = 0;
  let endReason = '';
  let deckDraft = null;
  let deckFilter = '全部';
  let gameDeckIds = [];
  let gameDeckCustom = false;

  // ---------------- 音效（WebAudio 现场合成，无外部文件） ----------------
  const Sound = (function () {
    let ac = null, muted = false;
    try { muted = localStorage.getItem('niancard.muted') === '1'; } catch (e) { /* ignore */ }
    function init() {
      if (ac) return;
      try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; }
    }
    function tone(freq, dur, type, vol) {
      if (muted || !ac) return;
      try {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = type || 'sine'; o.frequency.value = freq;
        o.connect(g); g.connect(ac.destination);
        const t = ac.currentTime;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vol || 0.06, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.start(t); o.stop(t + dur + 0.03);
      } catch (e) { /* ignore */ }
    }
    return {
      init: init,
      get muted() { return muted; },
      toggle() {
        muted = !muted;
        try { localStorage.setItem('niancard.muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
        return muted;
      },
      card() { tone(560, 0.07, 'triangle', 0.05); },
      hit() { tone(180, 0.12, 'sawtooth', 0.05); },
      heal() { tone(680, 0.16, 'sine', 0.06); },
      shield() { tone(420, 0.1, 'triangle', 0.05); },
      turn() { tone(620, 0.05, 'sine', 0.035); },
      steal() { tone(760, 0.08, 'square', 0.04); tone(520, 0.1, 'square', 0.04); },
      win() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.2, 'triangle', 0.07), i * 120)); },
      lose() { [392, 330, 262].forEach((f, i) => setTimeout(() => tone(f, 0.26, 'sawtooth', 0.05), i * 160)); },
    };
  })();

  // ---------------- 存档（localStorage） ----------------
  function isPlainObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function loadJSON(key, def) {
    try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v && typeof v === 'object' ? v : def; } catch (e) { return def; }
  }
  function saveJSON(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  // 星级存档：每人一份 { 关卡: 星数 }；坏值一律压成 0–3 的整数（0/负/非数 → 0，超过 3 → 3）
  function loadStars() {
    const raw = loadJSON('niancard.stars', {});
    const s = isPlainObj(raw) ? raw : {};
    for (let i = 1; i <= 4; i++) {
      const row = s[String(i)];
      const clean = {};
      if (isPlainObj(row)) {
        for (const k in row) {
          const n = Number(row[k]);
          clean[k] = Number.isFinite(n) ? Math.max(0, Math.min(3, Math.floor(n))) : 0;
        }
      }
      s[String(i)] = clean;
    }
    return s;
  }
  function loadProfile() {
    const raw = loadJSON('niancard.profile', null);
    const p = isPlainObj(raw) ? raw : Ach.emptyProfile();
    if (!isPlainObj(p.unlocked)) p.unlocked = {};
    if (!isPlainObj(p.stats)) p.stats = Ach.emptyProfile().stats;
    return p;
  }
  function unlockedMax(pc) {
    const st = loadStars()[String(pc)] || {};
    let maxLv = 1;
    for (const k in st) {
      const v = Number(k);
      if (st[k] > 0 && v + 1 > maxLv) maxLv = v + 1;
    }
    return Math.min(Core.MAX_LEVEL, maxLv);
  }

  // ---------------- 卡组仓库（开始界面自选卡组） ----------------
  function defaultDeck(pc) { return ((pc === 1 ? Core.DECK_SOLO : Core.DECK_MULTI)).slice(); }
  function deckKey(pc) { return pc === 1 ? 'solo' : 'multi'; }
  function allDecks() { const d = loadJSON('niancard.decks', {}); return isPlainObj(d) ? d : {}; }
  function saveDecks(d) { saveJSON('niancard.decks', d); }
  // 当前模式的存档卡组：无存档 → 默认；有存档 → 自定义（valid 看校验）
  function currentDeckState(pc) {
    const raw = allDecks()[deckKey(pc)];
    if (Array.isArray(raw)) {
      const v = Core.validateDeck(raw, pc);
      return { cards: raw.slice(), custom: true, valid: v.ok, errors: v.errors };
    }
    return { cards: defaultDeck(pc), custom: false, valid: true, errors: [] };
  }
  function renderDeckButton() {
    const st = currentDeckState(playerCount);
    if (!st.custom) deckCount.textContent = '默认 ' + st.cards.length + ' 张';
    else if (!st.valid) deckCount.textContent = '⚠ 不合格（' + st.cards.length + ' 张）';
    else deckCount.textContent = '自定义 ' + st.cards.length + ' 张';
  }
  function openDeck() {
    deckFilter = '全部';
    const raw = allDecks()[deckKey(playerCount)];
    deckDraft = Array.isArray(raw) ? raw.slice() : defaultDeck(playerCount);
    renderDeck();
    startScreen.classList.add('hidden');
    achScreen.classList.add('hidden');
    endScreen.classList.add('hidden');
    deckScreen.classList.remove('hidden');
  }
  function closeDeck() {
    deckScreen.classList.add('hidden');
    showStart();
  }
  function deckChanged() {
    const all = allDecks();
    all[deckKey(playerCount)] = deckDraft.slice();
    saveDecks(all);
    renderDeck();
  }
  function renderDeck() {
    if (!deckDraft) deckDraft = defaultDeck(playerCount);
    const v = Core.validateDeck(deckDraft, playerCount);
    const isCustom = Array.isArray(allDecks()[deckKey(playerCount)]);
    const cnt = {};
    for (const id of deckDraft) cnt[id] = (cnt[id] || 0) + 1;
    deckStatus.innerHTML = '<b>' + (playerCount === 1 ? '单人模式' : '多人模式（' + playerCount + ' 人）') + '</b>'
      + ' · 已选 <b>' + deckDraft.length + '</b> / ' + Core.MIN_DECK + '–' + Core.MAX_DECK + ' 张'
      + ' · 每种最多 ' + Core.MAX_COPIES + ' 张' + (isCustom ? ' · 自定义' : ' · 默认卡组');
    deckWarn.textContent = v.ok ? '' : '⚠ ' + v.errors.join('；');
    deckWarn.classList.toggle('hidden', v.ok);
    // 流派推荐条（v7）：每派当前张数 + 点流派名筛选 + 一键推荐 30 张
    const schoolTags = Core.SCHOOLS.map(s => s.tag);
    deckSchools.innerHTML = '';
    for (const s of Core.SCHOOLS) {
      const sc = deckDraft.filter(x => Core.CARDS[x] && Core.CARDS[x].school === s.id).length;
      const box = document.createElement('div');
      box.className = 'dschool' + (deckFilter === s.tag ? ' sel' : '');
      box.dataset.school = s.id;
      box.innerHTML = '<span class="dstitle" title="' + s.desc + '">' + s.tag + ' · ' + s.name + '</span>'
        + '<span class="dscount">' + sc + ' 张</span>'
        + '<button class="dsbtn" type="button" data-rec="' + s.id + '">推荐 30 张</button>';
      box.querySelector('.dstitle').addEventListener('click', () => { Sound.init(); deckFilter = deckFilter === s.tag ? '全部' : s.tag; renderDeck(); });
      box.querySelector('.dsbtn').addEventListener('click', (e) => {
        e.stopPropagation();
        Sound.card();
        deckDraft = Core.recommendDeck(s.id, playerCount);
        deckChanged();
        toast('已按「' + s.name + '」流派配好 ' + deckDraft.length + ' 张');
      });
      deckSchools.appendChild(box);
    }
    const cats = ['全部', '攻', '防', '具', '场', '陷', '秘', '反', '扰', '条'].concat(schoolTags);
    deckFilters.innerHTML = '';
    for (const c of cats) {
      const isSchool = schoolTags.indexOf(c) >= 0;
      const b = document.createElement('button');
      b.className = 'dfbtn' + (isSchool ? ' sch' : '') + (c === deckFilter ? ' sel' : '');
      b.dataset.cat = c;
      b.textContent = c;
      if (isSchool) b.title = (Core.SCHOOLS.find(s => s.tag === c) || {}).name + '流派';
      b.addEventListener('click', () => { Sound.init(); deckFilter = c; renderDeck(); });
      deckFilters.appendChild(b);
    }
    deckGrid.innerHTML = '';
    for (const id of Object.keys(Core.CARDS)) {
      const def = Core.CARDS[id];
      const sTag = Core.schoolTag(def.school);
      if (deckFilter !== '全部') {
        if (schoolTags.indexOf(deckFilter) >= 0) { if (sTag !== deckFilter) continue; }
        else if (def.cat !== deckFilter) continue;
      }
      const n = cnt[id] || 0;
      const rivalBlocked = playerCount === 1 && Core.soloBlocked(id);
      const tile = document.createElement('div');
      tile.className = 'dtile' + (n > 0 ? ' in' : '') + (rivalBlocked ? ' disabled' : '');
      tile.dataset.id = id;
      tile.dataset.cat = def.cat;
      tile.dataset.school = def.school || '';
      tile.title = (Core.schoolName(def.school) ? Core.schoolName(def.school) + '流派' : '') + (def.link ? '｜联动词：' + Core.linkText(def) : '');
      tile.innerHTML = '<div class="dhead"><span class="dcost">' + def.cost + '</span><span class="dname">' + def.name + '</span><span class="dsch">' + sTag + '</span><span class="dccat">' + def.cat + '</span>'
        + (n > 0 ? '<span class="dminus" data-minus="' + id + '">−</span>' : '') + '</div>'
        + '<div class="ddesc">' + def.desc + (def.link ? '<br><span class="dlink">联：' + Core.linkText(def) + '</span>' : '') + '</div><div class="dcount">×' + n + '</div>';
      tile.addEventListener('click', (e) => {
        if (e.target && e.target.dataset && e.target.dataset.minus) return;
        if (rivalBlocked) { toast('这类牌只能多人用'); return; }
        if (n >= Core.MAX_COPIES) { toast('每种牌最多带 ' + Core.MAX_COPIES + ' 张'); return; }
        deckDraft.push(id);
        Sound.card();
        deckChanged();
      });
      const minus = tile.querySelector('.dminus');
      if (minus) minus.addEventListener('click', (e) => {
        e.stopPropagation();
        const i = deckDraft.indexOf(id);
        if (i >= 0) deckDraft.splice(i, 1);
        deckChanged();
      });
      deckGrid.appendChild(tile);
    }
  }

  // ---------------- 文本 / 提示 ----------------
  function toast(text, ms) {
    const now = performance.now();
    if (toastTimer && now - toast.lastAt < 200) return;
    toast.lastAt = now;
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms || 1300);
  }
  function addLog(text) {
    logLines.push(text);
    if (logLines.length > 3) logLines.shift();
    logZone.textContent = logLines.join(' ｜ ');
  }
  function fxOn(el, text, cls) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const span = document.createElement('span');
    span.className = 'fx' + (cls ? ' ' + cls : '');
    span.textContent = text;
    span.style.left = (r.left + r.width / 2) + 'px';
    span.style.top = (r.top + r.height * 0.4) + 'px';
    document.body.appendChild(span);
    setTimeout(() => { if (span.parentNode) span.parentNode.removeChild(span); }, 850);
  }
  function fxOnTeam(pid, text, cls) {
    fxOn(document.querySelector('.tcard[data-p="' + pid + '"]'), text, cls);
  }
  function intentLabel(it) {
    return Core.INTENT_NAMES[it.type] + '：' + (it.type === 'charge' ? '蓄力中' : it.type === 'roar' ? '全体 ' + it.value + ' 点' : 'P' + (it.target + 1) + ' · ' + it.value + ' 点');
  }
  // 紧凑的候选标签：？拍击 P1·5 / ？怒吼 全体·3；翻开后真=✔、假=✘
  function candLabel(c) {
    const nm = Core.INTENT_NAMES[c.type];
    if (c.type === 'charge') return nm + '·0';
    if (c.type === 'roar') return nm + ' 全体·' + c.value;
    return nm + ' P' + (c.target + 1) + '·' + c.value;
  }
  function aliveCount() {
    if (!game) return 0;
    let n = 0;
    for (const p of game.players) if (!p.down) n++;
    return n;
  }
  // 当前岁数唯一第一（且 >0）→ 返回 id，否则 -1（单人/并列都没有）
  function leaderId() {
    if (!game || game.playerCount < 2) return -1;
    let best = -1, cnt = 0, id = -1;
    for (const p of game.players) {
      if (p.score > best) { best = p.score; cnt = 1; id = p.id; }
      else if (p.score === best) cnt++;
    }
    return best > 0 && cnt === 1 ? id : -1;
  }

  // ---------------- 开始页 / 成就墙 ----------------
  function updateBestLine() {
    const prof = loadProfile();
    const s = prof.stats || {};
    if (s.bestLevel > 0) bestLine.textContent = `最高通关：第 ${s.bestLevel} 年 · 累计通关 ${s.totalWins || 0} 次 · 成就 ${Ach.countUnlocked(prof)}/${Ach.LIST.length}`;
    else bestLine.textContent = '还没通关过——今年一定行。';
  }
  function renderAchCount() {
    achCount.textContent = Ach.countUnlocked(loadProfile()) + '/' + Ach.LIST.length;
  }
  function renderAchList() {
    const p = loadProfile();
    const s = p.stats || {};
    achStats.textContent = `累计通关 ${s.totalWins || 0} 次 · 最高第 ${s.bestLevel || 0} 年 · 成就 ${Ach.countUnlocked(p)}/${Ach.LIST.length}`;
    achList.innerHTML = '';
    for (const a of Ach.LIST) {
      const got = !!(p.unlocked && p.unlocked[a.id]);
      const row = document.createElement('div');
      row.className = 'achitem' + (got ? ' got' : '');
      row.innerHTML = `<span class="achicon">${a.icon}</span><span class="achmain"><b>${a.name}</b><i>${a.desc}</i></span><span class="achstate">${got ? '已得' : '未得'}</span>`;
      achList.appendChild(row);
    }
  }
  function renderLevelRow() {
    const st = loadStars()[String(playerCount)] || {};
    const maxLv = unlockedMax(playerCount);
    if (selectedLevel > maxLv) selectedLevel = maxLv;
    if (selectedLevel < 1) selectedLevel = 1;
    levelRow.innerHTML = '';
    for (let i = 1; i <= maxLv; i++) {
      const stars = st[String(i)] || 0;
      const b = document.createElement('button');
      b.className = 'lvbtn' + (i === selectedLevel ? ' sel' : '');
      b.dataset.lv = String(i);
      const bf = Core.formFor(i);
      b.title = bf.name + '：' + bf.desc;
      b.dataset.form = bf.id;
      b.innerHTML = `<span class="lvnum">${i}</span><span class="lvstars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>`;
      b.addEventListener('click', () => { Sound.init(); selectedLevel = i; renderLevelRow(); updateBestLine(); });
      levelRow.appendChild(b);
    }
    const fsel = Core.formFor(selectedLevel);
    formLine.textContent = '第 ' + selectedLevel + ' 年 · ' + fsel.name + '：' + fsel.desc;
  }
  function renderStart() {
    document.querySelectorAll('#playersSwitch .pbtn').forEach(b => b.classList.toggle('active', Number(b.dataset.p) === playerCount));
    modeDesc.textContent = playerCount === 1
      ? '单人守岁：自己打年兽，按岁数计分。'
      : playerCount + ' 人抢岁：一起打年兽，各算各的「岁」——还能用绊脚 / 窃岁 / 引祸拆队友的台。';
    renderLevelRow();
    renderAchCount();
    renderDeckButton();
    updateBestLine();
  }
  function showStart() {
    endScreen.classList.add('hidden');
    achScreen.classList.add('hidden');
    deckScreen.classList.add('hidden');
    discoverScreen.classList.add('hidden');
    startScreen.classList.remove('hidden');
    renderStart();
  }

  // ---------------- 战斗页渲染 ----------------
  function renderIntent() {
    const b = game.boss;
    const both = !!b.bothReal;
    let html = '';
    for (let i = 0; i < b.candidates.length; i++) {
      const c = b.candidates[i];
      const isSub = both && i !== b.realIndex;
      let cls = 'intent';
      let prefix = '？';
      if (b.revealed) {
        if (both) { cls += ' real'; prefix = isSub ? '✔副' : '✔主'; }
        else if (i === b.realIndex) { cls += ' real'; prefix = '✔'; }
        else { cls += ' fake'; prefix = '✘'; }
      } else {
        cls += ' secret';
        if (c.type === 'charge') cls += ' charge';
        else cls += ' angry';
      }
      if (both && !b.revealed) { cls += ' twin'; prefix = '？'; }
      const label = (b.revealed && isSub) ? candLabel(Object.assign({}, c, { value: Math.floor(c.value / (game.playerCount === 1 ? 3 : 2)) })) : candLabel(c);
      html += `<span class="intentwrap"><span class="${cls}">${prefix}${label}</span><span class="ihint">${Core.intentHint(c, game.playerCount)}</span></span>`;
    }
    bossIntent.innerHTML = html;
  }

  // 发现三选一（开福袋）：选中的牌加进当前玩家手牌
  function renderDiscover(active) {
    const opts = active && active.discover;
    if (opts && opts.length && game && game.phase === 'playing') {
      discoverScreen.classList.remove('hidden');
      discoverGrid.innerHTML = '';
      opts.forEach((id, i) => {
        const def = Core.CARDS[id];
        if (!def) return;
        const btn = document.createElement('button');
        btn.className = 'dchoice';
        btn.dataset.idx = String(i);
        btn.dataset.id = id;
        btn.innerHTML = '<div class="dhead"><span class="dcost">' + def.cost + '</span><span class="dname">' + def.name + '</span><span class="dsch">' + Core.schoolTag(def.school) + '</span><span class="dccat">' + def.cat + '</span></div><div class="ddesc">' + def.desc + (def.link ? '<br><span class="dlink">联：' + Core.linkText(def) + '</span>' : '') + '</div>';
        btn.addEventListener('click', () => pickDiscover(i));
        discoverGrid.appendChild(btn);
      });
    } else {
      discoverScreen.classList.add('hidden');
    }
  }
  function pickDiscover(i) {
    if (!game) return;
    if (Core.chooseDiscover(game, i)) {
      selectedHand = -1;
      handleEvents();
      renderGame();
    }
  }

  function renderGame() {
    if (!game) return;
    yearTag.textContent = '第 ' + game.level + ' 年';
    roundTag.textContent = '第 ' + game.round + ' 轮 · 剩 ' + Math.max(0, game.deadline - game.round + 1) + ' 轮';
    turnTag.textContent = game.phase === 'won' ? '守岁成功' : (game.phase === 'lost' ? '守岁失败' : '轮到 P' + (game.turn + 1));
    renderIntent();
    bossHpFill.style.width = Math.max(0, Math.min(100, (game.boss.hp / game.boss.maxHp) * 100)) + '%';
    bossHpText.textContent = game.boss.hp + ' / ' + game.boss.maxHp;
    const fm = Core.formFor(game.level);
    bossForm.textContent = fm.name;
    bossForm.title = fm.desc;
    bossRule.textContent = fm.id === 'plain' ? '' : fm.desc;

    const active = game.players[game.turn];
    const selCard = selectedHand >= 0 && active ? active.hand[selectedHand] : null;
    const selDef = selCard ? Core.CARDS[selCard.id] : null;
    const allyMode = !!(selDef && selDef.target === 'ally' && aliveCount() > 1);
    const rivalMode = !!(selDef && selDef.target === 'rival');
    const targetMode = allyMode || rivalMode;
    const leader = leaderId();

    // 队伍
    teamList.innerHTML = '';
    for (const p of game.players) {
      const isTurn = p.id === game.turn && game.phase === 'playing';
      const canTarget = targetMode && !p.down && (allyMode || p.id !== game.turn);
      const div = document.createElement('div');
      div.className = 'tcard'
        + (isTurn ? ' active' : '')
        + (p.down ? ' down' : '')
        + (p.id === 1 || p.id === 3 ? ' blue' : '')
        + (canTarget ? ' targetable' : '');
      div.dataset.p = String(p.id);
      const stateBits = [];
      if (p.energyPenalty) stateBits.push('绊脚 −' + p.energyPenalty);
      if (p.down) stateBits.push('倒地');
      else if (isTurn) stateBits.push('出牌中');
      const equipBit = p.equip ? (p.equip.id === 'sword' ? '🗡' : '🏮') : '';
      const trapBit = p.traps.length ? '🕸' + p.traps.length : '';
      div.innerHTML = `<div class="tname"><span>P${p.id + 1}${p.id === leader ? ' 👑' : ''}</span><span class="tscore">岁 ${p.score}</span></div>`
        + `<div class="thp"><div class="thpbar"><i style="width:${Math.max(0, Math.round((p.hp / p.maxHp) * 100))}%"></i></div><span>${p.hp}/${p.maxHp}</span></div>`
        + `<div class="tstate"><span class="tshield">${p.shield > 0 ? '🛡 ' + p.shield : ''}${equipBit ? '<span class="tequip"> ' + equipBit + '</span>' : ''}${trapBit ? '<span class="ttrap">' + trapBit + '</span>' : ''}</span><span>${stateBits.join(' ')}</span></div>`;
      div.addEventListener('click', () => onTeamClick(p.id));
      teamList.appendChild(div);
    }

    // 场地栏（无场地也显示一行，提醒当前没场地）
    if (game.field) {
      const fc = Core.CARDS[game.field.id];
      fieldBar.className = 'fieldbar';
      fieldBar.innerHTML = '<span class="fbk">场地</span><span class="fbname">' + (fc ? fc.name : game.field.id) + '</span><span class="fbdesc">' + (Core.FIELD_DESC[game.field.id] || '') + '</span>';
    } else {
      fieldBar.className = 'fieldbar none';
      fieldBar.innerHTML = '<span class="fbk">场地</span><span class="fbdesc">场上没有场地</span>';
    }

    // 手牌
    if (active) {
      energyTag.textContent = 'P' + (active.id + 1) + ' · 力气 ' + active.energy;
      pileTag.textContent = '牌库 ' + active.drawPile.length + ' · 弃牌 ' + active.discard.length;
      handEl.innerHTML = '';
      if (!active.hand.length && game.phase === 'playing') {
        const d = document.createElement('div');
        d.className = 'emptyhand';
        d.textContent = '没有手牌了，结束回合吧';
        handEl.appendChild(d);
      }
      active.hand.forEach((c, idx) => {
        const def = Core.CARDS[c.id];
        const fullTrap = !!def.trap && active.traps.length >= Core.MAX_TRAPS;
        const disabled = active.energy < def.cost || fullTrap;
        const div = document.createElement('div');
        div.className = 'card' + (idx === selectedHand ? ' selected' : '') + (disabled ? ' disabled' : '');
        div.dataset.idx = String(idx);
        div.dataset.id = c.id;
        div.dataset.cat = def.cat;
        div.dataset.school = def.school || '';
        div.title = (Core.schoolName(def.school) ? Core.schoolName(def.school) + '流派' : '') + (def.link ? '｜联动词：' + Core.linkText(def) : '');
        div.innerHTML = `<div class="cost">${def.cost}</div><div class="cschool">${Core.schoolTag(def.school)}</div><div class="ccat">${def.cat}</div><div class="art">${def.art}</div><div class="cname">${def.name}</div><div class="cdesc">${def.desc}${def.link ? '<br><span class="clink">联：' + Core.linkText(def) + '</span>' : ''}</div>`;
        div.addEventListener('click', () => onCardClick(idx));
        handEl.appendChild(div);
      });
    }
    if (targetMode) targetHint.textContent = rivalMode ? '点击一名对手作为目标（再点一次卡牌取消）' : '点击一名福娃作为目标（再点一次卡牌取消）';
    targetHint.classList.toggle('hidden', !targetMode);
    btnEnd.classList.toggle('disabled', game.phase !== 'playing');
    renderDiscover(active);
  }

  // ---------------- 交互 ----------------
  function onCardClick(idx) {
    if (!game || game.phase !== 'playing') return;
    const p = game.players[game.turn];
    if (p.discover && p.discover.length) { toast('先在福袋里选一张牌'); return; }
    const card = p.hand[idx];
    if (!card) return;
    const def = Core.CARDS[card.id];
    if (p.energy < def.cost) { toast('力气不够，结束回合会回满力气'); return; }
    if (def.trap && p.traps.length >= Core.MAX_TRAPS) { toast('陷阱区最多 2 张，先等它触发'); return; }
    if (selectedHand === idx) { selectedHand = -1; renderGame(); return; }
    if (def.target === 'rival') {
      if (aliveCount() < 2) { toast('没有其他福娃可选了'); return; }
      selectedHand = idx;
      renderGame();
      return;
    }
    if (def.target === 'ally' && aliveCount() > 1) {
      selectedHand = idx;
      renderGame();
      return;
    }
    playNow(idx, p.id);
  }
  function onTeamClick(pid) {
    if (!game || game.phase !== 'playing') return;
    if (selectedHand < 0) return;
    const p = game.players[game.turn];
    const card = p.hand[selectedHand];
    if (!card) { selectedHand = -1; renderGame(); return; }
    const def = Core.CARDS[card.id];
    if (def.target !== 'ally' && def.target !== 'rival') return;
    if (def.target === 'rival' && pid === p.id) { toast('不能选自己'); return; }
    if (def.target === 'ally' && game.players[pid] && game.players[pid].down) { toast('他已经倒地了'); return; }
    playNow(selectedHand, pid);
  }
  function playNow(handIdx, targetIdx) {
    if (!game || game.phase !== 'playing') return;
    Sound.init();
    const ok = Core.playCard(game, handIdx, targetIdx);
    selectedHand = -1;
    if (ok) handleEvents();
    renderGame();
  }
  function onEndTurn() {
    if (!game || game.phase !== 'playing') return;
    const cur = game.players[game.turn];
    if (cur && cur.discover && cur.discover.length) { toast('先在福袋里选一张牌'); return; }
    Sound.init();
    selectedHand = -1;
    Core.endTurn(game);
    handleEvents();
    renderGame();
  }

  // ---------------- 事件播报 ----------------
  function recordResult(won) {
    const st = game.stats;
    let winnerId = -1;
    if (won && game.playerCount >= 2) {
      let best = -1, cnt = 0, id = -1;
      for (const p of game.players) {
        if (p.score > best) { best = p.score; cnt = 1; id = p.id; }
        else if (p.score === best) cnt++;
      }
      if (cnt === 1) winnerId = id;
    }
    const match = {
      won: won, level: game.level, players: game.playerCount,
      hp: game.players.map(p => p.hp), maxHp: Core.PLAYER_HP, hpLost: st.hpLost,
      firecrackers: st.firecrackers, doubles: st.doubles, maxTurnCards: st.maxTurnCards,
      attackCards: st.attackCards, maxTurnAttacks: st.maxTurnAttacks,
      blocked: st.blocked, healedOther: st.healedOther,
      trapsTriggered: st.trapsTriggered, fieldsPlayed: st.fieldsPlayed, equipsPlayed: st.equipsPlayed, condPasses: st.condPasses,
      cardsPlayed: st.cardsPlayed, damageDealt: st.damageDealt,
      perf: game.players.map(p => ({ score: p.score, stolen: p.stats.stolen, interrupts: p.stats.interrupts, lastHit: p.stats.lastHit })),
      winnerId: winnerId,
    };
    const stars = Ach.starsFor(match);
    const profile = loadProfile();
    const newly = Ach.applyMatch(match, profile);
    saveJSON('niancard.profile', profile);
    if (won && stars > 0) {
      const all = loadStars();
      const key = String(game.level);
      if (stars > (all[String(playerCount)][key] || 0)) all[String(playerCount)][key] = stars;
      saveJSON('niancard.stars', all);
    }
    return { stars: won ? stars : 0, newly: newly, match: match, winnerId: winnerId };
  }

  function handleEvents() {
    if (!game) return;
    const evs = game.events.splice(0);
    for (const e of evs) {
      switch (e.type) {
        case 'play': {
          const tn = e.target === 'all' ? ' → 全体'
            : (e.target === 'boss' || e.target === e.player || typeof e.target !== 'number') ? '' : ' → P' + (e.target + 1);
          addLog('P' + (e.player + 1) + ' 打出「' + e.name + '」' + tn);
          Sound.card();
          break;
        }
        case 'link':
          addLog('P' + (e.player + 1) + ' 的「' + e.name + '」触发' + (e.schoolName || '') + '联动词！');
          fxOnTeam(e.player, '联·' + (e.schoolName || ''), 'score');
          Sound.card();
          break;
        case 'bossDamage':
          addLog('年兽 −' + e.amount + ' 凶气（剩 ' + e.hp + '/' + e.maxHp + '）');
          fxOn(bossZone, '−' + e.amount, 'hurt');
          Sound.hit();
          break;
        case 'armor':
          addLog('铁甲：这一下只受 ' + e.cap + ' 点（原本 ' + e.want + '）');
          break;
        case 'lastHit':
          addLog('P' + (e.player + 1) + ' 最后一击！+' + e.bonus + ' 岁');
          fxOnTeam(e.player, '最后一击 +' + e.bonus + ' 岁', 'score');
          break;
        case 'shield':
          addLog('P' + (e.player + 1) + ' 获得 ' + e.amount + ' 护盾');
          fxOnTeam(e.player, '+' + e.amount + ' 盾', 'shield');
          Sound.shield();
          break;
        case 'heal':
          if (e.amount > 0) {
            addLog('P' + (e.player + 1) + ' 回复 ' + e.amount + ' 灯火' + (e.by >= 0 ? '（P' + (e.by + 1) + ' +' + e.amount + ' 岁）' : ''));
            fxOnTeam(e.player, '+' + e.amount, 'heal');
            Sound.heal();
          }
          break;
        case 'energy':
          addLog('P' + (e.player + 1) + ' 力气 → ' + e.energy);
          break;
        case 'cond': {
          const cd = Core.CARDS[e.id];
          addLog('P' + (e.player + 1) + ' 「' + (cd ? cd.name : e.id) + '」条件' + (e.pass ? '成立' : '不成'));
          fxOnTeam(e.player, e.pass ? '条件成立' : '条件不成', e.pass ? 'score' : 'hurt');
          break;
        }
        case 'field': {
          const fc = Core.CARDS[e.id];
          const old = e.replaced ? (Core.CARDS[e.replaced] ? '「' + Core.CARDS[e.replaced].name + '」' : '') : '';
          addLog('P' + (e.by + 1) + ' 摆下场地「' + (fc ? fc.name : e.id) + '」' + (e.replaced ? '（替换' + old + '）' : ''));
          break;
        }
        case 'equip': {
          const ec = Core.CARDS[e.id];
          addLog(e.by === e.player
            ? 'P' + (e.by + 1) + ' 装备「' + (ec ? ec.name : e.id) + '」'
            : 'P' + (e.by + 1) + ' 给 P' + (e.player + 1) + ' 装备「' + (ec ? ec.name : e.id) + '」');
          Sound.shield();
          break;
        }
        case 'buff':
          addLog('P' + (e.player + 1) + ' 本回合攻击牌 +' + e.atk + ' 伤害');
          break;
        case 'trapSet': {
          const tc = Core.CARDS[e.trap];
          addLog('P' + (e.player + 1) + (tc && tc.cat === '秘' ? ' 悄悄盖下一张盖牌（盖着）' : ' 悄悄埋下一张陷阱（盖着）'));
          break;
        }
        case 'trapTrigger':
          if (e.trap === 'trap_fire') addLog('P' + (e.player + 1) + ' 的陷阱反击：年兽 −' + e.value + ' 凶气');
          else if (e.trap === 'trap_snare') addLog('P' + (e.player + 1) + ' 的陷阱生效：这次伤害 −' + e.value);
          else if (e.trap === 'trap_sub') addLog('P' + (e.player + 1) + ' 的替身符生效：改回 ' + e.hp + ' 灯火');
          else if (e.trap === 'trap_city') addLog('P' + (e.player + 1) + ' 的空城计生效：对手拆台无效，+' + e.bonus + ' 岁');
          else if (e.trap === 'sec_ward') addLog('P' + (e.player + 1) + ' 的守岁符生效：这次伤害 ' + e.before + '→' + e.after);
          else if (e.trap === 'sec_charge') addLog('P' + (e.player + 1) + ' 的截胡炮开火：年兽 −' + e.value + ' 凶气');
          else if (e.trap === 'sec_quiet') addLog('P' + (e.player + 1) + ' 的静音符生效：这次怒吼被挡下');
          fxOnTeam(e.player, (e.trap && String(e.trap).indexOf('sec_') === 0) ? '盖牌！' : '陷阱！', 'shield');
          Sound.steal();
          break;
        case 'counter':
          addLog('P' + (e.player + 1) + ' 的「' + e.name + '」反制：P' + (e.by + 1) + ' 的拆台无效');
          fxOnTeam(e.player, '反制！', 'shield');
          Sound.steal();
          break;
        case 'counterSteal':
          if (e.amount > 0) addLog('回敬：P' + (e.from + 1) + ' 反偷 P' + (e.to + 1) + ' ' + e.amount + ' 岁');
          break;
        case 'discover':
          addLog('P' + (e.player + 1) + ' 打开福袋：三选一');
          break;
        case 'discoverPick':
          addLog('P' + (e.player + 1) + ' 从福袋选了「' + e.name + '」');
          break;
        case 'trip':
          addLog('P' + (e.from + 1) + ' 绊脚 P' + (e.to + 1) + '（下回合力气 −1）');
          fxOnTeam(e.to, '绊脚 −1', 'hurt');
          Sound.steal();
          break;
        case 'steal':
          addLog('P' + (e.from + 1) + ' 偷走 P' + (e.to + 1) + ' ' + e.amount + ' 岁');
          fxOnTeam(e.to, '−' + e.amount + ' 岁', 'hurt');
          fxOnTeam(e.from, '+' + e.amount + ' 岁', 'score');
          Sound.steal();
          break;
        case 'divert':
          addLog('P' + (e.from + 1) + ' 引祸：年兽' + (e.sub ? '副头' : '') + '改打 P' + (e.to + 1) + '！');
          break;
        case 'glutton':
          addLog('贪吃年兽偷走 P' + (e.player + 1) + ' ' + e.stole + ' 岁' + (e.healed > 0 ? '，回复 ' + e.healed + ' 凶气' : ''));
          fxOnTeam(e.player, '−' + e.stole + ' 岁', 'hurt');
          if (e.healed > 0) fxOn(bossZone, '+' + e.healed, 'heal');
          Sound.steal();
          break;
        case 'reveal':
          addLog('翻开真意图：' + intentLabel({ type: e.intent, value: e.value, target: e.target }));
          break;
        case 'playerDamage': {
          const blk = e.blocked ? '（盾挡 ' + e.blocked + '，+' + e.blocked + ' 岁）' : '';
          addLog('年兽 → P' + (e.player + 1) + (e.amount > 0 ? ' −' + e.amount + ' 灯火' : '') + blk);
          fxOnTeam(e.player, e.blocked > 0 ? '挡下 ' + e.blocked + ' 岁' : '−' + e.amount, e.blocked > 0 ? 'shield' : 'hurt');
          Sound.hit();
          break;
        }
        case 'down':
          addLog('P' + (e.player + 1) + ' 倒下了');
          toast('P' + (e.player + 1) + ' 倒下了！');
          break;
        case 'turnStart':
          addLog('第 ' + e.round + ' 轮 · 轮到 P' + (e.player + 1));
          Sound.turn();
          break;
        case 'bossTurn':
          if (e.sub) addLog('年兽副头：' + Core.INTENT_NAMES[e.intent] + (e.intent === 'charge' ? '（蓄力）' : '（半效 ' + e.value + ' 点）'));
          else addLog('年兽出手：' + Core.INTENT_NAMES[e.intent] + (e.intent === 'charge' ? '（蓄力，这轮不打人）' : ''));
          break;
        case 'win':
          addLog('年兽被吓跑了！');
          break;
        case 'lose':
          endReason = e.reason || '';
          addLog(e.reason === 'deadline' ? '年兽冲进村子了……' : '灯火全灭……');
          break;
        default: break;
      }
    }
    if (!resultRecorded && (game.phase === 'won' || game.phase === 'lost')) {
      resultRecorded = true;
      const win = game.phase === 'won';
      pendingEnd = { win: win, rec: recordResult(win) };
      if (win) Sound.win(); else Sound.lose();
      clearTimeout(endTimer);
      endTimer = setTimeout(() => showEnd(), 900);
    }
  }

  function showEnd() {
    if (!pendingEnd || !game) return;
    const win = pendingEnd.win, rec = pendingEnd.rec;
    const order = game.players.map((p) => ({ id: p.id, score: p.score })).sort((a, b) => b.score - a.score);
    const crown = win && rec.winnerId >= 0 ? '👑 ' : '';
    const scoreStr = order.map(x => (win && x.id === rec.winnerId ? '👑 ' : '') + `P${x.id + 1} <b>${x.score}</b> 岁`).join(' · ');

    if (win) {
      endEmoji.textContent = '🎉';
      endTitle.textContent = '年兽被吓跑啦！';
      endSub.textContent = `第 ${game.level} 年 · ${Core.formFor(game.level).name} · ${game.playerCount} 人 · 守岁成功` + (game.playerCount >= 2 ? (rec.winnerId >= 0 ? ` · 岁王 P${rec.winnerId + 1}` : ' · 岁数打平') : '');
    } else if (endReason === 'deadline') {
      endEmoji.textContent = '🌑';
      endTitle.textContent = '年兽进村了……';
      endSub.textContent = `第 ${game.level} 年 · ${Core.formFor(game.level).name} · ${game.playerCount} 人 · 倒计时到了，凶气还剩 ${game.boss.hp}`;
    } else {
      endEmoji.textContent = '🫥';
      endTitle.textContent = '灯火全灭……';
      endSub.textContent = `第 ${game.level} 年 · ${Core.formFor(game.level).name} · ${game.playerCount} 人 · 守岁失败`;
    }
    endStars.innerHTML = win
      ? `<span class="star-on">${'★'.repeat(rec.stars)}</span><span class="star-off">${'★'.repeat(3 - rec.stars)}</span>`
      : '';
    const s = game.stats;
    const hpStr = game.players.map((p, i) => `P${i + 1} <b>${p.hp}</b>/${p.maxHp}`).join(' · ');
    endStats.innerHTML = `打了 <b>${s.cardsPlayed}</b> 张牌 · 打掉 <b>${s.damageDealt}</b> 凶气 · 挡了 <b>${s.blocked}</b><br>`
      + `岁数：${scoreStr}<br>灯火：${hpStr}<br>共 ${game.round} 轮` + (crown ? '' : '');
    endAch.textContent = rec.newly && rec.newly.length
      ? '🏆 新成就：' + rec.newly.map(id => { const a = Ach.get(id); return a ? a.name : id; }).join('、')
      : '';
    btnNext.textContent = win ? `再守一年（第 ${Math.min(Core.MAX_LEVEL, game.level + 1)} 年）` : '再来一次';
    endScreen.classList.remove('hidden');
  }

  function startGame(lv, pc) {
    Sound.init();
    playerCount = Math.max(1, Math.min(Core.MAX_PLAYERS, Math.floor(pc || playerCount || 1)));
    const level = Math.max(1, Math.min(Core.MAX_LEVEL, Math.floor(lv || selectedLevel || 1)));
    selectedLevel = level;
    if (endTimer) { clearTimeout(endTimer); endTimer = 0; }
    pendingEnd = null; resultRecorded = false; selectedHand = -1; endReason = '';
    logLines = [];
    const dstat = currentDeckState(playerCount);
    let deckArg;
    if (dstat.custom && dstat.valid) deckArg = dstat.cards.slice();
    else if (dstat.custom && !dstat.valid) toast('卡组不合格，这次用默认卡组');
    game = Core.createGame({ level: level, players: playerCount, deck: deckArg });
    gameDeckIds = deckArg ? deckArg.slice() : defaultDeck(playerCount);
    gameDeckCustom = !!deckArg;
    game.events.length = 0;
    const fm = Core.formFor(level);
    addLog('第 ' + level + ' 年 · ' + fm.name + ' · ' + playerCount + ' 人' + (playerCount > 1 ? '抢岁' : '守岁') + ' · 年兽来了！');
    if (fm.id !== 'plain') toast(fm.name + '：' + fm.desc, 2600);
    startScreen.classList.add('hidden');
    achScreen.classList.add('hidden');
    endScreen.classList.add('hidden');
    discoverScreen.classList.add('hidden');
    renderGame();
  }

  // ---------------- 调试钩子（E2E 用，不影响玩法） ----------------
  window.__niancard = {
    get game() { return game; },
    state() {
      const overlay = !startScreen.classList.contains('hidden') ? 'start' : (!endScreen.classList.contains('hidden') ? 'end' : (!deckScreen.classList.contains('hidden') ? 'deck' : (!achScreen.classList.contains('hidden') ? 'ach' : (!discoverScreen.classList.contains('hidden') ? 'discover' : 'none'))));
      if (!game) return { phase: null, level: selectedLevel, playerCount: playerCount, turn: 0, round: 0, deadline: 0, players: [], boss: null, stats: {}, field: null, overlay: overlay, selected: -1, form: null };
      return {
        phase: game.phase, level: game.level, turn: game.turn, round: game.round, deadline: game.deadline, playerCount: game.playerCount,
        form: game.form || 'plain', formName: Core.formFor(game.level).name, formDesc: Core.formFor(game.level).desc,
        field: game.field ? Object.assign({}, game.field) : null,
        deck: { custom: gameDeckCustom, ids: gameDeckIds.slice() },
        players: game.players.map(p => ({
          hp: p.hp, maxHp: p.maxHp, shield: p.shield, energy: p.energy, energyPenalty: p.energyPenalty, down: p.down, score: p.score,
          hand: p.hand.map(c => c.id), draw: p.drawPile.length, discard: p.discard.length,
          equip: p.equip ? p.equip.id : null, traps: p.traps.map(t => t.id), atkBonus: p.atkBonus,
          discover: p.discover ? p.discover.slice() : null,
          schoolUsed: p.schoolUsed ? Object.assign({}, p.schoolUsed) : {},
        })),
        boss: {
          hp: game.boss.hp, maxHp: game.boss.maxHp, intent: Object.assign({}, game.boss.intent),
          candidates: game.boss.candidates.map((c, i) => Object.assign({}, c, { real: i === game.boss.realIndex })),
          realIndex: game.boss.realIndex, revealed: game.boss.revealed, bothReal: !!game.boss.bothReal,
        },
        stats: Object.assign({}, game.stats),
        selected: selectedHand,
        overlay: overlay,
      };
    },
    start(lv, pc) { startGame(lv || 1, pc || playerCount); },
    winNow() { if (game && game.phase === 'playing') { Core.debugWin(game); handleEvents(); renderGame(); } },
    loseNow() { if (game && game.phase === 'playing') { Core.debugLose(game); handleEvents(); renderGame(); } },
    setHand(ids) {
      if (!game) return;
      const p = game.players[game.turn];
      p.hand = (ids || []).map((id, i) => ({ id: id, uid: 900000 + i }));
      selectedHand = -1;
      renderGame();
    },
    setPlayerHp(pid, hp) { if (game && game.players[pid]) { game.players[pid].hp = Math.max(0, Math.min(game.players[pid].maxHp, hp)); renderGame(); } },
    setBossHp(hp) { if (game) { game.boss.hp = Math.max(1, Math.min(game.boss.maxHp, hp | 0)); renderGame(); } },
    setScore(pid, v) { if (game && game.players[pid]) { game.players[pid].score = Math.max(0, v | 0); renderGame(); } },
    setTraps(pid, ids) { if (game && game.players[pid]) { game.players[pid].traps = (ids || []).map((id, i) => ({ id: id, uid: 800000 + i })); renderGame(); } },
    setEquip(pid, id) { if (game && game.players[pid]) { game.players[pid].equip = id ? { id: id, uid: 800100, by: pid } : null; renderGame(); } },
    setField(id) { if (game) { game.field = id ? { id: id, uid: 700000, by: game.turn } : null; renderGame(); } },
    forceIntent(type, targetIdx) { if (game) { Core.forceIntent(game, type, targetIdx); renderGame(); } },
    render() { renderGame(); },
    showDeck() { openDeck(); },
    hideDeck() { closeDeck(); },
    setDeck(ids) { deckDraft = (ids || []).map(String); deckChanged(); },
    getDeck() {
      const st = currentDeckState(playerCount);
      return { key: deckKey(playerCount), draft: (deckDraft || []).slice(), cards: st.cards, custom: st.custom, valid: st.valid, errors: st.errors };
    },
  };

  // ---------------- 监听 ----------------
  btnStart.addEventListener('click', () => { Sound.init(); startGame(selectedLevel, playerCount); });
  btnEnd.addEventListener('click', onEndTurn);
  playersSwitch.addEventListener('click', (e) => {
    const b = e.target.closest ? e.target.closest('.pbtn') : null;
    if (!b) return;
    Sound.init();
    playerCount = Math.max(1, Math.min(Core.MAX_PLAYERS, Number(b.dataset.p) || 1));
    selectedLevel = Math.max(1, Math.min(selectedLevel, unlockedMax(playerCount)));
    renderStart();
  });
  btnAch.addEventListener('click', () => {
    Sound.init();
    renderAchList();
    achScreen.classList.remove('hidden');
    startScreen.classList.add('hidden');
  });
  btnAchClose.addEventListener('click', () => showStart());
  btnDeck.addEventListener('click', () => { Sound.init(); openDeck(); });
  btnDeckClose.addEventListener('click', () => { closeDeck(); });
  btnDeckDefault.addEventListener('click', () => {
    const all = allDecks();
    delete all[deckKey(playerCount)];
    saveDecks(all);
    deckDraft = defaultDeck(playerCount);
    Sound.card();
    renderDeck();
  });
  btnDeckClear.addEventListener('click', () => {
    deckDraft = [];
    Sound.card();
    deckChanged();
  });
  btnNext.addEventListener('click', () => {
    if (!pendingEnd || !game) return;
    Sound.init();
    const nextLv = pendingEnd.win ? Math.min(Core.MAX_LEVEL, game.level + 1) : game.level;
    startGame(nextLv, playerCount);
  });
  btnHome.addEventListener('click', () => {
    if (endTimer) { clearTimeout(endTimer); endTimer = 0; }
    game = null; pendingEnd = null; selectedHand = -1; selectedLevel = 1;
    showStart();
  });
  btnMute.addEventListener('click', () => {
    Sound.init();
    Sound.toggle();
    btnMute.textContent = Sound.muted ? '🔇' : '🔊';
  });

  // ---------------- 启动 ----------------
  btnMute.textContent = Sound.muted ? '🔇' : '🔊';
  showStart();
})();
