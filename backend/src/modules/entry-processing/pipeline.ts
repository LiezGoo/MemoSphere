import { extractNames } from './name-extraction.js';
import { normalizeEntryText } from './text-normalization.js';
import { extractTopics } from './topic-extraction.js';
import { correctTextWithGemini, type GeminiCorrectionResult } from './gemini-correction.js';
import { generateTextDiff, type TextDiff } from './text-diff.js';

export type EntryProcessingMode = 'VERBATIM' | 'LIGHT_FIX' | 'REVIEW';

export interface EntryProcessingInput {
  readonly originalText: string;
  readonly mode: EntryProcessingMode;
  readonly instruction?: string;
}

export interface EntryProcessingResult {
  readonly originalText: string;
  readonly normalizedText: string;
  readonly names: readonly string[];
  readonly topics: readonly string[];
  readonly correction: GeminiCorrectionResult;
  readonly diff: TextDiff;
}

/** Orchestrates pure local stages and the explicitly external Gemini correction boundary. */
export async function processEntryText(input: EntryProcessingInput): Promise<EntryProcessingResult> {
  if (typeof input.originalText !== 'string') throw new TypeError('Original entry text must be a string.');
  const normalization = normalizeEntryText(input.originalText);
  const names = extractNames(normalization.normalizedText);
  const topics = extractTopics(normalization.normalizedText);

  const correction: GeminiCorrectionResult = input.mode === 'VERBATIM'
    ? Object.freeze({ originalText: input.originalText, correctedText: input.originalText, status: 'skipped' })
    : await correctTextWithGemini({
      mode: input.mode,
      originalText: input.originalText,
      textToCorrect: normalization.normalizedText,
      instruction: input.instruction,
    });

  return Object.freeze({
    originalText: input.originalText,
    normalizedText: normalization.normalizedText,
    names,
    topics,
    correction,
    diff: generateTextDiff(input.originalText, correction.correctedText),
  });
}
