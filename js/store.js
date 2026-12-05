const KEY = 'shopState';

export function loadState() {
  let state = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (!state) {
    // owned: { 商品id: 已购买数量 }，库存不设限（-1）的商品也能反复买
    // edits: 累计编辑次数（「编辑赚金币」面板用）
    state = { coins: 500, owned: {}, lastClaim: null, inventory: {}, edits: 0 };
    saveState(state);
  }
  // 兼容老数据
  if (!state.inventory) state.inventory = {};
  if (!Number.isFinite(state.edits)) state.edits = 0;

  // 旧版本的 owned 是商品 id 数组（每件最多一个），这里转成 id -> 数量
  if (Array.isArray(state.owned)) {
    const counts = {};
    state.owned.forEach((id) => { counts[id] = (counts[id] || 0) + 1; });
    state.owned = counts;
    saveState(state);
  } else if (!state.owned || typeof state.owned !== 'object') {
    state.owned = {};
  }

  return state;
}

export function saveState(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function buyItem(id, price, maxStock) {
  const state = loadState();
  const owned = state.owned[id] || 0;

  if (state.coins < price) return { ok: false, reason: 'coins' };

  // 库存判断（如果不是无限库存 -1）：只要还有剩余库存就可以继续买
  let currentStock;
  if (maxStock !== -1 && maxStock !== undefined) {
    currentStock = state.inventory[id] !== undefined ? state.inventory[id] : maxStock;
    if (currentStock <= 0) return { ok: false, reason: 'out_of_stock' };
    state.inventory[id] = currentStock - 1; // 扣除库存
  }

  state.coins -= price;
  state.owned[id] = owned + 1;
  saveState(state);
  return { ok: true, state, owned: owned + 1 };
}

export function sellItem(id, sellPrice, maxStock, qty = 1) {
  const state = loadState();
  const owned = state.owned[id] || 0;
  const count = Math.floor(Number(qty));

  if (!Number.isFinite(count) || count <= 0) return { ok: false, reason: 'invalid' };
  if (owned < count) return { ok: false, reason: 'not_enough' };

  state.owned[id] = owned - count;
  if (state.owned[id] <= 0) delete state.owned[id];
  state.coins += sellPrice * count;

  // 恢复库存（不超过商品原本的库存上限）
  if (maxStock !== -1 && maxStock !== undefined) {
    const currentStock = state.inventory[id] !== undefined ? state.inventory[id] : maxStock;
    state.inventory[id] = Math.min(maxStock, currentStock + count);
  }

  saveState(state);
  return { ok: true, state, sold: count, gained: sellPrice * count };
}

// 每检测到一次编辑：金币 +count，累计编辑次数也 +count
export function recordEdit(count = 1) {
  const n = Math.max(0, Math.floor(Number(count)) || 0);
  if (n === 0) return loadState();
  const state = loadState();
  state.coins += n;
  state.edits = (state.edits || 0) + n;
  saveState(state);
  return state;
}

export function claimDaily() {
  const state = loadState();
  const today = new Date().toDateString();
  if (state.lastClaim === today) return { ok: false, reason: 'already' };
  state.coins += 100;
  state.lastClaim = today;
  saveState(state);
  return { ok: true, state };
}