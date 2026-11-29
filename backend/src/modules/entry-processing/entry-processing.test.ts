import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ServiceUnavailableError } from '../../exceptions/index.js';

const provider = vi.hoisted(() => ({ generateWritingSuggestion: vi.fn() }));
vi.mock('../writing/gemini.provider.js', () => ({ generateWritingSuggestion: provider.generateWritingSuggestion }));

import { correctTextWithGemini } from './gemini-correction.js';
import { extractNames } from './name-extraction.js';
import { processEntryText } from './pipeline.js';
import { extractTopics } from './topic-extraction.js';
import { generateTextDiff } from './text-diff.js';
import { normalizeText } from './text-normalization.js';

beforeEach(() => vi.clearAllMocks());

describe('normalizeText', () => {
  it('trims edges, collapses horizontal whitespace, and normalizes newlines without changing punctuation', () => {
    expect(normalizeText('  Hello,   world!\t\r\n  A   second line.  ')).toBe('Hello, world!\nA second line.');
  });

  it('preserves paragraph breaks while reducing excessive blank lines', () => {
    expect(normalizeText('First paragraph.\n\n\n\nSecond paragraph.')).toBe('First paragraph.\n\nSecond paragraph.');
  });

  it('handles empty and whitespace-only text', () => {
    expect(normalizeText('')).toBe('');
    expect(normalizeText(' \t\r\n  ')).toBe('');
  });

  it('does not mutate its input and is deterministic', () => {
    const source = '  a\t b  ';
    const before = source;
    expect(normalizeText(source)).toBe(normalizeText(source));
    expect(source).toBe(before);
  });
});

describe('extractNames', () => {
  it('extracts candidate names, groups adjacent name parts, and de-duplicates repeated names', () => {
    expect(extractNames('Maria Santos met Juan Reyes. Later, Maria Santos called Juan Reyes.'))
      .toEqual(['Maria Santos', 'Juan Reyes']);
  });

  it('handles one name and ordinary text', () => {
    expect(extractNames('I met Maria after work.')).toEqual(['Maria']);
    expect(extractNames('we went to the beach and ate lunch')).toEqual([]);
  });

  it('handles empty input, preserves the input, and returns deterministic results', () => {
    const source = 'We visited Maria in Manila.';
    expect(extractNames('')).toEqual([]);
    expect(extractNames(' \t\n ')).toEqual([]);
    expect(extractNames(source)).toEqual(extractNames(source));
    expect(source).toBe('We visited Maria in Manila.');
  });
});

describe('extractTopics', () => {
  it('returns frequent distinct keywords in stable frequency and first-seen order', () => {
    expect(extractTopics('We discussed family, family traditions, business plans, and travel.'))
      .toEqual(['family', 'discussed', 'traditions', 'business', 'plans', 'travel']);
  });

  it('de-duplicates repeated topics and handles empty or stopword-only text', () => {
    expect(extractTopics('Family FAMILY family memories')).toEqual(['family', 'memories']);
    expect(extractTopics('')).toEqual([]);
    expect(extractTopics('the and with mga sa')).toEqual([]);
  });

  it('does not mutate input and is deterministic', () => {
    const source = 'Family memories at the beach';
    expect(extractTopics(source)).toEqual(extractTopics(source));
    expect(source).toBe('Family memories at the beach');
  });

  it('validates the requested result limit', () => {
    expect(() => extractTopics('family', { limit: 0 })).toThrow(/positive integer/);
  });
});

describe('generateTextDiff', () => {
  it('returns an empty diff for identical strings and for two empty strings', () => {
    expect(generateTextDiff('same text', 'same text')).toEqual([]);
    expect(generateTextDiff('', '')).toEqual([]);
  });

  it('identifies wholly added or removed text', () => {
    expect(generateTextDiff('', 'new words')).toEqual([{ type: 'added', original: '', corrected: 'new words' }]);
    expect(generateTextDiff('old words', '')).toEqual([{ type: 'removed', original: 'old words', corrected: '' }]);
  });

  it('identifies a modified phrase with both source and replacement', () => {
    expect(generateTextDiff('I like cats.', 'I like dogs.')).toEqual([{ type: 'modified', original: 'cats', corrected: 'dogs' }]);
  });

  it('identifies multiple independent changes', () => {
    const changes = generateTextDiff('I visited Maria in Manila. We ate dinner.', 'I visited Maria in Cebu. We enjoyed dinner.');
    expect(changes).toEqual([
      { type: 'modified', original: 'Manila', corrected: 'Cebu' },
      { type: 'modified', original: 'ate', corrected: 'enjoyed' },
    ]);
  });

  it('distinguishes whitespace changes and does not mutate inputs', () => {
    const original = 'A  sentence.';
    const corrected = 'A sentence.';
    const before = [original, corrected];
    expect(generateTextDiff(original, corrected)).toEqual([{ type: 'modified', original: '  ', corrected: ' ' }]);
    expect([original, corrected]).toEqual(before);
  });

  it('is deterministic and validates input types', () => {
    expect(generateTextDiff('A', 'B')).toEqual(generateTextDiff('A', 'B'));
    expect(() => generateTextDiff(null as unknown as string, 'B')).toThrow(/strings/);
  });
});

