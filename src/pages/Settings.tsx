import { useEffect, useState } from 'react';
import { desktop, isDesktop, type AiProvider } from '../lib/desktop';
import { runAi } from '../lib/orchestrator';
import { update, useStore } from '../lib/store';

const MODELS: Record<AiProvider, { id: string; label: string }[]> = {
  huggingface: [
    { id: 'openai/gpt-oss-120b:cheapest', label: 'GPT-OSS 120B, cheapest provider (recommended)' },
    { id: 'deepseek-ai/DeepSeek-V3-0324:cheapest', label: 'DeepSeek V3, cheapest provider' },
    { id: 'moonshotai/Kimi-K2-Instruct:cheapest', label: 'Kimi K2, cheapest provider' },
    { id: 'meta-llama/Llama-3.3-70B-Instruct:cheapest', label: 'Llama 3.3 70B, cheapest provider' },
  ],
  anthropic: [
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (balanced)' },
    { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (deepest plans)' },
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest)' },
  ],
};

const KEY_HELP: Record<AiProvider, { name: string; placeholder: string; how: string }> = {
  huggingface: {
    name: 'Hugging Face token', placeholder: 'hf_…',
    how: 'On huggingface.co: Settings, Access Tokens, Create new token, Fine-grained, tick only “Make calls to Inference Providers”, then Create and Copy. Usage comes out of your Hugging Face credits.',
  },
  anthropic: { name: 'Anthropic API key', placeholder: 'sk-ant-…', how: 'From console.anthropic.com, API Keys.' },
};

export default function Settings() {
  const settings = useStore(d => d.settings);
  const provider = settings.provider;
  const [hasKey, setHasKey] = useState(false);
  const [key, setKey] = useState('');
  const [status, setStatus] = useState('');
  const [testing, setTesting] = useState(false);
  const [custom, setCustom] = useState(!MODELS[provider].some(m => m.id === settings.model));

  useEffect(() => { desktop?.secret.has(provider).then(setHasKey); setStatus(''); }, [provider]);
  const set = (patch: Partial<typeof settings>) => update(d => ({ ...d, settings: { ...d.settings, ...patch } }));

  async function test() {
    setTesting(true); setStatus('Testing…');
    try {
      const { promise } = runAi('Reply with exactly: connected', [{ role: 'user', content: 'Say "connected".' }], undefined, 200);
      const out = (await promise).trim();
      setStatus(out ? `Connected. The model replied: “${out.slice(0, 60)}”` : 'Connected, but the model sent an empty reply. Try another model.');
    } catch (e: any) {
      setStatus(e?.message === 'no-key' ? 'No key saved yet.' : `Could not connect: ${String(e?.message || e).slice(0, 220)}`);
    } finally { setTesting(false); }
  }

  const help = KEY_HELP[provider];
  return (
    <div className="page settings">
      <header className="page-head"><div><h1>Settings</h1></div></header>

      <section className="setting">
        <h2>AI connection</h2>
        <p>The AI reads your goal and answers, picks the tools, writes every prompt, and replans after check-ins. Without a connection, the app uses offline templates.</p>
        <div className="seg" role="tablist" aria-label="AI provider">
          <button role="tab" aria-selected={provider === 'huggingface'} onClick={() => { set({ provider: 'huggingface', model: MODELS.huggingface[0].id }); setCustom(false); }}>Hugging Face credits</button>
          <button role="tab" aria-selected={provider === 'anthropic'} onClick={() => { set({ provider: 'anthropic', model: MODELS.anthropic[0].id }); setCustom(false); }}>Anthropic</button>
        </div>
      </section>

      <section className="setting">
        <h2>{help.name}</h2>
        <p>{help.how} It’s encrypted with your computer’s keychain and never shown in the app or sent anywhere except {provider === 'huggingface' ? 'Hugging Face' : 'Anthropic'}.</p>
        {!isDesktop ? <p className="notice">Keys can only be stored in the desktop app.</p> : (
          <form className="row" onSubmit={async e => { e.preventDefault(); await desktop!.secret.set(key, provider); setHasKey(!!key.trim()); setKey(''); setStatus(key.trim() ? 'Saved. Press Test connection to check it.' : 'Key removed.'); }}>
            <input type="password" value={key} onChange={e => setKey(e.target.value)} placeholder={hasKey ? 'Saved. Paste a new one to replace it.' : help.placeholder} aria-label={help.name} autoComplete="off" />
            <button className="btn btn-primary">{key.trim() ? 'Save' : hasKey ? 'Remove' : 'Save'}</button>
          </form>
        )}
        {isDesktop && (
          <div className="row">
            <button className="btn btn-quiet" onClick={test} disabled={!hasKey || testing}>{testing ? 'Testing…' : 'Test connection'}</button>
            {hasKey && <span className="muted small">A key is saved.</span>}
          </div>
        )}
        {status && <p className="muted" role="status">{status}</p>}
      </section>

      <section className="setting">
        <h2>Model</h2>
        <p>{provider === 'huggingface' ? '“Cheapest provider” lets Hugging Face route each request to whichever partner charges least for that model.' : 'Used for every planning job.'}</p>
        <select value={custom ? '__custom' : settings.model} onChange={e => { if (e.target.value === '__custom') setCustom(true); else { setCustom(false); set({ model: e.target.value }); } }} aria-label="Model">
          {MODELS[provider].map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          <option value="__custom">Other model id…</option>
        </select>
        {custom && <input value={settings.model} onChange={e => set({ model: e.target.value.trim() })} placeholder={provider === 'huggingface' ? 'e.g. Qwen/Qwen3-235B-A22B:cheapest' : 'model id'} aria-label="Custom model id" />}
      </section>

      <section className="setting">
        <h2>Ask questions before planning</h2>
        <label className="toggle"><input type="checkbox" checked={settings.askFirst} onChange={e => set({ askFirst: e.target.checked })} /><span>Start every plan with intake questions</span></label>
      </section>

      <section className="setting">
        <h2>Hero scene</h2>
        <p>Paste a Spline scene URL (Export, then Code, then copy the <code>.splinecode</code> link) to replace the tool orbit on Discover with your own 3D scene.</p>
        <input value={settings.heroScene} onChange={e => set({ heroScene: e.target.value.trim() })} placeholder="https://prod.spline.design/…/scene.splinecode" aria-label="Spline scene URL" />
      </section>
    </div>
  );
}
