// Session state (current user, settings) + local UI prefs.
export const S = { user: null, settings: null, info: null, badges: {} };
export const can = (mod, act = 'view') => !!(S.user && S.user.permissions && S.user.permissions[mod] && S.user.permissions[mod][act]);
export const prefs = {
  get(k, d) { try { const v = localStorage.getItem('adshop.' + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('adshop.' + k, JSON.stringify(v)); } catch (_) { /* */ } },
};
