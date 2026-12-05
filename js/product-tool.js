// ========== 商品配置加解密工具 ==========
// 与活动配置分开：不同的前缀、不同的密钥，两种密文不能互相解密。
// 生成的密文粘贴到 https://zh.minecraft.wiki/w/User:APX201/mcwstore/products

import { encryptProductConfig, decryptProductConfig } from './product-crypto.js';

const PRODUCT_EXAMPLE = JSON.stringify([
  {
    id: 'p1',
    name: '麦泽的玩偶',
    price: 500,
    sellPrice: 460,
    stock: -1,
    quality: 3,
    achievement: '抱着玩偶入睡',
    desc: '一个麦泽的玩偶，很多人喜欢。',
    image: 'https://zh.minecraft.wiki/images/Kiko_Doll.png?57cef&format=original',
  },
], null, 2);

let productTool = null;

function setStatus(text, ok) {
  if (!productTool) return;
  const status = productTool.querySelector('#productToolStatus');
  if (!status) return;
  status.textContent = text;
  status.classList.toggle('ok', !!ok);
  status.classList.toggle('err', !ok);
}

function openProductTool() {
  if (!productTool) buildProductTool();
  productTool.classList.remove('hidden');
  const plain = productTool.querySelector('#productPlain');
  if (plain && !plain.value.trim()) plain.value = PRODUCT_EXAMPLE;
  setStatus('', true);
  requestAnimationFrame(() => {
    if (!plain) return;
    plain.focus();
    plain.setSelectionRange(0, 0);
    plain.scrollTop = 0;
    plain.scrollLeft = 0;
  });
}

function closeProductTool() {
  if (productTool) productTool.classList.add('hidden');
}

function validateProducts(text) {
  const raw = JSON.parse(text);
  if (!Array.isArray(raw)) throw new Error('商品配置必须是 JSON 数组');
  if (!raw.length) throw new Error('商品配置不能为空');

  const ids = new Set();

  raw.forEach((item, index) => {
    const n = index + 1;
    if (!item || typeof item !== 'object') throw new Error(`第 ${n} 个商品格式不正确`);

    const id = String(item.id || '').trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error(`第 ${n} 个商品 id 不合法`);
    if (ids.has(id)) throw new Error(`商品 id「${id}」重复`);
    ids.add(id);

    if (!String(item.name || '').trim()) throw new Error(`第 ${n} 个商品缺少 name`);

    const price = Number(item.price);
    if (!Number.isFinite(price) || price < 1) throw new Error(`第 ${n} 个商品 price 需要 ≥ 1`);

    if (item.sellPrice !== undefined && item.sellPrice !== null) {
      const sell = Number(item.sellPrice);
      if (!Number.isFinite(sell) || sell < 0) throw new Error(`第 ${n} 个商品 sellPrice 需要 ≥ 0`);
    }

    if (item.stock !== undefined && item.stock !== null) {
      const stock = Number(item.stock);
      if (!Number.isInteger(stock) || stock < -1) throw new Error(`第 ${n} 个商品 stock 需要是 ≥ -1 的整数`);
    }

    if (item.quality !== undefined) {
      const quality = Number(item.quality);
      if (![1, 2, 3].includes(quality)) throw new Error(`第 ${n} 个商品 quality 只能是 1/2/3`);
    }

    if (item.image !== undefined && typeof item.image !== 'string') {
      throw new Error(`第 ${n} 个商品 image 需要是字符串`);
    }
  });

  return raw;
}

