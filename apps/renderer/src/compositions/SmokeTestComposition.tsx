import { AbsoluteFill } from 'remotion';
import { CaptionLayer } from '../captions/CaptionLayer.js';
import { SceneContainer } from '../components/SceneContainer.js';
import { FadeTransition } from '../transitions/FadeTransition.js';

export type SmokeTestProps = {
  title: string;
  subtitle: string;
};

export function SmokeTestComposition({ title, subtitle }: SmokeTestProps) {
  return (
    <AbsoluteFill style={{ backgroundColor: '#F7F6F2', color: '#202033' }}>
      <FadeTransition>
        <SceneContainer>
          <div style={{ textAlign: 'center', padding: '0 64px' }}>
            <h1 style={{ fontSize: 64, fontWeight: 700, margin: 0 }}>{title}</h1>
            <p style={{ fontSize: 32, color: '#7167F5', marginTop: 24 }}>{subtitle}</p>
          </div>
        </SceneContainer>
      </FadeTransition>
      <CaptionLayer text="Editorial motion graphics foundation" />
    </AbsoluteFill>
  );
}
