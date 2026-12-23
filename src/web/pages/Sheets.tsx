// The Sheets page: every tab of the project, editable like Excel. Changes save on their own and show
// on the Dashboard, Approvals and Committees straight away.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CloudCheck,
  Download,
  ExternalLink,
  Filter,
  ListPlus,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sheet as SheetIcon,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Column, SheetFull } from '@shared/types';
import { api, queryClient, refreshAll, useMe, useSettings, useSheet, useSheets } from '../api';
import { Button, Card, cn, Dialog, EmptyState, errText, Field, inputClass, PageHeader, Spinner, toast } from '../ui';
import { Grid } from './Grid';

export default function SheetsPage() {
  const { sheetId } = useParams();
  const nav = useNavigate();
  const { data: sheets } = useSheets();
  const active = sheetId ?? sheets?.[0]?.id;
  const { data: sheet, isPending } = useSheet(active);
  const { data: me } = useMe();
  const { data: settings } = useSettings();

  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ col: string; dir: 1 | -1 } | null>(null);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(0);
  const [menu, setMenu] = useState<{ col: Column; rect: DOMRect } | null>(null);
  const [dialog, setDialog] = useState<null | 'tab' | 'rename-tab' | 'column' | { rename: Column } | { options: Column }>(null);

  useEffect(() => {
    setQ('');
    setSort(null);
    setTicked(new Set());
  }, [active]);

  const rows = useMemo(() => {
    if (!sheet) return [];
    const needle = q.trim().toLowerCase();
    let r = needle ? sheet.rows.filter((x) => Object.values(x.data).some((v) => String(v).toLowerCase().includes(needle))) : sheet.rows;
    if (sort) {
      r = [...r].sort((a, b) => (a.data[sort.col] ?? '').localeCompare(b.data[sort.col] ?? '', undefined, { numeric: true, sensitivity: 'base' }) * sort.dir);
    }
    return r;
  }, [sheet, q, sort]);

  async function track<T>(p: Promise<T>, failText = 'Not saved'): Promise<T | undefined> {
    setSaving((n) => n + 1);
    try {
      return await p;
    } catch (e) {
      toast('error', failText, errText(e));
      return undefined;
    } finally {
      setSaving((n) => n - 1);
      void refreshAll();
    }
  }

  function onEdit(edits: { rowId: number; colId: string; value: string }[]) {
    if (!sheet) return;
    queryClient.setQueryData<SheetFull>(['sheet', sheet.id], (old) => {
      if (!old) return old;
      const by = new Map<number, Record<string, string>>();
      for (const e of edits) by.set(e.rowId, { ...by.get(e.rowId), [e.colId]: e.value });
      return { ...old, rows: old.rows.map((r) => (by.has(r.id) ? { ...r, data: { ...r.data, ...by.get(r.id) } } : r)) };
    });
    const byRow = new Map<number, Record<string, string>>();
    for (const e of edits) byRow.set(e.rowId, { ...byRow.get(e.rowId), [e.colId]: e.value });
    void track(Promise.all([...byRow].map(([id, data]) => api(`/api/sheets/${sheet.id}/rows/${id}`, { method: 'PATCH', body: { data } }))));
  }

  async function addRow() {
    if (!sheet) return;
    setQ('');
    setSort(null);
    const r = await track(api<{ id: number }>(`/api/sheets/${sheet.id}/rows`, { body: {} }));
    if (r) {
      await queryClient.refetchQueries({ queryKey: ['sheet', sheet.id] });
      requestAnimationFrame(() => document.querySelector('[data-cell]')?.closest('div')?.scrollTo({ top: 1e6 }));
    }
  }

  async function deleteRows() {
    if (!sheet || !ticked.size) return;
    if (!confirm(`Delete ${ticked.size} row${ticked.size === 1 ? '' : 's'} from "${sheet.name}"? This cannot be undone.`)) return;
    const ok = await track(api(`/api/sheets/${sheet.id}/rows/delete`, { body: { ids: [...ticked] } }));
    if (ok !== undefined) {
      toast('ok', `${ticked.size} row${ticked.size === 1 ? '' : 's'} deleted`);
      setTicked(new Set());
    }
  }

  function download() {
    if (!sheet) return;
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [sheet.columns.map((c) => esc(c.name)), ...rows.map((r) => sheet.columns.map((c) => esc(r.data[c.id] ?? '')))];
    const blob = new Blob(['\ufeff' + lines.map((l) => l.join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${sheet.name}.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function colAction(col: Column, body: Record<string, unknown>, ok?: string) {
    if (!sheet) return;
    setMenu(null);
    const r = await track(api(`/api/sheets/${sheet.id}/columns/${col.id}`, { method: 'PATCH', body }));
    if (r !== undefined && ok) toast('ok', ok);
  }

  async function deleteColumn(col: Column) {
    if (!sheet) return;
    setMenu(null);
    const extra = col.source ? ' Its form answers will not be fetched again.' : '';
    if (!confirm(`Delete the column "${col.name}" and everything in it?${extra}`)) return;
    await track(api(`/api/sheets/${sheet.id}/columns/${col.id}`, { method: 'DELETE' }));
  }

  async function deleteTab() {
    if (!sheet) return;
    if (!confirm(`Delete the tab "${sheet.name}" and all its rows? This cannot be undone.`)) return;
    const ok = await track(api(`/api/sheets/${sheet.id}`, { method: 'DELETE' }));
    if (ok !== undefined) nav('/sheets');
  }

  return (
    <div className="animate-in">
      <PageHeader
        title="Sheets"
        sub="Edit like Excel. Every change saves on its own and shows across the dashboard."
        actions={
          <>
            {settings?.projectUrl && (
              <a href={settings.projectUrl} target="_blank" rel="noreferrer">
                <Button icon={ExternalLink}>Google copy</Button>
              </a>
            )}
            <Button icon={Download} onClick={download} disabled={!sheet}>
              Download CSV
            </Button>
          </>
        }
      />

      <div className="flex items-end gap-1 overflow-x-auto scrollbar-thin" role="tablist">
        {sheets?.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={s.id === active}
            onClick={() => nav(`/sheets/${s.id}`)}
            onDoubleClick={() => s.id === active && setDialog('rename-tab')}
            className={cn(
              'flex shrink-0 items-center gap-2 rounded-t-xl border border-b-0 px-4 py-2.5 text-[13px] font-semibold transition',
              s.id === active ? 'border-line bg-surface text-ink' : 'border-transparent text-muted hover:bg-surface/60 hover:text-ink',
            )}
          >
            <SheetIcon className={cn('size-3.5', s.id === active ? 'text-brand' : 'text-faint')} />
            {s.name}
            <span className="num rounded-md bg-sunken px-1.5 text-[11px] text-faint ring-1 ring-line">{s.rowCount}</span>
          </button>
        ))}
        <button
          onClick={() => setDialog('tab')}
          className="mb-1 ml-1 flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-brand hover:bg-brand-soft"
        >
          <Plus className="size-4" /> New tab
        </button>
      </div>

      <Card className="rounded-tl-none">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <input className={inputClass + ' h-9 pl-9'} placeholder={`Search ${sheet?.name ?? ''}`} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Button size="sm" icon={ListPlus} onClick={addRow} disabled={!sheet}>
            Add row
          </Button>
          <Button size="sm" icon={Plus} onClick={() => setDialog('column')} disabled={!sheet}>
            Add column
          </Button>
          {sheet && (
            <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setDialog('rename-tab')}>
              Rename tab
            </Button>
          )}
          {sheet?.kind === 'custom' && me?.role === 'superadmin' && (
            <Button size="sm" variant="ghost" icon={Trash2} onClick={deleteTab}>
              Delete tab
            </Button>
          )}
          {ticked.size > 0 && (
            <div className="animate-in flex items-center gap-1.5 rounded-lg bg-ink py-1 pr-1 pl-3 text-[13px] font-semibold text-white">
              {ticked.size} row{ticked.size === 1 ? '' : 's'} ticked
              <button onClick={deleteRows} className="flex items-center gap-1 rounded-md bg-declined px-2 py-1 hover:bg-[#9a2c30]">
                <Trash2 className="size-3.5" /> Delete
              </button>
              <button onClick={() => setTicked(new Set())} className="rounded-md p-1 text-white/60 hover:text-white" aria-label="Clear ticks">
                <X className="size-3.5" />
              </button>
            </div>
          )}
          <span className="ml-auto flex items-center gap-1.5 text-xs font-medium text-muted">
            {saving > 0 ? (
              <>
                <Loader2 className="size-3.5 animate-spin" /> Saving…
              </>
            ) : (
              <>
                <CloudCheck className="size-3.5 text-approved" /> All changes saved
              </>
            )}
            {sheet && <span className="num ml-2 text-faint">{rows.length === sheet.rows.length ? `${rows.length} rows` : `${rows.length} of ${sheet.rows.length} rows`}</span>}
          </span>
        </div>

        {isPending || !sheet ? (
          <div className="flex h-80 items-center justify-center">
            <Spinner />
          </div>
        ) : !sheet.rows.length ? (
          <EmptyState icon={SheetIcon} title={`${sheet.name} is empty`}>
            {sheet.kind === 'registrations' ? 'Form responses appear here after a sync. You can also add a row by hand.' : 'Add a row to start.'}
            <div className="mt-4">
              <Button variant="primary" icon={ListPlus} onClick={addRow}>
                Add row
              </Button>
            </div>
          </EmptyState>
        ) : (
          <Grid
            sheetId={sheet.id}
            columns={sheet.columns}
            rows={rows}
            selectedRows={ticked}
            onSelectRows={setTicked}
            onEdit={onEdit}
            onColumnMenu={(col, rect) => setMenu({ col, rect })}
            sort={sort}
          />
        )}
      </Card>
      <p className="mt-3 text-xs text-faint">
        Tip: click a cell and type to replace it, double-click to change it, Enter to save. Copy a block from Excel and paste it into a cell. Click a row number to tick rows.
      </p>

      {menu && sheet && (
        <ColumnMenu
          col={menu.col}
          rect={menu.rect}
          isRegistrations={sheet.kind === 'registrations'}
          first={sheet.columns[0]?.id === menu.col.id}
          last={sheet.columns.at(-1)?.id === menu.col.id}
          onClose={() => setMenu(null)}
          onSort={(dir) => (setSort({ col: menu.col.id, dir }), setMenu(null))}
          onRename={() => (setDialog({ rename: menu.col }), setMenu(null))}
          onOptions={() => (setDialog({ options: menu.col }), setMenu(null))}
          onMove={(m) => colAction(menu.col, { move: m })}
          onFilter={() =>
            colAction(menu.col, { filter: !menu.col.filter }, menu.col.filter ? 'No longer an Approvals filter' : 'Now an Approvals filter')
          }
          onDelete={() => deleteColumn(menu.col)}
        />
      )}

      <NameDialog
        open={dialog === 'tab'}
        title="New tab"
        label="Tab name"
        initial=""
        onClose={() => setDialog(null)}
        onSave={async (name) => {
          const r = await track(api<{ id: string }>('/api/sheets', { body: { name } }));
          if (r) nav(`/sheets/${r.id}`);
        }}
      />
      <NameDialog
        open={dialog === 'rename-tab'}
        title="Rename tab"
        label="Tab name"
        initial={sheet?.name ?? ''}
        onClose={() => setDialog(null)}
        onSave={(name) => track(api(`/api/sheets/${active}`, { method: 'PATCH', body: { name } }))}
      />
      {dialog && typeof dialog === 'object' && 'rename' in dialog && (
        <NameDialog
          open
          title="Rename column"
          label="Column name"
          initial={dialog.rename.name}
          hint={dialog.rename.source ? 'Form answers keep arriving in this column after a rename.' : undefined}
          onClose={() => setDialog(null)}
          onSave={(name) => colAction(dialog.rename, { name })}
        />
      )}
      <ColumnDialog
        open={dialog === 'column'}
        onClose={() => setDialog(null)}
        onSave={(body) => track(api(`/api/sheets/${active}/columns`, { body }))}
      />
      {dialog && typeof dialog === 'object' && 'options' in dialog && (
        <OptionsDialog col={dialog.options} onClose={() => setDialog(null)} onSave={(options) => colAction(dialog.options, { options }, 'Choices saved')} />
      )}
    </div>
  );
}

