// An Excel-like grid. Click a cell to select it; type, double-click or press Enter to edit; Enter saves and
// moves down, Tab moves right, Esc cancels. Arrow keys move. Delete clears. Ctrl+C / Ctrl+V copy and paste
// (a block copied from Excel or Google Sheets pastes across cells).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Filter, Lock } from 'lucide-react';
import { normStatus, STATUSES, type Column, type Row } from '@shared/types';
import { cn, StatusBadge } from '../ui';

export interface GridProps {
  sheetId: string;
  columns: Column[];
  rows: Row[];
  selectedRows: Set<number>;
  onSelectRows: (s: Set<number>) => void;
  onEdit: (edits: { rowId: number; colId: string; value: string }[]) => void;
  onColumnMenu: (col: Column, anchor: DOMRect) => void;
  sort: { col: string; dir: 1 | -1 } | null;
}

const DEFAULT_W: Record<string, number> = { status: 130, readonly: 160, choice: 170, committee: 210, text: 200 };
const ROW_H = 38;

const editable = (c: Column) => c.type !== 'readonly';
const isPicker = (c: Column) => c.type === 'choice' || c.type === 'status' || c.type === 'committee';
const optionsOf = (c: Column) => (c.type === 'status' ? [...STATUSES] : (c.options ?? []));

function useWidths(sheetId: string) {
  const key = `pv-widths-${sheetId}`;
  const [w, setW] = useState<Record<string, number>>(() => JSON.parse(localStorage.getItem(key) || '{}'));
  useEffect(() => { setW(JSON.parse(localStorage.getItem(key) || '{}')); }, [key]);
  const set = (col: string, px: number) =>
    setW((old) => {
      const n = { ...old, [col]: Math.max(70, Math.min(640, px)) };
      localStorage.setItem(key, JSON.stringify(n));
      return n;
    });
  return [w, set] as const;
}

