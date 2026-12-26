export interface ChartBarDatum {
  label: string;
  sublabel?: string;
  heightPct: number;
  highlight: boolean;
}

export interface ComparisonData {
  leftTitle: string;
  rightTitle: string;
  leftNote: string;
  rightNote: string;
}

export interface DiagramSpec {
  diagramType: string;
  centerNode: string;
  nodes: string[];
  connections: string[];
  highlightLabel: string | null;
}

function splitPipeList(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  return raw
    .split('|')
    .map((item) => truncateAtWord(item.trim(), maxLen))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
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

export function extractDiagramSpec(
  heading: string,
  description: string,
  narration: string,
  animationCues: string[],
  parameters: Record<string, string | number | boolean> = {},
  fallbackNodes: string[] = ['Core Component', 'How It Connects', 'Key Outcome'],
  options: { maxConnections?: number } = {},
): DiagramSpec {
  const paramNodes = splitPipeList(parameters.nodes, 4, 46);
  const extracted =
    paramNodes.length >= 2
      ? paramNodes
      : extractPhrases([description, ...animationCues, narration], 4, 46);
  const nodes = extracted.length >= 2 ? extracted : fallbackNodes;

  const maxConnections = options.maxConnections ?? Math.max(1, nodes.length - 1);
  const connections = splitPipeList(parameters.connections, maxConnections, 28);
  const centerNode =
    typeof parameters.centerNode === 'string' && parameters.centerNode.trim()
      ? truncateAtWord(parameters.centerNode.trim(), 52)
      : truncateAtWord(heading, 52);
  const diagramType =
    typeof parameters.diagramType === 'string' && parameters.diagramType.trim()
      ? parameters.diagramType.trim().toLowerCase()
      : 'concept_map';
  const highlightLabel =
    typeof parameters.highlightLabel === 'string' && parameters.highlightLabel.trim()
      ? truncateAtWord(parameters.highlightLabel.trim(), 48)
      : null;

  return {
    diagramType,
    centerNode,
    nodes,
    connections,
    highlightLabel,
  };
}

function cleanText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function truncateAtWord(text: string, maxChars: number): string {
  const cleaned = cleanText(text);
  const graphemes = splitGraphemes(cleaned);
  if (graphemes.length <= maxChars) return cleaned;
  const slice = graphemes.slice(0, Math.max(1, maxChars - 1)).join('');
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > slice.length * 0.5 ? slice.slice(0, lastSpace) : slice;
  return `${cut.trim()}…`;
}

export function splitIntoSentences(text: string): string[] {
  return cleanText(text)
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function extractPhrases(sources: string[], maxItems: number, maxLen = 42): string[] {
  const items: string[] = [];
  const seen = new Set<string>();

  for (const source of sources) {
    const cleaned = cleanText(source);
    if (!cleaned) continue;
    const chunks = cleaned
      .split(/[.;!?।|\n]+/)
      .map((s) => s.trim().replace(/^[-•*\d.)]+\s*/, ''))
      .filter((s) => s.length >= 4);

    for (const chunk of chunks) {
      const shortened = truncateAtWord(chunk, maxLen);
      const key = shortened.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        items.push(shortened);
        if (items.length >= maxItems) return items;
      }
    }
  }
  return items;
}

