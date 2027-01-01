import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ObjectId, type Db } from 'mongodb';
import {
  GenerationStage,
  type OutputValidationResultDto,
  type PreparedSceneManifestDto,
  type RegisterVideoArtifactInput,
  type RenderedVideoArtifactDto,
  type TimelineManifestDto,
  type VoicePresetId,
  type WorkerJobEventInput,
} from '@aivelo/shared';
import type { WorkerJob } from '../jobs/types.js';
import { buildCaptionCues } from '../pipeline/captions.js';
import { concatMp3ChunksToFile } from '../pipeline/ffmpeg-tools.js';
import { loadAndPrepareScenes } from '../pipeline/prepare-scenes.js';
import { reconcileTranscriptToScript } from '../pipeline/reconcile-transcript.js';
import { resolveRenderDimensions, type RenderOutputPreset, type VideoRenderer } from '../pipeline/render-video.js';
import { buildTimelineManifest } from '../pipeline/timeline.js';
import type { ValidateOutputOptions } from '../pipeline/validate-output.js';
import { WorkerDeepgramClient, WorkerDeepgramError } from '../providers/deepgram.js';
import {
  GeminiIllustrationProvider,
  enrichManifestWithIllustrations,
  type SceneIllustrationProvider,
} from '../providers/gemini-image.js';
import type { ArtifactUploader } from '../storage/artifact-uploader.js';

export interface JobProcessor {
  readonly jobType: string;
  process(job: WorkerJob): Promise<void>;
}

const GENERATION_JOBS_COLLECTION = 'generationJobs';

const ORDERED_STAGES: readonly GenerationStage[] = [
  GenerationStage.PREPARING_SCENES,
  GenerationStage.CREATING_NARRATION,
  GenerationStage.TIMING_CAPTIONS,
  GenerationStage.RENDERING_VIDEO,
  GenerationStage.VALIDATING_OUTPUT,
];

export interface VideoGenerationProcessorDeps {
  db?: Db;
  deepgramClient?: WorkerDeepgramClient;
  illustrationProvider?: SceneIllustrationProvider;
  videoRenderer?: VideoRenderer;
  artifactUploader?: ArtifactUploader;
  artifactsRootDir?: string;
  outputPreset?: RenderOutputPreset;
  strictDuration?: boolean;
  verifyDecode?: boolean;
  validateOutput?: (
    filePath: string,
    timeline: TimelineManifestDto,
    options?: ValidateOutputOptions,
  ) => Promise<OutputValidationResultDto>;
  loadManifest?: (params: {
    ownerId: string;
    projectId: string;
    storyboardVersionId: string;
  }) => Promise<PreparedSceneManifestDto>;
}

export class VideoGenerationProcessor implements JobProcessor {
  public readonly jobType = 'video_generation';

  constructor(private readonly deps: VideoGenerationProcessorDeps = {}) {}

