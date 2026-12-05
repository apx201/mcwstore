// ========== 商品配置的简单加解密 ==========
// 与活动配置使用不同的前缀和密钥，避免两种密文互相解错。
// 同样是前端可逆的混淆，不是安全加密。

const PREFIX = 'MCW-PROD1.';
const KEY = 'mcwstore-products-v1';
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

export function encryptProductConfig(text) {
  const bytes = new TextEncoder().encode(String(text));
  return PREFIX + base64UrlEncode(xorBytes(bytes));
}

export function decryptProductConfig(cipher) {
  const cleaned = String(cipher).replace(/<[^>]*>/g, '').replace(/\s+/g, '');
  if (!cleaned.startsWith(PREFIX)) {
    throw new Error('商品密文前缀不正确');
  }
  const bytes = base64UrlDecode(cleaned.slice(PREFIX.length));
  return new TextDecoder().decode(xorBytes(bytes));
}
