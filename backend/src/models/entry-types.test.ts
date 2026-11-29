import { describe, expect, it } from 'vitest';
import { DiaryEntry } from './diary-entry.js';
import { Entry } from './entry.js';
import { diaryEntryFromRecord, diaryEntryToCreateRecord, letterOfWishesFromRecord, letterOfWishesToCreateRecord } from './entry-mappers.js';
import { LetterOfWishes } from './letter-of-wishes.js';

const date = new Date('2026-11-29T12:00:00.000Z');

function makeDiaryEntry(overrides: Partial<ConstructorParameters<typeof DiaryEntry>[0]> = {}) {
  return new DiaryEntry({ title: 'A memory', category: 'Family', date, text: 'We shared a meal.', tags: ['family'], ...overrides });
}

function makeLetter(overrides: Partial<ConstructorParameters<typeof LetterOfWishes>[0]> = {}) {
  return new LetterOfWishes({ title: 'For my family', date, text: 'My wishes for you.', ...overrides });
}

describe('Entry subclasses', () => {
  it('gives DiaryEntry the shared date, text, and tags and its schema-specific fields', () => {
    const entry = makeDiaryEntry({ id: 'entry-1', ownerId: 'owner-1' });
    expect(entry).toBeInstanceOf(Entry);
    expect(entry.date.toISOString()).toBe(date.toISOString());
    expect(entry.text).toBe('We shared a meal.');
    expect(entry.tags).toEqual(['family']);
    expect(entry.title).toBe('A memory');
    expect(entry.category).toBe('Family');
    expect(entry.id).toBe('entry-1');
  });

  it('gives LetterOfWishes the shared properties and defaults tags to an empty list', () => {
    const letter = makeLetter({ id: 'letter-1', ownerId: 'owner-1' });
    expect(letter).toBeInstanceOf(Entry);
    expect(letter.date.toISOString()).toBe(date.toISOString());
    expect(letter.text).toBe('My wishes for you.');
    expect(letter.tags).toEqual([]);
    expect(letter.title).toBe('For my family');
  });

  it('calls render, describe, summary, summarize, and readability through a shared Entry collection', () => {
    const entries: Entry[] = [makeDiaryEntry(), makeLetter()];
    const results = entries.map((entry) => ({
      rendered: entry.render(),
      description: entry.describe(),
      summary: entry.summary(),
      readable: entry.checkReadability(),
    }));

    expect(results).toEqual([
      {
        rendered: 'We shared a meal.',
        description: `Diary entry: A memory (${date.toISOString()})`,
        summary: 'We shared a meal.',
        readable: true,
      },
      {
        rendered: 'My wishes for you.',
        description: `Letter of Wishes: For my family (${date.toISOString()})`,
        summary: 'My wishes for you.',
        readable: true,
      },
    ]);
  });

  it('summarizes whitespace compactly and truncates without changing source text', () => {
    const text = 'A   longer\n   memory about summer.';
    const entry = makeDiaryEntry({ text });
    expect(entry.summarize(15)).toBe('A longer mem...');
    expect(entry.text).toBe(text);
  });

  it('keeps date and tag state immutable from caller-held references', () => {
    const sourceDate = new Date(date);
    const sourceTags = ['family'];
    const entry = makeDiaryEntry({ date: sourceDate, tags: sourceTags });
    sourceDate.setUTCFullYear(2030);
    sourceTags.push('changed');
    const returnedDate = entry.date;
    returnedDate.setUTCFullYear(2040);
    const returnedTags = entry.tags as string[];
    expect(() => returnedTags.push('changed')).toThrow();

    expect(entry.date.toISOString()).toBe(date.toISOString());
    expect(entry.tags).toEqual(['family']);
    expect(Object.isFrozen(entry)).toBe(true);
  });

  it('allows empty persisted text but marks it unreadable', () => {
    const diary = makeDiaryEntry({ text: '' });
    const letter = makeLetter({ text: '   ' });
    expect(diary.checkReadability()).toBe(false);
    expect(letter.checkReadability()).toBe(false);
    expect(diary.render()).toBe('');
  });

  it('accepts empty tags, long valid text, and special characters without rewriting them', () => {
    const prefix = '“Mañana,” she said — 東京 🌸\n\t';
    const text = `${prefix}${'x'.repeat(100_000 - prefix.length)}`;
    const entry = makeDiaryEntry({ text, tags: [] });
    expect(entry.tags).toEqual([]);
    expect(entry.render()).toBe(text);
    expect(entry.text).toHaveLength(100_000);
    expect(entry.summarize()).toContain('...');
    expect(entry.checkReadability()).toBe(true);
  });

  it('rejects invalid dates, text types, oversized text, and bad tags', () => {
    expect(() => makeDiaryEntry({ date: new Date('invalid') })).toThrow(/valid date/);
    expect(() => makeDiaryEntry({ text: 42 as unknown as string })).toThrow(/must be a string/);
    expect(() => makeDiaryEntry({ text: 'x'.repeat(100_001) })).toThrow(/100000/);
    expect(() => makeDiaryEntry({ tags: ['  '] })).toThrow(/Entry tag/);
    expect(() => makeDiaryEntry({ tags: ['x'.repeat(51)] })).toThrow(/50 characters/);
    expect(() => makeDiaryEntry({ tags: ['Family', 'family'] })).toThrow(/duplicates/);
  });

  it('validates subclass fields', () => {
    expect(() => makeDiaryEntry({ title: ' ' })).toThrow(/title/);
    expect(() => makeDiaryEntry({ category: ' ' })).toThrow(/category/);
    expect(() => makeLetter({ title: ' ' })).toThrow(/Letter title/);
  });
});

describe('Entry persistence mapping', () => {
  it('maps diary database records to the domain type and back without losing tags', () => {
    const entry = diaryEntryFromRecord({
      id: 'entry-1', ownerId: 'owner-1', title: 'A memory', category: 'Family',
      originalContent: 'We shared a meal.', entryDate: date,
      tags: [{ tag: { name: 'family' } }, { tag: { name: 'summer' } }],
    });
    expect(entry).toBeInstanceOf(DiaryEntry);
    expect(diaryEntryToCreateRecord(entry)).toEqual({
      id: 'entry-1', ownerId: 'owner-1', title: 'A memory', category: 'Family',
      originalContent: 'We shared a meal.', normalizedContent: null, entryDate: date, tagNames: ['family', 'summer'],
    });
  });

  it('maps the existing Letter of Wishes record shape without inventing release metadata', () => {
    const entry = letterOfWishesFromRecord({
      id: 'letter-1', ownerId: 'owner-1', title: 'For my family', content: 'My wishes for you.', createdAt: date,
    });
    expect(letterOfWishesToCreateRecord(entry)).toEqual({
      id: 'letter-1', ownerId: 'owner-1', title: 'For my family', content: 'My wishes for you.', createdAt: date,
    });
    expect(entry.tags).toEqual([]);
  });

  it('refuses to silently discard Letter of Wishes tags absent from the current schema', () => {
    const letter = makeLetter({ ownerId: 'owner-1', tags: ['family'] });
    expect(() => letterOfWishesToCreateRecord(letter)).toThrow(/does not persist tags/);
  });

  it('requires an owner before mapping new entries for persistence', () => {
    expect(() => diaryEntryToCreateRecord(makeDiaryEntry())).toThrow(/ownerId/);
    expect(() => letterOfWishesToCreateRecord(makeLetter())).toThrow(/ownerId/);
  });
});