  async process(job: WorkerJob): Promise<void> {
    const payload = job.payload as {
      storyboardVersionId?: string;
      voicePresetId?: VoicePresetId;
      language?: 'en' | 'hi' | 'te';
      claimId?: string;
      completedStages?: GenerationStage[];
      emitEvent?: (event: Omit<WorkerJobEventInput, 'claimId'>) => Promise<void>;
      registerVideoVersion?: (
        artifact: Omit<RegisterVideoArtifactInput, 'claimId'>,
      ) => Promise<void>;
      isCancelRequested?: () => Promise<boolean>;
      isLeaseLost?: () => boolean;
      signal?: AbortSignal;
    };

    const emit = payload.emitEvent;
    const registerVideoVersion = payload.registerVideoVersion;
    const isCancelRequested = payload.isCancelRequested;
    const isLeaseLost = payload.isLeaseLost;
    const abortSignal = payload.signal;
    const claimId = payload.claimId;
    const completedSet = new Set(payload.completedStages ?? []);

    if (!emit) {
      return;
    }

    let manifest: PreparedSceneManifestDto | null = null;
    let audioBuffer: Buffer | null = null;
    let timeline: TimelineManifestDto | null = null;
    let renderedArtifact: RenderedVideoArtifactDto | null = null;

    const db = this.deps.db;
    const deepgram = this.deps.deepgramClient ?? new WorkerDeepgramClient();
    const artifactsRoot =
      this.deps.artifactsRootDir ?? path.join(os.tmpdir(), 'aivelo-renders');

    const loadPersistedArtifacts = async (): Promise<{
      timeline?: TimelineManifestDto;
      render?: RenderedVideoArtifactDto;
    }> => {
      if (!db || !ObjectId.isValid(job.id)) return {};
      const doc = await db.collection(GENERATION_JOBS_COLLECTION).findOne(
        { _id: new ObjectId(job.id) },
        { projection: { 'stageArtifacts.timeline': 1, 'stageArtifacts.render': 1 } },
      );
      const artifacts = (doc?.stageArtifacts ?? {}) as {
        timeline?: TimelineManifestDto;
        render?: RenderedVideoArtifactDto;
      };
      return artifacts;
    };

    const jobArtifactDir = path.join(artifactsRoot, job.projectId, job.id);
    const persistedAudioPath = path.join(jobArtifactDir, 'narration.mp3');

    const loadPersistedAudio = async (): Promise<Buffer | null> => {
      try {
        const buf = await fs.readFile(persistedAudioPath);
        if (buf.byteLength > 0) return buf;
      } catch {
        // Fall through to walk retryOfJobId parent chain (up to 5 hops).
      }
      if (db && ObjectId.isValid(job.id)) {
        let cursorId: string | null = job.id;
        const visited = new Set<string>([job.id]);
        for (let hop = 0; hop < 5 && cursorId; hop += 1) {
          try {
            const doc: Record<string, unknown> | null = await db
              .collection(GENERATION_JOBS_COLLECTION)
              .findOne({ _id: new ObjectId(cursorId) }, { projection: { retryOfJobId: 1 } });
            const parentId: string | null = doc?.retryOfJobId ? String(doc.retryOfJobId) : null;
            if (!parentId || visited.has(parentId) || !ObjectId.isValid(parentId)) {
              break;
            }
            visited.add(parentId);
            cursorId = parentId;
            const parentAudioPath = path.join(artifactsRoot, job.projectId, parentId, 'narration.mp3');
            const parentBuf = await fs.readFile(parentAudioPath).catch(() => null);
            if (parentBuf && parentBuf.byteLength > 0) {
              return parentBuf;
            }
          } catch {
            break;
          }
        }
      }
      return null;
    };

    const savePersistedAudio = async (buf: Buffer): Promise<void> => {
      try {
        await fs.mkdir(jobArtifactDir, { recursive: true });
        await fs.writeFile(persistedAudioPath, buf);
      } catch (err) {
        console.warn('[worker] Could not persist narration audio for retry reuse:', err);
      }
    };

    const mergeAudioChunks = async (chunks: Buffer[]): Promise<Buffer> => {
      if (chunks.length <= 1) {
        return chunks[0] ?? Buffer.alloc(0);
      }
      const jobTempDir = path.join(jobArtifactDir, '_tmp_audio');
      const mergedPath = path.join(jobTempDir, 'narration.mp3');
      try {
        await concatMp3ChunksToFile(chunks, mergedPath, jobTempDir, (msg, err) => {
          console.warn(`[worker] ${msg}`, err);
        });
        const merged = await fs.readFile(mergedPath);
        return merged;
      } catch (err) {
        console.warn('[worker] Audio merge fell back to Buffer.concat:', err);
        return Buffer.concat(chunks);
      } finally {
        await fs.rm(jobTempDir, { recursive: true, force: true }).catch(() => undefined);
      }
    };

    const loadManifest = async (): Promise<PreparedSceneManifestDto | null> => {
      if (manifest) return manifest;
      if (this.deps.loadManifest && payload.storyboardVersionId) {
        manifest = await this.deps.loadManifest({
          ownerId: job.ownerId,
          projectId: job.projectId,
          storyboardVersionId: payload.storyboardVersionId,
        });
        return manifest;
      }
      if (db && payload.storyboardVersionId) {
        manifest = await loadAndPrepareScenes(db, {
          ownerId: job.ownerId,
          projectId: job.projectId,
          storyboardVersionId: payload.storyboardVersionId,
        });
        return manifest;
      }
      return null;
    };

    const persistJobMetadata = async (update: Record<string, unknown>) => {
      if (!db || !ObjectId.isValid(job.id) || isLeaseLost?.()) return;
      const filter: Record<string, unknown> = { _id: new ObjectId(job.id) };
      if (claimId) {
        filter.claimId = claimId;
      }
      await db
        .collection(GENERATION_JOBS_COLLECTION)
        .updateOne(filter, { $set: { ...update, updatedAt: new Date() } });
    };

    try {
      for (const stage of ORDERED_STAGES) {
        if (isLeaseLost?.()) {
          return;
        }
        if (isCancelRequested && (await isCancelRequested())) {
          await emit({
            eventId: `cancel_${crypto.randomBytes(8).toString('hex')}`,
            eventType: 'JOB_CANCELLED',
            stage,
          });
          return;
        }

        if (completedSet.has(stage)) {
          continue;
        }

        await emit({
          eventId: `start_${stage}_${crypto.randomBytes(6).toString('hex')}`,
          eventType: 'STAGE_STARTED',
          stage,
        });

        let safeMetadata: Record<string, string | number | boolean | null> | undefined;

        if (stage === GenerationStage.PREPARING_SCENES) {
          const prepared = await loadManifest();
          if (prepared) {
            await persistJobMetadata({
              'stageArtifacts.sceneManifest': prepared,
              'pipelineSummary.sceneCount': prepared.scenes.length,
              'pipelineSummary.sceneTitles': prepared.scenes.map((s) => s.title),
            });
            safeMetadata = { sceneCount: prepared.scenes.length };
          }
        } else if (stage === GenerationStage.CREATING_NARRATION) {
          const prepared = await loadManifest();
          if (prepared) {
            const audioChunks: Buffer[] = [];
            let voiceModelId = '';
            for (const scene of prepared.scenes) {
              if (isLeaseLost?.()) {
                return;
              }
              if (isCancelRequested && (await isCancelRequested())) {
                await emit({
                  eventId: `cancel_${crypto.randomBytes(8).toString('hex')}`,
                  eventType: 'JOB_CANCELLED',
                  stage,
                });
                return;
              }
              const tts = await deepgram.synthesizeSpeech({
                text: scene.pronunciationText,
                voicePresetId: prepared.voicePresetId,
              });
              audioChunks.push(tts.audioBuffer);
              voiceModelId = tts.voiceModelId;
            }
            audioBuffer = await mergeAudioChunks(audioChunks);
            await savePersistedAudio(audioBuffer);
            await persistJobMetadata({
              'stageArtifacts.narration': {
                voiceModelId,
                contentType: 'audio/mpeg',
                byteLength: audioBuffer.byteLength,
                sceneCount: prepared.scenes.length,
              },
            });
            safeMetadata = { audioBytes: audioBuffer.byteLength };
          }
        } else if (stage === GenerationStage.TIMING_CAPTIONS) {
          const prepared = await loadManifest();
          if (prepared) {
            if (!audioBuffer) {
              audioBuffer = await loadPersistedAudio();
            }
            if (!audioBuffer) {
              const audioChunks: Buffer[] = [];
              for (const scene of prepared.scenes) {
                if (isLeaseLost?.()) {
                  return;
                }
                if (isCancelRequested && (await isCancelRequested())) {
                  await emit({
                    eventId: `cancel_${crypto.randomBytes(8).toString('hex')}`,
                    eventType: 'JOB_CANCELLED',
                    stage,
                  });
                  return;
                }
                const tts = await deepgram.synthesizeSpeech({
                  text: scene.pronunciationText,
                  voicePresetId: prepared.voicePresetId,
                });
                audioChunks.push(tts.audioBuffer);
              }
              audioBuffer = await mergeAudioChunks(audioChunks);
              await savePersistedAudio(audioBuffer);
            }
            const stt = await deepgram.transcribeWithWordTimings(audioBuffer, {
              language: prepared.language,
            });
            const fullScript = prepared.scenes.map((s) => s.narrationText).join(' ');
            const { timedWords, mismatches } = reconcileTranscriptToScript(
              fullScript,
              stt.words,
            );
            const captions = buildCaptionCues(
              timedWords,
              prepared.scenes.map((s) => ({
                sceneNumber: s.sceneNumber,
                wordCount: s.wordCount,
              })),
            );
            timeline = buildTimelineManifest({
              manifest: prepared,
              timedWords,
              captions,
              mismatches,
              measuredDurationSeconds: stt.durationSeconds,
            });
            await persistJobMetadata({
              'stageArtifacts.timeline': timeline,
              'pipelineSummary.narrationDurationSeconds': timeline.durationSeconds,
              'pipelineSummary.captionCount': timeline.captions.length,
              'pipelineSummary.mismatchCount': timeline.mismatches.length,
              'pipelineSummary.withinTargetRange': timeline.withinTargetRange,
            });
            safeMetadata = {
              durationSeconds: timeline.durationSeconds,
              captionCount: timeline.captions.length,
              mismatchCount: timeline.mismatches.length,
            };
          }
        } else if (stage === GenerationStage.RENDERING_VIDEO) {
          if (this.deps.videoRenderer) {
            const prepared = await loadManifest();
            if (!timeline) {
              const persisted = await loadPersistedArtifacts();
              timeline = persisted.timeline ?? null;
            }
            if (!prepared) {
              throw new WorkerDeepgramError(
                'VALIDATION_ERROR',
                'Cannot render video because required scene manifest artifact is missing.',
                true,
              );
            }
            if (!timeline && !db) {
              throw new WorkerDeepgramError(
                'VALIDATION_ERROR',
                'Cannot render video because required scene manifest or timeline artifact is missing.',
                true,
              );
            }
            if (!audioBuffer) {
              audioBuffer = await loadPersistedAudio();
            }
            if (!audioBuffer) {
              const audioChunks: Buffer[] = [];
              for (const scene of prepared.scenes) {
                if (isLeaseLost?.()) return;
                if (isCancelRequested && (await isCancelRequested())) {
                  await emit({
                    eventId: `cancel_${crypto.randomBytes(8).toString('hex')}`,
                    eventType: 'JOB_CANCELLED',
                    stage,
                  });
                  return;
                }
                const tts = await deepgram.synthesizeSpeech({
                  text: scene.pronunciationText,
                  voicePresetId: prepared.voicePresetId,
                });
                audioChunks.push(tts.audioBuffer);
              }
              audioBuffer = await mergeAudioChunks(audioChunks);
              await savePersistedAudio(audioBuffer);
            }
            // Self-heal missing timeline on legacy retry jobs (only when STT is available via db/deepgram).
            if (!timeline && this.deps.deepgramClient === undefined && db) {
              if (isLeaseLost?.()) return;
              if (isCancelRequested && (await isCancelRequested())) {
                await emit({
                  eventId: `cancel_${crypto.randomBytes(8).toString('hex')}`,
                  eventType: 'JOB_CANCELLED',
                  stage,
                });
                return;
              }
              console.warn(`[worker] Timeline artifact missing on job ${job.id}; rebuilding via Deepgram STT.`);
              const stt = await deepgram.transcribeWithWordTimings(audioBuffer, {
                language: prepared.language,
              });
              const fullScript = prepared.scenes.map((s) => s.narrationText).join(' ');
              const { timedWords, mismatches } = reconcileTranscriptToScript(fullScript, stt.words);
              const captions = buildCaptionCues(
                timedWords,
                prepared.scenes.map((s) => ({
                  sceneNumber: s.sceneNumber,
                  wordCount: s.wordCount,
                })),
              );
              timeline = buildTimelineManifest({
                manifest: prepared,
                timedWords,
                captions,
                mismatches,
                measuredDurationSeconds: stt.durationSeconds,
              });
              await persistJobMetadata({
                'stageArtifacts.timeline': timeline,
                'pipelineSummary.narrationDurationSeconds': timeline.durationSeconds,
                'pipelineSummary.captionCount': timeline.captions.length,
                'pipelineSummary.mismatchCount': timeline.mismatches.length,
                'pipelineSummary.withinTargetRange': timeline.withinTargetRange,
              });
            }
            if (!timeline) {
              throw new WorkerDeepgramError(
                'VALIDATION_ERROR',
                'Cannot render video because required scene manifest or timeline artifact is missing.',
                true,
              );
            }
            if (isLeaseLost?.()) return;
            let renderActive = true;
            let lastReportedPct = -1;
            let lastReportedAt = 0;
            let lastHeartbeatAt = Date.now();
            let pendingProgressWrite: Promise<void> = Promise.resolve();
            const activeIllustrationProvider =
              this.deps.illustrationProvider ??
              (process.env.GEMINI_API_KEY?.trim()
                ? new GeminiIllustrationProvider(process.env.GEMINI_API_KEY.trim())
                : null);
            const renderManifest = await enrichManifestWithIllustrations(
              prepared,
              activeIllustrationProvider,
            );

            try {
              renderedArtifact = await this.deps.videoRenderer.render({
                projectId: job.projectId,
                jobId: job.id,
                manifest: renderManifest,
                timeline,
                audioBuffer,
                artifactsRootDir: artifactsRoot,
                signal: abortSignal,
                isCancelled: async () =>
                  Boolean(isLeaseLost?.()) ||
                  Boolean(isCancelRequested && (await isCancelRequested())),
                onProgress: (pct) => {
                  if (!renderActive) return;
                  const now = Date.now();
                  if (pct === 100 || pct - lastReportedPct >= 5 || now - lastReportedAt >= 5_000) {
                    const nextPct = Math.max(lastReportedPct, pct);
                    lastReportedPct = nextPct;
                    lastReportedAt = now;
                    pendingProgressWrite = pendingProgressWrite
                      .then(() => persistJobMetadata({ progressPercent: nextPct }))
                      .catch(() => undefined);
                  }
                  if (now - lastHeartbeatAt >= 10_000) {
                    lastHeartbeatAt = now;
                    void emit({
                      eventId: `hb_render_${crypto.randomBytes(6).toString('hex')}`,
                      eventType: 'HEARTBEAT',
                      stage: GenerationStage.RENDERING_VIDEO,
                    }).catch(() => undefined);
                  }
                },
              });
            } finally {
              renderActive = false;
              await pendingProgressWrite;
            }
            if (isLeaseLost?.()) return;
            if (isCancelRequested && (await isCancelRequested())) {
              await emit({
                eventId: `cancel_${crypto.randomBytes(8).toString('hex')}`,
                eventType: 'JOB_CANCELLED',
                stage,
              });
              return;
            }
            // Keep absolute local paths ONLY in server-side stageArtifacts.render;
            // never expose server filesystem paths in client-facing pipelineSummary.
            await persistJobMetadata({
              progressPercent: 100,
              'stageArtifacts.render': renderedArtifact,
              'pipelineSummary.outputByteLength': renderedArtifact.byteLength,
              'pipelineSummary.outputWidth': renderedArtifact.width,
              'pipelineSummary.outputHeight': renderedArtifact.height,
              'pipelineSummary.outputFps': renderedArtifact.fps,
              'pipelineSummary.outputChecksum': renderedArtifact.sha256Checksum,
            });
            safeMetadata = {
              outputBytes: renderedArtifact.byteLength,
              width: renderedArtifact.width,
              height: renderedArtifact.height,
              fps: renderedArtifact.fps,
            };
          }
        } else if (stage === GenerationStage.VALIDATING_OUTPUT) {
          if (this.deps.validateOutput) {
            const prepared = await loadManifest();
            if (!timeline || !renderedArtifact) {
              const persisted = await loadPersistedArtifacts();
              timeline = timeline ?? persisted.timeline ?? null;
              renderedArtifact = renderedArtifact ?? persisted.render ?? null;
            }
            if (!timeline || !renderedArtifact) {
              throw new WorkerDeepgramError(
                'VALIDATION_ERROR',
                'Cannot validate output because required timeline or rendered video artifact is missing.',
                true,
              );
            }
            const requireAudio = prepared ? prepared.scenes.length > 0 : true;
            const expectedDims = resolveRenderDimensions(this.deps.outputPreset ?? '1080p');
            const validation = await this.deps.validateOutput(
              renderedArtifact.outputPath,
              timeline,
              {
                thumbnailPath: renderedArtifact.thumbnailPath,
                expectedChecksum: renderedArtifact.sha256Checksum,
                expectedWidth: this.deps.outputPreset ? expectedDims.width : renderedArtifact.width,
                expectedHeight: this.deps.outputPreset
                  ? expectedDims.height
                  : renderedArtifact.height,
                requireAudio,
                strictDuration: this.deps.strictDuration ?? false,
                verifyDecode: this.deps.verifyDecode ?? false,
              },
            );
            await persistJobMetadata({
              'stageArtifacts.validation': validation,
              'pipelineSummary.outputValidated': validation.valid,
            });
            safeMetadata = {
              outputValidated: validation.valid,
              checksPassed: validation.checks.filter((c) => c.passed).length,
              checksTotal: validation.checks.length,
            };
            if (!validation.valid) {
              const failedChecks = validation.checks.filter((c) => !c.passed);
              const failedDetails = failedChecks
                .map((c) => `${c.name}: ${c.actual}`)
                .join('; ');
              throw new WorkerDeepgramError(
                'VALIDATION_ERROR',
                `Rendered video failed output validation (${failedDetails}).`,
                false,
              );
            }

            if (this.deps.artifactUploader && registerVideoVersion) {
              if (isLeaseLost?.()) return;
              if (isCancelRequested && (await isCancelRequested())) {
                await emit({
                  eventId: `cancel_${crypto.randomBytes(8).toString('hex')}`,
                  eventType: 'JOB_CANCELLED',
                  stage,
                });
                return;
              }
              const uploadedVideo = await this.deps.artifactUploader.uploadFile({
                ownerId: job.ownerId,
                projectId: job.projectId,
                jobId: job.id,
                filename: 'video.mp4',
                localFilePath: renderedArtifact.outputPath,
                contentType: 'video/mp4',
              });

              if (isLeaseLost?.()) return;
              if (isCancelRequested && (await isCancelRequested())) {
                await emit({
                  eventId: `cancel_${crypto.randomBytes(8).toString('hex')}`,
                  eventType: 'JOB_CANCELLED',
                  stage,
                });
                return;
              }

              let uploadedThumb = null;
              if (renderedArtifact.thumbnailPath) {
                uploadedThumb = await this.deps.artifactUploader.uploadFile({
                  ownerId: job.ownerId,
                  projectId: job.projectId,
                  jobId: job.id,
                  filename: 'thumbnail.png',
                  localFilePath: renderedArtifact.thumbnailPath,
                  contentType: 'image/png',
                });
              }

              let uploadedNarration = null;
              try {
                await fs.access(persistedAudioPath);
                uploadedNarration = await this.deps.artifactUploader.uploadFile({
                  ownerId: job.ownerId,
                  projectId: job.projectId,
                  jobId: job.id,
                  filename: 'narration.mp3',
                  localFilePath: persistedAudioPath,
                  contentType: 'audio/mpeg',
                });
              } catch {
                uploadedNarration = null;
              }

              if (isLeaseLost?.()) return;
              if (isCancelRequested && (await isCancelRequested())) {
                await emit({
                  eventId: `cancel_${crypto.randomBytes(8).toString('hex')}`,
                  eventType: 'JOB_CANCELLED',
                  stage,
                });
                return;
              }

              await registerVideoVersion({
                storageProvider: uploadedVideo.storageProvider,
                videoObjectKey: uploadedVideo.objectKey,
                videoByteLength: uploadedVideo.byteLength,
                videoSha256: uploadedVideo.sha256Checksum,
                videoContentType: 'video/mp4',
                thumbnailObjectKey: uploadedThumb?.objectKey ?? null,
                thumbnailByteLength: uploadedThumb?.byteLength ?? null,
                thumbnailSha256: uploadedThumb?.sha256Checksum ?? null,
                narrationObjectKey: uploadedNarration?.objectKey ?? null,
                narrationByteLength: uploadedNarration?.byteLength ?? null,
                durationSeconds: renderedArtifact.durationSeconds,
                width: renderedArtifact.width,
                height: renderedArtifact.height,
                fps: renderedArtifact.fps,
                videoCodec: renderedArtifact.videoCodec,
                audioCodec: renderedArtifact.audioCodec,
                captionCount: timeline.captions.length,
                outputValidated: validation.valid,
                title: prepared?.title || 'Aivelo Video',
              });

              // Clean up local job artifacts once uploaded durably to private S3.
              if (this.deps.artifactUploader.provider === 's3') {
                await fs.rm(jobArtifactDir, { recursive: true, force: true }).catch(() => undefined);
              }
            }
          }
        }

        await emit({
          eventId: `done_${stage}_${crypto.randomBytes(6).toString('hex')}`,
          eventType: 'STAGE_COMPLETED',
          stage,
          ...(safeMetadata ? { safeMetadata } : {}),
        });
      }

      if (isCancelRequested && (await isCancelRequested())) {
        await emit({
          eventId: `cancel_${crypto.randomBytes(8).toString('hex')}`,
          eventType: 'JOB_CANCELLED',
        });
        return;
      }

      await emit({
        eventId: `succeed_${crypto.randomBytes(8).toString('hex')}`,
        eventType: 'JOB_SUCCEEDED',
        stage: GenerationStage.VALIDATING_OUTPUT,
      });
    } catch (err) {
      if (isLeaseLost?.()) {
        return;
      }
      // If renderMedia aborted because the user requested cancellation, emit JOB_CANCELLED (not JOB_FAILED).
      const cancelled = isCancelRequested
        ? await isCancelRequested().catch(() => false)
        : false;
      if (cancelled) {
        await emit({
          eventId: `cancel_${crypto.randomBytes(8).toString('hex')}`,
          eventType: 'JOB_CANCELLED',
        }).catch(() => undefined);
        return;
      }
      const isDeepgram = err instanceof WorkerDeepgramError;
      await emit({
        eventId: `fail_${crypto.randomBytes(8).toString('hex')}`,
        eventType: 'JOB_FAILED',
        error: {
          code: isDeepgram ? err.code : 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : 'Generation stage failed.',
          retryable: isDeepgram ? err.retryable : true,
        },
      }).catch(() => undefined);
    }
  }
}

export function createProcessorRegistry(
  deps: VideoGenerationProcessorDeps = {},
): Map<string, JobProcessor> {
  const processors = new Map<string, JobProcessor>();
  const videoProcessor = new VideoGenerationProcessor(deps);
  processors.set(videoProcessor.jobType, videoProcessor);
  return processors;
}
