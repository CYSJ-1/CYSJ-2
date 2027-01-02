/* 年兽牌 · 除夕守岁（单人打年兽） —— 页面渲染与交互（DOM；规则在 core.js，成就在 achievements.js）
 * 单人打年兽：1 个玩家对年兽，不需要键盘、不需要联网。
 * v9.0 大改：界面按「杀戮尖塔」式三段战场重排（左队伍 / 中年兽 / 右战报），
 *            底部手牌扇 + 能量球 + 结束回合；音效与打击特效统一走 sfx.js（NianSfx / NianFx）。
 */
(function () {
  'use strict';

  const Core = window.NianCore;
  const Ach = window.NianAchievements;
  const $ = (id) => document.getElementById(id);

  const yearTag = $('yearTag'), roundTag = $('roundTag'), turnTag = $('turnTag'), btnMute = $('btnMute');
  const bossZone = $('bossZone'), bossIntent = $('bossIntent');
  const bossStatus = $('bossStatus'), playerStatus = $('playerStatus');
  const bossHpFill = $('bossHpFill'), bossHpText = $('bossHpText');
  const bossForm = $('bossForm'), bossRule = $('bossRule'), bossDeck = $('bossDeck'), bossAct = $('bossAct');
  const bossGearBox = $('bossGearBox'), bossTrapRow = $('bossTrapRow'), bossEquipRow = $('bossEquipRow'), roleRowBoss = $('roleRowBoss');
  const teamList = $('teamList'), logZone = $('logZone'), fieldBar = $('fieldBar');
  const energyTag = $('energyTag'), pileTag = $('pileTag'), handEl = $('hand'), targetHint = $('targetHint');
  const btnSui = $('btnSui');
  const energyOrb = $('energyOrb'), energyNum = $('energyNum'), energyPips = $('energyPips');
  const handCount = $('handCount');
  const roundCount = $('roundCount'), roundDots = $('roundDots');
  const equipRow = $('equipRow'), trapRow = $('trapRow');
  const bossDeckScreen = $('bossDeckScreen'), bossDeckList = $('bossDeckList'), btnBossDeckClose = $('btnBossDeckClose');
  const myDeckScreen = $('myDeckScreen'), myDeckList = $('myDeckList'), btnMyDeckClose = $('btnMyDeckClose');
  const elemScreen = $('elemScreen'), elemBody = $('elemBody'), btnElem = $('btnElem'), btnElemClose = $('btnElemClose');
  const btnEnd = $('btnEnd');
  const btnPlay = $('btnPlay');
  const btnLog = $('btnLog'), logBoxEl = $('logBox');
  const startScreen = $('startScreen'), achScreen = $('achScreen'), endScreen = $('endScreen');
  const levelRow = $('levelRow'), formLine = $('formLine');
  const btnStart = $('btnStart'), btnAch = $('btnAch'), achCount = $('achCount'), bestLine = $('bestLine');
  const achStats = $('achStats'), achList = $('achList'), btnAchClose = $('btnAchClose');
  const endEmoji = $('endEmoji'), endTitle = $('endTitle'), endSub = $('endSub');
  const endStars = $('endStars'), endStats = $('endStats'), endAch = $('endAch');
  const btnNext = $('btnNext'), btnHome = $('btnHome');
  const toastEl = $('toast');
  const cardDetail = $('cardDetail'); // v23c：手牌右键看这张牌的详细解释
  const btnDeck = $('btnDeck'), deckCount = $('deckCount'), deckScreen = $('deckScreen');
  const deckStatus = $('deckStatus'), deckFilters = $('deckFilters'), deckGrid = $('deckGrid'), deckWarn = $('deckWarn'), deckSchools = $('deckSchools');
  const btnDeckDefault = $('btnDeckDefault'), btnDeckClear = $('btnDeckClear'), btnDeckClose = $('btnDeckClose');
  const discoverScreen = $('discoverScreen'), discoverGrid = $('discoverGrid');
  const guardTag = $('guardTag'), bossPhaseTag = $('bossPhaseTag');
  const mulliganScreen = $('mulliganScreen'), mulliganCards = $('mulliganCards');
  const tutorialBar = $('tutorialBar'), tutorialStep = $('tutorialStep'), tutorialText = $('tutorialText');

  let game = null;
  let playerCount = 1; // v20.0：只打年兽，固定 1 个玩家

  // v18（02:11，按调研 P8 缺口）：设置 + 撤销
  const SET_KEY = 'nian.settings.v1';
  const settings = { confirmEnd: true, speed2: false, reduceMotion: false };
  try { Object.assign(settings, JSON.parse(localStorage.getItem(SET_KEY) || '{}')); } catch (e) {}
  const AUTO_MODE = /[?&]noconfirm=1/.test(location.search); // 自动化测试用：跳过换牌 & 免确认
  if (AUTO_MODE) settings.confirmEnd = false;
  settings.speed2 = !!settings.speed2; settings.reduceMotion = !!settings.reduceMotion;
  function saveSettings() { try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch (e) {} }
  let undoSnap = null, undoToastTimer = null, endArmTimer = null;
  const undoEl = $('undoToast');
  let selectedLevel = 1;
  let selectedHand = -1;
  let selectedTarget = -1;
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
  // v22：换牌 / 教程 / 音效与动效偏好
  let mulliganSel = {};
  let tutorial = null; // {step:0..2} 或 null
  let tutBase = { shield: 0, ends: 0, discoverPick: 0 };
  const tutFlags = { shield: 0, ends: 0, discoverPick: 0 };
  const TUT_KEY = 'niancard.tutorialDone.v1';
  const TUT_STEPS = [
    { name: '1/3', text: '出牌与结束回合：点一张手牌 → 点「确认打出」。打攻击牌年兽会立刻行动；把牌出完，点「结束回合」。', done: () => tutFlags.ends >= 1 },
    { name: '2/3', text: '护盾与意图：年兽这轮要拍击你 5 点。打一张「灯会」（+3 护盾）→ 再点「结束回合」，护盾先挡伤害，剩下的才掉灯火。', done: () => tutFlags.shield > tutBase.shield && tutFlags.ends > tutBase.ends },
    { name: '3/3', text: '发现与弃牌：打「开福袋」（三选一，选一张加入手牌）；手牌满 5 张时新牌先进手牌，由你点一张手牌弃掉，弃完才能继续。', done: () => tutFlags.discoverPick > tutBase.discoverPick },
  ];

  // ---------------- 音效 / 打击特效：统一走 sfx.js（NianSfx / NianFx） ----------------
  const Sound = window.NianSfx;
  const Fx = window.NianFx;
  if (!Sound || !Fx) throw new Error('sfx.js 没有加载（index.html 需在 game.js 之前引入）');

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
      + ' · 每种最多 ' + Core.MAX_COPIES + ' 张' + (isCustom ? ' · 自定义' : ' · 默认卡组')
      + ' · 年兽牌 ' + Object.keys(Core.BOSS_CARDS).length + ' 种 ' + Core.BOSS_DECK.length + ' 张（只读，不可选）';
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
    const cats = ['全部'].concat(Core.GROUPS.map(g => g.tag)).concat(schoolTags).concat(['年兽']);
    deckFilters.innerHTML = '';
    for (const c of cats) {
      const isSchool = schoolTags.indexOf(c) >= 0;
      const isBoss = c === '年兽';
      const b = document.createElement('button');
      b.className = 'dfbtn' + (isSchool ? ' sch' : '') + (isBoss ? ' boss' : '') + (c === deckFilter ? ' sel' : '');
      b.dataset.cat = c;
      b.textContent = c;
      if (isSchool) b.title = (Core.SCHOOLS.find(s => s.tag === c) || {}).name + '流派';
      if (isBoss) b.title = '年兽专用牌（只读，不能带进你的卡组）';
      b.addEventListener('click', () => { Sound.init(); deckFilter = c; renderDeck(); });
      deckFilters.appendChild(b);
    }
    deckGrid.innerHTML = '';
    for (const id of Object.keys(Core.CARDS)) {
      const def = Core.CARDS[id];
      const sTag = Core.schoolTag(def.school);
      if (deckFilter === '年兽') continue;
      if (deckFilter !== '全部') {
        if (schoolTags.indexOf(deckFilter) >= 0) { if (sTag !== deckFilter) continue; }
        else if ((def.group || def.cat) !== deckFilter) continue;
      }
      const n = cnt[id] || 0;
      const rivalBlocked = playerCount === 1 && Core.soloBlocked(id);
      const tile = document.createElement('div');
      tile.className = 'dtile' + (n > 0 ? ' in' : '') + (rivalBlocked ? ' disabled' : '');
      tile.dataset.id = id;
      tile.dataset.cat = def.group || def.cat;
      tile.dataset.school = def.school || '';
      tile.title = (Core.schoolName(def.school) ? Core.schoolName(def.school) + '流派' : '') + (def.link ? '｜联动词：' + Core.linkText(def) : '');
      tile.innerHTML = '<div class="dhead"><span class="dcost">' + def.cost + '</span><span class="dname">' + def.name + '</span><span class="dsch">' + sTag + '</span><span class="dccat">' + (def.group || def.cat) + '</span>'
        + (n > 0 ? '<span class="dminus" data-minus="' + id + '">−</span>' : '') + '</div>'
        + '<div class="ddesc">' + def.desc + (def.link ? '<br><span class="dlink">联：' + Core.linkText(def) + '</span>' : '') + '</div><div class="dcount">×' + n + '</div>';
      tile.addEventListener('click', (e) => {
        if (e.target && e.target.dataset && e.target.dataset.minus) return;
        if (rivalBlocked) { toast('对手牌和反制牌打年兽用不上，不能带'); return; }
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
    // v21.1：年兽牌图鉴（只读）：随「全部」/同类型/「年兽」筛选显示，不能带进你的卡组
    const bossCounts = {};
    for (const t of Core.BOSS_DECK) bossCounts[t] = (bossCounts[t] || 0) + 1;
    const bossParams = Core.levelParams(1, playerCount);
    for (const id of Object.keys(Core.BOSS_CARDS)) {
      const def = Core.BOSS_CARDS[id];
      if (deckFilter !== '全部' && deckFilter !== '年兽') {
        if (schoolTags.indexOf(deckFilter) >= 0) continue;
        if ((def.group || '') !== deckFilter) continue;
      }
      const tile = document.createElement('div');
      tile.className = 'dtile boss';
      tile.dataset.boss = id;
      tile.dataset.cat = def.group || '';
      tile.title = '年兽专用牌（只读），不能带进你的卡组';
      tile.innerHTML = '<div class="dhead"><span class="dname">' + def.name + '</span><span class="dsch boss">兽</span><span class="dccat">' + (def.group || '') + '</span></div>'
        + '<div class="ddesc">' + Core.bossDesc(id, bossParams) + '</div><div class="dcount">年兽牌库 ×' + (bossCounts[id] || 0) + '</div>';
      tile.addEventListener('click', () => { Sound.init(); toast('年兽专用牌（只读），不能带进你的卡组'); });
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
  // v12：日志保留最近 5 条（桌面战报栏可滚动）；手机竖屏只有一行空间，只显示最新一条
  function addLog(text) {
    logLines.push(text);
    if (logLines.length > 5) logLines.shift();
    const narrow = window.innerWidth <= 760;
    logZone.textContent = (narrow ? logLines.slice(-1) : logLines).join(' ｜ ');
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

  // ---------------- 抽牌飞卡（v20.1） ----------------
  // draw 事件 → pendingDrawFx；renderGame 末尾 flushDrawFx 让牌背从牌库飞到刚抽到的手牌上（纯装饰、可跳过）
  let pendingDrawFx = 0;
  let drawFxTimers = [];
  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function drawFxLayerEl() {
    let l = document.querySelector('.drawfx-layer');
    if (!l) { l = document.createElement('div'); l.className = 'drawfx-layer'; document.body.appendChild(l); }
    return l;
  }
  function finishDrawFx() {
    drawFxTimers.forEach((t) => clearTimeout(t));
    drawFxTimers = [];
    const l = document.querySelector('.drawfx-layer');
    if (l) l.innerHTML = '';
    document.removeEventListener('pointerdown', finishDrawFx, true);
  }
  function flushDrawFx() {
    const n = pendingDrawFx;
    pendingDrawFx = 0;
    if (n <= 0 || !handEl || !pileTag || prefersReducedMotion()) return;
    const cards = Array.prototype.slice.call(handEl.querySelectorAll('.card'));
    const targets = cards.slice(Math.max(0, cards.length - n));
    if (!targets.length) return;
    finishDrawFx();
    const layer = drawFxLayerEl();
    const pr = pileTag.getBoundingClientRect();
    const px = pr.left + pr.width / 2, py = pr.top + pr.height / 2;
    targets.forEach((el, i) => {
      const tr = el.getBoundingClientRect();
      const c = document.createElement('div');
      c.className = 'drawfx-card';
      c.textContent = '年';
      c.style.left = px + 'px';
      c.style.top = py + 'px';
      c.style.setProperty('--dx', (tr.left + tr.width / 2 - px).toFixed(1) + 'px');
      c.style.setProperty('--dy', (tr.top + tr.height / 2 - py).toFixed(1) + 'px');
      layer.appendChild(c);
      drawFxTimers.push(setTimeout(() => {
        void c.offsetWidth;
        c.classList.add('go');
        drawFxTimers.push(setTimeout(() => { c.classList.add('done'); }, 300));
        drawFxTimers.push(setTimeout(() => { if (c.parentNode) c.parentNode.removeChild(c); }, 470));
      }, i * 80));
    });
    const hr = handEl.getBoundingClientRect();
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'drawfx-skip';
    skip.textContent = '跳过';
    skip.style.left = Math.max(8, Math.min(window.innerWidth - 56, hr.right - 52)) + 'px';
    skip.style.top = (hr.top - 22) + 'px';
    skip.addEventListener('click', finishDrawFx);
    layer.appendChild(skip);
    document.addEventListener('pointerdown', finishDrawFx, true);
    drawFxTimers.push(setTimeout(() => {
      document.removeEventListener('pointerdown', finishDrawFx, true);
      finishDrawFx();
    }, 360 + targets.length * 80));
  }
  function bossCardOf(t) { return Core.BOSS_CARDS[t] || { name: (Core.INTENT_NAMES[t] || t), art: '兽', group: '', kind: 'attack' }; }
  // v21：年兽牌迷你卡（摆进年兽四区：场地/装备/阴影/召唤物）
  function bossMiniCard(id, own, tag) {
    const d = bossCardOf(id);
    const desc = Core.bossDesc(id, game ? game.params : null);
    return '<div class="mcard bosscard" data-id="' + id + '" data-cat="' + (d.group || '') + '" title="' + (own || '年兽') + '：' + desc.replace(/"/g, '&quot;') + '">'
      + '<span class="mown">' + (tag || '兽') + '</span>'
      + '<span class="mart">' + (d.art || '兽') + '</span>'
      + '<span class="mname">' + (d.name || id) + '</span>'
      + '<span class="mdesc">' + desc + '</span></div>';
  }
  function bossSummonCard(sm) {
    const d = bossCardOf(sm.id);
    const stats = [];
    if (sm.atk) stats.push('<span class="matk">攻' + sm.atk + '</span>');
    if (sm.shield) stats.push('<span class="mshield">盾' + sm.shield + '</span>');
    return '<div class="mcard summoncard bosscard" data-id="' + sm.id + '" data-cat="召" title="年兽召唤物：每轮开始行动一次，剩 ' + sm.cycles + ' 轮">'
      + '<span class="mown">兽</span>'
      + '<span class="mart">' + (d.art || '兽') + '</span>'
      + '<span class="mname">' + (sm.name || d.name) + '</span>'
      + '<span class="mstat">' + stats.join('') + '<span class="mleft">剩' + sm.cycles + '</span></span></div>';
  }
  function intentLabel(it) {
    const d = bossCardOf(it.type);
    if (d.kind === 'attack' && it.type !== 'roar') return '单体 ' + it.value + ' 点';
    if (it.type === 'roar') return '全体 ' + it.value + ' 点';
    return Core.bossDesc(it.type, game ? game.params : null);
  }
  // 紧凑的候选标签（v21.4）：不写年兽牌名，只写效果/数值（只用于悬停提示，不上牌面）
  function candLabel(c) {
    const d = bossCardOf(c.type);
    if (d.kind === 'attack' && c.type !== 'roar') return c.value + ' 伤';
    if (c.type === 'roar') return '全体 ' + c.value + ' 伤';
    if (c.type === 'guard' || c.type === 'drum') return '+' + c.value + ' 盾';
    if (c.type === 'charge' || c.type === 'fang') return '+' + c.value + ' 伤';
    if (c.type === 'trapbite') return '反击 ' + c.value + ' 伤';
    if (c.type === 'imp') return '每轮 ' + c.value + ' 伤';
    if (c.type === 'fog' || c.type === 'hide') return '受伤 −' + c.value;
    if (c.type === 'ghost') return '每轮偷 1 岁';
    if (c.type === 'altar') return '每轮回 1';
    if (c.type === 'trapcurse') return '弃 1 张';
    return '';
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
    if (bossDeckScreen) bossDeckScreen.classList.add('hidden');
    if (myDeckScreen) myDeckScreen.classList.add('hidden');
    if (elemScreen) elemScreen.classList.add('hidden');
    startScreen.classList.remove('hidden');
    leavePhoneLandscape();
    const howPanel = startScreen.querySelector('.start-panel'), btnHowEl = $('btnHow');
    if (howPanel) howPanel.classList.remove('howopen');
    if (btnHowEl) { btnHowEl.setAttribute('aria-expanded', 'false'); btnHowEl.textContent = '📖 玩法规则'; }
    renderStart();
  }

  // ---------------- 年兽牌库面板（v21.1）：对局中不公开年兽牌组构成，只给牌库/弃牌数量 ----
  function openBossDeck() {
    if (!bossDeckList) return;
    const live = game && game.boss ? game.boss : null;
    let html = '<div class="bdhead">年兽牌库：<b>' + (live ? live.drawPile.length : Core.BOSS_DECK.length) + '</b> 张'
      + (live ? ' · 弃牌：<b>' + live.discard.length + '</b> 张' : '') + '</div>';
    html += '<div class="bdnote">对局中不公开年兽的牌组构成。每轮从年兽牌库抽 2 张当候选（？），其中随机一张是真意图；上轮 2 张候选进弃牌堆，牌库抽空自动洗回。牌库顺序与候选真伪不公开。</div>';
    bossDeckList.innerHTML = html;
    bossDeckScreen.classList.remove('hidden');
  }
  function closeBossDeck() { if (bossDeckScreen) bossDeckScreen.classList.add('hidden'); }

  // ---------------- 我的牌组面板（v14）：牌库/手牌/弃牌/陷阱/装备里的牌一览 ----------------
  function cardCountsOf(p) {
    const counts = {};
    const add = (id, key, n) => {
      if (!id || !Core.CARDS[id]) return;
      const c = counts[id] || (counts[id] = { draw: 0, hand: 0, discard: 0, trap: 0, equip: 0 });
      c[key] += (n === undefined ? 1 : n);
    };
    for (const c of p.drawPile) add(c.id, 'draw');
    for (const c of p.hand) add(c.id, 'hand');
    for (const c of p.discard) add(c.id, 'discard');
    for (const t of (p.traps || [])) add(t.id, 'trap');
    if (p.equip) add(p.equip.id, 'equip');
    return counts;
  }
  function openMyDeck() {
    if (!myDeckList) return;
    const p = game ? game.players[game.turn] : null;
    let html = '';
    if (!p) {
      html = '<div class="bdhead">开局之后，这里能看到你的牌组、牌库和弃牌。</div>';
    } else {
      const counts = cardCountsOf(p);
      const order = Object.keys(Core.CARDS);
      const ids = Object.keys(counts).sort((a, b) => order.indexOf(a) - order.indexOf(b));
      let total = 0;
      for (const id of ids) {
        const c = counts[id];
        total += c.draw + c.hand + c.discard + c.trap + c.equip;
      }
      html += '<div class="bdhead">我的手牌 · 共 <b>' + total + '</b> 张 · 牌库 <b>' + p.drawPile.length + '</b> · 手牌 <b>' + p.hand.length + '</b> · 弃牌 <b>' + p.discard.length + '</b> · 陷阱 <b>' + (p.traps ? p.traps.length : 0) + '</b> · 装备 <b>' + (p.equip ? 1 : 0) + '</b></div>';
      for (const id of ids) {
        const c = counts[id];
        const def = Core.CARDS[id];
        const n = c.draw + c.hand + c.discard + c.trap + c.equip;
        const parts = [];
        if (c.draw) parts.push('牌库 ' + c.draw);
        if (c.hand) parts.push('手牌 ' + c.hand);
        if (c.discard) parts.push('弃牌 ' + c.discard);
        if (c.trap) parts.push('陷阱 ' + c.trap);
        if (c.equip) parts.push('装备 ' + c.equip);
        html += '<div class="bdrow"><span class="bdname">' + def.name + ' ×' + n + '</span><span class="bddesc">' + Core.schoolTag(def.school) + ' · ' + def.cat + ' · 费 ' + def.cost + ' · ' + parts.join(' · ') + '</span></div>';
      }
      html += '<div class="bdnote">牌库顺序不公开；开福袋发现的牌也算在这里。牌库抽空时，弃牌堆会自动洗回牌库。</div>';
    }
    myDeckList.innerHTML = html;
    myDeckScreen.classList.remove('hidden');
  }
  function closeMyDeck() { if (myDeckScreen) myDeckScreen.classList.add('hidden'); }

  // ---------------- 五行面板（v14）：相生相克图例 + 本轮上一张牌 + 手牌对照 ----------------
  function openElem() {
    if (!elemBody) return;
    const p = game ? game.players[game.turn] : null;
    const prev = p && p.lastSchool ? p.lastSchool : '';
    let html = '<div class="bdhead">☯ 五行相生相克（本轮内：看「上一张打出的牌」与本张的流派）</div>';
    html += '<div class="elemline"><b>相生</b> 岁→爆→守→机→岁（顺位相邻）：本张额外抽 1 张（抽不到则 +1 岁）＋力气 +1</div>';
    html += '<div class="elemline"><b>相克</b> 岁⇄守、爆⇄机（对位）：本张 +1 岁</div>';
    html += '<div class="elemline">同流派 → 不触发五行，走牌面「联」动词；逆位相邻 → 无额外效果</div>';
    html += '<div class="bdhead">' + (p
      ? '本轮上一张牌：<b>' + (prev ? Core.schoolTag(prev) + '（' + Core.schoolName(prev) + '）' : '还没出过牌') + '</b>'
      : '开局之后，这里会显示本轮上一张牌和手牌对照') + '</div>';
    if (p) {
      if (p.hand.length) {
        for (const c of p.hand) {
          const def = Core.CARDS[c.id];
          if (!def) continue;
          const rel = Core.elemRule(prev, def.school || '');
          const txt = rel === 'sheng' ? '相生 → 抽 1 张（抽不到 +1 岁）＋力气 +1'
            : rel === 'ke' ? '相克 → +1 岁'
            : (prev && prev === def.school ? '同流派 → 联动词' + (def.link ? '：' + Core.linkText(def) : '无') : '无五行效果');
          html += '<div class="bdrow"><span class="bdname">' + def.name + ' ' + Core.schoolTag(def.school) + '</span><span class="bddesc">' + txt + '</span></div>';
        }
      } else {
        html += '<div class="bdnote">手牌为空。</div>';
      }
    }
    elemBody.innerHTML = html;
    elemScreen.classList.remove('hidden');
  }
  function closeElem() { if (elemScreen) elemScreen.classList.add('hidden'); }

  // ---------------- 出牌预览（v14）：预选后显示「打出去会发生什么」（只展示，不结算） ----------------
  function effectBits(eff) {
    const b = [];
    if (!eff) return b;
    if (eff.dmg) b.push('伤害 ' + eff.dmg);
    if (eff.shield) b.push('护盾 +' + eff.shield);
    if (eff.heal) b.push('灯火 +' + eff.heal);
    if (eff.draw) b.push('抽 ' + eff.draw + ' 张');
    if (eff.energy) b.push('力气 +' + eff.energy);
    if (eff.buff && eff.buff.atk) b.push('攻击 +' + eff.buff.atk);
    return b;
  }
  function playPreview(active, def) {
    if (!active || !def) return '';
    const bits = [];
    const needsTarget = def.target === 'ally' || def.target === 'rival';
    const allyAuto = def.target === 'ally' && aliveCount() <= 1;
    const hasTarget = needsTarget && !allyAuto && selectedTarget >= 0 && game.players[selectedTarget];
    if (def.cond) {
      if (needsTarget && !allyAuto && !hasTarget) {
        const okB = effectBits(def.ok), failB = effectBits(def.fail);
        bits.push('条件成立 → ' + (okB.join('、') || '无') + '｜不成立 → ' + (failB.join('、') || '无'));
      } else {
        const tp = hasTarget ? game.players[selectedTarget] : null;
        const pass = Core.evalCond(game, active, tp, def.cond);
        const eff = pass ? def.ok : def.fail;
        bits.push('条件' + (pass ? '成立' : '不成立') + ' → ' + (effectBits(eff).join('、') || '无'));
        if (pass && def.link && def.link.dmg) bits[bits.length - 1] += '（联动词另 +' + def.link.dmg + '）';
      }
    } else {
      const b = [];
      if (def.dmg) b.push('伤害 ' + def.dmg + (def.condCharge ? '（对方强化时再 +' + def.condCharge + '）' : ''));
      if (def.shield) b.push((def.target === 'all' ? '全体' : '') + '护盾 +' + def.shield);
      if (def.heal) b.push('灯火 +' + def.heal);
      if (def.draw) b.push('抽 ' + def.draw + ' 张');
      if (def.energy) b.push('力气 +' + def.energy);
      if (def.buff && def.buff.atk) b.push('本回合攻击 +' + def.buff.atk);
      if (def.reveal) b.push('翻开年兽真实意图');
      if (def.equip) b.push('装备：' + (Core.EQUIP_DESC[def.equip] || def.desc));
      if (def.trap) b.push((def.cat === '陷' ? '盖陷阱：' : '盖牌：') + (Core.TRAP_DESC[def.trap] || def.desc));
      if (def.field) b.push('场地：' + (Core.FIELD_DESC[def.field] || def.desc));
      if (def.counter) b.push('反制：' + def.desc);
      if (def.status === 'trip') b.push('对手下轮力气 −1');
      if (def.steal) b.push('偷 ' + def.steal + ' 岁');
      if (def.divert) b.push('翻开意图；单体重击改打目标');
      if (def.discover) b.push('开福袋：三选一');
      if (b.length) bits.push(b.join('、'));
    }
    const linked = !!(def.school && active.schoolUsed && active.schoolUsed[def.school]);
    if (linked && def.link) bits.push('联动词将触发：' + Core.linkText(def));
    const prev = active.lastSchool || '';
    const rel = Core.elemRule(prev, def.school || '');
    if (rel === 'sheng') bits.push('五行 ' + Core.elemText('sheng', prev, def.school) + ' → 抽 1＋力气 +1');
    else if (rel === 'ke') bits.push('五行 ' + Core.elemText('ke', prev, def.school) + ' → +1 岁');
    return bits.join('｜');
  }

  // ---------------- 手牌详情（v23c，苍云 21:48）：手牌上不印解释，右键 / 长按看这张牌的详细内容 ----------------
  // v24（手机适配）：触屏长按 = 桌面右键（手牌长按看详情、年兽意图长按把 title 文字吐成 toast）
  let lpTimer = 0, lpFired = 0, lpX = 0, lpY = 0;
  function cancelLongPress() { if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; } }
  function bindLongPress(el, fn) {
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      cancelLongPress();
      lpX = e.clientX; lpY = e.clientY;
      lpTimer = setTimeout(() => {
        lpTimer = 0; lpFired = Date.now();
        try { if (navigator.vibrate) navigator.vibrate(12); } catch (_) {}
        fn();
      }, 420);
    });
    const stop = () => cancelLongPress();
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
    el.addEventListener('pointerleave', stop);
    el.addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - lpX) > 10 || Math.abs(e.clientY - lpY) > 10) cancelLongPress(); });
  }
  function consumeCardLongPress() {
    if (lpFired && Date.now() - lpFired < 800) { lpFired = 0; return true; }
    lpFired = 0; return false;
  }
  function hideCardDetail() { cancelLongPress(); if (cardDetail) cardDetail.classList.add('hidden'); }
  function showCardDetail(idx, anchorEl) {
    if (!game || !cardDetail) return;
    const p = game.players[game.turn];
    const card = p && p.hand ? p.hand[idx] : null;
    if (!card) return;
    const def = Core.CARDS[card.id];
    if (!def) return;
    const onceUsed = !!(def.once && p.onceUsed && p.onceUsed[def.id]);
    const prevS = p.lastSchool || '';
    const elemRel = Core.elemRule(prevS, def.school || '');
    const meta = [];
    meta.push(def.group || def.cat || '');
    if (def.cat && def.cat !== (def.group || def.cat)) meta.push(def.cat);
    if (Core.schoolName(def.school)) meta.push(Core.schoolName(def.school) + '派');
    const tips = [];
    tips.push(Core.isCombatDef(def) ? '战斗行动：打出后年兽立刻行动一次' : '快速行动：不换手，可接着出牌');
    if (def.once) tips.push('每回合限 1 次' + (onceUsed ? '（本回合已用）' : ''));
    if (elemRel === 'sheng') tips.push('五行：上一张【' + Core.schoolTag(prevS) + '】生本张【' + Core.schoolTag(def.school) + '】→ 抽 1 张＋力气 +1');
    else if (elemRel === 'ke') tips.push('五行：与上一张【' + Core.schoolTag(prevS) + '】相克 → +1 岁');
    const pv = playPreview(p, def);
    if (pv) tips.push('现在打出：' + pv);
    cardDetail.innerHTML = '<div class="cdhead"><span class="cdcost">' + def.cost + '</span><span class="cdname">' + def.name + '</span><span class="cdmeta">' + meta.join(' · ') + '</span></div>'
      + '<div class="cddesc">' + def.desc + (def.link ? '<br><span class="clink">联：' + Core.linkText(def) + '</span>' : '') + '</div>'
      + '<div class="cdtips">' + tips.join('<br>') + '</div>'
      + '<div class="cdhint">点别处或按 Esc 关闭</div>';
    cardDetail.classList.remove('hidden');
    const r = anchorEl ? anchorEl.getBoundingClientRect() : null;
    const dw = cardDetail.offsetWidth, dh = cardDetail.offsetHeight;
    let left = r ? r.left + r.width / 2 - dw / 2 : (window.innerWidth - dw) / 2;
    left = Math.max(8, Math.min(window.innerWidth - dw - 8, left));
    let top = r ? r.top - dh - 10 : 8;
    if (top < 8) top = r ? Math.min(window.innerHeight - dh - 8, r.bottom + 10) : 8;
    cardDetail.style.left = Math.round(left) + 'px';
    cardDetail.style.top = Math.max(8, Math.round(top)) + 'px';
    cardDetail.dataset.idx = String(idx);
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
        if (c.type === 'slam') cls += ' announced'; // v22：重击公开
      } else {
        cls += ' secret';
        const kind = bossCardOf(c.type).kind;
        cls += (kind === 'attack') ? ' angry' : ' charge';
      }
      if (both && !b.revealed) { cls += ' twin'; prefix = '？'; }
      const val = (b.revealed && isSub) ? Math.floor(c.value / (game.playerCount === 1 ? 3 : 2)) : c.value;
      const label = candLabel(Object.assign({}, c, { value: val }));
      const hintTxt = Core.intentHint(c, game.playerCount);
      // 苍云 21:29/21:55：年兽手牌区牌面干干净净（无中文、无图标、无数字）；完整文字只在悬停提示（title/aria-label）里给
      const tip = (prefix + label) + (hintTxt ? '｜' + hintTxt : '');
      html += `<span class="intentwrap" title="${tip.replace(/"/g, '&quot;')}" aria-label="${tip.replace(/"/g, '&quot;')}"><span class="${cls}"></span><span class="ihint">${hintTxt}</span></span>`;
    }
    bossIntent.innerHTML = html;
    // v24：手机上长按意图牌看文字提示（标题/提示不靠 hover）
    bossIntent.querySelectorAll('.intentwrap').forEach((w) => {
      bindLongPress(w, () => { const t = w.getAttribute('title') || ''; if (t) toast(t); });
    });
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
        btn.innerHTML = '<div class="dhead"><span class="dcost">' + def.cost + '</span><span class="dname">' + def.name + '</span><span class="dsch">' + Core.schoolTag(def.school) + '</span><span class="dccat">' + (def.group || def.cat) + '</span></div><div class="ddesc">' + def.desc + (def.link ? '<br><span class="dlink">联：' + Core.linkText(def) + '</span>' : '') + '</div>';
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
    hideCardDetail();
    yearTag.textContent = '第 ' + game.level + ' 年';
    roundTag.textContent = '第 ' + game.round + ' 轮 · 剩 ' + Math.max(0, game.deadline - game.round + 1) + ' 轮';
    turnTag.textContent = game.phase === 'won' ? '守岁成功' : (game.phase === 'lost' ? '守岁失败' : '行动阶段');
    if (roundCount) roundCount.textContent = '回合 ' + game.round + '/' + game.deadline;
    if (roundDots) {
      const total = game.deadline;
      if (roundDots.childElementCount !== total) {
        roundDots.innerHTML = '';
        for (let i = 0; i < total; i++) roundDots.appendChild(document.createElement('i'));
      }
      for (let i = 0; i < total; i++) {
        roundDots.children[i].className = i === game.round - 1 ? 'now' : (i < game.round - 1 ? 'done' : '');
      }
    }
    renderIntent();
    bossHpFill.style.width = Math.max(0, Math.min(100, (game.boss.hp / game.boss.maxHp) * 100)) + '%';
    const bsh = game.boss.shield || 0;
    bossHpText.textContent = game.boss.hp + ' / ' + game.boss.maxHp;
    // v23d（苍云 21:55）：护盾/强化等状态值写在年兽旁边（标签），不写在年兽手牌区牌面上
    if (bossStatus) {
      const bchips = [];
      if (bsh > 0) bchips.push('<span class="stchip st-shield" title="年兽护盾：先挡伤害；新一轮开始清空">护盾 ' + bsh + '</span>');
      const cb0 = game.boss.chargeBonus || 0;
      if (cb0 > 0) bchips.push('<span class="stchip st-charge" title="强化：下次出手 +' + cb0 + ' 伤">强化 +' + cb0 + '</span>');
      bossStatus.innerHTML = bchips.join('');
      bossStatus.classList.toggle('hidden', bchips.length === 0);
    }
    bossZone.classList.toggle('low', game.boss.hp <= game.boss.maxHp * 0.3);
    const fm = Core.formFor(game.level);
    bossForm.textContent = fm.name;
    bossForm.title = fm.desc;
    // v22：狂暴阶段标记 + 守岁进度
    if (bossPhaseTag) { bossPhaseTag.classList.toggle('hidden', !game.boss.phase2); }
    bossZone.classList.toggle('rage', !!game.boss.phase2);
    if (guardTag) {
      const gs = game.guardStreak || 0;
      guardTag.classList.toggle('hidden', game.phase !== 'playing');
      guardTag.textContent = '守岁 ' + gs + '/' + Core.GUARD_WIN_ROUNDS;
      guardTag.classList.toggle('warm', gs >= Core.GUARD_WIN_ROUNDS - 1 && gs > 0);
    }
    // v21：年兽四区——场地/装备/阴影/召唤物有牌就摆迷你卡；场地区没牌时保留年兽形态说明
    if (game.boss.field) {
      bossRule.innerHTML = bossMiniCard(game.boss.field, '年兽场地', '兽');
      bossRule.title = Core.bossDesc(game.boss.field, game.params);
    } else {
      bossRule.innerHTML = '';
      bossRule.textContent = fm.id === 'plain' ? '' : fm.desc;
    }
    if (bossEquipRow) bossEquipRow.innerHTML = game.boss.equip ? bossMiniCard(game.boss.equip, '年兽装备', '兽') : '';
    if (bossTrapRow) bossTrapRow.innerHTML = (game.boss.traps || []).map(function (t) { return bossMiniCard(t.id, '年兽盖牌', '兽'); }).join('');
    if (roleRowBoss) roleRowBoss.innerHTML = (game.boss.summons || []).map(bossSummonCard).join('');
    bossDeck.textContent = '牌库 ' + game.boss.drawPile.length + ' · 弃牌 ' + game.boss.discard.length;
    bossDeck.title = '点击查看年兽牌库与弃牌数量（不公开年兽牌组构成）';
    if (bossAct) {
      const acts = game.bossActions || Core.BOSS_ACTIONS;
      const left = Math.max(0, acts - (game.bossActed || 0));
      bossAct.textContent = '行动 剩 ' + left + '/' + acts;
      bossAct.title = '交替行动：年兽本轮行动 ' + acts + ' 次（' + (acts >= 3 ? '第 21 年起每轮 3 次' : '每轮 2 次') + '，每次按意图均分）；打出战斗行动（攻击牌/带伤害的条件牌）后年兽立刻行动一次，宣布「结束回合」后补完剩余行动（其余牌可连出）';
    }

    const active = game.players[game.turn];
    const selCard = selectedHand >= 0 && active ? active.hand[selectedHand] : null;
    const selDef = selCard ? Core.CARDS[selCard.id] : null;
    const allyMode = !!(selDef && selDef.target === 'ally' && aliveCount() > 1);
    const rivalMode = !!(selDef && selDef.target === 'rival');
    const targetMode = allyMode || rivalMode;
    const leader = leaderId();

    // 队伍
    teamList.innerHTML = '';
    teamList.classList.toggle('solo', game.players.length === 1);
    teamList.classList.toggle('duo', game.players.length === 2);
    for (const p of game.players) {
      const isTurn = p.id === game.turn && game.phase === 'playing';
      const canTarget = targetMode && !p.down && (allyMode || p.id !== game.turn);
      const div = document.createElement('div');
      div.className = 'tcard'
        + (isTurn ? ' active' : '')
        + (p.down ? ' down' : '')
        + (p.hp > 0 && p.hp <= p.maxHp * 0.3 ? ' low' : '')
        + (p.id === 1 || p.id === 3 ? ' blue' : '')
        + (canTarget ? ' targetable' : '')
        + (canTarget && p.id === selectedTarget ? ' targetsel' : '');
      div.dataset.p = String(p.id);
      const stateBits = [];
      if (p.energyPenalty) stateBits.push('绊脚 −' + p.energyPenalty);
      if (p.down) stateBits.push('倒地');
      else if (isTurn) stateBits.push('出牌中');
      const equipBit = p.equip ? (p.equip.id === 'sword' ? '🗡' : '🏮') : '';
      const trapBit = p.traps.length ? '🕸' + p.traps.length : '';
      // v23d（苍云 21:55）：护盾/攻加成等数值写在玩家旁边（队伍卡状态行）
      const pChips = [];
      if (p.shield > 0) pChips.push('<span class="stchip st-shield" title="护盾：先挡伤害；挡掉的每点伤害 +1 岁；新一轮开始清空">护盾 ' + p.shield + '</span>');
      if ((p.atkBonus || 0) > 0) pChips.push('<span class="stchip st-atk" title="本回合你的攻击牌 +' + p.atkBonus + ' 伤害">攻 +' + p.atkBonus + '</span>');
      div.innerHTML = `<div class="tname"><span>福娃${p.id === leader ? ' 👑' : ''}</span><span class="tscore" title="岁（v23）：每 5 岁对年兽伤害 +1（最多 +3）；每回合可花 5 岁换 1 力气；对年兽实际伤害/护盾挡伤/治疗各 +1 岁，最后一击 +5；年兽的偷岁/岁鬼/贪吃年会把它偷走">岁 ${p.score}${Core.suiBonus(p) > 0 ? ' · 伤+' + Core.suiBonus(p) : ''}</span></div>`
        + `<div class="thp"><div class="thpbar"><i style="width:${Math.max(0, Math.round((p.hp / p.maxHp) * 100))}%"></i></div><span>${p.hp}/${p.maxHp}</span></div>`
        + `<div class="tstate"><span class="tshield">${pChips.join('')}${equipBit ? '<span class="tequip"> ' + equipBit + '</span>' : ''}${trapBit ? '<span class="ttrap">' + trapBit + '</span>' : ''}</span><span>${stateBits.join(' ')}</span></div>`;
      div.addEventListener('click', () => onTeamClick(p.id));
      teamList.appendChild(div);
    }
    // v23d：玩家侧状态标签（手机横屏队伍卡的 tstate 被隐藏，用这条贴在血条上方；桌面/竖屏由队伍卡 tstate 承担）
    if (playerStatus) {
      const pchips = [];
      for (const pl of game.players) {
        if (pl.shield > 0) pchips.push('<span class="stchip st-shield">护盾 ' + pl.shield + '</span>');
        if ((pl.atkBonus || 0) > 0) pchips.push('<span class="stchip st-atk">攻 +' + pl.atkBonus + '</span>');
      }
      playerStatus.innerHTML = pchips.join('');
      playerStatus.classList.toggle('hidden', pchips.length === 0);
    }

    // v20.2：装备/陷阱/场地都改成迷你卡牌摆进各自区域（苍云 19:02「这些区就是让牌打出后放在上面的」）
    if (equipRow) {
      const ebits = [];
      for (const p of game.players) {
        if (p.equip) {
          const ec = Core.CARDS[p.equip.id];
          const edesc = Core.EQUIP_DESC[p.equip.id] || (ec && ec.desc ? ec.desc.replace(/^装备：/, '') : '');
          ebits.push('<div class="mcard equipcard" data-id="' + p.equip.id + '" title="装备牌：' + (ec && ec.desc ? ec.desc.replace(/"/g, '&quot;') : '') + '">'
            + '<span class="mart">' + (ec && ec.art ? ec.art : '装') + '</span>'
            + '<span class="mname">' + (ec ? ec.name : '装备') + '</span>'
            + '<span class="mdesc">' + edesc + '</span></div>');
        }
      }
      equipRow.innerHTML = ebits.length ? ebits.join('') : '';
    }
    if (trapRow) {
      const tbits = [];
      for (const p of game.players) {
        for (const t of (p.traps || [])) {
          const tc = Core.CARDS[t.id];
          const tdesc = Core.TRAP_DESC[t.id] || (tc && tc.desc ? tc.desc.replace(/^盖牌：/, '') : '');
          tbits.push('<div class="mcard trapcard" data-id="' + t.id + '" title="盖牌：' + tdesc.replace(/"/g, '&quot;') + '">'
            + '<span class="mart">' + (tc && tc.art ? tc.art : '陷') + '</span>'
            + '<span class="mname">' + (tc ? tc.name : '盖牌') + '</span>'
            + '<span class="mdesc">' + tdesc + '</span></div>');
        }
      }
      trapRow.innerHTML = tbits.length ? tbits.join('') : '';
    }
    // 召唤物区（v19.2）：每人召唤物一格
    const roleRowPlayer = $('roleRowPlayer');
    if (roleRowPlayer) {
      const sbits = [];
      for (const p of game.players) {
        for (const sm of (p.summons || [])) {
          const sc = sm.id ? Core.CARDS[sm.id] : null;
          const art = sc && sc.art ? sc.art : String(sm.name || '').slice(0, 1);
          const stats = [];
          if (sm.atk) stats.push('<span class="matk">攻' + sm.atk + '</span>');
          if (sm.shield) stats.push('<span class="mshield">盾' + sm.shield + '</span>');
          sbits.push('<div class="mcard summoncard" data-id="' + sm.id + '" data-cat="召" title="召唤物：每轮开始行动一次，剩 ' + sm.cycles + ' 轮">'
            + '<span class="mart">' + art + '</span>'
            + '<span class="mname">' + sm.name + '</span>'
            + '<span class="mstat">' + stats.join('') + '<span class="mleft">剩' + sm.cycles + '</span></span>'
            + '</div>');
        }
      }
      roleRowPlayer.innerHTML = sbits.join('');
    }

    // 场地栏：有场地时在该区摆一张迷你卡牌（v20.2），没场地留空
    if (game.field) {
      const fc = Core.CARDS[game.field.id];
      const fdesc = Core.FIELD_DESC[game.field.id] || (fc && fc.desc) || '';
      fieldBar.className = 'fieldbar';
      fieldBar.innerHTML = '<div class="mcard fieldcard" data-id="' + game.field.id + '" title="场地牌：' + fdesc.replace(/"/g, '&quot;') + '">'
        + '<span class="mown">场</span>'
        + '<span class="mart">' + (fc && fc.art ? fc.art : '场') + '</span>'
        + '<span class="mname">' + (fc ? fc.name : game.field.id) + '</span>'
        + '<span class="mdesc">' + fdesc + '</span></div>';
    } else {
      fieldBar.className = 'fieldbar none';
      fieldBar.innerHTML = '';
    }

    // 手牌
    if (active) {
      energyTag.textContent = '力气 ' + active.energy;
      pileTag.textContent = '牌库 ' + active.drawPile.length + ' · 弃牌 ' + active.discard.length;
      if (btnSui) {
        const used = active.suiExchangeRound === game.round;
        const canEx = game.phase === 'playing' && !active.passed && !used && active.score >= Core.SUI_ENERGY_COST;
        btnSui.disabled = !canEx;
        btnSui.classList.toggle('disabled', !canEx);
        btnSui.classList.toggle('used', used);
        btnSui.textContent = '🧧 岁 ' + active.score + (used ? ' 已换' : ' 换力 −' + Core.SUI_ENERGY_COST);
        btnSui.title = '当前岁 ' + active.score + '：对年兽伤害 +' + Core.suiBonus(active) + '（每 ' + Core.SUI_DMG_STEP + ' 岁 +1，最多 +' + Core.SUI_DMG_CAP + '）；每回合可花 ' + Core.SUI_ENERGY_COST + ' 岁换 1 点力气（本轮' + (used ? '已换过' : '还没换') + '）';
      }
      if (handCount) handCount.textContent = '手牌 ' + active.hand.length + '/' + Core.HAND_LIMIT + ((active.discardDue || 0) > 0 ? ' · 选一张弃掉' : '');
      if (energyNum) energyNum.textContent = String(Math.max(0, active.energy));
      // 14:35 苍云：「固定十五格只亮三格」——固定渲染 15 格，点亮前 N 格
      if (energyPips) {
        const n = Math.max(0, Math.min(15, active.energy));
        if (energyPips.childElementCount !== 15) {
          energyPips.innerHTML = '';
          for (let i = 0; i < 15; i += 1) energyPips.appendChild(document.createElement('i'));
        }
        const cells = energyPips.children;
        for (let i = 0; i < cells.length; i += 1) cells[i].classList.toggle('on', i < n);
      }
      if (energyOrb) energyOrb.classList.toggle('empty', active.energy <= 0);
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
        const dueDiscard = (active.discardDue || 0) > 0;
        const onceUsed = !!(def.once && active.onceUsed && active.onceUsed[def.id]); // v22：每回合限 1 次
        const disabled = active.energy < def.cost || fullTrap || onceUsed;
        const div = document.createElement('div');
        div.className = 'card' + (idx === selectedHand ? ' selected' : '') + ((disabled && !dueDiscard) ? ' disabled' : '') + (dueDiscard ? ' discardable' : '') + (onceUsed ? ' usedonce' : '');
        div.dataset.idx = String(idx);
        div.dataset.id = c.id;
        div.dataset.cat = def.group || def.cat;
        div.dataset.school = def.school || '';
        // 手牌扇：按位置微微旋转/下沉，hover 或 selected 时抬起（CSS 用 --rot / --dy）
        const off = idx - (active.hand.length - 1) / 2;
        div.style.setProperty('--rot', Math.max(-10, Math.min(10, off * 1.8)).toFixed(2) + 'deg');
        div.style.setProperty('--dy', (Math.abs(off) * Math.abs(off) * 1.1).toFixed(1) + 'px');
        div.title = (Core.isCombatDef(def) ? '战斗行动：打出后年兽立刻行动一次' : '快速行动：不换手，可接着出牌') + (def.once ? '｜每回合限 1 次' + (onceUsed ? '（本回合已用）' : '') : '') + (Core.schoolName(def.school) ? '｜' + Core.schoolName(def.school) + '流派' : '') + (def.link ? '｜联动词：' + Core.linkText(def) : '');
        // 五行（v13）：本轮上一张牌 → 本张的相生/相克提示（顺位相生抽 1＋力气 +1，对位相克 +1 岁）
        const prevS = active.lastSchool || '';
        const elemRel = Core.elemRule(prevS, def.school || '');
        const elemTxt = elemRel === 'sheng'
          ? '｜五行：上一张【' + Core.schoolTag(prevS) + '】生本张【' + Core.schoolTag(def.school) + '】→ 抽 1 张（抽不到则 +1 岁）＋力气 +1'
          : (elemRel === 'ke' ? '｜五行：与上一张【' + Core.schoolTag(prevS) + '】相克 → +1 岁' : '');
        div.title += elemTxt;
        if (elemRel) div.classList.add(elemRel === 'sheng' ? 'elem-sheng' : 'elem-ke');
        // v23c（苍云 21:48）：手牌上不印这张卡的解释文字，改右键（手机长按）看详情
        div.innerHTML = `<div class="cost">${def.cost}</div><div class="cschool">${Core.schoolTag(def.school)}</div><div class="ccat">${def.group || def.cat}${elemRel === 'sheng' ? '·生' : elemRel === 'ke' ? '·克' : ''}</div><div class="art">${def.art}</div><div class="cname">${def.name}</div>${def.once ? '<div class="conce' + (onceUsed ? ' spent' : '') + '">限1</div>' : ''}`;
        div.addEventListener('click', () => { if (consumeCardLongPress()) return; onCardClick(idx); });
        div.addEventListener('contextmenu', (e) => { e.preventDefault(); Sound.init(); showCardDetail(idx, div); });
        bindLongPress(div, () => { Sound.init(); showCardDetail(idx, div); });
        handEl.appendChild(div);
      });
      handEl.dataset.n = String(active.hand.length);
    }
    // v9.2 预选 → 确认打出：提示行 + 「确认打出」按钮
    const hasSel = !!(selDef && active && active.hand[selectedHand]);
    const dueDiscard = !!(active && (active.discardDue || 0) > 0);
    const ready = hasSel && (!targetMode || selectedTarget >= 0) && game.phase === 'playing'
      && !(active && active.discover && active.discover.length) && !dueDiscard;
    if (dueDiscard) {
      // v21：弃牌由玩家自己选——手牌超出上限 / 晦气盖牌触发时点一张手牌弃掉
      targetHint.classList.remove('hidden');
      targetHint.textContent = '手牌 ' + active.hand.length + '/' + Core.HAND_LIMIT + '：点你自己的一张手牌弃掉（选哪张由你定）';
      targetHint.title = '点哪张弃哪张；弃完才能继续出牌或结束回合';
    } else if (!hasSel) targetHint.classList.add('hidden');
    else {
      targetHint.classList.remove('hidden');
      const pv = playPreview(active, selDef);
      if (targetMode) {
        targetHint.textContent = selectedTarget >= 0
          ? '已预选「' + selDef.name + '」→ P' + (selectedTarget + 1) + '：' + pv + '｜点「确认打出」'
          : '已预选「' + selDef.name + '」：' + pv + '｜先点一名' + (rivalMode ? '对手' : '福娃') + '作为目标';
      } else {
        targetHint.textContent = '已预选「' + selDef.name + '」：' + pv + '｜点「确认打出」打出（再点一次卡牌取消）';
      }
      targetHint.title = pv;
    }
    if (btnPlay) {
      btnPlay.disabled = !ready;
      btnPlay.classList.toggle('disabled', !ready);
    }
    btnEnd.classList.toggle('disabled', game.phase !== 'playing');
    renderDiscover(active);
    if (pendingDrawFx > 0) flushDrawFx();
    if (tutorial) renderTutorial();
  }

  // ---------------- 交互 ----------------
  // 防止鼠标点过按钮后，空格/回车再触发原生按钮 click 造成二次切换选中
  function blurFocus() {
    const ae = document.activeElement;
    if (ae && ae.tagName === 'BUTTON' && ae.blur) ae.blur();
  }
  function onCardClick(idx) {
    if (!game || game.phase !== 'playing') return;
    blurFocus();
    const p = game.players[game.turn];
    if (p.discover && p.discover.length) { toast('先在福袋里选一张牌'); return; }
    const card = p.hand[idx];
    if (!card) return;
    // v21：弃牌由玩家自己选——点哪张弃哪张
    if ((p.discardDue || 0) > 0) {
      if (Core.discardHandCard(game, idx)) {
        selectedHand = -1; selectedTarget = -1;
        handleEvents();
        renderGame();
      }
      return;
    }
    const def = Core.CARDS[card.id];
    if (p.energy < def.cost) { toast('力气不够，结束回合会回满力气'); return; }
    if (def.once && p.onceUsed && p.onceUsed[def.id]) { toast('「' + def.name + '」本回合已经用过了（每回合限 1 次）'); return; }
    if (def.trap && p.traps.length >= Core.MAX_TRAPS) { toast('陷阱区最多 2 张，先等它触发'); return; }
    if (def.target === 'rival' && aliveCount() < 2) { toast('没有其他福娃可选了'); return; }
    if (selectedHand === idx) { selectedHand = -1; selectedTarget = -1; renderGame(); return; }
    selectedHand = idx;
    selectedTarget = -1;
    renderGame();
  }
  function onTeamClick(pid) {
    if (!game || game.phase !== 'playing') return;
    if (selectedHand < 0) return;
    blurFocus();
    const p = game.players[game.turn];
    const card = p.hand[selectedHand];
    if (!card) { selectedHand = -1; selectedTarget = -1; renderGame(); return; }
    const def = Core.CARDS[card.id];
    if (def.target !== 'ally' && def.target !== 'rival') return;
    if (def.target === 'rival' && pid === p.id) { toast('不能选自己'); return; }
    if (def.target === 'ally' && game.players[pid] && game.players[pid].down) { toast('他已经倒地了'); return; }
    // v9.2：只预选目标，不直接打出；再点一次目标取消
    selectedTarget = selectedTarget === pid ? -1 : pid;
    renderGame();
  }
  // v9.2：点「确认打出」——只有预选了牌（有目标的还要选好目标）才真正出牌
  // ---------------- 撤销（P8 退路）----------------
  function snapForUndo(label) {
    if (!game) { undoSnap = null; return; }
    try { undoSnap = { g: structuredClone(game), label: label }; } catch (e) { undoSnap = null; }
  }
  function offerUndo() {
    if (!undoSnap || !undoEl) return;
    undoEl.textContent = '已' + undoSnap.label + ' · 撤销';
    undoEl.classList.add('show');
    clearTimeout(undoToastTimer);
    undoToastTimer = setTimeout(() => { undoEl.classList.remove('show'); undoSnap = null; }, 6000);
  }
  function doUndo() {
    if (!undoSnap) return;
    game = undoSnap.g;
    undoSnap = null;
    clearTimeout(undoToastTimer);
    if (undoEl) undoEl.classList.remove('show');
    selectedHand = -1; selectedTarget = -1;
    renderGame();
    toast('已撤销，回到上一步');
  }
  if (undoEl) {
    undoEl.addEventListener('click', doUndo);
    undoEl.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); doUndo(); } });
  }

  function onSuiExchange() {
    if (!game || game.phase !== 'playing') return;
    const p = game.players[game.turn];
    if (p.suiExchangeRound === game.round) { toast('本轮已经换过了（每回合限 1 次）'); return; }
    if (p.score < Core.SUI_ENERGY_COST) { toast('岁不够：要 ' + Core.SUI_ENERGY_COST + ' 岁（现在 ' + p.score + '）'); return; }
    Sound.init();
    snapForUndo('换力气');
    if (Core.suiExchange(game)) { handleEvents(); renderGame(); offerUndo(); }
    else { undoSnap = null; }
  }
  function onConfirmPlay() {
    if (!game || game.phase !== 'playing') return;
    blurFocus();
    const p = game.players[game.turn];
    if (p.discover && p.discover.length) { toast('先在福袋里选一张牌'); return; }
    if ((p.discardDue || 0) > 0) { toast('手牌超上限：先点一张手牌弃掉（自己选）'); return; }
    if (selectedHand < 0) { toast('先点一张手牌，再点「确认打出」'); return; }
    const card = p.hand[selectedHand];
    if (!card) { selectedHand = -1; selectedTarget = -1; renderGame(); return; }
    const def = Core.CARDS[card.id];
    if (p.energy < def.cost) { toast('力气不够，结束回合会回满力气'); return; }
    if (def.once && p.onceUsed && p.onceUsed[def.id]) { toast('「' + def.name + '」本回合已经用过了（每回合限 1 次）'); return; }
    if (def.trap && p.traps.length >= Core.MAX_TRAPS) { toast('陷阱区最多 2 张，先等它触发'); return; }
    const needTarget = (def.target === 'ally' && aliveCount() > 1) || def.target === 'rival';
    if (needTarget && selectedTarget < 0) {
      toast(def.target === 'rival' ? '先点一名对手作为目标' : '先点一名福娃作为目标');
      return;
    }
    playNow(selectedHand, needTarget ? selectedTarget : p.id);
  }
  function playNow(handIdx, targetIdx) {
    if (!game || game.phase !== 'playing') return;
    Sound.init();
    snapForUndo('打出');
    const ok = Core.playCard(game, handIdx, targetIdx);
    selectedHand = -1;
    selectedTarget = -1;
    if (ok) { handleEvents(); offerUndo(); } else { undoSnap = null; }
    renderGame();
  }
  function endBtnLabel(text) { if (btnEnd) btnEnd.textContent = text; }
  function onEndTurn() {
    if (!game || game.phase !== 'playing') return;
    const cur = game.players[game.turn];
    if (cur && cur.discover && cur.discover.length) { toast('先在福袋里选一张牌'); return; }
    if (cur && (cur.discardDue || 0) > 0) { toast('手牌超上限：先点一张手牌弃掉（自己选）'); return; }
    // 二次确认（可在 ⚙ 设置里关掉）：第一次点只改字样，2.6 秒内再点才真的结束
    if (settings.confirmEnd && !endArmTimer) {
      endBtnLabel('再点一次确认');
      toast('再点一次「再点一次确认」才结束回合', 1800);
      endArmTimer = setTimeout(() => { endArmTimer = 0; endBtnLabel('结束回合'); }, 2600);
      return;
    }
    clearTimeout(endArmTimer); endArmTimer = 0; endBtnLabel('结束回合');
    Sound.init();
    selectedHand = -1;
    selectedTarget = -1;
    snapForUndo('结束回合');
    Core.endTurn(game);
    handleEvents();
    renderGame();
    offerUndo();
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
      if (e.type === 'shield') tutFlags.shield += 1;
      else if (e.type === 'endTurn') tutFlags.ends += 1;
      else if (e.type === 'discoverPick') tutFlags.discoverPick += 1;
      switch (e.type) {
        case 'play': {
          const tn = e.target === 'all' ? ' → 全体'
            : (e.target === 'boss' || e.target === e.player || typeof e.target !== 'number') ? '' : ' → 目标';
          addLog('你打出「' + e.name + '」' + tn);
          Sound.card();
          break;
        }
        case 'mulligan':
          addLog('起手换牌：换掉 ' + e.swapped + ' 张、补 ' + e.drawn + ' 张');
          break;
        case 'bossAnnounce': {
          const txt = '年兽的重击公开了：' + intentLabel({ type: e.intent, value: e.value, target: e.target });
          addLog(txt);
          toast(txt, 2200);
          Sound.stinger(1);
          break;
        }
        case 'bossPhase': {
          addLog('年兽狂暴！清场（' + (e.cleared || []).length + ' 项）→ 意图换成狂暴池，每次攻击 +1');
          toast('年兽狂暴！清掉场上年兽牌，攻击 +1', 2400);
          Sound.stinger(2);
          break;
        }
        case 'rageBonus':
          addLog('狂暴：这次攻击 +1 → ' + e.total);
          break;
        case 'guardStreak':
          addLog('守岁 ' + e.n + '/' + e.need + '：本轮灯火未损');
          break;
        case 'guardWin':
          addLog('守岁成功！连续 ' + e.rounds + ' 轮灯火未损');
          toast('守岁成功！连续 ' + e.rounds + ' 轮灯火未损', 2400);
          Sound.stinger(2);
          break;
        case 'link':
          addLog('你的「' + e.name + '」触发' + (e.schoolName || '') + '联动词！');
          fxOnTeam(e.player, '联·' + (e.schoolName || ''), 'score');
          Sound.card();
          break;
        case 'elem': {
          // 五行（v13）：相生 → 抽 1（满手改 +1 岁）＋力气 +1；相克 → +1 岁
          const fromT = Core.schoolTag(e.from), toT = Core.schoolTag(e.to);
          if (e.rel === 'sheng') {
            addLog('五行相生 ' + fromT + '生' + toT + '：' + (e.drew > 0 ? '抽 ' + e.drew + ' 张' : '+1 岁（手牌已满）') + '、力气 +1');
            fxOnTeam(e.player, '相生 ' + fromT + '→' + toT + (e.drew > 0 ? ' 抽 1' : ' +1岁') + ' +1力', 'score');
          } else {
            addLog('五行相克 ' + fromT + '×' + toT + '：+1 岁');
            fxOnTeam(e.player, '相克 ' + fromT + '×' + toT + ' +1岁', 'score');
          }
          break;
        }
        case 'bossDamage': {
          addLog('年兽 −' + e.amount + ' 凶气（剩 ' + e.hp + '/' + e.maxHp + '）' + (e.sui > 0 ? '（岁加成 +' + e.sui + '）' : ''));
          const srcDef = Core.CARDS[e.src];
          const srcName = srcDef ? srcDef.name : (e.src === 'sec_charge' ? '截胡炮' : (e.src === 'trap_fire' ? '爆竹陷' : ''));
          Fx.impact(bossZone, { text: '−' + e.amount + (srcName ? ' ' + srcName : ''), cls: e.amount >= 6 ? 'hurt big' : 'hurt', flash: 'white', big: e.amount >= 6, amount: e.amount });
          Sound.bossHit(e.amount);
          break;
        }
        case 'armor':
          addLog('铁甲：这一下只受 ' + e.cap + ' 点（原本 ' + e.want + '）');
          break;
        case 'lastHit':
          addLog('最后一击！+' + e.bonus + ' 岁');
          fxOnTeam(e.player, '最后一击 +' + e.bonus + ' 岁', 'score');
          break;
        case 'suiEnergy':
          addLog('岁换力气：−' + e.cost + ' 岁，+' + e.gain + ' 力气（剩岁 ' + e.score + '，力气 ' + e.energy + '）');
          fxOnTeam(e.player, '−' + e.cost + '岁 +' + e.gain + '力', 'score');
          Sound.card();
          break;
        case 'shield':
          addLog('你获得 ' + e.amount + ' 护盾');
          fxOnTeam(e.player, '+' + e.amount + ' 盾', 'shield');
          Sound.shield();
          break;
        case 'heal':
          if (e.amount > 0) {
            addLog('你回复 ' + e.amount + ' 灯火' + (e.by >= 0 ? '（+' + e.amount + ' 岁）' : ''));
            fxOnTeam(e.player, '+' + e.amount, 'heal');
            Sound.heal();
          }
          break;
        case 'energy':
          addLog('力气 → ' + e.energy);
          break;
        case 'cond': {
          const cd = Core.CARDS[e.id];
          addLog('「' + (cd ? cd.name : e.id) + '」条件' + (e.pass ? '成立' : '不成'));
          fxOnTeam(e.player, e.pass ? '条件成立' : '条件不成', e.pass ? 'score' : 'hurt');
          break;
        }
        case 'field': {
          const fc = Core.CARDS[e.id];
          const old = e.replaced ? (Core.CARDS[e.replaced] ? '「' + Core.CARDS[e.replaced].name + '」' : '') : '';
          addLog('你摆下场地「' + (fc ? fc.name : e.id) + '」' + (e.replaced ? '（替换' + old + '）' : ''));
          break;
        }
        case 'equip': {
          const ec = Core.CARDS[e.id];
          addLog(e.by === e.player
            ? '你装备「' + (ec ? ec.name : e.id) + '」'
            : '给队友装备「' + (ec ? ec.name : e.id) + '」');
          Sound.shield();
          break;
        }
        case 'buff':
          addLog('本回合攻击牌 +' + e.atk + ' 伤害');
          break;
        case 'trapSet': {
          const tc = Core.CARDS[e.trap];
          addLog('你' + (tc && tc.cat === '秘' ? '悄悄盖下一张盖牌（盖着）' : '悄悄埋下一张陷阱（盖着）'));
          break;
        }
        case 'trapTrigger':
          if (e.trap === 'trap_fire') addLog('你的陷阱反击：年兽 −' + e.value + ' 凶气');
          else if (e.trap === 'trap_snare') addLog('你的陷阱生效：这次伤害 −' + e.value);
          else if (e.trap === 'trap_sub') addLog('你的替身符生效：改回 ' + e.hp + ' 灯火');
          else if (e.trap === 'trap_city') addLog('你的空城计生效：对手拆台无效，+' + e.bonus + ' 岁');
          else if (e.trap === 'sec_ward') addLog('你的守岁符生效：这次伤害 ' + e.before + '→' + e.after);
          else if (e.trap === 'sec_charge') addLog('你的截胡炮开火：年兽 −' + e.value + ' 凶气');
          else if (e.trap === 'sec_quiet') addLog('你的静音符生效：这次群攻被挡下');
          fxOnTeam(e.player, (e.trap && String(e.trap).indexOf('sec_') === 0) ? '盖牌！' : '陷阱！', 'shield');
          Sound.steal();
          break;
        case 'counter':
          addLog('你的「' + e.name + '」反制：拆台无效');
          fxOnTeam(e.player, '反制！', 'shield');
          Sound.steal();
          break;
        case 'counterSteal':
          if (e.amount > 0) addLog('回敬：反偷 ' + e.amount + ' 岁');
          break;
        case 'discover':
          addLog('你打开福袋：三选一');
          break;
        case 'discoverPick':
          addLog('你从福袋选了「' + e.name + '」');
          break;
        case 'trip':
          addLog('绊脚（下回合力气 −1）');
          fxOnTeam(e.to, '绊脚 −1', 'hurt');
          Sound.steal();
          break;
        case 'steal':
          addLog('偷走 ' + e.amount + ' 岁');
          fxOnTeam(e.to, '−' + e.amount + ' 岁', 'hurt');
          fxOnTeam(e.from, '+' + e.amount + ' 岁', 'score');
          Sound.steal();
          break;
        case 'divert':
          addLog('引祸：年兽' + (e.sub ? '副头' : '') + '改打目标！');
          break;
        case 'glutton':
          addLog('贪吃年兽偷走你 ' + e.stole + ' 岁' + (e.healed > 0 ? '，回复 ' + e.healed + ' 凶气' : ''));
          fxOnTeam(e.player, '−' + e.stole + ' 岁', 'hurt');
          if (e.healed > 0) fxOn(bossZone, '+' + e.healed, 'heal');
          Sound.steal();
          break;
        case 'bossSnatch':
          // 年兽「偷岁」（v13）：偷走目标岁数（不伤灯火、护盾不参与）
          addLog('年兽 → 你' + (e.amount > 0 ? ' −' + e.amount + ' 岁' : '（没偷到岁）'));
          if (e.amount > 0) fxOnTeam(e.player, '−' + e.amount + ' 岁', 'hurt');
          Sound.steal();
          break;
        case 'reveal':
          addLog('翻开真意图：' + intentLabel({ type: e.intent, value: e.value, target: e.target }));
          break;
        case 'playerDamage': {
          const blk = e.blocked ? '（盾挡 ' + e.blocked + '，+' + e.blocked + ' 岁）' : '';
          const pier = e.src === 'pierce' ? '（无视护盾）' : '';
          addLog('年兽 → 你' + (e.amount > 0 ? ' −' + e.amount + ' 灯火' : '') + blk + pier);
          const hitCard = document.querySelector('.tcard[data-p="' + e.player + '"]');
          if (hitCard && (e.amount > 0 || e.blocked > 0)) {
            Fx.impact(hitCard, {
              text: (e.blocked > 0 || e.amount <= 0) ? null : '−' + e.amount,
              cls: e.amount >= 6 ? 'hurt big' : 'hurt',
              flash: e.blocked > 0 ? null : 'hurt',
              slash: e.amount > 0 && e.blocked <= 0,
              amount: e.amount
            });
          }
          if (e.blocked > 0) { fxOnTeam(e.player, '挡下 ' + e.blocked + ' 岁', 'shield'); Sound.shield(); }
          else if (e.amount > 0) Sound.hit();
          break;
        }
        case 'down':
          addLog('你倒下了');
          toast('你倒下了！');
          break;
        case 'turnStart':
          addLog('第 ' + e.round + ' 轮 · 轮到你');
          Sound.turn();
          break;
        case 'bossTurn': {
          const actStr = (e.act && e.acts) ? '（' + e.act + '/' + e.acts + '）' : '';
          const bd = Core.BOSS_CARDS[e.intent] || { name: Core.INTENT_NAMES[e.intent] || e.intent, kind: 'attack' };
          const kindWord = bd.kind === 'attack' ? '攻击' : (bd.kind === 'shield' ? '护盾' : (bd.kind === 'charge' ? '强化' : (bd.name || '牌')));
          if (e.sub) addLog('年兽副头' + actStr + '：' + kindWord + (bd.kind === 'attack' ? '（半效 ' + e.value + ' 点）' : ''));
          else addLog('年兽出手' + actStr + '：' + kindWord);
          break;
        }
        case 'bossShield':
          addLog('年兽 +' + e.amount + ' 护盾（共 ' + e.shield + '）' + (e.src === 'drum' ? ' · 召唤物' : ''));
          Fx.impact(bossZone, { text: '+' + e.amount + ' 盾', cls: 'shield', amount: 0 });
          break;
        case 'bossShieldHit':
          addLog('年兽护盾挡下 ' + e.absorbed + '（还剩 ' + e.shield + '）');
          break;
        case 'bossMitigate':
          addLog('年兽减伤 ' + e.cut + '：' + e.before + ' → ' + e.after + (e.field ? ' · 场地' : '') + (e.equip ? ' · 装备' : ''));
          break;
        case 'bossCharge':
          addLog('年兽强化：下次出手 +' + e.value + '（累计 +' + e.bonus + '）');
          break;
        case 'bossChargeUse':
          addLog('强化释放：这击 +' + e.bonus + ' 伤（共 ' + e.value + '）');
          break;
        case 'bossField': {
          const fd = Core.BOSS_CARDS[e.id] || {};
          addLog('年兽摆下一张场地牌' + (e.replaced ? '（替换旧场地）' : ''));
          break;
        }
        case 'bossEquip': {
          const ed = Core.BOSS_CARDS[e.id] || {};
          addLog('年兽装备一件装备牌' + (e.replaced ? '（替换旧装备）' : ''));
          break;
        }
        case 'bossTrap': {
          const td = Core.BOSS_CARDS[e.id] || {};
          addLog('年兽盖下一张阴影牌（' + e.count + '/' + Core.MAX_BOSS_TRAPS + '）');
          break;
        }
        case 'bossTrapFull':
          addLog('年兽阴影牌区已满，一张盖牌没盖上');
          break;
        case 'bossTrapTrigger': {
          if (e.id === 'trapbite') addLog('年兽盖牌反击 → 你 ' + e.value + ' 伤');
          else addLog('年兽盖牌 → 你自己选 1 张手牌弃掉');
          break;
        }
        case 'bossSummon': {
          const sd = Core.BOSS_CARDS[e.id] || {};
          addLog('年兽召唤一个召唤物（' + e.count + '/' + Core.MAX_BOSS_SUMMONS + '）');
          break;
        }
        case 'bossSummonFull':
          addLog('年兽召唤物区已满，一个召唤物没召出来');
          break;
        case 'bossSummonAct':
          addLog('年兽的召唤物行动（剩 ' + e.left + ' 轮）');
          break;
        case 'bossSummonExpire':
          addLog('年兽的一个召唤物消散');
          break;
        case 'bossHeal':
          addLog('场地：年兽回复 ' + e.amount + ' 凶气（' + e.hp + '/' + e.maxHp + '）');
          break;
        case 'discardDue':
          addLog('你' + (e.reason === 'discover' ? '手牌已满：新牌已进手牌，请点一张手牌弃掉（自己选）' : '被盖牌：请点一张手牌弃掉（自己选）'));
          toast('点一张手牌弃掉（自己选）');
          break;
        case 'discard':
          addLog('你弃掉「' + e.name + '」（自己选的）');
          Sound.card();
          break;
        case 'bossReshuffle':
          addLog('年兽牌库抽空，把弃牌洗回牌库');
          break;
        case 'draw':
          pendingDrawFx += e.n;
          Sound.draw();
          break;
        case 'drawSkipped':
          if (e.reason === 'full') {
            addLog('你手牌已满（' + Core.HAND_LIMIT + ' 张），没抽到牌');
            toast('手牌已满，没抽到牌');
          } else {
            addLog('你牌库和弃牌都空了，没抽到牌');
            toast('牌库和弃牌都空了，没抽到牌');
          }
          break;
        case 'playerReshuffle':
          addLog('你牌库抽空，弃牌洗回牌库');
          toast('牌库抽空，弃牌洗回牌库');
          break;
        case 'win':
          addLog(e.reason === 'shousui' ? '守岁成功，年兽被赶跑了！' : '年兽被吓跑了！');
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
    const scoreStr = order.map(x => (win && x.id === rec.winnerId ? '👑 ' : '') + `<b>${x.score}</b>`).join(' · ');

    if (win) {
      const byGuard = game.winBy === 'shousui';
      endEmoji.textContent = byGuard ? '🧧' : '🎉';
      endTitle.textContent = byGuard ? '守岁成功！' : '年兽被吓跑啦！';
      endSub.textContent = `第 ${game.level} 年 · ${Core.formFor(game.level).name} · ` + (byGuard ? `连续 ${Core.GUARD_WIN_ROUNDS} 轮灯火未损，守岁成功` : '守岁成功')
        + (game.boss.phase2 ? ' · 年兽狂暴过' : '');
    } else if (endReason === 'deadline') {
      endEmoji.textContent = '🌑';
      endTitle.textContent = '年兽进村了……';
      endSub.textContent = `第 ${game.level} 年 · ${Core.formFor(game.level).name} · 倒计时到了，凶气还剩 ${game.boss.hp}`;
    } else {
      endEmoji.textContent = '🫥';
      endTitle.textContent = '灯火全灭……';
      endSub.textContent = `第 ${game.level} 年 · ${Core.formFor(game.level).name} · 守岁失败`;
    }
    endStars.innerHTML = win
      ? `<span class="star-on">${'★'.repeat(rec.stars)}</span><span class="star-off">${'★'.repeat(3 - rec.stars)}</span>`
      : '';
    const s = game.stats;
    const hpStr = game.players.map((p) => `<b>${p.hp}</b>/${p.maxHp}`).join(' · ');
    endStats.innerHTML = `打了 <b>${s.cardsPlayed}</b> 张牌 · 打掉 <b>${s.damageDealt}</b> 凶气 · 挡了 <b>${s.blocked}</b><br>`
      + `岁数：${scoreStr}<br>灯火：${hpStr}<br>共 ${game.round} 轮` + (crown ? '' : '');
    endAch.textContent = rec.newly && rec.newly.length
      ? '🏆 新成就：' + rec.newly.map(id => { const a = Ach.get(id); return a ? a.name : id; }).join('、')
      : '';
    btnNext.textContent = win ? `再守一年（第 ${Math.min(Core.MAX_LEVEL, game.level + 1)} 年）` : '再来一次';
    endScreen.classList.remove('hidden');
  }

  // ---------------- 手机横屏（v24.2：手机打开页面起就横屏；进对局锁方向，锁不了就整页旋转兜底） ----------------
  function isPhoneDevice() {
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  }
  function applyForceLandscape(force, w, h, ox, oy) {
    // v24.1：旋转兜底时直接用内联 px 尺寸（实测无头手机模拟里 #app 的 CSS width/height/transform 被别的规则压住，内联最稳）
    // v24.2：改按 visualViewport（可见区，已扣掉 iOS 地址栏/底部工具栏）定尺寸，避免旋转后左右被浏览器条遮住
    // v24.4：尺寸/偏移由 updatePhoneOrientation 先读好传进来（写样式之前读，避免强制回流）
    const app = document.getElementById('app');
    if (!app) return;
    if (force) {
      app.style.width = h + 'px';
      app.style.height = w + 'px';
      app.style.maxWidth = 'none';
      app.style.maxHeight = 'none';
      app.style.position = 'fixed';
      app.style.left = ox + 'px';
      app.style.top = oy + 'px';
      app.style.margin = '0';
      app.style.gap = '6px';
      app.style.padding = '6px 6px 4px';
      app.style.transform = 'translateX(' + w + 'px) rotate(90deg)';
      app.style.transformOrigin = 'top left';
    } else {
      app.style.width = ''; app.style.height = ''; app.style.maxWidth = ''; app.style.maxHeight = '';
      app.style.position = ''; app.style.left = ''; app.style.top = ''; app.style.margin = '';
      app.style.gap = ''; app.style.padding = '';
      app.style.transform = ''; app.style.transformOrigin = '';
    }
  }
  let lastOrientSig = '';
  let orientRaf = 0;
  function updatePhoneOrientation() {
    // v24.4：先读后写。原实现先 toggle body 类、再在 applyForceLandscape 里读 window.innerWidth/visualViewport，
    // 会把刚改的类强制整页 style+layout（4x CPU 节流下实测 120ms 卡顿）；并把「尺寸没变」的情况直接跳过。
    const vv = window.visualViewport;
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = Math.round((vv && vv.width) || vw);
    const h = Math.round((vv && vv.height) || vh);
    const ox = Math.round((vv && vv.offsetLeft) || 0);
    const oy = Math.round((vv && vv.offsetTop) || 0);
    const inBattle = document.body.classList.contains('in-battle');
    const phone = isPhoneDevice();
    const landscape = vw > vh;
    // v24.2（苍云 23:16「适配没做好」）：手机不再只在战斗里横屏——首页/卡组/成就/对局都按横屏走（打开页面就横屏）；
    // 横不了（iOS 锁不了方向 / 还竖着拿）就 force-landscape 把整页顺时针转 90°，整屏都是横屏界面。
    const wantPhone = phone ? true : (inBattle && landscape && vw <= 760);
    const force = phone ? !landscape : false;
    const sig = [w, h, ox, oy, wantPhone ? 1 : 0, force ? 1 : 0].join('|');
    if (sig === lastOrientSig) return;
    lastOrientSig = sig;
    document.body.classList.toggle('phone-landscape', wantPhone);
    document.body.classList.toggle('force-landscape', force);
    applyForceLandscape(force, w, h, ox, oy);
  }
  function schedulePhoneOrientation() {
    if (orientRaf) return;
    orientRaf = requestAnimationFrame(function () { orientRaf = 0; updatePhoneOrientation(); });
  }
  function enterPhoneLandscape() {
    document.body.classList.add('in-battle');
    updatePhoneOrientation();
    if (!isPhoneDevice()) return;
    try {
      const de = document.documentElement;
      const req = (!document.fullscreenElement && de.requestFullscreen) ? de.requestFullscreen({ navigationUI: 'hide' }) : null;
      if (!req) return; // 没有全屏 API（如 iPhone Safari）：上面的 updatePhoneOrientation 已经算好竖握旋转兜底，不再补一次
      Promise.resolve(req).then(function () {
        if (screen.orientation && screen.orientation.lock) return screen.orientation.lock('landscape');
      }).catch(function () {}).then(function () { setTimeout(updatePhoneOrientation, 250); });
    } catch (e) { /* 不支持横屏 API 时由 force-landscape 的旋转兜底 */ }
  }
  function leavePhoneLandscape() {
    document.body.classList.remove('in-battle');
    if (!isPhoneDevice()) {
      updatePhoneOrientation();
      return;
    }
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {}); } catch (e) {}
    updatePhoneOrientation(); // 手机回首页也保持横屏
    setTimeout(updatePhoneOrientation, 250); // 退出全屏后视口尺寸变化再校一次
  }
  window.addEventListener('resize', schedulePhoneOrientation);
  window.addEventListener('orientationchange', function () { setTimeout(updatePhoneOrientation, 120); });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', schedulePhoneOrientation);

  // ---------------- v22：起手换牌 / 教程 / 动效偏好 ----------------
  function applyFxPrefs() {
    if (Fx && Fx.setSpeed) Fx.setSpeed(settings.speed2 ? 2 : 1);
    if (Fx && Fx.setReducedMotion) Fx.setReducedMotion(!!settings.reduceMotion);
    document.documentElement.classList.toggle('reduce-motion', !!settings.reduceMotion);
  }
  function mulliganHtml() {
    if (!game) return '';
    const p = game.players[0];
    let html = '';
    p.hand.forEach((c, i) => {
      const def = Core.CARDS[c.id];
      if (!def) return;
      html += '<button type="button" class="mchoice card' + (mulliganSel[i] ? ' msel' : '') + '" data-idx="' + i + '" data-id="' + c.id + '" data-cat="' + (def.group || def.cat) + '">'
        + '<div class="cost">' + def.cost + '</div><div class="cschool">' + Core.schoolTag(def.school) + '</div><div class="ccat">' + (def.group || def.cat) + '</div>'
        + '<div class="art">' + def.art + '</div><div class="cname">' + def.name + '</div><div class="cdesc">' + def.desc + '</div>'
        + (def.once ? '<div class="conce">限1</div>' : '') + '</button>';
    });
    return html;
  }
  function renderMulligan() {
    if (!mulliganCards) return;
    mulliganCards.innerHTML = mulliganHtml();
    Array.prototype.forEach.call(mulliganCards.querySelectorAll('.mchoice'), (btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.idx);
        if (mulliganSel[i]) delete mulliganSel[i]; else mulliganSel[i] = true;
        Sound.select();
        renderMulligan();
      });
    });
  }
  function openMulligan() { if (!mulliganScreen || !game) return; mulliganSel = {}; renderMulligan(); mulliganScreen.classList.remove('hidden'); }
  function closeMulligan() { if (mulliganScreen) mulliganScreen.classList.add('hidden'); if (mulliganCards) mulliganCards.innerHTML = ''; }
  function confirmMulligan() {
    if (!game) return;
    const idxs = Object.keys(mulliganSel).map(Number).sort((a, b) => a - b);
    Core.mulligan(game, idxs);
    closeMulligan();
    handleEvents();
    renderGame();
  }
  function skipMulligan() {
    if (!game) return;
    Core.skipMulligan(game);
    closeMulligan();
    handleEvents();
    renderGame();
  }
  function renderTutorial() {
    if (!tutorialBar) return;
    if (!tutorial || !game) { tutorialBar.classList.add('hidden'); return; }
    const st = TUT_STEPS[tutorial.step];
    tutorialBar.classList.remove('hidden');
    tutorialStep.textContent = '教程 ' + st.name;
    tutorialText.textContent = st.text;
    const nextBtn = $('btnTutorialNext');
    const ok = game.phase === 'playing' && !!(st.done && st.done());
    if (nextBtn) { nextBtn.disabled = !ok; nextBtn.textContent = tutorial.step >= TUT_STEPS.length - 1 ? '完成教程' : '继续'; }
  }
  function startTutorial() {
    tutorial = { step: 0 };
    tutBase = { shield: 0, ends: 0, discoverPick: 0 };
    tutFlags.shield = 0; tutFlags.ends = 0; tutFlags.discoverPick = 0;
    startGame(1, 1, true);
    const p = game.players[0];
    p.hand = [{ id: 'firecracker', uid: 850001 }, { id: 'fu', uid: 850002 }];
    Core.forceIntent(game, 'charge');
    renderGame();
    renderTutorial();
  }
  function onTutorialNext() {
    if (!tutorial || !game) return;
    const st = TUT_STEPS[tutorial.step];
    if (!(st.done && st.done())) return;
    if (tutorial.step >= TUT_STEPS.length - 1) { finishTutorial(); return; }
    tutorial.step += 1;
    tutBase = { shield: tutFlags.shield, ends: tutFlags.ends, discoverPick: tutFlags.discoverPick };
    const p = game.players[0];
    if (tutorial.step === 1) {
      p.hand = [{ id: 'lantern', uid: 860001 }];
      if (p.energy < 2) p.energy = 2;
      Core.forceIntent(game, 'swipe', 0);
    } else if (tutorial.step === 2) {
      p.hand.push({ id: 'luckybag', uid: 860002 });
      if (p.energy < 1) p.energy = 1;
    }
    renderGame();
    renderTutorial();
  }
  function finishTutorial() {
    tutorial = null;
    if (tutorialBar) tutorialBar.classList.add('hidden');
    try { localStorage.setItem(TUT_KEY, '1'); } catch (e) {}
    toast('教程完成！可以继续打，或回首页开新一局', 2400);
  }
  function exitTutorial() { tutorial = null; if (tutorialBar) tutorialBar.classList.add('hidden'); location.reload(); }

  function startGame(lv, pc, tut) {
    Sound.init();
    enterPhoneLandscape();
    playerCount = 1; // v20.0：只打年兽，固定 1 个玩家（不认外部传入的人数）
    const level = Math.max(1, Math.min(Core.MAX_LEVEL, Math.floor(lv || selectedLevel || 1)));
    selectedLevel = level;
    if (endTimer) { clearTimeout(endTimer); endTimer = 0; }
    pendingEnd = null; resultRecorded = false; selectedHand = -1; selectedTarget = -1; endReason = '';
    pendingDrawFx = 0; finishDrawFx();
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
    addLog('第 ' + level + ' 年 · ' + fm.name + ' · 守岁 · 年兽来了！');
    if (fm.id !== 'plain') toast(fm.name + '：' + fm.desc, 2600);
    startScreen.classList.add('hidden');
    achScreen.classList.add('hidden');
    endScreen.classList.add('hidden');
    discoverScreen.classList.add('hidden');
    if (bossDeckScreen) bossDeckScreen.classList.add('hidden');
    if (myDeckScreen) myDeckScreen.classList.add('hidden');
    if (elemScreen) elemScreen.classList.add('hidden');
    if (mulliganScreen) mulliganScreen.classList.add('hidden');
    renderGame();
    if (tutorial) renderTutorial();
    else if (!AUTO_MODE) openMulligan(); // 正式游玩：开局先换牌（?noconfirm=1 自动化跳过）
  }

  // ---------------- 调试钩子（E2E 用，不影响玩法） ----------------
  window.__niancard = {
    get game() { return game; },
    state() {
      let overlay = 'none';
      if (!startScreen.classList.contains('hidden')) overlay = 'start';
      else if (!endScreen.classList.contains('hidden')) overlay = 'end';
      else if (!deckScreen.classList.contains('hidden')) overlay = 'deck';
      else if (!achScreen.classList.contains('hidden')) overlay = 'ach';
      else if (!discoverScreen.classList.contains('hidden')) overlay = 'discover';
      else if (mulliganScreen && !mulliganScreen.classList.contains('hidden')) overlay = 'mulligan';
      else if (bossDeckScreen && !bossDeckScreen.classList.contains('hidden')) overlay = 'bossdeck';
      else if (myDeckScreen && !myDeckScreen.classList.contains('hidden')) overlay = 'mydeck';
      else if (elemScreen && !elemScreen.classList.contains('hidden')) overlay = 'elem';
      if (!game) return { phase: null, level: selectedLevel, playerCount: playerCount, turn: 0, round: 0, deadline: 0, players: [], boss: null, stats: {}, field: null, overlay: overlay, selected: -1, selectedTarget: -1, form: null };
      return {
        phase: game.phase, level: game.level, turn: game.turn, round: game.round, deadline: game.deadline, playerCount: game.playerCount,
        form: game.form || 'plain', formName: Core.formFor(game.level).name, formDesc: Core.formFor(game.level).desc,
        field: game.field ? Object.assign({}, game.field) : null,
        deck: { custom: gameDeckCustom, ids: gameDeckIds.slice() },
        players: game.players.map(p => ({
          hp: p.hp, maxHp: p.maxHp, shield: p.shield, energy: p.energy, energyPenalty: p.energyPenalty, down: p.down, score: p.score,
          suiBonus: Core.suiBonus(p), suiExchanged: p.suiExchangeRound === game.round,
          hand: p.hand.map(c => c.id), draw: p.drawPile.length, discard: p.discard.length,
          equip: p.equip ? p.equip.id : null, traps: p.traps.map(t => t.id), atkBonus: p.atkBonus,
          discardDue: p.discardDue || 0,
          summons: (p.summons || []).map(sm => ({ id: sm.id, atk: sm.atk, shield: sm.shield, cycles: sm.cycles })),
          discover: p.discover ? p.discover.slice() : null,
          schoolUsed: p.schoolUsed ? Object.assign({}, p.schoolUsed) : {},
          passed: !!p.passed,
        })),
        boss: {
          hp: game.boss.hp, maxHp: game.boss.maxHp, intent: Object.assign({}, game.boss.intent),
          candidates: game.boss.candidates.map((c, i) => Object.assign({}, c, { real: i === game.boss.realIndex })),
          realIndex: game.boss.realIndex, revealed: game.boss.revealed, bothReal: !!game.boss.bothReal,
          deck: game.boss.drawPile.length, discard: game.boss.discard.length, drawn: (game.boss.drawn || []).length,
          acted: game.bossActed || 0, actions: game.bossActions || Core.BOSS_ACTIONS,
          phase2: !!game.boss.phase2, autoReveal: game.boss.autoReveal || '',
          guardStreak: game.guardStreak || 0, winBy: game.winBy || '',
          mulliganDone: !!game.mulliganDone, tutorial: tutorial ? tutorial.step : -1,
          shield: game.boss.shield || 0, field: game.boss.field || '', equip: game.boss.equip || '',
          traps: (game.boss.traps || []).map(t => ({ id: t.id, value: t.value })),
          summons: (game.boss.summons || []).map(sm => ({ id: sm.id, name: sm.name, atk: sm.atk, shield: sm.shield, cycles: sm.cycles })),
          chargeBonus: game.boss.chargeBonus || 0,
        },
        stats: Object.assign({}, game.stats),
        selected: selectedHand,
        selectedTarget: selectedTarget,
        overlay: overlay,
      };
    },
    start(lv, pc) { startGame(lv || 1, pc || playerCount); },
    mulliganSkip() { skipMulligan(); },
    mulliganOk(idxs) {
      if (!game) return;
      Core.mulligan(game, (idxs || []).map(Number).sort((a, b) => a - b));
      closeMulligan();
      handleEvents();
      renderGame();
    },
    startTutorial() { startTutorial(); },
    tutorialNext() { onTutorialNext(); },
    suiExchange() { onSuiExchange(); },
    winNow() { if (game && game.phase === 'playing') { Core.debugWin(game); handleEvents(); renderGame(); } },
    loseNow() { if (game && game.phase === 'playing') { Core.debugLose(game); handleEvents(); renderGame(); } },
    setHand(ids) {
      if (!game) return;
      const p = game.players[game.turn];
      p.hand = (ids || []).map((id, i) => ({ id: id, uid: 900000 + i }));
      selectedHand = -1;
      selectedTarget = -1;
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
    showBossDeck() { openBossDeck(); },
    hideBossDeck() { closeBossDeck(); },
    showMyDeck() { openMyDeck(); },
    hideMyDeck() { closeMyDeck(); },
    showElem() { openElem(); },
    hideElem() { closeElem(); },
    setDeck(ids) { deckDraft = (ids || []).map(String); deckChanged(); },
    getDeck() {
      const st = currentDeckState(playerCount);
      return { key: deckKey(playerCount), draft: (deckDraft || []).slice(), cards: st.cards, custom: st.custom, valid: st.valid, errors: st.errors };
    },
  };

  // ---------------- 监听 ----------------
  btnStart.addEventListener('click', () => { Sound.init(); startGame(selectedLevel, playerCount); });
  // v24.2：手机横屏首页里规则默认收起，点「玩法规则」展开/收起（桌面 #btnHow 是隐藏的）
  {
    const btnHow = $('btnHow'), panelHow = startScreen ? startScreen.querySelector('.start-panel') : null;
    if (btnHow && panelHow) btnHow.addEventListener('click', () => {
      Sound.init();
      const open = panelHow.classList.toggle('howopen');
      btnHow.setAttribute('aria-expanded', open ? 'true' : 'false');
      btnHow.textContent = open ? '📖 收起规则' : '📖 玩法规则';
    });
  }
  if (btnSui) btnSui.addEventListener('click', onSuiExchange);
  btnEnd.addEventListener('click', onEndTurn);
  btnPlay.addEventListener('click', onConfirmPlay);
  // v23c：手牌右键看详情——点别处 / 右键同一张再点关掉（点在牌上留给 contextmenu 或 click 处理）
  document.addEventListener('pointerdown', (e) => {
    if (!cardDetail || cardDetail.classList.contains('hidden')) return;
    if (cardDetail.contains(e.target)) return;
    if (e.target.closest && e.target.closest('.card')) return;
    hideCardDetail();
  }, true);
  if (handEl) handEl.addEventListener('contextmenu', (e) => {
    // 右键落在手牌空白区也别弹浏览器菜单
    if (e.target.closest && e.target.closest('.card')) return; // 牌上的 contextmenu 由牌自己处理
    e.preventDefault();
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
  if (bossDeck) bossDeck.addEventListener('click', () => { Sound.init(); openBossDeck(); });
  if (btnBossDeckClose) btnBossDeckClose.addEventListener('click', closeBossDeck);
  if (pileTag) pileTag.addEventListener('click', () => { Sound.init(); openMyDeck(); });
  if (btnMyDeckClose) btnMyDeckClose.addEventListener('click', closeMyDeck);
  if (btnElem) btnElem.addEventListener('click', () => { Sound.init(); openElem(); });
  if (btnLog && logBoxEl) btnLog.addEventListener('click', () => { Sound.init(); logBoxEl.classList.toggle('show'); });
  // 苍云表里牌库胶囊有两条：把「我的牌库/弃牌」挪到 #stage 直接子级，百分比才对得上面板坐标
  {
    const stageEl = $('stage'), pileEl = $('pileTag');
    if (stageEl && pileEl && pileEl.parentElement !== stageEl) stageEl.appendChild(pileEl);
  }
  // ⚙ 设置（02:11 按调研补）：结束回合确认开关 + 重开 / 回首页
  const btnGear = $('btnGear'), setScreen = $('setScreen'), setConfirmEnd = $('setConfirmEnd');
  const setSpeed2 = $('setSpeed2'), setReduceMotion = $('setReduceMotion');
  if (btnGear && setScreen) btnGear.addEventListener('click', () => {
    Sound.init();
    if (setConfirmEnd) setConfirmEnd.checked = !!settings.confirmEnd;
    if (setSpeed2) setSpeed2.checked = !!settings.speed2;
    if (setReduceMotion) setReduceMotion.checked = !!settings.reduceMotion;
    setScreen.classList.remove('hidden');
  });
  if (setConfirmEnd) setConfirmEnd.addEventListener('change', () => {
    settings.confirmEnd = !!setConfirmEnd.checked; saveSettings();
    clearTimeout(endArmTimer); endArmTimer = 0; endBtnLabel('结束回合');
    toast(settings.confirmEnd ? '结束回合前会再确认一次' : '结束回合直接生效');
  });
  if (setSpeed2) setSpeed2.addEventListener('change', () => {
    settings.speed2 = !!setSpeed2.checked; saveSettings(); applyFxPrefs();
    toast(settings.speed2 ? '动画速度 ×2' : '动画速度 ×1');
  });
  if (setReduceMotion) setReduceMotion.addEventListener('change', () => {
    settings.reduceMotion = !!setReduceMotion.checked; saveSettings(); applyFxPrefs();
    toast(settings.reduceMotion ? '已减弱动效（关闭白闪/震屏/顿帧）' : '动效恢复');
  });
  const btnSetClose = $('btnSetClose'), btnSetRestart = $('btnSetRestart'), btnSetHome = $('btnSetHome');
  if (btnSetClose && setScreen) btnSetClose.addEventListener('click', () => setScreen.classList.add('hidden'));
  if (btnSetRestart) btnSetRestart.addEventListener('click', () => { if (setScreen) setScreen.classList.add('hidden'); startGame(selectedLevel, playerCount); });
  if (btnSetHome && setScreen) btnSetHome.addEventListener('click', () => { setScreen.classList.add('hidden'); location.reload(); });
  if (btnElemClose) btnElemClose.addEventListener('click', closeElem);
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
    game = null; pendingEnd = null; selectedHand = -1; selectedTarget = -1; selectedLevel = 1;
    showStart();
  });
  btnMute.addEventListener('click', () => {
    Sound.init();
    Sound.toggle();
    btnMute.textContent = Sound.muted ? '🔇' : '🔊';
  });

  // ---------------- 键盘（PC 适配）：1–9 选牌 · 空格/回车 结束回合 · Esc 取消 · M 静音 ----------------
  // v22：换牌、教程、角落彩蛋、动效偏好
  {
    const btnTutorial = $('btnTutorial');
    if (btnTutorial) btnTutorial.addEventListener('click', () => { Sound.init(); startTutorial(); });
    const btnMulliganOk = $('btnMulliganOk'), btnMulliganSkip = $('btnMulliganSkip');
    if (btnMulliganOk) btnMulliganOk.addEventListener('click', confirmMulligan);
    if (btnMulliganSkip) btnMulliganSkip.addEventListener('click', skipMulligan);
    const btnTutorialNext = $('btnTutorialNext'), btnTutorialExit = $('btnTutorialExit');
    if (btnTutorialNext) btnTutorialNext.addEventListener('click', onTutorialNext);
    if (btnTutorialExit) btnTutorialExit.addEventListener('click', exitTutorial);
    const cornerEgg = $('cornerEgg');
    if (cornerEgg) cornerEgg.addEventListener('click', () => {
      Sound.init(); Sound.egg();
      const lines = ['年兽打了个喷嚏——不影响对局。', '爆竹响了一声，年兽往后退了半步。', '🧧 岁岁平安，年年有余。', '角落里有张旧灶糖纸：吃掉会变甜（不会）。'];
      toast(lines[Math.floor(Math.random() * lines.length)], 1600);
    });
  }
  applyFxPrefs();
  document.addEventListener('keydown', (e) => {
    if (e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    const tag = t && t.tagName ? t.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || (t && t.isContentEditable)) return;
    if (e.key === 'm' || e.key === 'M') {
      Sound.init();
      Sound.toggle();
      btnMute.textContent = Sound.muted ? '🔇' : '🔊';
      return;
    }
    if (e.key === 'Escape') {
      if (cardDetail && !cardDetail.classList.contains('hidden')) { hideCardDetail(); return; }
      if (myDeckScreen && !myDeckScreen.classList.contains('hidden')) { closeMyDeck(); return; }
      if (elemScreen && !elemScreen.classList.contains('hidden')) { closeElem(); return; }
      if (bossDeckScreen && !bossDeckScreen.classList.contains('hidden')) { closeBossDeck(); return; }
      if (game && game.phase === 'playing' && (selectedHand >= 0 || selectedTarget >= 0)) {
        selectedHand = -1; selectedTarget = -1; renderGame();
      }
      return;
    }
    if (tag === 'button' || tag === 'a') return; // 原生按钮/链接自己处理空格回车
    if (!game || game.phase !== 'playing') return;
    if (document.querySelector('.overlay:not(.hidden)')) return;
    if (/^[1-9]$/.test(e.key)) {
      const p = game.players[game.turn];
      const idx = Number(e.key) - 1;
      if (p && idx < p.hand.length) { Sound.select(); onCardClick(idx); e.preventDefault(); }
      return;
    }
    if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      onEndTurn();
      return;
    }
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (selectedHand >= 0) onConfirmPlay(); else onEndTurn();
    }
  });

  // ---------------- 启动 ----------------
  btnMute.textContent = Sound.muted ? '🔇' : '🔊';
  showStart();
})();
