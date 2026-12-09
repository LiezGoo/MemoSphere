import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  beneficiaryFindFirst: vi.fn(),
  beneficiaryFindFirstOrThrow: vi.fn(),
  beneficiaryUpdate: vi.fn(),
  legacyPolicyFindMany: vi.fn(),
  legacyPolicyUpdateMany: vi.fn(),
  accessPolicyUpdateMany: vi.fn(),
  grantUpdateMany: vi.fn(),
  releaseTokenUpdateMany: vi.fn(),
  emailOutboxUpdateMany: vi.fn(),
  legacyAuditCreate: vi.fn(),
  accessAuditCreate: vi.fn(),
}));

const transaction = {
  beneficiary: { findFirst: db.beneficiaryFindFirst, findFirstOrThrow: db.beneficiaryFindFirstOrThrow, update: db.beneficiaryUpdate },
  legacyPolicy: { findMany: db.legacyPolicyFindMany, updateMany: db.legacyPolicyUpdateMany },
  accessPolicy: { updateMany: db.accessPolicyUpdateMany },
  grant: { updateMany: db.grantUpdateMany },
  legacyReleaseToken: { updateMany: db.releaseTokenUpdateMany },
  emailOutbox: { updateMany: db.emailOutboxUpdateMany },
  legacyAuditLog: { create: db.legacyAuditCreate },
  accessAuditLog: { create: db.accessAuditCreate },
};

vi.mock('../../config/prisma.js', () => ({
  prisma: {
    $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction)),
  },
}));

import { changeBeneficiaryAccessStatus } from './beneficiary-access.service.js';

beforeEach(() => {
  vi.clearAllMocks();
  db.beneficiaryFindFirst.mockResolvedValue({ id: 'beneficiary-a', status: 'ACCEPTED' });
  db.beneficiaryFindFirstOrThrow.mockResolvedValue({ id: 'beneficiary-a', status: 'REMOVED' });
  db.beneficiaryUpdate.mockResolvedValue({ id: 'beneficiary-a', status: 'REMOVED' });
  db.legacyPolicyFindMany.mockResolvedValue([{ id: 'policy-a' }]);
  db.legacyPolicyUpdateMany.mockResolvedValue({ count: 1 });
  db.accessPolicyUpdateMany.mockResolvedValue({ count: 1 });
  db.grantUpdateMany.mockResolvedValue({ count: 1 });
  db.releaseTokenUpdateMany.mockResolvedValue({ count: 1 });
  db.emailOutboxUpdateMany.mockResolvedValue({ count: 1 });
  db.legacyAuditCreate.mockResolvedValue({});
  db.accessAuditCreate.mockResolvedValue({});
});

describe('changeBeneficiaryAccessStatus', () => {
  it('removes the relationship and revokes every associated access path without deleting history', async () => {
    await changeBeneficiaryAccessStatus({
      ownerId: 'owner-a',
      beneficiaryId: 'beneficiary-a',
      actorUserId: 'user-a',
      ip: '192.0.2.10',
      status: 'REMOVED',
    });

    expect(db.beneficiaryFindFirst).toHaveBeenCalledWith({
      where: { id: 'beneficiary-a', ownerId: 'owner-a' },
      select: { id: true, status: true },
    });
    expect(db.beneficiaryUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'beneficiary-a' },
      data: { status: 'REMOVED', invitationTokenHash: null },
    }));
    expect(db.legacyPolicyUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ownerId: 'owner-a', beneficiaryId: 'beneficiary-a', status: { in: ['DRAFT', 'ACTIVE', 'PAUSED', 'RELEASED'] } },
      data: expect.objectContaining({ status: 'REVOKED', activeScopeKey: null, releaseReadyAt: null, releaseRequestedAt: null }),
    }));
    expect(db.accessPolicyUpdateMany).toHaveBeenCalledWith({
      where: { ownerId: 'owner-a', beneficiaryId: 'beneficiary-a', status: { in: ['DRAFT', 'ACTIVE', 'FROZEN'] } },
      data: { status: 'DISABLED' },
    });
    expect(db.grantUpdateMany).toHaveBeenCalledWith({
      where: { ownerId: 'owner-a', beneficiaryId: 'beneficiary-a', status: 'ACTIVE' },
      data: { status: 'DISABLED' },
    });
    expect(db.releaseTokenUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [{ policyId: { in: ['policy-a'] } }, { beneficiaryId: 'beneficiary-a' }], usedAt: null },
      data: { usedAt: expect.any(Date) },
    }));
    expect(db.emailOutboxUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'pending', OR: expect.arrayContaining([
        { idempotencyKey: { startsWith: 'release:policy-a:' } },
        { idempotencyKey: { startsWith: 'warning:policy-a:' } },
      ]) },
      data: expect.objectContaining({ status: 'failed' }),
    }));
    expect(db.legacyAuditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'BENEFICIARY_REMOVED', metadata: { beneficiaryId: 'beneficiary-a' } }),
    }));
    expect(db.accessAuditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'BENEFICIARY_REMOVED', resourceType: 'BENEFICIARY', result: 'ALLOWED' }),
    }));
  });

  it('keeps revocation distinct from removal', async () => {
    db.beneficiaryUpdate.mockResolvedValue({ id: 'beneficiary-a', status: 'REVOKED' });
    await changeBeneficiaryAccessStatus({ ownerId: 'owner-a', beneficiaryId: 'beneficiary-a', status: 'REVOKED' });
    expect(db.beneficiaryUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: 'REVOKED', invitationTokenHash: null },
    }));
    expect(db.legacyAuditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'BENEFICIARY_REVOKED' }),
    }));
  });

  it('invalidates verifier tokens even when the beneficiary owns no policies', async () => {
    db.legacyPolicyFindMany.mockResolvedValue([]);
    await changeBeneficiaryAccessStatus({ ownerId: 'owner-a', beneficiaryId: 'beneficiary-a', status: 'REMOVED' });
    expect(db.releaseTokenUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [{ policyId: { in: [] } }, { beneficiaryId: 'beneficiary-a' }], usedAt: null },
    }));
    expect(db.emailOutboxUpdateMany).not.toHaveBeenCalled();
  });

  it('does not mutate or audit a beneficiary already removed', async () => {
    db.beneficiaryFindFirst.mockResolvedValue({ id: 'beneficiary-a', status: 'REMOVED' });
    await changeBeneficiaryAccessStatus({ ownerId: 'owner-a', beneficiaryId: 'beneficiary-a', status: 'REMOVED' });
    expect(db.beneficiaryFindFirstOrThrow).toHaveBeenCalled();
    expect(db.beneficiaryUpdate).not.toHaveBeenCalled();
    expect(db.legacyPolicyUpdateMany).not.toHaveBeenCalled();
    expect(db.accessAuditCreate).not.toHaveBeenCalled();
  });

  it('does not update a beneficiary belonging to another owner', async () => {
    db.beneficiaryFindFirst.mockResolvedValue(null);
    await expect(changeBeneficiaryAccessStatus({
      ownerId: 'owner-a',
      beneficiaryId: 'beneficiary-b',
      status: 'REMOVED',
    })).rejects.toThrow('Beneficiary not found.');
    expect(db.beneficiaryUpdate).not.toHaveBeenCalled();
    expect(db.legacyPolicyUpdateMany).not.toHaveBeenCalled();
  });
});
