import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { IdeaStepper } from './IdeaStepper';

describe('IdeaStepper workflow navigation', () => {
  it('disables Storyboard, Generate Video, and Publish on a brand-new draft without a storyboard', () => {
    render(
      <MemoryRouter>
        <IdeaStepper
          currentStep={1}
          projectId="prj_1"
          unlockedSteps={{ 1: true, 2: false, 3: false, 4: false }}
        />
      </MemoryRouter>,
    );

    const ideaLink = screen.getByRole('link', { name: /Idea/i });
    expect(ideaLink.getAttribute('href')).toBe('/projects/prj_1/notes');

    expect(screen.queryByRole('link', { name: /Storyboard/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /Generate Video/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /Publish/i })).toBeNull();
  });

  it('unlocks Storyboard navigation on Step 1 when a storyboard already exists', () => {
    render(
      <MemoryRouter>
        <IdeaStepper
          currentStep={1}
          projectId="prj_1"
          unlockedSteps={{ 1: true, 2: true, 3: false, 4: false }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /Idea/i }).getAttribute('href')).toBe(
      '/projects/prj_1/notes',
    );
    expect(screen.getByRole('link', { name: /Storyboard/i }).getAttribute('href')).toBe(
      '/projects/prj_1/storyboard',
    );
    expect(screen.queryByRole('link', { name: /Generate Video/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /Publish/i })).toBeNull();
  });

  it('allows navigating back to Idea from Step 2 (Storyboard) while keeping unfinished steps locked', () => {
    render(
      <MemoryRouter>
        <IdeaStepper
          currentStep={2}
          projectId="prj_1"
          unlockedSteps={{ 1: true, 2: true, 3: false, 4: false }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /Idea/i }).getAttribute('href')).toBe(
      '/projects/prj_1/notes',
    );
    expect(screen.getByRole('link', { name: /Storyboard/i }).getAttribute('href')).toBe(
      '/projects/prj_1/storyboard',
    );
    expect(screen.queryByRole('link', { name: /Generate Video/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /Publish/i })).toBeNull();
  });
});
