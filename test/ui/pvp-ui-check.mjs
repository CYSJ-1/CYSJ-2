// 年兽牌 · 对抗（人机测试）网页界面自测
// 运行：node test/ui/pvp-ui-check.mjs（先在仓库根目录 npm install；浏览器路径可用 CHROME_PATH 覆盖）
// 依赖：puppeteer-core + 本机 Chrome；页面以 file:// 直开 pvp.html（不依赖本地服务器）。
// 覆盖：首页、卡组仓库、对战（出牌/结束回合/AI/结算/认输/再来一局）、福袋三选一、照妖镜、390×844 手机布局与截图。
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { puppeteer, CHROME } = await import('./_browser.mjs');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'shots');
const PAGE_URL = pathToFileURL(path.join(ROOT, 'pvp.html')).href;
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
let fatal = null;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail !== undefined ? '  [' + detail + ']' : ''));
}
function note(msg) { console.log('NOTE  ' + msg); }

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--mute-audio', '--force-device-scale-factor=1'],
});
const errors = [];
function watch(page, tag) {
  page.on('pageerror', (e) => errors.push(tag + ' pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(tag + ' console: ' + m.text()); });
  page.on('requestfailed', (r) => errors.push(tag + ' requestfailed: ' + (r.url ? r.url() : '?')));
}

async function waitMyTurn(page, timeout = 10000) {
  await page.waitForFunction(
    () => {
      const P = window.__pvp;
      if (!P || !P.state()) return false;
      const s = P.state();
      return s.phase === 'ended' || (P.aiBusy() === false && s.current === 0);
    },
    { timeout }
  );
}

try {
  // ============================================================
  // 一、桌面 1280×800
  // ============================================================
  const page = await browser.newPage();
  watch(page, 'desktop');
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await page.goto(PAGE_URL, { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) { /* ignore */ } });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__pvp && window.__pvp.screen() === 'home', { timeout: 8000 });
  await sleep(250);

  const home = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    return {
      title: q('.hero-title').textContent.replace(/\s+/g, ''),
      rules: document.querySelectorAll('.rulebox .rule').length,
      deckName: q('#homeDeckName').textContent,
      deckSummary: q('#homeDeckSummary').textContent,
      deckCount: window.__pvp.deck().length,
      oppButtons: [...document.querySelectorAll('#oppPicker .oppbtn')].map((b) => b.textContent),
      oppSel: q('#oppPicker .oppbtn.selected') && q('#oppPicker .oppbtn.selected').dataset.school,
      startText: q('#btnStart').textContent,
      editText: q('#btnEditDeck').textContent,
      soloText: q('#linkSolo').textContent,
      soloHref: q('#linkSolo').getAttribute('href'),
      homeVisible: !q('#home').classList.contains('hidden'),
      sw: document.documentElement.scrollWidth, iw: innerWidth,
      sh: document.documentElement.scrollHeight, ih: innerHeight,
    };
  });
  check('首页打开：标题「⚔ 年兽牌 · 对抗（人机测试）」', home.homeVisible && home.title.includes('年兽牌·对抗（人机测试）'), home.title);
  check('首页：两句规则', home.rules === 2, 'rules=' + home.rules);
  check('首页：默认卡组 30 张 + 摘要', home.deckCount === 30 && /爆 15 · 守 15 · 机 0 · 岁 0/.test(home.deckSummary), home.deckName + ' | ' + home.deckSummary);
  check('首页：对手流派 默认/爆/守/机/岁', home.oppButtons.join('/') === '默认/爆/守/机/岁' && home.oppSel === 'default', home.oppButtons.join('/'));
  check('首页：开始/编辑按钮 + 单机链接', home.startText.includes('开始对局') && home.editText.includes('编辑卡组') && home.soloText.includes('单机闯关 · 打年兽') && home.soloHref === 'index.html', home.soloText + ' → ' + home.soloHref);
  check('首页：打开无 console error / pageerror', errors.length === 0, errors.join(' | '));
  await page.screenshot({ path: path.join(SHOTS, 'pvp-home.png') });

  // ---------- 开始对局 ----------
  await page.click('#btnStart');
  await page.waitForFunction(() => window.__pvp.screen() === 'battle' && window.__pvp.state(), { timeout: 5000 });
  await sleep(150);

  const b0 = await page.evaluate(() => {
    const s = window.__pvp.state();
    const hand = [...document.querySelectorAll('#hand .card')];
    const chipVal = (box, k) => {
      const n = document.querySelector(box + ' .chip[data-k="' + k + '"] .chipval');
      return n ? n.textContent : null;
    };
    return {
      battleVisible: !document.getElementById('battle').classList.contains('hidden'),
      phase: s.phase, current: s.current,
      meHand: s.players[0].hand.length, handN: hand.length,
      oppHandCore: s.players[1].handCount,
      oppHandUI: chipVal('#oppChips', 'hand'),
      oppHpUI: document.getElementById('oppHpText').textContent,
      oppHpFill: document.getElementById('oppHpFill').style.width,
      meHpUI: document.getElementById('meHpText').textContent,
      meHandChip: chipVal('#meChips', 'hand'),
      turnInd: document.getElementById('turnInd').textContent,
      endDisabled: document.getElementById('btnEndTurn').disabled,
      concedeDisabled: document.getElementById('btnConcede').disabled,
      logLines: document.querySelectorAll('#logBox .lline').length,
      logCore: s.log.length,
      handIds: hand.map((c) => c.dataset.id),
      meChips: [...document.querySelectorAll('#meChips .chip')].map((c) => c.dataset.k),
      oppChips: [...document.querySelectorAll('#oppChips .chip')].map((c) => c.dataset.k),
      countOk: document.getElementById('handInfo').textContent.includes(String(s.players[0].handCount)),
    };
  });
  check('首页→开始对局→战斗界面出现（玩家先手）', b0.battleVisible && b0.phase === 'playing' && b0.current === 0, `phase=${b0.phase} current=${b0.current}`);
  check('自己手牌 ≥ 2 且手牌数与 stateFor 一致', b0.meHand >= 2 && b0.handN === b0.meHand && b0.countOk, `hand=${b0.handN} ids=${b0.handIds.join(',')}`);
  check('开局对手手牌显示 0 张（后手首回合才抽 2 张）', b0.oppHandUI === '0' && b0.oppHandCore === 0, `UI=${b0.oppHandUI}；核心 stateFor=${b0.oppHandCore}。duel-core.js 只 beginTurn(0)，后手在自己的第一回合才抽 2 张（test\\duel.test.cjs:48 同断言）`);
  check('对手手牌数 UI 与核心状态一致', b0.oppHandUI === String(b0.oppHandCore), `UI=${b0.oppHandUI} core=${b0.oppHandCore}`);
  check('对手区：灯火/护盾/力气/火/手牌/牌库/盖牌/装备/场地 + hp 文本', ['hp', 'shield', 'energy', 'fire', 'hand', 'deck', 'secrets', 'equip', 'field'].every((k) => b0.oppChips.includes(k)) && b0.oppHpUI === '30 / 30' && Math.round(parseFloat(b0.oppHpFill)) === 100, `chips=${b0.oppChips.join(',')} hp=${b0.oppHpUI} fill=${b0.oppHpFill}`);
  check('自己区：灯火/护盾/力气/火/手牌/牌库/盖牌/装备/场地 + hp 文本', ['hp', 'shield', 'energy', 'fire', 'hand', 'deck', 'secrets', 'equip', 'field'].every((k) => b0.meChips.includes(k)) && b0.meHpUI === '30 / 30', b0.meChips.join(','));
  check('开局：你的回合、结束回合可点、认输可点', b0.turnInd.includes('你的回合') && b0.endDisabled === false && b0.concedeDisabled === false, b0.turnInd);
  check('日志渲染与 stateFor 一致', b0.logLines === b0.logCore && b0.logCore >= 1, `ui=${b0.logLines} core=${b0.logCore}`);

  // ---------- 点一张手牌 ----------
  const firstCardId = b0.handIds[0];
  const pre = await page.evaluate(() => {
    const s = window.__pvp.state();
    return { hand: s.players[0].hand.length, energy: s.players[0].energy, log: s.log.length, hp1: s.players[1].hp, shield1: s.players[1].shield, hp0: s.players[0].hp, shield0: s.players[0].shield };
  });
  await page.evaluate(() => { const c = document.querySelector('#hand .card'); if (c) c.click(); });
  await sleep(130);
  const discOpen = await page.evaluate(() => {
    const s = window.__pvp.state();
    return {
      open: !document.getElementById('discoverModal').classList.contains('hidden'),
      options: document.querySelectorAll('#discoverGrid .dchoice').length,
      endDisabled: document.getElementById('btnEndTurn').disabled,
      pending: s.pending,
    };
  });
  let discPicked = false;
  if (discOpen.open) {
    check('开福袋 pending：三选一面板 3 张、结束回合禁用', discOpen.options === 3 && discOpen.endDisabled === true && discOpen.pending && discOpen.pending.player === 0, `options=${discOpen.options}`);
    await page.evaluate(() => document.querySelector('#discoverGrid .dchoice').click());
    await sleep(130);
    discPicked = true;
  }
  const post = await page.evaluate(() => {
    const s = window.__pvp.state();
    return {
      hand: s.players[0].hand.length, energy: s.players[0].energy, log: s.log.length,
      pending: s.pending, hp1: s.players[1].hp, shield1: s.players[1].shield,
      hp0: s.players[0].hp, shield0: s.players[0].shield,
      modalHidden: document.getElementById('discoverModal').classList.contains('hidden'),
      lastLog: [...document.querySelectorAll('#logBox .lline')].slice(-1).map((n) => n.textContent)[0],
    };
  });
  // 注意：0 费/无日志牌（如满血时打香火只抽 1 张）不会让日志变长或手牌数量变化，任一可观测状态变了就算出牌生效
  const playedChanged = post.pending === null && (post.log > pre.log || post.hand !== pre.hand || post.energy !== pre.energy || post.hp1 !== pre.hp1 || post.shield1 !== pre.shield1 || post.hp0 !== pre.hp0 || post.shield0 !== pre.shield0);
  check('点击一张手牌 → 出牌生效（日志/手牌/力气变化）', playedChanged && post.modalHidden, `card=${firstCardId} hand ${pre.hand}→${post.hand} energy ${pre.energy}→${post.energy} hp1 ${pre.hp1}→${post.hp1} log ${pre.log}→${post.log}${discPicked ? '（先开了福袋三选一）' : ''} 末行「${post.lastLog}」`);

  // ---------- 结束回合 → 电脑行动 ----------
  const preTurn = await page.evaluate(() => {
    const s = window.__pvp.state();
    const before = { log: s.log.slice(), turns0: s.players[0].turnsTaken, turns1: s.players[1].turnsTaken };
    const b = document.getElementById('btnEndTurn');
    b.click();
    return {
      before,
      busy: window.__pvp.aiBusy(), endDisabled: b.disabled,
      current: window.__pvp.state().current,
      turnInd: document.getElementById('turnInd').textContent,
      concedeDisabled: document.getElementById('btnConcede').disabled,
    };
  });
  check('结束回合后：进入电脑回合，按钮禁用、指示切电脑', preTurn.current === 1 && preTurn.busy === true && preTurn.endDisabled === true && preTurn.concedeDisabled === true && /电脑/.test(preTurn.turnInd), `current=${preTurn.current} busy=${preTurn.busy} ind=${preTurn.turnInd}`);
  await waitMyTurn(page, 8000);
  await sleep(130);
  const afterAI = await page.evaluate(() => {
    const s = window.__pvp.state();
    const lines = s.log;
    const idx = lines.findIndex((l) => l.indexOf('电脑 的回合') >= 0);
    const aiActs = idx >= 0 ? lines.slice(idx + 1).filter((l) => l.indexOf('——') !== 0) : [];
    return {
      phase: s.phase, current: s.current,
      turnInd: document.getElementById('turnInd').textContent,
      turns0: s.players[0].turnsTaken, turns1: s.players[1].turnsTaken,
      aiActs,
      logUI: [...document.querySelectorAll('#logBox .lline')].map((x) => x.textContent),
      logCore: s.log.length,
      endDisabled: document.getElementById('btnEndTurn').disabled,
      concedeDisabled: document.getElementById('btnConcede').disabled,
      oppHand: s.players[1].handCount,
      oppHandUI: document.querySelector('#oppChips .chip[data-k="hand"] .chipval').textContent,
      hp: [s.players[0].hp, s.players[1].hp],
    };
  });
  check('等待 AI 结束 → 回到自己回合（回合计数 +1）', afterAI.phase === 'playing' && afterAI.current === 0 && afterAI.turns0 === preTurn.before.turns0 + 1 && afterAI.turns1 === preTurn.before.turns1 + 1, `current=${afterAI.current} turns0=${afterAI.turns0} turns1=${afterAI.turns1}`);
  check('回合指示更新为「你的回合」，结束回合/认输恢复可点', afterAI.turnInd.includes('你的回合') && afterAI.endDisabled === false && afterAI.concedeDisabled === false, afterAI.turnInd);
  check('AI 有行动（电脑回合日志里有出牌/结算行）', afterAI.aiActs.length >= 1, afterAI.aiActs.join(' / ').slice(0, 120));
  check('AI 回合后对手手牌数 UI 与核心一致', afterAI.oppHandUI === String(afterAI.oppHand), `UI=${afterAI.oppHandUI} core=${afterAI.oppHand}`);
  check('AI 回合后日志渲染与 stateFor 一致', afterAI.logUI.length === afterAI.logCore, `ui=${afterAI.logUI.length} core=${afterAI.logCore}`);
  await page.screenshot({ path: path.join(SHOTS, 'pvp-battle.png') });

  // ---------- 打完整局（循环：出能出的牌 → 处理福袋 → 结束回合） ----------
  let turnsPlayed = 0;
  let cardsPlayed = 0;
  let guardLoop = 0;
  let toastChecked = false, toastOk = false, toastText = '';
  let pendingEndDisabledSeen = null;
  while (turnsPlayed < 60 && guardLoop++ < 500) {
    const st = await page.evaluate(() => ({ s: window.__pvp.state(), busy: window.__pvp.aiBusy() }));
    if (st.s.phase === 'ended') break;
    if (st.busy) { await sleep(90); continue; }
    if (st.s.current !== 0) { await sleep(90); continue; }
    if (st.s.pending && st.s.pending.player === 0) {
      await page.evaluate(() => { const b = document.querySelector('#discoverGrid .dchoice'); if (b) b.click(); });
      await sleep(50);
      continue;
    }
    const turn = await page.evaluate(() => {
      const P = window.__pvp;
      let played = 0;
      let blocked = new Set();
      let toastMsg = null, toastShown = false, pendDisabled = null;
      for (let n = 0; n < 40; n++) {
        const s = P.state();
        if (s.phase !== 'playing' || s.current !== 0) break;
        if (s.pending) {
          if (s.pending.player === 0) {
            if (pendDisabled === null) pendDisabled = document.getElementById('btnEndTurn').disabled;
            const b = document.querySelector('#discoverGrid .dchoice');
            if (b) { b.click(); continue; }
          }
          break;
        }
        const cards = [...document.querySelectorAll('#hand .card')];
        if (!cards.length) break;
        let idx = -1;
        for (let i = 0; i < cards.length; i++) {
          if (blocked.has(i)) continue;
          const def = DuelCore.CARD[cards[i].dataset.id];
          if (def && def.cost <= s.players[0].energy) { idx = i; break; }
        }
        if (idx < 0) {
          const dis = cards.find((c) => c.classList.contains('disabled'));
          if (dis && toastMsg === null) {
            dis.click();
            const t = document.getElementById('toast');
            toastMsg = t.textContent;
            toastShown = t.classList.contains('show');
          }
          break;
        }
        const before = {
          hand: s.players[0].hand.length, energy: s.players[0].energy, log: s.log.length,
          hp1: s.players[1].hp, shield1: s.players[1].shield,
        };
        cards[idx].click();
        const s2 = P.state();
        const changed = s2.phase !== 'playing' || !!s2.pending || s2.log.length !== before.log ||
          s2.players[0].hand.length !== before.hand || s2.players[0].energy !== before.energy ||
          s2.players[1].hp !== before.hp1 || s2.players[1].shield !== before.shield1;
        if (changed) { played++; blocked = new Set(); }
        else blocked.add(idx);
      }
      return { played, toastMsg, toastShown, pendDisabled };
    });
    cardsPlayed += turn.played;
    if (!toastChecked && turn.toastMsg !== null) {
      toastChecked = true;
      toastOk = turn.toastShown && /力气不够/.test(turn.toastMsg);
      toastText = turn.toastMsg;
    }
    if (turn.pendDisabled !== null && pendingEndDisabledSeen === null) pendingEndDisabledSeen = turn.pendDisabled;
    const phaseNow = await page.evaluate(() => window.__pvp.state().phase);
    if (phaseNow === 'ended') continue;
    const didEnd = await page.evaluate(() => { const b = document.getElementById('btnEndTurn'); if (b.disabled) return false; b.click(); return true; });
    if (!didEnd) { await sleep(70); continue; }
    turnsPlayed++;
    await waitMyTurn(page, 10000);
    await sleep(35);
  }
  const fin = await page.evaluate(() => {
    const s = window.__pvp.state();
    return {
      phase: s.phase, winner: s.winner,
      hp: [s.players[0].hp, s.players[1].hp],
      modalShown: !document.getElementById('resultModal').classList.contains('hidden'),
      title: document.getElementById('resTitle').textContent,
      sub: document.getElementById('resSub').textContent,
      stats: document.getElementById('resStats').textContent,
      againText: document.getElementById('btnAgain').textContent,
      homeText: document.getElementById('btnResultHome').textContent,
      deckText: document.getElementById('btnResultDeck').textContent,
      endDisabled: document.getElementById('btnEndTurn').disabled,
    };
  });
  check('打完整局（循环出牌+结束回合，≤60 回合）到结算', fin.phase === 'ended' && fin.winner !== null, `出牌 ${cardsPlayed} 张 / 结束回合 ${turnsPlayed} 次 / winner=${fin.winner} / hp=${fin.hp.join(' : ')} ${fin.sub}`);
  check('结算浮层：胜负与 winner 一致，含 再来一局/返回首页/编辑卡组', fin.modalShown && fin.title.includes(fin.winner === 0 ? '胜利' : '失败') && fin.againText.includes('再来一局') && fin.homeText.includes('返回首页') && fin.deckText.includes('编辑卡组'), `${fin.title} | ${fin.stats}`);
  if (toastChecked) check('费用不够的手牌加灰仍可点 → toast 显示 core 中文报错', toastOk, toastText);
  else note('本局没有在费用不足时点到灰牌（toast 报错未触发）');
  if (pendingEndDisabledSeen !== null) check('福袋 pending 时「结束回合」禁用', pendingEndDisabledSeen === true, 'disabled=' + pendingEndDisabledSeen);
  else note('默认卡组没有开福袋（福袋 pending 另用机推荐卡组专项验证）');

  // ---------- 再来一局 / 认输 / 返回首页 ----------
  await page.evaluate(() => document.getElementById('btnAgain').click());
  await sleep(220);
  const again = await page.evaluate(() => {
    const s = window.__pvp.state();
    return {
      phase: s.phase, current: s.current, hand: s.players[0].hand.length,
      modalHidden: document.getElementById('resultModal').classList.contains('hidden'),
      turnInd: document.getElementById('turnInd').textContent,
      seed: window.__pvp.seed(),
    };
  });
  check('结算「再来一局」→ 新对局开始（新种子）', again.phase === 'playing' && again.current === 0 && again.hand === 2 && again.modalHidden && again.turnInd.includes('你的回合'), `seed=${again.seed} hand=${again.hand}`);
  await page.evaluate(() => document.getElementById('btnConcede').click());
  await sleep(150);
  const conceded = await page.evaluate(() => {
    const s = window.__pvp.state();
    return {
      phase: s.phase, winner: s.winner,
      title: document.getElementById('resTitle').textContent,
      sub: document.getElementById('resSub').textContent,
      modalShown: !document.getElementById('resultModal').classList.contains('hidden'),
      endDisabled: document.getElementById('btnEndTurn').disabled,
      concedeDisabled: document.getElementById('btnConcede').disabled,
    };
  });
  check('「认输」→ 结算显示失败、按钮禁用', conceded.phase === 'ended' && conceded.winner === 1 && conceded.modalShown && conceded.title.includes('失败') && conceded.sub.includes('认输') && conceded.endDisabled === true && conceded.concedeDisabled === true, `${conceded.title} | ${conceded.sub}`);
  await page.evaluate(() => document.getElementById('btnResultHome').click());
  await sleep(150);
  const backHome = await page.evaluate(() => ({
    screen: window.__pvp.screen(),
    homeVisible: !document.getElementById('home').classList.contains('hidden'),
    state: window.__pvp.state(),
    battleHidden: document.getElementById('battle').classList.contains('hidden'),
  }));
  check('结算「返回首页」→ 回到首页', backHome.screen === 'home' && backHome.homeVisible && backHome.battleHidden && backHome.state === null, `screen=${backHome.screen}`);

  // ---------- 卡组仓库 ----------
  const summaryBefore = await page.evaluate(() => document.getElementById('homeDeckSummary').textContent);
  const nameBefore = await page.evaluate(() => document.getElementById('homeDeckName').textContent);
  await page.evaluate(() => document.getElementById('btnEditDeck').click());
  await sleep(160);
  const d0 = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll('#deckGrid .dtile')];
    return {
      screen: window.__pvp.screen(),
      visible: !document.getElementById('deck').classList.contains('hidden'),
      countText: document.getElementById('deckCount').textContent.replace(/\s+/g, ''),
      statusText: document.getElementById('deckStatus').textContent,
      footText: document.getElementById('deckFootStatus').textContent,
      tiles: tiles.length,
      counts: tiles.map((t) => t.querySelector('.dcount').textContent),
      inN: tiles.filter((t) => t.classList.contains('in')).length,
      filters: [...document.querySelectorAll('#deckFilters .dfbtn')].map((b) => b.textContent),
      recs: [...document.querySelectorAll('.recbtn')].map((b) => b.textContent),
      doneDisabled: document.getElementById('btnDeckDone').disabled,
      maxText: tiles.every((t) => /每张最多 2/.test(t.textContent)),
      minusAtX0Disabled: tiles.filter((t) => t.querySelector('.dcount').textContent === 'x0').every((t) => t.querySelector('.dminus').disabled),
      plusAtX2Disabled: tiles.filter((t) => t.querySelector('.dcount').textContent === 'x2').every((t) => t.querySelector('.dplus').disabled),
      x0AtMinusDisabledN: tiles.filter((t) => t.querySelector('.dcount').textContent === 'x0').length,
    };
  });
  check('卡组仓库：60 张全列出、默认 30/30（27 格有牌，3 格 x2）、合法、完成可点', d0.screen === 'deck' && d0.visible && d0.tiles === 60 && d0.inN === 27 && d0.countText === '已选30/30' && /合法/.test(d0.statusText) && d0.doneDisabled === false, `tiles=${d0.tiles} in=${d0.inN} ${d0.countText} | ${d0.footText}`);
  check('卡组仓库：筛选 全部/爆/守/机/岁、推荐 爆/守/机/岁、每张最多 2 文案', d0.filters.join('/') === '全部/爆/守/机/岁' && d0.recs.join('/') === '爆/守/机/岁' && d0.maxText, d0.filters.join('/') + ' | ' + d0.recs.join('/'));
  check('卡组仓库：x0 时减禁点、x2 时加禁点', d0.minusAtX0Disabled && d0.plusAtX2Disabled, `x0=${d0.x0AtMinusDisabledN} 格`);
  await page.screenshot({ path: path.join(SHOTS, 'pvp-deck.png') });

  await page.evaluate(() => document.querySelector('#deckFilters .dfbtn[data-filter="bao"]').click());
  await sleep(80);
  const d1 = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll('#deckGrid .dtile')];
    return {
      n: tiles.length,
      allBao: tiles.every((t) => t.dataset.school === 'bao'),
      counts: tiles.map((t) => t.querySelector('.dcount').textContent),
      selFilter: document.querySelector('#deckFilters .dfbtn.sel') ? document.querySelector('#deckFilters .dfbtn.sel').textContent : null,
    };
  });
  check('点「爆」筛选后 15 格全是爆', d1.n === 15 && d1.allBao && d1.selFilter === '爆', `n=${d1.n} counts=${d1.counts.join(',')}`);

  await page.evaluate(() => { document.querySelector('#deckGrid .dtile .dplus').click(); });
  await sleep(60);
  const d2 = await page.evaluate(() => ({
    count0: document.querySelector('#deckGrid .dtile .dcount').textContent,
    status: document.getElementById('deckStatus').textContent,
    foot: document.getElementById('deckFootStatus').textContent,
    countText: document.getElementById('deckCount').textContent.replace(/\s+/g, ''),
    doneDisabled: document.getElementById('btnDeckDone').disabled,
  }));
  check('点＋：x1→x2、已选 31/30、提示多了 1 张、完成禁用', d2.count0 === 'x2' && d2.countText === '已选31/30' && /多了 1 张/.test(d2.status + d2.foot) && d2.doneDisabled === true, d2.foot);
  await page.evaluate(() => {
    document.querySelector('#deckFilters .dfbtn[data-filter="all"]').click();
    const t = [...document.querySelectorAll('#deckGrid .dtile')].find((x) => x.dataset.school === 'shou' && x.querySelector('.dcount').textContent === 'x1');
    t.querySelector('.dminus').click();
  });
  await sleep(60);
  const d3 = await page.evaluate(() => ({
    status: document.getElementById('deckStatus').textContent,
    foot: document.getElementById('deckFootStatus').textContent,
    countText: document.getElementById('deckCount').textContent.replace(/\s+/g, ''),
    doneDisabled: document.getElementById('btnDeckDone').disabled,
    shouZero: [...document.querySelectorAll('#deckGrid .dtile[data-school="shou"]')].filter((t) => t.querySelector('.dcount').textContent === 'x0').length,
  }));
  check('减一张守 → 已选 30/30 合法、完成可点', d3.countText === '已选30/30' && /合法/.test(d3.status) && d3.foot.includes('已选 30 / 30') && d3.doneDisabled === false && d3.shouZero === 1, d3.foot);

  await page.evaluate(() => document.getElementById('btnDeckDone').click());
  await sleep(140);
  const homeAfter = await page.evaluate(() => ({
    screen: window.__pvp.screen(),
    summary: document.getElementById('homeDeckSummary').textContent,
    name: document.getElementById('homeDeckName').textContent,
    stored: (() => { try { const arr = JSON.parse(localStorage.getItem('niancard.pvpDeck')); return { len: arr.length, valid: DuelCore.validateDeck(arr).ok }; } catch (e) { return { len: -1, valid: false, err: e.message }; } })(),
  }));
  check('「完成」保存回首页：摘要变化（爆 16 · 守 14）、localStorage 30 张合法', homeAfter.screen === 'home' && homeAfter.summary !== summaryBefore && homeAfter.summary.includes('爆 16') && homeAfter.summary.includes('守 14') && homeAfter.stored.len === 30 && homeAfter.stored.valid === true, `${summaryBefore} → ${homeAfter.summary}（${homeAfter.name}）`);

  await page.evaluate(() => document.getElementById('btnEditDeck').click());
  await sleep(110);
  const d4 = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll('#deckGrid .dtile')];
    return {
      countText: document.getElementById('deckCount').textContent.replace(/\s+/g, ''),
      x2N: tiles.filter((t) => t.querySelector('.dcount').textContent === 'x2').length,
      zeroShou: tiles.filter((t) => t.dataset.school === 'shou' && t.querySelector('.dcount').textContent === 'x0').length,
      doneDisabled: document.getElementById('btnDeckDone').disabled,
    };
  });
  check('重开仓库：读到已保存的 30/30（含 4 张 x2、1 张守 x0）', d4.countText === '已选30/30' && d4.x2N === 4 && d4.zeroShou === 1 && d4.doneDisabled === false, `x2=${d4.x2N} 守x0=${d4.zeroShou}`);

  await page.evaluate(() => document.getElementById('btnDeckDefault').click());
  await sleep(70);
  const d5 = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll('#deckGrid .dtile')];
    const defCounts = {};
    DuelCore.DEFAULT_DECK.forEach((id) => { defCounts[id] = (defCounts[id] || 0) + 1; });
    return {
      countText: document.getElementById('deckCount').textContent.replace(/\s+/g, ''),
      foot: document.getElementById('deckFootStatus').textContent,
      doneDisabled: document.getElementById('btnDeckDone').disabled,
      tiles: tiles.length,
      allDefault: tiles.every((t) => t.querySelector('.dcount').textContent === 'x' + (defCounts[t.dataset.id] || 0)),
      zeros: tiles.filter((t) => ['ji', 'sui'].includes(t.dataset.school)).every((t) => t.querySelector('.dcount').textContent === 'x0'),
      selFilter: document.querySelector('#deckFilters .dfbtn.sel') ? document.querySelector('#deckFilters .dfbtn.sel').textContent : null,
    };
  });
  check('「恢复默认」→ 回到默认卡组（爆 15 + 守 15，含 3 张 x2）、机/岁 x0、30/30 合法', d5.countText === '已选30/30' && d5.tiles === 60 && d5.allDefault && d5.zeros && d5.doneDisabled === false && d5.selFilter === '全部', d5.foot);

  await page.evaluate(() => document.querySelector('.recbtn[data-school="ji"]').click());
  await sleep(70);
  // 推荐卡组的构成以核心的 recommendDeck 为准（当前核心是「本派 15 张各 1 + 通用攻防底子 15 张」）
  const d6 = await page.evaluate(() => {
    const rec = DuelCore.recommendDeck('ji');
    const cnt = { bao: 0, shou: 0, ji: 0, sui: 0 };
    rec.forEach((id) => { cnt[DuelCore.CARD[id].school]++; });
    const expectStatus = '✓ 卡组合法 ｜ ' + DuelCore.SCHOOLS.map((s) => s.tag + ' ' + cnt[s.id]).join(' · ');
    const recCnt = {};
    rec.forEach((id) => { recCnt[id] = (recCnt[id] || 0) + 1; });
    const tiles = [...document.querySelectorAll('#deckGrid .dtile')];
    return {
      tiles: tiles.length,
      allJi: tiles.every((t) => t.dataset.school === 'ji'),
      gridMatchRec: tiles.every((t) => t.querySelector('.dcount').textContent === 'x' + (recCnt[t.dataset.id] || 0)),
      countText: document.getElementById('deckCount').textContent.replace(/\s+/g, ''),
      status: document.getElementById('deckStatus').textContent,
      expectStatus,
      doneDisabled: document.getElementById('btnDeckDone').disabled,
      selFilter: document.querySelector('#deckFilters .dfbtn.sel') ? document.querySelector('#deckFilters .dfbtn.sel').textContent : null,
    };
  });
  check('「按流派推荐（机）」→ 筛选 15 格机派牌、逐张张数与 recommendDeck(ji) 一致、30/30 合法', d6.tiles === 15 && d6.allJi && d6.gridMatchRec && d6.countText === '已选30/30' && d6.status === d6.expectStatus && d6.doneDisabled === false && d6.selFilter === '机', `${d6.status} | 逐张一致=${d6.gridMatchRec}`);

  await page.evaluate(() => document.getElementById('btnDeckDone').click());
  await sleep(130);
  const jiHome = await page.evaluate(() => {
    const rec = DuelCore.recommendDeck('ji');
    const cnt = { bao: 0, shou: 0, ji: 0, sui: 0 };
    rec.forEach((id) => { cnt[DuelCore.CARD[id].school]++; });
    const expectSummary = DuelCore.SCHOOLS.map((s) => s.tag + ' ' + cnt[s.id]).join(' · ') + ' ｜ 30 张';
    const storedOk = (() => {
      try {
        const a = JSON.parse(localStorage.getItem('niancard.pvpDeck')).slice().sort();
        const b = rec.slice().sort();
        return a.length === b.length && a.every((x, i) => x === b[i]);
      } catch (e) { return false; }
    })();
    return {
      screen: window.__pvp.screen(),
      name: document.getElementById('homeDeckName').textContent,
      summary: document.getElementById('homeDeckSummary').textContent,
      expectSummary, storedOk,
    };
  });
  check('保存「机」推荐卡组 → 首页显示「推荐卡组 · 机 · 机关」，摘要与 localStorage 都等于 recommendDeck(ji)', jiHome.screen === 'home' && jiHome.name.includes('推荐卡组') && jiHome.name.includes('机') && jiHome.summary === jiHome.expectSummary && jiHome.storedOk, `${jiHome.name} | ${jiHome.summary}`);

  await page.evaluate(() => document.getElementById('btnEditDeck').click());
  await sleep(110);
  await page.evaluate(() => document.getElementById('btnDeckClear').click());
  await sleep(70);
  const d7 = await page.evaluate(() => ({
    countText: document.getElementById('deckCount').textContent.replace(/\s+/g, ''),
    status: document.getElementById('deckStatus').textContent,
    foot: document.getElementById('deckFootStatus').textContent,
    doneDisabled: document.getElementById('btnDeckDone').disabled,
    inN: document.querySelectorAll('#deckGrid .dtile.in').length,
  }));
  check('「清空」→ 0/30、还差 30 张、完成禁用', d7.countText === '已选0/30' && d7.doneDisabled === true && /还差 30 张/.test(d7.status) && d7.inN === 0, d7.foot);

  await page.evaluate(() => document.getElementById('btnDeckDefault').click());
  await sleep(70);
  await page.evaluate(() => document.getElementById('btnDeckDone').click());
  await sleep(130);
  const homeBack = await page.evaluate(() => ({
    screen: window.__pvp.screen(),
    summary: document.getElementById('homeDeckSummary').textContent,
    name: document.getElementById('homeDeckName').textContent,
  }));
  check('「恢复默认」+「完成」→ 首页摘要回到初始', homeBack.screen === 'home' && homeBack.summary === summaryBefore && homeBack.name === nameBefore, homeBack.summary);

  // ---------- 福袋三选一（机推荐卡组 + 固定种子 7：开局手牌 luckybag, cake） ----------
  await page.evaluate(() => document.getElementById('btnEditDeck').click());
  await sleep(110);
  await page.evaluate(() => document.querySelector('.recbtn[data-school="ji"]').click());
  await sleep(70);
  await page.evaluate(() => document.getElementById('btnDeckDone').click());
  await sleep(120);
  const jiSaved = await page.evaluate(() => ({
    screen: window.__pvp.screen(),
    name: document.getElementById('homeDeckName').textContent,
    ok: (() => {
      try {
        const a = JSON.parse(localStorage.getItem('niancard.pvpDeck')).slice().sort();
        const b = DuelCore.recommendDeck('ji').slice().sort();
        return a.length === b.length && a.every((x, i) => x === b[i]);
      } catch (e) { return false; }
    })(),
  }));
  check('（种子专项准备）已保存机推荐卡组', jiSaved.screen === 'home' && jiSaved.name.includes('推荐卡组') && jiSaved.ok === true, `${jiSaved.name} | ${jiSaved.summary || ''}`);

  await page.goto(PAGE_URL + '?seed=7', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__pvp && window.__pvp.screen() === 'home', { timeout: 8000 });
  await sleep(150);
  await page.evaluate(() => document.getElementById('btnStart').click());
  await page.waitForFunction(() => window.__pvp.screen() === 'battle' && window.__pvp.state(), { timeout: 5000 });
  await sleep(120);
  const preDisc = await page.evaluate(() => {
    const s = window.__pvp.state();
    return { hand: s.players[0].hand.map((id) => id), seed: window.__pvp.seed(), hasBag: !!document.querySelector('#hand .card[data-id="luckybag"]') };
  });
  check('机推荐卡组 + ?seed=7：开局手牌含「开福袋」', preDisc.hasBag && preDisc.seed === 7, preDisc.hand.join(','));
  if (preDisc.hasBag) {
    await page.evaluate(() => document.querySelector('#hand .card[data-id="luckybag"]').click());
    await sleep(130);
    const pend = await page.evaluate(() => {
      const s = window.__pvp.state();
      const choices = [...document.querySelectorAll('#discoverGrid .dchoice')];
      return {
        pending: s.pending,
        modalShown: !document.getElementById('discoverModal').classList.contains('hidden'),
        n: choices.length,
        names: choices.map((c) => c.querySelector('.dname').textContent),
        descLens: choices.map((c) => (c.querySelector('.ddesc').textContent || '').length),
        endDisabled: document.getElementById('btnEndTurn').disabled,
        turnInd: document.getElementById('turnInd').textContent,
        hand: s.players[0].hand.length, energy: s.players[0].energy,
      };
    });
    check('开福袋 → pending 三选一面板（3 张牌名+描述）', !!(pend.pending && pend.pending.player === 0 && pend.pending.options.length === 3) && pend.modalShown && pend.n === 3 && pend.names.every(Boolean) && pend.descLens.every((n) => n > 0), pend.names.join(' / '));
    check('福袋 pending：「结束回合」禁用、回合指示提示选牌', pend.endDisabled === true && pend.turnInd.includes('福袋'), pend.turnInd);
    await page.evaluate(() => document.querySelector('#discoverGrid .dchoice').click());
    await sleep(130);
    const afterDisc = await page.evaluate(() => {
      const s = window.__pvp.state();
      return {
        pending: s.pending, hand: s.players[0].hand.length,
        modalHidden: document.getElementById('discoverModal').classList.contains('hidden'),
        endDisabled: document.getElementById('btnEndTurn').disabled,
        logTail: s.log.slice(-2),
      };
    });
    check('点选福袋 → pending 清除、加入手牌、结束回合恢复', afterDisc.pending === null && afterDisc.hand === pend.hand + 1 && afterDisc.modalHidden && afterDisc.endDisabled === false, `hand ${pend.hand}→${afterDisc.hand} | ${afterDisc.logTail.join(' / ')}`);
  }

  // ---------- 照妖镜（机推荐卡组 + 固定种子 15：AI 回合后手里有 mirror 且 AI 有手牌） ----------
  await page.goto(PAGE_URL + '?seed=15', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__pvp && window.__pvp.screen() === 'home', { timeout: 8000 });
  await sleep(150);
  await page.evaluate(() => document.getElementById('btnStart').click());
  await page.waitForFunction(() => window.__pvp.screen() === 'battle' && window.__pvp.state(), { timeout: 5000 });
  await sleep(110);
  await page.evaluate(() => { const b = document.getElementById('btnEndTurn'); if (!b.disabled) b.click(); });
  await waitMyTurn(page, 8000);
  await sleep(130);
  const preMirror = await page.evaluate(() => {
    const s = window.__pvp.state();
    return {
      hasMirror: !!document.querySelector('#hand .card[data-id="mirror"]'),
      hand: s.players[0].hand.map((id) => id),
      aiHand: s.players[1].handCount,
      aiHandState: s.players[1].hand,
      revealHidden: document.getElementById('oppReveal').classList.contains('hidden'),
    };
  });
  check('机推荐卡组 + ?seed=15：AI 回合后手里有「照妖镜」且对手有手牌、对手手牌未展示', preMirror.hasMirror && preMirror.aiHand > 0 && preMirror.aiHandState === null && preMirror.revealHidden === true, `hand=${preMirror.hand.join(',')} aiHand=${preMirror.aiHand}`);
  if (preMirror.hasMirror && preMirror.aiHand > 0) {
    await page.evaluate(() => document.querySelector('#hand .card[data-id="mirror"]').click());
    await sleep(130);
    const reveal = await page.evaluate(() => {
      const s = window.__pvp.state();
      const box = document.getElementById('oppReveal');
      const minis = [...box.querySelectorAll('.rmini')];
      return {
        aiHandState: s.players[1].hand,
        aiHandNames: s.players[1].hand ? s.players[1].hand.map((id) => DuelCore.CARD[id].name) : null,
        shown: !box.classList.contains('hidden'),
        miniN: minis.length,
        names: minis.map((m) => m.textContent.replace(/^\d+/, '')),
        boxText: box.textContent,
        cardsInHand: document.querySelectorAll('#hand .card').length,
        coreHand: s.players[0].hand.length,
      };
    });
    check('点击「照妖镜」→ 对手区展示其手牌（数量与牌名来自 stateFor）', reveal.shown && Array.isArray(reveal.aiHandState) && reveal.miniN === reveal.aiHandState.length && reveal.miniN > 0 && Array.isArray(reveal.aiHandNames) && reveal.names.join(',') === reveal.aiHandNames.join(','), `revealed=${reveal.names.join(' / ')} core=${reveal.aiHandNames ? reveal.aiHandNames.join(' / ') : 'null'}`);
    check('照妖镜后手牌渲染同步（镜子已打出）', reveal.cardsInHand === reveal.coreHand, `hand=${reveal.cardsInHand}`);
  }
  // 从这局退出：认输 → 返回首页
  await page.evaluate(() => document.getElementById('btnConcede').click());
  await sleep(130);
  await page.evaluate(() => document.getElementById('btnResultHome').click());
  await sleep(130);

  // 还原默认卡组（页面收尾状态干净）
  await page.evaluate(() => document.getElementById('btnEditDeck').click());
  await sleep(110);
  await page.evaluate(() => document.getElementById('btnDeckDefault').click());
  await sleep(60);
  await page.evaluate(() => document.getElementById('btnDeckDone').click());
  await sleep(110);

  // ============================================================
  // 二、手机 390×844
  // ============================================================
  const m = await browser.newPage();
  watch(m, 'mobile');
  await m.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await m.goto(PAGE_URL, { waitUntil: 'load' });
  await m.evaluate(() => { try { localStorage.clear(); } catch (e) { /* ignore */ } });
  await m.reload({ waitUntil: 'load' });
  await m.waitForFunction(() => window.__pvp && window.__pvp.screen() === 'home', { timeout: 8000 });
  await sleep(220);

  const mHome = await m.evaluate(() => {
    const R = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }; };
    const inside = (r) => !!r && r.l >= -1 && r.r <= innerWidth + 1 && r.t >= -1 && r.b <= innerHeight + 1;
    return {
      sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight,
      start: inside(R('#btnStart')), edit: inside(R('#btnEditDeck')), solo: inside(R('#linkSolo')),
      rStart: R('#btnStart'), rEdit: R('#btnEditDeck'), rSolo: R('#linkSolo'),
    };
  });
  check('手机 390×844 首页：不横向溢出', mHome.sw <= mHome.iw + 1, `scrollWidth=${mHome.sw} innerWidth=${mHome.iw} scrollHeight=${mHome.sh}`);
  check('手机 390×844 首页：开始/编辑/单机链接在视口内', mHome.start && mHome.edit && mHome.solo, `start=${JSON.stringify(mHome.rStart)} edit=${JSON.stringify(mHome.rEdit)} solo=${JSON.stringify(mHome.rSolo)}`);
  await m.screenshot({ path: path.join(SHOTS, 'pvp-m-home.png') });

  // ---------- 手机卡组仓库 ----------
  await m.evaluate(() => document.getElementById('btnEditDeck').click());
  await sleep(220);
  const mDeck = await m.evaluate(() => {
    const R = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }; };
    const inside = (r, vh) => !!r && r.l >= -1 && r.r <= innerWidth + 1 && r.t >= -1 && r.b <= (vh === undefined ? innerHeight : vh) + 1;
    const tiles = [...document.querySelectorAll('#deckGrid .dtile')];
    const trects = tiles.map((t) => { const r = t.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right) }; });
    const btnTiles = [...document.querySelectorAll('#deckGrid .dtile button')].map((b) => { const r = b.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right) }; });
    return {
      sw: document.documentElement.scrollWidth, iw: innerWidth,
      back: inside(R('#btnDeckBack')), done: inside(R('#btnDeckDone')), clear: inside(R('#btnDeckClear')), def: inside(R('#btnDeckDefault')),
      filterBar: inside(R('#deckFilters')),
      tilesInside: trects.every((r) => r.l >= -1 && r.r <= innerWidth + 1),
      btnTilesInside: btnTiles.every((r) => r.l >= -1 && r.r <= innerWidth + 1),
      tileCols: (() => { const first = tiles[0].getBoundingClientRect(); return tiles.filter((t) => Math.abs(t.getBoundingClientRect().top - first.top) < 2).length; })(),
      rDone: R('#btnDeckDone'), rBack: R('#btnDeckBack'),
    };
  });
  check('手机 390×844 卡组仓库：不横向溢出、卡片与按钮都在屏宽内', mDeck.sw <= mDeck.iw + 1 && mDeck.tilesInside && mDeck.btnTilesInside, `sw=${mDeck.sw} iw=${mDeck.iw} 列数=${mDeck.tileCols}`);
  check('手机 390×844 卡组仓库：返回/状态栏/完成/清空/恢复默认在视口内', mDeck.back && mDeck.done && mDeck.clear && mDeck.def && mDeck.filterBar, `back=${JSON.stringify(mDeck.rBack)} done=${JSON.stringify(mDeck.rDone)}`);
  await m.screenshot({ path: path.join(SHOTS, 'pvp-m-deck.png') });
  // 滚到底：最后一格不被固定底栏遮住
  await m.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await sleep(200);
  const mDeckBottom = await m.evaluate(() => {
    const tiles = [...document.querySelectorAll('#deckGrid .dtile')];
    const last = tiles[tiles.length - 1].getBoundingClientRect();
    const foot = document.querySelector('.deckfoot').getBoundingClientRect();
    const done = document.getElementById('btnDeckDone').getBoundingClientRect();
    return { lastBottom: Math.round(last.bottom), footTop: Math.round(foot.top), doneBottom: Math.round(done.bottom), ih: innerHeight };
  });
  check('手机 390×844 卡组仓库：滚到底后最后一格在底栏之上、完成按钮在视口内', mDeckBottom.lastBottom <= mDeckBottom.footTop + 1 && mDeckBottom.doneBottom <= mDeckBottom.ih + 1, JSON.stringify(mDeckBottom));

  // ---------- 手机对战 ----------
  await m.evaluate(() => window.scrollTo(0, 0));
  await m.evaluate(() => document.getElementById('btnDeckBack').click());
  await sleep(120);
  await m.evaluate(() => document.getElementById('btnStart').click());
  await m.waitForFunction(() => window.__pvp.screen() === 'battle' && window.__pvp.state(), { timeout: 5000 });
  await sleep(160);
  // 出一张牌（若弹福袋就选第一张），再结束回合等 AI 行动，得到有内容的中局画面
  await m.evaluate(() => { const c = document.querySelector('#hand .card'); if (c) c.click(); });
  await sleep(110);
  const mDiscOpen = await m.evaluate(() => !document.getElementById('discoverModal').classList.contains('hidden'));
  if (mDiscOpen) { await m.evaluate(() => document.querySelector('#discoverGrid .dchoice').click()); await sleep(110); }
  await m.evaluate(() => { const b = document.getElementById('btnEndTurn'); if (!b.disabled) b.click(); });
  await waitMyTurn(m, 8000);
  await sleep(140);
  const mBat = await m.evaluate(() => {
    const R = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }; };
    const inside = (r) => !!r && r.l >= -1 && r.r <= innerWidth + 1 && r.t >= -1 && r.b <= innerHeight + 1;
    const cards = [...document.querySelectorAll('#hand .card')];
    const firstCard = cards.length ? R('#hand .card') : null;
    const handR = R('#hand');
    const s = window.__pvp.state();
    return {
      sw: document.documentElement.scrollWidth, iw: innerWidth, ih: innerHeight,
      end: inside(R('#btnEndTurn')), concede: inside(R('#btnConcede')), hand: inside(handR), turnInd: inside(R('#turnInd')),
      oppZone: inside(R('#oppZone')), meZone: inside(R('#meZone')), log: inside(R('#logBox')),
      firstCard: firstCard ? (firstCard.l >= -1 && firstCard.b <= innerHeight + 1 && firstCard.r <= innerWidth + 1) : false,
      hands: cards.length, handScrollable: handR ? (document.getElementById('hand').scrollWidth > document.getElementById('hand').clientWidth) : false,
      handOffscreenCards: cards.filter((c) => { const r = c.getBoundingClientRect(); return r.r > innerWidth + 1; }).length,
      rEnd: R('#btnEndTurn'), rConcede: R('#btnConcede'), rHand: handR,
      turnIndText: document.getElementById('turnInd').textContent,
      cur: s.current, phase: s.phase,
    };
  });
  check('手机 390×844 对战：不横向溢出', mBat.sw <= mBat.iw + 1, `sw=${mBat.sw} iw=${mBat.iw} 手牌=${mBat.hands} 张（屏外 ${mBat.handOffscreenCards} 张，手牌区横向滚动）`);
  check('手机 390×844 对战：结束回合/认输/回合指示/手牌区/对手区/自己区都在视口内', mBat.end && mBat.concede && mBat.hand && mBat.turnInd && mBat.oppZone && mBat.meZone && mBat.log && mBat.firstCard, `end=${JSON.stringify(mBat.rEnd)} concede=${JSON.stringify(mBat.rConcede)} hand=${JSON.stringify(mBat.rHand)}`);
  check('手机 390×844 对战：中局回到自己回合', mBat.phase === 'playing' && mBat.cur === 0 && mBat.turnIndText.includes('你的回合'), mBat.turnIndText);
  await m.screenshot({ path: path.join(SHOTS, 'pvp-m-battle.png') });

  check('全程无 console error / pageerror / 资源加载失败', errors.length === 0, errors.slice(0, 6).join(' | '));
} catch (e) {
  fatal = e;
  console.log('FATAL  ' + (e && e.stack ? e.stack : e));
} finally {
  const pass = results.filter((r) => r.ok).length;
  const fail = results.length - pass;
  console.log('\n===== 汇总 =====');
  console.log(`PASS ${pass} / FAIL ${fail} / 共 ${results.length}`);
  if (fail) {
    console.log('FAIL 项：');
    results.filter((r) => !r.ok).forEach((r) => console.log('  - ' + r.name + (r.detail ? '  [' + r.detail + ']' : '')));
  }
  if (fatal) console.log('脚本中断：' + (fatal.message || fatal));
  try { await browser.close(); } catch (e) { /* ignore */ }
  process.exit(fail || fatal ? 1 : 0);
}
