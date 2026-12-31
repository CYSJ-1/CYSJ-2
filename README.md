# 年兽牌 · 除夕守岁

年兽主题卡牌游戏，纯 HTML + CSS + 原生 JS，**零框架、零构建**。两套玩法：

- **单机 · 守岁**：1–4 人同屏合作打年兽（抢岁内斗）；44 种牌 9 类、4 个牌流派＋联动词、5 种年兽形态、盖牌/反制/开福袋、卡组仓库、20 条成就、30 年关卡与星级。
- **对抗**：1v1 卡组对战；60 张牌池（爆/守/机/岁 4 流派）、30 张卡组、30 灯火；支持**人机**（5 档对手）与 **2 人同 Wi-Fi 联机**（服务端权威房间、断线重连）。

> 入口是 `play.html`（单机 / 人机 / 联机三选一）。

![单机 · 主页（手机）](screenshots/solo-start.png)

## 快速开始

**单机 / 人机 —— 不用装任何东西**

1. 双击 `play.html`（或直接打开 `index.html` / `pvp.html`），用 Chrome / Edge 打开。
2. 手机同 Wi-Fi 试玩：在目录里起任意静态服务（或 `node server.js`），浏览器打开 `http://<电脑IP>:<端口>/`。
3. 纯静态，也可以直接托管到 GitHub Pages。

**联机对战（2 人，同 Wi-Fi，未做公网）**

```bash
npm install          # 只装 ws
node server.js       # 默认端口 38471，启动时会打印本机与局域网地址
```

- 房主开 `http://127.0.0.1:38471/online.html` → 输入昵称 → 建房（4 位房间码）→ 把房间码或「复制邀请链接」发给对方。
- 对方打开邀请链接或输入房间码加入 → 双方点「开始准备」自动开局。
- 刷新自动重连；对手掉线有横幅；双方离线 5 分钟 / 房间 30 分钟清理。
- 换端口：`node server.js 4000`。

> 不要用编辑器 / 聊天客户端内置的「沙箱预览」窗打开 `play.html`：沙箱 iframe 下相对链接可能白屏；换系统浏览器即可。

## 截图

| 单机 · 卡组仓库（4 流派） | 单机 · 联动词 | 单机 · 开福袋三选一 |
|---|---|---|
| ![](screenshots/solo-deck-schools.png) | ![](screenshots/solo-school-link.png) | ![](screenshots/solo-discover.png) |

| 单机 · 年兽形态 | 对抗 · 人机首页 | 对抗 · 卡组仓库 |
|---|---|---|
| ![](screenshots/solo-boss-forms.png) | ![](screenshots/duel-home.png) | ![](screenshots/duel-deck.png) |

| 对抗 · 对局 | 联机 · 大厅 | 联机 · 房间 | 联机 · 对局 |
|---|---|---|---|
| ![](screenshots/duel-battle.png) | ![](screenshots/online-home.png) | ![](screenshots/online-room.png) | ![](screenshots/online-battle.png) |

| 手机 · 对抗对局 |
|---|
| ![](screenshots/duel-mobile.png) |

## 规则速览

### 单机 · 守岁

- 1–4 人同屏轮流。轮到你：抽 3 张（单人 4 张）、力气 3，出牌；结束回合弃光手牌。
- 打光年兽「凶气」→ 全队过关（按岁数排岁王）；全员倒地、或更漏（倒计时）走完 → 年兽进村，全员输。
- **岁数**：对年兽实际伤害 +1/点；护盾挡伤 +1/点；治疗 +1/点；最后一击 +5；窃岁 ±2。
- 年兽意图半隐藏：两张候选、一张真（照妖镜/读心可翻开）；**5 种形态**每 3 年轮换：平年 / 铁甲（单次最多受 4 伤）/ 贪吃（偷岁回血）/ 双头（两候选都生效）/ 短更（倒计时缩短）。
- **44 种牌 9 类**（攻 7 / 防 5 / 具 7 / 场 4 / 陷 4 / 秘 3 / 反 2 / 扰 3 / 条 9），全部归 爆·爆竹 / 守·守岁 / 机·机关 / 岁·岁时 4 流派；同回合第 2 张同流派牌触发「联：…」联动词。
- 卡组仓库：24–42 张、每种 ≤2；单人禁带对手牌与反制牌 6 张；可按流派筛选、一键推荐 30 张。
- 单人补偿：灯火 40、每回合抽 4、短更年凶气 ×0.6、双头年副意图 1/3。

