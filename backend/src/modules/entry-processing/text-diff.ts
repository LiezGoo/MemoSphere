export type TextChangeType = 'added' | 'removed' | 'modified';

export interface TextChange {
  readonly type: TextChangeType;
  readonly original: string;
  readonly corrected: string;
}

export type TextDiff = readonly TextChange[];

type Operation = { readonly type: 'equal' | 'added' | 'removed'; readonly value: string };
const MAX_LCS_CELLS = 4_000_000;
const MAX_DIFF_TOKENS = 2_000;

function tokensOf(text: string): string[] {
  return text.match(/\s+|[^\s]+/gu) ?? [];
}

function replacementDiff(original: string, corrected: string): TextDiff {
  if (original === corrected) return Object.freeze([]);
  const type: TextChangeType = original.length === 0 ? 'added' : corrected.length === 0 ? 'removed' : 'modified';
  return Object.freeze([Object.freeze({ type, original, corrected })]);
}

/** Deterministic token-level diff. Very large inputs fall back to one explicit replacement. */
export function generateTextDiff(original: string, corrected: string): TextDiff {
  if (typeof original !== 'string' || typeof corrected !== 'string') throw new TypeError('Diff inputs must be strings.');
  if (original === corrected) return Object.freeze([]);
  if (!original || !corrected) return replacementDiff(original, corrected);

  const left = tokensOf(original);
  const right = tokensOf(corrected);
  const width = right.length + 1;
  if (left.length > MAX_DIFF_TOKENS || right.length > MAX_DIFF_TOKENS || (left.length + 1) * width > MAX_LCS_CELLS) {
    return replacementDiff(original, corrected);
  }

  const table = new Uint32Array((left.length + 1) * width);
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      const cell = i * width + j;
      table[cell] = left[i] === right[j]
        ? table[(i + 1) * width + j + 1]! + 1
        : Math.max(table[(i + 1) * width + j]!, table[cell + 1]!);
    }
  }

  const operations: Operation[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      operations.push({ type: 'equal', value: left[i]! }); i += 1; j += 1;
    } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) {
      operations.push({ type: 'removed', value: left[i]! }); i += 1;
    } else {
      operations.push({ type: 'added', value: right[j]! }); j += 1;
    }
  }
  while (i < left.length) { operations.push({ type: 'removed', value: left[i]! }); i += 1; }
  while (j < right.length) { operations.push({ type: 'added', value: right[j]! }); j += 1; }

  const changes: TextChange[] = [];
  let removed = '';
  let added = '';
  const flush = () => {
    if (!removed && !added) return;
    const type: TextChangeType = !removed ? 'added' : !added ? 'removed' : 'modified';
    changes.push(Object.freeze({ type, original: removed, corrected: added }));
    removed = '';
    added = '';
  };
  for (const operation of operations) {
    if (operation.type === 'equal') flush();
    else if (operation.type === 'removed') removed += operation.value;
    else added += operation.value;
  }
  flush();
  return Object.freeze(changes);
}
