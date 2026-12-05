// ========== 活动配置的简单加解密 ==========
// 说明：这是前端可逆的混淆，不是真正的安全加密；密钥在前端代码里，
// 任何人都能解出来。它只用于把活动配置从 Wiki 页面传进网站，防止误改，
// 不承担保密作用。

const PREFIX = 'MCW-ACT1.';
const KEY = 'mcwstore-activity-v1';
const KEY_BYTES = new TextEncoder().encode(KEY);

function xorBytes(bytes) {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    out[i] = bytes[i] ^ KEY_BYTES[i % KEY_BYTES.length];
  }
  return out;
}

function base64UrlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlDecode(text) {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// 把配置文本变成可直接贴到 Wiki 的密文
export function encryptActivityConfig(text) {
  const bytes = new TextEncoder().encode(String(text));
  return PREFIX + base64UrlEncode(xorBytes(bytes));
}

// 从 Wiki 页面内容中取出密文并还原成配置文本
export function decryptActivityConfig(cipher) {
  // Wiki 页面可能把内容包在 <pre> 里，或者带换行/空格
  const cleaned = String(cipher).replace(/<[^>]*>/g, '').replace(/\s+/g, '');
  if (!cleaned.startsWith(PREFIX)) {
    throw new Error('密文前缀不正确');
  }
  const bytes = base64UrlDecode(cleaned.slice(PREFIX.length));
  return new TextDecoder().decode(xorBytes(bytes));
}
