// Types and small helpers shared by the Worker (src/worker) and the screens (src/web).

export const CONCLAVE_NAME = 'Pre-Vibrant: Bioventure Connect';

export type Role = 'superadmin' | 'admin';

export interface User {
  id: number;
  username: string;
  name: string;
  role: Role;
  active: boolean;
  mustChange: boolean;
  lastLogin: number | null;
}

/** text: free text · choice: one of options · status: registration decision · committee: one of the
 *  Committees tab's names · readonly: filled by the app (e.g. submission time). */
export type ColumnType = 'text' | 'choice' | 'status' | 'committee' | 'readonly';

export interface Column {
  id: string;
  name: string;
  type: ColumnType;
  options?: string[];
  /** Built-in column: cannot be deleted. */
  system?: boolean;
  /** A choice-type form question (multiple choice, checkboxes, dropdown, scale): offered as an Approvals filter. */
  filter?: boolean;
  /** The form question title this column was made from (kept when the column is renamed). */
  source?: string;
}

export type SheetKind = 'registrations' | 'committees' | 'members' | 'custom';

export interface SheetMeta {
  id: string;
  name: string;
  kind: SheetKind;
  rowCount: number;
  updatedAt: number;
}

export interface Row {
  id: number;
  data: Record<string, string>;
  updatedAt: number;
  updatedBy: string | null;
}

export interface SheetFull extends SheetMeta {
  columns: Column[];
  rows: Row[];
}

export const STATUSES = ['Pending', 'Approved', 'Declined'] as const;
export type Status = (typeof STATUSES)[number];

export function normStatus(v: string | undefined): Status {
  const s = (v ?? '').trim().toLowerCase();
  if (s.startsWith('approv') || s === 'yes' || s === 'accepted') return 'Approved';
  if (s.startsWith('declin') || s.startsWith('reject') || s === 'no') return 'Declined';
  return 'Pending';
}

/** Checkbox answers arrive as "A, B, C". */
export function splitAnswer(v: string | undefined): string[] {
  return (v ?? '')
    .split(/,\s+|\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Finds the form questions that hold the registrant's name, e-mail, phone and institution, by title. */
export function identityColumns(columns: Column[]) {
  const find = (re: RegExp, not?: RegExp) =>
    columns.find((c) => !c.id.startsWith('_') && re.test(c.name) && !(not && not.test(c.name)))?.id;
  return {
    name: find(/\bname\b/i, /institut|organi[sz]|college|company|university|father|guardian/i),
    email: find(/e-?mail/i),
    phone: find(/phone|mobile|contact|whats\s?app/i),
    org: find(/institut|organi[sz]ation|college|company|university|affiliation|employer/i),
  };
}

export interface Summary {
  total: number;
  byStatus: Record<Status, number>;
  today: number;
  perDay: { day: string; count: number }[];
  breakdowns: { column: string; name: string; values: { value: string; count: number }[] }[];
  recent: { id: number; name: string; org: string; status: Status; submitted: string }[];
  committees: { count: number; members: number; withoutLead: number };
  sync: SyncState;
}

export interface SyncState {
  formLinked: boolean;
  projectLinked: boolean;
  projectUrl: string | null;
  lastPull: number | null;
  lastPullError: string | null;
  lastPush: number | null;
  lastPushError: string | null;
  pending: boolean;
  bridge: 'mock' | 'set' | 'missing';
}
