// Toolkit Studio — Electron main process.
// Responsibilities: window management, local persistence, encrypted API key,
// the AI orchestrator transport (streams from the Anthropic API), embed checks,
// and floating tool windows. The renderer never sees the API key.
const { app, BrowserWindow, ipcMain, shell, safeStorage, Notification, nativeTheme, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');

const isDev = !!process.env.VITE_DEV_SERVER_URL;
let mainWindow = null;
const toolWindows = new Map();

// ---------- local store (JSON file in userData) ----------
const storePath = () => path.join(app.getPath('userData'), 'toolkit-store.json');
// one encrypted key file per AI provider ('secret.bin' kept for the original Anthropic key)
const PROVIDERS = ['anthropic', 'huggingface'];
const cleanProvider = (p) => (PROVIDERS.includes(p) ? p : 'anthropic');
const secretPath = (provider) => path.join(app.getPath('userData'), cleanProvider(provider) === 'anthropic' ? 'secret.bin' : `secret-${cleanProvider(provider)}.bin`);

function readStore() {
  try { return JSON.parse(fs.readFileSync(storePath(), 'utf8')); } catch { return {}; }
}
function writeStore(data) {
  const tmp = storePath() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, storePath());
}

function readApiKey(provider) {
  try {
    const buf = fs.readFileSync(secretPath(provider));
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8');
  } catch { return ''; }
}

// ---------- URL safety (no SSRF into the user's LAN) ----------
function isSafePublicUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
  if (net.isIP(h)) {
    if (/^(10\.|127\.|169\.254\.|192\.168\.|0\.)/.test(h)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
    if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return false;
  }
  return true;
}

// ---------- windows ----------
function createMainWindow() {
  nativeTheme.themeSource = 'dark';
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#060A1E',
    title: 'Toolkit Studio',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    },
  });

  // Every link that tries to open a new window goes to the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafePublicUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    const allowed = isDev ? url.startsWith(process.env.VITE_DEV_SERVER_URL) : url.startsWith('file://');
    if (!allowed) { e.preventDefault(); if (isSafePublicUrl(url)) shell.openExternal(url); }
  });

  if (isDev) mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

// ---------- Level 1 automation: fill the prompt inside a tool window ----------
// Runs inside the tool's page. Finds the most likely prompt box, types the
// prompt into it the way a person would, and shows a small note. It never
// presses Generate/Submit: the person reviews and starts the run themselves.
const FILL_SCRIPT = (prompt) => `(() => {
  const text = ${JSON.stringify(prompt)};
  const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 120 && r.height > 18 && s.visibility !== 'hidden' && s.display !== 'none' && !el.disabled && !el.readOnly; };
  const hint = el => ((el.getAttribute('placeholder') || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('data-placeholder') || '') + ' ' + (el.name || '') + ' ' + (el.id || '')).toLowerCase();
  const KEY = /prompt|describe|imagine|ask|message|type|what.*(want|create|make|build)|idea|script|text|chat|send/;
  const BAD = /search|email|password|user|login|code|coupon|url|name/;
  const nodes = [...document.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""], [role="textbox"], input[type="text"], input:not([type])')].filter(visible);
  if (!nodes.length) return { ok: false, reason: 'no-input' };
  const score = el => { const r = el.getBoundingClientRect(); const h = hint(el); let s = Math.min(r.width * r.height, 400000) / 1000;
    if (KEY.test(h)) s += 300; if (BAD.test(h) && !KEY.test(h)) s -= 400; if (el.tagName === 'TEXTAREA' || el.isContentEditable) s += 150; if (el.tagName === 'INPUT') s -= 50; return s; };
  const el = nodes.sort((a, b) => score(b) - score(a))[0];
  if (score(el) < 0) return { ok: false, reason: 'no-input' };
  el.scrollIntoView({ block: 'center' }); el.focus();
  if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  } else {
    const sel = window.getSelection(); const range = document.createRange(); range.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(range);
    if (!document.execCommand('insertText', false, text)) { el.textContent = text; el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text })); }
  }
  const prev = el.style.boxShadow; el.style.boxShadow = '0 0 0 3px #8A5CFF, 0 0 24px rgba(138,92,255,.7)'; setTimeout(() => { el.style.boxShadow = prev; }, 2500);
  let note = document.getElementById('__toolkit_note');
  if (!note) { note = document.createElement('div'); note.id = '__toolkit_note'; document.documentElement.appendChild(note); }
  note.textContent = 'Prompt filled by Toolkit Studio. Check it, then press Generate.';
  note.setAttribute('style', 'position:fixed;z-index:2147483647;left:50%;bottom:24px;transform:translateX(-50%);background:linear-gradient(90deg,#4F7BFF,#9B5CFF);color:#fff;font:600 14px system-ui,sans-serif;padding:10px 18px;border-radius:999px;box-shadow:0 10px 30px rgba(80,60,200,.5);pointer-events:none');
  setTimeout(() => note && note.remove(), 6000);
  return { ok: true, kind: el.tagName.toLowerCase() };
})()`;

