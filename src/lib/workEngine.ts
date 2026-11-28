// Work tools engine: builds a tool from one prompt, and runs a tool's steps.
import { WORK_TEMPLATES, type ToolInput, type ToolStep } from '../data/workTemplates';
import { NoKeyError, runAi } from './orchestrator';
import { uid } from './store';
import type { WorkTool } from './types';

const RUN_SYSTEM = `You are a careful assistant inside a workplace tool. Follow the instruction exactly.
Use only facts that appear in the provided text; never invent names, numbers, dates or commitments.
Answer in clean markdown (headings, bullets, tables with | pipes |). No preamble, no sign-off about being an AI.`;

const BUILD_SYSTEM = `You design small AI tools for non-technical office workers.
A tool = a few inputs the person fills in, then 1 to 3 AI steps that run in order, producing a useful result.
Rules:
- Inputs: 1 to 4. Types: "text" (one line), "longtext" (paste area), "select" (with 2-5 options). ids are short snake_case.
- Steps: 1 to 3. Each prompt is a precise instruction that references inputs as {{input_id}} and earlier steps as {{step:step_id}}.
- Each step prompt says exactly what format to output (table columns, sections, length) and to use only facts in the provided text.
- Include a realistic "sample" value on every input so the person can try it immediately.
- No external integrations, no sending emails, no web access: the tool only transforms text the person provides.
Return JSON only:
{"name":"...","description":"one sentence, what you paste in and what you get","inputs":[{"id":"...","label":"...","type":"longtext","placeholder":"...","sample":"..."}],"steps":[{"id":"...","title":"...","prompt":"..."}]}`;

const ICONS = ['assistants', 'research', 'business', 'productivity', 'models', 'social', 'design'];
const COLORS = ['#4F7BFF', '#9B5CFF', '#2DD4BF', '#FF9A3D', '#FF4D8A', '#38BDF8'];

function extractJson<T>(text: string): T {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b < 0) throw new Error('The AI did not return a tool. Try rewording.');
  return JSON.parse(text.slice(a, b + 1));
}

export function toolFromTemplate(key: string): WorkTool {
  const t = WORK_TEMPLATES.find(x => x.key === key)!;
  return { id: uid(), name: t.name, description: t.description, icon: t.icon, color: t.color, inputs: t.inputs, steps: t.steps, sampleOutput: t.sampleOutput, fromTemplate: t.key, source: 'template', createdAt: new Date().toISOString() };
}

function sanitize(raw: any): { inputs: ToolInput[]; steps: ToolStep[] } {
  const inputs: ToolInput[] = (raw.inputs || []).slice(0, 4).map((i: any, n: number) => ({
    id: String(i.id || `input_${n + 1}`).replace(/[^a-z0-9_]/gi, '_').toLowerCase(),
    label: String(i.label || `Input ${n + 1}`),
    type: (['text', 'longtext', 'select'].includes(i.type) ? i.type : 'longtext'),
    placeholder: i.placeholder ? String(i.placeholder) : undefined,
    options: Array.isArray(i.options) ? i.options.map(String).slice(0, 5) : undefined,
    sample: i.sample ? String(i.sample) : undefined,
  }));
  const steps: ToolStep[] = (raw.steps || []).slice(0, 3).map((s: any, n: number) => ({
    id: String(s.id || `step_${n + 1}`).replace(/[^a-z0-9_]/gi, '_').toLowerCase(),
    title: String(s.title || `Step ${n + 1}`),
    prompt: String(s.prompt || ''),
  })).filter((s: ToolStep) => s.prompt);
  if (!inputs.length || !steps.length) throw new Error('The AI returned an empty tool. Try describing the task in more detail.');
  return { inputs, steps };
}

