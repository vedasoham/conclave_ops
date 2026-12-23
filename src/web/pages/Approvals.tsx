// Authorities review registrations: filter by the form's choice questions, read every answer, then
// approve or decline (one at a time, or several ticked together). No scoring.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Check, ChevronDown, ClipboardCheck, Filter, RotateCcw, Search, X } from 'lucide-react';
import { identityColumns, normStatus, splitAnswer, type Column, type Row, type SheetFull, type Status } from '@shared/types';
import { api, queryClient, refreshAll, useSheet } from '../api';
import { Button, Card, Chip, cn, EmptyState, errText, inputClass, PageHeader, Spinner, StatusBadge, toast } from '../ui';
import { SyncButton } from './sync';

type Tab = Status | 'All';
const TABS: Tab[] = ['Pending', 'Approved', 'Declined', 'All'];

export default function ApprovalsPage() {
  const { data: sheet, isPending } = useSheet('registrations');
  const { rowId } = useParams();
  const nav = useNavigate();
  const [tab, setTab] = useState<Tab>('Pending');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<Record<string, string[]>>({});
  const [ticked, setTicked] = useState<Set<number>>(new Set());

  const cols = sheet?.columns ?? [];
  const id = useMemo(() => identityColumns(cols), [cols]);
  const filterCols = cols.filter((c) => c.filter);
  const rows = sheet?.rows ?? [];

  const counts = useMemo(() => {
    const n: Record<Tab, number> = { Pending: 0, Approved: 0, Declined: 0, All: rows.length };
    for (const r of rows) n[normStatus(r.data._status)]++;
    return n;
  }, [rows]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows
      .filter((r) => tab === 'All' || normStatus(r.data._status) === tab)
      .filter((r) =>
        Object.entries(filters).every(([col, vals]) => !vals.length || splitAnswer(r.data[col]).some((v) => vals.includes(v))),
      )
      .filter((r) => !needle || Object.values(r.data).some((v) => String(v).toLowerCase().includes(needle)))
      .sort((a, b) => (b.data._submitted ?? '').localeCompare(a.data._submitted ?? ''));
  }, [rows, tab, filters, q]);

  const current = rows.find((r) => String(r.id) === rowId);
  useEffect(() => { setTicked(new Set()); }, [tab]);

  async function decide(ids: number[], status: Status, note?: string) {
    if (!ids.length || !sheet) return;
    const nextId = rowId ? visible[visible.findIndex((r) => r.id === ids[0]) + 1]?.id : undefined;
    queryClient.setQueryData<SheetFull>(['sheet', 'registrations'], (old) =>
      old && {
        ...old,
        rows: old.rows.map((r) => (ids.includes(r.id) ? { ...r, data: { ...r.data, _status: status, ...(note !== undefined ? { _note: note } : {}) } } : r)),
      },
    );
    try {
      await api('/api/registrations/decide', { body: { ids, status, note } });
      toast('ok', ids.length === 1 ? `${status === 'Pending' ? 'Moved back to pending' : status}` : `${ids.length} registrations ${status.toLowerCase()}`);
      setTicked(new Set());
      if (rowId && tab !== 'All' && status !== tab && nextId) nav(`/approvals/${nextId}`, { replace: true });
    } catch (e) {
      toast('error', 'Not saved', errText(e));
    } finally {
      void refreshAll();
    }
  }

  const showDetail = !!current;

  return (
    <div className="animate-in">
      <div className={cn(showDetail && 'hidden lg:block')}>
        <PageHeader
          title="Approvals"
          sub="Read each registration and decide. Filters use the form's multiple-choice questions."
          actions={<SyncButton />}
        />
      </div>

      {isPending ? (
        <Spinner />
      ) : !rows.length ? (
        <Card>
          <EmptyState icon={ClipboardCheck} title="No registrations yet">
            Once the Google Form is linked in Settings, every response lands here as Pending.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(340px,440px)_1fr]">
          <section className={cn('min-w-0', showDetail && 'hidden lg:block')}>
            <div className="mb-3 flex gap-1 rounded-xl bg-surface p-1 shadow-card ring-1 ring-line">
              {TABS.map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={cn(
                    'flex-1 rounded-lg px-2 py-1.5 text-[13px] font-semibold transition',
                    tab === t ? 'bg-brand text-white shadow-card' : 'text-muted hover:text-ink',
                  )}
                >
                  {t} <span className={cn('num ml-0.5', tab === t ? 'text-white/70' : 'text-faint')}>{counts[t]}</span>
                </button>
              ))}
            </div>

            <div className="relative mb-3">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
              <input className={inputClass + ' pl-9'} placeholder="Search names, answers…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>

            {filterCols.length > 0 && <Filters cols={filterCols} rows={rows} value={filters} onChange={setFilters} />}

            {ticked.size > 0 && (
              <div className="animate-in mb-3 flex items-center gap-2 rounded-xl bg-ink px-3 py-2 text-sm text-white">
                <span className="flex-1 font-semibold">{ticked.size} ticked</span>
                <Button size="sm" variant="approve" icon={Check} onClick={() => decide([...ticked], 'Approved')}>
                  Approve
                </Button>
                <Button size="sm" variant="decline" icon={X} onClick={() => decide([...ticked], 'Declined')}>
                  Decline
                </Button>
                <button onClick={() => setTicked(new Set())} className="rounded-md p-1 text-white/60 hover:text-white" aria-label="Clear ticks">
                  <X className="size-4" />
                </button>
              </div>
            )}

            <Card className="overflow-hidden">
              <div className="flex items-center gap-3 border-b border-line bg-sunken px-4 py-2 text-xs font-semibold text-muted">
                <input
                  type="checkbox"
                  className="size-4 accent-brand"
                  aria-label="Tick all shown"
                  checked={visible.length > 0 && visible.every((r) => ticked.has(r.id))}
                  onChange={(e) => setTicked(e.target.checked ? new Set(visible.map((r) => r.id)) : new Set())}
                />
                <span className="num">
                  {visible.length} shown{visible.length !== counts[tab] ? ` of ${counts[tab]}` : ''}
                </span>
              </div>
              {visible.length ? (
                <ul className="min-h-40 lg:max-h-[calc(100dvh-330px)] divide-y divide-line overflow-y-auto scrollbar-thin">
                  {visible.map((r) => (
                    <ListItem
                      key={r.id}
                      row={r}
                      id={id}
                      filterCols={filterCols}
                      active={r.id === current?.id}
                      ticked={ticked.has(r.id)}
                      onTick={(on) => {
                        const n = new Set(ticked);
                        on ? n.add(r.id) : n.delete(r.id);
                        setTicked(n);
                      }}
                    />
                  ))}
                </ul>
              ) : (
                <EmptyState icon={Filter} title="Nothing matches">
                  Try another tab, or clear the search and filters.
                </EmptyState>
              )}
            </Card>
          </section>

          <section className={cn('min-w-0 lg:sticky lg:top-6', !showDetail && 'hidden lg:block')}>
            {current ? (
              <Detail key={current.id} row={current} cols={cols} id={id} onDecide={(s, note) => decide([current.id], s, note)} />
            ) : (
              <Card className="hidden lg:block">
                <EmptyState icon={ClipboardCheck} title="Pick a registration">
                  Choose someone on the left to read their answers. Tick several to approve or decline them together.
                </EmptyState>
              </Card>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

type Ident = ReturnType<typeof identityColumns>;
const nameOf = (r: Row, id: Ident) => (id.name && r.data[id.name]) || (id.email && r.data[id.email]) || `Registration ${r.id}`;

function ListItem({
  row,
  id,
  filterCols,
  active,
  ticked,
  onTick,
}: {
  row: Row;
  id: Ident;
  filterCols: Column[];
  active: boolean;
  ticked: boolean;
  onTick: (on: boolean) => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const tags = filterCols.slice(0, 2).flatMap((c) => splitAnswer(row.data[c.id]).slice(0, 2));
  return (
    <li ref={ref} className={cn('relative flex gap-3 px-4 py-3 transition-colors', active ? 'bg-brand-soft' : 'hover:bg-sunken')}>
      {active && <span className="absolute inset-y-0 left-0 w-1 bg-brand" />}
      <input
        type="checkbox"
        className="mt-1 size-4 shrink-0 accent-brand"
        checked={ticked}
        onChange={(e) => onTick(e.target.checked)}
        aria-label={`Tick ${nameOf(row, id)}`}
      />
      <Link to={`/approvals/${row.id}`} className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <span className="truncate text-sm font-bold">{nameOf(row, id)}</span>
          <StatusBadge status={normStatus(row.data._status)} className="shrink-0" />
        </div>
        <div className="mt-0.5 truncate text-xs text-muted">{(id.org && row.data[id.org]) || (id.email && row.data[id.email]) || '—'}</div>
        {tags.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {tags.map((t, i) => (
              <Chip key={i}>{t}</Chip>
            ))}
          </div>
        )}
      </Link>
    </li>
  );
}

function Filters({
  cols,
  rows,
  value,
  onChange,
}: {
  cols: Column[];
  rows: Row[];
  value: Record<string, string[]>;
  onChange: (v: Record<string, string[]>) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(null);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const any = Object.values(value).some((v) => v.length);

  return (
    <div ref={ref} className="mb-3 flex flex-wrap items-center gap-1.5">
      {cols.map((c) => {
        const counts = new Map<string, number>();
        for (const r of rows) for (const v of splitAnswer(r.data[c.id])) counts.set(v, (counts.get(v) ?? 0) + 1);
        const options = [...counts].sort((a, b) => b[1] - a[1]);
        const picked = value[c.id] ?? [];
        return (
          <div key={c.id} className="relative">
            <button
              onClick={() => setOpen(open === c.id ? null : c.id)}
              className={cn(
                'inline-flex h-8 max-w-[220px] items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-semibold transition',
                picked.length ? 'border-brand bg-brand-soft text-brand' : 'border-line-strong bg-surface text-muted hover:text-ink',
              )}
            >
              <span className="truncate">{c.name}</span>
              {picked.length > 0 && <span className="num rounded bg-brand px-1 text-[11px] text-white">{picked.length}</span>}
              <ChevronDown className="size-3.5 shrink-0" />
            </button>
            {open === c.id && (
              <div className="animate-in absolute top-9 left-0 z-30 max-h-80 w-72 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-pop scrollbar-thin">
                <div className="px-2.5 pt-1.5 pb-2 text-xs font-semibold text-muted">{c.name}</div>
                {options.map(([v, n]) => (
                  <label key={v} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm hover:bg-sunken">
                    <input
                      type="checkbox"
                      className="size-4 accent-brand"
                      checked={picked.includes(v)}
                      onChange={(e) =>
                        onChange({ ...value, [c.id]: e.target.checked ? [...picked, v] : picked.filter((x) => x !== v) })
                      }
                    />
                    <span className="min-w-0 flex-1 truncate">{v}</span>
                    <span className="num text-xs text-faint">{n}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {any && (
        <button onClick={() => onChange({})} className="h-8 rounded-lg px-2 text-[13px] font-semibold text-brand hover:underline">
          Clear filters
        </button>
      )}
    </div>
  );
}

function Detail({ row, cols, id, onDecide }: { row: Row; cols: Column[]; id: Ident; onDecide: (s: Status, note: string) => void }) {
  const status = normStatus(row.data._status);
  const [note, setNote] = useState(row.data._note ?? '');
  const answers = cols.filter((c) => !c.id.startsWith('_') && c.id !== id.name);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.key === 'a' && status !== 'Approved') onDecide('Approved', note);
      if (e.key === 'd' && status !== 'Declined') onDecide('Declined', note);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <Card className="animate-in overflow-hidden">
      <div className="border-b border-line px-5 pt-4 pb-4 sm:px-6">
        <Link to="/approvals" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-brand lg:hidden">
          <ArrowLeft className="size-4" /> All registrations
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-extrabold tracking-tight">{nameOf(row, id)}</h2>
            <p className="num mt-0.5 text-[13px] text-muted">Submitted {row.data._submitted || '—'}</p>
          </div>
          <StatusBadge status={status} className="text-[13px]" />
        </div>
        {status !== 'Pending' && row.data._reviewed_by && (
          <p className="mt-2 text-xs text-muted">
            {status} by {row.data._reviewed_by}
            {row.data._reviewed_at ? ` · ${row.data._reviewed_at}` : ''}
          </p>
        )}
      </div>

      <dl className="min-h-32 lg:max-h-[calc(100dvh-420px)] divide-y divide-line overflow-y-auto px-5 scrollbar-thin sm:px-6">
        {answers.map((c) => {
          const v = row.data[c.id] ?? '';
          return (
            <div key={c.id} className="py-3">
              <dt className="text-xs font-semibold text-muted">{c.name}</dt>
              <dd className="mt-1 text-sm break-words whitespace-pre-wrap">
                {!v ? (
                  <span className="text-faint">No answer</span>
                ) : c.filter ? (
                  <span className="flex flex-wrap gap-1.5">
                    {splitAnswer(v).map((x) => (
                      <span key={x} className="rounded-md bg-brand-soft px-2 py-0.5 text-[13px] font-semibold text-brand">
                        {x}
                      </span>
                    ))}
                  </span>
                ) : /^https?:\/\//.test(v) ? (
                  <a href={v} target="_blank" rel="noreferrer" className="font-medium text-brand underline">
                    {v}
                  </a>
                ) : (
                  v
                )}
              </dd>
            </div>
          );
        })}
      </dl>

      <div className="border-t border-line bg-sunken px-5 py-4 sm:px-6">
        <label className="mb-1.5 block text-[13px] font-semibold">Review note (optional)</label>
        <textarea
          className={inputClass + ' h-auto min-h-16 resize-y py-2'}
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Why this decision, for the other authorities"
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="approve" icon={Check} onClick={() => onDecide('Approved', note)} disabled={status === 'Approved' && note === (row.data._note ?? '')}>
            Approve
          </Button>
          <Button variant="decline" icon={X} onClick={() => onDecide('Declined', note)} disabled={status === 'Declined' && note === (row.data._note ?? '')}>
            Decline
          </Button>
          {status !== 'Pending' && (
            <Button variant="ghost" icon={RotateCcw} onClick={() => onDecide('Pending', note)}>
              Back to pending
            </Button>
          )}
          <span className="ml-auto hidden text-xs text-faint sm:block">
            Keys: <kbd className="rounded border border-line-strong bg-surface px-1 font-sans">A</kbd> approve ·{' '}
            <kbd className="rounded border border-line-strong bg-surface px-1 font-sans">D</kbd> decline
          </span>
        </div>
      </div>
    </Card>
  );
}

