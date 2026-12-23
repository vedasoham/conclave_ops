// Super admin only: the Google Form link, the Google project sheet, and the team's accounts.
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, ExternalLink, FileSpreadsheet, KeyRound, Link2, Plug, Plus, UserRoundPlus, UsersRound } from 'lucide-react';
import type { User } from '@shared/types';
import { api, refreshAll, useMe, useSettings } from '../api';
import { Button, Card, CardHeader, cn, Dialog, errText, Field, inputClass, PageHeader, Spinner, timeAgo, toast, useTick } from '../ui';

export default function SettingsPage() {
  const { data, isPending } = useSettings();
  useTick();
  if (isPending || !data) return <Spinner />;
  const { sync } = data;
  return (
    <div className="animate-in max-w-4xl">
      <PageHeader title="Settings" sub="Only the super admin sees this page." />
      <div className="space-y-5">
        <Card>
          <CardHeader
            title="Google connection"
            hint="The small Apps Script bridge that reads the form and writes the project sheet."
            action={<TestButton />}
          />
          <div className="px-5 pb-5">
            <StatusRow
              ok={sync.bridge !== 'missing'}
              text={
                sync.bridge === 'mock'
                  ? 'Local test mode: a sample form with made-up answers.'
                  : sync.bridge === 'set'
                    ? 'BRIDGE_URL and BRIDGE_SECRET are set on the Worker.'
                    : 'Add the BRIDGE_URL and BRIDGE_SECRET secrets on the Worker.'
              }
            />
          </div>
        </Card>

        <FormCard url={data.formUrl} title={data.formTitle} />
        <ProjectCard url={data.projectUrl} />
        <UsersCard />
      </div>
    </div>
  );
}

function StatusRow({ ok, text }: { ok: boolean; text: string }) {
  return (
    <div className={cn('flex items-start gap-2 rounded-xl px-3 py-2.5 text-[13px] font-medium', ok ? 'bg-approved-soft text-approved' : 'bg-pending-soft text-pending')}>
      {ok ? <CircleCheck className="mt-px size-4 shrink-0" /> : <CircleAlert className="mt-px size-4 shrink-0" />}
      <span className="min-w-0 break-words">{text}</span>
    </div>
  );
}

