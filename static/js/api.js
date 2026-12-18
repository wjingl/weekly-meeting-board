/* API 客户端 + 登录态管理（localStorage 持久化） */
import { ls } from './ui.js?v=10';

const API = {
  token() { return ls.get('mtoken') || ''; },
  setToken(t) { t ? ls.set('mtoken', t) : ls.del('mtoken'); },
  user() { try { return JSON.parse(ls.get('muser') || 'null'); } catch { return null; } },
  setUser(u) { u ? ls.set('muser', JSON.stringify(u)) : ls.del('muser'); },

  async req(method, path, body) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const t = this.token();
    if (t) headers['Authorization'] = 'Bearer ' + t;
    const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    if (res.status === 401 && this.token()) {
      this.setToken(''); this.setUser(null);
      window.dispatchEvent(new Event('authchange'));
    }
    let data = {};
    try { data = await res.json(); } catch { /* 空响应 */ }
    if (!res.ok) {
      const detail = data.detail;
      const msg = typeof detail === 'string' ? detail
        : (Array.isArray(detail) && detail[0]?.msg ? detail[0].msg : `请求失败（${res.status}）`);
      throw new Error(msg);
    }
    return data;
  },

  get(p) { return this.req('GET', p); },
  post(p, b) { return this.req('POST', p, b ?? {}); },
  put(p, b) { return this.req('PUT', p, b ?? {}); },
  del(p) { return this.req('DELETE', p); },

  async login(username, password) {
    const d = await this.req('POST', '/api/auth/login', { username, password });
    this.setToken(d.token); this.setUser(d.user);
    window.dispatchEvent(new Event('authchange'));
    return d.user;
  },
  async logout() {
    // 通知服务端作废令牌（版本号 +1，已泄露的旧令牌也立即失效）；失败不影响本地登出
    try { await this.req('POST', '/api/auth/logout', {}); } catch { /* 忽略 */ }
    this.setToken(''); this.setUser(null);
    window.dispatchEvent(new Event('authchange'));
  },
};

export default API;
