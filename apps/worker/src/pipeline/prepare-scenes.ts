import { ObjectId, type Db } from 'mongodb';
import {
  StoryboardStatus,
  type PreparedSceneDto,
  type PreparedSceneManifestDto,
  type StoryboardSceneDto,
  type VoicePresetId,
} from '@aivelo/shared';
import { normalizeForTts } from './pronunciation.js';

const STORYBOARD_VERSIONS_COLLECTION = 'storyboardVersions';

export interface PrepareScenesInput {
  storyboardVersionId: string;
  storyboardVersion: number;
  title: string;
  language: 'en' | 'hi' | 'te';
  voicePresetId: VoicePresetId;
  scenes: StoryboardSceneDto[];
}

export function buildPreparedSceneManifest(
  input: PrepareScenesInput,
): PreparedSceneManifestDto {
  if (!input.scenes || input.scenes.length === 0) {
    throw new Error('Approved storyboard contains no scenes to prepare.');
  }

  const ordered = [...input.scenes].sort((a, b) => a.order - b.order);
  const preparedScenes: PreparedSceneDto[] = ordered.map((scene, idx) => {
    const narrationText = scene.narration.trim();
    if (!narrationText) {
      throw new Error(`Scene ${scene.order || idx + 1} has empty narration text.`);
    }

    const words = narrationText.split(/\s+/).filter(Boolean);
    return {
      sceneNumber: scene.order || idx + 1,
      title: scene.heading.trim() || `Scene ${idx + 1}`,
      visualPattern: scene.visual.pattern,
      ...(scene.visual.parameters && Object.keys(scene.visual.parameters).length > 0
        ? { visualParameters: scene.visual.parameters }
        : {}),
      narrationText,
      pronunciationText: normalizeForTts(narrationText, input.language),
      visualDescription: scene.visual.description.trim(),
      animationCues: (scene.animationCues ?? []).map((cue) => cue.trim()).filter(Boolean),
      targetDurationSeconds: Math.max(3, Number(scene.estimatedDurationSeconds) || 8),
      wordCount: words.length,
    };
  });

  const totalWords = preparedScenes.reduce((sum, scene) => sum + scene.wordCount, 0);
  const estimatedDurationSeconds = preparedScenes.reduce(
    (sum, scene) => sum + scene.targetDurationSeconds,
    0,
  );

  return {
    storyboardVersionId: input.storyboardVersionId,
    storyboardVersion: input.storyboardVersion,
    title: input.title.trim(),
    language: input.language,
    voicePresetId: input.voicePresetId,
    scenes: preparedScenes,
    totalWords,
    estimatedDurationSeconds,
  };
}

export async function loadAndPrepareScenes(
  db: Db,
  params: { ownerId: string; projectId: string; storyboardVersionId: string },
): Promise<PreparedSceneManifestDto> {
  if (
    !ObjectId.isValid(params.ownerId) ||
    !ObjectId.isValid(params.projectId) ||
    !ObjectId.isValid(params.storyboardVersionId)
  ) {
    throw new Error('Invalid storyboard or project identifier.');
  }

  const doc = await db.collection(STORYBOARD_VERSIONS_COLLECTION).findOne({
    _id: new ObjectId(params.storyboardVersionId),
    ownerId: new ObjectId(params.ownerId),
    projectId: new ObjectId(params.projectId),
  });

  if (!doc) {
    throw new Error('Approved storyboard version could not be found.');
  }

  if (doc.status !== StoryboardStatus.APPROVED) {
    throw new Error('Only an approved storyboard version can be rendered.');
  }

  return buildPreparedSceneManifest({
    storyboardVersionId: params.storyboardVersionId,
    storyboardVersion: Number(doc.version ?? 1),
    title: String(doc.title ?? 'Untitled Video'),
    language: (doc.language as 'en' | 'hi' | 'te') ?? 'en',
    voicePresetId: doc.voicePresetId as VoicePresetId,
    scenes: (doc.scenes as StoryboardSceneDto[]) ?? [],
  });
}
