import { Entry, type EntryProps } from './entry.js';
import { requireNonEmptyString } from './validation.js';

export interface DiaryEntryProps extends EntryProps {
  id?: string;
  ownerId?: string;
  title: string;
  category: string;
  normalizedText?: string | null;
}

export class DiaryEntry extends Entry {
  readonly id: string | null;
  readonly ownerId: string | null;
  readonly title: string;
  readonly category: string;
  readonly normalizedText: string | null;

  constructor(props: DiaryEntryProps) {
    super(props);
    if (props.id !== undefined) requireNonEmptyString(props.id, 'Diary entry id');
    if (props.ownerId !== undefined) requireNonEmptyString(props.ownerId, 'Diary entry ownerId');
    requireNonEmptyString(props.title, 'Diary entry title');
    requireNonEmptyString(props.category, 'Diary entry category');
    if (props.normalizedText !== undefined && props.normalizedText !== null && typeof props.normalizedText !== 'string') {
      throw new TypeError('Diary entry normalizedText must be a string when provided.');
    }
    if ((props.normalizedText?.length ?? 0) > 100_000) throw new TypeError('Diary entry normalizedText must be no longer than 100000 characters.');
    if (props.title.trim().length > 200) throw new TypeError('Diary entry title must be no longer than 200 characters.');
    if (props.category.trim().length > 80) throw new TypeError('Diary entry category must be no longer than 80 characters.');
    this.id = props.id?.trim() ?? null;
    this.ownerId = props.ownerId?.trim() ?? null;
    this.title = props.title.trim();
    this.category = props.category.trim();
    this.normalizedText = props.normalizedText ?? null;
    Object.freeze(this);
  }

  protected get typeLabel(): string { return 'Diary entry'; }
  render(): string { return this.normalizedText ?? this.text; }
}
