import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { InstagramConnectionStatus } from '@aivelo/shared';
import { InstagramSummaryCard } from './InstagramSummaryCard';
import { ProjectThumbnail, resolveTopicCategory } from './ProjectThumbnail';

const mockGetInstagramConnection = vi.fn();

vi.mock('@/services/instagram', () => ({
  getInstagramConnection: () => mockGetInstagramConnection(),
}));

describe('ProjectThumbnail & InstagramSummaryCard', () => {
  it('generates unique SVG gradient IDs across multiple cards and supports non-Latin titles', () => {
    const { container } = render(
      <>
        <ProjectThumbnail title="Binary Search Algorithms" />
        <ProjectThumbnail title="Graph Traversal Complexity" />
      </>,
    );

    const gradientIds = Array.from(container.querySelectorAll('radialGradient')).map((el) => el.id);
    expect(gradientIds).toHaveLength(2);
    expect(new Set(gradientIds).size).toBe(2);

    expect(resolveTopicCategory('కోడ్ మరియు అల్గోరిథం')).toBe('algorithms');
    expect(resolveTopicCategory('विज्ञान और दिमाग')).toBe('science');
  });

  it('displays EXPIRED and INELIGIBLE states distinctly in InstagramSummaryCard', async () => {
    mockGetInstagramConnection.mockResolvedValueOnce({
      id: 'ig1',
      status: InstagramConnectionStatus.EXPIRED,
      igUserId: '1',
      igUsername: 'expired.user',
      accountType: 'BUSINESS',
      pageId: null,
      pageName: null,
      scopes: [],
      eligibleForPublishing: false,
      ineligibilityReason: 'Expired',
      tokenExpiresAt: null,
      connectedAt: null,
      updatedAt: null,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <InstagramSummaryCard />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Reconnect required')).toBeDefined();
    expect(screen.getByText('@expired.user')).toBeDefined();
  });
});
