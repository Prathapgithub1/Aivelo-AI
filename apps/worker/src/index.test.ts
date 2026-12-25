import { describe, expect, it, vi } from 'vitest';
import { GenerationStage } from '@aivelo/shared';
import { VideoGenerationProcessor } from './processors/interfaces.js';

describe('@aivelo/worker VideoGenerationProcessor', () => {
  it('executes all 5 ordered stages and emits JOB_SUCCEEDED', async () => {
    const events: Array<{ eventType: string; stage?: GenerationStage }> = [];
    const processor = new VideoGenerationProcessor();

    await processor.process({
      id: 'job_1',
      type: 'video_generation',
      operationId: 'job_1',
      projectId: 'prj_1',
      ownerId: 'usr_1',
      attempt: 1,
      payload: {
        completedStages: [],
        isCancelRequested: async () => false,
        emitEvent: async (evt: { eventType: string; stage?: GenerationStage }) => {
          events.push(evt);
        },
      },
    });

    expect(events.filter((e) => e.eventType === 'STAGE_COMPLETED').map((e) => e.stage)).toEqual([
      GenerationStage.PREPARING_SCENES,
      GenerationStage.CREATING_NARRATION,
      GenerationStage.TIMING_CAPTIONS,
      GenerationStage.RENDERING_VIDEO,
      GenerationStage.VALIDATING_OUTPUT,
    ]);
    expect(events.at(-1)?.eventType).toBe('JOB_SUCCEEDED');
  });

  it('skips already-completed stages on retry and stops cooperatively when cancelled', async () => {
    const events: Array<{ eventType: string; stage?: GenerationStage }> = [];
    const processor = new VideoGenerationProcessor();
    const isCancelRequested = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    await processor.process({
      id: 'job_2',
      type: 'video_generation',
      operationId: 'job_2',
      projectId: 'prj_1',
      ownerId: 'usr_1',
      attempt: 1,
      payload: {
        completedStages: [GenerationStage.PREPARING_SCENES],
        isCancelRequested,
        emitEvent: async (evt: { eventType: string; stage?: GenerationStage }) => {
          events.push(evt);
        },
      },
    });

    // Skipped PREPARING_SCENES, started/completed CREATING_NARRATION, then saw cancel!
    expect(events.some((e) => e.stage === GenerationStage.PREPARING_SCENES)).toBe(false);
    expect(events.at(-1)?.eventType).toBe('JOB_CANCELLED');
  });

  it('halts ongoing stages immediately and fences metadata writes when lease is lost', async () => {
    const events: Array<{ eventType: string; stage?: GenerationStage }> = [];
    const processor = new VideoGenerationProcessor();
    let lost = false;

    await processor.process({
      id: 'job_lease_lost',
      type: 'video_generation',
      operationId: 'job_lease_lost',
      projectId: 'prj_1',
      ownerId: 'usr_1',
      attempt: 1,
      payload: {
        claimId: 'claim_abc',
        completedStages: [],
        isLeaseLost: () => lost,
        emitEvent: async (evt: { eventType: string; stage?: GenerationStage }) => {
          events.push(evt);
          if (evt.stage === GenerationStage.PREPARING_SCENES && evt.eventType === 'STAGE_COMPLETED') {
            lost = true;
          }
        },
      },
    });

    expect(events.some((e) => e.stage === GenerationStage.CREATING_NARRATION)).toBe(false);
    expect(events.some((e) => e.eventType === 'JOB_SUCCEEDED')).toBe(false);
  });
});
