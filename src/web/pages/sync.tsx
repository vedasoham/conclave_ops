import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { SyncState } from '@shared/types';
import { api, refreshAll, useSummary } from '../api';
import { Button, errText, timeAgo, toast, useTick } from '../ui';

/** Fetches new form responses and refreshes the Google project sheet. */
export function SyncButton({ size }: { size?: 'sm' | 'md' }) {
  const { data: s } = useSummary();
  const [busy, setBusy] = useState(false);
  const linked = s?.sync.formLinked || s?.sync.projectLinked;

  async function run() {
    setBusy(true);
    try {
      const r = await api<{ pulled: { added: number } | null; pushed: unknown }>('/api/sync/now', { method: 'POST' });
      await refreshAll();
      toast(
        'ok',
        r.pulled ? (r.pulled.added ? `${r.pulled.added} new registration${r.pulled.added === 1 ? '' : 's'}` : 'No new responses') : 'Synced',
        r.pushed ? 'The Google project sheet is up to date.' : undefined,
      );
    } catch (e) {
      await refreshAll();
      toast('error', 'Sync did not finish', errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      onClick={run}
      loading={busy}
      icon={RefreshCw}
      size={size}
      disabled={!linked}
      title={linked ? 'Fetch new form responses now' : 'Link the Google Form in Settings first'}
    >
      Sync now
    </Button>
  );
}

export function SyncLine({ sync }: { sync: SyncState }) {
  useTick();
  if (!sync.formLinked) return <span>No Google Form linked yet</span>;
  if (sync.lastPullError) return <span className="font-medium text-declined">Last sync failed: {sync.lastPullError}</span>;
  return <span>Form responses checked {timeAgo(sync.lastPull)} · refreshes every 5 minutes</span>;
}
