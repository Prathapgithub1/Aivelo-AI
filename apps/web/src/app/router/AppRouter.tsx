import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '@/app/layouts/AppLayout';
import { NotFoundPage } from '@/app/router/NotFoundPage';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { SignInPage } from '@/features/auth/pages/SignInPage';
import { FeaturePlaceholder } from '@/features/common/FeaturePlaceholder';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { GenerationPage } from '@/features/generation/pages/GenerationPage';
import { CreateVideoPage } from '@/features/idea/pages/CreateVideoPage';
import { IdeaDraftPage } from '@/features/idea/pages/IdeaDraftPage';
import { PreviewPage } from '@/features/preview/pages/PreviewPage';
import { ProjectsPage } from '@/features/projects/pages/ProjectsPage';
import { SettingsPage } from '@/features/settings/pages/SettingsPage';
import { StoryboardPage } from '@/features/storyboard/pages/StoryboardPage';

export function AppRouter() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignInPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/create" element={<CreateVideoPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/:projectId/notes" element={<IdeaDraftPage />} />
          <Route path="/projects/:projectId/storyboard" element={<StoryboardPage />} />
          <Route path="/projects/:projectId/generation" element={<GenerationPage />} />
          <Route path="/projects/:projectId/preview" element={<PreviewPage />} />
          <Route
            path="/instagram"
            element={
              <FeaturePlaceholder
                title="Instagram Publishing"
                description="Direct Instagram publishing integration is planned for Phase 2."
                phase="Phase 2"
              />
            }
          />
          <Route
            path="/scheduled"
            element={
              <FeaturePlaceholder
                title="Scheduled Posts"
                description="Scheduled publishing calendar is planned for Phase 2."
                phase="Phase 2"
              />
            }
          />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
