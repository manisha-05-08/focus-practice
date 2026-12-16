import { getSession, getSettings, isAiUrl, parseUrl, fmt, esc } from './shared.js';
import { mountStuckPanel } from './stuck-panel.js';

const $ = id => document.getElementById(id);
const NUDGES = [
  'Read the error one more time. What does it say, exactly?',
  'Shrink the problem. What is the smallest thing that still fails?',
  'Check the docs, not the chat.',
  'The struggle is the part that sticks. Ten more minutes.',
  'Say the problem out loud. Half of bugs end there.'
];
$('nudge').textContent = NUDGES[Math.floor(Math.random() * NUDGES.length)];

let url = new URLSearchParams(location.search).get('u');
if (!url) { try { url = (await chrome.runtime.sendMessage({ type: 'lastBlocked' }))?.url; } catch { /* ignore */ } }
const host = parseUrl(url)?.hostname.replace(/^www\./, '') || '';
let stuckMounted = false;

async function render() {
  const [s, settings] = await Promise.all([getSession(), getSettings()]);
  if (!s?.active) {
    $('stamp').hidden = true; $('open').hidden = true; $('stuck').hidden = true;
    document.querySelector('.clockrow').hidden = true; document.querySelector('.bar').hidden = true;
    $('nudge').hidden = true;
    $('title').textContent = 'Session over';
    $('why').innerHTML = url ? `You can open <a href="${esc(url)}">${esc(host || url)}</a> again.` : 'You can browse normally again.';
    return;
  }
  const ai = isAiUrl(url || '', settings);
  $('title').textContent = host ? `${host} is blocked` : 'That page is blocked';
  $('why').textContent = ai
    ? 'AI tools stay blocked for the whole session, even after you unlock search.'
    : 'It is not on your allowlist for this session.';
  const now = Date.now();
  $('clock').textContent = fmt(s.endsAt - now);
  $('bar').style.width = Math.min(100, ((now - s.startedAt) / (s.endsAt - s.startedAt)) * 100) + '%';
  $('meta').textContent = (s.goal ? s.goal + '. ' : '') + `${s.blockedCount || 0} blocked attempt${s.blockedCount === 1 ? '' : 's'} so far.`;
  const links = settings.allowlist.filter(d => !/^(localhost|127\.)/.test(d)).slice(0, 6)
    .map(d => `<a href="https://${esc(d)}">${esc(d)}</a>`).join('');
  if ($('links').innerHTML !== links) $('links').innerHTML = links;
  if (!stuckMounted) { stuckMounted = true; mountStuckPanel($('stuck')); }
}

$('close').onclick = async () => { const t = await chrome.tabs.getCurrent(); if (t) chrome.tabs.remove(t.id); else window.close(); };
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.session) render(); });
setInterval(render, 1000);
render();
