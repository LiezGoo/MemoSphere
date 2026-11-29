import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { ENTRY_CHAIN_GENESIS, makeStoredEntry, type FinalizedEntryData, type StoredEntry, verifyEntryChain } from './entry-store.js';

type Transaction = Prisma.TransactionClient;

/** Locks the owner's row so competing appends for the same chain serialize. */
export async function appendFinalizedEntry(entry: FinalizedEntryData, transaction: Transaction): Promise<StoredEntry> {
  await transaction.$queryRaw`SELECT id FROM owners WHERE id = ${entry.ownerId} FOR UPDATE`;
  const [owner, chain] = await Promise.all([
    transaction.owner.findUniqueOrThrow({ where: { id: entry.ownerId }, select: { finalizedEntryCount: true, finalizedEntryHead: true } }),
    transaction.finalizedDiaryEntry.findMany({ where: { ownerId: entry.ownerId }, orderBy: { sequence: 'asc' } }),
  ]);
  verifyEntryChain(chain, { length: owner.finalizedEntryCount, headHash: owner.finalizedEntryHead });
  const last = chain.at(-1);
  const sequence = owner.finalizedEntryCount + 1;
  const previousHash = last?.hash ?? ENTRY_CHAIN_GENESIS;
  const stored = makeStoredEntry(entry, sequence, previousHash);
  await transaction.finalizedDiaryEntry.create({ data: stored });
  await transaction.owner.update({ where: { id: entry.ownerId }, data: { finalizedEntryCount: sequence, finalizedEntryHead: stored.hash } });
  return stored;
}

export async function verifyOwnerEntryChain(ownerId: string): Promise<true> {
  const [owner, rows] = await Promise.all([
    prisma.owner.findUniqueOrThrow({ where: { id: ownerId }, select: { finalizedEntryCount: true, finalizedEntryHead: true } }),
    prisma.finalizedDiaryEntry.findMany({ where: { ownerId }, orderBy: { sequence: 'asc' } }),
  ]);
  return verifyEntryChain(rows, { length: owner.finalizedEntryCount, headHash: owner.finalizedEntryHead });
}
