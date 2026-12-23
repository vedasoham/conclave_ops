// Committees and their members, read from the Committees and Committee members tabs of the Sheets page.
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Mail, Pencil, Phone, Search, UserRound, UsersRound } from 'lucide-react';
import type { Row } from '@shared/types';
import { useSheet } from '../api';
import { Button, Card, cn, EmptyState, initials, inputClass, PageHeader, Spinner } from '../ui';

const HUES = ['#0f4a39', '#1d6a52', '#2f6f8f', '#7a5a14', '#8a3f5a', '#4b5e2a', '#5a4a8a', '#8a4a2a'];

export default function CommitteesPage() {
  const { data: committees, isPending: a } = useSheet('committees');
  const { data: members, isPending: b } = useSheet('members');
  const [q, setQ] = useState('');

  const groups = useMemo(() => {
    const list = (committees?.rows ?? []).filter((r) => (r.data.name ?? '').trim());
    const byName = new Map<string, Row[]>();
    const unassigned: Row[] = [];
    for (const m of members?.rows ?? []) {
      if (!(m.data.name ?? '').trim()) continue;
      const c = (m.data.committee ?? '').trim();
      if (c && list.some((x) => x.data.name!.trim() === c)) byName.set(c, [...(byName.get(c) ?? []), m]);
      else unassigned.push(m);
    }
    return { list, byName, unassigned };
  }, [committees, members]);

  const needle = q.trim().toLowerCase();
  const match = (r: Row) => !needle || Object.values(r.data).some((v) => String(v).toLowerCase().includes(needle));
  const shown = groups.list.filter((c) => match(c) || (groups.byName.get(c.data.name!.trim()) ?? []).some(match));
  const totalMembers = (members?.rows ?? []).filter((m) => (m.data.name ?? '').trim()).length;

  return (
    <div className="animate-in">
      <PageHeader
        title="Committees"
        sub={`${groups.list.length} committees · ${totalMembers} members. Edit them on the Sheets page; changes show here at once.`}
        actions={
          <>
            <Link to="/sheets/committees">
              <Button icon={Pencil}>Edit committees</Button>
            </Link>
            <Link to="/sheets/members">
              <Button variant="primary" icon={UsersRound}>
                Edit members
              </Button>
            </Link>
          </>
        }
      />

      <div className="relative mb-5 max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
        <input className={inputClass + ' pl-9'} placeholder="Search committees or people" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {a || b ? (
        <Spinner />
      ) : !groups.list.length ? (
        <Card>
          <EmptyState icon={UsersRound} title="No committees yet">
            Add them on the Committees tab of the Sheets page.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {shown.map((c, i) => {
              const name = c.data.name!.trim();
              const people = groups.byName.get(name) ?? [];
              const leadPerson = people.find((p) => /lead/i.test(p.data.role ?? ''));
              const lead = (c.data.lead ?? '').trim() || leadPerson?.data.name;
              const hue = HUES[i % HUES.length]!;
              return (
                <Card key={c.id} className="flex flex-col overflow-hidden">
                  <div className="flex items-start gap-3 px-5 pt-4 pb-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white" style={{ background: hue }}>
                      {initials(name.replace(/&/g, ''))}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="font-bold leading-tight">{name}</h2>
                      {c.data.desc && <p className="mt-0.5 line-clamp-2 text-[13px] text-muted">{c.data.desc}</p>}
                    </div>
                    <span className="num rounded-lg bg-sunken px-2 py-0.5 text-xs font-bold text-muted ring-1 ring-line">{people.length}</span>
                  </div>
                  <div className="mx-5 mb-3 flex items-center gap-2 rounded-xl bg-sunken px-3 py-2 text-[13px] ring-1 ring-line">
                    <UserRound className="size-4 text-faint" />
                    <span className="text-muted">Lead</span>
                    <span className={cn('ml-auto truncate font-semibold', !lead && 'text-pending')}>{lead || 'Not set'}</span>
                    {c.data.contact && (
                      <a href={`tel:${c.data.contact}`} className="text-brand" aria-label="Call the lead">
                        <Phone className="size-3.5" />
                      </a>
                    )}
                  </div>
                  <ul className="flex-1 divide-y divide-line border-t border-line">
                    {people.length ? (
                      people.map((p) => <Person key={p.id} p={p} />)
                    ) : (
                      <li className="px-5 py-4 text-[13px] text-faint">No members yet.</li>
                    )}
                  </ul>
                </Card>
              );
            })}
          </div>

          {groups.unassigned.length > 0 && (
            <Card className="mt-5">
              <div className="px-5 pt-4 pb-3">
                <h2 className="font-bold">Not in a committee</h2>
                <p className="text-[13px] text-muted">These people have no committee, or one that is not on the Committees tab.</p>
              </div>
              <ul className="grid divide-y divide-line border-t border-line sm:grid-cols-2 sm:divide-y-0">
                {groups.unassigned.map((p) => (
                  <Person key={p.id} p={p} showCommittee />
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function Person({ p, showCommittee }: { p: Row; showCommittee?: boolean }) {
  return (
    <li className="flex items-center gap-3 px-5 py-2.5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[11px] font-bold text-brand">
        {initials(p.data.name ?? '')}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{p.data.name}</div>
        <div className="truncate text-xs text-muted">
          {[p.data.role, showCommittee && p.data.committee ? `"${p.data.committee}"` : ''].filter(Boolean).join(' · ') || 'Member'}
        </div>
      </div>
      {p.data.phone && (
        <a href={`tel:${p.data.phone}`} className="rounded-lg p-1.5 text-muted hover:bg-sunken hover:text-brand" aria-label={`Call ${p.data.name}`}>
          <Phone className="size-4" />
        </a>
      )}
      {p.data.email && (
        <a href={`mailto:${p.data.email}`} className="rounded-lg p-1.5 text-muted hover:bg-sunken hover:text-brand" aria-label={`E-mail ${p.data.name}`}>
          <Mail className="size-4" />
        </a>
      )}
    </li>
  );
}
