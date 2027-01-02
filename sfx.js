/* 年兽牌 · 共用音效 + 打击特效（sfx.js）—— v9.0 大改新增；v9.1 调年兽受击「bossHit」+ 总压缩总线
 * - v22：反馈按伤害分级（大/中/小）+ 顿帧 hitstop(40–100ms) + 白闪 ~100ms + 震屏只晃舞台 + 速度 --fx-speed ×1/×2 + 减弱动效开关；
 *        NianSfx 新增 stinger(size) / egg()，NianFx 新增 hitstop / setSpeed / setReducedMotion / reducedMotion
 * - 零外部资源：音效用 WebAudio 现场合成；打击特效是 DOM/CSS 小动画（样式运行时注入）。
 * - 暴露 window.NianSfx：init / muted / toggle / card / draw / select / slash / hit / bossHit / fire / explode
 *                        / shield / heal / energy / turn / steal / error / win / lose / stinger / egg
 * - 暴露 window.NianFx：float / floatAt / shake / flash / slash / burst / impact / lunge
 *                        + hitstop / setSpeed / setReducedMotion / reducedMotion
 * - 音效开关与单机共用 key：localStorage 'niancard.muted'
 * - 单机 game.js 的旧 Sound 接口（init/card/hit/heal/shield/turn/steal/win/lose/muted/toggle）全部保留。
 */