const pendingFill = new Map(); // url -> prompt

function sendFillStatus(url, status) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('tool:fill-status', { url, status });
}

async function fillToolWindow(win, url, prompt, { attempts = 28, delay = 700 } = {}) {
  if (!prompt) return;
  clipboard.writeText(prompt); // always available as a fallback: Ctrl+V
  for (let i = 0; i < attempts; i++) {
    if (win.isDestroyed()) return;
    try {
      const res = await win.webContents.executeJavaScript(FILL_SCRIPT(prompt), true);
      if (res && res.ok) { pendingFill.delete(url); sendFillStatus(url, 'filled'); return; }
    } catch { /* page still loading or navigating */ }
    await new Promise(r => setTimeout(r, delay));
  }
  sendFillStatus(url, 'no-input');
}

function openToolWindow({ url, title, pinned, prompt }) {
  if (!isSafePublicUrl(url)) return { ok: false, error: 'Only public https links can open in a tool window.' };
  const existing = toolWindows.get(url);
  if (existing && !existing.isDestroyed()) {
    existing.focus();
    if (prompt) { sendFillStatus(url, 'filling'); fillToolWindow(existing, url, prompt, { attempts: 6 }); }
    return { ok: true };
  }
  const [x, y] = mainWindow ? mainWindow.getPosition() : [80, 80];
  const win = new BrowserWindow({
    width: 1100, height: 780, x: x + 60, y: y + 40,
    title: title || 'Tool', autoHideMenuBar: true, alwaysOnTop: !!pinned,
    backgroundColor: '#0B1030',
    webPreferences: {
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      // one persistent partition per host so sign-ins stick between sessions
      partition: 'persist:tool-' + new URL(url).hostname,
    },
  });
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    if (isSafePublicUrl(u)) win.loadURL(u);
    return { action: 'deny' };
  });
  if (prompt) { pendingFill.set(url, prompt); sendFillStatus(url, 'filling'); }
  // fill after the first load; sites that redirect to sign-in get retried on the next load
  win.webContents.on('did-finish-load', () => {
    const p = pendingFill.get(url);
    if (p) fillToolWindow(win, url, p);
  });
  win.loadURL(url);
  toolWindows.set(url, win);
  win.on('closed', () => { toolWindows.delete(url); pendingFill.delete(url); });
  return { ok: true };
}

// ---------- IPC ----------
ipcMain.handle('store:get', () => readStore());
ipcMain.handle('store:set', (_e, data) => { writeStore(data); return true; });

ipcMain.handle('secret:has', (_e, provider) => !!readApiKey(provider));
ipcMain.handle('secret:set', (_e, key, provider) => {
  const value = String(key || '').trim();
  if (!value) { try { fs.unlinkSync(secretPath(provider)); } catch {} return true; }
  const buf = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(value) : Buffer.from(value, 'utf8');
  fs.writeFileSync(secretPath(provider), buf);
  return true;
});

ipcMain.handle('shell:open', (_e, url) => { if (isSafePublicUrl(url)) shell.openExternal(url); return true; });
ipcMain.handle('tool:window', (_e, opts) => openToolWindow(opts || {}));
ipcMain.handle('tool:fill', (_e, { url, prompt }) => {
  const win = toolWindows.get(url);
  if (!win || win.isDestroyed()) return { ok: false, error: 'closed' };
  sendFillStatus(url, 'filling');
  fillToolWindow(win, url, String(prompt || ''), { attempts: 6 });
  win.focus();
  return { ok: true };
});

