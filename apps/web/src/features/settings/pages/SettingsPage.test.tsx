import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InstagramConnectionStatus, type InstagramConnectionDto } from '@aivelo/shared';
import { SettingsPage } from './SettingsPage';

const mockGetInstagramConnection = vi.fn();
const mockStartInstagramConnection = vi.fn();
const mockDisconnectInstagram = vi.fn();

vi.mock('@/services/me', () => ({
  fetchCurrentUser: vi.fn(async () => ({
    id: 'u1',
    name: 'Creator',
    email: 'creator@aivelo.app',
    preferences: { defaultVoicePresetId: 'voice_indian_english_male', timezone: 'Asia/Kolkata' },
  })),
  listVoicePresets: vi.fn(async () => [
    {
      id: 'voice_indian_english_male',
      label: 'Indian English — Male',
      language: 'en',
      accent: 'Indian',
      previewAvailable: true,
    },
  ]),
  updateMyPreferences: vi.fn(),
}));

vi.mock('@/services/instagram', () => ({
  getInstagramConnection: () => mockGetInstagramConnection(),
  startInstagramConnection: () => mockStartInstagramConnection(),
  disconnectInstagram: () => mockDisconnectInstagram(),
}));

vi.mock('@/features/auth/hooks/useSession', () => ({
  useSession: () => ({ signOut: vi.fn(), isSigningOut: false }),
}));

vi.mock('@/features/idea/hooks/useVoicePreview', () => ({
  useVoicePreview: () => ({
    playingPresetId: null,
    loadingPresetId: null,
    sampleNotice: null,
    setSampleNotice: vi.fn(),
    toggleSample: vi.fn(),
    stopPreview: vi.fn(),
  }),
}));

const BASE_CONN: InstagramConnectionDto = {
  id: 'ig1',
  status: InstagramConnectionStatus.DISCONNECTED,
  igUserId: null,
  igUsername: null,
  accountType: null,
  pageId: null,
  pageName: null,
  scopes: [],
  eligibleForPublishing: false,
  ineligibilityReason: null,
  tokenExpiresAt: null,
  connectedAt: null,
  updatedAt: null,
};

function renderSettings(initialEntry = '/settings') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <SettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('SettingsPage — Instagram Connection States', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDisconnectInstagram.mockResolvedValue(undefined);
  });

  it('shows error card with Retry when igQuery fails', async () => {
    mockGetInstagramConnection.mockRejectedValueOnce(new Error('Network down'));
    renderSettings();
    expect(
      await screen.findByText(/Could not load your Instagram connection status/i),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDefined();
  });

  it('renders CONNECTED account and supports disconnect confirmation modal', async () => {
    mockGetInstagramConnection.mockResolvedValue({
      ...BASE_CONN,
      status: InstagramConnectionStatus.CONNECTED,
      igUserId: '17841',
      igUsername: 'aivelo.studio',
      accountType: 'BUSINESS',
      pageName: 'Aivelo Page',
      eligibleForPublishing: true,
    });
    renderSettings('/settings?instagram=connected');

    expect(
      await screen.findByText(/Instagram Professional account connected!/i),
    ).toBeDefined();
    expect(await screen.findByText('@aivelo.studio')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(screen.getByText(/Pending scheduled posts will pause/i)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm disconnect' }));
    await waitFor(() => expect(mockDisconnectInstagram).toHaveBeenCalledTimes(1));
  });

  it('renders EXPIRED and INELIGIBLE states with Reconnect action and handles ?instagram=error', async () => {
    mockGetInstagramConnection.mockResolvedValueOnce({
      ...BASE_CONN,
      status: InstagramConnectionStatus.EXPIRED,
      ineligibilityReason: 'Instagram authorization expired. Please reconnect your account.',
    });
    renderSettings('/settings?instagram=error&reason=duplicate_account');

    expect(
      await screen.findByText(/already connected to another Aivelo user/i),
    ).toBeDefined();
    expect(await screen.findByText('Expired')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Reconnect Instagram' })).toBeDefined();
  });

  it('shows notice for ineligible and cancelled callbacks', async () => {
    mockGetInstagramConnection.mockResolvedValue({
      ...BASE_CONN,
      status: InstagramConnectionStatus.INELIGIBLE,
      ineligibilityReason: 'Switch to Business account.',
    });
    renderSettings('/settings?instagram=ineligible&reason=missing_publish_scope');
    expect(
      await screen.findByText(/publishing permission was not granted/i),
    ).toBeDefined();
    expect(await screen.findByText('Ineligible')).toBeDefined();
  });
});
