import { cloneOptionalDate, requireNonEmptyString } from './validation.js';

export interface EntryProps {
  date: Date;
  text: string;
  tags?: readonly string[];
}

/** Shared immutable contract for persisted diary entries and letters. */
export abstract class Entry {
  readonly #date: Date;
  readonly #tags: readonly string[];
  readonly text: string;

  protected constructor(props: EntryProps) {
    const date = cloneOptionalDate(props.date, 'Entry date');
    if (!date) throw new TypeError('Entry date is required.');
    if (typeof props.text !== 'string') throw new TypeError('Entry text must be a string.');
    if (props.text.length > 100_000) throw new TypeError('Entry text must be no longer than 100000 characters.');
    if (!Array.isArray(props.tags ?? [])) throw new TypeError('Entry tags must be an array.');

    const tags = (props.tags ?? []).map((tag) => {
      requireNonEmptyString(tag, 'Entry tag');
      if (tag.trim().length > 50) throw new TypeError('Entry tags must be no longer than 50 characters.');
      return tag.trim();
    });
    const normalizedTags = tags.map((tag) => tag.toLocaleLowerCase('en-US'));
    if (new Set(normalizedTags).size !== normalizedTags.length) throw new TypeError('Entry tags cannot contain duplicates.');

    this.#date = date;
    this.#tags = Object.freeze(tags);
    this.text = props.text;
  }

  abstract readonly title: string;
  protected abstract get typeLabel(): string;

  get date(): Date { return new Date(this.#date); }
  get tags(): readonly string[] { return Object.freeze([...this.#tags]); }

  render(): string { return this.text; }

  summary(maxLength = 180): string { return this.summarize(maxLength); }

  describe(): string {
    return `${this.typeLabel}: ${this.title} (${this.#date.toISOString()})`;
  }

  summarize(maxLength = 180): string {
    if (!Number.isInteger(maxLength) || maxLength < 1) throw new TypeError('Summary length must be a positive integer.');
    const compact = this.render().replace(/\s+/gu, ' ').trim();
    if (compact.length <= maxLength) return compact;
    if (maxLength <= 3) return '.'.repeat(maxLength);
    return `${compact.slice(0, maxLength - 3).trimEnd()}...`;
  }

  /** Basic content check only; this is not a linguistic readability score. */
  checkReadability(): boolean {
    const rendered = this.render();
    return rendered.trim().length > 0 && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(rendered);
  }
}
