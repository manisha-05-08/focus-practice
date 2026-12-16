import { getSession, getSettings, fmt, esc } from './shared.js';
import { mountStuckPanel } from './stuck-panel.js';

const app = document.getElementById('app');
const send = (type, extra = {}) => chrome.runtime.sendMessage({ type, ...extra });
const $ = id => document.getElementById(id);
let viewKey = null, cur = null, dur = 45;

async function refresh() {
  cur = await getSession();
  const key = cur?.active ? 'active:' + cur.id : 'idle';
  if (key !== viewKey) { viewKey = key; cur?.active ? renderActive() : await renderIdle(); }
  if (cur?.active) updateActive();
}

function mondayOf(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }

async function renderIdle() {
  const [{ history = [] }, settings] = await Promise.all([chrome.storage.local.get('history'), getSettings()]);
  const wk = history.filter(h => h.outcome === 'completed' && h.endedAt >= mondayOf(Date.now()));
  const mins = wk.reduce((a, h) => a + (h.actualMin || 0), 0);
  const last = history[0];
  app.innerHTML = `
    <header class="top"><span class="brand">Focus practice</span><button class="link" id="dash">dashboard</button></header>
    <h1>Practice without a safety net</h1>
    <p class="sub">AI and search are blocked. The docs stay open.</p>
    <label>How long?</label>
    <div class="chips" id="chips">
      ${[25, 45, 60].map(m => `<button type="button" data-m="${m}" class="${m === dur ? 'on' : ''}">${m} min</button>`).join('')}
      <input id="custom" type="number" min="1" max="240" placeholder="custom">
    </div>
    <label for="goal">What are you practicing? <i>(optional)</i></label>
    <input id="goal" maxlength="80" placeholder="e.g. debounced search input in React">
    <label class="inline"><input type="checkbox" id="sweep" checked> Also block tabs that are already open</label>
    <button class="btn primary wide" id="start">Start session</button>
    <p class="err" id="err" hidden></p>
    <p class="week">${wk.length} session${wk.length === 1 ? '' : 's'} this week, ${mins} min.${last ? ` Last session: ${last.blockedCount || 0} blocked attempt${last.blockedCount === 1 ? '' : 's'}.` : ''}</p>
    <details><summary>Open during sessions</summary><p class="hint">${settings.allowlist.map(esc).join(', ')}</p></details>`;
  $('dash').onclick = () => chrome.runtime.openOptionsPage();
  $('chips').addEventListener('click', e => {
    const b = e.target.closest('button[data-m]'); if (!b) return;
    dur = +b.dataset.m; $('custom').value = '';
    [...$('chips').querySelectorAll('button')].forEach(x => x.classList.toggle('on', x === b));
  });
  $('custom').oninput = e => { if (e.target.value) { dur = +e.target.value; $('chips').querySelectorAll('button').forEach(x => x.classList.remove('on')); } };
  $('start').onclick = async () => {
    const r = await send('start', { durationMin: dur, goal: $('goal').value, sweep: $('sweep').checked });
    if (!r?.ok) { $('err').textContent = r?.error || 'Could not start.'; $('err').hidden = false; }
  };
}

function renderActive() {
  app.innerHTML = `
    <header class="top"><span class="brand live">Session running</span><button class="link" id="dash">dashboard</button></header>
    <div class="clock mono" id="clock">--:--</div>
    <div class="bar"><div id="bar"></div></div>
    <p class="goal" id="goal"></p>
    <div class="stats">
      <div><b id="n-blocked">0</b><span>blocked</span></div>
      <div><b id="n-stuck">0</b><span>stuck</span></div>
      <div><b id="n-solved">0</b><span>solved solo</span></div>
    </div>
    <div id="stuck"></div>
    <button class="btn quiet wide" id="end">End session early</button>`;
  $('dash').onclick = () => chrome.runtime.openOptionsPage();
  mountStuckPanel($('stuck'));
  let armed = false;
  $('end').onclick = async () => {
    if (!armed) { armed = true; $('end').textContent = 'Really end? It will be logged as abandoned.'; return; }
    await send('end');
  };
}

function updateActive() {
  const s = cur, now = Date.now();
  $('clock').textContent = fmt(s.endsAt - now);
  $('bar').style.width = Math.min(100, ((now - s.startedAt) / (s.endsAt - s.startedAt)) * 100) + '%';
  $('goal').textContent = s.goal ? s.goal : 'No goal set';
  $('n-blocked').textContent = s.blockedCount || 0;
  $('n-stuck').textContent = s.stuckCount || 0;
  $('n-solved').textContent = s.selfSolved || 0;
}

chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.session) refresh(); });
setInterval(() => { if (cur?.active && $('clock')) updateActive(); }, 1000);
refresh();
