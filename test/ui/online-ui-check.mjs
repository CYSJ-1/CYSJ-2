// 年兽牌 · 对抗（联机对战）网页界面自测
// 运行：node test/ui/online-ui-check.mjs（先在仓库根目录 npm install；浏览器路径可用 CHROME_PATH 覆盖）
// 依赖：puppeteer-core + 本机 Chrome；用仓库根目录 server.js 的 makeServer() 起随机端口服务。
// 两个玩家用两个独立浏览器上下文（各自一份 localStorage），A = 房主、B = 加入者。
// 覆盖：首页/推荐卡组、建房/加入/邀请链接、双人准备开局、出牌/结束回合同步、刷新自动重连、
//       掉线横幅与 B 重连回来、认输结算、再来一局回房间、离开房间清 session、
//       390×844 手机三屏不横向溢出 + 截图。
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const { puppeteer, CHROME } = await import('./_browser.mjs');
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { makeServer } = require(path.join(ROOT, 'server.js'));
const SHOTS = path.join(ROOT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
let fatal = null;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail !== undefined ? '  [' + String(detail) + ']' : ''));
}
function note(msg) { console.log('NOTE  ' + msg); }

const errors = [];
function watch(page, tag) {
  page.on('pageerror', (e) => errors.push(tag + ' pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(tag + ' console: ' + m.text()); });
}
async function openPage(ctx, tag, viewport) {
  const page = await ctx.newPage();
  watch(page, tag);
  await page.setViewport(viewport);
  return page;
}
const S = (page) => page.evaluate(() => { const o = window.__nianOnline; const s = o && o.state(); return s || null; });
const stateStr = (page) => page.evaluate(() => { const o = window.__nianOnline; const s = o && o.state(); return s ? JSON.stringify(s) : null; });
async function waitScreen(page, name, timeout = 8000) {
  await page.waitForFunction((n) => window.__nianOnline && window.__nianOnline.screen() === n, { timeout }, name);
}
async function waitBattle(page, timeout = 8000) {
  await page.waitForFunction(() => { const o = window.__nianOnline; return !!(o && o.screen() === 'battle' && o.state()); }, { timeout });
}
async function waitStateDiff(page, beforeStr, timeout = 6000) {
  await page.waitForFunction((b) => {
    const o = window.__nianOnline; const s = o && o.state();
    return !!s && JSON.stringify(s) !== b;
  }, { timeout }, beforeStr);
}
async function setInput(page, sel, value) {
  await page.evaluate((s, v) => {
    const n = document.querySelector(s);
    n.value = v;
    n.dispatchEvent(new Event('input', { bubbles: true }));
  }, sel, value);
}
async function pickPlayableIndex(page) {
  return page.evaluate(() => {
    const o = window.__nianOnline; const s = o.state(); const me = s.players[s.you];
    const hand = me.hand || [];
    const C = (id) => window.DuelCore.CARD[id];
    let i = hand.findIndex((id) => { const c = C(id); return c.cost > 0 && c.cost <= me.energy; });
    if (i < 0) i = hand.findIndex((id) => { const c = C(id); return c.cat === '攻' && c.cost <= me.energy; });
    if (i < 0) i = hand.findIndex((id) => C(id).cost <= me.energy);
    return i;
  });
}
async function handIds(page) {
  return page.evaluate(() => { const o = window.__nianOnline; const s = o && o.state(); return s ? s.players[s.you].hand.slice() : null; });
}
async function overflow(page) {
  return page.evaluate(() => ({
    sw: document.documentElement.scrollWidth, iw: window.innerWidth,
    bsw: document.body.scrollWidth, bh: document.documentElement.scrollHeight, ih: window.innerHeight,
  }));
}
async function shot(page, name) {
  const p = path.join(SHOTS, name);
  await page.screenshot({ path: p });
  return p;
}

const DESK = { width: 1280, height: 800, deviceScaleFactor: 1 };
const MOBI = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--mute-audio', '--force-device-scale-factor=1'],
});

