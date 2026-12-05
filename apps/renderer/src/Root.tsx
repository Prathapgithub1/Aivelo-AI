import { Composition } from 'remotion';
import { VIDEO_SPECS } from '@aivelo/shared';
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

export function RemotionRoot() {
  return (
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
  );
}