export function extractComparison(
  heading: string,
  description: string,
  narration: string,
  animationCues: string[],
  parameters: Record<string, string | number | boolean> = {},
): ComparisonData {
  const paramLeft = typeof parameters.leftLabel === 'string' ? parameters.leftLabel.trim() : '';
  const paramRight = typeof parameters.rightLabel === 'string' ? parameters.rightLabel.trim() : '';
  const paramLeftNote = typeof parameters.leftNote === 'string' ? parameters.leftNote.trim() : '';
  const paramRightNote = typeof parameters.rightNote === 'string' ? parameters.rightNote.trim() : '';

  const notes = extractPhrases([description, ...animationCues, narration], 4, 68);

  if (paramLeft && paramRight) {
    return {
      leftTitle: truncateAtWord(paramLeft, 34),
      rightTitle: truncateAtWord(paramRight, 34),
      leftNote: paramLeftNote ? truncateAtWord(paramLeftNote, 76) : (notes[0] ?? 'Baseline approach'),
      rightNote: paramRightNote ? truncateAtWord(paramRightNote, 76) : (notes[1] ?? 'Improved approach'),
    };
  }

  const strippedHeading = cleanText(heading)
    .replace(/^(comparing|compare|difference between)\s+/i, '')
    .trim();

  const vsMatch = strippedHeading.split(/\s+(?:vs\.?|versus|compared to|and)\s+/i);
  if (vsMatch.length >= 2 && vsMatch[0] && vsMatch[1]) {
    return {
      leftTitle: truncateAtWord(vsMatch[0], 34),
      rightTitle: truncateAtWord(vsMatch[1], 34),
      leftNote: paramLeftNote || notes[0] || 'Initial behavior',
      rightNote: paramRightNote || notes[1] || 'Alternate behavior',
    };
  }

  return {
    leftTitle: truncateAtWord(notes[0] ?? 'Approach A', 34),
    rightTitle: truncateAtWord(notes[1] ?? 'Approach B', 34),
    leftNote: paramLeftNote || notes[2] || 'Baseline trade-off',
    rightNote: paramRightNote || notes[3] || 'Key advantage',
  };
}

export function extractChartBars(
  heading: string,
  description: string,
  narration: string,
  animationCues: string[],
  parameters: Record<string, string | number | boolean> = {},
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
          heightPct: Math.max(18, Math.round((pair.value / maxVal) * 100)),
          highlight: idx === paired.length - 1,
        })),
      };
    }
  }

  const numericEntries = Object.entries(parameters).filter(
    (entry): entry is [string, number] =>
      typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] >= 0,
  );
  if (numericEntries.length >= 2) {
    const maxVal = Math.max(...numericEntries.map(([, v]) => v), 1);
    return {
      isIllustrative: false,
      bars: numericEntries.slice(0, 5).map(([label, value], idx, arr) => ({
        label: truncateAtWord(label, 14),
        sublabel: String(value),
        heightPct: Math.max(18, Math.round((value / maxVal) * 100)),
        highlight: idx === arr.length - 1,
      })),
    };
  }

  const combined = `${heading} ${description} ${narration}`;
  const bigOMatches = [
    { pattern: /O\(\s*1\s*\)/i, label: 'O(1)', sublabel: 'Instant', heightPct: 18 },
    { pattern: /O\(\s*log\s*n\s*\)/i, label: 'O(log n)', sublabel: 'Fast', heightPct: 34 },
    { pattern: /O\(\s*n\s*\)/i, label: 'O(n)', sublabel: 'Linear', heightPct: 58 },
    { pattern: /O\(\s*n\s*log\s*n\s*\)/i, label: 'O(n log n)', sublabel: 'Moderate', heightPct: 74 },
    { pattern: /O\(\s*n\s*(?:\^2|²)\s*\)/i, label: 'O(n²)', sublabel: 'Slow', heightPct: 96 },
  ];

  const matchedBigO = bigOMatches.filter((item) => item.pattern.test(combined));
  if (matchedBigO.length >= 2 || /growth\s*rate|big[\s-]?o|complexity/i.test(combined)) {
    const barsToUse =
      matchedBigO.length >= 2
        ? matchedBigO
        : [bigOMatches[0]!, bigOMatches[1]!, bigOMatches[2]!, bigOMatches[4]!];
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
  const heights = [28, 50, 72, 94];
  return {
    isIllustrative: true,
    bars: (labels.length >= 2 ? labels : ['Start', 'Growing', 'Peak'])
      .slice(0, 4)
      .map((label, idx, arr) => ({
        label,
        heightPct: heights[idx] ?? 60,
        highlight: idx === arr.length - 1,
      })),
  };
}
