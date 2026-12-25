import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateVideoPage } from './CreateVideoPage';

const mockCreateProject = vi.fn();
const mockSaveIdeaDraft = vi.fn();

vi.mock('@/services/projects', () => ({
  createProject: (input: unknown) => mockCreateProject(input),
}));

vi.mock('@/services/ideaDraft', () => ({
  saveIdeaDraft: (projectId: string, input: unknown) => mockSaveIdeaDraft(projectId, input),
}));

function renderCreateVideoPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/create']}>
        <Routes>
          <Route path="/create" element={<CreateVideoPage />} />
          <Route
            path="/projects/:projectId/notes"
            element={<div>Notes Screen Loaded</div>}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CreateVideoPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validates empty topic without calling API', async () => {
    renderCreateVideoPage();

    fireEvent.click(screen.getByRole('button', { name: /Continue to teaching notes/i }));

    expect(await screen.findByText(/Enter a video topic to get started/i)).toBeDefined();
    expect(mockCreateProject).not.toHaveBeenCalled();
    expect(mockSaveIdeaDraft).not.toHaveBeenCalled();
  });

  it('reuses created project on retry when saveIdeaDraft fails (no orphan project)', async () => {
    mockCreateProject.mockResolvedValue({
      id: 'prj_once',
      title: 'How DNS Works',
      status: 'DRAFT',
    });
    mockSaveIdeaDraft
      .mockRejectedValueOnce(new Error('Temporary save error'))
      .mockResolvedValueOnce({
        topic: 'How DNS Works',
        audienceContext: 'Students',
        referenceNotes: '',
        voicePresetId: null,
        revision: 1,
        updatedAt: '2026-12-25T10:00:00.000Z',
      });

    renderCreateVideoPage();

    fireEvent.change(screen.getByLabelText(/Video topic/i), {
      target: { value: 'How DNS Works' },
    });
    fireEvent.change(screen.getByLabelText(/Audience/i), {
      target: { value: 'Students' },
    });

    // First attempt: createProject succeeds, saveIdeaDraft fails
    fireEvent.click(screen.getByRole('button', { name: /Continue to teaching notes/i }));
    expect(await screen.findByText(/Could not create your video project/i)).toBeDefined();
    expect(mockCreateProject).toHaveBeenCalledTimes(1);
    expect(mockSaveIdeaDraft).toHaveBeenCalledTimes(1);

    // Second attempt: reuses prj_once instead of creating a duplicate orphan project!
    fireEvent.click(screen.getByRole('button', { name: /Continue to teaching notes/i }));
    expect(await screen.findByText('Notes Screen Loaded')).toBeDefined();
    expect(mockCreateProject).toHaveBeenCalledTimes(1);
    expect(mockSaveIdeaDraft).toHaveBeenCalledTimes(2);
    expect(mockSaveIdeaDraft).toHaveBeenLastCalledWith('prj_once', {
      topic: 'How DNS Works',
      audienceContext: 'Students',
      referenceNotes: '',
      voicePresetId: null,
      expectedRevision: 0,
    });
  });

  it('creates project, saves initial draft, and navigates to /projects/:projectId/notes', async () => {
    mockCreateProject.mockResolvedValue({
      id: 'prj_happy',
      title: 'How does the human brain store memories?',
      status: 'DRAFT',
    });
    mockSaveIdeaDraft.mockResolvedValue({
      topic: 'How does the human brain store memories?',
      audienceContext: 'Beginners',
      referenceNotes: '',
      voicePresetId: null,
      revision: 1,
      updatedAt: '2026-12-25T10:00:00.000Z',
    });

    renderCreateVideoPage();

    fireEvent.change(screen.getByLabelText(/Video topic/i), {
      target: { value: 'How does the human brain store memories?' },
    });
    fireEvent.change(screen.getByLabelText(/Audience/i), {
      target: { value: 'Beginners' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Continue to teaching notes/i }));

    await waitFor(() => {
      expect(screen.getByText('Notes Screen Loaded')).toBeDefined();
    });
    expect(mockCreateProject).toHaveBeenCalledWith({
      title: 'How does the human brain store memories?',
    });
    expect(mockSaveIdeaDraft).toHaveBeenCalledWith('prj_happy', {
      topic: 'How does the human brain store memories?',
      audienceContext: 'Beginners',
      referenceNotes: '',
      voicePresetId: null,
      expectedRevision: 0,
    });
  });
});
