import { QueryClient, useQuery } from '@tanstack/react-query';
import type { SheetFull, SheetMeta, Summary, SyncState, User } from '@shared/types';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: { 'content-type': 'application/json', 'x-pv': '1' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'No connection. Check the internet and try again.');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    if (res.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/me') {
      queryClient.setQueryData(['me'], null);
    }
    throw new ApiError(res.status, data.error || `Request failed (${res.status}).`);
  }
  return data as T;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500),
    },
  },
});

export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return (await api<{ user: User }>('/api/auth/me')).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
  });

export const useSummary = () =>
  useQuery({ queryKey: ['summary'], queryFn: () => api<Summary>('/api/summary'), refetchInterval: 60_000 });

export const useSheets = () =>
  useQuery({ queryKey: ['sheets'], queryFn: async () => (await api<{ sheets: SheetMeta[] }>('/api/sheets')).sheets });

export const useSheet = (id: string | undefined) =>
  useQuery({
    queryKey: ['sheet', id],
    queryFn: () => api<SheetFull>(`/api/sheets/${id}`),
    enabled: !!id,
    refetchInterval: 60_000,
  });

export interface SettingsData {
  formUrl: string;
  formTitle: string;
  projectUrl: string;
  sync: SyncState;
}
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api<SettingsData>('/api/settings') });

/** After any change: everything that reads sheet data refreshes. */
export function refreshAll() {
  return Promise.all(
    ['summary', 'sheets', 'sheet', 'settings'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })),
  );
}
