// App frame: pages on the left, a floating navigation rail in the right column
// (a dock along the bottom on phones).
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { ClipboardCheck, KeyRound, LayoutDashboard, LogOut, Settings, Sheet, UsersRound, type LucideIcon } from 'lucide-react';
import { CONCLAVE_NAME } from '@shared/types';
import { api, queryClient, useMe, useSummary } from './api';
import { cn, initials } from './ui';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
}

export function Layout() {
  const { data: me } = useMe();
  const { data: summary } = useSummary();
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  if (!me) return null;

  const items: NavItem[] = [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/approvals', label: 'Approvals', icon: ClipboardCheck, badge: summary?.byStatus.Pending },
    { to: '/sheets', label: 'Sheets', icon: Sheet },
    { to: '/committees', label: 'Committees', icon: UsersRound },
    ...(me.role === 'superadmin' ? [{ to: '/settings', label: 'Settings', icon: Settings }] : []),
  ];

  return (
    <div className="min-h-dvh">
      <main className="mx-auto w-full max-w-[1480px] px-4 pt-5 pb-28 sm:px-6 md:pr-[132px] md:pb-10 lg:pt-8">
        <Outlet />
      </main>

      {/* Right column rail */}
      <nav
        aria-label="Main"
        className="fixed top-3 right-3 bottom-3 z-40 hidden w-[100px] flex-col items-center rounded-[28px] bg-brand-deep py-4 text-white shadow-pop md:flex"
      >
        <BrandMark />
        <div className="mt-6 flex w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto px-2 scrollbar-thin">
          {items.map((it) => (
            <RailLink key={it.to} item={it} />
          ))}
        </div>
        <UserMenu name={me.name} role={me.role} />
      </nav>

      {/* Phone dock */}
      <nav
        aria-label="Main"
        className="fixed inset-x-3 bottom-3 z-40 flex items-center justify-around rounded-[22px] bg-brand-deep px-1.5 py-1.5 text-white shadow-pop md:hidden"
        style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
      >
        {items.map((it) => (
          <DockLink key={it.to} item={it} />
        ))}
        <UserMenu name={me.name} role={me.role} compact />
      </nav>
    </div>
  );
}

function BrandMark() {
  return (
    <div className="flex flex-col items-center" title={CONCLAVE_NAME}>
      <div className="flex size-12 items-center justify-center rounded-2xl bg-lime text-[15px] font-extrabold tracking-tight text-brand-deep">
        PV
      </div>
      <div className="mt-2 text-center text-[9.5px] leading-tight font-semibold tracking-[0.08em] text-white/55 uppercase">
        Bioventure
        <br />
        Connect
      </div>
    </div>
  );
}

function Badge({ n }: { n?: number }) {
  if (!n) return null;
  return (
    <span className="num absolute -top-1 -right-1.5 min-w-[18px] rounded-full bg-lime px-1 text-center text-[10.5px] leading-[18px] font-bold text-brand-deep ring-2 ring-brand-deep">
      {n > 99 ? '99+' : n}
    </span>
  );
}

function RailLink({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      className={({ isActive }) =>
        cn(
          'group relative flex w-full flex-col items-center gap-1 rounded-2xl py-2 text-[11px] font-semibold transition-colors',
          isActive ? 'text-white' : 'text-white/55 hover:text-white',
        )
      }
    >
      {({ isActive }) => (
        <>
          <span
            className={cn(
              'absolute top-1/2 -left-2 h-7 w-1 -translate-y-1/2 rounded-r-full bg-lime transition-opacity',
              isActive ? 'opacity-100' : 'opacity-0',
            )}
          />
          <span
            className={cn(
              'relative flex size-11 items-center justify-center rounded-2xl transition-colors',
              isActive ? 'bg-lime text-brand-deep' : 'group-hover:bg-white/10',
            )}
          >
            <Icon className="size-[21px]" strokeWidth={isActive ? 2.4 : 2} />
            <Badge n={item.badge} />
          </span>
          {item.label}
        </>
      )}
    </NavLink>
  );
}

function DockLink({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      aria-label={item.label}
      className={({ isActive }) =>
        cn(
          'relative flex flex-1 flex-col items-center gap-0.5 rounded-2xl py-1.5 text-[10px] font-semibold',
          isActive ? 'bg-lime text-brand-deep' : 'text-white/60',
        )
      }
    >
      <span className="relative">
        <Icon className="size-5" strokeWidth={2.2} />
        <Badge n={item.badge} />
      </span>
      {item.label}
    </NavLink>
  );
}

function UserMenu({ name, role, compact }: { name: string; role: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  async function signOut() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    queryClient.clear();
    queryClient.setQueryData(['me'], null);
    nav('/login');
  }

  return (
    <div ref={ref} className={cn('relative', compact ? 'flex flex-1 justify-center' : 'mt-3')}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Your account"
        className={cn(
          'flex items-center justify-center rounded-full bg-white/12 font-bold text-white ring-1 ring-white/20 transition hover:bg-white/20',
          compact ? 'size-9 text-xs' : 'size-11 text-sm',
        )}
      >
        {initials(name)}
      </button>
      {open && (
        <div
          className={cn(
            'animate-in absolute z-50 w-56 rounded-2xl border border-line bg-surface p-1.5 text-ink shadow-pop',
            compact ? 'right-0 bottom-12' : 'right-[calc(100%+14px)] bottom-0',
          )}
        >
          <div className="px-3 pt-2 pb-2.5">
            <div className="truncate font-bold">{name}</div>
            <div className="text-xs text-muted">{role === 'superadmin' ? 'Super admin' : 'Admin · Conclave authority'}</div>
          </div>
          <div className="h-px bg-line" />
          <button
            onClick={() => (setOpen(false), nav('/account'))}
            className="mt-1 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium hover:bg-sunken"
          >
            <KeyRound className="size-4 text-muted" /> Change password
          </button>
          <button
            onClick={signOut}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-declined hover:bg-declined-soft"
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
