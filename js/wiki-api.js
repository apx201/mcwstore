// ========== Minecraft Wiki API 小工具 ==========
// 活动配置和商品配置共用；CORS 被拦时自动退化为 JSONP。

const API = 'https://zh.minecraft.wiki/api.php';
const REQUEST_TIMEOUT = 12000;
let jsonpSeq = 0;

function apiUrl(params) {
  const url = new URL(API);
  url.search = new URLSearchParams({
    format: 'json',
    formatversion: '2',
    origin: '*',
    ...params,
  }).toString();
  return url;
}

async function apiFetch(params) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    const res = await fetch(apiUrl(params), {
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && data.error) throw new Error(data.error.info || 'Wiki API 返回错误');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function apiJsonp(params) {
  return new Promise((resolve, reject) => {
    const callback = `__mcwWiki${Date.now().toString(36)}${jsonpSeq++}`;
    const script = document.createElement('script');
    let settled = false;

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { delete window[callback]; } catch (e) { window[callback] = undefined; }
      script.remove();
      fn(value);
    };

    const timer = setTimeout(() => finish(reject, new Error('请求超时')), REQUEST_TIMEOUT);
    window[callback] = (data) => {
      if (data && data.error) finish(reject, new Error(data.error.info || 'Wiki API 返回错误'));
      else finish(resolve, data);
    };
    script.onerror = () => finish(reject, new Error('网络错误'));
    script.src = apiUrl({ ...params, callback }).toString();
    document.head.appendChild(script);
  });
}

export async function wikiApi(params) {
  try {
    return await apiFetch(params);
  } catch (e) {
    return apiJsonp(params);
  }
}
