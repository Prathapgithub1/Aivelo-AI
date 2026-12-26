import type { VisualPatternType } from '@aivelo/shared';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  GitBranch,
  Layers,
  Lightbulb,
  ListOrdered,
  Scale,
  Sparkles,
  TrendingUp,
} from 'lucide-react';

export const VISUAL_PATTERN_LABELS: Record<VisualPatternType, string> = {
  TITLE_HOOK: 'Hook / Title',
  LABELED_DIAGRAM: 'Labeled Diagram',
  PROCESS_FLOW: 'Process Flow',
  COMPARISON: 'Comparison',
  TIMELINE: 'Timeline',
  CHART: 'Chart',
  STEP_SEQUENCE: 'Step Sequence',
  TAKEAWAY: 'Takeaway',
};

interface VisualSchematicProps {
  pattern: VisualPatternType;
  heading: string;
  description?: string;
  narration?: string;
  animationCues?: string[];
  parameters?: Record<string, string | number | boolean>;
}

function cleanText(text?: string): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

const graphemeSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

function splitGraphemes(text: string): string[] {
  if (!text) return [];
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(text), (seg) => seg.segment);
  }
  return Array.from(text);
}

function truncateAtWord(text: string, maxChars: number): string {
  const normalized = cleanText(text);
  const graphemes = splitGraphemes(normalized);
  if (graphemes.length <= maxChars) return normalized;
  const sliced = graphemes.slice(0, Math.max(1, maxChars - 1)).join('');
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > sliced.length * 0.5 ? sliced.slice(0, lastSpace) : sliced).trimEnd()}…`;
}

function splitPipeList(raw: unknown, maxItems: number, maxChars: number): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  return raw
    .split('|')
    .map((item) => truncateAtWord(item.trim(), maxChars))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}

function extractDiagramSpec(
  heading: string,
  description: string,
  narration: string,
  animationCues: string[],
  parameters: Record<string, string | number | boolean>,
  fallbackNodes: string[],
  maxChars: number,
  maxConnections?: number,
): {
  diagramType: string;
  centerNode: string;
  nodes: string[];
  connections: string[];
  highlightLabel: string | null;
} {
  const paramNodes = splitPipeList(parameters.nodes, 4, maxChars);
  const extracted =
    paramNodes.length >= 2
      ? paramNodes
      : extractPhrases([description, ...animationCues, narration], 4, maxChars);
  const nodes = extracted.length >= 2 ? extracted : fallbackNodes;
  const connections = splitPipeList(
    parameters.connections,
    maxConnections ?? Math.max(1, nodes.length - 1),
    28,
  );
  const centerNode =
    typeof parameters.centerNode === 'string' && parameters.centerNode.trim()
      ? truncateAtWord(parameters.centerNode.trim(), 46)
      : truncateAtWord(heading, 46);
  const diagramType =
    typeof parameters.diagramType === 'string' && parameters.diagramType.trim()
      ? parameters.diagramType.trim().replace(/_/g, ' ')
      : 'Core Concept';
  const highlightLabel =
    typeof parameters.highlightLabel === 'string' && parameters.highlightLabel.trim()
      ? truncateAtWord(parameters.highlightLabel.trim(), 48)
      : null;

  return { diagramType, centerNode, nodes, connections, highlightLabel };
}

function splitIntoSentences(text: string): string[] {
  return cleanText(text)
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);
}

function extractPhrases(
  sources: Array<string | undefined>,
  maxItems: number,
  maxChars = 52,
): string[] {
  const seen = new Set<string>();
  const results: string[] = [];

  for (const src of sources) {
    if (!src) continue;
    const parts = src
      .split(/[•;\n]|(?:\s+(?:then|->|→)\s+)|(?<=[.!?।])\s+|,\s+(?=[A-Z0-9])/i)
      .map((part) =>
        part
          .replace(/^[\d]+[.)]\s*/, '')
          .replace(/^(step\s*\d+[:.-]?|first|next|finally|then)\s+/i, '')
          .replace(/^["'“”]+|["'“”.,;:]+$/g, '')
          .trim(),
      )
      .filter((part) => part.length >= 3);

    for (const part of parts) {
      const key = part.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      results.push(truncateAtWord(part, maxChars));
      if (results.length >= maxItems) return results;
    }
  }

  return results;
}

function extractComparison(
  heading: string,
  description: string,
  narration: string,
  animationCues: string[],
  parameters: Record<string, string | number | boolean>,
): { leftTitle: string; rightTitle: string; leftNote: string; rightNote: string } {
  const paramLeft =
    typeof parameters.leftLabel === 'string'
      ? parameters.leftLabel
      : typeof parameters.optionA === 'string'
        ? parameters.optionA
        : undefined;
  const paramRight =
    typeof parameters.rightLabel === 'string'
      ? parameters.rightLabel
      : typeof parameters.optionB === 'string'
        ? parameters.optionB
        : undefined;

  let leftTitle = paramLeft ?? '';
  let rightTitle = paramRight ?? '';

  if (!leftTitle || !rightTitle) {
    const cleanedHeading = heading
      .replace(/^comparing\s+/i, '')
      .replace(/^difference\s+between\s+/i, '')
      .trim();
    const vsMatch = /^(.+?)\s+(?:vs\.?|versus|compared\s+to|and)\s+(.+)$/i.exec(cleanedHeading);
    if (vsMatch) {
      leftTitle = truncateAtWord(vsMatch[1]!.replace(/[?:!.,]+$/, ''), 28);
      rightTitle = truncateAtWord(vsMatch[2]!.replace(/[?:!.,]+$/, ''), 28);
    }
  }

  const phrases = extractPhrases([description, narration, ...animationCues], 4, 54);
  if (!leftTitle || !rightTitle) {
    leftTitle = leftTitle || phrases[0] || 'Approach A';
    rightTitle = rightTitle || phrases[1] || 'Approach B';
  }

  const noteCandidates = phrases.filter((p) => {
    const lower = p.toLowerCase();
    return lower !== leftTitle.toLowerCase() && lower !== rightTitle.toLowerCase();
  });

  return {
    leftTitle,
    rightTitle,
    leftNote: truncateAtWord(noteCandidates[0] || description || 'Initial approach', 68),
    rightNote: truncateAtWord(noteCandidates[1] || narration || 'Improved approach', 68),
  };
}

interface ChartBarDatum {
  label: string;
  sublabel?: string;
  heightPct: number;
  highlight?: boolean;
}

function extractChartBars(
  heading: string,
  description: string,
  narration: string,
  animationCues: string[],
  parameters: Record<string, string | number | boolean>,
): { bars: ChartBarDatum[]; isIllustrative: boolean } {
  const rawChartLabels =
    typeof parameters.chartLabels === 'string' && parameters.chartLabels.trim()
      ? parameters.chartLabels.split('|').map((item) => item.trim())
      : [];
  const rawChartValues =
    typeof parameters.chartValues === 'string' && parameters.chartValues.trim()
      ? parameters.chartValues.split('|').map((item) => item.trim())
      : [];
  if (rawChartLabels.length >= 2 && rawChartValues.length >= 2) {
    const paired: Array<{ label: string; value: number }> = [];
    const pairCount = Math.min(rawChartLabels.length, rawChartValues.length);
    for (let i = 0; i < pairCount && paired.length < 5; i += 1) {
      const label = rawChartLabels[i] ?? '';
      const rawVal = rawChartValues[i] ?? '';
      if (!label || !rawVal) continue;
      const num = Number(rawVal);
      if (Number.isFinite(num) && num >= 0) {
        paired.push({ label: truncateAtWord(label, 16), value: num });
      }
    }
    if (paired.length >= 2) {
      const maxVal = Math.max(...paired.map((p) => p.value), 1);
      return {
        isIllustrative: false,
        bars: paired.map((pair, idx) => ({
          label: pair.label,
          sublabel: String(pair.value),
          heightPct: Math.max(16, Math.round((pair.value / maxVal) * 100)),
          highlight: idx === paired.length - 1,
        })),
      };
    }
  }

  const numericEntries = Object.entries(parameters).filter(
    (entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] >= 0,
  );
  if (numericEntries.length >= 2) {
    const maxVal = Math.max(...numericEntries.map(([, v]) => v), 1);
    return {
      isIllustrative: false,
      bars: numericEntries.slice(0, 5).map(([label, value], idx, arr) => ({
        label: truncateAtWord(label, 14),
        sublabel: String(value),
        heightPct: Math.max(16, Math.round((value / maxVal) * 100)),
        highlight: idx === arr.length - 1,
      })),
    };
  }

  const combined = `${heading} ${description} ${narration}`;
  const bigOMatches: Array<{ pattern: RegExp; label: string; sublabel: string; heightPct: number }> = [
    { pattern: /O\(\s*1\s*\)/i, label: 'O(1)', sublabel: 'Instant', heightPct: 18 },
    { pattern: /O\(\s*log\s*n\s*\)/i, label: 'O(log n)', sublabel: 'Fast', heightPct: 32 },
    { pattern: /O\(\s*n\s*\)/i, label: 'O(n)', sublabel: 'Linear', heightPct: 58 },
    { pattern: /O\(\s*n\s*log\s*n\s*\)/i, label: 'O(n log n)', sublabel: 'Moderate', heightPct: 72 },
    { pattern: /O\(\s*n\s*(?:\^2|²)\s*\)/i, label: 'O(n²)', sublabel: 'Slow', heightPct: 96 },
  ];

  const matchedBigO = bigOMatches.filter((item) => item.pattern.test(combined));
  if (matchedBigO.length >= 2 || /growth\s*rate|big[\s-]?o|complexity/i.test(combined)) {
    const barsToUse = matchedBigO.length >= 2 ? matchedBigO : [bigOMatches[0]!, bigOMatches[1]!, bigOMatches[2]!, bigOMatches[4]!];
    return {
      isIllustrative: true,
      bars: barsToUse.map((b, idx, arr) => ({
        label: b.label,
        sublabel: b.sublabel,
        heightPct: b.heightPct,
        highlight: idx === arr.length - 1,
      })),
    };
  }

  const labels = extractPhrases([description, ...animationCues, narration], 4, 18);
  const heights = [28, 48, 68, 92];
  return {
    isIllustrative: true,
    bars: (labels.length >= 2 ? labels : ['Baseline', 'Growing', 'Peak']).slice(0, 4).map((label, idx, arr) => ({
      label,
      heightPct: heights[idx] ?? 60,
      highlight: idx === arr.length - 1,
    })),
  };
}

function getPatternIcon(pattern: VisualPatternType) {
  switch (pattern) {
    case 'TITLE_HOOK':
      return Sparkles;
    case 'LABELED_DIAGRAM':
      return GitBranch;
    case 'PROCESS_FLOW':
      return Layers;
    case 'STEP_SEQUENCE':
      return ListOrdered;
    case 'COMPARISON':
      return Scale;
    case 'TIMELINE':
      return TrendingUp;
    case 'CHART':
      return BarChart3;
    case 'TAKEAWAY':
      return Lightbulb;
  }
}

export function VisualSchematic({
  pattern,
  heading,
  description = '',
  narration = '',
  animationCues = [],
  parameters = {},
}: VisualSchematicProps) {
  const PatternIcon = getPatternIcon(pattern);
  const cleanedHeading = cleanText(heading) || VISUAL_PATTERN_LABELS[pattern];
  const cleanedDescription = cleanText(description);
  const cleanedNarration = cleanText(narration);
  const sentences = splitIntoSentences(cleanedNarration);

  return (
    <div className="rounded-xl border border-[#E6E3F7] bg-[#FAF9FF] p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider">
        <span className="inline-flex items-center gap-1.5 text-aivelo-muted">
          <PatternIcon className="h-3.5 w-3.5 text-aivelo-primary" aria-hidden="true" />
          Planned motion graphic preview
        </span>
        <span className="rounded-full bg-[#EEECFF] px-2 py-0.5 text-[10px] font-semibold text-aivelo-primary">
          9:16 Vertical Layout
        </span>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-[#E4E1F6] bg-white p-4">
        {pattern === 'TITLE_HOOK' ? (
          <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-[#F4F2FF] via-white to-[#EEECFF] px-5 py-6 text-center">
            <div
              className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full border border-[#7167F5]/15 bg-[#7167F5]/5"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-10 -left-8 h-24 w-24 rounded-full border border-[#7167F5]/15 bg-[#7167F5]/5"
              aria-hidden="true"
            />
            <div className="relative mx-auto max-w-lg space-y-2.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-aivelo-primary shadow-sm ring-1 ring-[#DFDCF5]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Opening Hook
              </span>
              <p className="text-lg font-extrabold leading-snug tracking-tight text-aivelo-ink sm:text-xl">
                {cleanedHeading}
              </p>
              <p className="text-xs leading-relaxed text-aivelo-muted">
                {truncateAtWord(sentences[0] || cleanedDescription || 'Grab viewer attention in the first 3 seconds.', 120)}
              </p>
            </div>
          </div>
        ) : pattern === 'LABELED_DIAGRAM' ? (
          (() => {
            const spec = extractDiagramSpec(
              cleanedHeading,
              cleanedDescription,
              cleanedNarration,
              animationCues,
              parameters,
              ['Key Component', 'How It Connects', 'Result'],
              42,
              4,
            );
            return (
              <div className="space-y-2.5">
                <div className="grid gap-3 md:grid-cols-[1.15fr_auto_1fr] md:items-center">
                  <div className="rounded-xl border-2 border-aivelo-accent/60 bg-gradient-to-br from-[#F3F2FF] to-white p-4 text-center shadow-sm">
                    <div className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-aivelo-accent text-white shadow-sm">
                      <GitBranch className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-aivelo-primary">
                      {spec.diagramType}
                    </div>
                    <div className="mt-0.5 text-sm font-bold leading-snug text-aivelo-ink">
                      {spec.centerNode}
                    </div>
                  </div>

                  <div className="hidden h-px w-8 bg-gradient-to-r from-aivelo-accent to-[#C4BFFA] md:block" aria-hidden="true" />

                  <div className="grid gap-2">
                    {spec.nodes.map((item, idx) => (
                      <div
                        key={`${item}-${idx}`}
                        className="flex items-start gap-2.5 rounded-lg border border-[#E6E3F7] bg-[#FAF9FF] px-3 py-2"
                      >
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EEECFF] text-[10px] font-bold text-aivelo-primary">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          {spec.connections[idx] ? (
                            <div className="text-[10px] font-semibold text-aivelo-primary">
                              {spec.connections[idx]}
                            </div>
                          ) : null}
                          <span className="text-xs font-medium leading-snug text-aivelo-ink">
                            {item}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                {spec.highlightLabel ? (
                  <div className="flex justify-center">
                    <span className="rounded-full border border-[#D4CFFA] bg-[#EEECFF] px-3 py-0.5 text-[10px] font-bold text-aivelo-primary">
                      {spec.highlightLabel}
                    </span>
                  </div>
                ) : null}
              </div>
            );
          })()
        ) : pattern === 'COMPARISON' ? (
          (() => {
            const cmp = extractComparison(
              cleanedHeading,
              cleanedDescription,
              cleanedNarration,
              animationCues,
              parameters,
            );
            return (
              <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-stretch">
                <div className="flex flex-col justify-between rounded-xl border border-dashed border-[#C7C2FA] bg-[#FAF9FF] p-3.5">
                  <div>
                    <span className="inline-block rounded-md bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-aivelo-muted ring-1 ring-[#E4E1F6]">
                      Option A
                    </span>
                    <div className="mt-2 text-sm font-bold leading-snug text-aivelo-ink">
                      {cmp.leftTitle}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-aivelo-muted">
                      {cmp.leftNote}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-center">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-aivelo-accent text-[10px] font-extrabold tracking-wide text-white shadow-sm">
                    VS
                  </span>
                </div>

                <div className="flex flex-col justify-between rounded-xl border-2 border-aivelo-accent/60 bg-gradient-to-br from-[#F1EFFF] to-white p-3.5 shadow-sm">
                  <div>
                    <span className="inline-block rounded-md bg-aivelo-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                      Option B
                    </span>
                    <div className="mt-2 text-sm font-bold leading-snug text-aivelo-ink">
                      {cmp.rightTitle}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-aivelo-ink/80">
                      {cmp.rightNote}
                    </p>
                  </div>
                </div>
              </div>
            );
          })()
        ) : pattern === 'PROCESS_FLOW' ? (
          (() => {
            const spec = extractDiagramSpec(
              cleanedHeading,
              cleanedDescription,
              cleanedNarration,
              animationCues,
              parameters,
              ['Input starts', 'Process transforms', 'Clear output'],
              34,
            );
            const items = spec.nodes;
            return (
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
                {items.map((step, idx) => (
                  <div key={`${step}-${idx}`} className="flex flex-1 items-center gap-2">
                    <div
                      className={`flex h-full flex-1 flex-col justify-between rounded-xl border p-3 ${
                        idx === items.length - 1
                          ? 'border-aivelo-accent/60 bg-[#EEECFF]/80'
                          : 'border-[#E6E3F7] bg-[#FAF9FF]'
                      }`}
                    >
                      <span className="inline-flex w-fit rounded-md bg-white px-1.5 py-0.5 text-[10px] font-bold text-aivelo-primary ring-1 ring-[#DFDCF5]">
                        0{idx + 1}
                      </span>
                      <p className="mt-2 text-xs font-semibold leading-snug text-aivelo-ink">
                        {step}
                      </p>
                    </div>
                    {idx < items.length - 1 ? (
                      <div className="hidden shrink-0 flex-col items-center gap-0.5 sm:flex">
                        <ArrowRight
                          className="h-4 w-4 text-aivelo-accent"
                          aria-hidden="true"
                        />
                        {spec.connections[idx] ? (
                          <span className="max-w-[72px] truncate text-center text-[9px] font-semibold text-aivelo-primary">
                            {spec.connections[idx]}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            );
          })()
        ) : pattern === 'STEP_SEQUENCE' ? (
          (() => {
            const spec = extractDiagramSpec(
              cleanedHeading,
              cleanedDescription,
              cleanedNarration,
              animationCues,
              parameters,
              ['Identify the bottleneck', 'Measure growth behavior', 'Apply a faster approach'],
              62,
            );
            const items = spec.nodes;
            return (
              <div className="space-y-2">
                <ol className="space-y-2">
                  {items.map((step, idx) => (
                    <li key={`${step}-${idx}`} className="relative flex items-start gap-3">
                      {idx < items.length - 1 ? (
                        <span
                          className="absolute left-3 top-6 h-[calc(100%-6px)] w-px bg-[#D8D3FB]"
                          aria-hidden="true"
                        />
                      ) : null}
                      <span
                        className={`relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          idx === items.length - 1
                            ? 'bg-aivelo-accent text-white shadow-sm'
                            : 'bg-[#EEECFF] text-aivelo-primary ring-1 ring-[#D4CFFA]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="flex-1 rounded-lg border border-[#ECEAF8] bg-[#FAF9FF] px-3 py-1.5 text-xs font-medium leading-snug text-aivelo-ink">
                        {spec.connections[idx] ? (
                          <div className="text-[10px] font-semibold text-aivelo-primary">
                            {spec.connections[idx]}
                          </div>
                        ) : null}
                        {step}
                      </div>
                    </li>
                  ))}
                </ol>
                {spec.highlightLabel ? (
                  <div className="flex justify-center pt-0.5">
                    <span className="rounded-full border border-[#D4CFFA] bg-[#EEECFF] px-3 py-0.5 text-[10px] font-bold text-aivelo-primary">
                      {spec.highlightLabel}
                    </span>
                  </div>
                ) : null}
              </div>
            );
          })()
        ) : pattern === 'TIMELINE' ? (
          (() => {
            const spec = extractDiagramSpec(
              cleanedHeading,
              cleanedDescription,
              cleanedNarration,
              animationCues,
              parameters,
              ['Beginning', 'Build-up', 'Turning point', 'Outcome'],
              30,
            );
            const items = spec.nodes;
            return (
              <div className="space-y-2">
                <div className="relative py-2">
                  <div
                    className="absolute left-4 right-4 top-6 hidden h-0.5 bg-gradient-to-r from-[#D4CFFA] via-aivelo-accent/70 to-aivelo-accent sm:block"
                    aria-hidden="true"
                  />
                  <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
                    {items.map((phase, idx) => (
                      <div key={`${phase}-${idx}`} className="relative flex flex-col items-start sm:items-center sm:text-center">
                        <span
                          className={`z-10 flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold ${
                            idx === items.length - 1
                              ? 'bg-aivelo-accent text-white shadow-sm ring-4 ring-[#EEECFF]'
                              : 'bg-white text-aivelo-primary ring-2 ring-aivelo-accent/60'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <div className="mt-2 rounded-lg border border-[#ECEAF8] bg-[#FAF9FF] px-2.5 py-1.5 text-[11px] font-semibold leading-snug text-aivelo-ink sm:w-full">
                          {spec.connections[idx] ? (
                            <div className="mb-0.5 text-[9px] font-semibold text-aivelo-primary">
                              {spec.connections[idx]}
                            </div>
                          ) : null}
                          {phase}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                {spec.highlightLabel ? (
                  <div className="flex justify-center">
                    <span className="rounded-full border border-[#D4CFFA] bg-[#EEECFF] px-3 py-0.5 text-[10px] font-bold text-aivelo-primary">
                      {spec.highlightLabel}
                    </span>
                  </div>
                ) : null}
              </div>
            );
          })()
        ) : pattern === 'CHART' ? (
          (() => {
            const { bars, isIllustrative } = extractChartBars(
              cleanedHeading,
              cleanedDescription,
              cleanedNarration,
              animationCues,
              parameters,
            );
            return (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-aivelo-ink">
                    {truncateAtWord(cleanedHeading, 48)}
                  </span>
                  {isIllustrative ? (
                    <span className="rounded-md bg-[#F5F4FF] px-2 py-0.5 text-[10px] font-medium text-aivelo-muted">
                      Relative visual scale
                    </span>
                  ) : null}
                </div>
                <div className="relative rounded-xl border border-[#ECEAF8] bg-[#FAF9FF] px-4 pb-3 pt-5">
                  {/* Subtle guide lines */}
                  <div className="pointer-events-none absolute inset-x-4 bottom-11 top-5 flex flex-col justify-between" aria-hidden="true">
                    <div className="border-t border-dashed border-[#DFDCF5]" />
                    <div className="border-t border-dashed border-[#DFDCF5]" />
                    <div className="border-t border-dashed border-[#DFDCF5]" />
                  </div>
                  <div className="relative grid h-32 items-end gap-3" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
                    {bars.map((bar, idx) => (
                      <div key={`${bar.label}-${idx}`} className="flex h-full flex-col items-center justify-end gap-1.5">
                        {bar.sublabel ? (
                          <span
                            className={`text-[10px] font-semibold ${
                              bar.highlight ? 'text-aivelo-primary' : 'text-aivelo-muted'
                            }`}
                          >
                            {bar.sublabel}
                          </span>
                        ) : null}
                        <div
                          className={`w-full max-w-[56px] rounded-t-lg transition-all ${
                            bar.highlight
                              ? 'bg-gradient-to-t from-[#5A50E5] to-[#8C83FF] shadow-sm'
                              : 'bg-gradient-to-t from-[#CFCBF9] to-[#E8E5FF]'
                          }`}
                          style={{ height: `${Math.max(14, Math.min(82, Math.round(bar.heightPct * 0.82)))}%` }}
                        />
                        <span className="w-full truncate text-center text-[11px] font-bold text-aivelo-ink" title={bar.label}>
                          {bar.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })()
        ) : (
          (() => {
            const takeawayLine =
              sentences.at(-1) || cleanedDescription || 'Remember the core idea from this lesson.';
            const highlights = extractPhrases([cleanedDescription, ...animationCues], 3, 32);
            return (
              <div className="rounded-xl bg-gradient-to-br from-[#5A50E5] to-[#7B72FA] p-5 text-white shadow-sm">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
                    <Lightbulb className="h-5 w-5 text-white" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-white/80">
                      {truncateAtWord(cleanedHeading, 40)}
                    </span>
                    <p className="text-sm font-semibold leading-relaxed text-white">
                      &ldquo;{truncateAtWord(takeawayLine, 150)}&rdquo;
                    </p>
                    {highlights.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {highlights.map((chip, idx) => (
                          <span
                            key={`${chip}-${idx}`}
                            className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-medium text-white/95"
                          >
                            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                            {chip}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })()
        )}
      </div>
    </div>
  );
}
