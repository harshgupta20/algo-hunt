/** Typed client for the journal API (/api/journal/*). */
import type { JrBenchmarks, JrOrder, JrOrderInput, JrQuote, JrRowEdit, JrSettings, JrSheetPreview, JrSourceStatus, JrState } from '@/shared/journal';

const BASE = '/api/journal';

export class JrApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers: { 'Content-Type': 'application/json' }, ...init });
  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined') {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    }
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      /* not JSON */
    }
    throw new JrApiError(message, res.status);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const send = <T>(method: string, path: string, body?: unknown) => request<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export const jrApi = {
  state: () => request<JrState>(''),
  saveSettings: (s: JrSettings) => send<JrState>('PUT', '/settings', s),
  addOrder: (o: JrOrderInput) => send<JrOrder>('POST', '/orders', o),
  updateOrder: (id: string, o: JrOrderInput) => send<JrOrder>('PUT', `/orders/${id}`, o),
  removeOrder: (id: string) => send<void>('DELETE', `/orders/${id}`),
  editRows: (ids: string[], edit: JrRowEdit) => send<JrOrder[]>('POST', '/orders/edit', { ids, ...edit }),
  preview: (url: string) => send<JrSheetPreview>('POST', '/sources/preview', { url }),
  sync: (id: string) => send<JrSourceStatus>('POST', `/sources/${id}/sync`),
  quotes: (symbols: string[]) => request<JrQuote[]>(`/quotes?symbols=${encodeURIComponent(symbols.join(','))}`),
  benchmarks: (symbols: string[], from: string) => request<JrBenchmarks>(`/benchmarks?symbols=${encodeURIComponent(symbols.join(','))}&from=${from}`),
};
