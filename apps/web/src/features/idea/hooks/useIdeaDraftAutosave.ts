import type { IdeaDraftContent, IdeaDraftDto } from '@aivelo/shared';
import axios from 'axios';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearLocalIdeaDraft,
  readLocalIdeaDraft,
  writeLocalIdeaDraft,
  type LocalIdeaDraftBackup,
} from '@/features/idea/utils/localDraftStorage';
import { saveIdeaDraft } from '@/services/ideaDraft';

export type AutosaveStatus =
  | 'idle'
  | 'dirty'
  | 'saving'
  | 'saved'
  | 'offline'
  | 'error'
  | 'conflict';

export const AUTOSAVE_DEBOUNCE_MS = 1000;

const EMPTY_DRAFT: IdeaDraftContent = {
  topic: '',
  audienceContext: '',
  referenceNotes: '',
  voicePresetId: null,
};

interface UseIdeaDraftAutosaveOptions {
  userId: string;
  projectId: string;
  initialDraft: IdeaDraftDto | null;
  debounceMs?: number;
}

function isSameContent(a: IdeaDraftContent, b: IdeaDraftContent): boolean {
  return (
    a.topic === b.topic &&
    a.audienceContext === b.audienceContext &&
    a.referenceNotes === b.referenceNotes &&
    a.voicePresetId === b.voicePresetId
  );
}

function extractConflictDraft(error: unknown): IdeaDraftDto | null {
  if (!axios.isAxiosError(error) || error.response?.status !== 409) {
    return null;
  }
  const details = (
    error.response?.data as { error?: { details?: { latestDraft?: IdeaDraftDto } } } | undefined
  )?.error?.details;
  return details?.latestDraft ?? null;
}

