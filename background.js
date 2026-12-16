import { getSettings, getSession, isAllowedUrl, AI_DOMAINS } from './shared.js';

// Rules for AI features that live on a path (mirrors AI_PATHS in shared.js)
const AI_DNR = [
  { urlFilter: '||huggingface.co/chat' },
  { urlFilter: '||github.com/copilot' },
  { urlFilter: '||bing.com/chat' },
  { urlFilter: 'udm=50', requestDomains: ['google.com'] }
];

// Serialise every read-modify-write of the session so events can't clobber each other.
let chain = Promise.resolve();
const locked = fn => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
const save = patch => chrome.storage.local.set(patch);
const normTag = t => String(t || '').trim().toLowerCase().slice(0, 40);

// ---------- Blocking rules ----------
async function applyRules() {
  const [settings, session] = await Promise.all([getSettings(), getSession()]);
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map(r => r.id);
  const addRules = [];

  if (session?.active) {
    const redirect = { type: 'redirect', redirect: { extensionPath: '/blocked.html' } };
    // 1. Everything on the web is blocked (top-level page loads only)...
    addRules.push({ id: 1, priority: 1, action: redirect, condition: { urlFilter: '|http', resourceTypes: ['main_frame'] } });
    // 2. ...except the allowlist (plus search/Stack Overflow while unlocked)
    const unlocked = session.unlockUntil > Date.now();
    const allowed = [...settings.allowlist, ...(unlocked ? settings.unlockDomains : [])];
    if (allowed.length) {
      addRules.push({ id: 2, priority: 2, action: { type: 'allow' }, condition: { requestDomains: allowed, resourceTypes: ['main_frame'] } });
    }
    // 3. AI stays blocked no matter what (highest priority)
    addRules.push({ id: 10, priority: 3, action: redirect, condition: { requestDomains: [...AI_DOMAINS, ...settings.alwaysBlock], resourceTypes: ['main_frame'] } });
    AI_DNR.forEach((c, i) => addRules.push({ id: 11 + i, priority: 3, action: redirect, condition: { ...c, resourceTypes: ['main_frame'] } }));
  }
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
}

// Rules only stop new page loads, so also push already-open tabs to the blocked page.
async function sweepTabs() {
  const [settings, session] = await Promise.all([getSettings(), getSession()]);
  if (!session?.active) return;
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) {
    if (!t.url || !/^https?:/.test(t.url)) continue;
    if (!isAllowedUrl(t.url, settings, session)) {
      const to = chrome.runtime.getURL('blocked.html') + '?u=' + encodeURIComponent(t.url);
      try { await chrome.tabs.update(t.id, { url: to }); } catch { /* tab closed */ }
    }
  }
}

// ---------- Session lifecycle ----------
const startSession = ({ durationMin, goal, sweep }) => locked(async () => {
  if ((await getSession())?.active) return { ok: false, error: 'A session is already running.' };
  const mins = Math.min(240, Math.max(1, Math.round(Number(durationMin) || 25)));
  const now = Date.now();
  const session = {
    id: String(now), active: true, startedAt: now, endsAt: now + mins * 60000, durationMin: mins,
    goal: String(goal || '').trim().slice(0, 80),
    blockedCount: 0, blockedLog: [], stuck: null, unlockUntil: 0,
    stuckCount: 0, unlockCount: 0, selfSolved: 0
  };
  await save({ session });
  await chrome.alarms.create('sessionEnd', { when: session.endsAt });
  await applyRules();
  if (sweep) await sweepTabs();
  return { ok: true };
});

const endSession = outcome => locked(async () => {
  const s = await getSession();
  if (!s?.active) return { ok: false };
  const now = Date.now();
  const done = { ...s, active: false, endedAt: now, outcome, stuck: null, unlockUntil: 0,
    actualMin: Math.max(0, Math.round((Math.min(now, s.endsAt) - s.startedAt) / 60000)) };
  const { history = [] } = await chrome.storage.local.get('history');
  history.unshift(done);
  await save({ history: history.slice(0, 500), session: null });
  await chrome.alarms.clearAll();
  await applyRules();
  return { ok: true, session: done };
});

// ---------- Stuck flow ----------
const stuckStart = () => locked(async () => {
  const s = await getSession();
  if (!s?.active) return { ok: false };
  if (!s.stuck) {
    s.stuck = { startedAt: Date.now(), draftNote: '', draftTag: '' };
    s.stuckCount = (s.stuckCount || 0) + 1;
    await save({ session: s });
  }
  return { ok: true };
});

const stuckDraft = ({ note, tag }) => locked(async () => {
  const s = await getSession();
  if (!s?.stuck) return { ok: false };
  s.stuck.draftNote = String(note || '').slice(0, 2000);
  s.stuck.draftTag = String(tag || '').slice(0, 60);
  await save({ session: s });
  return { ok: true };
});

const stuckCancel = () => locked(async () => {
  const s = await getSession();
  if (!s?.stuck) return { ok: true };
  s.stuck = null;
  s.stuckCount = Math.max(0, (s.stuckCount || 1) - 1);
  await save({ session: s });
  return { ok: true };
});

