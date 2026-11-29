export type ExtractedTopics = readonly string[];

const stopWords: readonly string[] = Object.freeze([
  'about', 'after', 'again', 'also', 'although', 'always', 'and', 'are', 'because', 'been', 'before', 'being', 'between',
  'but', 'could', 'did', 'does', 'doing', 'during', 'each', 'for', 'from', 'get', 'got', 'had', 'has', 'have', 'her',
  'here', 'him', 'his', 'how', 'into', 'its', 'just', 'kanina', 'kami', 'kayo', 'ko', 'lang', 'like', 'mga', 'more',
  'most', 'much', 'must', 'namin', 'natin', 'nila', 'nito', 'niya', 'not', 'our', 'out', 'over', 'pero', 'please',
  'really', 'said', 'she', 'should', 'some', 'than', 'that', 'their', 'them', 'there', 'these', 'they', 'this', 'those',
  'through', 'too', 'under', 'very', 'was', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'with', 'would',
  'you', 'your', 'akin', 'iyong', 'iyong', 'siya', 'sila', 'ito', 'iyon', 'ang', 'mga', 'sa', 'ng', 'ni', 'kay', 'para',
]);

export interface TopicExtractionOptions {
  readonly limit?: number;
}

/** Extract frequent non-stopword terms locally; this is keyword extraction, not semantic classification. */
export function extractTopics(text: string, options: TopicExtractionOptions = {}): ExtractedTopics {
  if (typeof text !== 'string') throw new TypeError('Text for topic extraction must be a string.');
  const limit = options.limit ?? 8;
  if (!Number.isInteger(limit) || limit < 1) throw new TypeError('Topic limit must be a positive integer.');

  const stopWordSet = new Set(stopWords);
  const counts = new Map<string, { count: number; firstSeen: number }>();
  const tokens = text.normalize('NFKC').match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) ?? [];
  tokens.forEach((raw, firstSeen) => {
    const term = raw.toLocaleLowerCase('en-US').replace(/^['’\-]+|['’\-]+$/gu, '');
    if (term.length < 3 || stopWordSet.has(term) || /^\d+$/u.test(term)) return;
    const current = counts.get(term);
    counts.set(term, { count: (current?.count ?? 0) + 1, firstSeen: current?.firstSeen ?? firstSeen });
  });

  const topics = [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[1].firstSeen - b[1].firstSeen)
    .slice(0, limit)
    .map(([term]) => term);
  return Object.freeze(topics);
}
