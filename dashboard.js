import { DEFAULTS, getSettings, getSession, parseList, esc } from './shared.js';

const $ = id => document.getElementById(id);
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const mondayOf = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const short = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const avg = a => a.length ? a.reduce((x, y) => x + (y.blockedCount || 0), 0) / a.length : 0;
const clamp = (v, lo, hi, d) => Number.isFinite(+v) && v !== '' ? Math.min(hi, Math.max(lo, Math.round(+v))) : d;

function bars(el, items) {
  if (!items.length) { el.innerHTML = '<p class="empty">Nothing here yet. Finish a session.</p>'; return; }
  const max = Math.max(1, ...items.map(i => i.v));
  el.innerHTML = items.map(i => `<div class="col"><span class="val mono">${i.v}</span><div class="barv" style="height:${Math.max(3, Math.round(i.v / max * 90))}px"></div><span class="lab">${esc(i.l)}</span></div>`).join('');
}

async function render() {
  const { history = [], notes = [] } = await chrome.storage.local.get(['history', 'notes']);
  const done = history.filter(h => h.outcome === 'completed');

  // streak: consecutive days with a completed session, ending today or yesterday
  const days = new Set(done.map(h => dayKey(h.endedAt)));
  let streak = 0, d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }

  const wk = done.filter(h => h.endedAt >= mondayOf(Date.now()));
  const wkMin = wk.reduce((a, h) => a + (h.actualMin || 0), 0);
  const last5 = history.slice(0, 5), prev5 = history.slice(5, 10);
  const trend = prev5.length && last5.length
    ? (() => { const diff = avg(last5) - avg(prev5); return `${diff <= 0 ? 'down' : 'up'} ${Math.abs(diff).toFixed(1)} vs previous 5`; })()
    : 'needs 6+ sessions to compare';
  const solved = history.reduce((a, h) => a + (h.selfSolved || 0), 0);
  const unlocked = history.reduce((a, h) => a + (h.unlockCount || 0), 0);
  const solvedPct = solved + unlocked ? Math.round(solved / (solved + unlocked) * 100) + '%' : 'n/a';

  $('sub').textContent = `${done.length} completed session${done.length === 1 ? '' : 's'} in total.`;
  $('stats').innerHTML = [
    [streak, 'day streak', streak ? 'keep it going' : 'finish one today'],
    [wk.length, 'sessions this week', `${wkMin} min of focus`],
    [avg(last5).toFixed(1), 'blocked attempts per session', trend],
    [solvedPct, 'stuck moments solved solo', `${solved} solo, ${unlocked} unlocked`]
  ].map(([n, l, s]) => `<div class="stat"><b class="mono">${n}</b><span>${l}</span><small>${s}</small></div>`).join('');

  // sessions per week (8 weeks)
  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const start = mondayOf(Date.now()) - i * 7 * 864e5;
    weeks.push({ l: short(start), v: done.filter(h => h.endedAt >= start && h.endedAt < start + 7 * 864e5).length });
  }
  bars($('weekChart'), history.length ? weeks : []);
  bars($('blockChart'), history.slice(0, 12).reverse().map(h => ({ l: short(h.endedAt), v: h.blockedCount || 0 })));

  // topics
  const tally = {};
  notes.forEach(n => { const k = n.tag || ''; if (k) tally[k] = (tally[k] || 0) + 1; });
  const top = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 8);
  $('gaps').innerHTML = top.length
    ? top.map(([k, v]) => `<div class="gaprow"><span>${esc(k)}</span><div class="gapbar"><i style="width:${v / top[0][1] * 100}%"></i></div><b class="mono">${v}</b></div>`).join('')
    : '<p class="empty">Tag your stuck notes with a topic and the most common ones show up here.</p>';

  // history
  $('hist').innerHTML = history.length
    ? `<thead><tr><th>Date</th><th>Goal</th><th>Min</th><th>Result</th><th>Blocked</th></tr></thead><tbody>` +
      history.slice(0, 12).map(h => `<tr><td>${short(h.endedAt)}</td><td>${esc(h.goal || '-')}</td><td class="mono">${h.actualMin}/${h.durationMin}</td><td><span class="tag ${h.outcome}">${h.outcome}</span></td><td class="mono">${h.blockedCount || 0}</td></tr>`).join('') + '</tbody>'
    : '<tbody><tr><td class="empty">No sessions yet. Start one from the toolbar icon.</td></tr></tbody>';

  // notes
  $('notes').innerHTML = notes.length
    ? notes.slice(0, 30).map(n => `
      <article class="note ${n.type}">
        <div class="row between"><span class="tag ${n.type}">${n.type === 'unlocked' ? 'unlocked search' : 'solved solo'}</span>
          <span class="hint">${short(n.ts)}${n.goal ? ' · ' + esc(n.goal) : ''}${n.tag ? ' · ' + esc(n.tag) : ''}</span></div>
        ${n.note ? `<p>${esc(n.note)}</p>` : ''}
        ${n.gap ? `<p class="gap"><b>Gap:</b> ${esc(n.gap)}</p>` : ''}
      </article>`).join('')
    : '<p class="empty">When you get stuck, what you tried and what you learned is saved here.</p>';

  // settings form
  const [settings, session] = await Promise.all([getSettings(), getSession()]);
  const locked = !!session?.active;
  $('lockmsg').hidden = !locked;
  document.querySelectorAll('#form textarea, #form input, #form button').forEach(el => el.disabled = locked);
  $('clear').disabled = locked;
  if (!$('form').dataset.filled || !document.activeElement?.closest('#form')) {
    $('s-allow').value = settings.allowlist.join('\n');
    $('s-unlock').value = settings.unlockDomains.join('\n');
    $('s-block').value = settings.alwaysBlock.join('\n');
    $('s-delay').value = settings.stuckDelayMin;
    $('s-unlockmin').value = settings.unlockMin;
    $('s-chars').value = settings.minNoteChars;
    $('form').dataset.filled = '1';
  }
}

$('form').onsubmit = async e => {
  e.preventDefault();
  const next = {
    allowlist: parseList($('s-allow').value),
    unlockDomains: parseList($('s-unlock').value),
    alwaysBlock: parseList($('s-block').value),
    stuckDelayMin: clamp($('s-delay').value, 1, 120, DEFAULTS.stuckDelayMin),
    unlockMin: clamp($('s-unlockmin').value, 1, 60, DEFAULTS.unlockMin),
    minNoteChars: clamp($('s-chars').value, 0, 500, DEFAULTS.minNoteChars)
  };
  await chrome.storage.local.set({ settings: next });
  $('saved').textContent = 'Saved.';
  setTimeout(() => $('saved').textContent = '', 2000);
};
$('reset').onclick = async () => {
  await chrome.storage.local.set({ settings: { ...DEFAULTS } });
  $('form').dataset.filled = ''; render();
  $('saved').textContent = 'Defaults restored.';
};
$('export').onclick = async () => {
  const data = await chrome.storage.local.get(['history', 'notes', 'settings']);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = 'focus-practice-export.json'; a.click();
};
let armed = false;
$('clear').onclick = async () => {
  if (!armed) { armed = true; $('clear').textContent = 'Click again to delete everything'; return; }
  await chrome.storage.local.remove(['history', 'notes']);
  armed = false; $('clear').textContent = 'Clear all history'; render();
};

chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local') render(); });
render();