function ColumnMenu(p: {
  col: Column;
  rect: DOMRect;
  isRegistrations: boolean;
  first: boolean;
  last: boolean;
  onClose: () => void;
  onSort: (d: 1 | -1) => void;
  onRename: () => void;
  onOptions: () => void;
  onMove: (m: -1 | 1) => void;
  onFilter: () => void;
  onDelete: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && p.onClose();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && p.onClose();
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  });
  const left = Math.min(p.rect.left, window.innerWidth - 250);
  const Item = ({ icon: Icon, label, onClick, danger, disabled }: { icon: LucideIcon; label: string; onClick: () => void; danger?: boolean; disabled?: boolean }) => (
    <button
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium disabled:opacity-35',
        danger ? 'text-declined hover:bg-declined-soft' : 'hover:bg-sunken',
      )}
    >
      <Icon className="size-4 shrink-0 opacity-70" /> {label}
    </button>
  );
  return (
    <div ref={ref} className="animate-in fixed z-50 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-pop" style={{ top: p.rect.bottom + 4, left }}>
      <div className="truncate px-2.5 pt-1 pb-1.5 text-xs font-semibold text-muted">{p.col.name}</div>
      <Item icon={ArrowUp} label="Sort A → Z" onClick={() => p.onSort(1)} />
      <Item icon={ArrowDown} label="Sort Z → A" onClick={() => p.onSort(-1)} />
      <div className="my-1 h-px bg-line" />
      <Item icon={Pencil} label="Rename" onClick={p.onRename} />
      {p.col.type === 'choice' && <Item icon={ListPlus} label="Edit choices" onClick={p.onOptions} />}
      <Item icon={ArrowLeft} label="Move left" onClick={() => p.onMove(-1)} disabled={p.first} />
      <Item icon={ArrowRight} label="Move right" onClick={() => p.onMove(1)} disabled={p.last} />
      {p.isRegistrations && !p.col.id.startsWith('_') && (
        <Item icon={p.col.filter ? X : Filter} label={p.col.filter ? 'Stop using as a filter' : 'Use as an Approvals filter'} onClick={p.onFilter} />
      )}
      {!p.col.system && (
        <>
          <div className="my-1 h-px bg-line" />
          <Item icon={Trash2} label="Delete column" onClick={p.onDelete} danger />
        </>
      )}
    </div>
  );
}

