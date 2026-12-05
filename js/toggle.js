// ========== 统一的像素开关模块 ==========
// 一个页面只加载一次：滑块动画 + 每个开关自身的行为都在这里处理。
// 以前 ui.js / mine.js / glass.js / toggle.js 会重复给同一个 input 绑 change，
// 同一个 --pos 被多个 setInterval 抢着写，动画因此抖动。

const TRACK = 30;                 // 关 = 0px，开 = 30px
const STEPS_FULL = [1, 14, 15];   // 整段 30px 的步进节奏
const FINAL_STEPS = [2, -2, 1, -1];

const posMap = new Map();         // input -> 当前 --pos
const timers = new Map();         // input -> 正在跑的动画

const trackOf = (input) => input.nextElementSibling;

function posOf(input) {
  if (posMap.has(input)) return posMap.get(input);
  const el = trackOf(input);
  const v = el ? parseFloat(el.style.getPropertyValue('--pos')) : NaN;
  return Number.isFinite(v) ? v : (input.checked ? TRACK : 0);
}

function setPos(input, px) {
  posMap.set(input, px);
  const el = trackOf(input);
  if (el) el.style.setProperty('--pos', px + 'px');
}

function animate(input, to) {
  const el = trackOf(input);
  if (!el) return;

  const running = timers.get(input);
  if (running) clearInterval(running);

  let current = posOf(input);
  const dir = to > current ? 1 : -1;
  const remaining = Math.abs(to - current);

  let steps;
  if (remaining === TRACK) {
    steps = STEPS_FULL.slice();
  } else {
    const scale = remaining / TRACK;
    steps = STEPS_FULL.map((s) => Math.max(1, Math.round(s * scale)));
    const sum = steps.reduce((a, b) => a + b, 0);
    let diff = remaining - sum;
    let i = 0;
    while (diff !== 0) {
      if (diff > 0) { steps[i % 3]++; diff--; } else { steps[i % 3]--; diff++; }
      i++;
    }
  }
  steps.push(...FINAL_STEPS);

  let i = 0;
  const timer = setInterval(() => {
    if (i >= steps.length) {
      clearInterval(timer);
      timers.delete(input);
      setPos(input, to);
      return;
    }
    current += steps[i] * dir;
    if (i === steps.length - 1) current = to;
    setPos(input, current);
    i++;
  }, 50);
  timers.set(input, timer);
}

// ---------- 各开关自身的行为（persist=false 时只恢复界面，不写存储） ----------
const behaviors = {
  // 背景图：只切换 #bgLayer 的显隐，body 始终是纯色（见 css/base.css）
  // 默认关闭：localStorage 里没有 bgMode（新用户）时也按关闭处理
  bgToggle(on, persist) {
    const layer = document.getElementById('bgLayer');
    if (layer) {
      layer.classList.toggle('hidden', !on);
      layer.style.display = '';
    }
    // 纯色状态给 body 挂 .no-bg，CSS 据此在顶部铺一排 wiki 手机版头图
    document.body.classList.toggle('no-bg', !on);
    // 背景图开启时给 body 挂 .bg-on，CSS 据此把正文文字切成白色
    document.body.classList.toggle('bg-on', on);
    if (persist) localStorage.setItem('bgMode', on ? 'true' : 'false');
  },

  // 液态玻璃
  glassToggle(on, persist) {
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('glass-mode', on));
    if (persist) localStorage.setItem('glassMode', on ? 'true' : 'false');
  },

  // 折射与色散：默认关闭；开启后玻璃才使用 SVG 位移滤镜
  refractionToggle(on, persist) {
    document.body.classList.toggle('refraction-on', on);
    if (persist) localStorage.setItem('refractionMode', on ? 'true' : 'false');
  },

  // 超炫特效：js/fx.js 靠 body.fx-on 判断是否播特效
  fxToggle(on, persist) {
    document.body.classList.toggle('fx-on', on);
    if (persist) localStorage.setItem('fxMode', on ? 'true' : 'false');
  },
};

// ---------- 从 localStorage 恢复开关状态 ----------
function restore(input) {
  if (input.id === 'bgToggle') {
    // 默认关闭：只有明确存过 'true' 才打开
    input.checked = localStorage.getItem('bgMode') === 'true';
  } else if (input.id === 'glassToggle') {
    input.checked = localStorage.getItem('glassMode') === 'true';
  } else if (input.id === 'refractionToggle') {
    input.checked = localStorage.getItem('refractionMode') === 'true';
  } else if (input.id === 'fxToggle') {
    input.checked = localStorage.getItem('fxMode') === 'true';
  }
  if (behaviors[input.id]) behaviors[input.id](input.checked, false);
}

// ---------- 绑定 ----------
document.querySelectorAll('.toggle_input').forEach((input) => {
  if (!trackOf(input)) return;

  restore(input);
  setPos(input, input.checked ? TRACK : 0);

  input.addEventListener('change', () => {
    if (behaviors[input.id]) behaviors[input.id](input.checked, true);
    animate(input, input.checked ? TRACK : 0);
  });

  // 文字也能点：外层容器是 span 时手动转发一次点击。
  // 不能再用外层 <label> 包住 input——那样点开关会被 label 转发两次，勾选翻过去又翻回来。
  const wrap = input.parentElement;
  if (wrap && wrap.tagName === 'SPAN') {
    wrap.addEventListener('click', (e) => {
      if (e.target === input) return;
      if (e.target.closest && e.target.closest('.normal_toggle')) return; // 开关本体交给浏览器
      input.click();
    });
  }
});
