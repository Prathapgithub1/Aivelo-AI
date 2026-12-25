import { act, renderHook } from '@testing-library/react';
import { AxiosError, type AxiosResponse } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IdeaDraftDto } from '@aivelo/shared';
import {
  readLocalIdeaDraft,
  writeLocalIdeaDraft,
} from '@/features/idea/utils/localDraftStorage';
import { useIdeaDraftAutosave } from './useIdeaDraftAutosave';

const mockSaveIdeaDraft = vi.fn();

vi.mock('@/services/ideaDraft', () => ({
  saveIdeaDraft: (projectId: string, input: unknown) => mockSaveIdeaDraft(projectId, input),
}));

const INITIAL_DRAFT: IdeaDraftDto = {
  topic: '',
  audienceContext: '',
  referenceNotes: '',
  voicePresetId: null,
  revision: 0,
  updatedAt: null,
};

function createConflictError(latestDraft: IdeaDraftDto): AxiosError {
  const response = {
    status: 409,
    statusText: 'Conflict',
    data: {
      error: {
        code: 'CONFLICT',
        message: 'A newer version of this draft exists.',
        details: { latestDraft },
      },
    },
    headers: {},
    config: {} as AxiosResponse['config'],
  } as AxiosResponse;
  return new AxiosError('Conflict', 'ERR_BAD_RESPONSE', undefined, undefined, response);
}

function createServerError(status = 500, message = 'Internal server error'): AxiosError {
  const response = {
    status,
    statusText: 'Error',
    data: {
      error: {
        code: 'INTERNAL_ERROR',
        message,
      },
    },
    headers: {},
    config: {} as AxiosResponse['config'],
  } as AxiosResponse;
  return new AxiosError('Server Error', 'ERR_BAD_RESPONSE', undefined, undefined, response);
}

