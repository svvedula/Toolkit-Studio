import { getState } from './store';
const getProvider = (): AiProvider => getState().settings.provider || 'huggingface';

// Typed access to the Electron preload bridge, with browser fallbacks so the
// same UI runs in `npm run dev:web` without the desktop shell.

interface AiHandlers {
  delta?: (p: { id: string; text: string }) => void;
  done?: (p: { id: string; text: string }) => void;
  error?: (p: { id: string; error: string }) => void;
}

export interface DesktopBridge {
  isDesktop: true;
  platform: string;
  store: { get(): Promise<any>; set(data: any): Promise<boolean> };
  secret: { has(provider?: AiProvider): Promise<boolean>; set(key: string, provider?: AiProvider): Promise<boolean> };
  openExternal(url: string): Promise<boolean>;
  openToolWindow(o: { url: string; title?: string; pinned?: boolean; prompt?: string }): Promise<{ ok: boolean; error?: string }>;
  fillTool(url: string, prompt: string): Promise<{ ok: boolean; error?: string }>;
  onFillStatus(cb: (p: { url: string; status: FillStatus }) => void): () => void;
  checkEmbed(url: string): Promise<{ embeddable: boolean; reason?: string }>;
  notify(title: string, body: string): Promise<boolean>;
  ai: {
    stream(req: { id: string; system: string; messages: { role: 'user' | 'assistant'; content: string }[]; maxTokens?: number; model?: string; provider?: AiProvider }): Promise<{ ok: boolean }>;
    cancel(id: string): Promise<boolean>;
    on(h: AiHandlers): () => void;
  };
}

export type AiProvider = 'huggingface' | 'anthropic';
export type FillStatus = 'filling' | 'filled' | 'no-input' | 'copied';

declare global { interface Window { desktop?: DesktopBridge } }

export const desktop: DesktopBridge | undefined = typeof window !== 'undefined' ? window.desktop : undefined;
export const isDesktop = !!desktop;

export function openExternal(url: string) {
  if (desktop) desktop.openExternal(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}

export async function openToolWindow(url: string, title: string, pinned = false) {
  if (desktop) return desktop.openToolWindow({ url, title, pinned });
  window.open(url, '_blank', 'noopener,noreferrer,width=1100,height=780');
  return { ok: true };
}

/** Open the tool and type the prompt into it. Never presses Generate. */
export async function runInTool(url: string, title: string, prompt: string): Promise<FillStatus> {
  if (desktop) { await desktop.openToolWindow({ url, title, prompt }); return 'filling'; }
  try { await navigator.clipboard.writeText(prompt); } catch { /* clipboard blocked */ }
  window.open(url, '_blank', 'noopener,noreferrer');
  return 'copied';
}

export async function hasApiKey() {
  return desktop ? desktop.secret.has(getProvider()) : false;
}