(function () {
  'use strict';

  // ============================================================
  //  一、NianSfx —— WebAudio 合成音效
  // ============================================================
  var AC = null;
  var muted = false;
  try { muted = localStorage.getItem('niancard.muted') === '1'; } catch (e) { /* 忽略 */ }
  var lastAt = {};
  var noiseBuf = null;

  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function ensure() {
    if (!AC) {
      try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; }
    }
    if (AC && AC.state === 'suspended') { try { AC.resume(); } catch (e) { /* 忽略 */ } }
    return AC;
  }
  // 同名音效 55ms 内只响一次（一次渲染里可能同时有多条日志）
  function gate(name, gap) {
    var t = nowMs();
    if (lastAt[name] && t - lastAt[name] < (gap || 55)) return false;
    lastAt[name] = t;
    return true;
  }
  // 总线：轻压缩 + 总增益（让一击更"实"，同时防削波）
  var master = null;
  function bus(ac) {
    if (!master || master.ac !== ac) {
      try {
        var comp = ac.createDynamicsCompressor();
        comp.threshold.value = -10; comp.knee.value = 12; comp.ratio.value = 4;
        comp.attack.value = 0.003; comp.release.value = 0.16;
        var g = ac.createGain(); g.gain.value = 1.25;
        comp.connect(g); g.connect(ac.destination);
        master = { ac: ac, input: comp };
      } catch (e) { master = { ac: ac, input: ac.destination }; }
    }
    return master.input;
  }
  function toneAt(freq, dur, type, vol, delay, slide, attack) {
    if (muted) return;
    var ac = ensure();
    if (!ac) return;
    try {
      var t = ac.currentTime + (delay || 0);
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
      o.connect(g); g.connect(bus(ac));
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol || 0.05, t + Math.min(attack || 0.012, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o.stop(t + dur + 0.04);
    } catch (e) { /* 忽略 */ }
  }
  function noiseAt(dur, vol, ftype, freq, delay, q, attack) {
    if (muted) return;
    var ac = ensure();
    if (!ac) return;
    try {
      if (!noiseBuf) {
        var len = Math.floor(ac.sampleRate * 1.2);
        noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      var t = ac.currentTime + (delay || 0);
      var src = ac.createBufferSource(); src.buffer = noiseBuf;
      var f = ac.createBiquadFilter(); f.type = ftype || 'lowpass'; f.frequency.value = freq || 800; f.Q.value = q || 0.8;
      var g = ac.createGain();
      src.connect(f); f.connect(g); g.connect(bus(ac));
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol || 0.06, t + Math.min(attack || 0.008, dur * 0.5));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.start(t, Math.random() * 0.3); src.stop(t + dur + 0.05);
    } catch (e) { /* 忽略 */ }
  }
  function tone(freq, dur, type, vol, delay, slide) { toneAt(freq, dur, type, vol, delay, slide, 0.012); }
  function noise(dur, vol, ftype, freq, delay, q) { noiseAt(dur, vol, ftype, freq, delay, q, 0.008); }

  // v9.1：年兽受击专用——「呼（刀风）→ 啪（脆）→ 咚（体感）→ 吼（凶兽颗粒）→ 嗡（尾音）」
  function slashNow(scale) {
    var p = 1 + (Math.random() * 0.14 - 0.07);
    noiseAt(0.10, 0.10 * scale, 'bandpass', 2600 * p, 0, 1.1, 0.004);
    toneAt(1300 * p, 0.07, 'sawtooth', 0.028 * scale, 0, 240 * p, 0.003);
  }
  function impactNow(strength, big, delay) {
    var p = 1 + (Math.random() * 0.16 - 0.08); // ±8% 音高，每次略有不同
    var d = delay || 0;
    noiseAt(0.045, 0.42 * strength, 'highpass', 2300 * p, d, 0.7, 0.001);        // 瞬态：脆
    noiseAt(0.075, 0.32 * strength, 'bandpass', 1050 * p, d, 0.8, 0.0015);       // 中频：啪
    toneAt(175 * p, 0.24, 'sine', 0.50 * strength, d, 52 * p, 0.004);            // 低频体感
    toneAt(430 * p, 0.10, 'triangle', 0.30 * strength, d, 150 * p, 0.002);       // 敲击层（小喇叭也听得到）
    toneAt(130 * p, 0.14, 'sawtooth', 0.10 * strength, d + 0.004, 55 * p, 0.004); // 凶兽颗粒
    noiseAt(0.30, 0.11 * strength, 'lowpass', 280, d + 0.01, 0.7, 0.01);         // 尾音
    if (big) {
      toneAt(105 * p, 0.34, 'sine', 0.24 * strength, d, 40 * p, 0.006);
      noiseAt(0.16, 0.12 * strength, 'bandpass', 520 * p, d + 0.005, 2.2, 0.004);
    }
  }

  // v22：大牌 stinger（费用≥2 或伤害≥7 用 size=1；费用 3 或伤害≥10 用 size=2）
  function stingerNow(size) {
    var p = 1 + (Math.random() * 0.06 - 0.03);
    if (size === 2) {
      // 约 0.55s：低音垫底 → 三连音上行 → 一段噪声尾音
      toneAt(110 * p, 0.24, 'sine', 0.30, 0, 70 * p, 0.006);
      toneAt(220 * p, 0.18, 'triangle', 0.10, 0.01, 0, 0.004);
      [440, 660, 880].forEach(function (f, i) {
        toneAt(f * p, 0.14, 'triangle', 0.11, 0.10 + i * 0.11, 0, 0.006);
      });
      noiseAt(0.20, 0.07, 'bandpass', 3200, 0.34, 1.0, 0.004);
    } else {
      // 约 0.3s：两三个音 + 轻噪声
      toneAt(330 * p, 0.10, 'triangle', 0.09, 0, 0, 0.004);
      toneAt(495 * p, 0.12, 'triangle', 0.10, 0.09, 0, 0.004);
      toneAt(660 * p, 0.13, 'sine', 0.07, 0.17, 0, 0.004);
      noiseAt(0.08, 0.03, 'highpass', 3800, 0.02, 0.7, 0.003);
    }
  }
  // v22：棋盘角落彩蛋——「年兽打喷嚏 / 小锣 boing」，约 0.25s
  function eggNow() {
    var p = 1 + (Math.random() * 0.1 - 0.05);
    noiseAt(0.10, 0.05, 'bandpass', 1400, 0, 1.4, 0.004);
    toneAt(880 * p, 0.22, 'sine', 0.11, 0, 180 * p, 0.006);
    toneAt(220 * p, 0.10, 'triangle', 0.08, 0.12, 90 * p, 0.004);
  }

  var NianSfx = {
    init: function () { ensure(); },
    get muted() { return muted; },
    toggle: function () {
      muted = !muted;
      try { localStorage.setItem('niancard.muted', muted ? '1' : '0'); } catch (e) { /* 忽略 */ }
      return muted;
    },
    select: function () { if (gate('select', 35)) tone(880, 0.035, 'sine', 0.02, 0, 1040); },
    card: function () { if (!gate('card', 50)) return; tone(520, 0.07, 'triangle', 0.05, 0, 760); noise(0.06, 0.05, 'highpass', 2600); tone(150, 0.09, 'sine', 0.07, 0, 60); },
    draw: function () { if (!gate('draw', 45)) return; noise(0.06, 0.024, 'bandpass', 1500); tone(640, 0.05, 'sine', 0.022, 0.02, 880); },
    slash: function () { if (!gate('slash', 55)) return; slashNow(0.8); },
    hit: function () { if (!gate('hit', 55)) return; impactNow(0.8, false, 0); },
    // 年兽受击：刀风紧接重击；amount ≥6 加重量，≥10 更重（game.js 的 bossDamage 调这个）
    bossHit: function (amount) {
      if (!gate('bosshit', 50)) return;
      var amt = Number(amount) || 0;
      slashNow(0.9);
      impactNow(amt >= 10 ? 1.3 : amt >= 6 ? 1.12 : 1, amt >= 6, 0.028);
    },
    fire: function () { if (!gate('fire', 80)) return; noise(0.32, 0.085, 'lowpass', 620, 0, 0.5); noise(0.12, 0.05, 'highpass', 2600, 0.02); tone(90, 0.22, 'sawtooth', 0.04, 0, 50); },
    explode: function () { if (!gate('explode', 90)) return; noise(0.42, 0.12, 'lowpass', 480, 0, 0.4); tone(70, 0.3, 'sine', 0.12, 0, 30); },
    shield: function () { if (!gate('shield', 55)) return; tone(300, 0.12, 'triangle', 0.07, 0, 680); tone(980, 0.07, 'sine', 0.03, 0.05); },
    heal: function () { if (!gate('heal', 70)) return; [523, 659, 784].forEach(function (f, i) { tone(f, 0.16, 'sine', 0.05, i * 0.06); }); },
    energy: function () { if (!gate('energy', 45)) return; tone(720, 0.07, 'sine', 0.04, 0, 980); },
    turn: function () { if (!gate('turn', 90)) return; tone(430, 0.08, 'triangle', 0.05, 0, 560); tone(560, 0.1, 'triangle', 0.045, 0.09); },
    steal: function () { if (!gate('steal', 60)) return; tone(760, 0.07, 'square', 0.035, 0, 420); tone(430, 0.09, 'square', 0.035, 0.08, 700); },
    error: function () { if (!gate('error', 80)) return; tone(165, 0.12, 'square', 0.045, 0, 130); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.075, i * 0.11); }); noise(0.4, 0.03, 'highpass', 5000, 0.3); },
    lose: function () { [392, 330, 262].forEach(function (f, i) { tone(f, 0.28, 'sawtooth', 0.05, i * 0.16); }); },
    stinger: function (size) { if (!gate('stinger', 120)) return; stingerNow(Number(size) === 2 ? 2 : 1); },
    egg: function () { if (!gate('egg', 150)) return; eggNow(); }
  };

  // 首次手势时自动解锁 AudioContext（浏览器自动播放策略）
  (function () {
    var once = function () {
      ensure();
      ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) { window.removeEventListener(ev, once, true); });
    };
    ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) { window.addEventListener(ev, once, true); });
  })();

  // ============================================================
  //  二、NianFx —— 打击特效（浮动数字 / 斩击 / 火花 / 震屏 / 闪屏）
  // ============================================================
  var STYLE = [
    '.nfx-layer{position:fixed;inset:0;z-index:95;pointer-events:none;overflow:hidden;}',
    '.nfx-float{position:absolute;transform:translate(-50%,-50%);font:900 28px/1 "STKaiti","KaiTi","Kaiti SC",serif;font-size:var(--fs,28px);color:#ffd166;text-shadow:0 2px 0 #3a0b0e,0 0 16px rgba(255,170,70,.85);animation:nfx-float calc(.8s / var(--fx-speed,1)) cubic-bezier(.16,.8,.3,1) forwards;white-space:nowrap;letter-spacing:1px;}',
    '.nfx-float.hurt{color:#ff8d75;font-size:var(--fs,34px);text-shadow:0 2px 0 #420808,0 0 20px rgba(255,70,50,.95);}',
    '.nfx-float.heal{color:#9bffc9;}',
    '.nfx-float.shield{color:#9be7ff;}',
    '.nfx-float.score{color:#ffe08a;}',
    '.nfx-float.block{color:#cfe9ff;}',
    '@keyframes nfx-float{0%{opacity:0;transform:translate(-50%,-44%) scale(.5)}8%{opacity:1;transform:translate(-50%,-62%) scale(1.6)}15%{transform:translate(-50%,-72%) scale(1)}38%{transform:translate(-50%,-95%) scale(1)}100%{opacity:0;transform:translate(-50%,-205%) scale(1)}}',
    '.nfx-slash{position:absolute;width:170px;height:170px;transform:translate(-50%,-50%) rotate(var(--rot,-24deg));}',
    '.nfx-slash i{position:absolute;left:0;top:50%;height:4px;width:0;border-radius:50%;background:linear-gradient(90deg,transparent,#fff 30%,#ffd166 65%,transparent);filter:drop-shadow(0 0 8px #ffb14a);animation:nfx-slash calc(.34s / var(--fx-speed,1)) cubic-bezier(.2,.7,.3,1) forwards;}',
    '.nfx-slash i + i{top:58%;height:2px;animation-delay:calc(.045s / var(--fx-speed,1));opacity:.85;}',
    '@keyframes nfx-slash{0%{width:0;opacity:1}55%{width:100%;opacity:1}100%{width:100%;opacity:0}}',
    '.nfx-spark{position:absolute;width:8px;height:8px;border-radius:50%;background:radial-gradient(circle,#fff 0 25%,#ffd166 45%,#ff5a3c 72%,transparent 76%);animation:nfx-spark calc(.6s / var(--fx-speed,1)) ease-out forwards;}',
    '@keyframes nfx-spark{0%{opacity:1;transform:translate(-50%,-50%) scale(1)}100%{opacity:0;transform:translate(calc(-50% + var(--dx)),calc(-50% + var(--dy))) scale(.15)}}',
    '.nfx-flash{position:absolute;inset:0;pointer-events:none;animation:nfx-flash calc(.1s / var(--fx-speed,1)) ease-out forwards;}',
    '.nfx-flash.hurt{background:radial-gradient(ellipse at center,rgba(255,255,255,.5) 0%,rgba(255,86,60,.42) 34%,rgba(200,20,20,.28) 58%,transparent 78%);}',
    '.nfx-flash.white{background:radial-gradient(ellipse at center,rgba(255,255,255,.8) 0%,rgba(255,255,255,.45) 30%,rgba(255,240,210,.16) 55%,transparent 78%);}',
    '.nfx-flash.gold{background:radial-gradient(ellipse at center,rgba(255,214,120,.32),transparent 70%);}',
    '@keyframes nfx-flash{0%{opacity:0}28%{opacity:1}100%{opacity:0}}',
    '.nfx-shake{animation:nfx-shake calc(.25s / var(--fx-speed,1)) cubic-bezier(.36,.07,.19,.97) both;}',
    '.nfx-hitpop{animation:nfx-hitpop calc(.24s / var(--fx-speed,1)) ease-out;}',
    '@keyframes nfx-hitpop{0%{filter:brightness(2.1) saturate(.5)}55%{filter:brightness(1.3)}100%{filter:none}}',
    '.nfx-float.big{font-size:var(--fs,44px);}',
    '.nfx-slam{animation:nfx-slam calc(.26s / var(--fx-speed,1)) cubic-bezier(.2,.8,.3,1);}',
    '@keyframes nfx-slam{0%{transform:translateY(-12px) scale(.97)}45%{transform:translateY(5px) scale(1.03)}100%{transform:translateY(0) scale(1)}}',
    '@keyframes nfx-shake{10%,90%{transform:translate(calc(var(--amp,8px) * -.33),calc(var(--amp,8px) * .17))}20%,80%{transform:translate(calc(var(--amp,8px) * .67),calc(var(--amp,8px) * -.33))}30%,50%,70%{transform:translate(calc(var(--amp,8px) * -1),calc(var(--amp,8px) * .33))}40%,60%{transform:translate(calc(var(--amp,8px) * 1),calc(var(--amp,8px) * -.33))}}',
    '.nfx-lunge-r{animation:nfx-lunge-r calc(.32s / var(--fx-speed,1)) ease-out;}',
    '@keyframes nfx-lunge-r{0%{transform:translateX(0)}30%{transform:translateX(-14px) scale(1.04)}100%{transform:translateX(0)}}',
    '.nfx-lunge-l{animation:nfx-lunge-l calc(.32s / var(--fx-speed,1)) ease-out;}',
    '@keyframes nfx-lunge-l{0%{transform:translateX(0)}30%{transform:translateX(14px) scale(1.04)}100%{transform:translateX(0)}}',
    '.drawfx-layer{position:fixed;inset:0;z-index:96;pointer-events:none;overflow:hidden;}',
    '.drawfx-card{position:absolute;width:48px;height:66px;margin:-33px 0 0 -24px;border-radius:6px;border:1.5px solid #e6c68a;background:linear-gradient(160deg,#8f1f1c,#5a1010);box-shadow:0 4px 12px rgba(0,0,0,.5),0 0 14px rgba(255,170,70,.35);color:#ffd166;font:900 20px/66px "STKaiti","KaiTi","Kaiti SC",serif;text-align:center;opacity:0;transform:translate(0,0) scale(.6) rotate(-8deg);transition:transform .3s cubic-bezier(.2,.7,.3,1),opacity .16s ease-out;}',
    '.drawfx-card.go{opacity:1;transform:translate(var(--dx,0px),var(--dy,0px)) scale(1) rotate(0deg);}',
    '.drawfx-card.done{opacity:0;transition:opacity .16s ease-out;}',
    '.drawfx-skip{position:absolute;pointer-events:auto;font:600 12px/1 "Microsoft YaHei",sans-serif;color:#ffe6b0;background:rgba(40,12,10,.85);border:1px solid rgba(230,198,138,.55);border-radius:999px;padding:5px 11px;cursor:pointer;}',
    // v22：顿帧（冻结舞台/手牌/特效层里的 CSS 动画）与减弱动效兜底
    'html.hitstop #stage *, html.hitstop #hand *, html.hitstop .nfx-layer * { animation-play-state: paused !important; }',
    'html.reduce-motion *{animation-duration:.001s !important;transition-duration:.001s !important;}'
  ].join('\n');

  function ensureStyle() {
    if (document.getElementById('nianfx-style')) return;
    var st = document.createElement('style');
    st.id = 'nianfx-style';
    st.textContent = STYLE;
    document.head.appendChild(st);
  }
  function layer() {
    ensureStyle();
    var l = document.querySelector('.nfx-layer');
    if (!l) { l = document.createElement('div'); l.className = 'nfx-layer'; document.body.appendChild(l); }
    return l;
  }
  function center(el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  }
  // ---- v22：速度系数（×1/×2）与减弱动效 ----
  var hitstopTimer = null;
  function speed() {
    try {
      var v = Number(document.documentElement.style.getPropertyValue('--fx-speed'));
      return v === 2 ? 2 : 1;
    } catch (e) { return 1; }
  }
  function scaled(ms) { return Math.max(8, Math.round(ms / speed())); }
  function reducedMotion() {
    return document.documentElement.classList.contains('reduce-motion') ||
      (document.body && document.body.classList.contains('reduce-motion')) ||
      !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function setReducedMotion(on) { document.documentElement.classList.toggle('reduce-motion', !!on); }
  function setSpeed(x) {
    var v = Number(x) === 2 ? 2 : 1;
    document.documentElement.style.setProperty('--fx-speed', String(v));
  }
  // 顿帧：冻结舞台/手牌/特效层里的 CSS 动画 ms 毫秒（随速度系数换算；减弱动效时不顿帧）
  function hitstop(ms) {
    if (reducedMotion()) return;
    if (hitstopTimer) { clearTimeout(hitstopTimer); hitstopTimer = null; }
    var root = document.documentElement;
    root.classList.add('hitstop');
    hitstopTimer = setTimeout(function () {
      hitstopTimer = null;
      root.classList.remove('hitstop');
    }, scaled(ms || 40));
  }
  function float(x, y, text, cls, fs) {
    var L = layer();
    var s = document.createElement('span');
    s.className = 'nfx-float' + (cls ? ' ' + cls : '');
    s.textContent = text;
    s.style.left = x + 'px';
    s.style.top = y + 'px';
    if (fs) s.style.setProperty('--fs', fs + 'px');
    L.appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, scaled(900));
  }
  function floatAt(el, text, cls, dy) {
    if (!el || el.offsetParent === null) return;
    var c = center(el);
    float(c.x, c.y + (dy || 0), text, cls);
  }
  // v20.1：震屏按伤害分级——amp 由 impact 传入（px），默认 8px；v22 减弱动效时跳过
  function shake(el, amp) {
    if (!el || reducedMotion()) return;
    el.style.setProperty('--amp', (Math.max(0, Number(amp) || 8)) + 'px');
    el.classList.remove('nfx-shake');
    void el.offsetWidth;
    el.classList.add('nfx-shake');
    setTimeout(function () { el.classList.remove('nfx-shake'); }, scaled(300));
  }
  // 受击闪白再回原尺寸（调研 §3.1：命中变色是最便宜的一层）
  function hitpop(el) {
    if (!el || reducedMotion()) return;
    el.classList.remove('nfx-hitpop');
    void el.offsetWidth;
    el.classList.add('nfx-hitpop');
    setTimeout(function () { el.classList.remove('nfx-hitpop'); }, scaled(280));
  }
  // 出牌「拍桌」：下压回弹
  function slam(el) {
    if (!el || reducedMotion()) return;
    el.classList.remove('nfx-slam');
    void el.offsetWidth;
    el.classList.add('nfx-slam');
    setTimeout(function () { el.classList.remove('nfx-slam'); }, scaled(320));
  }
  function flash(kind) {
    if (reducedMotion()) return;
    var L = layer();
    var d = document.createElement('div');
    d.className = 'nfx-flash ' + (kind || 'hurt');
    L.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, scaled(240));
  }
  function slashes(x, y, big) {
    if (reducedMotion()) return;
    var L = layer();
    [-26, 22].forEach(function (rot) {
      var s = document.createElement('div');
      s.className = 'nfx-slash';
      s.style.left = x + 'px';
      s.style.top = y + 'px';
      s.style.setProperty('--rot', rot + 'deg');
      var sz = big ? 220 : 150;
      s.style.width = sz + 'px';
      s.style.height = sz + 'px';
      s.innerHTML = '<i></i><i></i>';
      L.appendChild(s);
      setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, scaled(420));
    });
  }
  function burst(x, y, n, power) {
    if (reducedMotion()) return;
    var L = layer();
    var k = n || 9;
    for (var i = 0; i < k; i++) {
      var a = Math.random() * Math.PI * 2;
      var d = (power || 60) * (0.45 + Math.random() * 0.9);
      var s = document.createElement('span');
      s.className = 'nfx-spark';
      s.style.left = x + 'px';
      s.style.top = y + 'px';
      s.style.setProperty('--dx', Math.cos(a) * d + 'px');
      s.style.setProperty('--dy', Math.sin(a) * d + 'px');
      L.appendChild(s);
      (function (el) { setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, scaled(650)); })(s);
    }
  }
  // 复合命中（v22 按伤害分级）：顿帧 + 斩击 + 火花 + 舞台震屏 + hitpop + 飘字 + 闪白
  // opt.amount：伤害值，用于分级——大＝amt>=10 或 opt.big（顿帧 100ms + 白闪 + 斩击放大）；中＝amt>=5（顿帧 40ms）；其余小
  // 字号 30+min(伤害,14)×1.7 px；≥5 才震屏（只晃 #stage，幅度 min(伤害×2,30)px）；减弱动效时只留飘字
  function impact(el, opt) {
    opt = opt || {};
    if (!el || el.offsetParent === null) return;
    var c = center(el);
    var amt = Number(opt.amount) || 0;
    var big = amt >= 10 || !!opt.big;
    var mid = !big && amt >= 5;
    if (reducedMotion()) {
      if (opt.text) {
        var fsR = amt ? Math.round(30 + Math.min(14, amt) * 1.7) : 0;
        float(c.x, c.y - Math.min(30, c.h * 0.18), opt.text, opt.cls || 'hurt', fsR);
      }
      return;
    }
    if (big) hitstop(100); else if (mid) hitstop(40);
    if (opt.slash !== false) slashes(c.x, c.y, big);
    if (opt.sparks !== false) burst(c.x, c.y, opt.sparks || 9, opt.power || 64);
    if (amt >= 5 && opt.shake !== false) shake(document.getElementById('stage') || el, Math.max(0, Math.min(30, amt * 2)));
    hitpop(el);
    if (opt.text) {
      var fs = amt ? Math.round(30 + Math.min(14, amt) * 1.7) : 0;
      float(c.x, c.y - Math.min(30, c.h * 0.18), opt.text, opt.cls || 'hurt', fs);
    }
    if (big) flash('white');
    else if (opt.flash && opt.flash !== 'auto' && opt.flash !== 'white') flash(opt.flash);
  }
  // 出手前冲（dir='r' 向右冲/打对手；'l' 向左冲/打年兽）
  function lunge(el, dir) {
    if (!el || reducedMotion()) return;
    var cls = dir === 'l' ? 'nfx-lunge-l' : 'nfx-lunge-r';
    el.classList.remove('nfx-lunge-l', 'nfx-lunge-r');
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(function () { el.classList.remove(cls); }, scaled(380));
  }

  window.NianSfx = NianSfx;
  window.NianFx = {
    float: float, floatAt: floatAt, shake: shake, hitpop: hitpop, slam: slam, flash: flash,
    slash: slashes, burst: burst, impact: impact, lunge: lunge,
    hitstop: hitstop, setSpeed: setSpeed, setReducedMotion: setReducedMotion, reducedMotion: reducedMotion
  };
})();
