import { createHash } from 'node:crypto';
import { TamperDetected } from '../../exceptions/index.js';

/** Fixed chain origin; changing this value requires a versioned chain format migration. */
export const ENTRY_CHAIN_GENESIS = '0000000000000000000000000000000000000000000000000000000000000000';

export interface FinalizedEntryData {
  readonly id: string;
  readonly ownerId: string;
  readonly content: string;
  readonly entryType: string;
  readonly createdAt: Date | string;
}

export interface StoredEntry extends FinalizedEntryData {
  readonly sequence: number;
  readonly previousHash: string;
  readonly hash: string;
}

function isoDate(value: Date | string): string {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('Entry creation date must be valid.');
  return date.toISOString();
}

/** Canonical JSON array v1: fixed field order, UTF-8, UTC ISO timestamps. */
export function canonicalEntryData(entry: FinalizedEntryData, sequence: number, previousHash: string): string {
  if (!entry.id.trim() || !entry.ownerId.trim() || !entry.entryType.trim()) throw new TypeError('Entry id, owner, and type are required.');
  if (typeof entry.content !== 'string') throw new TypeError('Entry content must be a string.');
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new TypeError('Entry sequence must be a positive safe integer.');
  return JSON.stringify([1, entry.id, entry.ownerId, sequence, entry.entryType, entry.content, isoDate(entry.createdAt), previousHash]);
}

export function hashEntry(entry: FinalizedEntryData, sequence: number, previousHash: string): string {
  return createHash('sha256').update(canonicalEntryData(entry, sequence, previousHash), 'utf8').digest('hex');
}

export function makeStoredEntry(entry: FinalizedEntryData, sequence: number, previousHash: string): StoredEntry {
  const createdAt = isoDate(entry.createdAt);
  const data = Object.freeze({ id: entry.id, ownerId: entry.ownerId, content: entry.content, entryType: entry.entryType, createdAt });
  return Object.freeze({ ...data, sequence, previousHash, hash: hashEntry(data, sequence, previousHash) });
}

export function verifyEntryChain(entries: readonly StoredEntry[], checkpoint?: { readonly length: number; readonly headHash: string }): true {
  let previousHash = ENTRY_CHAIN_GENESIS;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    const expectedSequence = index + 1;
    const fail = (reason: string, expectedPreviousHash?: string, actualPreviousHash?: string): never => {
      throw new TamperDetected({ sequence: expectedSequence, entryId: entry.id, reason, expectedPreviousHash, actualPreviousHash });
    };
    if (entry.sequence !== expectedSequence) fail('sequence is missing or out of order');
    if (entry.previousHash !== previousHash) fail('previous hash does not match the preceding entry', previousHash, entry.previousHash);
    let expectedHash: string;
    try { expectedHash = hashEntry(entry, entry.sequence, entry.previousHash); }
    catch { fail('entry data is invalid'); }
    if (entry.hash !== expectedHash!) fail('stored hash does not match immutable entry data');
    previousHash = entry.hash;
  }
  if (checkpoint && entries.length !== checkpoint.length) {
    throw new TamperDetected({ sequence: Math.min(entries.length + 1, checkpoint.length), reason: 'entry is missing from the trusted chain length' });
  }
  if (checkpoint && previousHash !== checkpoint.headHash) {
    throw new TamperDetected({ sequence: Math.max(1, entries.length), reason: 'chain head does not match the trusted checkpoint', expectedPreviousHash: checkpoint.headHash, actualPreviousHash: previousHash });
  }
  return true;
}

/** Useful for deterministic domain tests; production writes use the transactional Prisma adapter. */
export class AppendOnlyEntryStore {
  readonly #entries: StoredEntry[] = [];
  #ownerId: string | undefined;

  append(entry: FinalizedEntryData): StoredEntry {
    if (this.#ownerId !== undefined && this.#ownerId !== entry.ownerId) throw new TypeError('An entry store can contain only one owner chain.');
    const previous = this.#entries.at(-1);
    const stored = makeStoredEntry(entry, this.#entries.length + 1, previous?.hash ?? ENTRY_CHAIN_GENESIS);
    this.#ownerId = entry.ownerId;
    this.#entries.push(stored);
    return Object.freeze({ ...stored });
  }

  read(): readonly StoredEntry[] {
    return Object.freeze(this.#entries.map((entry) => Object.freeze({ ...entry })));
  }

  verify(): true { return verifyEntryChain(this.#entries); }
}
