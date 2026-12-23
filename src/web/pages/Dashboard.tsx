// Home: the participant summary and quick ways into every other page.
import { Link } from 'react-router';
import { ArrowUpRight, ClipboardCheck, Inbox, Sheet, Sparkles, UsersRound, type LucideIcon } from 'lucide-react';
import { CONCLAVE_NAME, STATUSES, type Summary } from '@shared/types';
import { useMe, useSheets, useSummary } from '../api';
import { Card, CardHeader, cn, EmptyState, StatusBadge, STATUS_DOT } from '../ui';
import { SyncButton, SyncLine } from './sync';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function DashboardPage() {
  const { data: me } = useMe();
  const { data: s, isPending } = useSummary();

  return (
    <div className="animate-in">
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.14em] text-brand uppercase">{CONCLAVE_NAME}</p>
          <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight sm:text-[30px]">
            {greeting()}, {me?.name.split(' ')[0]}
          </h1>
          <div className="mt-1 text-sm text-muted">{s ? <SyncLine sync={s.sync} /> : '\u00a0'}</div>
        </div>
        <SyncButton />
      </header>

      {isPending || !s ? <DashboardSkeleton /> : <DashboardBody s={s} />}
    </div>
  );
}

function DashboardBody({ s }: { s: Summary }) {
  const decided = s.byStatus.Approved + s.byStatus.Declined;
  return (
    <div className="space-y-5">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Registrations" value={s.total} note={s.today ? `+${s.today} today` : 'none today yet'} tone="brand" />
        <Kpi label="Waiting for review" value={s.byStatus.Pending} note={pct(s.byStatus.Pending, s.total)} tone="pending" to="/approvals" />
        <Kpi label="Approved" value={s.byStatus.Approved} note={pct(s.byStatus.Approved, s.total)} tone="approved" />
        <Kpi label="Declined" value={s.byStatus.Declined} note={pct(s.byStatus.Declined, s.total)} tone="declined" />
      </section>

      <Toggles s={s} />

      <section className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Registrations, last 14 days" hint="New form responses each day" />
          <DayBars data={s.perDay} />
        </Card>
        <Card>
          <CardHeader title="Decisions" hint={s.total ? `${decided} of ${s.total} reviewed` : 'Nothing to review yet'} />
          <div className="px-5 pb-5">
            <div className="flex h-3 overflow-hidden rounded-full bg-sunken ring-1 ring-line">
              {STATUSES.map((st) =>
                s.byStatus[st] ? (
                  <div key={st} className={cn('h-full', STATUS_DOT[st])} style={{ width: `${(s.byStatus[st] / s.total) * 100}%` }} />
                ) : null,
              )}
            </div>
            <ul className="mt-4 space-y-2.5">
              {STATUSES.map((st) => (
                <li key={st} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-muted">
                    <span className={cn('size-2.5 rounded-full', STATUS_DOT[st])} /> {st}
                  </span>
                  <span className="num font-bold">{s.byStatus[st]}</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </section>

      {s.breakdowns.length > 0 && (
        <section className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">
          {s.breakdowns.map((b) => (
            <Card key={b.column}>
              <CardHeader title={b.name} hint="From the form" />
              <Breakdown values={b.values} total={s.total} />
            </Card>
          ))}
        </section>
      )}

      <section className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Latest registrations"
            action={
              <Link to="/approvals" className="text-sm font-semibold text-brand hover:underline">
                Review all
              </Link>
            }
          />
          {s.recent.length ? (
            <ul className="divide-y divide-line border-t border-line">
              {s.recent.map((r) => (
                <li key={r.id}>
                  <Link to={`/approvals/${r.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-sunken">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">{r.name}</div>
                      <div className="truncate text-xs text-muted">{r.org || '—'}</div>
                    </div>
                    <span className="num hidden text-xs text-faint sm:block">{r.submitted.slice(0, 16)}</span>
                    <StatusBadge status={r.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Inbox} title="No registrations yet">
              Link the Google Form in Settings. New responses arrive here every 5 minutes, or tap Sync now.
            </EmptyState>
          )}
        </Card>
        <Card>
          <CardHeader title="Committees" />
          <div className="grid grid-cols-2 gap-3 px-5 pb-5">
            <MiniStat label="Committees" value={s.committees.count} />
            <MiniStat label="Members" value={s.committees.members} />
          </div>
          {s.committees.withoutLead > 0 && (
            <p className="mx-5 mb-5 rounded-xl bg-pending-soft px-3 py-2 text-[13px] font-medium text-pending">
              {s.committees.withoutLead} committee{s.committees.withoutLead === 1 ? ' has' : 's have'} no lead yet.
            </p>
          )}
        </Card>
      </section>
    </div>
  );
}

const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}% of all` : '—');

const TONES = {
  brand: { bar: 'bg-brand', text: 'text-brand' },
  pending: { bar: 'bg-pending', text: 'text-pending' },
  approved: { bar: 'bg-approved', text: 'text-approved' },
  declined: { bar: 'bg-declined', text: 'text-declined' },
};

function Kpi({ label, value, note, tone, to }: { label: string; value: number; note: string; tone: keyof typeof TONES; to?: string }) {
  const body = (
    <Card className={cn('relative h-full overflow-hidden px-4 py-4 sm:px-5', to && 'transition hover:border-line-strong hover:shadow-pop')}>
      <span className={cn('absolute top-0 left-0 h-1 w-10 rounded-br-full', TONES[tone].bar)} />
      <div className="flex items-center justify-between text-[13px] font-semibold text-muted">
        {label}
        {to && <ArrowUpRight className="size-4 text-faint" />}
      </div>
      <div className="num mt-2 text-3xl font-extrabold tracking-tight sm:text-[34px]">{value}</div>
      <div className={cn('mt-0.5 text-xs font-semibold', TONES[tone].text)}>{note}</div>
    </Card>
  );
  return to ? (
    <Link to={to} className="block rounded-2xl">
      {body}
    </Link>
  ) : (
    body
  );
}

function Toggles({ s }: { s: Summary }) {
  const { data: sheets } = useSheets();
  const items: { to: string; icon: LucideIcon; title: string; text: string; hot?: boolean }[] = [
    {
      to: '/approvals',
      icon: ClipboardCheck,
      title: 'Approvals',
      text: s.byStatus.Pending ? `${s.byStatus.Pending} waiting for a decision` : 'All caught up',
      hot: s.byStatus.Pending > 0,
    },
    { to: '/sheets', icon: Sheet, title: 'Sheets', text: sheets ? `${sheets.length} tabs, edit like Excel` : 'Edit like Excel' },
    { to: '/committees', icon: UsersRound, title: 'Committees', text: `${s.committees.count} committees · ${s.committees.members} members` },
  ];
  return (
    <section aria-label="Go to" className="grid gap-3 sm:grid-cols-3">
      {items.map((it) => (
        <Link
          key={it.to}
          to={it.to}
          className={cn(
            'group flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 transition',
            it.hot ? 'border-brand bg-brand text-white hover:bg-brand-deep' : 'border-line bg-surface shadow-card hover:border-line-strong',
          )}
        >
          <span
            className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', it.hot ? 'bg-lime text-brand-deep' : 'bg-brand-soft text-brand')}
          >
            <it.icon className="size-5" strokeWidth={2.2} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold">{it.title}</span>
            <span className={cn('block truncate text-[13px]', it.hot ? 'text-white/75' : 'text-muted')}>{it.text}</span>
          </span>
          <ArrowUpRight className={cn('size-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5', it.hot ? 'text-lime' : 'text-faint')} />
        </Link>
      ))}
    </section>
  );
}

function DayBars({ data }: { data: Summary['perDay'] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const total = data.reduce((a, d) => a + d.count, 0);
  if (!total) {
    return (
      <div className="px-5 pb-5">
        <div className="flex h-40 items-center justify-center rounded-xl bg-sunken text-sm text-muted">
          <Sparkles className="mr-2 size-4" /> No responses in the last 14 days
        </div>
      </div>
    );
  }
  return (
    <div className="px-5 pb-4">
      <div className="flex h-44 items-end gap-1.5 sm:gap-2">
        {data.map((d, i) => {
          const last = i === data.length - 1;
          return (
            <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end">
              <span className="num pointer-events-none absolute -top-1 left-1/2 -translate-x-1/2 -translate-y-full rounded-md bg-ink px-1.5 py-0.5 text-[11px] font-bold whitespace-nowrap text-white opacity-0 transition group-hover:opacity-100">
                {d.count} · {fmtDay(d.day)}
              </span>
              <div
                className={cn('w-full rounded-t-md transition-colors', last ? 'bg-lime-deep' : 'bg-brand/80 group-hover:bg-brand')}
                style={{ height: `${Math.max(d.count ? 6 : 2, (d.count / max) * 100)}%`, opacity: d.count ? 1 : 0.25 }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-1.5 border-t border-line pt-2 sm:gap-2">
        {data.map((d, i) => (
          <span key={d.day} className="num flex-1 text-center text-[10.5px] text-faint">
            {i % 2 === data.length % 2 || i === data.length - 1 ? fmtDay(d.day, true) : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

function fmtDay(day: string, short = false) {
  const d = new Date(`${day}T12:00:00`);
  return d.toLocaleDateString('en-IN', short ? { day: 'numeric' } : { day: 'numeric', month: 'short' });
}

function Breakdown({ values, total }: { values: { value: string; count: number }[]; total: number }) {
  const max = Math.max(1, ...values.map((v) => v.count));
  return (
    <ul className="space-y-2.5 px-5 pb-5">
      {values.map((v) => (
        <li key={v.value}>
          <div className="mb-1 flex justify-between gap-3 text-[13px]">
            <span className="truncate font-medium">{v.value}</span>
            <span className="num shrink-0 text-muted">
              {v.count} <span className="text-faint">· {total ? Math.round((v.count / total) * 100) : 0}%</span>
            </span>
          </div>
          <div className="h-2 rounded-full bg-sunken">
            <div className="h-full rounded-full bg-brand/75" style={{ width: `${(v.count / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-sunken px-3 py-3 ring-1 ring-line">
      <div className="num text-2xl font-extrabold">{value}</div>
      <div className="text-xs font-medium text-muted">{label}</div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-[118px] rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-[72px] rounded-2xl" />
        ))}
      </div>
      <div className="skeleton h-64 rounded-2xl" />
    </div>
  );
}
