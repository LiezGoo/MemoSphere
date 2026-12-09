import { createHash } from 'node:crypto';
import { prisma } from '../../config/prisma.js';
import { ResourceNotFound } from '../../exceptions/index.js';
import { recordAudit } from '../../utils/audit.js';

type BeneficiaryAccessStatus = 'REVOKED' | 'REMOVED';

interface ChangeBeneficiaryAccessInput {
  ownerId: string;
  beneficiaryId: string;
  actorUserId?: string;
  ip?: string;
  status: BeneficiaryAccessStatus;
  changes?: { fullName?: string; relationship?: string | null };
}

const beneficiarySelect = {
  id: true,
  fullName: true,
  email: true,
  relationship: true,
  status: true,
  verifiedAt: true,
  createdAt: true,
  invitationExpiresAt: true,
} as const;

function hashIp(ip: string | undefined) {
  return ip ? createHash('sha256').update(ip).digest('hex') : null;
}

export async function changeBeneficiaryAccessStatus(input: ChangeBeneficiaryAccessInput) {
  return prisma.$transaction(async (transaction) => {
    const current = await transaction.beneficiary.findFirst({
      where: { id: input.beneficiaryId, ownerId: input.ownerId },
      select: { id: true, status: true },
    });
    if (!current) throw new ResourceNotFound('Beneficiary not found.');

    if (current.status === 'REMOVED') {
      return transaction.beneficiary.findFirstOrThrow({
        where: { id: current.id, ownerId: input.ownerId },
        select: beneficiarySelect,
      });
    }

    const policies = await transaction.legacyPolicy.findMany({
      where: { ownerId: input.ownerId, beneficiaryId: current.id },
      select: { id: true },
    });
    const policyIds = policies.map(({ id }) => id);
    const now = new Date();
    const action = input.status === 'REMOVED' ? 'BENEFICIARY_REMOVED' : 'BENEFICIARY_REVOKED';

    const updated = await transaction.beneficiary.update({
      where: { id: current.id },
      data: { ...input.changes, status: input.status, invitationTokenHash: null },
      select: beneficiarySelect,
    });

    await Promise.all([
      transaction.legacyPolicy.updateMany({
        where: {
          ownerId: input.ownerId,
          beneficiaryId: current.id,
          status: { in: ['DRAFT', 'ACTIVE', 'PAUSED', 'RELEASED'] },
        },
        data: {
          status: 'REVOKED',
          activeScopeKey: null,
          releaseReadyAt: null,
          releaseRequestedAt: null,
        },
      }),
      transaction.accessPolicy.updateMany({
        where: { ownerId: input.ownerId, beneficiaryId: current.id, status: { in: ['DRAFT', 'ACTIVE', 'FROZEN'] } },
        data: { status: 'DISABLED' },
      }),
      transaction.grant.updateMany({
        where: { ownerId: input.ownerId, beneficiaryId: current.id, status: 'ACTIVE' },
        data: { status: 'DISABLED' },
      }),
      transaction.legacyReleaseToken.updateMany({
        where: { OR: [{ policyId: { in: policyIds } }, { beneficiaryId: current.id }], usedAt: null },
        data: { usedAt: now },
      }),
      ...(policyIds.length ? [
        transaction.emailOutbox.updateMany({
          where: {
            status: 'pending',
            OR: policyIds.flatMap((id) => [
              { idempotencyKey: { startsWith: `warning:${id}:` } },
              { idempotencyKey: { startsWith: `release:${id}:` } },
            ]),
          },
          data: { status: 'failed', lastError: 'Cancelled because beneficiary access was revoked.' },
        }),
      ] : []),
    ]);

    if (current.status !== input.status) {
      await Promise.all([
        transaction.legacyAuditLog.create({
          data: {
            ownerId: input.ownerId,
            actorType: 'owner',
            actorId: input.actorUserId,
            action,
            metadata: { beneficiaryId: current.id },
            ipHash: hashIp(input.ip),
          },
        }),
        recordAudit({
          ownerId: input.ownerId,
          actorUserId: input.actorUserId,
          action,
          resourceType: 'BENEFICIARY',
          resourceId: current.id,
          result: 'ALLOWED',
        }, transaction),
      ]);
    }

    return updated;
  });
}
