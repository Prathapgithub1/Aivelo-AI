import type { PreparedSceneManifestDto, TimelineManifestDto } from '@aivelo/shared';
import { AbsoluteFill, Audio, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import { CaptionLayer } from '../captions/CaptionLayer.js';
import { SceneContainer } from '../components/SceneContainer.js';
import { SceneVisual } from '../patterns/SceneVisual.js';
import { EDITORIAL_THEME } from '../theme.js';
import { FadeTransition } from '../transitions/FadeTransition.js';

export type ExplainerVideoProps = {
  manifest: PreparedSceneManifestDto;
  timeline: TimelineManifestDto;
  audioSrc?: string | null;
};

export function ExplainerVideoComposition({
  manifest,
  timeline,
  audioSrc,
}: ExplainerVideoProps) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const currentSeconds = frame / fps;
  const totalProgress = Math.min(1, Math.max(0, frame / Math.max(1, durationInFrames - 1)));
  const activeSceneIndex = Math.max(
    0,
    timeline.scenes.findIndex(
      (scene) => currentSeconds >= scene.startSeconds && currentSeconds < scene.endSeconds,
    ),
  );
  const lastScene = timeline.scenes[timeline.scenes.length - 1];
  const displaySceneNum =
    timeline.scenes.length === 0
      ? 0
      : lastScene && currentSeconds >= lastScene.startSeconds
        ? timeline.scenes.length
        : activeSceneIndex + 1;

  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(180deg, ${EDITORIAL_THEME.colors.canvas} 0%, #F4F2FA 60%, ${EDITORIAL_THEME.colors.canvasDeep} 100%)`,
        fontFamily: EDITORIAL_THEME.fonts.sans,
        color: EDITORIAL_THEME.colors.ink,
      }}
    >
      {/* Lightweight decorative accents (avoids expensive per-frame radial blur in software Chrome) */}
      <div
        style={{
          position: 'absolute',
          top: -160,
          right: -140,
          width: 440,
          height: 440,
          borderRadius: '50%',
          backgroundColor: 'rgba(113, 103, 245, 0.06)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          bottom: 120,
          left: -180,
          width: 420,
          height: 420,
          borderRadius: '50%',
          backgroundColor: 'rgba(113, 103, 245, 0.05)',
        }}
      />

      {/* Top progress bar & brand header */}
      <div
        style={{
          position: 'absolute',
          top: 56,
          left: EDITORIAL_THEME.spacing.safeHorizontal,
          right: EDITORIAL_THEME.spacing.safeHorizontal,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          zIndex: 10,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 24,
            fontWeight: 800,
            color: EDITORIAL_THEME.colors.accentDeep,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
          }}
        >
          <span>Aivelo Studio</span>
          <span style={{ color: EDITORIAL_THEME.colors.muted }}>
            {displaySceneNum} / {Math.max(1, timeline.scenes.length)}
          </span>
        </div>
        <div
          style={{
            width: '100%',
            height: 8,
            borderRadius: 999,
            backgroundColor: 'rgba(113, 103, 245, 0.16)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${totalProgress * 100}%`,
              height: '100%',
              borderRadius: 999,
              backgroundColor: EDITORIAL_THEME.colors.accent,
            }}
          />
        </div>
      </div>

      {/* Synced scene sequences */}
      {timeline.scenes.map((timelineScene, idx) => {
        const prepared =
          manifest.scenes.find((s) => s.sceneNumber === timelineScene.sceneNumber) ??
          manifest.scenes[idx];
        if (!prepared) return null;

        const fromFrame = Math.max(0, Math.round(timelineScene.startSeconds * fps));
        const endFrame = Math.max(fromFrame + 1, Math.round(timelineScene.endSeconds * fps));
        const sceneDurationFrames = Math.max(1, endFrame - fromFrame);

        return (
          <Sequence
            key={`${timelineScene.sceneNumber}-${idx}`}
            from={fromFrame}
            durationInFrames={sceneDurationFrames}
          >
            <FadeTransition type={timelineScene.transition} durationInFrames={12}>
              <SceneContainer>
                <SceneVisual
                  pattern={timelineScene.visualPattern}
                  heading={prepared.title}
                  description={prepared.visualDescription}
                  narration={prepared.narrationText}
                  animationCues={prepared.animationCues}
                  parameters={prepared.visualParameters}
                  durationInFrames={sceneDurationFrames}
                />
              </SceneContainer>
            </FadeTransition>
          </Sequence>
        );
      })}

      {/* Reserved bottom caption safe zone */}
      <CaptionLayer captions={timeline.captions} />

      {/* Synced narration audio */}
      {audioSrc ? <Audio src={audioSrc} /> : null}
    </AbsoluteFill>
  );
}
