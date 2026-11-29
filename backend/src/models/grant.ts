import { cloneOptionalDate, requireNonEmptyString } from './validation.js';

export const GRANT_STATUSES = ['ACTIVE', 'DISABLED', 'EXPIRED'] as const;
export type GrantStatus = (typeof GRANT_STATUSES)[number];
export const GRANT_ACCESS_LEVELS = ['existence', 'summary', 'full'] as const;
export type GrantAccessLevel = (typeof GRANT_ACCESS_LEVELS)[number];

export interface GrantProps {
  id: string;
  ownerId: string;
  beneficiaryId: string;
  policyId?: string | null;
  status?: GrantStatus;
  allowedActions: readonly GrantAccessLevel[];
  startsAt?: Date | null;
  expiresAt?: Date | null;
}

/** Domain representation of a persisted grant record. */
export class Grant {
  readonly id: string;
  readonly ownerId: string;
  readonly beneficiaryId: string;
  readonly policyId: string | null;
  readonly status: GrantStatus;
  readonly allowedActions: readonly GrantAccessLevel[];
  readonly #startsAt: Date | null;
  readonly #expiresAt: Date | null;

  constructor(props: GrantProps) {
    requireNonEmptyString(props.id, 'Grant id');
    requireNonEmptyString(props.ownerId, 'Grant ownerId');
    requireNonEmptyString(props.beneficiaryId, 'Grant beneficiaryId');
    if (props.policyId !== undefined && props.policyId !== null) requireNonEmptyString(props.policyId, 'Grant policyId');
    if (props.status !== undefined && !GRANT_STATUSES.includes(props.status)) {
      throw new TypeError(`Grant status must be one of: ${GRANT_STATUSES.join(', ')}.`);
    }
    if (!Array.isArray(props.allowedActions) || props.allowedActions.length === 0) {
      throw new TypeError('Grant allowedActions must contain at least one permission.');
    }
    for (const action of props.allowedActions) {
      requireNonEmptyString(action, 'Grant permission');
      if (!GRANT_ACCESS_LEVELS.includes(action as GrantAccessLevel)) {
        throw new TypeError(`Grant permission must be one of: ${GRANT_ACCESS_LEVELS.join(', ')}.`);
      }
    }
    const startsAt = cloneOptionalDate(props.startsAt, 'Grant startsAt');
    const expiresAt = cloneOptionalDate(props.expiresAt, 'Grant expiresAt');
    if (startsAt && expiresAt && expiresAt <= startsAt) {
      throw new TypeError('Grant expiresAt must be later than startsAt.');
    }

    this.id = props.id.trim();
    this.ownerId = props.ownerId.trim();
    this.beneficiaryId = props.beneficiaryId.trim();
    this.policyId = props.policyId?.trim() || null;
    this.status = props.status ?? 'ACTIVE';
    this.allowedActions = Object.freeze([...props.allowedActions]);
    this.#startsAt = startsAt;
    this.#expiresAt = expiresAt;
    Object.freeze(this);
  }

  get startsAt(): Date | null { return this.#startsAt ? new Date(this.#startsAt) : null; }
  get expiresAt(): Date | null { return this.#expiresAt ? new Date(this.#expiresAt) : null; }

  isActiveAt(at: Date = new Date()): boolean {
    if (!(at instanceof Date) || Number.isNaN(at.getTime())) throw new TypeError('Check time must be a valid date.');
    return this.status === 'ACTIVE'
      && (!this.#startsAt || this.#startsAt <= at)
      && (!this.#expiresAt || this.#expiresAt > at);
  }
}
