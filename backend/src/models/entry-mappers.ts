import { DiaryEntry } from './diary-entry.js';
import { LetterOfWishes } from './letter-of-wishes.js';

export interface DiaryEntryRecord {
  id: string;
  ownerId: string;
  title: string;
  category: string;
  originalContent: string;
  normalizedContent?: string | null;
  entryDate: Date;
  tags?: readonly { tag: { name: string } }[];
}

export interface LetterOfWishesRecord {
  id: string;
  ownerId: string;
  title: string;
  content: string;
  createdAt: Date;
}

export interface DiaryEntryCreateRecord {
  id?: string;
  ownerId: string;
  title: string;
  category: string;
  originalContent: string;
  normalizedContent: string | null;
  entryDate: Date;
  tagNames: readonly string[];
}

export interface LetterOfWishesCreateRecord {
  id?: string;
  ownerId: string;
  title: string;
  content: string;
  createdAt: Date;
}

export function diaryEntryFromRecord(record: DiaryEntryRecord): DiaryEntry {
  return new DiaryEntry({
    id: record.id,
    ownerId: record.ownerId,
    title: record.title,
    category: record.category,
    date: record.entryDate,
    text: record.originalContent,
    normalizedText: record.normalizedContent,
    tags: record.tags?.map(({ tag }) => tag.name) ?? [],
  });
}

export function letterOfWishesFromRecord(record: LetterOfWishesRecord): LetterOfWishes {
  return new LetterOfWishes({
    id: record.id,
    ownerId: record.ownerId,
    title: record.title,
    date: record.createdAt,
    text: record.content,
    tags: [],
  });
}

export function diaryEntryToCreateRecord(entry: DiaryEntry): DiaryEntryCreateRecord {
  if (!entry.ownerId) throw new TypeError('A diary entry ownerId is required for persistence.');
  return {
    ...(entry.id ? { id: entry.id } : {}),
    ownerId: entry.ownerId,
    title: entry.title,
    category: entry.category,
    originalContent: entry.text,
    normalizedContent: entry.normalizedText,
    entryDate: entry.date,
    tagNames: entry.tags,
  };
}

export function letterOfWishesToCreateRecord(entry: LetterOfWishes): LetterOfWishesCreateRecord {
  if (!entry.ownerId) throw new TypeError('A letter ownerId is required for persistence.');
  if (entry.tags.length > 0) throw new TypeError('The current Letter of Wishes schema does not persist tags.');
  return {
    ...(entry.id ? { id: entry.id } : {}),
    ownerId: entry.ownerId,
    title: entry.title,
    content: entry.text,
    createdAt: entry.date,
  };
}