describe('correctTextWithGemini external boundary', () => {
  it('returns the suggestion separately and preserves the caller original', async () => {
    const original = '  i visited Cebu  ';
    provider.generateWritingSuggestion.mockResolvedValue('I visited Cebu.');
    const result = await correctTextWithGemini({ mode: 'LIGHT_FIX', originalText: original, textToCorrect: 'i visited Cebu' });
    expect(result).toMatchObject({ originalText: original, correctedText: 'I visited Cebu.', status: 'corrected' });
    expect(provider.generateWritingSuggestion).toHaveBeenCalledWith('LIGHT_FIX', 'i visited Cebu', undefined);
    expect(original).toBe('  i visited Cebu  ');
  });

  it('reports unchanged suggestions and skips blank correction input', async () => {
    provider.generateWritingSuggestion.mockResolvedValue('Same text');
    expect(await correctTextWithGemini({ mode: 'REVIEW', originalText: 'Same text', textToCorrect: 'Same text' })).toMatchObject({ status: 'unchanged' });
    const blank = await correctTextWithGemini({ mode: 'LIGHT_FIX', originalText: '  ', textToCorrect: '  ' });
    expect(blank).toMatchObject({ status: 'skipped', correctedText: '  ', skipReason: 'empty-input' });
    expect(provider.generateWritingSuggestion).toHaveBeenCalledTimes(1);
  });

  it('keeps the original on empty provider output and provider failures', async () => {
    provider.generateWritingSuggestion.mockResolvedValueOnce('   ').mockRejectedValueOnce(new ServiceUnavailableError('Gemini is not configured.'));
    const empty = await correctTextWithGemini({ mode: 'LIGHT_FIX', originalText: 'Original', textToCorrect: 'Original' });
    const failed = await correctTextWithGemini({ mode: 'REVIEW', originalText: 'Original', textToCorrect: 'Original' });
    expect(empty).toMatchObject({ status: 'failed', correctedText: 'Original', failure: { statusCode: 502 } });
    expect(failed).toMatchObject({ status: 'failed', correctedText: 'Original', failure: { statusCode: 503, code: 'SERVICE_UNAVAILABLE' } });
  });

  it('uses a safe failure message for unexpected errors without exposing error details', async () => {
    provider.generateWritingSuggestion.mockRejectedValue(new Error('private provider payload/API key details'));
    const result = await correctTextWithGemini({ mode: 'LIGHT_FIX', originalText: 'Original', textToCorrect: 'Original' });
    expect(result).toMatchObject({ status: 'failed', originalText: 'Original', correctedText: 'Original' });
    expect(result.failure?.message).not.toContain('private provider');
  });
});

describe('processEntryText pipeline', () => {
  it('runs pure analysis, external correction, and diff while preserving source text', async () => {
    const original = '  Maria Santos   visited   Manila.  ';
    provider.generateWritingSuggestion.mockResolvedValue('Maria Santos visited Cebu.');
    const result = await processEntryText({ originalText: original, mode: 'LIGHT_FIX' });

    expect(result.originalText).toBe(original);
    expect(result.normalizedText).toBe('Maria Santos visited Manila.');
    expect(result.names).toEqual(['Maria Santos', 'Manila']);
    expect(result.topics).toContain('visited');
    expect(result.correction.correctedText).toBe('Maria Santos visited Cebu.');
    expect(result.diff).toEqual([{ type: 'modified', original: 'Manila', corrected: 'Cebu' }]);
    expect(provider.generateWritingSuggestion).toHaveBeenCalledWith('LIGHT_FIX', 'Maria Santos visited Manila.', undefined);
    expect(original).toBe('  Maria Santos   visited   Manila.  ');
  });

  it('preserves a complete result and original text after Gemini fails', async () => {
    const original = 'Maria wrote about family.';
    provider.generateWritingSuggestion.mockRejectedValue(new ServiceUnavailableError('Gemini is not configured.'));
    const result = await processEntryText({ originalText: original, mode: 'REVIEW' });
    expect(result.names).toEqual(['Maria']);
    expect(result.correction).toMatchObject({ status: 'failed', originalText: original, correctedText: original });
    expect(result.diff).toEqual([]);
  });

  it('preserves Verbatim exactly without calling Gemini', async () => {
    const original = '  Exact   wording.\n';
    const result = await processEntryText({ originalText: original, mode: 'VERBATIM' });
    expect(result.normalizedText).toBe('Exact wording.');
    expect(result.correction).toMatchObject({ status: 'skipped', correctedText: original });
    expect(result.diff).toEqual([]);
    expect(provider.generateWritingSuggestion).not.toHaveBeenCalled();
  });

  it('handles empty text without a provider call and freezes result collections', async () => {
    const result = await processEntryText({ originalText: '', mode: 'LIGHT_FIX' });
    expect(result.normalizedText).toBe('');
    expect(result.names).toEqual([]);
    expect(result.topics).toEqual([]);
    expect(result.correction).toMatchObject({ status: 'skipped', correctedText: '' });
    expect(result.diff).toEqual([]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(provider.generateWritingSuggestion).not.toHaveBeenCalled();
  });
});
