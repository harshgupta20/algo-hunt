/** Typed client for the Co-pilot API (/api/copilot/*). */
import type { CopilotSettingsInput, CopilotState, CopilotTrade } from '@/shared/v2/copilot';
import type { StraddleChart, StraddleJob, StraddleParamsInput } from '@/shared/v2/straddle';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/copilot${path}`, { headers: { 'Content-Type': 'application/json' }, ...init });
  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined') window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const copilotApi = {
  state: () => request<CopilotState>(''),
  saveSettings: (s: CopilotSettingsInput) => request<CopilotState>('/settings', { method: 'PUT', body: JSON.stringify(s) }),
  close: (id: string) => request<CopilotTrade>(`/trades/${id}/close`, { method: 'POST' }),
  startOver: () => request<CopilotState>('/start-over', { method: 'POST' }),
  // the straddle backtest (a background job: start, then poll)
  startStraddle: (p: StraddleParamsInput) => request<StraddleJob>('/straddle', { method: 'POST', body: JSON.stringify(p) }),
  straddleJob: (id: string) => request<StraddleJob>(`/straddle/${id}`),
  latestStraddle: () => request<{ job: StraddleJob | null }>('/straddle/latest'),
  straddleChart: (id: string, n: number) => request<StraddleChart>(`/straddle/${id}/chart/${n}`),
  cancelStraddle: (id: string) => request<StraddleJob>(`/straddle/${id}/cancel`, { method: 'POST' }),
};
