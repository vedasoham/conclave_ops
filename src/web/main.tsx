import '@fontsource-variable/plus-jakarta-sans';
import './index.css';
import { StrictMode, lazy, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient, useMe } from './api';
import { Layout } from './Layout';
import { Spinner, Toaster } from './ui';
import { LoginPage } from './pages/Login';
import { DashboardPage } from './pages/Dashboard';

const ApprovalsPage = lazy(() => import('./pages/Approvals'));
const SheetsPage = lazy(() => import('./pages/Sheets'));
const CommitteesPage = lazy(() => import('./pages/Committees'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const AccountPage = lazy(() => import('./pages/Account'));

function Loading() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <Spinner className="size-6" />
    </div>
  );
}

function RequireUser({ children }: { children: ReactNode }) {
  const { data: me, isPending } = useMe();
  const loc = useLocation();
  if (isPending) return <Loading />;
  if (!me) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (me.mustChange && loc.pathname !== '/account') return <Navigate to="/account" replace />;
  return <>{children}</>;
}

function RequireSuper({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  return me?.role === 'superadmin' ? <>{children}</> : <Navigate to="/" replace />;
}

const page = (el: ReactNode) => <Suspense fallback={<Loading />}>{el}</Suspense>;

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: (
      <RequireUser>
        <Layout />
      </RequireUser>
    ),
    children: [
      { path: '/', element: <DashboardPage /> },
      { path: '/approvals', element: page(<ApprovalsPage />) },
      { path: '/approvals/:rowId', element: page(<ApprovalsPage />) },
      { path: '/sheets', element: page(<SheetsPage />) },
      { path: '/sheets/:sheetId', element: page(<SheetsPage />) },
      { path: '/committees', element: page(<CommitteesPage />) },
      { path: '/settings', element: page(<RequireSuper><SettingsPage /></RequireSuper>) },
      { path: '/account', element: page(<AccountPage />) },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>
  </StrictMode>,
);