function buildProductTool() {
  productTool = document.createElement('div');
  productTool.className = 'modal-overlay hidden dev-modal activity-tool-modal product-tool-modal';
  productTool.id = 'productToolModal';
  productTool.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="productToolTitle">
      <div class="dev-modal-head">
        <h2 id="productToolTitle">商品配置加解密工具</h2>
        <button type="button" class="dev-modal-close" id="productToolCloseTop" aria-label="关闭">×</button>
      </div>

      <p>写商品数组 → 加密 → 复制密文 → 粘贴到 Wiki 商品页。页面里只保留密文；商品密文与活动密文是两套密钥，不能互相解密。</p>

      <div class="activity-tool-grid">
        <div>
          <label for="productPlain">商品 JSON</label>
          <textarea id="productPlain" spellcheck="false"></textarea>
        </div>
        <div>
          <label for="productCipher">加密密文</label>
          <textarea id="productCipher" spellcheck="false"></textarea>
        </div>
      </div>

      <div class="activity-tool-actions">
        <button type="button" class="btn-primary" id="productEncrypt">加密 →</button>
        <button type="button" class="btn" id="productDecrypt">← 解密</button>
        <button type="button" class="btn" id="productCopy">复制密文</button>
        <a class="btn" href="https://zh.minecraft.wiki/w/User:APX201/mcwstore/products" target="_blank" rel="noopener">打开 Wiki 商品页</a>
        <button type="button" class="btn" id="productToolClose">关闭</button>
      </div>

      <div class="activity-tool-status" id="productToolStatus" role="status"></div>

      <details class="activity-tool-help">
        <summary>完整参数与示例</summary>
        <div class="activity-tool-help-body">
          <p>商品配置是一个 JSON 数组，每个对象对应商店里的一张商品卡。这个页面存在时会替换本地 <code>js/products.js</code> 的商品列表；页面不存在、为空或密文错误时自动继续使用本地商品。</p>

          <table class="activity-tool-table">
            <thead>
              <tr><th>字段</th><th>类型</th><th>必填</th><th>说明</th></tr>
            </thead>
            <tbody>
              <tr><td><code>id</code></td><td>string</td><td>是</td><td>唯一标识，只能用字母、数字、下划线、短横线；改了会丢失该商品的已购/库存记录</td></tr>
              <tr><td><code>name</code></td><td>string</td><td>是</td><td>商品名，显示在商店按钮和「我的」页面</td></tr>
              <tr><td><code>price</code></td><td>number</td><td>是</td><td>基础价，≥ 1；实际购买价仍会按每日行情上下浮动</td></tr>
              <tr><td><code>sellPrice</code></td><td>number</td><td>否</td><td>基础回收价，≥ 0；省略时按基础价的一半计算</td></tr>
              <tr><td><code>stock</code></td><td>number</td><td>否</td><td>库存；<code>-1</code> 或省略 = 无限，<code>0</code> = 已售罄，正数 = 有限库存</td></tr>
              <tr><td><code>quality</code></td><td>number</td><td>否</td><td>1 普通 / 2 稀有 / 3 史诗；省略默认 1，史诗首次购买触发成就</td></tr>
              <tr><td><code>achievement</code></td><td>string</td><td>否</td><td>史诗商品首次购买时成就弹窗里的名字</td></tr>
              <tr><td><code>desc</code></td><td>string</td><td>否</td><td>商品描述，显示在「我的」页面；远程配置会按纯文本处理</td></tr>
              <tr><td><code>image</code></td><td>string</td><td>否</td><td>图片 URL；支持 http(s)、images/ 相对路径、data:image/</td></tr>
            </tbody>
          </table>

          <p><strong>注意：</strong>远程商品会整体替换本地商品列表；商品 id 必须唯一；修改已有商品的 stock/price 后，旧的本地库存/行情缓存可能需要重置数据或等行情刷新才会完全同步。远程字段会按纯文本清洗，不支持 HTML。</p>

          <div id="productToolExamples"></div>
        </div>
      </details>
    </div>
  `;
  document.body.appendChild(productTool);

  const plain = productTool.querySelector('#productPlain');
  const cipher = productTool.querySelector('#productCipher');

  const close = () => closeProductTool();
  productTool.querySelector('#productToolCloseTop').addEventListener('click', close);
  productTool.querySelector('#productToolClose').addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !productTool.classList.contains('hidden')) close();
  });
  // 刻意不监听遮罩点击：只能点关闭按钮或按 Esc 退出，避免误触旁边关闭

  productTool.querySelector('#productEncrypt').addEventListener('click', () => {
    try {
      const parsed = validateProducts(plain.value);
      cipher.value = encryptProductConfig(JSON.stringify(parsed, null, 2));
      setStatus('已加密。复制密文并粘贴到 Wiki 商品页。', true);
    } catch (err) {
      setStatus(err.message || '加密失败', false);
    }
  });

  productTool.querySelector('#productDecrypt').addEventListener('click', () => {
    try {
      if (!cipher.value.trim()) throw new Error('请先粘贴密文');
      const text = decryptProductConfig(cipher.value);
      try {
        plain.value = JSON.stringify(JSON.parse(text), null, 2);
      } catch (e) {
        plain.value = text;
      }
      setStatus('已解密。', true);
    } catch (err) {
      setStatus(err.message || '解密失败', false);
    }
  });

  productTool.querySelector('#productCopy').addEventListener('click', async () => {
    if (!cipher.value.trim()) {
      setStatus('没有可复制的密文', false);
      return;
    }

    try {
      await navigator.clipboard.writeText(cipher.value);
      setStatus('密文已复制。', true);
    } catch (err) {
      cipher.focus();
      cipher.select();
      try {
        document.execCommand('copy');
        setStatus('密文已复制。', true);
      } catch (e) {
        setStatus('复制失败，请手动选择密文复制。', false);
      }
    }
  });

  const exampleWrap = document.createElement('div');
  exampleWrap.className = 'activity-tool-example';

  const exampleHead = document.createElement('div');
  exampleHead.className = 'activity-tool-example-head';

  const exampleTitle = document.createElement('strong');
  exampleTitle.textContent = '商品配置示例';

  const fill = document.createElement('button');
  fill.type = 'button';
  fill.className = 'btn';
  fill.textContent = '填入编辑器';
  fill.addEventListener('click', () => {
    plain.value = PRODUCT_EXAMPLE;
    cipher.value = '';
    setStatus('已填入商品示例', true);
    plain.focus();
    plain.setSelectionRange(0, 0);
    plain.scrollTop = 0;
    plain.scrollLeft = 0;
  });

  exampleHead.append(exampleTitle, fill);

  const pre = document.createElement('pre');
  pre.className = 'activity-tool-example-code';
  pre.textContent = PRODUCT_EXAMPLE;

  exampleWrap.append(exampleHead, pre);
  productTool.querySelector('#productToolExamples').appendChild(exampleWrap);
}

export { openProductTool };
