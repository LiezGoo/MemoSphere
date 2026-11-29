import { describe, expect, it, vi } from 'vitest';
import { Beneficiary } from './beneficiary.js';
import { Grant } from './grant.js';
import { Owner } from './owner.js';
import { Protocol } from './protocol.js';
import { Vault, type VaultAccessGate } from './vault.js';

type TestEntry = { id: string; ownerId: string; title: string; content: string; tags: string[] };

function makeEntry(id = 'entry-1', ownerId = 'owner-1'): TestEntry {
  return { id, ownerId, title: 'A memory', content: 'Original words', tags: ['family'] };
}

function makeGrant(id = 'grant-1', ownerId = 'owner-1', beneficiaryId = 'beneficiary-1') {
  return new Grant({ id, ownerId, beneficiaryId, allowedActions: ['summary'] });
}

function makeProtocol(ownerId = 'owner-1', beneficiaryId = 'beneficiary-1', grants: Grant[] = []) {
  return new Protocol({ id: `protocol-${beneficiaryId}`, ownerId, beneficiaryId, name: 'Legacy access', grants });
}

describe('Grant', () => {
  it('stores a valid grant as an immutable snapshot of its permissions and dates', () => {
    const startsAt = new Date('2040-01-01T00:00:00.000Z');
    const actions: Grant['allowedActions'][number][] = ['existence', 'summary'];
    const grant = new Grant({ id: 'grant-1', ownerId: 'owner-1', beneficiaryId: 'beneficiary-1', allowedActions: actions, startsAt });

    actions.push('full');
    startsAt.setUTCFullYear(2050);
    expect(grant.allowedActions).toEqual(['existence', 'summary']);
    expect(grant.startsAt?.toISOString()).toBe('2040-01-01T00:00:00.000Z');
    expect(grant.isActiveAt(new Date('2041-01-01T00:00:00.000Z'))).toBe(true);
  });

  it('rejects missing identifiers, empty permissions, invalid status, and invalid date ranges', () => {
    expect(() => new Grant({ id: '', ownerId: 'o', beneficiaryId: 'b', allowedActions: ['summary'] })).toThrow(/id/);
    expect(() => new Grant({ id: 'g', ownerId: 'o', beneficiaryId: 'b', allowedActions: [] })).toThrow(/at least one/);
    expect(() => new Grant({ id: 'g', ownerId: 'o', beneficiaryId: 'b', allowedActions: [' ' as Grant['allowedActions'][number]] })).toThrow(/permission/);
    expect(() => new Grant({ id: 'g', ownerId: 'o', beneficiaryId: 'b', allowedActions: ['delete' as Grant['allowedActions'][number]] })).toThrow(/must be one of/);
    expect(() => new Grant({ id: 'g', ownerId: 'o', beneficiaryId: 'b', allowedActions: ['summary'], status: 'INVALID' as Grant['status'] })).toThrow(/status/);
    expect(() => new Grant({ id: 'g', ownerId: 'o', beneficiaryId: 'b', allowedActions: ['summary'], startsAt: new Date('2041-01-01'), expiresAt: new Date('2040-01-01') })).toThrow(/later/);
  });

  it('honors disabled and expired grants and rejects invalid check times', () => {
    expect(new Grant({ id: 'g1', ownerId: 'o', beneficiaryId: 'b', allowedActions: ['summary'], status: 'DISABLED' }).isActiveAt()).toBe(false);
    expect(new Grant({ id: 'g2', ownerId: 'o', beneficiaryId: 'b', allowedActions: ['summary'], expiresAt: new Date('2020-01-01') }).isActiveAt(new Date('2021-01-01'))).toBe(false);
    expect(() => makeGrant().isActiveAt(new Date('invalid'))).toThrow(/valid date/);
  });
});

describe('Protocol', () => {
  it('holds matching Grant objects and returns independent grant snapshots', () => {
    const protocol = makeProtocol('owner-1', 'beneficiary-1');
    const grant = makeGrant();
    protocol.addGrant(grant);

    expect(protocol.getGrant(grant.id)?.allowedActions).toEqual(['summary']);
    const grants = protocol.getGrants();
    expect(grants).toHaveLength(1);
    expect(Object.isFrozen(grants)).toBe(true);
    expect(grants[0]).not.toBe(grant);
    expect(() => protocol.addGrant(makeGrant())).toThrow(/already exists/);
    expect(() => protocol.addGrant(makeGrant('foreign', 'other-owner'))).toThrow(/must match/);
    expect(() => protocol.addGrant({} as Grant)).toThrow(/Grant instances/);
  });

  it('becomes read-only when frozen and preserves its first freeze time', () => {
    const protocol = makeProtocol();
    protocol.freeze(new Date('2040-01-01T00:00:00.000Z'));
    protocol.freeze(new Date('2050-01-01T00:00:00.000Z'));
    expect(protocol.isReadOnly).toBe(true);
    expect(protocol.frozenAt?.toISOString()).toBe('2040-01-01T00:00:00.000Z');
    expect(() => protocol.addGrant(makeGrant())).toThrow(/read-only/);
  });

  it('validates construction and initial grants', () => {
    expect(() => new Protocol({ id: 'p', ownerId: 'o', beneficiaryId: 'b', name: 'P', grants: [makeGrant()] })).toThrow(/must match/);
    expect(() => new Protocol({ id: 'p', ownerId: 'o', beneficiaryId: 'b', name: 'P', frozenAt: new Date('invalid') })).toThrow(/valid date/);
  });
});

