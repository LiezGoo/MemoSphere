import type { Vault, VaultAccessGate, VaultEntryIdentity } from './vault.js';
import { requireNonEmptyString } from './validation.js';

export interface OwnerProps<T extends VaultEntryIdentity> {
  id: string;
  userId: string;
  displayName: string;
  vault: Vault<T>;
}

export class Owner<T extends VaultEntryIdentity> {
  readonly id: string;
  readonly userId: string;
  readonly displayName: string;
  readonly #vault: Vault<T>;

  constructor(props: OwnerProps<T>) {
    requireNonEmptyString(props.id, 'Owner id');
    requireNonEmptyString(props.userId, 'Owner userId');
    requireNonEmptyString(props.displayName, 'Owner displayName');
    if (props.displayName.trim().length < 2 || props.displayName.trim().length > 100) {
      throw new TypeError('Owner displayName must contain between 2 and 100 characters.');
    }
    if (!props.vault || props.vault.ownerId !== props.id.trim()) {
      throw new TypeError('Owner must be associated with a vault owned by the same owner id.');
    }
    this.id = props.id.trim();
    this.userId = props.userId.trim();
    this.displayName = props.displayName.trim();
    this.#vault = props.vault;
  }

  storeEntry(entry: T, actingOwnerId: string): void {
    this.#vault.addEntry(entry, actingOwnerId);
  }

  readEntry(entryId: string, requesterId: string, gate: VaultAccessGate): T {
    return this.#vault.readEntry(entryId, requesterId, gate);
  }
}
