import { useRef, useState } from 'react';
import { Icon } from '../components/ui';
import { WORK_TEMPLATES } from '../data/workTemplates';
import { buildWorkTool, toolFromTemplate } from '../lib/workEngine';
import { navigate } from '../lib/router';
import { uid, update, useStore } from '../lib/store';
import type { WorkTool } from '../lib/types';

const EXAMPLES = [
  'Turn a sales call transcript into CRM notes and next steps',
  'Rewrite a policy document as a one-page FAQ for new hires',
  'Score job applicants against our requirements',
  'Summarise a contract into key dates, money and risks',
];

export function saveWorkTool(t: WorkTool) {
  update(d => ({ ...d, workTools: [t, ...d.workTools.filter(x => x.id !== t.id)] }));
}

export default function WorkTools() {
  const tools = useStore(d => d.workTools);
  const runs = useStore(d => d.workRuns);
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function build(e?: React.FormEvent) {
    e?.preventDefault();
    if (!request.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const tool = await buildWorkTool(request.trim());
      saveWorkTool(tool);
      navigate(`/work/${tool.id}`);
    } catch (x: any) { setError(x?.message || 'Could not build that tool.'); }
    finally { setBusy(false); }
  }

  function startFromTemplate(key: string) {
    const t = toolFromTemplate(key);
    saveWorkTool(t);
    navigate(`/work/${t.id}`);
  }

  async function importTool(file: File) {
    try {
      const raw = JSON.parse(await file.text());
      if (!raw.name || !Array.isArray(raw.inputs) || !Array.isArray(raw.steps)) throw new Error();
      const t: WorkTool = { ...raw, id: uid(), createdAt: new Date().toISOString(), source: raw.source || 'template' };
      saveWorkTool(t); navigate(`/work/${t.id}`);
    } catch { setError('That file is not a Toolkit Studio tool.'); }
  }

  return (
    <div className="page work">
      <section className="work-hero glass">
        <span className="work-kicker"><Icon name="productivity" size={16} /> Work tools</span>
        <h1>Build a work tool <span className="grad">from one prompt.</span></h1>
        <p className="lede">Describe a task you repeat at work. You get a small tool your whole team can run: fill in the boxes, press Run, get the result. No IT ticket, no code.</p>
        <form className="work-build" onSubmit={build}>
          <label htmlFor="work-req" className="sr-only">Describe the task</label>
          <input id="work-req" value={request} onChange={e => setRequest(e.target.value)} placeholder="e.g. Turn meeting notes into action items and a follow-up email" disabled={busy} />
          <button className="btn btn-primary btn-lg" disabled={!request.trim() || busy}>{busy ? 'Building…' : <>Build tool <Icon name="arrow" size={16} /></>}</button>
        </form>
        <div className="work-examples">
          {EXAMPLES.map(x => <button key={x} className="starter" onClick={() => setRequest(x)}>{x}</button>)}
        </div>
        {error && <p className="error">{error}</p>}
      </section>

      <section className="glass block">
        <header className="block-head">
          <span className="block-icon"><Icon name="projects" size={22} /></span>
          <div><h2>Ready-made tools</h2><p>Common office tasks, ready to run. Each one comes with sample data so you can try it straight away.</p></div>
        </header>
        <div className="template-cards">
          {WORK_TEMPLATES.map(t => (
            <button key={t.key} className="project-card template-card" style={{ ['--c' as any]: t.color }} onClick={() => startFromTemplate(t.key)}>
              <span className="pc-icon"><Icon name={t.icon} size={24} /></span>
              <span className="pc-text"><strong>{t.name}</strong><span>{t.description}</span></span>
              <span className="pc-go"><Icon name="arrow" size={16} /></span>
            </button>
          ))}
        </div>
      </section>

      <section className="block-plain">
        <div className="row your-tools-head">
          <h2>Your tools</h2>
          <button className="btn btn-quiet btn-sm" onClick={() => fileRef.current?.click()}>Import a tool</button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importTool(f); e.target.value = ''; }} />
        </div>
        {tools.length === 0 ? (
          <div className="empty"><h3>No tools yet</h3><p>Describe a task above or start from a ready-made tool.</p></div>
        ) : (
          <ul className="work-list">
            {tools.map(t => {
              const n = runs.filter(r => r.toolId === t.id).length;
              return (
                <li key={t.id}>
                  <a href={`#/work/${t.id}`} className="work-row" style={{ ['--c' as any]: t.color }}>
                    <span className="pc-icon small"><Icon name={t.icon} size={18} /></span>
                    <span className="project-main"><strong>{t.name}</strong><span>{t.description}</span></span>
                    <span className="muted small">{n ? `${n} run${n === 1 ? '' : 's'}` : 'Not run yet'}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