describe('Beneficiary', () => {
  it('holds its matching Protocol and delegates controlled grant access', () => {
    const protocol = makeProtocol();
    const beneficiary = new Beneficiary({ id: 'beneficiary-1', ownerId: 'owner-1', fullName: 'Mara Reyes', email: 'MARA@example.test', protocol });
    const grant = makeGrant();
    beneficiary.addGrant(grant);

    expect(beneficiary.email).toBe('mara@example.test');
    expect(beneficiary.getGrant(grant.id)?.id).toBe(grant.id);
    expect(beneficiary.getGrants()).toHaveLength(1);
  });

  it('rejects missing attributes, invalid email, and unrelated protocols', () => {
    expect(() => new Beneficiary({ id: 'b', ownerId: 'o', fullName: 'Mara', email: 'bad', protocol: makeProtocol('o', 'b') })).toThrow(/email/);
    expect(() => new Beneficiary({ id: 'b', ownerId: 'o', fullName: 'Mara', email: 'mara@example.test', protocol: makeProtocol('other', 'b') })).toThrow(/must match/);
    expect(() => new Beneficiary({ id: 'b', ownerId: 'o', fullName: 'Mara', email: 'mara@example.test', protocol: {} as Protocol })).toThrow(/Protocol instance/);
  });
});

describe('Vault', () => {
  const allowGate: VaultAccessGate = { canRead: () => true };

  it('stores a defensive copy and returns a defensive copy only after gate approval', () => {
    const vault = new Vault<TestEntry>('vault-1', 'owner-1');
    const entry = makeEntry();
    vault.addEntry(entry, 'owner-1');
    entry.content = 'Changed outside';

    const result = vault.readEntry('entry-1', 'beneficiary-1', allowGate);
    expect(result.content).toBe('Original words');
    result.tags.push('changed outside');
    expect(vault.readEntry('entry-1', 'beneficiary-1', allowGate).tags).toEqual(['family']);
    expect(Object.getOwnPropertyNames(vault)).not.toContain('#contents');
    expect('contents' in vault).toBe(false);
  });

  it('denies reads unless the gate permits them and does not return missing entries', () => {
    const vault = new Vault<TestEntry>('vault-1', 'owner-1');
    vault.addEntry(makeEntry(), 'owner-1');
    const denyGate = { canRead: vi.fn(() => false) };
    expect(() => vault.readEntry('entry-1', 'stranger', denyGate)).toThrow(/denied/);
    expect(denyGate.canRead).toHaveBeenCalledWith({ ownerId: 'owner-1', requesterId: 'stranger', entryId: 'entry-1' });
    expect(() => vault.readEntry('missing', 'owner-1', allowGate)).toThrow(/not found/);
    expect(() => vault.readEntry('entry-1', 'owner-1', null as unknown as VaultAccessGate)).toThrow(/access gate/);
  });

  it('is append-only, owner-scoped, and leaves contents unchanged after invalid additions', () => {
    const vault = new Vault<TestEntry>('vault-1', 'owner-1');
    vault.addEntry(makeEntry(), 'owner-1');
    expect(() => vault.addEntry(makeEntry('entry-2'), 'another-owner')).toThrow(/Only the vault owner/);
    expect(() => vault.addEntry(makeEntry('entry-3', 'another-owner'), 'owner-1')).toThrow(/another owner/);
    expect(() => vault.addEntry(makeEntry(), 'owner-1')).toThrow(/already exists/);
    expect(() => vault.addEntry({ id: '', ownerId: 'owner-1' } as TestEntry, 'owner-1')).toThrow(/entry id/);
    expect(vault.readEntry('entry-1', 'owner-1', allowGate).content).toBe('Original words');
    expect('updateEntry' in vault).toBe(false);
    expect('removeEntry' in vault).toBe(false);
  });

  it('does not share mutable contents between separate owners', () => {
    const first = new Vault<TestEntry>('vault-1', 'owner-1');
    const second = new Vault<TestEntry>('vault-2', 'owner-2');
    first.addEntry(makeEntry(), 'owner-1');
    expect(() => second.readEntry('entry-1', 'owner-2', allowGate)).toThrow(/not found/);
  });
});

describe('Owner', () => {
  it('holds its own Vault and delegates append and gate-protected read operations', () => {
    const vault = new Vault<TestEntry>('vault-1', 'owner-1');
    const owner = new Owner({ id: 'owner-1', userId: 'user-1', displayName: 'Owner One', vault });
    owner.storeEntry(makeEntry(), 'owner-1');
    expect(owner.readEntry('entry-1', 'owner-1', { canRead: ({ requesterId }) => requesterId === 'owner-1' }).content).toBe('Original words');
  });

  it('rejects invalid identity and a Vault belonging to another owner', () => {
    expect(() => new Owner({ id: 'owner-1', userId: 'user-1', displayName: 'Owner', vault: new Vault('vault-2', 'owner-2') })).toThrow(/same owner id/);
    expect(() => new Owner({ id: '', userId: 'user-1', displayName: 'Owner', vault: new Vault('vault-1', 'owner-1') })).toThrow(/Owner id/);
    expect(() => new Owner({ id: 'owner-1', userId: 'user-1', displayName: 'x', vault: new Vault('vault-1', 'owner-1') })).toThrow(/between 2 and 100/);
  });
});
