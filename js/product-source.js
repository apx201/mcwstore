// ========== 商品数据源 ==========
// 商品配置由管理员在开发者模式里加密，然后粘贴到
// https://zh.minecraft.wiki/w/User:APX201/mcwstore/products
// 页面。网站加载时取回密文，解密后替换本地 js/products.js 的商品列表。
// 如果页面不存在、密文错误或没有有效商品，就继续使用本地 products.js。

import { products as localProducts } from './products.js';
import { decryptProductConfig } from './product-crypto.js';
import { wikiApi } from './wiki-api.js';

const PRODUCTS_PAGE = 'User:APX201/mcwstore/products';

let currentProducts = localProducts;
let loadPromise = null;

export function getProducts() {
  return currentProducts;
}

function cleanText(value, max = 240) {
  return String(value ?? '')
    .replace(/[<>"'`&]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanImage(value) {
  const url = String(value ?? '').trim().replace(/[<>"'\s]/g, '');
  if (!url) return 'images/Minecoins.png';
  if (/^(javascript|vbscript|data:text)/i.test(url)) return 'images/Minecoins.png';
  if (/^data:image\//i.test(url)) return url;
  if (/^https?:\/\//i.test(url) || /^images\//i.test(url) || /^\.?\//.test(url)) return url;
  return 'images/Minecoins.png';
}

function normalizeProducts(text) {
  const raw = JSON.parse(text);
  if (!Array.isArray(raw)) throw new Error('商品配置必须是数组');

  const ids = new Set();

  return raw.map((item) => {
    if (!item || typeof item !== 'object') return null;

    const id = cleanText(item.id, 64);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || ids.has(id)) return null;

    const name = cleanText(item.name, 120);
    if (!name) return null;

    const price = Math.floor(Number(item.price));
    if (!Number.isFinite(price) || price < 1) return null;

    let sellPrice;
    if (item.sellPrice !== undefined && item.sellPrice !== null) {
      sellPrice = Math.floor(Number(item.sellPrice));
      if (!Number.isFinite(sellPrice) || sellPrice < 0) return null;
    }

    let stock = -1;
    if (item.stock !== undefined && item.stock !== null) {
      stock = Math.floor(Number(item.stock));
      if (!Number.isFinite(stock) || stock < -1) return null;
    }

    const qualityRaw = Math.floor(Number(item.quality));
    const quality = [1, 2, 3].includes(qualityRaw) ? qualityRaw : 1;

    ids.add(id);

    const product = {
      id,
      name,
      price,
      stock,
      quality,
      achievement: cleanText(item.achievement, 120),
      desc: cleanText(item.desc, 500),
      image: cleanImage(item.image),
    };

    if (sellPrice !== undefined) product.sellPrice = sellPrice;
    return product;
  }).filter(Boolean);
}

// 商品价格变了就丢掉旧的每日价格缓存，避免继续用旧基础价
function commitProducts(list) {
  const signature = JSON.stringify(list.map((p) => [p.id, p.price]));
  const oldSignature = localStorage.getItem('productMarketKey');

  if (oldSignature !== signature) {
    localStorage.setItem('productMarketKey', signature);
    localStorage.removeItem('marketData');
  }

  currentProducts = list;
  window.dispatchEvent(new Event('productsChanged'));
}

async function fetchProductsRaw() {
  const data = await wikiApi({
    action: 'query',
    prop: 'revisions',
    rvprop: 'content',
    rvslots: 'main',
    titles: PRODUCTS_PAGE,
  });

  const page = data && data.query && data.query.pages && data.query.pages[0];
  if (!page || page.missing) return '';

  const revision = page.revisions && page.revisions[0];
  return (revision && revision.slots && revision.slots.main && revision.slots.main.content) || '';
}

export function loadProducts() {
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      const raw = await fetchProductsRaw();
      if (!raw.trim()) throw new Error('商品页面为空');
      const text = decryptProductConfig(raw);
      const list = normalizeProducts(text);
      if (!list.length) throw new Error('商品页面没有有效商品');
      commitProducts(list);
    } catch (e) {
      // 页面不存在、网络失败、密文错误都回退到本地 products.js
      commitProducts(localProducts);
    }
  })();

  return loadPromise;
}

if (document.getElementById('shop') || document.getElementById('ownedList')) {
  loadProducts();
}
