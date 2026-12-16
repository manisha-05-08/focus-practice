// The "I'm stuck" flow, shared by the popup and the blocked page.
import { fmt, getSession, getSettings, esc, TOPICS } from './shared.js';

const send = (type, extra = {}) => chrome.runtime.sendMessage({ type, ...extra });

const CHECKLIST = [
  'Read the whole error message, slowly',
  'Reproduce it in the smallest possible example',
  'console.log the values just before it breaks',
  'Re-read the docs page for the thing you are using',
  'Explain the problem out loud, line by line'
];

export function mountStuckPanel(root) {
  let mode = null, session = null, settings = null, draftTimer = null;
  const q = id => root.querySelector('#sp-' + id);

  async function refresh() {
    [session, settings] = await Promise.all([getSession(), getSettings()]);
    const next = !session?.active ? 'none' : session.stuck ? 'stuck' : 'idle';
    if (next !== mode) { mode = next; build(); }
    update();
  }

  function build() {
    if (mode === 'none') { root.innerHTML = ''; return; }
    const banner = '<div class="unlock" id="sp-ub" hidden></div>';

    if (mode === 'idle') {
      root.innerHTML = banner + `
        <div class="stuckbox">
          <button class="btn ghost wide" id="sp-go">I'm stuck</button>
          <p class="hint">Before you press it: read the error, shrink the problem, console.log, re-read the docs.</p>
        </div>`;
      q('go').onclick = async () => { await send('stuckStart'); refresh(); };
      return;
    }

    root.innerHTML = banner + `
      <div class="stuckbox open">
        <div class="row between">
          <strong>Stuck for <span class="mono" id="sp-el">00:00</span></strong>
          <button class="link" id="sp-cancel">never mind</button>
        </div>
        <div class="bar"><div id="sp-bar"></div></div>
        <p class="hint" id="sp-wait"></p>
        <div class="checks">${CHECKLIST.map(t => `<label class="ck"><input type="checkbox"> <span>${esc(t)}</span></label>`).join('')}</div>
        <label for="sp-note">What did you try, and what do you think is wrong?</label>
        <textarea id="sp-note" rows="4" placeholder="I tried… I think the cause is…"></textarea>
        <p class="hint" id="sp-count"></p>
        <label for="sp-tag">Topic you may be missing <i>(optional)</i></label>
        <input id="sp-tag" list="sp-tags" maxlength="40" placeholder="e.g. useEffect deps">
        <datalist id="sp-tags">${TOPICS.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
        <p class="err" id="sp-err" hidden></p>
        <div class="row gap">
          <button class="btn" id="sp-unlock" disabled>Unlock search</button>
          <button class="btn good" id="sp-solved">I solved it</button>
        </div>
        <div id="sp-gapbox" class="gapbox" hidden>
          <label for="sp-gap">What was the gap? <i>(one line, optional)</i></label>
          <input id="sp-gap" maxlength="300" placeholder="e.g. forgot the dependency array re-runs the effect">
          <button class="btn good" id="sp-gapsave">Save and keep going</button>
        </div>
      </div>`;

    const note = q('note'), tag = q('tag');
    note.value = session.stuck.draftNote || '';
    tag.value = session.stuck.draftTag || '';
    const onInput = () => {
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => send('stuckDraft', { note: note.value, tag: tag.value }), 400);
      update();
    };
    note.oninput = onInput; tag.oninput = onInput;
    q('cancel').onclick = async () => { await send('stuckCancel'); refresh(); };
    q('unlock').onclick = async () => {
      const r = await send('stuckUnlock', { note: note.value, tag: tag.value });
      if (r?.ok) return refresh();
      q('err').textContent = r?.error || 'Something went wrong.'; q('err').hidden = false;
    };
    q('solved').onclick = () => { q('gapbox').hidden = false; q('gap').focus(); };
    q('gapsave').onclick = async () => {
      await send('stuckSolved', { note: note.value, tag: tag.value, gap: q('gap').value });
      refresh();
    };
  }

  function update() {
    if (mode === 'none') return;
    const now = Date.now();
    const ub = q('ub');
    if (session.unlockUntil > now) {
      ub.hidden = false;
      ub.textContent = `Search unlocked, ${fmt(session.unlockUntil - now)} left. AI stays blocked.`;
    } else ub.hidden = true;
    if (mode !== 'stuck') return;

    const need = settings.stuckDelayMin * 60000;
    const el = now - session.stuck.startedAt;
    const len = q('note').value.trim().length;
    q('el').textContent = fmt(el);
    q('bar').style.width = Math.min(100, (el / need) * 100) + '%';
    q('wait').textContent = el < need
      ? `Search can unlock in ${fmt(need - el)}. Work the checklist while you wait.`
      : 'The wait is over. Write your note to unlock search.';
    q('count').textContent = `${len}/${settings.minNoteChars} characters`;
    q('unlock').disabled = el < need || len < settings.minNoteChars;
    q('unlock').textContent = `Unlock search for ${settings.unlockMin} min`;
  }

  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.session || ch.settings)) refresh(); });
  setInterval(() => { if (session) update(); }, 1000);
  refresh();
}