const addNote = async entry => {
  const { notes = [] } = await chrome.storage.local.get('notes');
  notes.unshift(entry);
  return notes.slice(0, 1000);
};

const stuckUnlock = ({ note, tag }) => locked(async () => {
  const [s, settings] = await Promise.all([getSession(), getSettings()]);
  if (!s?.active || !s.stuck) return { ok: false, error: 'Press "I\'m stuck" first.' };
  const now = Date.now();
  const waited = now - s.stuck.startedAt;
  const need = settings.stuckDelayMin * 60000;
  if (waited < need) return { ok: false, error: `Not yet. ${Math.ceil((need - waited) / 60000)} min left on the wait.` };
  const clean = String(note || '').trim();
  if (clean.length < settings.minNoteChars) return { ok: false, error: `Write at least ${settings.minNoteChars} characters about what you tried.` };

  const notes = await addNote({
    id: String(now), ts: now, sessionId: s.id, goal: s.goal, type: 'unlocked',
    note: clean.slice(0, 2000), tag: normTag(tag), waitedMin: Math.round(waited / 60000)
  });
  s.unlockUntil = now + settings.unlockMin * 60000;
  s.unlockCount = (s.unlockCount || 0) + 1;
  s.stuck = null;
  await save({ session: s, notes });
  await chrome.alarms.create('unlockEnd', { when: s.unlockUntil });
  await applyRules();
  return { ok: true };
});

const stuckSolved = ({ note, tag, gap }) => locked(async () => {
  const s = await getSession();
  if (!s?.active || !s.stuck) return { ok: false };
  const now = Date.now();
  const notes = await addNote({
    id: String(now), ts: now, sessionId: s.id, goal: s.goal, type: 'self-solved',
    note: String(note || '').trim().slice(0, 2000), tag: normTag(tag),
    gap: String(gap || '').trim().slice(0, 300),
    solvedMin: Math.round((now - s.stuck.startedAt) / 6000) / 10
  });
  s.selfSolved = (s.selfSolved || 0) + 1;
  s.stuck = null;
  await save({ session: s, notes });
  return { ok: true };
});

const lastBlocked = async (_m, sender) => {
  const { blockedTabs = {} } = await chrome.storage.session.get('blockedTabs');
  return { url: blockedTabs[sender?.tab?.id] || null };
};

const handlers = {
  start: startSession,
  end: () => endSession('abandoned'),
  stuckStart, stuckDraft, stuckCancel, stuckUnlock, stuckSolved, lastBlocked
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const h = handlers[msg?.type];
  if (!h) return false;
  h(msg, sender).then(sendResponse).catch(e => sendResponse({ ok: false, error: String(e) }));
  return true;
});

// ---------- Count blocked attempts ----------
const recent = new Map();
chrome.webNavigation.onBeforeNavigate.addListener(d => {
  if (d.frameId !== 0 || !/^https?:/.test(d.url)) return;
  locked(async () => {
    const [settings, session] = await Promise.all([getSettings(), getSession()]);
    if (!session?.active || isAllowedUrl(d.url, settings, session)) return;

    const { blockedTabs = {} } = await chrome.storage.session.get('blockedTabs');
    blockedTabs[d.tabId] = d.url;
    await chrome.storage.session.set({ blockedTabs });

    const key = d.tabId + '|' + d.url, now = Date.now();
    if (now - (recent.get(key) || 0) < 2000) return; // same navigation reported twice
    recent.set(key, now);
    session.blockedCount = (session.blockedCount || 0) + 1;
    (session.blockedLog ||= []).push({ t: now, host: new URL(d.url).hostname });
    session.blockedLog = session.blockedLog.slice(-100);
    await save({ session });
  });
});

// ---------- Timers ----------
chrome.alarms.onAlarm.addListener(async a => {
  if (a.name === 'sessionEnd') {
    const r = await endSession('completed');
    if (r.ok) {
      const s = r.session;
      chrome.notifications.create({
        type: 'basic', iconUrl: 'icons/icon128.png', title: 'Session complete',
        message: `${s.durationMin} min of independent coding.` +
          (s.blockedCount ? ` You resisted ${s.blockedCount} blocked attempt${s.blockedCount > 1 ? 's' : ''}.` : ' Zero blocked attempts.')
      });
    }
  } else if (a.name === 'unlockEnd') {
    await locked(async () => { await applyRules(); await sweepTabs(); });
  }
});

// ---------- Keep rules in sync ----------
async function reconcile() {
  const s = await getSession();
  if (s?.active) {
    if (s.endsAt <= Date.now()) await endSession('completed');
    else {
      await chrome.alarms.create('sessionEnd', { when: s.endsAt });
      if (s.unlockUntil > Date.now()) await chrome.alarms.create('unlockEnd', { when: s.unlockUntil });
    }
  }
  await applyRules();
}
chrome.runtime.onInstalled.addListener(reconcile);
chrome.runtime.onStartup.addListener(reconcile);

chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  const flipped = ch.session && (!!ch.session.oldValue?.active !== !!ch.session.newValue?.active);
  if (ch.settings || flipped) locked(applyRules);
});
