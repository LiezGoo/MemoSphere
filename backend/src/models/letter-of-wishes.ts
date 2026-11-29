import { Entry, type EntryProps } from './entry.js';
import { requireNonEmptyString } from './validation.js';

export interface LetterOfWishesProps extends EntryProps {
  id?: string;
  ownerId?: string;
  title: string;
}

/** Letter content is separate from its release policy and recipient. */
export class LetterOfWishes extends Entry {
  readonly id: string | null;
  readonly ownerId: string | null;
  readonly title: string;

  constructor(props: LetterOfWishesProps) {
    super({ ...props, tags: props.tags ?? [] });
    if (props.id !== undefined) requireNonEmptyString(props.id, 'Letter id');
    if (props.ownerId !== undefined) requireNonEmptyString(props.ownerId, 'Letter ownerId');
    requireNonEmptyString(props.title, 'Letter title');
    if (props.title.trim().length > 200) throw new TypeError('Letter title must be no longer than 200 characters.');
    this.id = props.id?.trim() ?? null;
    this.ownerId = props.ownerId?.trim() ?? null;
    this.title = props.title.trim();
    Object.freeze(this);
  }

  protected get typeLabel(): string { return 'Letter of Wishes'; }
}
