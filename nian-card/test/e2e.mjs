// 年兽牌 E2E：puppeteer-core + 本机 Chrome（跑本地临时静态服务，不碰任何外部网络）
// 运行：node test/e2e.mjs（先在仓库根目录 npm install；浏览器路径可用 CHROME_PATH 覆盖）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const shots = path.join(root, 'shots');
fs.mkdirSync(shots, { recursive: true });

const { puppeteer, CHROME } = await import('./ui/_browser.mjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail !== undefined ? '  [' + detail + ']' : ''));
}

// ---- 临时静态服务 ----
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const f = path.resolve(root, '.' + p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}/index.html`;

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--force-device-scale-factor=1'],
});

const allErrors = [];
async function newPage(viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.on('pageerror', (e) => allErrors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') allErrors.push('console: ' + m.text()); });
  page.on('requestfailed', (r) => allErrors.push('reqfail: ' + r.url()));
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__niancard && window.__niancard.state(), { timeout: 8000 });
  return page;
}
const st = (page) => page.evaluate(() => window.__niancard.state());

try {
  // ============ 手机竖屏 390×844 ============
  const m = await newPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await m.evaluate(() => localStorage.clear());
  await m.reload({ waitUntil: 'load' });
  await m.waitForFunction(() => window.__niancard && window.__niancard.state(), { timeout: 8000 });
  let s = await st(m);
  check('手机：首屏 overlay=start', s && s.overlay === 'start', JSON.stringify(s && s.overlay));
  check('手机：人数按钮 1–4', (await m.evaluate(() => document.querySelectorAll('#playersSwitch .pbtn').length)) === 4);
  check('手机：默认 1 人', await m.evaluate(() => document.querySelector('#playersSwitch .pbtn.active').dataset.p) === '1');
  check('手机：首页选关初始 1 关', (await m.evaluate(() => document.querySelectorAll('#levelRow .lvbtn').length)) === 1);
  check('手机：首页成就计数 0/20', (await m.evaluate(() => document.getElementById('achCount').textContent.trim())) === '0/20');
  check('手机：首页说明写「抢岁」', (await m.evaluate(() => document.querySelector('#startScreen .sub').textContent)).includes('抢岁'));
  const mOverflow = await m.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight }));
  check('手机：页面无横向溢出', mOverflow.sw <= mOverflow.iw + 1 && mOverflow.sh <= mOverflow.ih + 1, JSON.stringify(mOverflow));
  await m.screenshot({ path: path.join(shots, 'm-start.png') });

  await m.click('#btnStart');
  await sleep(250);
  s = await st(m);
  check('手机：开始 → playing', s.phase === 'playing' && s.overlay === 'none' && s.level === 1, JSON.stringify([s.phase, s.overlay, s.level]));
  check('手机：单人第 1 年 凶气 40、倒计时 11', s.boss.maxHp === 40 && s.boss.hp === 40 && s.deadline === 11, `hp=${s.boss.hp}/${s.boss.maxHp} dl=${s.deadline}`);
  check('手机：开局手牌 4、力气 3、灯火 40、岁 0', s.players[0].hand.length === 4 && s.players[0].energy === 3 && s.players[0].hp === 40 && s.players[0].score === 0, JSON.stringify([s.players[0].hand.length, s.players[0].energy, s.players[0].hp, s.players[0].score]));
  check('手机：年兽候选意图 2 张、未翻开', s.boss.candidates.length === 2 && s.boss.revealed === false && s.boss.intent.type === s.boss.candidates[s.boss.realIndex].type && s.boss.candidates[0].type !== s.boss.candidates[1].type, JSON.stringify(s.boss.candidates.map(c => c.type)));
  check('手机：候选 DOM 2 条「？」', (await m.evaluate(() => document.querySelectorAll('#bossIntent .intent').length)) === 2 && (await m.evaluate(() => document.getElementById('bossIntent').textContent)).includes('？'));
  check('手机：HUD 凶气文本 40 / 40', (await m.evaluate(() => document.getElementById('bossHpText').textContent.trim())) === '40 / 40');
  check('手机：手牌 DOM 4 张、队伍 1 张', (await m.evaluate(() => document.querySelectorAll('#hand .card').length)) === 4 && (await m.evaluate(() => document.querySelectorAll('#teamList .tcard').length)) === 1);
  await m.screenshot({ path: path.join(shots, 'm-play.png') });

  // 置一张确定的手牌：鞭炮 → 红纸（单人自动自己）；把意图强制成拍击 P1→ 结束回合
  await m.evaluate(() => { window.__niancard.setHand(['firecracker', 'redpaper', 'cake']); window.__niancard.forceIntent('swipe', 0); });
  await m.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s = await st(m);
  check('手机：点手牌打出鞭炮 → 凶气 40→36、P1 岁 4', s.boss.hp === 36 && s.players[0].energy === 2 && s.players[0].hand.length === 2 && s.players[0].score === 4, `hp=${s.boss.hp} e=${s.players[0].energy} score=${s.players[0].score}`);
  check('手机：日志写「打出 鞭炮」', (await m.evaluate(() => document.getElementById('logZone').textContent)).includes('鞭炮'));
  await m.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s = await st(m);
  check('手机：单人红纸自动给自己 +5 盾', s.players[0].shield === 5 && s.players[0].energy === 1, `shield=${s.players[0].shield} e=${s.players[0].energy}`);
  await m.screenshot({ path: path.join(shots, 'm-shield.png') });

  await m.click('#btnEnd');
  await sleep(300);
  s = await st(m);
  check('手机：结束回合 → 年兽拍击被盾挡住、进入第 2 轮', s.round === 2 && s.turn === 0 && s.players[0].hp === 40 && s.stats.blocked === 5, `r=${s.round} hp=${s.players[0].hp} blocked=${s.stats.blocked}`);
  check('手机：挡 5 点 → P1 岁 4+5=9', s.players[0].score === 9, `score=${s.players[0].score}`);
  check('手机：新回合盾清空、手牌 4、力气 3、新候选未翻开', s.players[0].shield === 0 && s.players[0].hand.length === 4 && s.players[0].energy === 3 && s.boss.revealed === false && s.boss.candidates.length === 2, JSON.stringify([s.players[0].shield, s.players[0].hand.length, s.players[0].energy]));
  check('手机：HUD 回合/倒计时文本', (await m.evaluate(() => document.getElementById('roundTag').textContent.trim() + ' / ' + document.getElementById('yearTag').textContent.trim())) === '第 2 轮 · 剩 10 轮 / 第 1 年', await m.evaluate(() => document.getElementById('roundTag').textContent.trim()));
  check('手机：玩家卡显示 岁 9', (await m.evaluate(() => document.querySelector('#teamList .tscore').textContent.trim())) === '岁 9', await m.evaluate(() => document.querySelector('#teamList .tscore').textContent.trim()));

  // 强制赢 → 结算、3 星、成就、存档
  await m.evaluate(() => window.__niancard.winNow());
  await sleep(250);
  s = await st(m);
  check('赢：凶气归零 → phase=won', s.phase === 'won', s.phase);
  await sleep(1100);
  s = await st(m);
  const mStars = await m.evaluate(() => document.getElementById('endStars').textContent.trim());
  const mAch = await m.evaluate(() => document.getElementById('endAch').textContent.trim());
  const mEndStats = await m.evaluate(() => document.getElementById('endStats').textContent.trim());
  check('赢：结算浮层出现', s.overlay === 'end' && (await m.evaluate(() => document.getElementById('endTitle').textContent)) === '年兽被吓跑啦！', s.overlay);
  check('赢：无伤 → 3 星', mStars === '★★★', mStars);
  check('赢：结算有统计与岁数', mEndStats.includes('张牌') && mEndStats.includes('凶气') && mEndStats.includes('灯火') && mEndStats.includes('岁数'), mEndStats.slice(0, 60));
  check('赢：新成就 初战告捷/无伤守岁', mAch.includes('初战告捷') && mAch.includes('无伤守岁'), mAch);
  const mSave = await m.evaluate(() => ({ stars: JSON.parse(localStorage.getItem('niancard.stars') || '{}'), profile: JSON.parse(localStorage.getItem('niancard.profile') || '{}') }));
  check('赢：星级存进 niancard.stars["1"]["1"]=3', !!(mSave.stars['1'] && mSave.stars['1']['1'] === 3), JSON.stringify(mSave.stars));
  check('赢：成就存进 niancard.profile', !!(mSave.profile.unlocked && mSave.profile.unlocked['first-win'] && mSave.profile.unlocked['nohurt']), JSON.stringify(mSave.profile.unlocked));
  await m.screenshot({ path: path.join(shots, 'm-end-win.png') });

  // 回首页：解锁第 2 年、★、成就计数
  await m.click('#btnHome');
  await sleep(200);
  s = await st(m);
  check('回首页：overlay=start', s.overlay === 'start');
  check('回首页：解锁第 2 年', (await m.evaluate(() => document.querySelectorAll('#levelRow .lvbtn').length)) === 2);
  check('回首页：第 1 年显示 ★★★', (await m.evaluate(() => document.querySelector('#levelRow .lvbtn[data-lv="1"] .lvstars').textContent)) === '★★★');
  check('回首页：成就计数 2/20', (await m.evaluate(() => document.getElementById('achCount').textContent.trim())) === '2/20', await m.evaluate(() => document.getElementById('achCount').textContent.trim()));
  // 成就墙
  await m.click('#btnAch');
  await sleep(150);
  s = await st(m);
  check('成就墙：能打开且 20 条', s.overlay === 'ach' && (await m.evaluate(() => document.querySelectorAll('#achList .achitem').length)) === 20, s.overlay);
  check('成就墙：已得 2 条', (await m.evaluate(() => document.querySelectorAll('#achList .achitem.got').length)) === 2);
  await m.screenshot({ path: path.join(shots, 'm-ach.png') });
  await m.click('#btnAchClose');
  await sleep(150);
  s = await st(m);
  check('成就墙：关闭回到首页', s.overlay === 'start');
  await m.close();

  // ============ 桌面 1280×800：多人抢岁轮流 ============
  const d = await newPage({ width: 1280, height: 800, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  const dOv = await d.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight }));
  check('桌面：页面无横向/纵向溢出', dOv.sw <= dOv.iw + 1 && dOv.sh <= dOv.ih + 1, JSON.stringify(dOv));
  const dApp = await d.evaluate(() => { const r = document.getElementById('app').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  check('桌面：app 居中且在视口内', dApp.x >= 0 && dApp.y >= 0 && dApp.x + dApp.w <= 1281 && dApp.y + dApp.h <= 801, JSON.stringify(dApp));

  await d.click('#playersSwitch .pbtn[data-p="2"]');
  await sleep(120);
  check('桌面：切到 2 人 → 按钮激活', await d.evaluate(() => document.querySelector('#playersSwitch .pbtn.active').dataset.p) === '2');
  check('桌面：2 人进度独立（选关 1 关）', (await d.evaluate(() => document.querySelectorAll('#levelRow .lvbtn').length)) === 1);
  check('桌面：说明文字变成 2 人抢岁', (await d.evaluate(() => document.getElementById('modeDesc').textContent)).includes('2 人') && (await d.evaluate(() => document.getElementById('modeDesc').textContent)).includes('抢岁'), await d.evaluate(() => document.getElementById('modeDesc').textContent));
  await d.click('#btnStart');
  await sleep(250);
  s = await st(d);
  check('双人：开局 2 福娃、凶气 72', s.playerCount === 2 && s.players.length === 2 && s.boss.maxHp === 72 && s.boss.hp === 72, `n=${s.players.length} hp=${s.boss.maxHp}`);
  check('双人：P1 手牌 3、P2 手牌 0', s.players[0].hand.length === 3 && s.players[1].hand.length === 0, JSON.stringify([s.players[0].hand.length, s.players[1].hand.length]));
  check('双人：队伍 DOM 2 张、P1 高亮', (await d.evaluate(() => document.querySelectorAll('#teamList .tcard').length)) === 2 && (await d.evaluate(() => document.querySelector('#teamList .tcard.active').dataset.p)) === '0');
  check('双人：轮到 P1 文本', (await d.evaluate(() => document.getElementById('turnTag').textContent.trim())) === '轮到 P1');
  await d.screenshot({ path: path.join(shots, 'd-multi.png') });

  // 红纸/年糕要选队友：给 P2 置 20 血，P1 打年糕 → P1 +3 岁
  await d.evaluate(() => { window.__niancard.setPlayerHp(1, 20); window.__niancard.setHand(['cake']); });
  await d.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s = await st(d);
  check('双人：点年糕进入选目标模式', s.selected === 0 && (await d.evaluate(() => document.querySelectorAll('#teamList .tcard.targetable').length)) === 2 && !(await d.evaluate(() => document.getElementById('targetHint').classList.contains('hidden'))), `selected=${s.selected}`);
  check('双人：目标提示写「福娃」', (await d.evaluate(() => document.getElementById('targetHint').textContent)).includes('福娃'));
  await d.screenshot({ path: path.join(shots, 'd-target.png') });
  await d.click('#teamList .tcard[data-p="1"]');
  await sleep(150);
  s = await st(d);
  check('双人：年糕给 P2 → P2 20→23、P1 +3 岁', s.players[1].hp === 23 && s.players[0].hp === 30 && s.stats.healedOther === 3 && s.stats.cardsPlayed === 1 && s.players[0].score === 3, `p2=${s.players[1].hp} healedOther=${s.stats.healedOther} score=${s.players[0].score}`);
  await d.click('#btnEnd');
  await sleep(250);
  s = await st(d);
  check('双人：结束 P1 回合 → 轮到 P2', s.turn === 1 && s.round === 1 && s.players[1].energy === 3 && s.players[1].hand.length === 3, `turn=${s.turn} round=${s.round} p2energy=${s.players[1].energy}`);
  check('双人：轮到 P2 文本 + 手牌 DOM 3 张', (await d.evaluate(() => document.getElementById('turnTag').textContent.trim())) === '轮到 P2' && (await d.evaluate(() => document.querySelectorAll('#hand .card').length)) === 3);
  await d.evaluate(() => window.__niancard.setHand(['firecracker']));
  await d.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s = await st(d);
  check('双人：P2 鞭炮 → 年兽 72→68、P2 +4 岁', s.boss.hp === 68 && s.stats.cardsPlayed === 2 && s.players[1].score === 4, `hp=${s.boss.hp} cards=${s.stats.cardsPlayed} score=${s.players[1].score}`);
  await d.click('#btnEnd');
  await sleep(300);
  s = await st(d);
  check('双人：结束 P2 → 年兽出手 → 第 2 轮回到 P1', s.round === 2 && s.turn === 0 && s.players[0].energy === 3 && s.boss.revealed === false, `round=${s.round} turn=${s.turn}`);
  await d.screenshot({ path: path.join(shots, 'd-round2.png') });

  // 窃岁：只能选对手，不能选自己
  await d.evaluate(() => { window.__niancard.game.players[0].energy = 5; window.__niancard.setScore(1, 5); window.__niancard.setHand(['steal']); window.__niancard.render(); });
  await d.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s = await st(d);
  const stealTargets = await d.evaluate(() => Array.from(document.querySelectorAll('#teamList .tcard.targetable')).map(x => x.dataset.p));
  check('窃岁：点牌进入选对手（只有 P2 可点）', s.selected === 0 && stealTargets.join(',') === '1', `selected=${s.selected} targets=${stealTargets.join(',')}`);
  check('窃岁：目标提示写「对手」', (await d.evaluate(() => document.getElementById('targetHint').textContent)).includes('对手'));
  await d.screenshot({ path: path.join(shots, 'd-steal.png') });
  await d.click('#teamList .tcard[data-p="1"]');
  await sleep(150);
  s = await st(d);
  check('窃岁：P2 5 岁→3、P1 3 岁→5', s.players[1].score === 3 && s.players[0].score === 5 && s.players[0].energy === 4, `p2=${s.players[1].score} p1=${s.players[0].score} e=${s.players[0].energy}`);
  check('窃岁：日志写「偷走」', (await d.evaluate(() => document.getElementById('logZone').textContent)).includes('偷走'));

  // 绊脚：不能选自己；选 P2 后下回合力气 3-1=2
  await d.evaluate(() => window.__niancard.setHand(['trip']));
  await d.click('#hand .card[data-idx="0"]');
  await sleep(150);
  await d.click('#teamList .tcard[data-p="0"]');
  await sleep(150);
  s = await st(d);
  check('绊脚：点自己无效（仍选中、未扣力气）', s.selected === 0 && s.players[0].energy === 4 && s.players[1].energyPenalty === 0, `sel=${s.selected} e=${s.players[0].energy}`);
  await d.click('#teamList .tcard[data-p="1"]');
  await sleep(150);
  s = await st(d);
  check('绊脚：P2 被绊 → 下回合力气 -1', s.players[1].energyPenalty === 1 && s.players[0].energy === 3 && s.players[0].score === 6, `pen=${s.players[1].energyPenalty} e=${s.players[0].energy} sc=${s.players[0].score}`);

  // 照妖镜：0 费翻开真意图
  await d.evaluate(() => window.__niancard.setHand(['mirror']));
  await d.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s = await st(d);
  check('照妖镜：翻开真意图、不花力气', s.boss.revealed === true && s.players[0].energy === 3 && s.players[0].score === 6, `rev=${s.boss.revealed} e=${s.players[0].energy} sc=${s.players[0].score}`);
  check('照妖镜：DOM 出现 1 个 ✔真、1 个 ✘假', (await d.evaluate(() => document.querySelectorAll('#bossIntent .intent.real').length)) === 1 && (await d.evaluate(() => document.querySelectorAll('#bossIntent .intent.fake').length)) === 1 && (await d.evaluate(() => document.getElementById('bossIntent').textContent)).includes('✔'));
  check('照妖镜：日志写「翻开真意图」', (await d.evaluate(() => document.getElementById('logZone').textContent)).includes('翻开真意图'));
  await d.screenshot({ path: path.join(shots, 'd-reveal.png') });

  // 引祸：单体重击 → 目标改打指定对手
  await d.evaluate(() => { window.__niancard.forceIntent('swipe', 0); window.__niancard.setHand(['divert']); });
  await d.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s = await st(d);
  check('引祸：点牌进入选对手', s.selected === 0 && (await d.evaluate(() => document.querySelectorAll('#teamList .tcard.targetable').length)) === 1, `selected=${s.selected}`);
  await d.click('#teamList .tcard[data-p="1"]');
  await sleep(150);
  s = await st(d);
  check('引祸：拍击目标 0→1、翻开、耗 2 力气', s.boss.intent.type === 'swipe' && s.boss.intent.target === 1 && s.boss.revealed === true && s.players[0].energy === 1, JSON.stringify(s.boss.intent) + ' e=' + s.players[0].energy);

  // 倒计时：到 deadline 轮年兽行动后 → 年兽进村、全员输
  await d.evaluate(() => { const g = window.__niancard.game; g.round = g.deadline; window.__niancard.render(); });
  await d.click('#btnEnd');
  await sleep(200);
  s = await st(d);
  check('倒计时：P1 结束 → P2 回合，绊脚生效力气 2', s.turn === 1 && s.players[1].energy === 2 && s.players[1].energyPenalty === 0, `turn=${s.turn} e=${s.players[1].energy}`);
  await d.click('#btnEnd');
  await sleep(1100);
  s = await st(d);
  const dLoseTitle = await d.evaluate(() => document.getElementById('endTitle').textContent);
  check('倒计时：到点年兽进村 → 输、结算出现', s.phase === 'lost' && s.overlay === 'end' && dLoseTitle === '年兽进村了……', `${s.phase} / ${dLoseTitle}`);
  await d.screenshot({ path: path.join(shots, 'd-lose.png') });

  // 回首页 → 开 2 人局 → 岁数高的当岁王
  await d.click('#btnHome');
  await sleep(200);
  await d.click('#btnStart');
  await sleep(250);
  await d.evaluate(() => { window.__niancard.setScore(0, 9); window.__niancard.setScore(1, 3); window.__niancard.winNow(); });
  await sleep(1200);
  s = await st(d);
  const dWinSub = await d.evaluate(() => document.getElementById('endSub').textContent);
  const dWinAch = await d.evaluate(() => document.getElementById('endAch').textContent);
  const dWinStats = await d.evaluate(() => document.getElementById('endStats').textContent);
  check('双人通关：岁王 P1（9 岁 vs 3 岁）', s.phase === 'won' && s.overlay === 'end' && dWinSub.includes('岁王 P1'), dWinSub);
  check('双人通关：结算岁数带 👑', dWinStats.includes('👑 P1') && dWinStats.includes('岁数'), dWinStats.slice(0, 70));
  check('双人通关：解锁 岁王/并肩守岁', dWinAch.includes('岁王') && dWinAch.includes('并肩守岁'), dWinAch);
  await d.screenshot({ path: path.join(shots, 'd-win.png') });

  await d.click('#btnHome');
  await sleep(200);
  await d.click('#btnAch');
  await sleep(150);
  check('桌面：成就墙 20 条', (await d.evaluate(() => document.querySelectorAll('#achList .achitem').length)) === 20);
  await d.screenshot({ path: path.join(shots, 'd-ach.png') });
  await d.close();

  // ============ v3 新牌：场地 / 装备 / 陷阱 / 条件牌（桌面新页） ============
  const v = await newPage({ width: 1280, height: 800, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  await v.click('#btnStart');
  await sleep(250);
  await v.evaluate(() => { window.__niancard.game.players[0].energy = 9; window.__niancard.render(); });
  await v.evaluate(() => window.__niancard.setHand(['lanternst', 'firecracker', 'openfire']));
  check('v3：手牌带类别徽标（场/攻/条）',
    (await v.evaluate(() => Array.from(document.querySelectorAll('#hand .card .ccat')).map(x => x.textContent).join(','))) === '场,攻,条',
    await v.evaluate(() => Array.from(document.querySelectorAll('#hand .card .ccat')).map(x => x.textContent).join(',')));
  check('v3：卡片 data-cat 对应类别', (await v.evaluate(() => Array.from(document.querySelectorAll('#hand .card')).map(x => x.dataset.cat).join(','))) === '场,攻,条');
  // 场地
  await v.evaluate(() => window.__niancard.setHand(['lanternst']));
  await v.click('#hand .card[data-idx="0"]');
  await sleep(150);
  let s3 = await st(v);
  check('v3：打出灯笼街 → 场地栏显示灯笼街', s3.field && s3.field.id === 'lanternst' && (await v.evaluate(() => document.getElementById('fieldBar').textContent)).includes('灯笼街'), JSON.stringify(s3.field));
  check('v3：场地日志写「摆下场地」', (await v.evaluate(() => document.getElementById('logZone').textContent)).includes('摆下场地'));
  // 装备：桃木剑
  await v.evaluate(() => window.__niancard.setHand(['sword']));
  await v.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s3 = await st(v);
  check('v3：桃木剑进装备区、队伍卡显示 🗡', s3.players[0].equip === 'sword' && (await v.evaluate(() => document.querySelector('#teamList .tstate').textContent)).includes('🗡'), JSON.stringify(s3.players[0].equip));
  // 条件牌：开门炮 条件成立 → 8 伤
  await v.evaluate(() => window.__niancard.setHand(['openfire']));
  await v.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s3 = await st(v);
  check('v3：开门炮条件成立 → 年兽 −8', s3.boss.hp === 32 && s3.stats.condPasses === 1, `hp=${s3.boss.hp} condPasses=${s3.stats.condPasses}`);
  check('v3：条件日志写「条件成立」', (await v.evaluate(() => document.getElementById('logZone').textContent)).includes('条件成立'));
  // 先打鞭炮（桃木剑 +1 → 5 伤），再打开门炮 条件不成 → 2 伤（两次都清 schoolUsed：v3 段只测旧效果，不叠流派联动词）
  await v.evaluate(() => { window.__niancard.setHand(['firecracker']); window.__niancard.game.players[0].schoolUsed = {}; });
  await v.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s3 = await st(v);
  check('v3：桃木剑后鞭炮 4+1=5 伤', s3.boss.hp === 27, s3.boss.hp);
  await v.evaluate(() => { window.__niancard.setHand(['openfire']); window.__niancard.game.players[0].schoolUsed = {}; });
  await v.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s3 = await st(v);
  check('v3：开门炮条件不成 → 年兽 −2', s3.boss.hp === 25 && s3.stats.condPasses === 1, `hp=${s3.boss.hp}`);
  check('v3：条件日志写「条件不成」', (await v.evaluate(() => document.getElementById('logZone').textContent)).includes('条件不成'));
  await v.screenshot({ path: path.join(shots, 'v3-field-cond.png') });
  // 灯笼街在下一轮开始时全体 +1 盾
  await v.evaluate(() => { window.__niancard.setHand([]); window.__niancard.forceIntent('charge'); });
  await v.click('#btnEnd');
  await sleep(300);
  s3 = await st(v);
  check('v3：第 2 轮开始灯笼街给 P1 +1 盾', s3.round === 2 && s3.players[0].shield === 1, `r=${s3.round} shield=${s3.players[0].shield}`);
  check('v3：场地跨轮保留', s3.field && s3.field.id === 'lanternst');
  // 换场地：祠堂替换灯笼街
  await v.evaluate(() => window.__niancard.setHand(['shrine']));
  await v.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s3 = await st(v);
  check('v3：换场地 → 祠堂，日志写「替换」', s3.field && s3.field.id === 'shrine' && (await v.evaluate(() => document.getElementById('logZone').textContent)).includes('替换'), JSON.stringify(s3.field));
  // 陷阱：爆竹陷盖进陷阱区、队伍卡显示 🕸1
  await v.evaluate(() => window.__niancard.setHand(['trap_fire']));
  await v.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s3 = await st(v);
  check('v3：爆竹陷盖进陷阱区（🕸1）', s3.players[0].traps.length === 1 && (await v.evaluate(() => document.querySelector('#teamList .tstate').textContent)).includes('🕸1'), JSON.stringify(s3.players[0].traps));
  check('v3：陷阱日志写「埋下一张陷阱」', (await v.evaluate(() => document.getElementById('logZone').textContent)).includes('埋下一张陷阱'));
  // 陷阱上限 2：塞满后陷阱牌变灰、点了不生效
  await v.evaluate(() => { window.__niancard.setTraps(0, ['trap_fire', 'trap_snare']); window.__niancard.setHand(['trap_sub']); window.__niancard.game.players[0].energy = 5; window.__niancard.render(); });
  check('v3：陷阱区满 → 手牌陷阱变灰', await v.evaluate(() => document.querySelector('#hand .card').classList.contains('disabled')));
  await v.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s3 = await st(v);
  check('v3：陷阱区满 → 点陷阱不生效', s3.players[0].traps.length === 2 && s3.players[0].hand.length === 1, `traps=${s3.players[0].traps.length} hand=${s3.players[0].hand.length}`);
  // 陷阱触发：年兽拍击打到 P1 → 爆竹陷反击 5 伤，P1 掉 5 血
  await v.evaluate(() => { const p = window.__niancard.game.players[0]; p.shield = 0; window.__niancard.setTraps(0, ['trap_fire']); window.__niancard.setHand([]); window.__niancard.forceIntent('swipe', 0); window.__niancard.render(); });
  await v.click('#btnEnd');
  await sleep(300);
  s3 = await st(v);
  check('v3：爆竹陷触发 → 年兽 −5、P1 掉 5 灯火', s3.boss.hp === 20 && s3.players[0].hp === 35 && s3.players[0].traps.length === 0, `hp=${s3.boss.hp} p1=${s3.players[0].hp} traps=${s3.players[0].traps.length}`);
  check('v3：陷阱打出的伤害计岁（P1 岁 20）', s3.players[0].score === 20, s3.players[0].score);
  await v.screenshot({ path: path.join(shots, 'v3-trap.png') });
  await v.close();

  // ============ v4：卡组仓库（桌面 1280×800） ============
  const dp = await newPage({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await dp.evaluate(() => localStorage.removeItem('niancard.decks'));
  await dp.reload({ waitUntil: 'load' });
  await dp.waitForFunction(() => window.__niancard && window.__niancard.state(), { timeout: 8000 });
  let s4 = await st(dp);
  const deckCountText = () => dp.evaluate(() => document.getElementById('deckCount').textContent.trim());
  check('v4：开始页有卡组仓库按钮，显示默认 32 张', s4.overlay === 'start' && (await deckCountText()) === '默认 32 张', await deckCountText());
  await dp.click('#btnDeck');
  await sleep(150);
  s4 = await st(dp);
  check('v4：点卡组仓库 → overlay=deck', s4.overlay === 'deck');
  check('v4：单人卡组仓库 44 个牌格、6 个对手/反制/空城计牌灰', (await dp.evaluate(() => document.querySelectorAll('#deckGrid .dtile').length)) === 44 && (await dp.evaluate(() => document.querySelectorAll('#deckGrid .dtile.disabled').length)) === 6);
  const status0 = await dp.evaluate(() => document.getElementById('deckStatus').textContent);
  check('v4：打开时默认 32 张已选', status0.includes('已选 32') && (await dp.evaluate(() => document.querySelectorAll('#deckGrid .dtile.in').length)) === 32, status0);
  await dp.screenshot({ path: path.join(shots, 'v4-deck.png') });
  // 类别筛选：攻 7 张
  await dp.click('#deckFilters .dfbtn[data-cat="攻"]');
  await sleep(120);
  check('v4：筛选「攻」→ 7 张，全是攻', (await dp.evaluate(() => document.querySelectorAll('#deckGrid .dtile').length)) === 7 && (await dp.evaluate(() => [...document.querySelectorAll('#deckGrid .dccat')].every(x => x.textContent === '攻'))));
  // 加鞭炮：1→2；第 3 次被拒并提示
  await dp.click('#deckGrid .dtile[data-id="firecracker"]');
  await sleep(120);
  check('v4：点鞭炮 +1（2 张，33 张）', (await dp.evaluate(() => document.getElementById('deckStatus').textContent)).includes('已选 33') && (await dp.evaluate(() => document.querySelector('#deckGrid .dtile[data-id="firecracker"] .dcount').textContent)) === '×2');
  await dp.click('#deckGrid .dtile[data-id="firecracker"]');
  await sleep(120);
  check('v4：第 3 张点击被拒 + toast', (await dp.evaluate(() => document.querySelector('#deckGrid .dtile[data-id="firecracker"] .dcount').textContent)) === '×2' && (await dp.evaluate(() => document.getElementById('toast').textContent)).includes('最多带 2 张'));
  // 减号 −1
  await dp.click('#deckGrid .dtile[data-id="firecracker"] .dminus');
  await sleep(120);
  check('v4：点减号回到 1 张（32 张）', (await dp.evaluate(() => document.querySelector('#deckGrid .dtile[data-id="firecracker"] .dcount').textContent)) === '×1' && (await dp.evaluate(() => document.getElementById('deckStatus').textContent)).includes('已选 32'));
  // 清空 → 警告 + 0 张
  await dp.click('#btnDeckClear');
  await sleep(120);
  check('v4：清空 → 0 张 + 警告显示', (await dp.evaluate(() => document.getElementById('deckStatus').textContent)).includes('已选 0') && (await dp.evaluate(() => !document.getElementById('deckWarn').classList.contains('hidden'))) && (await dp.evaluate(() => document.querySelectorAll('#deckGrid .dtile.in').length)) === 0);
  // 恢复默认 → 28 张、警告消失、localStorage 清掉
  await dp.click('#btnDeckDefault');
  await sleep(120);
  await dp.click('#deckFilters .dfbtn[data-cat="全部"]');
  await sleep(120);
  check('v4：恢复默认 → 32 张/无警告/存档删除', (await dp.evaluate(() => document.querySelectorAll('#deckGrid .dtile.in').length)) === 32 && (await dp.evaluate(() => document.getElementById('deckWarn').classList.contains('hidden'))) && (await dp.evaluate(() => localStorage.getItem('niancard.decks') === null || !JSON.parse(localStorage.getItem('niancard.decks')).solo)));
  // 自选 24 张 → 完成 → 开始 → 用自定义卡组
  const custom24 = ['firecracker', 'double', 'rocket', 'kick', 'thunder', 'rain', 'borrow', 'redpaper', 'cake', 'door', 'spring', 'money'].flatMap(x => [x, x]);
  await dp.evaluate((ids) => window.__niancard.setDeck(ids), custom24);
  await sleep(120);
  check('v4：自定义 24 张 → 状态合法', (await dp.evaluate(() => document.getElementById('deckStatus').textContent)).includes('已选 24') && (await dp.evaluate(() => document.getElementById('deckWarn').classList.contains('hidden'))));
  await dp.click('#btnDeckClose');
  await sleep(150);
  check('v4：完成后回开始页并显示「自定义 24 张」', (await st(dp)).overlay === 'start' && (await deckCountText()) === '自定义 24 张', await deckCountText());
  await dp.click('#btnStart');
  await sleep(300);
  s4 = await st(dp);
  check('v4：开局用了自定义卡组（custom=true、24 张）', s4.phase === 'playing' && s4.deck && s4.deck.custom === true && s4.deck.ids.length === 24, JSON.stringify(s4.deck && { c: s4.deck.custom, n: s4.deck.ids.length }));
  const pool24 = await dp.evaluate(() => { const p = window.__niancard.game.players[0]; return p.hand.length + p.drawPile.length + p.discard.length + p.traps.length; });
  check('v4：牌堆总数 = 24（手牌+牌库+弃牌）', pool24 === 24, pool24);
  check('v4：localStorage 存了 solo 24 张', await dp.evaluate(() => { try { return JSON.parse(localStorage.getItem('niancard.decks')).solo.length === 24; } catch (e) { return false; } }));
  // 刷新后仍记得自定义卡组
  await dp.reload({ waitUntil: 'load' });
  await dp.waitForFunction(() => window.__niancard && window.__niancard.state(), { timeout: 8000 });
  check('v4：刷新后开始页显示「自定义 24 张」', (await deckCountText()) === '自定义 24 张', await deckCountText());
  // 双人模式：默认 36 张、没有灰牌、可加绊脚
  await dp.click('#playersSwitch .pbtn[data-p="2"]');
  await sleep(150);
  check('v4：切 2 人 → 默认 42 张', (await deckCountText()) === '默认 42 张', await deckCountText());
  await dp.click('#btnDeck');
  await sleep(150);
  check('v4：双人卡组 44 格、无灰牌', (await dp.evaluate(() => document.querySelectorAll('#deckGrid .dtile').length)) === 44 && (await dp.evaluate(() => document.querySelectorAll('#deckGrid .dtile.disabled').length)) === 0);
  await dp.click('#deckGrid .dtile[data-id="trip"]');
  await sleep(120);
  check('v4：双人可带绊脚（×2）', (await dp.evaluate(() => document.querySelector('#deckGrid .dtile[data-id="trip"] .dcount').textContent)) === '×2');
  await dp.screenshot({ path: path.join(shots, 'v4-deck-desktop.png') });
  // 不合格卡组（单人清空）→ 开局回退默认并提示
  await dp.click('#btnDeckClose');
  await sleep(150);
  await dp.evaluate(() => { localStorage.setItem('niancard.decks', JSON.stringify({ solo: [] })); });
  await dp.reload({ waitUntil: 'load' });
  await dp.waitForFunction(() => window.__niancard && window.__niancard.state(), { timeout: 8000 });
  check('v4：不合格存档 → 按钮显示 ⚠ 不合格', (await deckCountText()).includes('不合格'), await deckCountText());
  await dp.click('#btnStart');
  await sleep(300);
  s4 = await st(dp);
  check('v4：不合格卡组 → 开局回退默认 32 张', s4.phase === 'playing' && s4.deck && s4.deck.custom === false && s4.deck.ids.length === 32, JSON.stringify(s4.deck && { c: s4.deck.custom, n: s4.deck.ids.length }));
  await dp.close();

  // 手机卡组仓库：390×844 不横向溢出、能滚动看到底部按钮
  const dm = await newPage({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await dm.evaluate(() => localStorage.removeItem('niancard.decks'));
  await dm.reload({ waitUntil: 'load' });
  await dm.waitForFunction(() => window.__niancard && window.__niancard.state(), { timeout: 8000 });
  await dm.tap('#btnDeck');
  await sleep(200);
  check('v4：手机点卡组仓库 → overlay=deck', (await st(dm)).overlay === 'deck');
  check('v4：手机无横向溢出', await dm.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await dm.evaluate(() => document.documentElement.scrollWidth + '/' + window.innerWidth));
  const canScroll = await dm.evaluate(() => { const p = document.querySelector('#deckScreen .panel'); return p.scrollHeight > p.clientHeight; });
  await dm.evaluate(() => { const p = document.querySelector('#deckScreen .panel'); p.scrollTop = p.scrollHeight; });
  await sleep(120);
  check('v4：手机面板可滚动到底部按钮', (await dm.evaluate(() => { const r = document.getElementById('btnDeckClose').getBoundingClientRect(); return r.bottom <= window.innerHeight + 1 && r.top >= 0; })), 'scroll=' + canScroll);
  await dm.screenshot({ path: path.join(shots, 'v4-deck-mobile.png') });
  await dm.close();

  // ============ v5 年兽形态（A 案） ============
  const v5 = await newPage({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await v5.evaluate(() => { localStorage.clear(); localStorage.setItem('niancard.stars', JSON.stringify({ '1': { '1': 3, '2': 3, '3': 3 } })); });
  await v5.reload({ waitUntil: 'load' });
  await v5.waitForFunction(() => window.__niancard && window.__niancard.state(), { timeout: 8000 });
  check('v5：首页 4 关（解锁到第 4 年）', (await v5.evaluate(() => document.querySelectorAll('#levelRow .lvbtn').length)) === 4);
  check('v5：第 1 关按钮数据 form=plain', (await v5.evaluate(() => document.querySelector('#levelRow .lvbtn[data-lv="1"]').dataset.form)) === 'plain');
  await v5.click('#levelRow .lvbtn[data-lv="4"]');
  await sleep(150);
  check('v5：选第 4 年 → 按钮 form=armor、title 铁甲年', (await v5.evaluate(() => { const b = document.querySelector('#levelRow .lvbtn[data-lv="4"]'); return b.dataset.form + '|' + b.title; })).includes('armor|铁甲年'));
  const formLine4 = await v5.evaluate(() => document.getElementById('formLine').textContent);
  check('v5：首页形态说明「第 4 年 · 铁甲年：甲硬气薄：每次最多受到 4 点伤害」', formLine4 === '第 4 年 · 铁甲年：甲硬气薄：每次最多受到 4 点伤害', formLine4);
  await v5.screenshot({ path: path.join(shots, 'v5-start-form.png') });
  await v5.click('#btnStart');
  await sleep(350);
  let sv5 = await st(v5);
  check('v5：第 4 年开局 form=armor、凶气 34', sv5.form === 'armor' && sv5.boss.maxHp === 34 && sv5.boss.hp === 34 && sv5.level === 4, `${sv5.form}/${sv5.boss.hp}`);
  check('v5：年兽头顶形态徽章「铁甲年」、规则条', (await v5.evaluate(() => document.getElementById('bossForm').textContent)) === '铁甲年' && (await v5.evaluate(() => document.getElementById('bossRule').textContent)) === '甲硬气薄：每次最多受到 4 点伤害');
  await v5.evaluate(() => { const g = window.__niancard.game; g.players[0].energy = 5; window.__niancard.setHand(['double', 'firecracker']); });
  await sleep(80);
  await v5.click('#hand .card[data-idx="0"]');
  await sleep(150);
  sv5 = await st(v5);
  check('v5：铁甲年双响 9 → 只掉 4（34→30）', sv5.boss.hp === 30 && sv5.players[0].score === 4, `hp=${sv5.boss.hp} sc=${sv5.players[0].score}`);
  check('v5：日志写「铁甲：这一下只受 4 点（原本 9）」', (await v5.evaluate(() => document.getElementById('logZone').textContent)).includes('铁甲：这一下只受 4 点（原本 9）'));
  await v5.click('#hand .card[data-idx="0"]');
  await sleep(150);
  sv5 = await st(v5);
  check('v5：铁甲年鞭炮 4 → 照常掉 4（30→26）', sv5.boss.hp === 26, `hp=${sv5.boss.hp}`);
  await v5.screenshot({ path: path.join(shots, 'v5-armor.png') });

  // 双头年：两个候选都生效；照妖镜翻开显示 ✔主 / ✔副 与副意图半效数值
  await v5.evaluate(() => window.__niancard.start(10, 1));
  await sleep(300);
  sv5 = await st(v5);
  check('v5：第 10 年 form=twin、bothReal=true', sv5.form === 'twin' && sv5.boss.bothReal === true && sv5.boss.candidates.length === 2, JSON.stringify([sv5.form, sv5.boss.bothReal]));
  check('v5：双头年徽章「双头年」、规则条含「半效」', (await v5.evaluate(() => document.getElementById('bossForm').textContent)) === '双头年' && (await v5.evaluate(() => document.getElementById('bossRule').textContent)).includes('半效'));
  await v5.evaluate(() => window.__niancard.forceIntent('swipe', 0));
  await v5.click('#btnEnd');
  await sleep(250);
  sv5 = await st(v5);
  check('v5：双头年 forceIntent(拍击)+副头蓄力 → 只吃主意图 8 伤（40→32）', sv5.players[0].hp === 32 && sv5.round === 2, `hp=${sv5.players[0].hp} r=${sv5.round}`);
  await v5.evaluate(() => {
    const g = window.__niancard.game;
    g.boss.candidates = [{ type: 'swipe', value: 5, target: 0 }, { type: 'roar', value: 4, target: -1 }];
    g.boss.realIndex = 0; g.boss.intent = g.boss.candidates[0]; g.boss.revealed = false;
    window.__niancard.setHand(['mirror']);
  });
  await sleep(80);
  await v5.click('#hand .card[data-idx="0"]');
  await sleep(150);
  const twinDom = await v5.evaluate(() => ({ real: document.querySelectorAll('#bossIntent .intent.real').length, fake: document.querySelectorAll('#bossIntent .intent.fake').length, text: document.getElementById('bossIntent').textContent }));
  check('v5：双头年照妖镜 → 2 个 ✔、0 个 ✘、显示 ✔主 / ✔副', twinDom.real === 2 && twinDom.fake === 0 && twinDom.text.includes('✔主') && twinDom.text.includes('✔副'), twinDom.text);
  check('v5：双头年副意图显示单人 1/3 数值（怒吼 全体·1）', twinDom.text.includes('怒吼 全体·1'), twinDom.text);
  await v5.screenshot({ path: path.join(shots, 'v5-twin.png') });
  await v5.click('#btnEnd');
  await sleep(250);
  sv5 = await st(v5);
  check('v5：双头年结算 → 主拍击 5 + 副怒吼 1/3 效 1（32→26）、进第 3 轮', sv5.players[0].hp === 26 && sv5.round === 3, `hp=${sv5.players[0].hp} r=${sv5.round}`);
  check('v5：日志有「年兽副头」', (await v5.evaluate(() => document.getElementById('logZone').textContent)).includes('年兽副头'));
  await v5.screenshot({ path: path.join(shots, 'v5-twin-turn.png') });

  // 贪吃年（2 人）：每轮结束偷岁数最高者 2 岁、回 2 凶气
  await v5.evaluate(() => window.__niancard.start(7, 2));
  await sleep(300);
  sv5 = await st(v5);
  check('v5：第 7 年 2 人 form=glutton、凶气 97、倒计时 19', sv5.form === 'glutton' && sv5.boss.maxHp === 97 && sv5.deadline === 19, JSON.stringify([sv5.form, sv5.boss.maxHp, sv5.deadline]));
  check('v5：贪吃年规则条', (await v5.evaluate(() => document.getElementById('bossRule').textContent)).includes('偷岁数最高者 2 岁'));
  await v5.evaluate(() => { window.__niancard.setScore(0, 9); window.__niancard.setScore(1, 3); window.__niancard.setBossHp(90); window.__niancard.forceIntent('charge'); });
  await sleep(80);
  await v5.click('#btnEnd');
  await sleep(200);
  sv5 = await st(v5);
  check('v5：贪吃年 P1 结束 → P2 回合、还没偷（岁 9/3、凶气 90）', sv5.turn === 1 && sv5.players[0].score === 9 && sv5.boss.hp === 90, `${sv5.turn}/${sv5.players[0].score}/${sv5.boss.hp}`);
  await v5.click('#btnEnd');
  await sleep(250);
  sv5 = await st(v5);
  check('v5：贪吃年结算 → 偷 P1 2 岁（9→7）、凶气回 2（90→92）', sv5.players[0].score === 7 && sv5.players[1].score === 3 && sv5.boss.hp === 92 && sv5.round === 2, JSON.stringify([sv5.players[0].score, sv5.players[1].score, sv5.boss.hp]));
  check('v5：日志写「贪吃年兽偷走 P1 2 岁，回复 2 凶气」', (await v5.evaluate(() => document.getElementById('logZone').textContent)).includes('贪吃年兽偷走 P1 2 岁，回复 2 凶气'));
  await v5.screenshot({ path: path.join(shots, 'v5-glutton.png') });

  // 短更年 / 平年轮回
  await v5.evaluate(() => window.__niancard.start(13, 1));
  await sleep(250);
  sv5 = await st(v5);
  check('v5：第 13 年 form=short、倒计时 12', sv5.form === 'short' && sv5.deadline === 12, `${sv5.form}/${sv5.deadline}`);
  check('v5：HUD 显示「第 13 年」与剩 12 轮', (await v5.evaluate(() => document.getElementById('yearTag').textContent + '|' + document.getElementById('roundTag').textContent)) === '第 13 年|第 1 轮 · 剩 12 轮');
  check('v5：短更年规则条含「倒计时减半」', (await v5.evaluate(() => document.getElementById('bossRule').textContent)).includes('倒计时减半'));
  await v5.evaluate(() => window.__niancard.start(16, 1));
  await sleep(250);
  sv5 = await st(v5);
  check('v5：第 16 年回平年（form=plain、无规则条、倒计时 26）', sv5.form === 'plain' && sv5.deadline === 26 && (await v5.evaluate(() => document.getElementById('bossRule').textContent)) === '', JSON.stringify([sv5.form, sv5.deadline]));
  await v5.evaluate(() => window.__niancard.start(30, 4));
  await sleep(250);
  sv5 = await st(v5);
  check('v5：第 30 年 4 人 form=short、倒计时 23', sv5.form === 'short' && sv5.deadline === 23, `${sv5.form}/${sv5.deadline}`);
  await v5.close();

  // ============ v6：C 案 反制与可控随机（桌面 1280×800） ============
  const v6 = await newPage({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await v6.evaluate(() => { localStorage.removeItem('niancard.decks'); localStorage.removeItem('niancard.stars'); localStorage.removeItem('niancard.profile'); });
  await v6.reload({ waitUntil: 'load' });
  await v6.waitForFunction(() => window.__niancard && window.__niancard.state(), { timeout: 8000 });
  await v6.evaluate(() => window.__niancard.start(1, 1));
  await sleep(300);
  // 意图候选条件提示
  const hintDom = await v6.evaluate(() => ({ n: document.querySelectorAll('#bossIntent .ihint').length, text: [...document.querySelectorAll('#bossIntent .ihint')].map(x => x.textContent).join(' | ') }));
  check('v6：两张候选意图下各有条件提示', hintDom.n === 2 && hintDom.text.length > 8, hintDom.text);
  // 开福袋三选一
  await v6.evaluate(() => { const g = window.__niancard.game; g.players[0].energy = 5; window.__niancard.setHand(['luckybag', 'sec_charge']); });
  await sleep(80);
  await v6.click('#hand .card[data-idx="0"]');
  await sleep(200);
  let s6 = await st(v6);
  check('v6：开福袋 → overlay=discover、3 张候选', s6.overlay === 'discover' && Array.isArray(s6.players[0].discover) && s6.players[0].discover.length === 3, JSON.stringify(s6.players[0].discover));
  check('v6：discover 面板 3 个按钮', (await v6.evaluate(() => document.querySelectorAll('#discoverGrid .dchoice').length)) === 3);
  await v6.screenshot({ path: path.join(shots, 'v6-discover.png') });
  const pickId = await v6.evaluate(() => document.querySelector('#discoverGrid .dchoice').dataset.id);
  await v6.click('#discoverGrid .dchoice');
  await sleep(200);
  s6 = await st(v6);
  check('v6：选第一张 → 面板关、牌进手牌', s6.overlay === 'none' && s6.players[0].discover === null && s6.players[0].hand.includes(pickId), pickId + ' / ' + JSON.stringify(s6.players[0].hand));
  // 盖牌：截胡炮 → 蓄力结算 −8
  await v6.evaluate(() => { window.__niancard.forceIntent('charge'); window.__niancard.setHand(['sec_charge']); });
  await sleep(80);
  await v6.click('#hand .card[data-idx="0"]');
  await sleep(150);
  s6 = await st(v6);
  check('v6：截胡炮盖进 traps', s6.players[0].traps.length === 1 && s6.players[0].traps[0] === 'sec_charge', JSON.stringify(s6.players[0].traps));
  check('v6：日志写「盖下盖牌」', (await v6.evaluate(() => document.getElementById('logZone').textContent)).includes('盖牌'));
  const hpBefore = s6.boss.hp;
  await v6.click('#btnEnd');
  await sleep(250);
  s6 = await st(v6);
  check('v6：截胡炮触发 → 年兽 −8', s6.boss.hp === hpBefore - 8, `${hpBefore}→${s6.boss.hp}`);
  await v6.screenshot({ path: path.join(shots, 'v6-secret.png') });
  // 反制牌（2 人）：无懈取消窃岁；回敬反偷 1 岁
  await v6.evaluate(() => window.__niancard.start(1, 2));
  await sleep(300);
  await v6.evaluate(() => {
    const g = window.__niancard.game;
    g.players[0].score = 3; g.players[1].score = 2; g.players[0].energy = 5;
    window.__niancard.setHand(['steal']);
    g.players[1].hand = [{ id: 'negate', uid: 880001 }];
  });
  await sleep(80);
  await v6.click('#hand .card[data-idx="0"]');
  await sleep(100);
  await v6.click('.tcard[data-p="1"]');
  await sleep(200);
  s6 = await st(v6);
  check('v6：无懈反制 → 窃岁取消、岁不变、无懈进 P2 弃牌', s6.players[0].score === 3 && s6.players[1].score === 2 && !s6.players[1].hand.includes('negate') && s6.players[1].discard === 1, JSON.stringify([s6.players[0].score, s6.players[1].score, s6.players[1].hand, s6.players[1].discard]));
  check('v6：日志写「反制」', (await v6.evaluate(() => document.getElementById('logZone').textContent)).includes('反制'));
  await v6.evaluate(() => {
    const g = window.__niancard.game;
    g.players[0].score = 3; g.players[1].score = 2; g.players[0].energy = 5;
    window.__niancard.setHand(['trip']);
    g.players[1].hand = [{ id: 'reflect', uid: 880002 }];
  });
  await sleep(80);
  await v6.click('#hand .card[data-idx="0"]');
  await sleep(100);
  await v6.click('.tcard[data-p="1"]');
  await sleep(200);
  s6 = await st(v6);
  check('v6：回敬反制 → 绊脚取消并反偷 1 岁（P1 2 / P2 3）', s6.players[0].score === 2 && s6.players[1].score === 3 && s6.players[0].energyPenalty === 0, JSON.stringify([s6.players[0].score, s6.players[1].score, s6.players[0].energyPenalty]));
  check('v6：日志写「回敬：P2 反偷 P1 1 岁」', (await v6.evaluate(() => document.getElementById('logZone').textContent)).includes('回敬：P2 反偷 P1 1 岁'));
  await v6.close();

  // ============ v7：流派（B 案）（桌面 1280×800） ============
  const v7 = await newPage({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await v7.evaluate(() => { localStorage.removeItem('niancard.decks'); localStorage.removeItem('niancard.stars'); localStorage.removeItem('niancard.profile'); });
  await v7.reload({ waitUntil: 'load' });
  await v7.waitForFunction(() => window.__niancard && window.__niancard.state(), { timeout: 8000 });
  await v7.click('#btnDeck');
  await sleep(150);
  check('v7：卡组仓库出现流派推荐条 4 项', (await v7.evaluate(() => document.querySelectorAll('#deckSchools .dschool').length)) === 4);
  const dsch = await v7.evaluate(() => [...document.querySelectorAll('#deckSchools .dschool')].map(x => x.dataset.school + ':' + x.querySelector('.dstitle').textContent + ':' + x.querySelector('.dscount').textContent).join(' | '));
  check('v7：流派名与默认卡组张数（爆 11 / 守 7 / 机 12 / 岁 2）', dsch === 'bao:爆 · 爆竹:11 张 | shou:守 · 守岁:7 张 | ji:机 · 机关:12 张 | sui:岁 · 岁时:2 张', dsch);
  await v7.screenshot({ path: path.join(shots, 'v7-deck.png') });
  // 流派筛选：爆 → 14 张
  await v7.click('#deckFilters .dfbtn[data-cat="爆"]');
  await sleep(120);
  check('v7：筛选「爆」→ 14 张全是爆', (await v7.evaluate(() => document.querySelectorAll('#deckGrid .dtile').length)) === 14 && (await v7.evaluate(() => [...document.querySelectorAll('#deckGrid .dtile')].every(x => x.dataset.school === 'bao'))));
  check('v7：牌格显示流派徽章与联动词文字（双响 爆 联：伤害 +1）', (await v7.evaluate(() => { const t = document.querySelector('#deckGrid .dtile[data-id="double"]'); return t.dataset.school + '|' + t.querySelector('.dsch').textContent + '|' + t.querySelector('.dlink').textContent; })) === 'bao|爆|联：伤害 +1');
  await v7.click('#deckFilters .dfbtn[data-cat="全部"]');
  await sleep(120);
  // 按流派推荐：点爆流「推荐 30 张」→ 30 张、爆 16 张
  await v7.click('#deckSchools .dschool[data-school="bao"] .dsbtn');
  await sleep(150);
  check('v7：点爆流「推荐 30 张」→ 已选 30、爆 16 张', (await v7.evaluate(() => document.getElementById('deckStatus').textContent)).includes('已选 30') && (await v7.evaluate(() => window.__niancard.getDeck().cards.length)) === 30 && (await v7.evaluate(() => document.querySelector('#deckSchools .dschool[data-school="bao"] .dscount').textContent)) === '16 张');
  check('v7：推荐后 warning 隐藏、完成按钮可用', await v7.evaluate(() => document.getElementById('deckWarn').classList.contains('hidden')));
  await v7.click('#btnDeckClose');
  await sleep(150);
  check('v7：关闭仓库 → 回到开始页，卡组按钮显示「自定义 30 张」', (await st(v7)).overlay === 'start' && (await v7.evaluate(() => document.getElementById('deckCount').textContent.trim())) === '自定义 30 张');
  await v7.click('#btnStart');
  await sleep(300);
  let s7 = await st(v7);
  check('v7：用爆流推荐卡组开局（custom=true、30 张）', s7.phase === 'playing' && s7.deck.custom === true && s7.deck.ids.length === 30, JSON.stringify({ c: s7.deck.custom, n: s7.deck.ids.length }));
  // 手牌显示流派徽章与联动词
  await v7.evaluate(() => { const g = window.__niancard.game; g.players[0].energy = 5; window.__niancard.setHand(['kick', 'double', 'fu']); });
  await sleep(100);
  check('v7：手牌卡显示流派徽章（爆/爆/机）', (await v7.evaluate(() => [...document.querySelectorAll('#hand .card .cschool')].map(x => x.textContent).join(''))) === '爆爆机');
  check('v7：手牌卡显示联动词文字（含「联：伤害 +1」）', (await v7.evaluate(() => [...document.querySelectorAll('#hand .card .cdesc')].map(x => x.textContent).join('|'))).includes('联：伤害 +1'));
  await v7.screenshot({ path: path.join(shots, 'v7-hand-school.png') });
  // 出牌：第 1 张二踢脚 2 伤不联动；第 2 张双响 9+1=10 联动
  await v7.click('#hand .card[data-idx="0"]');
  await sleep(180);
  s7 = await st(v7);
  check('v7：第 1 张爆竹（二踢脚）不联动 → 年兽 38', s7.boss.hp === 38 && !(await v7.evaluate(() => document.getElementById('logZone').textContent)).includes('联动词'), 'hp=' + s7.boss.hp);
  await v7.click('#hand .card[data-idx="0"]');
  await sleep(200);
  s7 = await st(v7);
  check('v7：第 2 张爆竹（双响）联动 → 9+1=10，年兽 38→28', s7.boss.hp === 28, 'hp=' + s7.boss.hp);
  check('v7：日志写「触发爆竹联动词」', (await v7.evaluate(() => document.getElementById('logZone').textContent)).includes('触发爆竹联动词'));
  await v7.screenshot({ path: path.join(shots, 'v7-link.png') });
  // 新回合重置
  await v7.evaluate(() => { window.__niancard.setHand([]); window.__niancard.forceIntent('charge'); });
  await v7.click('#btnEnd');
  await sleep(300);
  s7 = await st(v7);
  check('v7：新回合 schoolUsed 重置为空', s7.round === 2 && Object.keys(s7.players[0].schoolUsed || {}).length === 0, JSON.stringify({ r: s7.round, su: s7.players[0].schoolUsed }));
  await v7.close();

  // ============ 审查修复回归（2026-12-31）：灯会日志、全挡文案、力气提示、坏存档 ============
  {
    const fx = await newPage({ width: 1280, height: 800, deviceScaleFactor: 1 });
    await fx.evaluate(() => localStorage.clear());
    await fx.reload({ waitUntil: 'load' });
    await fx.waitForFunction(() => window.__niancard && window.__niancard.state(), { timeout: 8000 });
    await fx.click('#btnStart');
    await sleep(250);
    // P1-3 灯会 target:'all' → 日志写「→ 全体」，不再拼出 Pall1
    await fx.evaluate(() => window.__niancard.setHand(['lantern']));
    await fx.click('#hand .card[data-idx="0"]');
    await sleep(200);
    const fxLog = await fx.evaluate(() => document.getElementById('logZone').textContent);
    let fxs = await st(fx);
    check('P1-3 灯会日志写「打出「灯会」 → 全体」、不出现 Pall1', fxLog.includes('打出「灯会」 → 全体') && !fxLog.includes('Pall1'), fxLog.slice(-80));
    check('P1-3 灯会效果：P1 护盾 +3', fxs.players[0].shield === 3 && fxs.players[0].energy === 1, `shield=${fxs.players[0].shield} e=${fxs.players[0].energy}`);
    // P2-14 力气不足提示：不再说「攒一攒」（力气每回合回满，不累积）
    await fx.evaluate(() => { window.__niancard.game.players[0].energy = 0; window.__niancard.setHand(['double']); });
    await fx.click('#hand .card[data-idx="0"]');
    await sleep(150);
    const fxToast = await fx.evaluate(() => document.getElementById('toast').textContent);
    check('P2-14 力气不够提示写「结束回合会回满力气」', fxToast.includes('结束回合会回满力气') && !fxToast.includes('攒一攒'), fxToast);
    // P2-14 单人意图提示不出现「引祸改目标」（引祸是多人牌）
    await fx.evaluate(() => { window.__niancard.start(1, 1); window.__niancard.forceIntent('swipe', 0); });
    await sleep(150);
    const fxHint = await fx.evaluate(() => document.getElementById('bossIntent').textContent);
    check('P2-14 单人意图提示：无「引祸改目标」、有「守岁符减半」', fxHint.includes('守岁符减半') && !fxHint.includes('引祸'), fxHint);
    await fx.evaluate(() => { window.__niancard.start(1, 2); window.__niancard.forceIntent('swipe', 0); });
    await sleep(150);
    const fxHint2 = await fx.evaluate(() => document.getElementById('bossIntent').textContent);
    check('P2-14 多人意图提示：仍出现「引祸改目标」', fxHint2.includes('引祸改目标'), fxHint2);
    // P2-14 全挡：日志不写「−0 灯火」，飘字写「挡下 N 岁」
    await fx.evaluate(() => {
      window.__niancard.start(1, 1);
      window.__niancard.setHand([]);
      window.__niancard.game.players[0].shield = 10;
      window.__niancard.forceIntent('swipe', 0);
    });
    await fx.click('#btnEnd');
    await sleep(200);
    const fxFullLog = await fx.evaluate(() => document.getElementById('logZone').textContent);
    const fxFullFx = await fx.evaluate(() => [...document.querySelectorAll('.fx')].map(x => x.textContent).join('|'));
    check('P2-14 全挡：日志写「（盾挡 5，+5 岁）」、不写「−0 灯火」', fxFullLog.includes('（盾挡 5，+5 岁）') && !fxFullLog.includes('−0 灯火'), fxFullLog.slice(-60));
    check('P2-14 全挡：飘字写「挡下 5 岁」、不拼「岁+5」', fxFullFx.includes('挡下 5 岁') && !fxFullFx.includes('岁+5'), fxFullFx);
    await fx.close();
  }
  // P2-13 坏存档：负星数/超范围/非数字/坏 profile 不把开始页打崩，读出来被规范化
  {
    const bs = await newPage({ width: 1280, height: 800, deviceScaleFactor: 1 });
    await bs.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('niancard.stars', JSON.stringify({ '1': { '1': -1, '2': 5, '3': 'x', '4': 2.7, '5': null } }));
      localStorage.setItem('niancard.profile', JSON.stringify({ unlocked: 'x', stats: 'y' }));
      localStorage.setItem('niancard.decks', JSON.stringify(['not-deck']));
    });
    let bsThrew = false;
    try { await bs.reload({ waitUntil: 'load' }); } catch (e) { bsThrew = true; }
    await bs.waitForFunction(() => window.__niancard && window.__niancard.state(), { timeout: 8000 });
    await sleep(150);
    const bsState = await st(bs);
    const bsRow = await bs.evaluate(() => [...document.querySelectorAll('#levelRow .lvbtn')].map(b => b.dataset.lv + ':' + b.querySelector('.lvstars').textContent).join(' | '));
    check('P2-13 坏存档：星级 clamp 成 0–3 整数，开始页正常渲染', !bsThrew && bsState.overlay === 'start' && bsRow === '1:☆☆☆ | 2:★★★ | 3:☆☆☆ | 4:★★☆ | 5:☆☆☆', bsRow);
    await bs.click('#btnAch');
    await sleep(150);
    const bsAch = await bs.evaluate(() => document.getElementById('achStats').textContent.trim());
    const bsState2 = await st(bs);
    check('P2-13 坏存档：坏 profile 进成就页不崩、按空档显示', bsState2.overlay === 'ach' && bsAch.includes('累计通关 0 次') && bsAch.includes('成就 0/20'), bsAch);
    await bs.click('#btnAchClose');
    await sleep(120);
    await bs.click('#btnStart');
    await sleep(200);
    await bs.evaluate(() => window.__niancard.winNow());
    await sleep(1100);
    const bsSaved = await bs.evaluate(() => ({
      overlay: window.__niancard.state().overlay,
      profile: JSON.parse(localStorage.getItem('niancard.profile') || '{}'),
      stars: JSON.parse(localStorage.getItem('niancard.stars') || '{}'),
    }));
    check('P2-13 坏存档：仍能开局到结算，坏 profile 被修复并写入成就/星级', bsSaved.overlay === 'end' && !!(bsSaved.profile.unlocked && bsSaved.profile.unlocked['first-win']) && !!(bsSaved.stars['1'] && bsSaved.stars['1']['1'] === 3), JSON.stringify({ u: bsSaved.profile.unlocked, s: bsSaved.stars['1'] }));
    await bs.close();
  }

  // ============ file:// 直开 ============
  const f = await browser.newPage();
  await f.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
  f.on('pageerror', (e) => allErrors.push('file pageerror: ' + e.message));
  f.on('console', (m) => { if (m.type() === 'error') allErrors.push('file console: ' + m.text()); });
  await f.goto(pathToFileURL(path.join(root, 'index.html')).href, { waitUntil: 'load' });
  await f.waitForFunction(() => !!window.__niancard && !!window.__niancard.state(), { timeout: 8000 });
  let f0 = await st(f);
  check('file://：首屏能开', f0 && f0.overlay === 'start', JSON.stringify(f0 && f0.overlay));
  await f.click('#btnStart');
  await sleep(250);
  f0 = await st(f);
  check('file://：开局手牌 4', f0.phase === 'playing' && f0.players[0].hand.length === 4);
  await f.evaluate(() => window.__niancard.winNow());
  await sleep(1100);
  f0 = await st(f);
  const fBest = await f.evaluate(() => ({ stars: localStorage.getItem('niancard.stars'), profile: localStorage.getItem('niancard.profile') }));
  check('file://：能玩到结算并存档', f0.overlay === 'end' && !!fBest.stars && !!fBest.profile, `${f0.overlay} / ${fBest.stars}`);
  await f.close();

  check('全程无 js 报错/资源失败', allErrors.length === 0, allErrors.slice(0, 5).join(' | '));
} catch (e) {
  check('E2E 异常中断', false, (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' / ') : e) + ' || errors: ' + allErrors.slice(0, 6).join(' | '));
} finally {
  await browser.close().catch(() => {});
  await new Promise((r) => server.close(r));
}

const passed = results.filter((r) => r.ok).length;
console.log(`\n==== ${passed}/${results.length} passed ====`);
process.exit(passed === results.length ? 0 : 1);
