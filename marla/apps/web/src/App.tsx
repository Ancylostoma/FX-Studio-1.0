import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes } from 'react-router';
import { useSession } from './lib/session.tsx';
import { RealtimeProvider } from './lib/realtime.tsx';
import { registerPush } from './lib/push.ts';
import { Layout } from './components/Layout.tsx';
import { ErrorState, Spinner } from './components/ui.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { HomePage } from './pages/HomePage.tsx';

const AssistantPage = lazy(() => import('./pages/AssistantPage.tsx'));
const ControlPage = lazy(() => import('./pages/ControlPage.tsx'));
const TasksPage = lazy(() => import('./pages/TasksPage.tsx'));
const FacebookPage = lazy(() => import('./pages/FacebookPage.tsx'));
const AcademicPage = lazy(() => import('./pages/AcademicPage.tsx'));
const ConnectorsPage = lazy(() => import('./pages/ConnectorsPage.tsx'));
const SchedulesPage = lazy(() => import('./pages/SchedulesPage.tsx'));
const DocumentsPage = lazy(() => import('./pages/DocumentsPage.tsx'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage.tsx'));
const ActivityPage = lazy(() => import('./pages/ActivityPage.tsx'));
const AiPage = lazy(() => import('./pages/AiPage.tsx'));
const AdsPage = lazy(() => import('./pages/AdsPage.tsx'));
const PublicationsPage = lazy(() => import('./pages/PublicationsPage.tsx'));
const ApprovalPage = lazy(() => import('./pages/ApprovalPage.tsx'));
const DayPage = lazy(() => import('./pages/DayPage.tsx'));
const MorePage = lazy(() => import('./pages/MorePage.tsx'));
const SettingsPage = lazy(() => import('./pages/SettingsPage.tsx'));

export function App() {
  const { user, loading, error, refresh } = useSession();

  useEffect(() => {
    if (user?.notifyPush) void registerPush();
  }, [user?.id, user?.notifyPush]);

  if (loading) return <Spinner />;
  if (!user) {
    return error ? (
      <div className="mx-auto max-w-md p-6">
        <ErrorState error={new Error(error)} onRetry={() => void refresh()} />
        <AuthPage />
      </div>
    ) : (
      <AuthPage />
    );
  }

  return (
    <RealtimeProvider enabled>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="assistant" element={<AssistantPage />} />
            <Route path="assistant/:conversationId" element={<AssistantPage />} />
            <Route path="control" element={<ControlPage />} />
            <Route path="control/:missionId" element={<ControlPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="facebook" element={<FacebookPage />} />
            <Route path="ads" element={<AdsPage />} />
            <Route path="publications" element={<PublicationsPage />} />
            <Route path="academic" element={<AcademicPage />} />
            <Route path="connectors" element={<ConnectorsPage />} />
            <Route path="schedules" element={<SchedulesPage />} />
            <Route path="documents" element={<DocumentsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="activity" element={<ActivityPage />} />
            <Route path="approvals/:id" element={<ApprovalPage />} />
            <Route path="ai" element={<AiPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="day" element={<DayPage />} />
            <Route path="more" element={<MorePage />} />
            <Route path="*" element={<HomePage />} />
          </Route>
        </Routes>
      </Suspense>
    </RealtimeProvider>
  );
}