// Does this site allow being framed? Reads X-Frame-Options and CSP frame-ancestors.
ipcMain.handle('embed:check', async (_e, url) => {
  if (!isSafePublicUrl(url)) return { embeddable: false, reason: 'blocked-url' };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(url, { method: 'GET', redirect: 'follow', signal: ctrl.signal });
    clearTimeout(t);
    const xfo = (res.headers.get('x-frame-options') || '').toLowerCase();
    const csp = (res.headers.get('content-security-policy') || '').toLowerCase();
    try { res.body && res.body.cancel(); } catch {}
    if (xfo.includes('deny') || xfo.includes('sameorigin')) return { embeddable: false, reason: 'x-frame-options' };
    const fa = csp.split(';').map(s => s.trim()).find(s => s.startsWith('frame-ancestors'));
    if (fa && !fa.includes('*')) return { embeddable: false, reason: 'frame-ancestors' };
    return { embeddable: true };
  } catch (err) {
    return { embeddable: false, reason: 'unreachable' };
  }
});

ipcMain.handle('notify', (_e, { title, body }) => {
  if (Notification.isSupported()) new Notification({ title: String(title || 'Toolkit Studio'), body: String(body || '') }).show();
  return true;
});

// AI transport: stream a Messages API call, forwarding text deltas to the renderer.
const activeStreams = new Map();
ipcMain.handle('ai:stream', async (event, req) => {
  const { id, system, messages, maxTokens, model } = req || {};
  const provider = cleanProvider(req && req.provider);
  const apiKey = readApiKey(provider);
  const send = (ch, payload) => { if (!event.sender.isDestroyed()) event.sender.send(ch, { id, ...payload }); };
  if (!apiKey) { send('ai:error', { error: 'no-key' }); return { ok: false }; }

  const ctrl = new AbortController();
  activeStreams.set(id, ctrl);
  let full = '';
  try {
    const limit = Math.min(Number(maxTokens) || 8000, 32000);
    const res = provider === 'huggingface'
      // Hugging Face Inference Providers: OpenAI-compatible router, billed to the token owner's credits
      ? await fetch('https://router.huggingface.co/v1/chat/completions', {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: model || 'openai/gpt-oss-120b:cheapest',
            max_tokens: limit,
            messages: [{ role: 'system', content: system }, ...messages],
            stream: true,
          }),
        })
      : await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
          body: JSON.stringify({ model: model || 'claude-sonnet-5-5', max_tokens: limit, system, messages, stream: true }),
        });
    if (!res.ok) {
      const txt = await res.text();
      send('ai:error', { error: `API ${res.status}: ${txt.slice(0, 400)}` });
      return { ok: false };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let idx;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const chunk = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const dataLine = chunk.split('\n').find(l => l.startsWith('data:'));
        if (!dataLine) continue;
        const payload = dataLine.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const evt = JSON.parse(payload);
          const hfText = evt.choices && evt.choices[0] && evt.choices[0].delta && evt.choices[0].delta.content;
          if (hfText) {
            full += hfText;
            send('ai:delta', { text: hfText });
          } else if (evt.error && provider === 'huggingface') {
            send('ai:error', { error: typeof evt.error === 'string' ? evt.error : (evt.error.message || 'stream error') });
          } else if (evt.type === 'content_block_delta' && evt.delta && evt.delta.type === 'text_delta') {
            full += evt.delta.text;
            send('ai:delta', { text: evt.delta.text });
          } else if (evt.type === 'error') {
            send('ai:error', { error: evt.error && evt.error.message || 'stream error' });
          }
        } catch {}
      }
    }
    send('ai:done', { text: full });
    return { ok: true };
  } catch (err) {
    send('ai:error', { error: err.name === 'AbortError' ? 'cancelled' : String(err.message || err) });
    return { ok: false };
  } finally {
    activeStreams.delete(id);
  }
});
ipcMain.handle('ai:cancel', (_e, id) => { const c = activeStreams.get(id); if (c) c.abort(); return true; });

// ---------- lifecycle ----------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('studio.toolkit.app');
    createMainWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