function TestButton() {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      icon={Plug}
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await api<{ version: string; runsAs: string }>('/api/sync/test', { method: 'POST' });
          toast('ok', 'Google bridge is working', `Version ${r.version}, runs as ${r.runsAs}`);
        } catch (e) {
          toast('error', 'Google bridge did not answer', errText(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      Test connection
    </Button>
  );
}

function FormCard({ url, title }: { url: string; title: string }) {
  const { data } = useSettings();
  const sync = data!.sync;
  const [v, setV] = useState(url);
  const [busy, setBusy] = useState<'save' | 'pull' | null>(null);
  useEffect(() => { setV(url); }, [url]);

  async function save() {
    setBusy('save');
    try {
      await api('/api/settings/form', { method: 'PUT', body: { url: v } });
      await refreshAll();
      if (v.trim()) {
        setBusy('pull');
        const r = await api<{ added: number; title: string }>('/api/sync/pull', { method: 'POST' });
        toast('ok', `Linked "${r.title}"`, `${r.added} response${r.added === 1 ? '' : 's'} fetched.`);
      } else toast('ok', 'Form unlinked');
    } catch (e) {
      toast('error', 'Could not link the form', errText(e));
    } finally {
      setBusy(null);
      void refreshAll();
    }
  }

  return (
    <Card>
      <CardHeader title="Registration form" hint="Responses are fetched every 5 minutes and added to the Registrations tab as Pending." />
      <div className="space-y-3 px-5 pb-5">
        <Field
          label="Google Form link"
          hint={
            <>
              Open the form in Google Forms for <b>editing</b> and copy the address bar (…/forms/d/…/edit). The link of its response sheet works too.
              New questions become new columns; choice questions become Approvals filters.
            </>
          }
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <input className={inputClass} value={v} onChange={(e) => setV(e.target.value)} placeholder="https://docs.google.com/forms/d/…/edit" />
            <Button variant="primary" icon={Link2} loading={!!busy} onClick={save} disabled={v === url && !!url}>
              {busy === 'pull' ? 'Fetching…' : 'Save and fetch'}
            </Button>
          </div>
        </Field>
        {sync.formLinked && (
          <StatusRow
            ok={!sync.lastPullError}
            text={sync.lastPullError ? `Last fetch failed: ${sync.lastPullError}` : `${title ? `"${title}" · ` : ''}checked ${timeAgo(sync.lastPull)}`}
          />
        )}
      </div>
    </Card>
  );
}

function ProjectCard({ url }: { url: string }) {
  const { data } = useSettings();
  const sync = data!.sync;
  const [v, setV] = useState(url);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { setV(url); }, [url]);

  async function run(kind: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(kind);
    try {
      await fn();
      toast('ok', ok);
    } catch (e) {
      toast('error', 'Not done', errText(e));
    } finally {
      setBusy(null);
      void refreshAll();
    }
  }

  return (
    <Card>
      <CardHeader
        title="Project Google Sheet"
        hint="A copy of every tab on the Sheets page, refreshed after changes (within 5 minutes). Edit in the dashboard: this copy is overwritten."
        action={
          url ? (
            <a href={url} target="_blank" rel="noreferrer">
              <Button size="sm" icon={ExternalLink}>
                Open
              </Button>
            </a>
          ) : undefined
        }
      />
      <div className="space-y-3 px-5 pb-5">
        {!url && (
          <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-line-strong bg-sunken p-4 sm:flex-row sm:items-center">
            <FileSpreadsheet className="size-8 text-brand" />
            <div className="flex-1 text-[13px] text-muted">Let the bridge make a new Google Sheet in your Drive, or paste the link of one you made.</div>
            <Button
              variant="primary"
              icon={Plus}
              loading={busy === 'create'}
              onClick={() => run('create', () => api('/api/sync/create-project', { method: 'POST' }), 'Project sheet created')}
            >
              Create it for me
            </Button>
          </div>
        )}
        <Field label={url ? 'Linked sheet' : 'Or paste a Google Sheet link'}>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input className={inputClass} value={v} onChange={(e) => setV(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…/edit" />
            <Button
              loading={busy === 'link'}
              icon={Link2}
              disabled={v === url}
              onClick={() => run('link', () => api('/api/settings/project', { method: 'PUT', body: { url: v } }), v ? 'Sheet linked and filled' : 'Sheet unlinked')}
            >
              {v || !url ? 'Link' : 'Unlink'}
            </Button>
          </div>
        </Field>
        {sync.projectLinked && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex-1">
              <StatusRow
                ok={!sync.lastPushError && !sync.pending}
                text={
                  sync.lastPushError
                    ? `Last update failed: ${sync.lastPushError}`
                    : `Updated ${timeAgo(sync.lastPush)}${sync.pending ? ' · newer changes waiting' : ' · up to date'}`
                }
              />
            </div>
            <Button loading={busy === 'push'} onClick={() => run('push', () => api('/api/sync/push', { method: 'POST' }), 'Google copy updated')}>
              Update now
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

function UsersCard() {
  const { data: me } = useMe();
  const users = useQuery({ queryKey: ['users'], queryFn: async () => (await api<{ users: User[] }>('/api/users')).users });
  const [adding, setAdding] = useState(false);
  const [reset, setReset] = useState<User | null>(null);

  async function patch(u: User, body: Record<string, unknown>, ok: string) {
    try {
      await api(`/api/users/${u.id}`, { method: 'PATCH', body });
      toast('ok', ok);
    } catch (e) {
      toast('error', 'Not saved', errText(e));
    } finally {
      void users.refetch();
    }
  }

  return (
    <Card>
      <CardHeader
        title="Team accounts"
        hint="Admins are the conclave authorities: they review registrations and edit sheets. Only you change settings and accounts."
        action={
          <Button size="sm" variant="primary" icon={UserRoundPlus} onClick={() => setAdding(true)}>
            Add admin
          </Button>
        }
      />
      {users.isPending ? (
        <div className="px-5 pb-5">
          <Spinner />
        </div>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {users.data?.map((u) => (
            <li key={u.id} className={cn('flex flex-wrap items-center gap-3 px-5 py-3', !u.active && 'opacity-55')}>
              <span className="flex size-9 items-center justify-center rounded-full bg-brand-soft text-brand">
                <UsersRound className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold">
                  {u.name} {u.id === me?.id && <span className="font-medium text-faint">(you)</span>}
                </div>
                <div className="truncate text-xs text-muted">
                  @{u.username} · {u.role === 'superadmin' ? 'Super admin' : 'Admin'} · {u.active ? `last sign-in ${timeAgo(u.lastLogin)}` : 'switched off'}
                  {u.mustChange && u.active ? ' · must set a new password' : ''}
                </div>
              </div>
              {u.id !== me?.id && (
                <div className="flex gap-1.5">
                  <Button size="sm" variant="ghost" icon={KeyRound} onClick={() => setReset(u)}>
                    New password
                  </Button>
                  <Button size="sm" variant={u.active ? 'danger' : 'secondary'} onClick={() => patch(u, { active: !u.active }, u.active ? `${u.name} switched off` : `${u.name} switched on`)}>
                    {u.active ? 'Switch off' : 'Switch on'}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <AddUserDialog open={adding} onClose={() => setAdding(false)} onDone={() => void users.refetch()} />
      {reset && (
        <PasswordDialog
          user={reset}
          onClose={() => setReset(null)}
          onSave={(password) => patch(reset, { password }, `New password set for ${reset.name}`)}
        />
      )}
    </Card>
  );
}

function tempPassword() {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => a[b % a.length]).join('');
}

function AddUserDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: '', username: '', password: tempPassword() });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setF({ name: '', username: '', password: tempPassword() });
  }, [open]);
  async function save() {
    setBusy(true);
    try {
      await api('/api/users', { body: { ...f, role: 'admin' } });
      toast('ok', `${f.name} added`, `Give them the username "${f.username}" and the password. They set their own at first sign-in.`);
      onDone();
      onClose();
    } catch (e) {
      toast('error', 'Not added', errText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add an admin"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={save} disabled={!f.name || !f.username || f.password.length < 8}>
            Add admin
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <input className={inputClass} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        </Field>
        <Field label="Username" hint="Letters, numbers, dots or dashes. Used to sign in.">
          <input
            className={inputClass}
            value={f.username}
            onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/\s/g, '') })}
            autoCapitalize="none"
          />
        </Field>
        <Field label="First password" hint="Share it with them privately. They must change it when they first sign in.">
          <input className={inputClass + ' num font-mono'} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
      </div>
    </Dialog>
  );
}

function PasswordDialog({ user, onClose, onSave }: { user: User; onClose: () => void; onSave: (p: string) => Promise<void> }) {
  const [p, setP] = useState(tempPassword());
  return (
    <Dialog
      open
      onClose={onClose}
      title={`New password for ${user.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={p.length < 8} onClick={() => void onSave(p).then(onClose)}>
            Set password
          </Button>
        </>
      }
    >
      <Field label="Temporary password" hint="They are signed out everywhere and must choose their own password at the next sign-in.">
        <input className={inputClass + ' font-mono'} value={p} onChange={(e) => setP(e.target.value)} autoFocus />
      </Field>
    </Dialog>
  );
}