function NameDialog({
  open,
  title,
  label,
  initial,
  hint,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  label: string;
  initial: string;
  hint?: string;
  onClose: () => void;
  onSave: (name: string) => Promise<unknown>;
}) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setV(initial); }, [initial, open]);
  const save = async () => {
    if (!v.trim()) return;
    setBusy(true);
    await onSave(v.trim());
    setBusy(false);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={Check} loading={busy} onClick={save} disabled={!v.trim()}>
            Save
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => (e.preventDefault(), void save())}>
        <Field label={label} hint={hint}>
          <input className={inputClass} value={v} onChange={(e) => setV(e.target.value)} autoFocus maxLength={80} />
        </Field>
      </form>
    </Dialog>
  );
}

function ColumnDialog({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (b: Record<string, unknown>) => Promise<unknown> }) {
  const [name, setName] = useState('');
  const [type, setType] = useState<'text' | 'choice'>('text');
  const [options, setOptions] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) (setName(''), setType('text'), setOptions(''));
  }, [open]);
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    await onSave({ name: name.trim(), type, options: options.split(/\n|,/).map((s) => s.trim()).filter(Boolean) });
    setBusy(false);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add column"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={Check} loading={busy} onClick={save} disabled={!name.trim()}>
            Add column
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Column name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={80} />
        </Field>
        <div>
          <span className="mb-1.5 block text-[13px] font-semibold">Type</span>
          <div className="grid grid-cols-2 gap-2">
            {(['text', 'choice'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className={cn(
                  'rounded-xl border px-3 py-2.5 text-left text-sm',
                  type === t ? 'border-brand bg-brand-soft ring-1 ring-brand' : 'border-line-strong hover:bg-sunken',
                )}
              >
                <span className="block font-semibold">{t === 'text' ? 'Text' : 'Choice list'}</span>
                <span className="text-xs text-muted">{t === 'text' ? 'Type anything' : 'Pick from a dropdown'}</span>
              </button>
            ))}
          </div>
        </div>
        {type === 'choice' && (
          <Field label="Choices" hint="One per line.">
            <textarea className={inputClass + ' h-auto py-2'} rows={4} value={options} onChange={(e) => setOptions(e.target.value)} />
          </Field>
        )}
      </div>
    </Dialog>
  );
}

function OptionsDialog({ col, onClose, onSave }: { col: Column; onClose: () => void; onSave: (o: string[]) => Promise<unknown> }) {
  const [v, setV] = useState((col.options ?? []).join('\n'));
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Choices for "${col.name}"`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={Check} onClick={() => void onSave(v.split('\n').map((s) => s.trim()).filter(Boolean)).then(onClose)}>
            Save
          </Button>
        </>
      }
    >
      <Field label="Choices" hint="One per line.">
        <textarea className={inputClass + ' h-auto py-2'} rows={6} value={v} onChange={(e) => setV(e.target.value)} autoFocus />
      </Field>
    </Dialog>
  );
}
