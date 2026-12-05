// ========== 开发者模式入口 ==========
// 在主页连续点击标题 <h1>Minecraft Wiki网店</h1> 5 次，输入密码后开启。
// 密码只存在前端代码里，这只是本地的“趣味门禁”，不是真正的安全登录。

import { enableDevMode } from './debug.js';

const DEV_PASSWORD = '2022001111';
const CLICKS_NEEDED = 5;
const CLICK_WINDOW_MS = 3000;

const title = document.querySelector('.page > h1');

if (title && title.textContent.includes('Minecraft Wiki网店')) {
  let clicks = 0;
  let resetTimer = 0;
  let modal = null;
  let input = null;
  let error = null;

  function buildModal() {
    modal = document.createElement('div');
    modal.className = 'modal-overlay hidden dev-modal';
    modal.id = 'devModal';
    modal.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="devModalTitle">
        <h2 id="devModalTitle">开发者模式</h2>
        <p>请输入开发者密码</p>
        <input id="devPassword" type="password" inputmode="numeric" autocomplete="off" placeholder="开发者密码">
        <div class="dev-error" id="devError" role="alert"></div>
        <div class="modal-actions">
          <button type="button" class="btn" id="devCancel">取消</button>
          <button type="button" class="btn-primary" id="devSubmit">开启</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    input = modal.querySelector('#devPassword');
    error = modal.querySelector('#devError');

    modal.querySelector('#devCancel').addEventListener('click', closeModal);
    modal.querySelector('#devSubmit').addEventListener('click', submit);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal();
    });
  }

  function openModal() {
    if (!modal) buildModal();
    error.textContent = '';
    input.value = '';
    modal.classList.remove('hidden');
    requestAnimationFrame(() => input.focus());
  }

  function closeModal() {
    if (modal) modal.classList.add('hidden');
  }

  function submit() {
    const value = input.value.trim();
    if (value !== DEV_PASSWORD) {
      error.textContent = '密码不正确';
      input.select();
      return;
    }

    closeModal();
    enableDevMode(true);
  }

  title.addEventListener('click', () => {
    clicks += 1;
    clearTimeout(resetTimer);

    if (clicks >= CLICKS_NEEDED) {
      clicks = 0;
      openModal();
      return;
    }

    // 两次点击间隔太久就重新计数，避免“慢慢点 5 次”也能触发
    resetTimer = setTimeout(() => { clicks = 0; }, CLICK_WINDOW_MS);
  });
}
