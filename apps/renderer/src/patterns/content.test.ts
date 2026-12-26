import { describe, expect, it } from 'vitest';
import { EDITORIAL_THEME } from '../theme.js';
import {
  extractChartBars,
  extractComparison,
  extractDiagramSpec,
  extractPhrases,
  splitIntoSentences,
  truncateAtWord,
} from './content.js';

describe('Editorial Renderer Theme & Content Helpers', () => {
  it('defines 1080x1920 30 FPS theme with reserved caption safe zone', () => {
    expect(EDITORIAL_THEME.width).toBe(1080);
    expect(EDITORIAL_THEME.height).toBe(1920);
    expect(EDITORIAL_THEME.fps).toBe(30);
    expect(EDITORIAL_THEME.spacing.safeBottom).toBeGreaterThan(EDITORIAL_THEME.spacing.captionBottom);
  });

  it('extracts comparison titles from parameters and vs headings', () => {
    const fromParams = extractComparison('Heading', 'Desc', 'Narr', [], {
      leftLabel: 'O(1)',
      rightLabel: 'O(n)',
      leftNote: 'Instant lookup',
      rightNote: 'Full scan',
    });
    expect(fromParams).toEqual({
      leftTitle: 'O(1)',
      rightTitle: 'O(n)',
      leftNote: 'Instant lookup',
      rightNote: 'Full scan',
    });

    const fromHeading = extractComparison(
      'Comparing Short-Term vs Long-Term',
      'Fades quickly. Lasts for years.',
      '',
      [],
    );
    expect(fromHeading.leftTitle).toBe('Short-Term');
    expect(fromHeading.rightTitle).toBe('Long-Term');
  });

  it('extracts numeric chart bars and Big-O complexity bars accurately', () => {
    const numeric = extractChartBars('Benchmarks', 'Speed test', '', [], {
      Array: 120,
      HashMap: 12,
    });
    expect(numeric.isIllustrative).toBe(false);
    expect(numeric.bars.map((b) => b.label)).toEqual(['Array', 'HashMap']);

    const bigO = extractChartBars('Growth Rate Chart', 'Big-O complexity', 'O(1) and O(n^2)', []);
    expect(bigO.isIllustrative).toBe(true);
    expect(bigO.bars.map((b) => b.label)).toEqual(['O(1)', 'O(n²)']);
  });

  it('splits English and Devanagari sentences and extracts deduplicated phrases', () => {
    expect(splitIntoSentences('First line. Second line! Third?')).toHaveLength(3);
    expect(extractPhrases(['One step. One step. Two step.'], 3)).toEqual(['One step', 'Two step']);
  });

  it('extracts structured diagram nodes, connections, and chartLabels/chartValues', () => {
    const spec = extractDiagramSpec('Binary Search', 'Fallback', '', [], {
      diagramType: 'flowchart',
      centerNode: 'Sorted Array',
      nodes: 'Check Mid | Compare Target | Halve Range',
      connections: 'O(1) probe | discard half',
      highlightLabel: 'Logarithmic speed',
    });
    expect(spec).toEqual({
      diagramType: 'flowchart',
      centerNode: 'Sorted Array',
      nodes: ['Check Mid', 'Compare Target', 'Halve Range'],
      connections: ['O(1) probe', 'discard half'],
      highlightLabel: 'Logarithmic speed',
    });

    const pipeChart = extractChartBars('Steps', '', '', [], {
      chartLabels: 'Linear|Binary',
      chartValues: '100|7',
    });
    expect(pipeChart.isIllustrative).toBe(false);
    expect(pipeChart.bars.map((b) => [b.label, b.sublabel])).toEqual([
      ['Linear', '100'],
      ['Binary', '7'],
    ]);
  });

  it('keeps chartLabels aligned with chartValues when entries are blank or non-numeric', () => {
    const withInvalid = extractChartBars('Latency', '', '', [], {
      chartLabels: 'Linear|Binary|Hash',
      chartValues: '100|N/A|1',
    });
    expect(withInvalid.isIllustrative).toBe(false);
    expect(withInvalid.bars.map((b) => [b.label, b.sublabel])).toEqual([
      ['Linear', '100'],
      ['Hash', '1'],
    ]);

    const withBlank = extractChartBars('Scores', '', '', [], {
      chartLabels: 'A|B|C',
      chartValues: '100||50',
    });
    expect(withBlank.isIllustrative).toBe(false);
    expect(withBlank.bars.map((b) => [b.label, b.sublabel])).toEqual([
      ['A', '100'],
      ['C', '50'],
    ]);
  });

  it('supports full connection counts for LABELED_DIAGRAM, falls back on empty/single nodes, and truncates by graphemes', () => {
    const labeledSpec = extractDiagramSpec(
      'API',
      'Fallback',
      '',
      [],
      {
        nodes: 'Client | Gateway | Service',
        connections: 'HTTP | JWT | RPC',
      },
      ['Fallback A', 'Fallback B'],
      { maxConnections: 4 },
    );
    expect(labeledSpec.connections).toEqual(['HTTP', 'JWT', 'RPC']);

    const fallbackSpec = extractDiagramSpec(
      'Title',
      '',
      '',
      [],
      { nodes: ' | ' },
      ['One', 'Two'],
    );
    expect(fallbackSpec.nodes).toEqual(['One', 'Two']);

    const singleSpec = extractDiagramSpec(
      'Title',
      '',
      '',
      [],
      { nodes: 'OnlyOne' },
      ['One', 'Two'],
    );
    expect(singleSpec.nodes).toEqual(['One', 'Two']);

    // 9 grapheme clusters despite 27 UTF-16 code units -> untouched at maxChars=10
    const telugu = 'తెలుగులోకోడింగ్నేర్చుకుందాం';
    expect(truncateAtWord(telugu, 10)).toBe(telugu);
    const truncated = truncateAtWord(telugu, 6);
    expect(truncated.endsWith('…')).toBe(true);
    const segs = Array.from(
      new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(truncated),
    );
    expect(segs.length).toBeLessThanOrEqual(6);
  });
});
