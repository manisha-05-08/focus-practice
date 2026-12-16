// Shared constants and helpers (used by background, popup, blocked page, dashboard)

export const DEFAULTS = {
  allowlist: [
    'developer.mozilla.org', 'react.dev', 'reactjs.org', 'typescriptlang.org',
    'redux-toolkit.js.org', 'redux.js.org', 'mui.com', 'nodejs.org', 'web.dev',
    'developer.chrome.com', 'caniuse.com', 'vite.dev', 'vitejs.dev',
    'localhost', '127.0.0.1'
  ],
  // Opened temporarily by the "stuck" flow. AI sites are never included.
  unlockDomains: ['stackoverflow.com', 'stackexchange.com', 'google.com', 'bing.com', 'duckduckgo.com'],
  alwaysBlock: [], // extra domains you want blocked on top of the built-in AI list
  stuckDelayMin: 20,
  unlockMin: 10,
  minNoteChars: 40
};

// Blocked for the whole session, even while search is unlocked.
export const AI_DOMAINS = [
  'chatgpt.com', 'chat.openai.com', 'openai.com', 'claude.ai', 'anthropic.com',
  'gemini.google.com', 'aistudio.google.com', 'bard.google.com', 'notebooklm.google.com',
  'copilot.microsoft.com', 'perplexity.ai', 'poe.com', 'you.com', 'phind.com',
  'deepseek.com', 'grok.com', 'x.ai', 'chat.mistral.ai', 'lechat.mistral.ai',
  'meta.ai', 'duck.ai', 'character.ai', 'blackbox.ai', 'v0.dev', 'bolt.new',
  'lovable.dev', 'codeium.com', 'windsurf.com', 'cursor.com', 'kimi.com',
  'qwen.ai', 'chat.qwen.ai', 'pi.ai'
];

// AI features that live on a path of an otherwise-allowed domain.
export const AI_PATHS = [
  { host: 'huggingface.co', test: u => u.pathname.startsWith('/chat') },
  { host: 'github.com', test: u => u.pathname.startsWith('/copilot') },
  { host: 'bing.com', test: u => u.pathname.startsWith('/chat') },
  { host: 'google.com', test: u => u.searchParams.get('udm') === '50' } // Google "AI Mode"
];

export const TOPICS = [
  'closures', 'async/await', 'useEffect deps', 'state updates', 'TypeScript generics',
  'type narrowing', 'CSS flex/grid', 'event handling', 'array methods', 'forms',
  'fetch + error handling', 'redux toolkit', 'accessibility', 'debugging'
];

export function parseUrl(s) { try { return new URL(s); } catch { return null; } }
export function inList(host, list) { return list.some(d => host === d || host.endsWith('.' + d)); }

export function isAiUrl(urlStr, settings) {
  const u = parseUrl(urlStr);
  if (!u) return false;
  const h = u.hostname.toLowerCase();
  if (inList(h, [...AI_DOMAINS, ...(settings?.alwaysBlock || [])])) return true;
  return AI_PATHS.some(p => inList(h, [p.host]) && p.test(u));
}

export function isAllowedUrl(urlStr, settings, session) {
  const u = parseUrl(urlStr);
  if (!u || !/^https?:$/.test(u.protocol)) return true; // not a web page
  if (isAiUrl(urlStr, settings)) return false;
  const h = u.hostname.toLowerCase();
  const unlocked = !!session && session.unlockUntil > Date.now();
  return inList(h, settings.allowlist) || (unlocked && inList(h, settings.unlockDomains));
}

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULTS, ...(settings || {}) };
}
export async function getSession() {
  const { session } = await chrome.storage.local.get('session');
  return session || null;
}

export function fmt(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function normDomain(s) {
  return String(s).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[\/?#:\s]/)[0];
}
export function parseList(text) {
  return [...new Set(String(text).split(/[\n,]+/).map(normDomain).filter(Boolean))];
}
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
