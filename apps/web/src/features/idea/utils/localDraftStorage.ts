import type { IdeaDraftContent } from '@aivelo/shared';

const DRAFT_KEY_PREFIX = 'aivelo_idea_draft:';

export interface LocalIdeaDraftBackup extends IdeaDraftContent {
  baseRevision: number;
  savedAt: string;
}

function getStorageKey(userId: string, projectId: string): string {
  return `${DRAFT_KEY_PREFIX}${userId}:${projectId}`;
}

export function readLocalIdeaDraft(
  userId: string,
  projectId: string,
): LocalIdeaDraftBackup | null {
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId, projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalIdeaDraftBackup>;
    if (
      typeof parsed.topic !== 'string' ||
      typeof parsed.audienceContext !== 'string' ||
      typeof parsed.referenceNotes !== 'string' ||
      typeof parsed.baseRevision !== 'number' ||
      typeof parsed.savedAt !== 'string'
    ) {
      return null;
    }
    return {
      topic: parsed.topic,
      audienceContext: parsed.audienceContext,
      referenceNotes: parsed.referenceNotes,
      voicePresetId: parsed.voicePresetId ?? null,
      baseRevision: parsed.baseRevision,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function writeLocalIdeaDraft(
  userId: string,
  projectId: string,
  backup: LocalIdeaDraftBackup,
): void {
  try {
    window.localStorage.setItem(getStorageKey(userId, projectId), JSON.stringify(backup));
  } catch {
    // Ignore storage quota or restricted-mode errors.
  }
}

export function clearLocalIdeaDraft(userId: string, projectId: string): void {
  try {
    window.localStorage.removeItem(getStorageKey(userId, projectId));
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Clears all locally cached idea drafts on sign-out so another user
 * signing in on the same browser never sees private unsaved text.
 */
export function clearAllLocalIdeaDrafts(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(DRAFT_KEY_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors.
  }
}