export function Grid({ sheetId, columns, rows, selectedRows, onSelectRows, onEdit, onColumnMenu, sort }: GridProps) {
  const [sel, setSel] = useState<{ r: number; c: number } | null>(null);
  const [edit, setEdit] = useState<{ r: number; c: number; value: string } | null>(null);
  const [widths, setWidth] = useWidths(sheetId);
  const wrap = useRef<HTMLDivElement>(null);
  const lastTick = useRef<number | null>(null);

  useEffect(() => {
    setSel(null);
    setEdit(null);
  }, [sheetId]);

  const width = (c: Column) => widths[c.id] ?? DEFAULT_W[c.type] ?? 200;

  const commit = useCallback(
    (value: string, move: 'down' | 'right' | 'left' | null) => {
      if (!edit) return;
      const row = rows[edit.r];
      const col = columns[edit.c];
      if (row && col && (row.data[col.id] ?? '') !== value) onEdit([{ rowId: row.id, colId: col.id, value }]);
      setEdit(null);
      if (move === 'down') setSel({ r: Math.min(edit.r + 1, rows.length - 1), c: edit.c });
      else if (move === 'right') setSel({ r: edit.r, c: Math.min(edit.c + 1, columns.length - 1) });
      else if (move === 'left') setSel({ r: edit.r, c: Math.max(edit.c - 1, 0) });
      else setSel({ r: edit.r, c: edit.c });
      wrap.current?.focus({ preventScroll: true });
    },
    [edit, rows, columns, onEdit],
  );

  const startEdit = (r: number, c: number, initial?: string) => {
    const col = columns[c];
    const row = rows[r];
    if (!col || !row || !editable(col)) return;
    setSel({ r, c });
    setEdit({ r, c, value: initial ?? row.data[col.id] ?? '' });
  };

  // Keep the selected cell in view.
  useLayoutEffect(() => {
    if (!sel || !wrap.current) return;
    const el = wrap.current.querySelector<HTMLElement>(`[data-cell="${sel.r}:${sel.c}"]`);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [sel]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (edit || !sel) return;
    const { r, c } = sel;
    const col = columns[c];
    const row = rows[r];
    const move = (dr: number, dc: number) => {
      e.preventDefault();
      setSel({ r: Math.max(0, Math.min(rows.length - 1, r + dr)), c: Math.max(0, Math.min(columns.length - 1, c + dc)) });
    };
    if (e.key === 'ArrowDown') return move(1, 0);
    if (e.key === 'ArrowUp') return move(-1, 0);
    if (e.key === 'ArrowRight') return move(0, 1);
    if (e.key === 'ArrowLeft') return move(0, -1);
    if (e.key === 'Tab') return move(0, e.shiftKey ? -1 : 1);
    if (e.key === 'Home') return move(0, -c);
    if (e.key === 'End') return move(0, columns.length - 1 - c);
    if (e.key === 'PageDown') return move(12, 0);
    if (e.key === 'PageUp') return move(-12, 0);
    if (!col || !row) return;
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      return startEdit(r, c);
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && editable(col)) {
      e.preventDefault();
      if (row.data[col.id]) onEdit([{ rowId: row.id, colId: col.id, value: '' }]);
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && editable(col)) {
      e.preventDefault();
      startEdit(r, c, isPicker(col) ? undefined : e.key);
    }
  }

  function onCopy(e: React.ClipboardEvent) {
    if (edit || !sel) return;
    const col = columns[sel.c];
    const row = rows[sel.r];
    if (!col || !row) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', row.data[col.id] ?? '');
  }

  function onPaste(e: React.ClipboardEvent) {
    if (edit || !sel) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const block = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    const edits: { rowId: number; colId: string; value: string }[] = [];
    block.forEach((line, dr) =>
      line.forEach((value, dc) => {
        const row = rows[sel.r + dr];
        const col = columns[sel.c + dc];
        if (row && col && editable(col)) edits.push({ rowId: row.id, colId: col.id, value });
      }),
    );
    if (edits.length) onEdit(edits);
  }

  function tickRow(i: number, e: React.MouseEvent) {
    const id = rows[i]!.id;
    const n = new Set(selectedRows);
    if (e.shiftKey && lastTick.current !== null) {
      const [a, b] = [Math.min(lastTick.current, i), Math.max(lastTick.current, i)];
      for (let k = a; k <= b; k++) n.add(rows[k]!.id);
    } else n.has(id) ? n.delete(id) : n.add(id);
    lastTick.current = i;
    onSelectRows(n);
  }

  const total = useMemo(() => 52 + columns.reduce((a, c) => a + width(c), 0), [columns, widths]);

  return (
    <div
      ref={wrap}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onCopy={onCopy}
      onPaste={onPaste}
      className="relative max-h-[calc(100dvh-280px)] min-h-[320px] overflow-auto rounded-b-2xl outline-none scrollbar-thin"
    >
      <table className="border-separate border-spacing-0 text-[13px]" style={{ width: total, tableLayout: 'fixed' }}>
        <colgroup>
          <col style={{ width: 52 }} />
          {columns.map((c) => (
            <col key={c.id} style={{ width: width(c) }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-30 h-10 border-r border-b border-line-strong bg-[#eef2ec]" />
            {columns.map((c) => (
              <th
                key={c.id}
                className="group sticky top-0 z-20 h-10 border-r border-b border-line-strong bg-[#eef2ec] p-0 text-left font-semibold text-ink"
              >
                <button
                  className="flex h-full w-full items-center gap-1.5 px-2.5 text-left hover:bg-black/[0.03]"
                  onClick={(e) => onColumnMenu(c, (e.currentTarget as HTMLElement).getBoundingClientRect())}
                  title={c.name}
                >
                  {c.type === 'readonly' && <Lock className="size-3 shrink-0 text-faint" />}
                  <span className="truncate">{c.name}</span>
                  {c.filter && <Filter className="size-3 shrink-0 text-brand" aria-label="Used as an Approvals filter" />}
                  {sort?.col === c.id && (sort.dir === 1 ? <ArrowUp className="size-3.5 text-brand" /> : <ArrowDown className="size-3.5 text-brand" />)}
                  <ChevronDown className="ml-auto size-3.5 shrink-0 text-faint opacity-0 group-hover:opacity-100" />
                </button>
                <Resizer onResize={(dx) => setWidth(c.id, width(c) + dx)} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => {
            const ticked = selectedRows.has(row.id);
            return (
              <tr key={row.id} style={{ height: ROW_H }}>
                <td
                  onClick={(e) => tickRow(r, e)}
                  className={cn(
                    'num sticky left-0 z-10 cursor-pointer border-r border-b border-line text-center text-[11.5px] font-semibold select-none',
                    ticked ? 'bg-brand text-white' : 'bg-[#f4f7f2] text-faint hover:bg-brand-soft hover:text-brand',
                  )}
                  title="Tick this row (Shift-click for a range)"
                >
                  {r + 1}
                </td>
                {columns.map((col, c) => {
                  const isSel = sel?.r === r && sel.c === c;
                  const isEdit = edit?.r === r && edit.c === c;
                  const v = row.data[col.id] ?? '';
                  return (
                    <td
                      key={col.id}
                      data-cell={`${r}:${c}`}
                      onMouseDown={() => !isEdit && (setSel({ r, c }), edit && setEdit(null))}
                      onDoubleClick={() => startEdit(r, c)}
                      className={cn(
                        'relative border-r border-b border-line px-2.5 whitespace-nowrap',
                        ticked ? 'bg-brand-soft/60' : 'bg-surface',
                        col.type === 'readonly' && 'text-muted',
                      )}
                    >
                      {isEdit ? (
                        <Editor col={col} value={edit!.value} onDone={commit} onCancel={() => (setEdit(null), wrap.current?.focus())} />
                      ) : (
                        <div className="truncate" title={v.length > 24 ? v : undefined}>
                          {col.type === 'status' ? <StatusBadge status={normStatus(v)} /> : v}
                        </div>
                      )}
                      {isSel && !isEdit && <span className="pointer-events-none absolute inset-0 z-[5] ring-2 ring-brand ring-inset" />}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Resizer({ onResize }: { onResize: (dx: number) => void }) {
  return (
    <span
      className="absolute top-0 right-[-3px] z-10 h-full w-1.5 cursor-col-resize hover:bg-brand/40"
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        let x = e.clientX;
        const mm = (m: MouseEvent) => {
          onResize(m.clientX - x);
          x = m.clientX;
        };
        const up = () => {
          window.removeEventListener('mousemove', mm);
          window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', mm);
        window.addEventListener('mouseup', up);
      }}
    />
  );
}

function Editor({
  col,
  value,
  onDone,
  onCancel,
}: {
  col: Column;
  value: string;
  onDone: (v: string, move: 'down' | 'right' | 'left' | null) => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLTextAreaElement & HTMLSelectElement>(null);
  const done = useRef(false);
  const finish = (val: string, move: 'down' | 'right' | 'left' | null) => {
    if (done.current) return;
    done.current = true;
    onDone(val, move);
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    if (el instanceof HTMLTextAreaElement) el.setSelectionRange(el.value.length, el.value.length);
    else {
      try {
        (el as HTMLSelectElement).showPicker?.();
      } catch {
        /* some browsers only open pickers on a direct click */
      }
    }
  }, []);

  if (isPicker(col)) {
    const opts = optionsOf(col);
    return (
      <select
        ref={ref}
        value={col.type === 'status' ? normStatus(v) : v}
        onChange={(e) => finish(e.target.value, null)}
        onBlur={() => finish(v, null)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') (e.preventDefault(), (done.current = true), onCancel());
          if (e.key === 'Tab') (e.preventDefault(), finish(v, e.shiftKey ? 'left' : 'right'));
        }}
        className="absolute inset-0 z-10 h-full w-full rounded-none border-0 bg-surface px-2 text-[13px] outline-2 -outline-offset-2 outline-brand"
      >
        {col.type !== 'status' && <option value="">—</option>}
        {v && !opts.includes(v) && col.type !== 'status' && <option value={v}>{v}</option>}
        {opts.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }

  const long = v.length > 24 || v.includes('\n');
  return (
    <textarea
      ref={ref}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => finish(v, null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.altKey) (e.preventDefault(), finish(v, 'down'));
        else if (e.key === 'Tab') (e.preventDefault(), finish(v, e.shiftKey ? 'left' : 'right'));
        else if (e.key === 'Escape') (e.preventDefault(), (done.current = true), onCancel());
      }}
      rows={long ? 4 : 1}
      className={cn(
        'absolute top-0 left-0 z-20 w-full resize-none border-0 bg-surface px-2.5 py-[9px] text-[13px] leading-[18px] shadow-pop outline-2 -outline-offset-2 outline-brand',
        long ? 'min-h-[120px] min-w-[320px]' : 'h-full',
      )}
    />
  );
}
