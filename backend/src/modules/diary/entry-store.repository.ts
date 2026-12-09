import type { Prisma } from '@prisma/client';
import { performance } from 'node:perf_hooks';
import { prisma } from '../../config/prisma.js';
import { ENTRY_CHAIN_GENESIS, makeStoredEntry, type FinalizedEntryData, type StoredEntry, verifyEntryChain } from './entry-store.js';

type Transaction = Prisma.TransactionClient;
export type EntryAppendTiming = (stage: 'owner_lock' | 'chain_read' | 'chain_hash' | 'chain_write', durationMs: number) => void;

/** Locks the owner's row so competing appends for the same chain serialize. */
export async function appendFinalizedEntry(entry: FinalizedEntryData, transaction: Transaction, onTiming?: EntryAppendTiming): Promise<StoredEntry> {
  let startedAt = performance.now();
  await transaction.$queryRaw`SELECT id FROM owners WHERE id = ${entry.ownerId} FOR UPDATE`;
  onTiming?.('owner_lock', performance.now() - startedAt);
  startedAt = performance.now();
  const [owner, chain] = await Promise.all([
    transaction.owner.findUniqueOrThrow({ where: { id: entry.ownerId }, select: { finalizedEntryCount: true, finalizedEntryHead: true } }),
    transaction.finalizedDiaryEntry.findMany({ where: { ownerId: entry.ownerId }, orderBy: { sequence: 'asc' } }),
  ]);
  onTiming?.('chain_read', performance.now() - startedAt);
  verifyEntryChain(chain, { length: owner.finalizedEntryCount, headHash: owner.finalizedEntryHead });
  const last = chain.at(-1);
  const sequence = owner.finalizedEntryCount + 1;
  const previousHash = last?.hash ?? ENTRY_CHAIN_GENESIS;
  startedAt = performance.now();
  const stored = makeStoredEntry(entry, sequence, previousHash);
  onTiming?.('chain_hash', performance.now() - startedAt);
  startedAt = performance.now();
  await transaction.finalizedDiaryEntry.create({ data: stored });
  await transaction.owner.update({ where: { id: entry.ownerId }, data: { finalizedEntryCount: sequence, finalizedEntryHead: stored.hash } });
  onTiming?.('chain_write', performance.now() - startedAt);
  return stored;
}

export async function verifyOwnerEntryChain(ownerId: string): Promise<true> {
  const [owner, rows] = await Promise.all([
    prisma.owner.findUniqueOrThrow({ where: { id: ownerId }, select: { finalizedEntryCount: true, finalizedEntryHead: true } }),
    prisma.finalizedDiaryEntry.findMany({ where: { ownerId }, orderBy: { sequence: 'asc' } }),
  ]);
  return verifyEntryChain(rows, { length: owner.finalizedEntryCount, headHash: owner.finalizedEntryHead });
}