/** One prompt -> a runnable tool. Offline, it picks the closest template or makes a simple one-step tool. */
export async function buildWorkTool(request: string): Promise<WorkTool> {
  const base = { id: uid(), prompt: request, createdAt: new Date().toISOString(), icon: ICONS[Math.floor(Math.random() * ICONS.length)], color: COLORS[Math.floor(Math.random() * COLORS.length)] };
  try {
    const { promise } = runAi(BUILD_SYSTEM, [{ role: 'user', content: `Build a tool for this request: "${request}"` }], undefined, 3000);
    const raw = extractJson<any>(await promise);
    return { ...base, name: String(raw.name || 'New tool'), description: String(raw.description || request), ...sanitize(raw), source: 'ai' };
  } catch (e) {
    if (!(e instanceof NoKeyError)) throw e;
    const match = WORK_TEMPLATES.find(t => t.keywords.test(request));
    if (match) return { ...toolFromTemplate(match.key), id: base.id, prompt: request, source: 'offline' };
    return {
      ...base, source: 'offline',
      name: request.length > 48 ? request.slice(0, 46) + '…' : request.replace(/^./, c => c.toUpperCase()),
      description: 'Paste your text and the AI does the task you described.',
      inputs: [{ id: 'input', label: 'Paste your text', type: 'longtext', placeholder: 'Paste whatever the task needs' }],
      steps: [{ id: 'result', title: 'Do the task', prompt: `Task: ${request}\n\nUse only the text below. Output clean markdown.\n\nText:\n{{input}}` }],
    };
  }
}

export function fillPrompt(prompt: string, values: Record<string, string>, stepOut: Record<string, string>) {
  return prompt
    .replace(/\{\{step:([a-z0-9_]+)\}\}/gi, (_m, id) => stepOut[id] ?? '')
    .replace(/\{\{([a-z0-9_]+)\}\}/gi, (_m, id) => values[id] ?? '');
}

export interface RunHooks { onStep?: (index: number) => void; onText?: (text: string) => void }

/** Runs each step in order. Every step's output is shown; later steps can use earlier ones. */
export async function runWorkTool(tool: WorkTool, values: Record<string, string>, hooks: RunHooks = {}): Promise<{ output: string; mode: 'ai' | 'example' }> {
  const stepOut: Record<string, string> = {};
  let shown = '';
  try {
    for (let i = 0; i < tool.steps.length; i++) {
      const step = tool.steps[i];
      hooks.onStep?.(i);
      const header = tool.steps.length > 1 ? `### ${step.title}\n\n` : '';
      const before = shown + (shown ? '\n\n' : '') + header;
      const { promise } = runAi(RUN_SYSTEM, [{ role: 'user', content: fillPrompt(step.prompt, values, stepOut) }], (_c, full) => hooks.onText?.(before + full), 4000);
      stepOut[step.id] = (await promise).trim();
      shown = before + stepOut[step.id];
      hooks.onText?.(shown);
    }
    return { output: shown, mode: 'ai' };
  } catch (e) {
    if (!(e instanceof NoKeyError)) throw e;
    if (!tool.sampleOutput) throw new Error('Running tools needs the AI connection. It is not set up on this computer yet.');
    // demo mode: replay the example result so the flow can be tried end to end
    let out = '';
    for (const ch of tool.sampleOutput.match(/[\s\S]{1,18}/g) || []) { out += ch; hooks.onText?.(out); await new Promise(r => setTimeout(r, 16)); }
    return { output: tool.sampleOutput, mode: 'example' };
  }
}

/** Markdown pipe tables in an output, as CSV, for spreadsheets. */
export function tablesToCsv(md: string): string | null {
  const rows = md.split('\n').filter(l => /^\s*\|.*\|\s*$/.test(l) && !/^\s*\|[\s:|-]+\|\s*$/.test(l));
  if (rows.length < 2) return null;
  return rows.map(r => r.trim().slice(1, -1).split('|').map(c => {
    const v = c.trim().replace(/\*\*/g, '');
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(',')).join('\n');
}
