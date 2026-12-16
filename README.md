# Independent Dev: Focus Practice

Timed coding sessions where only docs are reachable. AI is blocked all session.

## Install (2 minutes)
1. Unzip this folder.
2. Open chrome://extensions and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped folder.
4. Open the extension's **Details** and switch on **Allow in Incognito**, so private windows are covered too.
5. Pin the icon to your toolbar.

## Quick test (5 minutes)
1. Open the dashboard (popup > dashboard), set "Wait before search can unlock" to **1** minute, and save.
2. Start a 25 min session. Try opening chatgpt.com, google.com, and react.dev.
3. Press "I'm stuck", wait a minute, write a note, and unlock search. Check that google.com opens and claude.ai or gemini.google.com still do not.
4. End the session and look at the dashboard. Set the wait back to 20.

## Notes
- Blocks top-level page loads only, so your localhost app can still call APIs and load CDNs.
- Settings are locked while a session runs.
- It is a commitment device, not a lock: another browser or your phone still works.
