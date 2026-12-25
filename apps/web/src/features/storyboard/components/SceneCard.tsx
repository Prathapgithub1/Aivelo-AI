import type { StoryboardSceneDto, VisualPatternType } from '@aivelo/shared';
import { ChevronDown, ChevronUp, Clock, Pencil, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { VISUAL_PATTERN_LABELS, VisualSchematic } from './VisualSchematic';

interface SceneCardProps {
  scene: StoryboardSceneDto;
  isExpanded: boolean;
  isEditable: boolean;
  onToggleExpand: () => void;
  onUpdateScene: (next: StoryboardSceneDto) => void;
  onAskAiRevise: (scene: StoryboardSceneDto) => void;
}

const PATTERN_OPTIONS = Object.keys(VISUAL_PATTERN_LABELS) as VisualPatternType[];

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function SceneCard({
  scene,
  isExpanded,
  isEditable,
  onToggleExpand,
  onUpdateScene,
  onAskAiRevise,
}: SceneCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [durationInput, setDurationInput] = useState(String(scene.estimatedDurationSeconds));
  const [cuesInput, setCuesInput] = useState(scene.animationCues.join('; '));

  // Exit edit mode immediately if the storyboard becomes immutable (e.g., approved).
  useEffect(() => {
    if (!isEditable && isEditing) {
      setIsEditing(false);
    }
  }, [isEditable, isEditing]);

  // Keep raw input buffers aligned with props when not actively editing.
  useEffect(() => {
    if (!isEditing) {
      setDurationInput(String(scene.estimatedDurationSeconds));
      setCuesInput(scene.animationCues.join('; '));
    }
  }, [isEditing, scene.sceneId, scene.estimatedDurationSeconds, scene.animationCues]);

  const parseCues = (raw: string): string[] =>
    raw
      .split(';')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 6);

  const commitDuration = (raw: string) => {
    const parsed = Math.round(Number(raw));
    const clamped = Number.isFinite(parsed) && raw.trim() !== '' ? Math.min(30, Math.max(3, parsed)) : scene.estimatedDurationSeconds;
    setDurationInput(String(clamped));
    if (clamped !== scene.estimatedDurationSeconds) {
      onUpdateScene({
        ...scene,
        estimatedDurationSeconds: clamped,
      });
    }
  };

  const words = countWords(scene.narration);

  return (
    <article className="rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <span className="shrink-0 rounded-full bg-[#EEECFF] px-3 py-1 text-xs font-bold text-aivelo-primary">
            Scene {scene.order}
          </span>
          <h3 className="truncate text-base font-bold text-aivelo-ink">{scene.heading}</h3>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-full bg-[#F5F4FF] px-2.5 py-1 text-[11px] font-semibold text-aivelo-primary">
            {VISUAL_PATTERN_LABELS[scene.visual.pattern]}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-aivelo-bg px-2.5 py-1 text-[11px] font-semibold text-aivelo-muted">
            <Clock className="h-3 w-3" aria-hidden="true" />
            {scene.estimatedDurationSeconds}s
          </span>
          {isEditable ? (
            <button
              type="button"
              aria-label={`Edit Scene ${scene.order}`}
              onClick={() => {
                if (!isExpanded) onToggleExpand();
                setIsEditing((prev) => !prev);
              }}
              className="rounded-lg p-1.5 text-aivelo-muted transition-colors hover:bg-[#F5F4FF] hover:text-aivelo-primary"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {isExpanded ? (
        <div className="mt-4 space-y-4">
          <VisualSchematic
            pattern={scene.visual.pattern}
            heading={scene.heading}
            description={scene.visual.description}
            narration={scene.narration}
            animationCues={scene.animationCues}
            parameters={scene.visual.parameters}
          />

          {isEditing && isEditable ? (
            <div className="space-y-3 rounded-xl border border-aivelo-accent/25 bg-[#FAF9FF] p-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor={`heading-${scene.sceneId}`}
                    className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-aivelo-muted"
                  >
                    Scene heading
                  </label>
                  <input
                    id={`heading-${scene.sceneId}`}
                    type="text"
                    maxLength={120}
                    value={scene.heading}
                    onChange={(e) => onUpdateScene({ ...scene, heading: e.target.value })}
                    className="w-full rounded-lg border border-aivelo-hairline bg-white px-3 py-1.5 text-sm text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`duration-${scene.sceneId}`}
                    className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-aivelo-muted"
                  >
                    Duration (sec)
                  </label>
                  <input
                    id={`duration-${scene.sceneId}`}
                    type="number"
                    min={3}
                    max={30}
                    value={durationInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setDurationInput(raw);
                      const trimmed = raw.trim();
                      if (trimmed === '') return;
                      const parsed = Number(trimmed);
                      if (Number.isInteger(parsed) && parsed >= 3 && parsed <= 30) {
                        onUpdateScene({
                          ...scene,
                          estimatedDurationSeconds: parsed,
                        });
                      }
                    }}
                    onBlur={() => commitDuration(durationInput)}
                    className="w-full rounded-lg border border-aivelo-hairline bg-white px-3 py-1.5 text-sm text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={`narration-${scene.sceneId}`}
                  className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-aivelo-muted"
                >
                  Narration
                </label>
                <textarea
                  id={`narration-${scene.sceneId}`}
                  rows={3}
                  maxLength={1200}
                  value={scene.narration}
                  onChange={(e) => onUpdateScene({ ...scene, narration: e.target.value })}
                  className="w-full rounded-lg border border-aivelo-hairline bg-white px-3 py-2 text-sm text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={`pattern-${scene.sceneId}`}
                    className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-aivelo-muted"
                  >
                    Visual pattern
                  </label>
                  <select
                    id={`pattern-${scene.sceneId}`}
                    value={scene.visual.pattern}
                    onChange={(e) =>
                      onUpdateScene({
                        ...scene,
                        visual: {
                          ...scene.visual,
                          pattern: e.target.value as VisualPatternType,
                        },
                      })
                    }
                    className="w-full rounded-lg border border-aivelo-hairline bg-white px-3 py-1.5 text-sm text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
                  >
                    {PATTERN_OPTIONS.map((p) => (
                      <option key={p} value={p}>
                        {VISUAL_PATTERN_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={`visual-${scene.sceneId}`}
                    className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-aivelo-muted"
                  >
                    Visual description
                  </label>
                  <input
                    id={`visual-${scene.sceneId}`}
                    type="text"
                    maxLength={500}
                    value={scene.visual.description}
                    onChange={(e) =>
                      onUpdateScene({
                        ...scene,
                        visual: { ...scene.visual, description: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-aivelo-hairline bg-white px-3 py-1.5 text-sm text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={`cues-${scene.sceneId}`}
                  className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-aivelo-muted"
                >
                  Animation description
                </label>
                <input
                  id={`cues-${scene.sceneId}`}
                  type="text"
                  maxLength={400}
                  value={cuesInput}
                  placeholder="Separate multiple cues with semicolons (;)"
                  onChange={(e) => {
                    const raw = e.target.value;
                    setCuesInput(raw);
                    onUpdateScene({
                      ...scene,
                      animationCues: parseCues(raw),
                    });
                  }}
                  onBlur={() => {
                    const parsed = parseCues(cuesInput);
                    setCuesInput(parsed.join('; '));
                  }}
                  className="w-full rounded-lg border border-aivelo-hairline bg-white px-3 py-1.5 text-sm text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <>
              {/* Narration */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold uppercase tracking-wider text-aivelo-muted">
                    Narration
                  </span>
                  <span className="text-aivelo-muted">{words} words</span>
                </div>
                <p className="rounded-xl bg-[#F5F4FF] px-4 py-3 text-sm leading-relaxed text-aivelo-ink">
                  &ldquo;{scene.narration}&rdquo;
                </p>
              </div>

              {/* Visual & Animation description sub-cards */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-[#FAF9FF] p-3.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                    Visual description
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-aivelo-ink/85">
                    {scene.visual.description}
                  </p>
                </div>
                <div className="rounded-xl bg-[#FAF9FF] p-3.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-aivelo-muted">
                    Animation description
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-aivelo-ink/85">
                    {scene.animationCues.length > 0
                      ? scene.animationCues.join('. ')
                      : 'Elements fade and slide in smoothly in sync with the narration.'}
                  </p>
                </div>
              </div>
            </>
          )}

          {/* Card footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-aivelo-hairline pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {isEditable ? (
                <button
                  type="button"
                  onClick={() => setIsEditing((prev) => !prev)}
                  className="rounded-lg border border-aivelo-hairline bg-white px-3 py-1.5 text-xs font-semibold text-aivelo-ink hover:bg-[#F5F4FF]"
                >
                  {isEditing ? 'Done editing scene' : 'Edit scene'}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onAskAiRevise(scene)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#EEECFF] px-3 py-1.5 text-xs font-semibold text-aivelo-primary hover:bg-[#E1DCFF]"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Ask AI to revise this scene
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleExpand}
              className="inline-flex items-center gap-1 text-xs font-medium text-aivelo-muted hover:text-aivelo-ink"
            >
              Collapse
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex items-center justify-between text-xs text-aivelo-muted">
          <span className="truncate pr-4">{scene.narration}</span>
          <button
            type="button"
            onClick={onToggleExpand}
            className="inline-flex shrink-0 items-center gap-1 font-medium text-aivelo-primary hover:underline"
          >
            Expand
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </article>
  );
}
