import { describe, expect, it } from 'vitest';
import { TamperDetected } from '../../exceptions/index.js';
import { AppendOnlyEntryStore, ENTRY_CHAIN_GENESIS, hashEntry, makeStoredEntry, verifyEntryChain, type StoredEntry } from './entry-store.js';

const data = (id: string, content = `content ${id}`) => ({ id, ownerId: 'owner-1', content, entryType: 'DIARY_ENTRY', createdAt: '2026-11-29T00:00:00.000Z' });

describe('append-only entry chain', () => {
  it('appends with genesis, consecutive positions, and preceding hashes', () => {
    const store = new AppendOnlyEntryStore();
    const first = store.append(data('a'));
    const second = store.append(data('b'));
    expect(first.sequence).toBe(1);
    expect(first.previousHash).toBe(ENTRY_CHAIN_GENESIS);
    expect(second.sequence).toBe(2);
    expect(second.previousHash).toBe(first.hash);
    expect(store.verify()).toBe(true);
  });

  it('hashes canonical inputs deterministically and protects all hashed fields', () => {
    const a = data('a');
    expect(hashEntry(a, 1, ENTRY_CHAIN_GENESIS)).toBe(hashEntry({ ...a, createdAt: new Date(a.createdAt) }, 1, ENTRY_CHAIN_GENESIS));
    expect(hashEntry(a, 1, ENTRY_CHAIN_GENESIS)).not.toBe(hashEntry(data('a', 'changed'), 1, ENTRY_CHAIN_GENESIS));
    expect(hashEntry(a, 1, ENTRY_CHAIN_GENESIS)).not.toBe(hashEntry(a, 1, 'different-parent'));
    expect(hashEntry(a, 1, ENTRY_CHAIN_GENESIS)).not.toBe(hashEntry({ ...a, entryType: 'OTHER' }, 1, ENTRY_CHAIN_GENESIS));
  });

  it('keeps earlier entries unchanged and returned values cannot mutate storage', () => {
    const store = new AppendOnlyEntryStore();
    const first = store.append(data('a'));
    const before = store.read();
    store.append(data('b'));
    expect(store.read()[0]).toEqual(before[0]);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(store.read())).toBe(true);
  });

  it('rejects invalid data and mixing owners in one chain', () => {
    const store = new AppendOnlyEntryStore();
    expect(() => store.append({ ...data(''), id: '' })).toThrow(TypeError);
    store.append(data('a'));
    expect(() => store.append({ ...data('b'), ownerId: 'owner-2' })).toThrow(/one owner chain/u);
    expect(store.read()).toHaveLength(1);
  });

  it.each([
    ['changed', (chain: StoredEntry[]) => { chain[1] = { ...chain[1]!, content: 'tampered' }; }],
    ['removed', (chain: StoredEntry[]) => { chain.splice(1, 1); }],
    ['reordered', (chain: StoredEntry[]) => { [chain[0], chain[1]] = [chain[1]!, chain[0]!]; }],
    ['wrong genesis', (chain: StoredEntry[]) => { chain[0] = { ...chain[0]!, previousHash: 'wrong' }; }],
    ['wrong stored hash', (chain: StoredEntry[]) => { chain[0] = { ...chain[0]!, hash: 'wrong' }; }],
    ['missing sequence', (chain: StoredEntry[]) => { chain[1] = { ...chain[1]!, sequence: 3 }; }],
  ])('detects a %s at the first broken sequence', (name, alter) => {
    const original = [makeStoredEntry(data('a'), 1, ENTRY_CHAIN_GENESIS), makeStoredEntry(data('b'), 2, makeStoredEntry(data('a'), 1, ENTRY_CHAIN_GENESIS).hash)];
    const chain = [...original];
    alter(chain);
    try { verifyEntryChain(chain, { length: 2, headHash: original[1]!.hash }); throw new Error('Expected chain verification to fail'); }
    catch (error) {
      expect(error).toBeInstanceOf(TamperDetected);
      expect((error as TamperDetected).diagnostic.sequence).toBe(name === 'changed' || name === 'removed' || name === 'missing sequence' ? 2 : 1);
      expect((error as Error).message).not.toContain('content a');
    }
  });

  it('accepts an empty chain', () => { expect(verifyEntryChain([])).toBe(true); });

  it('detects removal of the final entry using the trusted head checkpoint', () => {
    const first = makeStoredEntry(data('a'), 1, ENTRY_CHAIN_GENESIS);
    const second = makeStoredEntry(data('b'), 2, first.hash);
    expect(() => verifyEntryChain([first], { length: 2, headHash: second.hash })).toThrow(/sequence 2/u);
  });
});
