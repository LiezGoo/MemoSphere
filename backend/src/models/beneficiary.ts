import { Grant } from './grant.js';
import { Protocol } from './protocol.js';
import { optionalString, requireNonEmptyString } from './validation.js';

export const BENEFICIARY_STATUSES = ['INVITED', 'REGISTERED', 'ACCEPTED', 'VERIFIED', 'SUSPENDED', 'REMOVED', 'DECLINED', 'REVOKED'] as const;
export type BeneficiaryStatus = (typeof BENEFICIARY_STATUSES)[number];

export interface BeneficiaryProps {
  id: string;
  ownerId: string;
  fullName: string;
  email: string;
  relationship?: string | null;
  status?: BeneficiaryStatus;
  protocol: Protocol;
}

/** Domain representation of a trusted person and their single associated protocol. */
export class Beneficiary {
  readonly id: string;
  readonly ownerId: string;
  readonly fullName: string;
  readonly email: string;
  readonly relationship: string | null;
  readonly status: BeneficiaryStatus;
  readonly #protocol: Protocol;

  constructor(props: BeneficiaryProps) {
    requireNonEmptyString(props.id, 'Beneficiary id');
    requireNonEmptyString(props.ownerId, 'Beneficiary ownerId');
    requireNonEmptyString(props.fullName, 'Beneficiary fullName');
    requireNonEmptyString(props.email, 'Beneficiary email');
    optionalString(props.relationship, 'Beneficiary relationship');
    if (props.fullName.trim().length < 2 || props.fullName.trim().length > 100) {
      throw new TypeError('Beneficiary fullName must contain between 2 and 100 characters.');
    }
    if (props.email.trim().length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(props.email.trim())) {
      throw new TypeError('Beneficiary email must be valid and no longer than 255 characters.');
    }
    if (props.relationship && props.relationship.trim().length > 80) {
      throw new TypeError('Beneficiary relationship must be no longer than 80 characters.');
    }
    if (props.status !== undefined && !BENEFICIARY_STATUSES.includes(props.status)) {
      throw new TypeError(`Beneficiary status must be one of: ${BENEFICIARY_STATUSES.join(', ')}.`);
    }
    if (!(props.protocol instanceof Protocol)) throw new TypeError('Beneficiary must have a Protocol instance.');
    if (props.protocol.ownerId !== props.ownerId.trim() || props.protocol.beneficiaryId !== props.id.trim()) {
      throw new TypeError('Protocol owner and beneficiary must match the beneficiary.');
    }

    this.id = props.id.trim();
    this.ownerId = props.ownerId.trim();
    this.fullName = props.fullName.trim();
    this.email = props.email.trim().toLowerCase();
    this.relationship = props.relationship?.trim() || null;
    this.status = props.status ?? 'INVITED';
    this.#protocol = props.protocol;
  }

  addGrant(grant: Grant): void { this.#protocol.addGrant(grant); }
  getGrant(id: string): Grant | undefined { return this.#protocol.getGrant(id); }
  getGrants(): readonly Grant[] { return this.#protocol.getGrants(); }
  get protocolReadOnly(): boolean { return this.#protocol.isReadOnly; }
}
