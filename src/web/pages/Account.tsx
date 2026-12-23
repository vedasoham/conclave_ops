import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { KeyRound } from 'lucide-react';
import { api, queryClient, useMe } from '../api';
import { Button, Card, errText, Field, inputClass, PageHeader, toast } from '../ui';

export default function AccountPage() {
  const { data: me } = useMe();
  const nav = useNavigate();
  const [f, setF] = useState({ current: '', password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (f.password !== f.confirm) return setError('The two new passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await api('/api/auth/password', { body: f });
      toast('ok', 'Password changed');
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      setF({ current: '', password: '', confirm: '' });
      if (me?.mustChange) nav('/');
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="animate-in max-w-lg">
      <PageHeader title="Your account" sub={`${me?.name} · @${me?.username} · ${me?.role === 'superadmin' ? 'Super admin' : 'Admin'}`} />
      {me?.mustChange && (
        <p className="mb-4 rounded-xl bg-pending-soft px-4 py-3 text-sm font-medium text-pending">
          Choose your own password before you continue. Use the one you were given as the current password.
        </p>
      )}
      <Card className="p-5">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Current password">
            <input type="password" className={inputClass} value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} autoComplete="current-password" required />
          </Field>
          <Field label="New password" hint="At least 8 characters.">
            <input type="password" className={inputClass} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" minLength={8} required />
          </Field>
          <Field label="New password again">
            <input type="password" className={inputClass} value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} autoComplete="new-password" required />
          </Field>
          {error && <p className="rounded-xl bg-declined-soft px-3 py-2 text-sm font-medium text-declined">{error}</p>}
          <Button variant="primary" icon={KeyRound} loading={busy} type="submit">
            Change password
          </Button>
        </form>
      </Card>
    </div>
  );
}
