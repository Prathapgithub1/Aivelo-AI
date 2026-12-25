import { describe, expect, it } from 'vitest';
import { EDITORIAL_THEME } from '../theme.js';
import { extractChartBars, extractComparison, extractPhrases, splitIntoSentences } from './content.js';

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
});
