import { Grant } from './grant.js';
import { cloneOptionalDate, optionalString, requireNonEmptyString } from './validation.js';

export interface ProtocolProps {
  id: string;
  ownerId: string;
  beneficiaryId: string;
  name: string;
  description?: string | null;
  grants?: readonly Grant[];
  frozenAt?: Date | null;
}

function copyGrant(grant: Grant): Grant {
  return new Grant({
    id: grant.id,
    ownerId: grant.ownerId,
    beneficiaryId: grant.beneficiaryId,
    policyId: grant.policyId,
    status: grant.status,
    allowedActions: grant.allowedActions,
    startsAt: grant.startsAt,
    expiresAt: grant.expiresAt,
  });
}

/** A protocol belongs to one owner and one registered beneficiary. */
export class Protocol {
  readonly id: string;
  readonly ownerId: string;
  readonly beneficiaryId: string;
  readonly name: string;
  readonly description: string | null;
  readonly #grants = new Map<string, Grant>();
  #frozenAt: Date | null;

  constructor(props: ProtocolProps) {
    requireNonEmptyString(props.id, 'Protocol id');
    requireNonEmptyString(props.ownerId, 'Protocol ownerId');
    requireNonEmptyString(props.beneficiaryId, 'Protocol beneficiaryId');
    requireNonEmptyString(props.name, 'Protocol name');
    if (props.name.trim().length > 150) throw new TypeError('Protocol name must be no longer than 150 characters.');
    optionalString(props.description, 'Protocol description');
    const frozenAt = cloneOptionalDate(props.frozenAt, 'Protocol frozenAt');

    this.id = props.id.trim();
    this.ownerId = props.ownerId.trim();
    this.beneficiaryId = props.beneficiaryId.trim();
    this.name = props.name.trim();
    this.description = props.description?.trim() || null;
    this.#frozenAt = null;
    for (const grant of props.grants ?? []) this.addGrant(grant);
    this.#frozenAt = frozenAt;
  }

  get frozenAt(): Date | null { return this.#frozenAt ? new Date(this.#frozenAt) : null; }
  get isReadOnly(): boolean { return this.#frozenAt !== null; }

  addGrant(grant: Grant): void {
    if (this.isReadOnly) throw new Error('Protocol is read-only after the death trigger.');
    if (!(grant instanceof Grant)) throw new TypeError('Protocol grants must be Grant instances.');
    if (grant.ownerId !== this.ownerId || grant.beneficiaryId !== this.beneficiaryId) {
      throw new TypeError('Grant owner and beneficiary must match the protocol.');
    }
    if (this.#grants.has(grant.id)) throw new Error(`Grant ${grant.id} already exists in this protocol.`);
    this.#grants.set(grant.id, copyGrant(grant));
  }

  getGrant(id: string): Grant | undefined {
    requireNonEmptyString(id, 'Grant id');
    const grant = this.#grants.get(id);
    return grant ? copyGrant(grant) : undefined;
  }

  getGrants(): readonly Grant[] {
    return Object.freeze([...this.#grants.values()].map(copyGrant));
  }

  freeze(at: Date = new Date()): void {
    if (!(at instanceof Date) || Number.isNaN(at.getTime())) throw new TypeError('Protocol freeze time must be a valid date.');
    if (!this.#frozenAt) this.#frozenAt = new Date(at.getTime());
  }
}
