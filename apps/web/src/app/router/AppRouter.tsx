import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '@/app/layouts/AppLayout';
import { NotFoundPage } from '@/app/router/NotFoundPage';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { SignInPage } from '@/features/auth/pages/SignInPage';
import { FeaturePlaceholder } from '@/features/common/FeaturePlaceholder';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { ProjectsPage } from '@/features/projects/pages/ProjectsPage';
import { SettingsPage } from '@/features/settings/pages/SettingsPage';

export function AppRouter() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignInPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route
            path="/create"
            element={
              <FeaturePlaceholder
                title="Create Video — Idea"
                description="Topic brainstorming and script ideation workspace."
              />
            }
          />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route
            path="/projects/:projectId/notes"
            element={
              <FeaturePlaceholder
                title="Notes & Voice"
                description="Curated Indian English voice selection and narration notes."
              />
            }
          />
          <Route
            path="/projects/:projectId/storyboard"
            element={
              <FeaturePlaceholder
                title="Storyboard Editor"
                description="Review, edit, and approve your scene-by-scene storyboard."
              />
            }
          />
          <Route
            path="/projects/:projectId/generation"
            element={
              <FeaturePlaceholder
                title="Video Generation Progress"
                description="Track narration, transcription, timeline, and Remotion rendering stages."
              />
            }
          />
          <Route
            path="/projects/:projectId/preview"
            element={
              <FeaturePlaceholder
                title="Video Preview & Revision"
                description="Review generated 9:16 MP4 output and approve or request revisions."
              />
            }
          />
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
