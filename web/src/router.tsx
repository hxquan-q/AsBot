import React, { Suspense } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';

// Layouts
import LoginLayout from '@/app/login/layout';
import RegisterLayout from '@/app/register/layout';
import ResetPasswordLayout from '@/app/reset-password/layout';

// Pages
import LoginPage from '@/app/login/page';
import RegisterPage from '@/app/register/page';
import ResetPasswordPage from '@/app/reset-password/page';
import SpaceCallbackPage from '@/app/auth/space/callback/page';
import ErrorPage from '@/components/ErrorPage';
import BackendUnavailablePage from '@/components/BackendUnavailablePage';
import RootLayout from '@/app/RootLayout';
import AcceptInvitationPage from '@/app/invitations/accept/page';
import WorkspaceSelectPage from '@/app/workspaces/select/page';
import { PageLoading } from '@/components/RouteLoading';

const HomeLayout = React.lazy(() => import('@/app/home/layout'));
const WizardPage = React.lazy(() => import('@/app/wizard/page'));
const HomePage = React.lazy(() => import('@/app/home/page'));
const MonitoringPage = React.lazy(() => import('@/app/home/monitoring/page'));
const SchedulesPage = React.lazy(() => import('@/app/home/schedules/page'));
const EmployeesPage = React.lazy(() => import('@/app/home/employees/page'));
const RolesPage = React.lazy(() => import('@/app/home/roles/page'));
const DigitalEmployeesPage = React.lazy(
  () => import('@/app/home/digital-employees/page'),
);
const BotsPage = React.lazy(() => import('@/app/home/bots/page'));
const AgentsPage = React.lazy(() => import('@/app/home/agents/page'));
const PipelinesPage = React.lazy(() => import('@/app/home/pipelines/page'));
const WorkflowsPage = React.lazy(() => import('@/app/home/workflows/page'));
const PluginsPage = React.lazy(() => import('@/app/home/plugins/page'));
const AddExtensionPage = React.lazy(
  () => import('@/app/home/add-extension/page'),
);
const UsePromptPage = React.lazy(() => import('@/app/home/use-prompt/page'));
const UseWorkflowPage = React.lazy(
  () => import('@/app/home/use-workflow/page'),
);
const MCPPage = React.lazy(() => import('@/app/home/mcp/page'));
const KnowledgePage = React.lazy(() => import('@/app/home/knowledge/page'));
const SkillsPage = React.lazy(() => import('@/app/home/skills/page'));
const PluginPagesPage = React.lazy(
  () => import('@/app/home/plugin-pages/page'),
);
const SettingsPage = React.lazy(() => import('@/app/home/settings/page'));
const EmbedChatPage = React.lazy(() => import('@/app/embed/chat/page'));
const EmbedAssistantPage = React.lazy(
  () => import('@/app/embed/assistant/page'),
);
const WorkbenchLayout = React.lazy(() => import('@/app/workbench/layout'));
const WorkbenchHomePage = React.lazy(() => import('@/app/workbench/page'));
const WorkbenchTaskPage = React.lazy(
  () => import('@/app/workbench/tasks/page'),
);
const WorkbenchBotsPage = React.lazy(() => import('@/app/workbench/bots/page'));
const WorkbenchBotPage = React.lazy(
  () => import('@/app/workbench/bots/detail/page'),
);
const WorkbenchSchedulesPage = React.lazy(
  () => import('@/app/workbench/schedules/page'),
);
const WorkbenchFilesPage = React.lazy(
  () => import('@/app/workbench/files/page'),
);

function lazyPage(page: React.ReactNode) {
  return <Suspense fallback={<PageLoading />}>{page}</Suspense>;
}

export const router = createBrowserRouter([
  {
    // Chat page a business system embeds in an iframe. Its users are signed in
    // by that system, so it sits outside the LangBot layout and login.
    path: '/embed/chat/:botUuid',
    element: (
      <Suspense fallback={<PageLoading />}>
        <EmbedChatPage />
      </Suspense>
    ),
    errorElement: <ErrorPage />,
  },
  {
    // Personal assistant settings the same business system embeds.
    path: '/embed/assistant/:botUuid',
    element: (
      <Suspense fallback={<PageLoading />}>
        <EmbedAssistantPage />
      </Suspense>
    ),
    errorElement: <ErrorPage />,
  },
  {
    // Employees sign in on the shared login page with their employee ID; the
    // old address keeps working.
    path: '/workbench/login',
    element: <Navigate to="/login" replace />,
  },
  {
    // Employee workbench, the home of every employee account.
    path: '/workbench',
    element: lazyPage(<WorkbenchLayout />),
    errorElement: <ErrorPage />,
    children: [
      { index: true, element: lazyPage(<WorkbenchHomePage />) },
      // Tasks live in the rail; a bare /tasks goes to a new one.
      { path: 'tasks', element: <Navigate to="/workbench" replace /> },
      { path: 'tasks/:taskUuid', element: lazyPage(<WorkbenchTaskPage />) },
      { path: 'bots', element: lazyPage(<WorkbenchBotsPage />) },
      { path: 'bots/:botUuid', element: lazyPage(<WorkbenchBotPage />) },
      { path: 'schedules', element: lazyPage(<WorkbenchSchedulesPage />) },
      { path: 'files', element: lazyPage(<WorkbenchFilesPage />) },
    ],
  },
  {
    element: <RootLayout />,
    errorElement: <ErrorPage />,
    children: [
      {
        path: '/',
        element: <Navigate to="/login" replace />,
      },
      {
        path: '/login',
        element: (
          <LoginLayout>
            <LoginPage />
          </LoginLayout>
        ),
      },
      {
        path: '/register',
        element: (
          <RegisterLayout>
            <RegisterPage />
          </RegisterLayout>
        ),
      },
      {
        path: '/reset-password',
        element: (
          <ResetPasswordLayout>
            <ResetPasswordPage />
          </ResetPasswordLayout>
        ),
      },
      {
        path: '/invitations/accept',
        element: <AcceptInvitationPage />,
      },
      {
        path: '/workspaces/select',
        element: <WorkspaceSelectPage />,
      },
      {
        path: '/wizard',
        element: (
          <Suspense fallback={<PageLoading />}>
            <WizardPage />
          </Suspense>
        ),
      },
      {
        path: '/backend-unavailable',
        element: <BackendUnavailablePage />,
      },
      {
        path: '/auth/space/callback',
        element: <SpaceCallbackPage />,
      },
      {
        path: '/home',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <HomePage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/monitoring',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <MonitoringPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/schedules',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <SchedulesPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/employees',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <EmployeesPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/roles',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <RolesPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/digital-employees',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <DigitalEmployeesPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/bots',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <BotsPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/agents',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <AgentsPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/use-workflow',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <UseWorkflowPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/use-prompt',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <UsePromptPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/pipelines',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <PipelinesPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/workflows',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <WorkflowsPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/extensions',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <PluginsPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/add-extension',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <AddExtensionPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/mcp',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <MCPPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/knowledge',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <KnowledgePage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/skills',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <SkillsPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        path: '/home/plugin-pages',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <PluginPagesPage />
            </HomeLayout>
          </Suspense>
        ),
      },
      {
        // Settings sections, each a page; without one, the first allowed.
        path: '/home/settings/:section?',
        element: (
          <Suspense fallback={<PageLoading />}>
            <HomeLayout>
              <SettingsPage />
            </HomeLayout>
          </Suspense>
        ),
      },
    ],
  },
]);
