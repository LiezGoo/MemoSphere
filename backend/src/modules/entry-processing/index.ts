export { extractNames, type ExtractedNames } from './name-extraction.js';
export { extractTopics, type ExtractedTopics, type TopicExtractionOptions } from './topic-extraction.js';
export { normalizeEntryText, normalizeText, type NormalizationOutput } from './text-normalization.js';
export { generateTextDiff, type TextChange, type TextChangeType, type TextDiff } from './text-diff.js';
export { correctTextWithGemini, type CorrectionFailure, type CorrectionStatus, type GeminiCorrectionInput, type GeminiCorrectionResult } from './gemini-correction.js';
export { processEntryText, type EntryProcessingInput, type EntryProcessingMode, type EntryProcessingResult } from './pipeline.js';
