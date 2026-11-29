import { AppError, ProviderFailureError } from '../../exceptions/index.js';
import { generateWritingSuggestion, type WritingMode } from '../writing/gemini.provider.js';

export type CorrectionStatus = 'corrected' | 'unchanged' | 'skipped' | 'failed';

export interface CorrectionFailure {
  readonly code: string;
  readonly message: string;
  readonly statusCode: number;
}

export interface GeminiCorrectionInput {
  readonly mode: WritingMode;
  readonly originalText: string;
  readonly textToCorrect: string;
  readonly instruction?: string;
}

export interface GeminiCorrectionResult {
  readonly originalText: string;
  readonly correctedText: string;
  readonly status: CorrectionStatus;
  readonly failure?: CorrectionFailure;
  readonly skipReason?: 'empty-input';
}

/** External, non-pure boundary around MemoSphere's existing Gemini writing provider. */
export async function correctTextWithGemini(input: GeminiCorrectionInput): Promise<GeminiCorrectionResult> {
  if (typeof input.originalText !== 'string' || typeof input.textToCorrect !== 'string') {
    throw new TypeError('Correction input text must be a string.');
  }
  if (!input.textToCorrect.trim()) {
    return Object.freeze({ originalText: input.originalText, correctedText: input.originalText, status: 'skipped', skipReason: 'empty-input' });
  }

  try {
    const correctedText = await generateWritingSuggestion(input.mode, input.textToCorrect, input.instruction);
    if (typeof correctedText !== 'string' || !correctedText.trim()) {
      throw new ProviderFailureError('Gemini returned an empty or invalid suggestion. Your original text is unchanged.');
    }
    return Object.freeze({
      originalText: input.originalText,
      correctedText,
      status: correctedText === input.originalText ? 'unchanged' : 'corrected',
    });
  } catch (error) {
    const safeError = error instanceof AppError
      ? { code: error.code, message: error.message, statusCode: error.statusCode }
      : { code: 'PROVIDER_FAILURE', message: 'Gemini could not process this text. Your original text is unchanged.', statusCode: 502 };
    return Object.freeze({
      originalText: input.originalText,
      correctedText: input.originalText,
      status: 'failed',
      failure: Object.freeze(safeError),
    });
  }
}