let srv = null;
try {
  srv = makeServer();
  const addr = await srv.listen(0, '127.0.0.1');
  const base = 'http://127.0.0.1:' + addr.port;
  console.log('服务：' + base + '/online.html');

  // ============ 一、首页 + 建房 ============
  const ctxA = await browser.createBrowserContext();
  const ctxB = await browser.createBrowserContext();
  const pageA = await openPage(ctxA, 'A', DESK);
  const pageB = await openPage(ctxB, 'B', DESK);
  await pageA.goto(base + '/online.html', { waitUntil: 'load' });
  await pageA.waitForFunction(() => window.__nianOnline && window.__nianOnline.screen() === 'home' && window.__nianOnline.conn() === 'open', { timeout: 8000 });
  await pageB.goto(base + '/online.html', { waitUntil: 'load' });
  await pageB.waitForFunction(() => window.__nianOnline && window.__nianOnline.screen() === 'home' && window.__nianOnline.conn() === 'open', { timeout: 8000 });
  await sleep(150);
  const openErrCount = errors.length;
  check('两页打开无 console error / pageerror', openErrCount === 0, openErrCount ? errors.join(' | ') : '0 条');

  const home = await pageA.evaluate(() => {
    const q = (s) => document.querySelector(s);
    return {
      title: q('.hero-title').textContent.replace(/\s+/g, ''),
      nick: q('#nickInput').value,
      deckName: q('#homeDeckName').textContent,
      deckSum: q('#homeDeckSummary').textContent,
      recs: [...document.querySelectorAll('.recbtn')].map((b) => b.textContent),
      hasClear: !!q('#btnDeckClear'), clearTxt: q('#btnDeckClear').textContent,
      hasDefault: !!q('#btnDeckDefault'), defTxt: q('#btnDeckDefault').textContent,
      editHref: q('#linkDeckEdit').getAttribute('href'),
      playHref: q('#linkPlay').getAttribute('href'),
      conn: q('#connStatus').textContent,
      createDisabled: q('#btnCreate').disabled,
      homeVisible: !q('#home').classList.contains('hidden'),
      codeVal: q('#codeInput').value,
    };
  });
  check('首页：标题/昵称默认福娃/默认卡组 30 张摘要', home.homeVisible && home.title.includes('年兽牌·对抗（联机对战）') && home.nick === '福娃' && /爆 15 · 守 15 · 机 0 · 岁 0 ｜ 30 张/.test(home.deckSum), home.title + ' | ' + home.deckSum);
  check('首页：推荐 4 按钮 + 清空/恢复默认 + pvp.html/play.html 链接', home.recs.join('') === '爆守机岁' && home.hasClear && home.hasDefault && home.editHref === 'pvp.html' && home.playHref === 'play.html', home.recs.join('/') + ' | ' + home.clearTxt + '/' + home.defTxt);
  check('首页：已连上服务器、建房按钮可点、URL 无 room 时房间码为空', home.conn.includes('已连接') && !home.createDisabled && home.codeVal === '', home.conn);

  // 昵称
  await setInput(pageA, '#nickInput', '阿甲');
  const nickStored = await pageA.evaluate(() => localStorage.getItem('niancard.pvpName'));
  check('昵称写入 localStorage niancard.pvpName', nickStored === '阿甲', String(nickStored));
  const homeOv = await overflow(pageA);
  check('桌面首页 1280×800 无横向溢出', homeOv.sw <= homeOv.iw + 1, 'scrollWidth=' + homeOv.sw + ' innerWidth=' + homeOv.iw);
  await shot(pageA, 'online-home.png');

  // 推荐按钮：写 localStorage 并存
  await pageA.click('.recbtn[data-school="ji"]');
  await sleep(120);
  const recJi = await pageA.evaluate(() => ({
    name: document.getElementById('homeDeckName').textContent,
    sum: document.getElementById('homeDeckSummary').textContent,
    stored: localStorage.getItem('niancard.pvpDeck'),
    deck: window.__nianOnline.deck(),
  }));
  check('按流派推荐（机）：写入 localStorage 并展示推荐卡组', /推荐卡组 · 机/.test(recJi.name) && recJi.deck.length === 30 && recJi.stored === JSON.stringify(recJi.deck) && /机 15/.test(recJi.sum), recJi.name + ' | ' + recJi.sum);
  await pageA.click('#btnDeckClear');
  await sleep(100);
  const afterClear = await pageA.evaluate(() => ({ stored: localStorage.getItem('niancard.pvpDeck'), name: document.getElementById('homeDeckName').textContent, warn: document.getElementById('homeDeckWarn').classList.contains('hidden') }));
  check('清空存档：localStorage 清掉、回到默认卡组', afterClear.stored === null && /默认卡组/.test(afterClear.name) && afterClear.warn, afterClear.name);
  await pageA.click('#btnDeckDefault');
  await sleep(100);
  const afterDef = await pageA.evaluate(() => ({ stored: localStorage.getItem('niancard.pvpDeck'), name: document.getElementById('homeDeckName').textContent }));
  check('恢复默认：写回默认卡组 30 张', afterDef.name.includes('默认卡组') && JSON.parse(afterDef.stored || '[]').length === 30, afterDef.name);
  await pageA.waitForFunction(() => !document.getElementById('toast').classList.contains('show'), { timeout: 3500 });

  // 建房
  await pageA.click('#btnCreate');
  await pageA.waitForFunction(() => {
    const o = window.__nianOnline; const l = o && o.lobby();
    return !!(o && o.screen() === 'room' && l && l.code);
  }, { timeout: 6000 });
  const roomA1 = await pageA.evaluate(() => {
    const o = window.__nianOnline; const l = o.lobby();
    return {
      code: l.code,
      you: l.you,
      players: l.players,
      codeTxt: document.getElementById('roomCode').textContent,
      link: document.getElementById('inviteLink').value,
      readyDisabled: document.getElementById('btnReady').disabled,
      readyTxt: document.getElementById('btnReady').textContent,
      hint: document.getElementById('roomHint').textContent,
      rowN: document.querySelectorAll('#roomPlayers .rplayer[data-seat]').length,
      emptyRow: document.querySelectorAll('#roomPlayers .rplayer.empty').length,
      session: o.session(),
      storedSession: localStorage.getItem('niancard.pvpSession'),
      roomVisible: !document.getElementById('room').classList.contains('hidden'),
    };
  });
  check('A 建房：进入房间页并看到 4 位房间码', roomA1.roomVisible && /^\d{4}$/.test(roomA1.code) && roomA1.codeTxt === roomA1.code && roomA1.you === 0, 'code=' + roomA1.code);
  check('房间页：邀请链接 = origin+pathname+?room=码，已写入 session', roomA1.link === base + '/online.html?room=' + roomA1.code && roomA1.session && roomA1.session.code === roomA1.code && !!roomA1.storedSession, roomA1.link);
  check('房间等待：1 人列表 + 空位提示 + 准备按钮禁用 + 等待提示', roomA1.rowN === 1 && roomA1.emptyRow === 1 && roomA1.readyDisabled === true && roomA1.readyTxt === '开始准备' && roomA1.hint.includes('等待对手加入'), 'rows=' + roomA1.rowN + ' hint=' + roomA1.hint);

  // 复制邀请链接（成功或失败都应有提示）
  await pageA.click('#btnCopyLink');
  let copyToast = '';
  try {
    await pageA.waitForFunction(() => {
      const t = document.getElementById('toast');
      return t.classList.contains('show') && t.textContent.includes('复制');
    }, { timeout: 1500 });
    copyToast = await pageA.evaluate(() => document.getElementById('toast').textContent);
  } catch (e) { copyToast = '(无提示)'; }
  check('复制邀请链接：给了「已复制/复制失败」提示', /复制/.test(copyToast), copyToast);
  await pageA.waitForFunction(() => !document.getElementById('toast').classList.contains('show'), { timeout: 3500 });

  // ============ 二、B 用邀请链接加入 ============
  const invite = roomA1.link;
  await pageB.goto(invite, { waitUntil: 'load' });
  await pageB.waitForFunction(() => window.__nianOnline && window.__nianOnline.screen() === 'home' && window.__nianOnline.conn() === 'open', { timeout: 8000 });
  const codePrefill = await pageB.evaluate(() => document.getElementById('codeInput').value);
  check('B 打开邀请链接：?room= 自动填好房间码', codePrefill === roomA1.code, codePrefill);
  await setInput(pageB, '#nickInput', '阿乙');
  await pageB.click('#btnJoin');
  await pageB.waitForFunction(() => window.__nianOnline && window.__nianOnline.screen() === 'room', { timeout: 6000 });
  await pageA.waitForFunction(() => { const l = window.__nianOnline.lobby(); return l && l.players.length === 2; }, { timeout: 6000 });
  await pageB.waitForFunction(() => { const l = window.__nianOnline.lobby(); return l && l.players.length === 2; }, { timeout: 6000 });
  const room2 = await pageA.evaluate(() => ({
    rows: [...document.querySelectorAll('#roomPlayers .rplayer[data-seat]')].map((r) => ({
      badge: r.querySelector('.rbadge').textContent, name: r.querySelector('.rname').textContent,
      tags: [...r.querySelectorAll('.rtag')].map((t) => t.textContent),
    })),
    readyDisabled: document.getElementById('btnReady').disabled,
    hint: document.getElementById('roomHint').textContent,
  }));
  const bRoom = await pageB.evaluate(() => ({
    rows: [...document.querySelectorAll('#roomPlayers .rplayer[data-seat]')].map((r) => r.querySelector('.rname').textContent),
    you: window.__nianOnline.lobby().you,
    session: window.__nianOnline.session(),
    hint: document.getElementById('roomHint').textContent,
  }));
  check('B 加入：双方玩家列表 2 人（你/对手、名字、未准备、在线）',
    room2.rows.length === 2 && room2.rows[0].name === '阿甲' && room2.rows[1].name === '阿乙' && room2.rows[0].badge === '你' && room2.rows[1].badge === '对手' && room2.rows.every((r) => r.tags.includes('未准备') && r.tags.includes('在线')),
    room2.rows.map((r) => r.badge + ':' + r.name + '(' + r.tags.join('/') + ')').join(' ; '));
  check('双方准备按钮解锁 + 提示「双方到齐」', room2.readyDisabled === false && room2.hint.includes('双方到齐') && bRoom.hint.includes('双方到齐'), room2.hint);
  check('B 是 1 号座位、拿独立 token，A/B session 不同', bRoom.you === 1 && bRoom.session && bRoom.session.code === roomA1.code && bRoom.session.token !== roomA1.session.token, 'B token=' + (bRoom.session ? bRoom.session.token.slice(0, 6) : '?') + '...');
  const roomOv = await overflow(pageA);
  check('桌面房间页 1280×800 无横向溢出', roomOv.sw <= roomOv.iw + 1, 'scrollWidth=' + roomOv.sw + ' innerWidth=' + roomOv.iw);
  await shot(pageA, 'online-room.png');

  // ============ 三、双方准备 → 开局 ============
  await pageA.click('#btnReady');
  await pageA.waitForFunction(() => { const l = window.__nianOnline.lobby(); return l && l.players.some((p) => p.seat === 0 && p.ready); }, { timeout: 5000 });
  const readyTxt = await pageA.evaluate(() => ({ btn: document.getElementById('btnReady').textContent, hint: document.getElementById('roomHint').textContent }));
  check('A 点准备：按钮变「取消准备」+ 提示等对手', readyTxt.btn === '取消准备' && readyTxt.hint.includes('你已准备'), readyTxt.btn + ' | ' + readyTxt.hint);
  await pageB.click('#btnReady');
  await waitBattle(pageA);
  await waitBattle(pageB);
  await sleep(120);

  const b0A = await pageA.evaluate(() => {
    const o = window.__nianOnline; const s = o.state();
    const q = (x) => document.querySelector(x);
    return {
      you: s.you, phase: s.phase, current: s.current,
      hand: s.players[s.you].hand.slice(), handUI: document.querySelectorAll('#hand .card').length,
      oppHand: s.players[1 - s.you].hand, oppHandCount: s.players[1 - s.you].handCount,
      oppHandUI: q('#oppChips .chip[data-k="hand"] .chipval').textContent,
      revealHidden: q('#oppReveal').classList.contains('hidden'),
      turn: q('#turnInd').textContent, endDisabled: q('#btnEndTurn').disabled, concedeDisabled: q('#btnConcede').disabled,
      logN: document.querySelectorAll('#logBox .lline').length, logCore: s.log.length,
      lastHighlight: !!q('#logBox .lline.last'), lastTxt: q('#logBox .lline.last') ? q('#logBox .lline.last').textContent : '',
      oppName: q('#oppName').textContent, meName: q('#meName').textContent,
      oppHp: q('#oppHpText').textContent, meHp: q('#meHpText').textContent,
      oppHpFill: q('#oppHpFill').style.width, meHpFill: q('#meHpFill').style.width,
      oppChips: [...document.querySelectorAll('#oppChips .chip')].map((c) => c.dataset.k),
      meChips: [...document.querySelectorAll('#meChips .chip')].map((c) => c.dataset.k),
      oppZoneTxt: q('#oppZone').textContent,
      battleVisible: !q('#battle').classList.contains('hidden'),
    };
  });
  const b0B = await pageB.evaluate(() => {
    const o = window.__nianOnline; const s = o.state();
    const q = (x) => document.querySelector(x);
    return {
      you: s.you, current: s.current, hand: s.players[s.you].hand.slice(),
      handUI: document.querySelectorAll('#hand .card').length,
      oppHand: s.players[1 - s.you].hand, oppHandCount: s.players[1 - s.you].handCount,
      turn: q('#turnInd').textContent, endDisabled: q('#btnEndTurn').disabled,
      oppName: q('#oppName').textContent, meName: q('#meName').textContent,
      logN: document.querySelectorAll('#logBox .lline').length, logCore: s.log.length,
    };
  });
  check('开局：A 先手、自己手牌 2 张（state 与 UI 一致）', b0A.battleVisible && b0A.you === 0 && b0A.phase === 'playing' && b0A.current === 0 && b0A.hand.length === 2 && b0A.handUI === 2, 'hand=' + b0A.hand.join(','));
  check('开局：B 后手 0 张手牌；A 看到 B 手牌数 0', b0B.you === 1 && b0B.hand.length === 0 && b0B.handUI === 0 && b0A.oppHandCount === 0 && b0A.oppHandUI === '0', 'B hand=' + b0B.hand.length + ' A 看到=' + b0A.oppHandUI);
  check('不泄露：A 视角 B 手牌 null；B 视角 A 手牌 null；A 对手区不显示牌名', b0A.oppHand === null && b0B.oppHand === null && b0A.revealHidden, 'A.opp.hand=' + JSON.stringify(b0A.oppHand) + ' B.opp.hand=' + JSON.stringify(b0B.oppHand));
  check('对战区：A 顶栏/自家栏信息与 state 一致（30/30、名字、chips 9 项）',
    b0A.oppName === '阿乙' && b0A.meName === '阿甲' && b0A.oppHp === '30 / 30' && b0A.meHp === '30 / 30' && Math.round(parseFloat(b0A.oppHpFill)) === 100 && Math.round(parseFloat(b0A.meHpFill)) === 100 && b0A.oppChips.join(',') === 'hp,shield,energy,fire,hand,deck,secrets,equip,field' && b0A.meChips.join(',') === 'hp,shield,energy,fire,hand,deck,secrets,equip,field',
    b0A.oppName + ' vs ' + b0A.meName + ' | ' + b0A.oppHp + ' | chips=' + b0A.oppChips.length);
  check('回合指示：A「你的回合」/结束可点/认输可点；B「等对手」/结束禁用',
    b0A.turn.includes('你的回合') && b0A.endDisabled === false && b0A.concedeDisabled === false && b0B.turn.includes('等对手') && b0B.endDisabled === true,
    'A=' + b0A.turn + ' | B=' + b0B.turn);
  check('日志：两页均按 state.log 重画并高亮最新一条', b0A.logN === b0A.logCore && b0A.logCore >= 1 && b0A.lastHighlight && b0B.logN === b0B.logCore, 'A ui=' + b0A.logN + ' core=' + b0A.logCore + ' last=' + b0A.lastTxt);
  const battleOvA = await overflow(pageA);
  check('桌面对战 1280×800 无横向溢出', battleOvA.sw <= battleOvA.iw + 1, 'scrollWidth=' + battleOvA.sw + ' innerWidth=' + battleOvA.iw);
  await shot(pageA, 'online-battle.png');

  // ============ 四、A 出牌 → 双方同步 ============
  const aPreStr = await stateStr(pageA);
  const bPreStr = await stateStr(pageB);
  const aPre = await S(pageA);
  const idxA = await pickPlayableIndex(pageA);
  const cardNameA = await pageA.evaluate((i) => { const s = window.__nianOnline.state(); return window.DuelCore.CARD[s.players[s.you].hand[i]].name; }, idxA);
  await pageA.click(`#hand .card[data-idx="${idxA}"]`);
  await waitStateDiff(pageA, aPreStr);
  await waitStateDiff(pageB, bPreStr);
  await sleep(60);
  const aAfter = await S(pageA);
  const aAfterUi = await pageA.evaluate(() => {
    const q = (x) => document.querySelector(x);
    return {
      handUI: document.querySelectorAll('#hand .card').length,
      logN: document.querySelectorAll('#logBox .lline').length,
      last: q('#logBox .lline.last') ? q('#logBox .lline.last').textContent : '',
      turn: q('#turnInd').textContent,
      pending: window.__nianOnline.state().pending,
    };
  });
  const bAfterUi = await pageB.evaluate(() => {
    const q = (x) => document.querySelector(x);
    const s = window.__nianOnline.state();
    return {
      handUI: document.querySelectorAll('#hand .card').length,
      logN: document.querySelectorAll('#logBox .lline').length, logCore: s.log.length,
      last: q('#logBox .lline.last') ? q('#logBox .lline.last').textContent : '',
      oppHand: s.players[1 - s.you].hand, oppHandUI: q('#oppChips .chip[data-k="hand"] .chipval').textContent,
      revealHidden: q('#oppReveal').classList.contains('hidden'),
      oppZoneTxt: q('#oppZone').textContent,
      turn: q('#turnInd').textContent,
    };
  });
  const aMe0 = aPre.players[aPre.you], aOpp0 = aPre.players[1 - aPre.you];
  const aMe1 = aAfter.players[aAfter.you], aOpp1 = aAfter.players[1 - aAfter.you];
  const playedEffect = aMe1.energy !== aMe0.energy || (aOpp1.hp + aOpp1.shield) !== (aOpp0.hp + aOpp0.shield);
  check(`A 点可支付手牌「${cardNameA}」：双方 state 更新，力气或对手灯火/护盾变化`,
    playedEffect && aAfterUi.handUI === aAfter.players[aAfter.you].hand.length && aAfterUi.logN === aAfter.log.length && aAfterUi.last === aAfter.log[aAfter.log.length - 1],
    '力气 ' + aMe0.energy + '→' + aMe1.energy + '，对手 灯火+盾 ' + (aOpp0.hp + aOpp0.shield) + '→' + (aOpp1.hp + aOpp1.shield) + '，手牌 UI=' + aAfterUi.handUI);
  check('A 出牌后 B 页也更新（日志/对手手牌数一致，未泄露 A 手牌）',
    bAfterUi.logN === bAfterUi.logCore && bAfterUi.logN === aAfter.log.length && bAfterUi.oppHand === null && bAfterUi.revealHidden && bAfterUi.oppHandUI === String(aAfter.players[0].handCount),
    'B 看到 A 手牌=' + bAfterUi.oppHandUI + '（A 实有 ' + aAfter.players[0].handCount + '）');
  if (aAfterUi.pending) note('A 出牌后出现 pending=' + JSON.stringify(aAfterUi.pending));

  // ============ 五、A 结束回合 → B 抽 2 张 ============
  const aEndBefore = await stateStr(pageA);
  const bEndBefore = await stateStr(pageB);
  await pageA.click('#btnEndTurn');
  await pageA.waitForFunction((b) => { const s = window.__nianOnline.state(); return !!s && JSON.stringify(s) !== b; }, { timeout: 6000 }, aEndBefore);
  await pageB.waitForFunction((b) => { const s = window.__nianOnline.state(); return !!s && JSON.stringify(s) !== b; }, { timeout: 6000 }, bEndBefore);
  await pageB.waitForFunction(() => { const s = window.__nianOnline.state(); return s.current === s.you && s.players[s.you].hand.length >= 2; }, { timeout: 6000 });
  await sleep(60);
  const b1 = await pageB.evaluate(() => {
    const s = window.__nianOnline.state(); const q = (x) => document.querySelector(x);
    return {
      current: s.current, you: s.you, hand: s.players[s.you].hand.slice(),
      handUI: document.querySelectorAll('#hand .card').length,
      turn: q('#turnInd').textContent, endDisabled: q('#btnEndTurn').disabled,
      handInfo: q('#handInfo').textContent,
      energy: s.players[s.you].energy,
    };
  });
  const a1 = await pageA.evaluate(() => {
    const s = window.__nianOnline.state(); const q = (x) => document.querySelector(x);
    return {
      current: s.current, turn: q('#turnInd').textContent, endDisabled: q('#btnEndTurn').disabled,
      oppHandCount: s.players[1 - s.you].handCount,
      oppHandUI: q('#oppChips .chip[data-k="hand"] .chipval').textContent,
      oppHandObj: s.players[1 - s.you].hand,
      revealHidden: q('#oppReveal').classList.contains('hidden'),
      oppZoneTxt: q('#oppZone').textContent,
    };
  });
  check('A 结束回合：B 变「你的回合」、手牌 2 张、结束回合可点', b1.current === 1 && b1.hand.length === 2 && b1.handUI === 2 && b1.turn.includes('你的回合') && b1.endDisabled === false, 'B hand=' + b1.hand.length + ' energy=' + b1.energy + ' turn=' + b1.turn);
  check('A 页：等对手、结束回合禁用、对手手牌数 2 且不泄露牌名',
    a1.current === 1 && a1.turn.includes('等对手') && a1.endDisabled === true && a1.oppHandCount === 2 && a1.oppHandUI === '2' && a1.oppHandObj === null && a1.revealHidden,
    'A turn=' + a1.turn + ' 看到对手手牌=' + a1.oppHandUI);

  // B 手牌名字不能出现在 A 的对手区（UI 层面不泄露）
  const bHandNames = await pageB.evaluate(() => window.__nianOnline.state().players[window.__nianOnline.state().you].hand.map((id) => window.DuelCore.CARD[id].name));
  const leaked = bHandNames.filter((n) => a1.oppZoneTxt.includes(n));
  check('A 对手区 UI 不出现 B 手牌牌名（照妖镜前）', leaked.length === 0, 'B 手牌=' + bHandNames.join(',') + ' 泄露=' + (leaked.join(',') || '无'));

  // ============ 六、B 出牌 + 结束回合 → A 回合 ============
  const a2PreStr = await stateStr(pageA);
  const b2PreStr = await stateStr(pageB);
  const b2Pre = await S(pageB);
  const idxB = await pickPlayableIndex(pageB);
  const cardNameB = await pageB.evaluate((i) => { const s = window.__nianOnline.state(); return window.DuelCore.CARD[s.players[s.you].hand[i]].name; }, idxB);
  await pageB.click(`#hand .card[data-idx="${idxB}"]`);
  await waitStateDiff(pageB, b2PreStr);
  await waitStateDiff(pageA, a2PreStr);
  await sleep(60);
  const b2After = await S(pageB);
  const bMe0 = b2Pre.players[b2Pre.you], bOpp0 = b2Pre.players[1 - b2Pre.you];
  const bMe1 = b2After.players[b2After.you], bOpp1 = b2After.players[1 - b2After.you];
  const bPlayedEffect = bMe1.energy !== bMe0.energy || (bOpp1.hp + bOpp1.shield) !== (bOpp0.hp + bOpp0.shield);
  check(`B 点可支付手牌「${cardNameB}」：双方 state 同步更新`, bPlayedEffect, '力气 ' + bMe0.energy + '→' + bMe1.energy + '，对手 灯火+盾 ' + (bOpp0.hp + bOpp0.shield) + '→' + (bOpp1.hp + bOpp1.shield));

  const b3Before = await stateStr(pageB);
  const a3Before = await stateStr(pageA);
  await pageB.click('#btnEndTurn');
  await pageB.waitForFunction((b) => { const s = window.__nianOnline.state(); return !!s && JSON.stringify(s) !== b; }, { timeout: 6000 }, b3Before);
  await pageA.waitForFunction((b) => { const s = window.__nianOnline.state(); return !!s && JSON.stringify(s) !== b; }, { timeout: 6000 }, a3Before);
  await pageA.waitForFunction(() => { const s = window.__nianOnline.state(); return s.current === s.you; }, { timeout: 6000 });
  await sleep(60);
  const a3 = await pageA.evaluate(() => {
    const s = window.__nianOnline.state(); const q = (x) => document.querySelector(x);
    return { current: s.current, you: s.you, turn: q('#turnInd').textContent, endDisabled: q('#btnEndTurn').disabled, hand: s.players[s.you].hand.slice(), handUI: document.querySelectorAll('#hand .card').length };
  });
  const b3 = await pageB.evaluate(() => {
    const s = window.__nianOnline.state(); const q = (x) => document.querySelector(x);
    return { turn: q('#turnInd').textContent, endDisabled: q('#btnEndTurn').disabled };
  });
  check('B 结束回合：A 又变「你的回合」、可继续操作', a3.current === 0 && a3.you === 0 && a3.turn.includes('你的回合') && a3.endDisabled === false && a3.handUI === a3.hand.length && b3.turn.includes('等对手') && b3.endDisabled === true,
    'A turn=' + a3.turn + ' hand=' + a3.hand.length + ' | B=' + b3.turn);

  // ============ 七、刷新 A 自动重连 ============
  const aBeforeReload = {
    you: a3.you, current: a3.current, hand: a3.hand,
    energy: (await S(pageA)).players[0].energy,
    hp: (await S(pageA)).players[0].hp,
    session: await pageA.evaluate(() => window.__nianOnline.session()),
    storedSession: await pageA.evaluate(() => localStorage.getItem('niancard.pvpSession')),
  };
  await pageA.reload({ waitUntil: 'load' });
  await waitBattle(pageA);
  await pageA.waitForFunction(() => window.__nianOnline && window.__nianOnline.conn() === 'open', { timeout: 6000 });
  await sleep(100);
  const aReloaded = await pageA.evaluate(() => {
    const o = window.__nianOnline; const s = o.state(); const q = (x) => document.querySelector(x);
    return {
      screen: o.screen(), you: s.you, current: s.current, phase: s.phase,
      hand: s.players[s.you].hand.slice(), handUI: document.querySelectorAll('#hand .card').length,
      energy: s.players[s.you].energy, hp: s.players[s.you].hp,
      session: o.session(), storedSession: localStorage.getItem('niancard.pvpSession'),
      turn: q('#turnInd').textContent, oppName: q('#oppName').textContent,
      lobbyYou: o.lobby() ? o.lobby().you : null, lobbyStarted: o.lobby() ? o.lobby().started : null,
    };
  });
  check('刷新 A：自动 resume 回同一对局（座位 0 / 手牌 / 回合 / 力气一致）',
    aReloaded.screen === 'battle' && aReloaded.you === 0 && aReloaded.current === aBeforeReload.current &&
    JSON.stringify(aReloaded.hand) === JSON.stringify(aBeforeReload.hand) && aReloaded.handUI === aReloaded.hand.length &&
    aReloaded.energy === aBeforeReload.energy && aReloaded.hp === aBeforeReload.hp && aReloaded.oppName === '阿乙' &&
    aReloaded.turn.includes(aReloaded.current === 0 ? '你的回合' : '等对手'),
    'you=' + aReloaded.you + ' current=' + aReloaded.current + ' hand=' + aReloaded.hand.length + ' energy=' + aReloaded.energy);
  check('刷新 A：session 保持同一份 {code, token}（未重复 resume 换座位）',
    aReloaded.session && aBeforeReload.session && aReloaded.session.code === aBeforeReload.session.code && aReloaded.session.token === aBeforeReload.session.token && aReloaded.storedSession === aBeforeReload.storedSession,
    'code=' + (aReloaded.session ? aReloaded.session.code : '?') + ' token=' + (aReloaded.session ? aReloaded.session.token.slice(0, 6) + '…' : '?'));

  // ============ 八、B 关页 → A 看到掉线 → B 重开自动回来 ============
  const bBeforeClose = await S(pageB);
  const bBeforeCloseHand = bBeforeClose.players[bBeforeClose.you].hand.slice();
  await pageB.close();
  await pageA.waitForFunction(() => {
    const o = window.__nianOnline; const bn = document.getElementById('presenceBanner');
    return o.oppOnline() === false && bn && !bn.classList.contains('hidden');
  }, { timeout: 5000 });
  const offUi = await pageA.evaluate(() => ({
    banner: document.getElementById('presenceBanner').textContent,
    bannerVisible: !document.getElementById('presenceBanner').classList.contains('hidden'),
    tag: document.getElementById('oppConnTag').textContent,
  }));
  check('B 关闭页面：A 出现「对手掉线了，等待重连…」横幅 + 标签掉线', offUi.bannerVisible && offUi.banner.includes('对手掉线了') && offUi.tag === '掉线', offUi.banner + ' | tag=' + offUi.tag);

  const pageB2 = await openPage(ctxB, 'B2', DESK);
  await pageB2.goto(base + '/online.html', { waitUntil: 'load' });
  await waitBattle(pageB2);
  await pageB2.waitForFunction(() => window.__nianOnline && window.__nianOnline.conn() === 'open', { timeout: 6000 });
  await pageA.waitForFunction(() => {
    const o = window.__nianOnline; const bn = document.getElementById('presenceBanner');
    return o.oppOnline() === true && bn && bn.classList.contains('hidden');
  }, { timeout: 5000 });
  const b2 = await pageB2.evaluate(() => {
    const o = window.__nianOnline; const s = o.state(); const q = (x) => document.querySelector(x);
    return {
      screen: o.screen(), you: s.you, hand: s.players[s.you].hand.slice(),
      handUI: document.querySelectorAll('#hand .card').length, turn: q('#turnInd').textContent,
      seat: o.seat(), oppTag: q('#oppConnTag').textContent,
    };
  });
  const aBack = await pageA.evaluate(() => ({
    bannerHidden: document.getElementById('presenceBanner').classList.contains('hidden'),
    tag: document.getElementById('oppConnTag').textContent,
    oppOnline: window.__nianOnline.oppOnline(),
  }));
  check('B 重新打开：自动 resume 回 1 号座位、手牌还在；A 横幅消失', b2.screen === 'battle' && b2.you === 1 && b2.seat === 1 && JSON.stringify(b2.hand) === JSON.stringify(bBeforeCloseHand) && b2.handUI === b2.hand.length && aBack.bannerHidden && aBack.tag === '在线' && aBack.oppOnline === true,
    'B hand=' + b2.hand.length + ' turn=' + b2.turn + ' | A=' + aBack.tag);

  // ============ 九、认输 → 双方结算 → 再来一局回房间 ============
  await pageA.click('#btnConcede');
  await pageA.waitForFunction(() => {
    const m = document.getElementById('resultModal');
    return m && !m.classList.contains('hidden') && document.getElementById('resTitle').textContent.includes('你输了');
  }, { timeout: 5000 });
  await pageB2.waitForFunction(() => {
    const m = document.getElementById('resultModal');
    return m && !m.classList.contains('hidden') && document.getElementById('resTitle').textContent.includes('你赢了');
  }, { timeout: 5000 });
  const resA = await pageA.evaluate(() => {
    const s = window.__nianOnline.state();
    return {
      winner: s.winner, phase: s.phase, you: s.you,
      title: document.getElementById('resTitle').textContent, sub: document.getElementById('resSub').textContent,
      stats: document.getElementById('resStats').textContent,
      rematchDisabled: document.getElementById('btnRematch').disabled,
      rematchTxt: document.getElementById('btnRematch').textContent,
      lobbyTxt: document.getElementById('btnResultLobby').textContent,
      playHref: document.getElementById('btnResultPlay').getAttribute('href'),
    };
  });
  const resB = await pageB2.evaluate(() => {
    const s = window.__nianOnline.state();
    return { winner: s.winner, phase: s.phase, you: s.you, title: document.getElementById('resTitle').textContent, sub: document.getElementById('resSub').textContent };
  });
  check('A 认输：双方出现结算（A「你输了」/ B「你赢了」，winner=1）', resA.phase === 'ended' && resA.winner === 1 && resB.winner === 1 && resA.title.includes('你输了') && resB.title.includes('你赢了') && resA.rematchDisabled === false && resA.rematchTxt === '再来一局' && resA.lobbyTxt === '回大厅' && resA.playHref === 'play.html',
    'A=' + resA.title + ' / B=' + resB.title + ' | ' + resA.stats);
  await shot(pageA, 'online-result.png');

  await pageB2.click('#btnRematch');
  await waitScreen(pageA, 'room', 6000);
  await waitScreen(pageB2, 'room', 6000);
  await sleep(120);
  const rematchA = await pageA.evaluate(() => {
    const o = window.__nianOnline; const l = o.lobby(); const q = (x) => document.querySelector(x);
    return {
      started: l.started, players: l.players.length, ready: l.players.map((p) => p.ready),
      roomVisible: !q('#room').classList.contains('hidden'), resultHidden: q('#resultModal').classList.contains('hidden'),
      readyTxt: q('#btnReady').textContent, readyDisabled: q('#btnReady').disabled, code: q('#roomCode').textContent,
    };
  });
  const rematchB = await pageB2.evaluate(() => {
    const l = window.__nianOnline.lobby(); const q = (x) => document.querySelector(x);
    return { started: l.started, players: l.players.length, readyTxt: q('#btnReady').textContent, roomVisible: !q('#room').classList.contains('hidden') };
  });
  check('B 点「再来一局」：双方回房间等待、2 人都在、准备重置、结算浮层收起',
    rematchA.started === false && rematchA.players === 2 && rematchA.ready.every((r) => r === false) && rematchA.roomVisible && rematchA.resultHidden && rematchA.readyTxt === '开始准备' && rematchA.readyDisabled === false && rematchA.code.length === 4 && rematchB.roomVisible && rematchB.readyTxt === '开始准备',
    'A room=' + rematchA.roomVisible + ' ready=' + rematchA.readyTxt + ' | B room=' + rematchB.roomVisible);

  // ============ 十、房主离开（服务端座位重排）→ B 自动重连绑定新座位；C 加入后能正常开局 ============
  const bSessionBefore = await pageB2.evaluate(() => window.__nianOnline.session());
  const aSessionBefore = await pageA.evaluate(() => window.__nianOnline.session());
  await pageA.click('#btnRoomLeave');
  await waitScreen(pageA, 'home', 5000);
  await pageA.waitForFunction(() => !window.__nianOnline.session() && !localStorage.getItem('niancard.pvpSession'), { timeout: 4000 });
  const leaveA = await pageA.evaluate(() => ({ screen: window.__nianOnline.screen(), homeVisible: !document.getElementById('home').classList.contains('hidden'), session: window.__nianOnline.session(), stored: localStorage.getItem('niancard.pvpSession') }));
  check('房主 A 离开房间：回首页、session 清掉', leaveA.screen === 'home' && leaveA.homeVisible && leaveA.session === null && leaveA.stored === null && aSessionBefore !== null, leaveA.screen);
  // 服务端把 B 的座位从 1 重排成 0，但老连接的 ws._seat 仍是 1（server.js:146-155）；客户端发现 you 变了就自动重连 resume 重新绑定。
  await pageB2.waitForFunction(() => {
    const o = window.__nianOnline; const l = o.lobby();
    return o.screen() === 'room' && l && l.players.length === 1 && l.you === 0 && o.seat() === 0 && o.waitingResume() === false && o.conn() === 'open';
  }, { timeout: 9000 });
  await sleep(150);
  const afterHostLeave = await pageB2.evaluate((bSess) => {
    const o = window.__nianOnline; const l = o.lobby(); const q = (x) => document.querySelector(x);
    return {
      screen: o.screen(), you: l.you, seat: o.seat(), players: l.players.length,
      rows: [...document.querySelectorAll('#roomPlayers .rplayer[data-seat]')].map((r) => r.querySelector('.rbadge').textContent + ':' + r.querySelector('.rname').textContent),
      empty: document.querySelectorAll('#roomPlayers .rplayer.empty').length,
      readyDisabled: q('#btnReady').disabled, hint: q('#roomHint').textContent,
      tokenSame: !!(o.session() && bSess && o.session().token === bSess.token),
      code: l.code, link: q('#inviteLink').value,
    };
  }, bSessionBefore);
  check('房主离开后 B 被重排到 0 号座位：自动重连重新绑定、房间刷新为 1 人、准备禁用、token 不变',
    afterHostLeave.screen === 'room' && afterHostLeave.you === 0 && afterHostLeave.seat === 0 && afterHostLeave.players === 1 &&
    afterHostLeave.rows.length === 1 && afterHostLeave.rows[0] === '你:阿乙' && afterHostLeave.empty === 1 &&
    afterHostLeave.readyDisabled === true && afterHostLeave.hint.includes('等待对手加入') && afterHostLeave.tokenSame,
    afterHostLeave.rows.join(',') + ' | ' + afterHostLeave.hint);

  // 新玩家 C 用 B 的邀请链接加入 → B、C 都能准备 → 正常开局（证明 B 的连接已被重新绑定，不会再报「房间已关闭」）
  const ctxC = await browser.createBrowserContext();
  const pageC = await openPage(ctxC, 'C', DESK);
  await pageC.goto(afterHostLeave.link, { waitUntil: 'load' });
  await pageC.waitForFunction(() => window.__nianOnline && window.__nianOnline.screen() === 'home' && window.__nianOnline.conn() === 'open', { timeout: 8000 });
  await setInput(pageC, '#nickInput', '阿丙');
  await pageC.click('#btnJoin');
  await pageC.waitForFunction(() => window.__nianOnline.screen() === 'room', { timeout: 6000 });
  await pageB2.waitForFunction(() => { const l = window.__nianOnline.lobby(); return l && l.players.length === 2; }, { timeout: 6000 });
  await pageB2.click('#btnReady');
  await pageB2.waitForFunction(() => { const l = window.__nianOnline.lobby(); return l && l.players.some((p) => p.seat === 0 && p.ready); }, { timeout: 5000 });
  await pageC.click('#btnReady');
  await waitBattle(pageB2);
  await waitBattle(pageC);
  await sleep(120);
  const bNew = await pageB2.evaluate(() => { const s = window.__nianOnline.state(); return { you: s.you, current: s.current, hand: s.players[s.you].hand.length, oppName: document.getElementById('oppName').textContent }; });
  const cNew = await pageC.evaluate(() => { const s = window.__nianOnline.state(); return { you: s.you, hand: s.players[s.you].hand.length, oppName: document.getElementById('oppName').textContent }; });
  check('新玩家 C 加入后双方准备能正常开局（B 重连后 ready 不再报「房间已关闭」）',
    bNew.you === 0 && bNew.current === 0 && bNew.hand === 2 && bNew.oppName === '阿丙' && cNew.you === 1 && cNew.hand === 0 && cNew.oppName === '阿乙',
    'B(0号) 看到 ' + bNew.oppName + ' | C(1号) 看到 ' + cNew.oppName);
  await ctxC.close();

  // 过期/伪造 session：自动 resume 收到 error → 清 session 回首页 + toast
  await pageA.evaluate(() => localStorage.setItem('niancard.pvpSession', JSON.stringify({ code: '9999', token: 'deadbeefdeadbeefdeadbeef' })));
  await pageA.reload({ waitUntil: 'load' });
  await pageA.waitForFunction(() => window.__nianOnline && window.__nianOnline.screen() === 'home' && window.__nianOnline.session() === null && !localStorage.getItem('niancard.pvpSession'), { timeout: 8000 });
  let badToast = '';
  try {
    await pageA.waitForFunction(() => { const t = document.getElementById('toast'); return t.classList.contains('show') && t.textContent.includes('重连失败'); }, { timeout: 3000 });
    badToast = await pageA.evaluate(() => document.getElementById('toast').textContent);
  } catch (e) { badToast = '(无提示)'; }
  const badResume = await pageA.evaluate(() => ({ screen: window.__nianOnline.screen(), session: window.__nianOnline.session(), stored: localStorage.getItem('niancard.pvpSession') }));
  check('过期 session 自动 resume 失败：清 session 回首页并 toast 提示', badResume.screen === 'home' && badResume.session === null && badResume.stored === null && /重连失败/.test(badToast), badToast);
  await ctxA.close();
  await ctxB.close();

  // ============ 十一、390×844 手机三屏 ============
  const ctxM1 = await browser.createBrowserContext();
  const ctxM2 = await browser.createBrowserContext();
  const pageM1 = await openPage(ctxM1, 'M1', MOBI);
  const pageM2 = await openPage(ctxM2, 'M2', MOBI);
  await pageM1.goto(base + '/online.html', { waitUntil: 'load' });
  await pageM1.waitForFunction(() => window.__nianOnline && window.__nianOnline.screen() === 'home' && window.__nianOnline.conn() === 'open', { timeout: 8000 });
  await sleep(150);
  const mHome = await overflow(pageM1);
  const mHomeInfo = await pageM1.evaluate(() => ({
    iw: window.innerWidth, ih: window.innerHeight,
    title: document.querySelector('.hero-title').textContent.replace(/\s+/g, ''),
  }));
  check('手机首页 390×844：innerWidth=390 且页面不横向溢出', mHomeInfo.iw === 390 && mHomeInfo.ih === 844 && mHome.sw <= mHome.iw + 1, 'scrollWidth=' + mHome.sw + ' / innerWidth=' + mHome.iw);
  await shot(pageM1, 'online-m-home.png');

  await setInput(pageM1, '#nickInput', '手机甲');
  await pageM1.tap('#btnCreate');
  await pageM1.waitForFunction(() => { const o = window.__nianOnline; const l = o && o.lobby(); return !!(o && o.screen() === 'room' && l && l.code); }, { timeout: 6000 });
  const mRoom1 = await overflow(pageM1);
  check('手机房间页（等待中）390×844 不横向溢出', mRoom1.sw <= mRoom1.iw + 1, 'scrollWidth=' + mRoom1.sw + ' / innerWidth=' + mRoom1.iw);
  const mInvite = await pageM1.evaluate(() => document.getElementById('inviteLink').value);
  const mCode = await pageM1.evaluate(() => window.__nianOnline.lobby().code);
  await pageM2.goto(mInvite, { waitUntil: 'load' });
  await pageM2.waitForFunction(() => window.__nianOnline && window.__nianOnline.screen() === 'home' && window.__nianOnline.conn() === 'open', { timeout: 8000 });
  const mPrefill = await pageM2.evaluate(() => document.getElementById('codeInput').value);
  await setInput(pageM2, '#nickInput', '手机乙');
  await pageM2.tap('#btnJoin');
  await pageM2.waitForFunction(() => { const l = window.__nianOnline.lobby && window.__nianOnline.lobby(); return window.__nianOnline.screen() === 'room' && l && l.players.length === 2; }, { timeout: 6000 });
  await pageM1.waitForFunction(() => { const l = window.__nianOnline.lobby(); return l && l.players.length === 2; }, { timeout: 6000 });
  await sleep(120);
  const mRoom2 = await overflow(pageM1);
  const mRoomInfo = await pageM1.evaluate(() => ({
    code: document.getElementById('roomCode').textContent,
    rows: document.querySelectorAll('#roomPlayers .rplayer[data-seat]').length,
    readyDisabled: document.getElementById('btnReady').disabled,
    linkW: document.getElementById('inviteLink').getBoundingClientRect().width,
    btnW: document.getElementById('btnCopyLink').getBoundingClientRect().width,
  }));
  check('手机房间页（2 人）390×844：不溢出、2 人列表、邀请链接/按钮不越界', mRoom2.sw <= mRoom2.iw + 1 && mPrefill === mCode && mRoomInfo.rows === 2 && mRoomInfo.readyDisabled === false && mRoomInfo.linkW <= 390 && mRoomInfo.btnW <= 390 && mRoomInfo.code === mCode,
    'scrollWidth=' + mRoom2.sw + ' rows=' + mRoomInfo.rows + ' linkW=' + Math.round(mRoomInfo.linkW));
  await shot(pageM1, 'online-m-room.png');

  await pageM1.tap('#btnReady');
  await pageM1.waitForFunction(() => { const l = window.__nianOnline.lobby(); return l && l.players.some((p) => p.seat === 0 && p.ready); }, { timeout: 5000 });
  await pageM2.tap('#btnReady');
  await waitBattle(pageM1);
  await waitBattle(pageM2);
  await sleep(150);
  const mBattle = await overflow(pageM1);
  const mBattle2 = await overflow(pageM2);
  const mBattleInfo = await pageM1.evaluate(() => {
    const q = (x) => document.querySelector(x);
    const hit = (sel) => {
      const n = q(sel);
      if (!n) return false;
      const r = n.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      if (r.left < -1 || r.right > window.innerWidth + 1 || r.top < -1 || r.bottom > window.innerHeight + 1) return false;
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!el && (el === n || n.contains(el));
    };
    const hand = q('#hand');
    const s = window.__nianOnline.state();
    return {
      hitEnd: hit('#btnEndTurn'), hitConcede: hit('#btnConcede'),
      hitHand: hit('#hand .card'), handOf: getComputedStyle(hand).overflowX,
      cards: document.querySelectorAll('#hand .card').length,
      handClientW: hand.clientWidth, handScrollW: hand.scrollWidth,
      turn: q('#turnInd').textContent, handInfo: q('#handInfo').textContent,
      battleVisible: !q('#battle').classList.contains('hidden'),
      battleH: q('.battlewrap').getBoundingClientRect().height, ih: window.innerHeight,
      hand: s.players[s.you].hand.slice(),
    };
  });
  check('手机对战 390×844：不横向溢出、手牌区可横滚、结束回合/认输都在屏内可点',
    mBattle.sw <= mBattle.iw + 1 && mBattle2.sw <= mBattle2.iw + 1 && mBattleInfo.battleVisible &&
    (mBattleInfo.handOf === 'auto' || mBattleInfo.handOf === 'scroll') &&
    mBattleInfo.hitEnd === true && mBattleInfo.hitConcede === true && mBattleInfo.hitHand === true &&
    mBattleInfo.cards === mBattleInfo.hand.length,
    'scroll=' + mBattle.sw + '/' + mBattle.iw + ' handOverflowX=' + mBattleInfo.handOf + ' hit=' + [mBattleInfo.hitEnd, mBattleInfo.hitConcede, mBattleInfo.hitHand].join(',') + ' cards=' + mBattleInfo.cards + ' turn=' + mBattleInfo.turn);
  await shot(pageM1, 'online-m-battle.png');

  // 真点一次手机上的「结束回合」按钮，确认能点
  const mBefore = await stateStr(pageM2);
  await pageM1.tap('#btnEndTurn');
  await pageM2.waitForFunction((b) => { const s = window.__nianOnline.state(); return !!s && JSON.stringify(s) !== b && s.current === 1; }, { timeout: 6000 }, mBefore);
  const mTurn2 = await pageM2.evaluate(() => document.getElementById('turnInd').textContent);
  check('手机点「结束回合」：对手页面变成「你的回合」', mTurn2.includes('你的回合'), mTurn2);
  await ctxM1.close();
  await ctxM2.close();

  // ============ 收尾检查 ============
  const needShots = ['online-home.png', 'online-room.png', 'online-battle.png', 'online-m-home.png', 'online-m-battle.png'];
  const missing = needShots.filter((f) => !fs.existsSync(path.join(SHOTS, f)));
  check('截图齐了：' + needShots.join(', '), missing.length === 0, missing.length ? '缺 ' + missing.join(',') : '全部存在');
  check('全程无 console error / pageerror', errors.length === 0, errors.length ? errors.join(' | ') : '0 条');
} catch (e) {
  fatal = e;
  check('测试脚本无异常退出', false, (e && e.message) || String(e));
  console.error('EXCEPTION: ' + (e && e.stack ? e.stack : e));
} finally {
  try { await browser.close(); } catch (e) { /* 忽略 */ }
  try { if (srv) await srv.close(); } catch (e) { /* 忽略 */ }
}

const passed = results.filter((r) => r.ok).length;
const failed = results.length - passed;
console.log('\n' + passed + '/' + results.length + ' passed' + (failed ? ' (' + failed + ' failed)' : ''));
process.exit(failed || fatal ? 1 : 0);
