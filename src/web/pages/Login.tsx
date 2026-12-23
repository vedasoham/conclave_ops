// Sign-in, and on the very first visit the one-time super admin setup.
import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { CONCLAVE_NAME, type User } from '@shared/types';
import { api, queryClient, useMe } from '../api';
import { Button, errText, Field, inputClass, Spinner } from '../ui';

export function LoginPage() {
  const { data: me, isPending } = useMe();
  const setup = useQuery({ queryKey: ['setup'], queryFn: () => api<{ needed: boolean }>('/api/setup') });
  const loc = useLocation();
  if (me) return <Navigate to={(loc.state as { from?: string } | null)?.from ?? '/'} replace />;

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-brand-deep p-12 text-white lg:flex lg:flex-col">
        <Pattern />
        <div className="relative flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-2xl bg-lime text-sm font-extrabold text-brand-deep">PV</div>
          <span className="text-sm font-semibold tracking-wide text-white/70">Conclave dashboard</span>
        </div>
        <div className="relative mt-auto max-w-md">
          <p className="text-sm font-semibold tracking-[0.16em] text-lime uppercase">Pre-Vibrant</p>
          <h1 className="mt-3 text-5xl leading-[1.05] font-extrabold tracking-tight">Bioventure Connect</h1>
          <p className="mt-5 text-[15px] leading-relaxed text-white/70">
            Registrations from the Google Form, approvals by the conclave authorities, committees and every sheet, in one place.
          </p>
        </div>
      </aside>

      <section className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-brand-deep text-sm font-extrabold text-lime">PV</div>
            <p className="mt-4 text-xs font-semibold tracking-[0.14em] text-brand uppercase">Pre-Vibrant</p>
            <h1 className="text-2xl font-extrabold tracking-tight">Bioventure Connect</h1>
          </div>
          {isPending || setup.isPending ? (
            <Spinner />
          ) : setup.data?.needed ? (
            <SetupForm />
          ) : (
            <SignInForm />
          )}
          <p className="mt-10 text-xs text-faint">{CONCLAVE_NAME} · for organisers only</p>
        </div>
      </section>
    </div>
  );
}

function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={show ? 'text' : 'password'} className={inputClass + ' pr-10'} />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
        className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-faint hover:text-ink"
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  if (!text) return null;
  return <p className="rounded-xl bg-declined-soft px-3 py-2 text-sm font-medium text-declined">{text}</p>;
}

function SignInForm() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nav = useNavigate();
  const loc = useLocation();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { user } = await api<{ user: User }>('/api/auth/login', { body: { username, password } });
      queryClient.setQueryData(['me'], user);
      nav((loc.state as { from?: string } | null)?.from ?? '/', { replace: true });
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="animate-in space-y-4">
      <div className="mb-6">
        <h2 className="text-xl font-extrabold tracking-tight">Sign in</h2>
        <p className="mt-1 text-sm text-muted">Use the username and password the super admin gave you.</p>
      </div>
      <Field label="Username">
        <input className={inputClass} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" autoFocus required />
      </Field>
      <Field label="Password">
        <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
      </Field>
      <ErrorLine text={error} />
      <Button variant="primary" className="w-full" loading={busy} type="submit">
        Sign in <ArrowRight className="size-4" />
      </Button>
    </form>
  );
}

function SetupForm() {
  const [f, setF] = useState({ key: '', name: '', username: 'admin', password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (f.password !== f.confirm) return setError('The two passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await api('/api/setup', { body: f });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      await queryClient.invalidateQueries({ queryKey: ['setup'] });
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="animate-in space-y-4">
      <div className="mb-6">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand">
          <ShieldCheck className="size-3.5" /> First-time setup
        </div>
        <h2 className="text-xl font-extrabold tracking-tight">Create the super admin</h2>
        <p className="mt-1 text-sm text-muted">This page shows only once, before any account exists.</p>
      </div>
      <Field label="Setup key" hint="The PASSWORD_PEPPER value saved in .env.local.">
        <PasswordInput value={f.key} onChange={set('key')} autoComplete="off" required />
      </Field>
      <Field label="Your name">
        <input className={inputClass} value={f.name} onChange={set('name')} required />
      </Field>
      <Field label="Username">
        <input className={inputClass} value={f.username} onChange={set('username')} autoCapitalize="none" required />
      </Field>
      <Field label="Password" hint="At least 8 characters.">
        <PasswordInput value={f.password} onChange={set('password')} autoComplete="new-password" required minLength={8} />
      </Field>
      <Field label="Password again">
        <PasswordInput value={f.confirm} onChange={set('confirm')} autoComplete="new-password" required />
      </Field>
      <ErrorLine text={error} />
      <Button variant="primary" className="w-full" loading={busy} type="submit">
        Create and sign in
      </Button>
    </form>
  );
}

function Pattern() {
  return (
    <svg className="absolute inset-0 h-full w-full opacity-[0.13]" aria-hidden>
      <defs>
        <pattern id="pv-dots" width="28" height="28" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.4" fill="#c5e86c" />
        </pattern>
        <radialGradient id="pv-fade" cx="80%" cy="20%" r="80%">
          <stop offset="0" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="pv-mask">
          <rect width="100%" height="100%" fill="url(#pv-fade)" />
        </mask>
      </defs>
      <rect width="100%" height="100%" fill="url(#pv-dots)" mask="url(#pv-mask)" />
      <circle cx="85%" cy="22%" r="180" fill="none" stroke="#c5e86c" strokeWidth="1.2" />
      <circle cx="85%" cy="22%" r="260" fill="none" stroke="#c5e86c" strokeWidth="0.8" />
    </svg>
  );
}