### 对抗 · 1v1

- 双方 **30 灯火**（血）；牌库 30 张（每种 ≤2），先手开局 2 张；后手首回合力气 +1（4）、开局 +3 护盾。
- 每回合抽 2、力气 3、手牌上限 8；攻击牌直接打对手；火穿盾（被火者回合结束结算）；牌库抽空每张扣 1 灯火；血尽输，也可认输。
- **60 张牌池**：爆 15 / 守 15 / 机 15 / 岁 15；连击、火、陷阱、反制、拆台、条件等联动。
- 人机可选 5 档对手（默认 / 爆 / 守 / 机 / 岁）；`pvp.html?seed=15` 可复现对局。
- 平衡依据 AI 模拟 20000 局（v8.2）：默认 51.2% / 爆 50.5% / 守 50.3% / 机 48.6% / 岁 49.4%；先手 52.5%。

## 项目结构

```text
nian-card/
├── play.html                玩法选择（单机 / 人机 / 联机）
├── index.html               单机 · 守岁（配 style.css / core.js / achievements.js / game.js）
├── pvp.html / pvp.js / pvp.css        对抗 · 人机
├── online.html / online.js / online.css   对抗 · 联机
├── duel-core.js             对抗规则与 60 张牌表（UMD，可在 Node 里跑）
├── duel-ai.js               对抗 AI
├── server.js                联机房间服务器（HTTP 静态 + WebSocket）
├── test/                    核心与服务器测试（纯 Node，无框架）
│   ├── core.test.cjs  achievements.test.cjs  duel.test.cjs  server.test.cjs  e2e.mjs
│   └── ui/                  人机 / 联机界面自测（puppeteer-core + 本机 Chrome）
├── tools/                   平衡模拟：sim-duel.cjs（对抗）、sim-v7.cjs（单机）
├── docs/                    设计文档、调研与开发记录
└── screenshots/             README 截图
```

## 测试

```bash
npm install                # ws + puppeteer-core（devDependency）
npm test                   # core 326 ｜ achievements 70 ｜ duel 244 ｜ server 55
npm run test:e2e           # 单机 E2E 177（需本机 Chrome / Edge）
npm run test:ui            # 人机界面 57 ｜ 联机双页 50
npm run sim:duel -- 1000   # 20000 局 AI 平衡模拟
npm run sim:solo -- 200    # 单机 200 种子/档
```

2026-12-31 本机实测：core 326/326、achievements 70/70、duel 244/244、server 55/55、e2e 177/177、pvp-ui 57/57、online-ui 50/50。

- E2E 需要本机 Chrome / Chromium / Edge；找不到时用 `CHROME_PATH` 指定浏览器路径。`puppeteer-core` 装在别处可用 `PUPPETEER_PATH` 指向它的 `puppeteer-core.js`。
- 测试写出的截图落在 `shots/`（已 gitignore）。

## 设计文档与调研

- [设计 · 单机版](docs/设计-单机版.md)——v3 牌库扩充 → v4 卡组仓库 → v5 年兽形态 → v6 反制与可控随机 → v7 流派 → v8.1 修复与平衡。
- [设计 · 对抗版](docs/设计-对抗版.md)——v8 规则、联机协议、v8.1 修复、v8.2 流派平衡。
- [设计 · 多人玩法](docs/设计-多人玩法.md)
- [调研 · 卡牌对抗性](docs/调研-卡牌对抗性.md) / [调研 · 炉石卡牌设计](docs/调研-炉石卡牌设计.md) / [调研 · 手机联机可行性](docs/调研-手机联机可行性.md)
- [开发记录](docs/开发记录.md)——完整规则表、44 张单机牌表、成就与版本记录（开发期内部记录，含本机路径）。

## 已知边界

- 联机没做真人双机 Wi-Fi 实测（本机双浏览器页联机 50 项通过）；只支持 1v1 两座（无观战、无 3 人+）。
- 联机公网未做（需端口映射 / 中继）；服务器重启后房间清空。
- 手机真机未测（只做了 390×844 模拟）。
- AI 为启发式脚本，平衡数据来自 AI 模拟、不等于真人手感。
- 单机 3–4 人只有核心逻辑与模拟覆盖，E2E 自动测了 1–2 人。
