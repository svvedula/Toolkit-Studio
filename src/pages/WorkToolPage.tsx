import { useState } from 'react';
import Markdown from '../components/Markdown';
import { CopyButton, Icon } from '../components/ui';
import type { ToolInput, ToolStep } from '../data/workTemplates';
import { runWorkTool, tablesToCsv } from '../lib/workEngine';
import { navigate } from '../lib/router';
import { uid, update, useStore } from '../lib/store';
import type { WorkTool } from '../lib/types';
import { saveWorkTool } from './WorkTools';

export default function WorkToolPage({ id }: { id: string }) {
  const tools = useStore(d => d.workTools);
  const allRuns = useStore(d => d.workRuns);
  const tool = tools.find(t => t.id === id);
  const [tab, setTab] = useState<'run' | 'edit' | 'history'>('run');

  if (!tool) return <div className="page"><div className="empty"><h3>This tool no longer exists</h3><button className="btn btn-primary" onClick={() => navigate('/work')}>Back to work tools</button></div></div>;
  const runs = allRuns.filter(r => r.toolId === tool.id);

  function exportTool() {
    const { id: _id, createdAt: _c, ...rest } = tool!;
    const blob = new Blob([JSON.stringify(rest, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = tool!.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.toolkit.json';
    a.click(); URL.revokeObjectURL(a.href);
  }

  return (
    <div className="page work-tool" style={{ ['--c' as any]: tool.color }}>
      <button className="back" onClick={() => navigate('/work')}><Icon name="back" size={16} /> Work tools</button>
      <header className="page-head">
        <div className="row work-title">
          <span className="pc-icon"><Icon name={tool.icon} size={26} /></span>
          <div>
            <h1>{tool.name}</h1>
            <p className="lede">{tool.description}</p>
          </div>
        </div>
        <div className="seg" role="tablist" aria-label="Tool view">
          <button role="tab" aria-selected={tab === 'run'} onClick={() => setTab('run')}>Run</button>
          <button role="tab" aria-selected={tab === 'edit'} onClick={() => setTab('edit')}>Edit</button>
          <button role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>History {runs.length ? `(${runs.length})` : ''}</button>
        </div>
      </header>
      {tool.source === 'offline' && tool.prompt && (
        <p className="notice">Built offline from the closest ready-made tool. Once the AI connection is set up, “{tool.prompt}” will get a tool designed just for it.</p>
      )}

      {tab === 'run' && <Runner tool={tool} />}
      {tab === 'edit' && <Editor tool={tool} onDone={() => setTab('run')} />}
      {tab === 'history' && (
        runs.length === 0 ? <div className="empty"><h3>No runs yet</h3><p>Results you get from Run are kept here.</p></div> : (
          <ol className="run-log">
            {runs.map(r => (
              <li key={r.id} className="glass">
                <div className="row"><time>{new Date(r.at).toLocaleString()}</time>{r.mode === 'example' && <span className="tag">Example</span>}<span style={{ marginLeft: 'auto' }} /><CopyButton text={r.output} label="Copy result" /></div>
                <Markdown text={r.output} />
              </li>
            ))}
          </ol>
        )
      )}

      <footer className="danger-zone row">
        <button className="btn btn-quiet btn-sm" onClick={exportTool}>Export to share</button>
        <button className="btn btn-quiet btn-sm" onClick={() => { const copy = { ...tool, id: uid(), name: tool.name + ' (copy)', createdAt: new Date().toISOString() }; saveWorkTool(copy); navigate(`/work/${copy.id}`); }}>Duplicate</button>
        <button className="link danger" style={{ marginLeft: 'auto' }} onClick={() => {
          if (confirm(`Delete “${tool.name}” and its run history? This can’t be undone.`)) {
            update(d => ({ ...d, workTools: d.workTools.filter(t => t.id !== tool.id), workRuns: d.workRuns.filter(r => r.toolId !== tool.id) }));
            navigate('/work');
          }
        }}>Delete tool</button>
      </footer>
    </div>
  );
}

function Runner({ tool }: { tool: WorkTool }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(tool.inputs.map(i => [i.id, i.type === 'select' ? i.options?.[0] || '' : ''])));
  const [output, setOutput] = useState('');
  const [step, setStep] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'ai' | 'example' | null>(null);
  const [error, setError] = useState('');
  const missing = tool.inputs.filter(i => i.type !== 'select' && !values[i.id]?.trim());
  const csv = output ? tablesToCsv(output) : null;

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (missing.length || busy) return;
    setBusy(true); setError(''); setOutput(''); setMode(null);
    try {
      const res = await runWorkTool(tool, values, { onStep: setStep, onText: setOutput });
      setOutput(res.output); setMode(res.mode);
      update(d => ({ ...d, workRuns: [{ id: uid(), toolId: tool.id, at: new Date().toISOString(), values, output: res.output, mode: res.mode }, ...d.workRuns].slice(0, 300) }));
    } catch (x: any) { setError(x?.message || 'The run failed.'); }
    finally { setBusy(false); setStep(-1); }
  }

  return (
    <div className="runner">
      <form className="glass runner-form" onSubmit={run}>
        <div className="row runner-head">
          <h2>Fill in</h2>
          {tool.inputs.some(i => i.sample) && (
            <button type="button" className="link" onClick={() => setValues(v => ({ ...v, ...Object.fromEntries(tool.inputs.filter(i => i.sample).map(i => [i.id, i.sample!])) }))}>Try with sample data</button>
          )}
        </div>
        {tool.inputs.map(i => (
          <label key={i.id} className="field">
            <span>{i.label}</span>
            {i.type === 'longtext' ? <textarea rows={7} value={values[i.id] || ''} placeholder={i.placeholder} onChange={e => setValues(v => ({ ...v, [i.id]: e.target.value }))} />
              : i.type === 'select' ? <select value={values[i.id] || ''} onChange={e => setValues(v => ({ ...v, [i.id]: e.target.value }))}>{(i.options || []).map(o => <option key={o}>{o}</option>)}</select>
              : <input value={values[i.id] || ''} placeholder={i.placeholder} onChange={e => setValues(v => ({ ...v, [i.id]: e.target.value }))} />}
          </label>
        ))}
        <div className="row">
          <button className="btn btn-primary btn-lg" disabled={busy || missing.length > 0}>{busy ? 'Running…' : <>Run <Icon name="arrow" size={16} /></>}</button>
          {missing.length > 0 && !busy && <span className="muted small">Fill in {missing.map(m => m.label.toLowerCase()).join(', ')} to run.</span>}
        </div>
      </form>

      <section className="glass runner-out" aria-live="polite">
        <div className="row runner-head">
          <h2>Result</h2>
          {output && !busy && <div className="row"><CopyButton text={output} label="Copy result" />{csv && <CopyButton text={csv} label="Copy table for Excel" />}</div>}
        </div>
        {tool.steps.length > 1 && (
          <ol className="steps">
            {tool.steps.map((s, n) => <li key={s.id} className={busy && n === step ? 'on' : busy && n < step ? 'done' : ''}>{s.title}</li>)}
          </ol>
        )}
        {mode === 'example' && <p className="notice">This is the example result for the sample data. Your own data will run once the AI connection is set up.</p>}
        {error && <p className="error">{error}</p>}
        {output ? <Markdown text={output} /> : !busy && !error && <p className="muted">Fill in the boxes and press Run. The result appears here, and every run is saved in History.</p>}
        {busy && !output && <p className="building-inline">Working on it…</p>}
      </section>
    </div>
  );
}

function Editor({ tool, onDone }: { tool: WorkTool; onDone: () => void }) {
  const [name, setName] = useState(tool.name);
  const [description, setDescription] = useState(tool.description);
  const [inputs, setInputs] = useState<ToolInput[]>(tool.inputs);
  const [steps, setSteps] = useState<ToolStep[]>(tool.steps);
  const ids = inputs.map(i => `{{${i.id}}}`).join('  ');

  return (
    <form className="editor" onSubmit={e => { e.preventDefault(); saveWorkTool({ ...tool, name, description, inputs, steps }); onDone(); }}>
      <section className="glass block">
        <label className="field"><span>Name</span><input value={name} onChange={e => setName(e.target.value)} required /></label>
        <label className="field"><span>What it does</span><input value={description} onChange={e => setDescription(e.target.value)} /></label>
      </section>
      <section className="glass block">
        <h2>Boxes people fill in</h2>
        {inputs.map((i, n) => (
          <div key={i.id} className="edit-row">
            <input value={i.label} onChange={e => setInputs(a => a.map((x, j) => j === n ? { ...x, label: e.target.value } : x))} aria-label="Box label" />
            <select value={i.type} onChange={e => setInputs(a => a.map((x, j) => j === n ? { ...x, type: e.target.value as ToolInput['type'] } : x))} aria-label="Box type">
              <option value="text">One line</option><option value="longtext">Paste area</option><option value="select">Choice</option>
            </select>
            <code>{`{{${i.id}}}`}</code>
          </div>
        ))}
      </section>
      <section className="glass block">
        <h2>Steps the AI follows, in order</h2>
        <p className="muted small">Use {ids} to insert what people typed{steps.length > 1 ? ', and {{step:id}} to use an earlier step’s result' : ''}.</p>
        {steps.map((s, n) => (
          <div key={s.id} className="edit-step">
            <div className="row"><span className="week">Step {n + 1}</span><input value={s.title} onChange={e => setSteps(a => a.map((x, j) => j === n ? { ...x, title: e.target.value } : x))} aria-label="Step title" /></div>
            <textarea rows={6} value={s.prompt} onChange={e => setSteps(a => a.map((x, j) => j === n ? { ...x, prompt: e.target.value } : x))} aria-label={`Step ${n + 1} instruction`} />
          </div>
        ))}
      </section>
      <div className="row"><button className="btn btn-primary">Save changes</button><button type="button" className="btn btn-quiet" onClick={onDone}>Cancel</button></div>
    </form>
  );
}
