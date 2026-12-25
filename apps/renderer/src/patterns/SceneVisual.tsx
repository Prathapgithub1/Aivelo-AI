import { VisualPattern, type VisualPatternType } from '@aivelo/shared';
import { ChartScene } from './chart/ChartScene.js';
import { ComparisonScene } from './comparison/ComparisonScene.js';
import { LabeledDiagramScene } from './labeled-diagram/LabeledDiagramScene.js';
import { ProcessFlowScene } from './process-flow/ProcessFlowScene.js';
import { StepSequenceScene } from './step-sequence/StepSequenceScene.js';
import { TakeawayScene } from './takeaway/TakeawayScene.js';
import { TimelineScene } from './timeline/TimelineScene.js';
import { TitleHookScene, type SceneVisualProps } from './title-hook/TitleHookScene.js';

export interface SceneVisualDispatchProps extends SceneVisualProps {
  pattern: VisualPattern | VisualPatternType;
}

export function SceneVisual({ pattern, ...props }: SceneVisualDispatchProps) {
  switch (pattern) {
    case VisualPattern.TITLE_HOOK:
      return <TitleHookScene {...props} />;
    case VisualPattern.LABELED_DIAGRAM:
      return <LabeledDiagramScene {...props} />;
    case VisualPattern.PROCESS_FLOW:
      return <ProcessFlowScene {...props} />;
    case VisualPattern.COMPARISON:
      return <ComparisonScene {...props} />;
    case VisualPattern.TIMELINE:
      return <TimelineScene {...props} />;
    case VisualPattern.CHART:
      return <ChartScene {...props} />;
    case VisualPattern.STEP_SEQUENCE:
      return <StepSequenceScene {...props} />;
    case VisualPattern.TAKEAWAY:
      return <TakeawayScene {...props} />;
    default:
      return <TitleHookScene {...props} />;
  }
}