describe('useIdeaDraftAutosave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    window.localStorage.clear();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('debounces saves by 1s, persists local backup immediately, and increments revision', async () => {
    mockSaveIdeaDraft.mockResolvedValue({
      topic: 'How DNS Works',
      audienceContext: 'Beginners',
      referenceNotes: '',
      voicePresetId: null,
      revision: 1,
      updatedAt: '2026-12-25T10:00:00.000Z',
    });

    const { result } = renderHook(() =>
      useIdeaDraftAutosave({
        userId: 'usr_1',
        projectId: 'prj_1',
        initialDraft: INITIAL_DRAFT,
        debounceMs: 1000,
      }),
    );

    act(() => {
      result.current.updateDraft({ topic: 'How DNS Works', audienceContext: 'Beginners' });
    });

    expect(result.current.status).toBe('dirty');
    expect(readLocalIdeaDraft('usr_1', 'prj_1')?.topic).toBe('How DNS Works');
    expect(mockSaveIdeaDraft).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });

    expect(mockSaveIdeaDraft).toHaveBeenCalledWith('prj_1', {
      topic: 'How DNS Works',
      audienceContext: 'Beginners',
      referenceNotes: '',
      voicePresetId: null,
      expectedRevision: 0,
    });
    expect(result.current.status).toBe('saved');
    expect(result.current.revision).toBe(1);
    expect(readLocalIdeaDraft('usr_1', 'prj_1')).toBeNull();
  });

  it('preserves local backup, stays dirty, and queues follow-up PUT when typing during in-flight save (Bugs #1A & #1B)', async () => {
    let resolveFirst!: (val: IdeaDraftDto) => void;
    let resolveSecond!: (val: IdeaDraftDto) => void;

    mockSaveIdeaDraft
      .mockImplementationOnce(
        () =>
          new Promise<IdeaDraftDto>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<IdeaDraftDto>((resolve) => {
            resolveSecond = resolve;
          }),
      );

    const { result } = renderHook(() =>
      useIdeaDraftAutosave({
        userId: 'usr_1',
        projectId: 'prj_1',
        initialDraft: INITIAL_DRAFT,
        debounceMs: 1000,
      }),
    );

    act(() => {
      result.current.updateDraft({ topic: 'Hello' });
    });

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });
    expect(result.current.status).toBe('saving');
    expect(mockSaveIdeaDraft).toHaveBeenCalledTimes(1);

    // User types while Request 1 is still in flight!
    act(() => {
      result.current.updateDraft({ topic: 'Hello World' });
    });
    expect(readLocalIdeaDraft('usr_1', 'prj_1')?.topic).toBe('Hello World');
    // Must NOT fire a racing second PUT while Request 1 is still in flight.
    expect(mockSaveIdeaDraft).toHaveBeenCalledTimes(1);

    // Resolve Request 1 ("Hello")
    await act(async () => {
      resolveFirst({
        topic: 'Hello',
        audienceContext: '',
        referenceNotes: '',
        voicePresetId: null,
        revision: 1,
        updatedAt: '2026-12-25T10:00:01.000Z',
      });
      await Promise.resolve();
    });

    // Bug #1A & #1B: backup MUST still exist and status MUST NOT falsely say 'saved'!
    expect(readLocalIdeaDraft('usr_1', 'prj_1')?.topic).toBe('Hello World');
    expect(result.current.status).toBe('dirty');
    expect(result.current.revision).toBe(1);

    // Follow-up PUT fires cleanly with expectedRevision=1
    await act(async () => {
      vi.advanceTimersByTime(0);
      await Promise.resolve();
    });
    expect(mockSaveIdeaDraft).toHaveBeenCalledTimes(2);
    expect(mockSaveIdeaDraft).toHaveBeenLastCalledWith('prj_1', {
      topic: 'Hello World',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      expectedRevision: 1,
    });

    await act(async () => {
      resolveSecond({
        topic: 'Hello World',
        audienceContext: '',
        referenceNotes: '',
        voicePresetId: null,
        revision: 2,
        updatedAt: '2026-12-25T10:00:02.000Z',
      });
      await Promise.resolve();
    });

    expect(result.current.status).toBe('saved');
    expect(result.current.revision).toBe(2);
    expect(readLocalIdeaDraft('usr_1', 'prj_1')).toBeNull();
  });

  it('resets state cleanly when switching projectId A -> B and ignores stale response from A (Bug #2)', async () => {
    let resolveProjectA!: (val: IdeaDraftDto) => void;
    mockSaveIdeaDraft.mockImplementationOnce(
      () =>
        new Promise<IdeaDraftDto>((resolve) => {
          resolveProjectA = resolve;
        }),
    );

    const draftA: IdeaDraftDto = {
      topic: 'Project A Topic',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: 'voice_indian_english_male',
      revision: 2,
      updatedAt: '2026-12-25T09:00:00.000Z',
    };
    const draftB: IdeaDraftDto = {
      topic: 'Project B Topic',
      audienceContext: 'Kids',
      referenceNotes: 'Notes B',
      voicePresetId: 'voice_indian_english_female',
      revision: 5,
      updatedAt: '2026-12-25T09:30:00.000Z',
    };

    const { result, rerender } = renderHook(
      ({ projectId, initialDraft }: { projectId: string; initialDraft: IdeaDraftDto }) =>
        useIdeaDraftAutosave({ userId: 'usr_1', projectId, initialDraft }),
      { initialProps: { projectId: 'prj_A', initialDraft: draftA } },
    );

    expect(result.current.draft.topic).toBe('Project A Topic');
    expect(result.current.revision).toBe(2);

    act(() => {
      result.current.updateDraft({ topic: 'Project A Edited' });
    });
    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });
    expect(result.current.status).toBe('saving');

    // Switch to Project B while Project A's PUT is still in flight
    rerender({ projectId: 'prj_B', initialDraft: draftB });
    expect(result.current.draft.topic).toBe('Project B Topic');
    expect(result.current.revision).toBe(5);
    expect(result.current.status).toBe('saved');

    // Late response from Project A resolves — MUST NOT overwrite Project B!
    await act(async () => {
      resolveProjectA({
        ...draftA,
        topic: 'Project A Edited',
        revision: 3,
      });
      await Promise.resolve();
    });

    expect(result.current.draft.topic).toBe('Project B Topic');
    expect(result.current.revision).toBe(5);
  });

  it('preserves local backup on server 500 error, sets error status, and retries via flushNow()', async () => {
    mockSaveIdeaDraft
      .mockRejectedValueOnce(createServerError(500, 'Database unavailable'))
      .mockResolvedValueOnce({
        topic: 'Important notes',
        audienceContext: '',
        referenceNotes: '',
        voicePresetId: null,
        revision: 1,
        updatedAt: '2026-12-25T10:10:00.000Z',
      });

    const { result } = renderHook(() =>
      useIdeaDraftAutosave({
        userId: 'usr_1',
        projectId: 'prj_1',
        initialDraft: INITIAL_DRAFT,
      }),
    );

    act(() => {
      result.current.updateDraft({ topic: 'Important notes' });
    });
    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });

    expect(result.current.status).toBe('error');
    expect(result.current.errorMessage).toContain('Database unavailable');
    expect(readLocalIdeaDraft('usr_1', 'prj_1')?.topic).toBe('Important notes');

    await act(async () => {
      const ok = await result.current.flushNow();
      expect(ok).toBe(true);
    });

    expect(result.current.status).toBe('saved');
    expect(readLocalIdeaDraft('usr_1', 'prj_1')).toBeNull();
  });

  it('detects recoverable local backup, flags stale baseRevision, and supports restore & discard', async () => {
    writeLocalIdeaDraft('usr_1', 'prj_1', {
      topic: 'Local Backup Topic',
      audienceContext: 'Students',
      referenceNotes: 'Recovered notes',
      voicePresetId: 'voice_indian_english_male',
      baseRevision: 1,
      savedAt: '2026-12-25T09:50:00.000Z',
    });

    const serverV3: IdeaDraftDto = {
      topic: 'Server v3 Topic',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      revision: 3,
      updatedAt: '2026-12-25T10:00:00.000Z',
    };

    const { result } = renderHook(() =>
      useIdeaDraftAutosave({
        userId: 'usr_1',
        projectId: 'prj_1',
        initialDraft: serverV3,
      }),
    );

    expect(result.current.recoverableLocalDraft?.topic).toBe('Local Backup Topic');
    expect(result.current.isStaleLocalBackup).toBe(true);

    // Restore backup applies local copy and schedules save
    act(() => {
      result.current.restoreLocalBackup();
    });
    expect(result.current.draft.topic).toBe('Local Backup Topic');
    expect(result.current.recoverableLocalDraft).toBeNull();
    expect(result.current.status).toBe('dirty');

    // Discard backup clears localStorage
    writeLocalIdeaDraft('usr_1', 'prj_2', {
      topic: 'Discard Me',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      baseRevision: 0,
      savedAt: '2026-12-25T09:50:00.000Z',
    });
    const hook2 = renderHook(() =>
      useIdeaDraftAutosave({
        userId: 'usr_1',
        projectId: 'prj_2',
        initialDraft: INITIAL_DRAFT,
      }),
    );
    expect(hook2.result.current.recoverableLocalDraft?.topic).toBe('Discard Me');
    act(() => {
      hook2.result.current.discardLocalBackup();
    });
    expect(hook2.result.current.recoverableLocalDraft).toBeNull();
    expect(readLocalIdeaDraft('usr_1', 'prj_2')).toBeNull();
  });

  it('handles flushNow() cleanly in saved, dirty, and conflict states', async () => {
    const { result } = renderHook(() =>
      useIdeaDraftAutosave({
        userId: 'usr_1',
        projectId: 'prj_1',
        initialDraft: {
          ...INITIAL_DRAFT,
          revision: 1,
          updatedAt: '2026-12-25T10:00:00.000Z',
        },
      }),
    );

    // Saved -> returns true immediately without hitting API
    await act(async () => {
      expect(await result.current.flushNow()).toBe(true);
    });
    expect(mockSaveIdeaDraft).not.toHaveBeenCalled();

    // Dirty -> saves immediately
    mockSaveIdeaDraft.mockResolvedValueOnce({
      topic: 'Flush me',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      revision: 2,
      updatedAt: '2026-12-25T10:01:00.000Z',
    });
    act(() => {
      result.current.updateDraft({ topic: 'Flush me' });
    });
    await act(async () => {
      expect(await result.current.flushNow()).toBe(true);
    });
    expect(mockSaveIdeaDraft).toHaveBeenCalledTimes(1);

    // Conflict -> returns false without issuing another save
    mockSaveIdeaDraft.mockRejectedValueOnce(
      createConflictError({
        topic: 'Other tab',
        audienceContext: '',
        referenceNotes: '',
        voicePresetId: null,
        revision: 3,
        updatedAt: '2026-12-25T10:02:00.000Z',
      }),
    );
    act(() => {
      result.current.updateDraft({ topic: 'Conflicting' });
    });
    await act(async () => {
      expect(await result.current.flushNow()).toBe(false);
    });
    expect(result.current.status).toBe('conflict');
    await act(async () => {
      expect(await result.current.flushNow()).toBe(false);
    });
    expect(mockSaveIdeaDraft).toHaveBeenCalledTimes(2);
  });

  it('retains draft locally while offline and saves automatically when back online', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    mockSaveIdeaDraft.mockResolvedValue({
      topic: 'Offline note',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      revision: 1,
      updatedAt: '2026-12-25T10:01:00.000Z',
    });

    const { result } = renderHook(() =>
      useIdeaDraftAutosave({
        userId: 'usr_1',
        projectId: 'prj_1',
        initialDraft: INITIAL_DRAFT,
      }),
    );

    act(() => {
      result.current.updateDraft({ topic: 'Offline note' });
    });

    expect(result.current.status).toBe('offline');
    expect(readLocalIdeaDraft('usr_1', 'prj_1')?.topic).toBe('Offline note');
    expect(mockSaveIdeaDraft).not.toHaveBeenCalled();

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
    });

    expect(mockSaveIdeaDraft).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('saved');
  });

  it('detects 409 CONFLICT and supports both Use Server and Overwrite With Mine recovery', async () => {
    const serverV1: IdeaDraftDto = {
      topic: 'Saved in Tab B',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      revision: 1,
      updatedAt: '2026-12-25T10:02:00.000Z',
    };

    mockSaveIdeaDraft.mockRejectedValueOnce(createConflictError(serverV1));

    const { result } = renderHook(() =>
      useIdeaDraftAutosave({
        userId: 'usr_1',
        projectId: 'prj_1',
        initialDraft: INITIAL_DRAFT,
      }),
    );

    act(() => {
      result.current.updateDraft({ topic: 'Typed in Tab A' });
    });

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });

    expect(result.current.status).toBe('conflict');
    expect(result.current.conflictDraft?.topic).toBe('Saved in Tab B');

    mockSaveIdeaDraft.mockResolvedValueOnce({
      topic: 'Typed in Tab A',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      revision: 2,
      updatedAt: '2026-12-25T10:03:00.000Z',
    });

    await act(async () => {
      await result.current.resolveKeepMine();
    });

    expect(mockSaveIdeaDraft).toHaveBeenLastCalledWith('prj_1', {
      topic: 'Typed in Tab A',
      audienceContext: '',
      referenceNotes: '',
      voicePresetId: null,
      expectedRevision: 1,
    });
    expect(result.current.status).toBe('saved');
    expect(result.current.revision).toBe(2);
    expect(result.current.conflictDraft).toBeNull();
  });

  it('loads server copy when resolveUseServer is selected after a conflict', async () => {
    const serverV3: IdeaDraftDto = {
      topic: 'Server Winner',
      audienceContext: 'Students',
      referenceNotes: '',
      voicePresetId: null,
      revision: 3,
      updatedAt: '2026-12-25T10:05:00.000Z',
    };
    mockSaveIdeaDraft.mockRejectedValueOnce(createConflictError(serverV3));

    const { result } = renderHook(() =>
      useIdeaDraftAutosave({
        userId: 'usr_1',
        projectId: 'prj_1',
        initialDraft: INITIAL_DRAFT,
      }),
    );

    act(() => {
      result.current.updateDraft({ topic: 'Stale Local' });
    });

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });
    expect(result.current.status).toBe('conflict');

    act(() => {
      result.current.resolveUseServer();
    });
    expect(result.current.status).toBe('saved');
    expect(result.current.draft.topic).toBe('Server Winner');
    expect(result.current.revision).toBe(3);
    expect(readLocalIdeaDraft('usr_1', 'prj_1')).toBeNull();
  });
});