export function useIdeaDraftAutosave({
  userId,
  projectId,
  initialDraft,
  debounceMs = AUTOSAVE_DEBOUNCE_MS,
}: UseIdeaDraftAutosaveOptions) {
  const [draft, setDraft] = useState<IdeaDraftContent>(EMPTY_DRAFT);
  const [revision, setRevision] = useState<number>(0);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflictDraft, setConflictDraft] = useState<IdeaDraftDto | null>(null);
  const [recoverableLocalDraft, setRecoverableLocalDraft] =
    useState<LocalIdeaDraftBackup | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);

  const activeKey = `${userId}:${projectId}`;
  const activeKeyRef = useRef(activeKey);
  const initializedKeyRef = useRef<string | null>(null);
  const hasUserEditedRef = useRef(false);
  const inFlightRef = useRef(false);
  const queuedSaveRef = useRef(false);

  const draftRef = useRef(draft);
  const revisionRef = useRef(revision);
  const statusRef = useRef(status);
  const timerRef = useRef<number | null>(null);

  draftRef.current = draft;
  revisionRef.current = revision;
  statusRef.current = status;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Reset all state cleanly whenever userId or projectId changes (Bug #2 fix).
  useEffect(() => {
    if (activeKeyRef.current !== activeKey) {
      clearTimer();
      activeKeyRef.current = activeKey;
      initializedKeyRef.current = null;
      hasUserEditedRef.current = false;
      inFlightRef.current = false;
      queuedSaveRef.current = false;
      draftRef.current = EMPTY_DRAFT;
      revisionRef.current = 0;
      statusRef.current = 'idle';

      setDraft(EMPTY_DRAFT);
      setRevision(0);
      setLastSavedAt(null);
      setStatus('idle');
      setErrorMessage(null);
      setConflictDraft(null);
      setRecoverableLocalDraft(null);
      setIsInitialized(false);
    }
  }, [activeKey, clearTimer]);

  // Hydrate state from server draft once per (userId, projectId).
  useEffect(() => {
    if (!initialDraft || initializedKeyRef.current === activeKey) {
      return;
    }

    initializedKeyRef.current = activeKey;
    hasUserEditedRef.current = false;

    const serverContent: IdeaDraftContent = {
      topic: initialDraft.topic,
      audienceContext: initialDraft.audienceContext,
      referenceNotes: initialDraft.referenceNotes,
      voicePresetId: initialDraft.voicePresetId,
    };

    draftRef.current = serverContent;
    revisionRef.current = initialDraft.revision;
    setDraft(serverContent);
    setRevision(initialDraft.revision);
    setLastSavedAt(initialDraft.updatedAt);
    setStatus(initialDraft.updatedAt ? 'saved' : 'idle');
    setErrorMessage(null);
    setConflictDraft(null);
    setIsInitialized(true);

    // Check if an unsaved local backup exists for this exact user + project.
    const backup = readLocalIdeaDraft(userId, projectId);
    if (backup && !isSameContent(backup, serverContent)) {
      setRecoverableLocalDraft(backup);
    } else if (backup) {
      clearLocalIdeaDraft(userId, projectId);
    }
  }, [initialDraft, activeKey, userId, projectId]);

  const performSave = useCallback(
    async (expectedRevisionOverride?: number): Promise<boolean> => {
      clearTimer();

      const requestKey = `${userId}:${projectId}`;

      // Serialize in-flight requests so two PUTs with the same revision never race (Bug #1 fix).
      if (inFlightRef.current && expectedRevisionOverride === undefined) {
        queuedSaveRef.current = true;
        return false;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        writeLocalIdeaDraft(userId, projectId, {
          ...draftRef.current,
          baseRevision: revisionRef.current,
          savedAt: new Date().toISOString(),
        });
        setStatus('offline');
        statusRef.current = 'offline';
        setErrorMessage('You are offline. Changes are saved locally on this device.');
        return false;
      }

      const sentSnapshot: IdeaDraftContent = { ...draftRef.current };
      const targetRevision = expectedRevisionOverride ?? revisionRef.current;

      inFlightRef.current = true;
      queuedSaveRef.current = false;
      setStatus('saving');
      statusRef.current = 'saving';
      setErrorMessage(null);

      try {
        const saved = await saveIdeaDraft(projectId, {
          ...sentSnapshot,
          expectedRevision: targetRevision,
        });

        // Ignore late responses from a previous project/user (Bug #2 fix).
        if (activeKeyRef.current !== requestKey) {
          return false;
        }

        inFlightRef.current = false;
        setRevision(saved.revision);
        revisionRef.current = saved.revision;
        setLastSavedAt(saved.updatedAt);
        setConflictDraft(null);
        setRecoverableLocalDraft(null);

        // Bug #1A & #1B fix: only clear backup & mark 'saved' if user didn't edit while in flight!
        const editedDuringSave = !isSameContent(draftRef.current, sentSnapshot);
        if (editedDuringSave || queuedSaveRef.current) {
          queuedSaveRef.current = false;
          setStatus('dirty');
          statusRef.current = 'dirty';
          // Preserve latest unsaved local backup with the updated revision.
          writeLocalIdeaDraft(userId, projectId, {
            ...draftRef.current,
            baseRevision: saved.revision,
            savedAt: new Date().toISOString(),
          });
          // Schedule immediate follow-up save with the new revision.
          timerRef.current = window.setTimeout(() => {
            void performSave();
          }, 0);
          return true;
        }

        setStatus('saved');
        statusRef.current = 'saved';
        clearLocalIdeaDraft(userId, projectId);
        return true;
      } catch (error) {
        if (activeKeyRef.current !== requestKey) {
          return false;
        }

        inFlightRef.current = false;
        queuedSaveRef.current = false;

        const latest = extractConflictDraft(error);
        if (latest) {
          setConflictDraft(latest);
          setStatus('conflict');
          statusRef.current = 'conflict';
          setErrorMessage(
            'Another tab or session saved a newer version of this draft. Choose which version to keep.',
          );
          return false;
        }

        // Preserve unsaved text locally so nothing is ever lost on server/network error.
        writeLocalIdeaDraft(userId, projectId, {
          ...draftRef.current,
          baseRevision: revisionRef.current,
          savedAt: new Date().toISOString(),
        });

        const apiMsg = axios.isAxiosError(error)
          ? (error.response?.data as { error?: { message?: string } } | undefined)?.error?.message
          : undefined;
        setStatus('error');
        statusRef.current = 'error';
        setErrorMessage(apiMsg || 'Could not save draft to the server. Saved locally for safety.');
        return false;
      }
    },
    [userId, projectId, clearTimer],
  );

  const scheduleSave = useCallback(() => {
    clearTimer();
    if (statusRef.current === 'conflict') {
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline');
      statusRef.current = 'offline';
      setErrorMessage('You are offline. Changes are saved locally on this device.');
      return;
    }
    setStatus('dirty');
    statusRef.current = 'dirty';
    if (inFlightRef.current) {
      queuedSaveRef.current = true;
      return;
    }
    timerRef.current = window.setTimeout(() => {
      void performSave();
    }, debounceMs);
  }, [debounceMs, performSave, clearTimer]);

  const updateDraft = useCallback(
    (patch: Partial<IdeaDraftContent>) => {
      hasUserEditedRef.current = true;
      const next = { ...draftRef.current, ...patch };
      draftRef.current = next;
      setDraft(next);
      writeLocalIdeaDraft(userId, projectId, {
        ...next,
        baseRevision: revisionRef.current,
        savedAt: new Date().toISOString(),
      });
      scheduleSave();
    },
    [userId, projectId, scheduleSave],
  );

  const flushNow = useCallback(async (): Promise<boolean> => {
    if (statusRef.current === 'conflict') {
      return false;
    }
    if (statusRef.current === 'saved' || statusRef.current === 'idle') {
      return true;
    }
    return performSave();
  }, [performSave]);

  const resolveUseServer = useCallback(() => {
    clearTimer();
    if (!conflictDraft) {
      return;
    }
    const serverContent: IdeaDraftContent = {
      topic: conflictDraft.topic,
      audienceContext: conflictDraft.audienceContext,
      referenceNotes: conflictDraft.referenceNotes,
      voicePresetId: conflictDraft.voicePresetId,
    };
    draftRef.current = serverContent;
    revisionRef.current = conflictDraft.revision;
    queuedSaveRef.current = false;
    setDraft(serverContent);
    setRevision(conflictDraft.revision);
    setLastSavedAt(conflictDraft.updatedAt);
    setConflictDraft(null);
    setRecoverableLocalDraft(null);
    setErrorMessage(null);
    setStatus('saved');
    statusRef.current = 'saved';
    clearLocalIdeaDraft(userId, projectId);
  }, [conflictDraft, userId, projectId, clearTimer]);

  const resolveKeepMine = useCallback(async (): Promise<boolean> => {
    if (!conflictDraft) {
      return false;
    }
    return performSave(conflictDraft.revision);
  }, [conflictDraft, performSave]);

  const restoreLocalBackup = useCallback(() => {
    if (!recoverableLocalDraft) {
      return;
    }
    hasUserEditedRef.current = true;
    const restored: IdeaDraftContent = {
      topic: recoverableLocalDraft.topic,
      audienceContext: recoverableLocalDraft.audienceContext,
      referenceNotes: recoverableLocalDraft.referenceNotes,
      voicePresetId: recoverableLocalDraft.voicePresetId,
    };
    draftRef.current = restored;
    setDraft(restored);
    setRecoverableLocalDraft(null);
    scheduleSave();
  }, [recoverableLocalDraft, scheduleSave]);

  const discardLocalBackup = useCallback(() => {
    clearLocalIdeaDraft(userId, projectId);
    setRecoverableLocalDraft(null);
  }, [userId, projectId]);

  // Retry automatically when browser reconnects from offline state.
  useEffect(() => {
    const handleOnline = () => {
      if (statusRef.current === 'offline' || statusRef.current === 'error') {
        void performSave();
      }
    };
    const handleOffline = () => {
      clearTimer();
      writeLocalIdeaDraft(userId, projectId, {
        ...draftRef.current,
        baseRevision: revisionRef.current,
        savedAt: new Date().toISOString(),
      });
      setStatus('offline');
      statusRef.current = 'offline';
      setErrorMessage('You are offline. Changes are saved locally on this device.');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearTimer();
    };
  }, [userId, projectId, performSave, clearTimer]);

  const isStaleLocalBackup = Boolean(
    recoverableLocalDraft && recoverableLocalDraft.baseRevision < revision,
  );

  return {
    draft,
    revision,
    lastSavedAt,
    status,
    errorMessage,
    conflictDraft,
    recoverableLocalDraft,
    isStaleLocalBackup,
    isInitialized,
    activeProjectId: initializedKeyRef.current === activeKey ? projectId : null,
    hasUserEdited: hasUserEditedRef.current,
    updateDraft,
    flushNow,
    resolveUseServer,
    resolveKeepMine,
    restoreLocalBackup,
    discardLocalBackup,
  };
}
