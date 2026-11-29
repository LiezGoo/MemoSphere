import { requireNonEmptyString } from './validation.js';

export interface VaultEntryIdentity {
  readonly id: string;
  readonly ownerId: string;
}

export interface VaultAccessGate {
  canRead(input: { ownerId: string; requesterId: string; entryId: string }): boolean;
}

/**
 * Append-only, owner-scoped in-memory vault aggregate.
 * Backend authorization must supply a trusted gate; this class is not an auth boundary.
 */
export class Vault<T extends VaultEntryIdentity> {
  readonly id: string;
  readonly ownerId: string;
  readonly #contents = new Map<string, T>();

  constructor(id: string, ownerId: string) {
    requireNonEmptyString(id, 'Vault id');
    requireNonEmptyString(ownerId, 'Vault ownerId');
    this.id = id.trim();
    this.ownerId = ownerId.trim();
  }

  addEntry(entry: T, actingOwnerId: string): void {
    requireNonEmptyString(actingOwnerId, 'Acting owner id');
    this.assertOwner(actingOwnerId);
    if (!entry || typeof entry !== 'object') throw new TypeError('Vault entry must be an object.');
    requireNonEmptyString(entry.id, 'Vault entry id');
    requireNonEmptyString(entry.ownerId, 'Vault entry ownerId');
    if (entry.ownerId !== this.ownerId) throw new Error('An entry cannot be added to another owner’s vault.');
    if (this.#contents.has(entry.id)) throw new Error(`Vault entry ${entry.id} already exists.`);
    this.#contents.set(entry.id, this.copy(entry));
  }

  readEntry(entryId: string, requesterId: string, gate: VaultAccessGate): T {
    requireNonEmptyString(entryId, 'Vault entry id');
    requireNonEmptyString(requesterId, 'Requester id');
    if (!gate || typeof gate.canRead !== 'function') throw new TypeError('A valid access gate is required.');
    if (gate.canRead({ ownerId: this.ownerId, requesterId, entryId }) !== true) throw new Error('Vault access denied.');
    const entry = this.#contents.get(entryId);
    if (!entry) throw new Error('Vault entry not found.');
    return this.copy(entry);
  }

  private assertOwner(actingOwnerId: string): void {
    if (actingOwnerId !== this.ownerId) throw new Error('Only the vault owner may add an entry.');
  }

  private copy<V>(value: V): V {
    try {
      return structuredClone(value);
    } catch {
      throw new TypeError('Vault entries must contain cloneable data.');
    }
  }
}
