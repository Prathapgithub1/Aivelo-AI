import { Composition } from 'remotion';
import { VIDEO_SPECS, VisualPattern } from '@aivelo/shared';
import {
  ExplainerVideoComposition,
  type ExplainerVideoProps,
} from './compositions/ExplainerVideoComposition.js';
import {
  SmokeTestComposition,
  type SmokeTestProps,
} from './compositions/SmokeTestComposition.js';

export const RENDERER_CONFIG = {
  width: VIDEO_SPECS.WIDTH,
  height: VIDEO_SPECS.HEIGHT,
  fps: VIDEO_SPECS.FPS,
  defaultDurationInFrames: VIDEO_SPECS.FPS * 5,
} as const;

export const EXPLAINER_COMPOSITION_ID = 'AiveloExplainer';

const DEFAULT_EXPLAINER_PROPS: ExplainerVideoProps = {
  manifest: {
    storyboardVersionId: 'demo',
    storyboardVersion: 1,
    title: 'How Binary Search Works',
    language: 'en',
    voicePresetId: 'voice_indian_english_male',
    totalWords: 20,
    estimatedDurationSeconds: 12,
    scenes: [
      {
        sceneNumber: 1,
        title: 'Why Is Binary Search So Fast?',
        visualPattern: VisualPattern.TITLE_HOOK,
        narrationText: 'Every step cuts the remaining search space in half.',
        pronunciationText: 'Every step cuts the remaining search space in half.',
        visualDescription: 'Editorial opening hook.',
        animationCues: ['Headline springs in'],
        targetDurationSeconds: 6,
        wordCount: 9,
      },
      {
        sceneNumber: 2,
        title: 'Comparing O(log n) vs O(n)',
        visualPattern: VisualPattern.COMPARISON,
        narrationText: 'Linear scans check every item. Binary search jumps straight to the middle.',
        pronunciationText: 'Linear scans check every item. Binary search jumps straight to the middle.',
        visualDescription: 'Direct middle jump versus full scan.',
        animationCues: ['Cards slide in side by side'],
        targetDurationSeconds: 6,
        wordCount: 11,
      },
    ],
  },
  timeline: {
    durationSeconds: 12,
    withinTargetRange: false,
    wordCount: 20,
    mismatches: [],
    scenes: [
      {
        sceneNumber: 1,
        title: 'Why Is Binary Search So Fast?',
        visualPattern: VisualPattern.TITLE_HOOK,
        startSeconds: 0,
        endSeconds: 6,
        durationSeconds: 6,
        transition: 'fade',
        animationCues: [{ cue: 'Headline springs in', offsetSeconds: 0.2 }],
      },
      {
        sceneNumber: 2,
        title: 'Comparing O(log n) vs O(n)',
        visualPattern: VisualPattern.COMPARISON,
        startSeconds: 6,
        endSeconds: 12,
        durationSeconds: 6,
        transition: 'slide',
        animationCues: [{ cue: 'Cards slide in side by side', offsetSeconds: 0.2 }],
      },
    ],
    captions: [
      {
        index: 1,
        lines: ['Every step cuts the remaining', 'search space in half.'],
        text: 'Every step cuts the remaining\nsearch space in half.',
        startSeconds: 0.2,
        endSeconds: 5.5,
        sceneNumber: 1,
      },
      {
        index: 2,
        lines: ['Binary search jumps straight', 'to the middle.'],
        text: 'Binary search jumps straight\nto the middle.',
        startSeconds: 6.2,
        endSeconds: 11.4,
        sceneNumber: 2,
      },
    ],
  },
  audioSrc: null,
};

export function RemotionRoot() {
  return (
    <>
      <Composition
        id="AiveloSmokeTest"
        component={SmokeTestComposition}
        durationInFrames={RENDERER_CONFIG.defaultDurationInFrames}
        fps={RENDERER_CONFIG.fps}
        width={RENDERER_CONFIG.width}
        height={RENDERER_CONFIG.height}
        defaultProps={
          {
            title: 'Aivelo Renderer Ready',
            subtitle: '1080x1920 @ 30 FPS',
          } satisfies SmokeTestProps
        }
      />
      <Composition
        id={EXPLAINER_COMPOSITION_ID}
        component={ExplainerVideoComposition}
        durationInFrames={VIDEO_SPECS.FPS * 12}
        fps={RENDERER_CONFIG.fps}
        width={RENDERER_CONFIG.width}
        height={RENDERER_CONFIG.height}
        defaultProps={DEFAULT_EXPLAINER_PROPS}
        calculateMetadata={({ props }) => ({
          durationInFrames: Math.max(
            VIDEO_SPECS.FPS,
            Math.round((props.timeline?.durationSeconds || 12) * VIDEO_SPECS.FPS),
          ),
          fps: VIDEO_SPECS.FPS,
          width: VIDEO_SPECS.WIDTH,
          height: VIDEO_SPECS.HEIGHT,
        })}
      />
    </>
  );
}
