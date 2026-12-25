import { act, fireEvent, render, screen } from '@testing-library/react';
import { AxiosError, type AxiosResponse } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OperationStatus,
  OperationType,
  type BrainstormResultDto,
  type OperationDto,
} from '@aivelo/shared';
import {
  BRAINSTORM_MAX_POLL_ATTEMPTS,
  BRAINSTORM_POLL_INTERVAL_MS,
  BrainstormPanel,
} from './BrainstormPanel';

const mockStartBrainstorm = vi.fn();
const mockGetOperation = vi.fn();

vi.mock('@/services/brainstorms', () => ({
  startBrainstorm: (projectId: string, input: unknown) => mockStartBrainstorm(projectId, input),
  getOperation: (operationId: string) => mockGetOperation(operationId),
}));

const SUGGESTIONS = [
  {
    title: 'Idea One',
    angle: 'Angle one',
    takeaway: 'Takeaway one',
  },
  {
    title: 'Idea Two',
    angle: 'Angle two',
    takeaway: 'Takeaway two',
  },
  {
    title: 'Idea Three',
    angle: 'Angle three',
    takeaway: 'Takeaway three',
  },
];

function makeOp(
  status: OperationStatus,
  overrides: Partial<OperationDto<BrainstormResultDto>> = {},
): OperationDto<BrainstormResultDto> {
  return {
    id: 'op_1',
    projectId: 'prj_1',
    type: OperationType.BRAINSTORM,
    status,
    result:
      status === OperationStatus.SUCCEEDED
        ? { suggestions: SUGGESTIONS, model: 'gemini-3.5-flash-lite', conversationId: 'conv_1' }
        : null,
    error:
      status === OperationStatus.FAILED
        ? { code: 'PROVIDER_UNAVAILABLE', message: 'High demand right now.', retryable: true }
        : null,
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
    completedAt:
      status === OperationStatus.SUCCEEDED || status === OperationStatus.FAILED
        ? '2026-12-25T10:00:02.000Z'
        : null,
    ...overrides,
  };
}

function makeAxiosStatusError(status: number): AxiosError {
  return new AxiosError(`HTTP ${status}`, 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    statusText: String(status),
    data: {},
    headers: {},
    config: {} as AxiosResponse['config'],
  } as AxiosResponse);
}

describe('BrainstormPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('validates empty interest without calling startBrainstorm', async () => {
    render(
      <BrainstormPanel
        projectId="prj_1"
        initialInterest="   "
        initialAudience=""
        onSelectSuggestion={vi.fn()}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Generate ideas/i }));
    });

    expect(screen.getByText(/Enter a topic or area of interest/i)).toBeDefined();
    expect(mockStartBrainstorm).not.toHaveBeenCalled();
  });

  it('polls QUEUED -> RUNNING -> SUCCEEDED across multiple ticks', async () => {
    mockStartBrainstorm.mockResolvedValueOnce(makeOp(OperationStatus.QUEUED));
    mockGetOperation
      .mockResolvedValueOnce(makeOp(OperationStatus.RUNNING))
      .mockResolvedValueOnce(makeOp(OperationStatus.SUCCEEDED));

    render(
      <BrainstormPanel
        projectId="prj_1"
        initialInterest="Memory"
        initialAudience="Beginners"
        onSelectSuggestion={vi.fn()}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Generate ideas/i }));
    });
    expect(screen.getByText(/Status: Queued/i)).toBeDefined();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(BRAINSTORM_POLL_INTERVAL_MS);
    });
    expect(screen.getByText(/Status: Thinking/i)).toBeDefined();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(BRAINSTORM_POLL_INTERVAL_MS);
    });
    expect(screen.getByText('Idea One')).toBeDefined();
    expect(screen.getByText('Idea Two')).toBeDefined();
    expect(mockGetOperation).toHaveBeenCalledTimes(2);
  });

  it('displays safe error message when polled operation transitions to FAILED', async () => {
    mockStartBrainstorm.mockResolvedValueOnce(makeOp(OperationStatus.QUEUED));
    mockGetOperation.mockResolvedValueOnce(makeOp(OperationStatus.FAILED));

    render(
      <BrainstormPanel
        projectId="prj_1"
        initialInterest="Black holes"
        initialAudience=""
        onSelectSuggestion={vi.fn()}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Generate ideas/i }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(BRAINSTORM_POLL_INTERVAL_MS);
    });

    expect(screen.getByText('High demand right now.')).toBeDefined();
  });

  it.each([401, 403, 404])('stops polling immediately on HTTP %i from getOperation', async (code) => {
    mockStartBrainstorm.mockResolvedValueOnce(makeOp(OperationStatus.QUEUED));
    mockGetOperation.mockRejectedValue(makeAxiosStatusError(code));

    render(
      <BrainstormPanel
        projectId="prj_1"
        initialInterest="Topic"
        initialAudience=""
        onSelectSuggestion={vi.fn()}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Generate ideas/i }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(BRAINSTORM_POLL_INTERVAL_MS);
    });
    expect(mockGetOperation).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toBeDefined();

    // Advance several more ticks — must NOT keep polling!
    await act(async () => {
      await vi.advanceTimersByTimeAsync(BRAINSTORM_POLL_INTERVAL_MS * 5);
    });
    expect(mockGetOperation).toHaveBeenCalledTimes(1);
  });

  it('shows MAX_POLL_ATTEMPTS warning without claiming failure', async () => {
    mockStartBrainstorm.mockResolvedValueOnce(makeOp(OperationStatus.QUEUED));
    mockGetOperation.mockResolvedValue(makeOp(OperationStatus.RUNNING));

    render(
      <BrainstormPanel
        projectId="prj_1"
        initialInterest="Long running"
        initialAudience=""
        onSelectSuggestion={vi.fn()}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Generate ideas/i }));
    });

    for (let i = 0; i < BRAINSTORM_MAX_POLL_ATTEMPTS + 1; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(BRAINSTORM_POLL_INTERVAL_MS);
      });
    }

    expect(screen.getByText(/still running on the server/i)).toBeDefined();
    expect(mockGetOperation).toHaveBeenCalledTimes(BRAINSTORM_MAX_POLL_ATTEMPTS);
  });

  it('resets state and cancels polling when projectId changes', async () => {
    mockStartBrainstorm.mockResolvedValueOnce(makeOp(OperationStatus.QUEUED));
    mockGetOperation.mockResolvedValue(makeOp(OperationStatus.SUCCEEDED));

    const { rerender } = render(
      <BrainstormPanel
        projectId="prj_A"
        initialInterest="Topic A"
        initialAudience="Aud A"
        onSelectSuggestion={vi.fn()}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Generate ideas/i }));
    });

    rerender(
      <BrainstormPanel
        projectId="prj_B"
        initialInterest="Topic B"
        initialAudience="Aud B"
        onSelectSuggestion={vi.fn()}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(BRAINSTORM_POLL_INTERVAL_MS * 3);
    });

    expect((screen.getByLabelText(/What do you want to teach/i) as HTMLInputElement).value).toBe(
      'Topic B',
    );
    expect(screen.queryByText('Idea One')).toBeNull();
    expect(mockGetOperation).not.toHaveBeenCalled();
  });
});
