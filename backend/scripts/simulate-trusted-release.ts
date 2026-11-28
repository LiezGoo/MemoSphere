import { environment } from '../src/config/environment.js';
import { prisma } from '../src/config/prisma.js';

async function main() {
  if (environment.NODE_ENV !== 'development') throw new Error('This simulation is available only in development.');
  const policyId = process.argv[2];
  if (!policyId) throw new Error('Usage: npm run simulate:trusted-release -- <policy-id>');
  const now = new Date();
  const result = await prisma.legacyPolicy.updateMany({
    where: { id: policyId, status: 'ACTIVE', releaseMethod: 'scheduled_date' },
    data: { status: 'RELEASED', releasedAt: now, releaseAt: now, activeScopeKey: null, releaseReadyAt: null, releaseRequestedAt: null },
  });
  if (result.count !== 1) throw new Error('Choose an active scheduled policy.');
  console.info('Development simulation released the selected policy. Sign in at /trusted/sign-in to preview it.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Release simulation failed.');
  process.exitCode = 1;
}).finally(async () => { await prisma.$disconnect(); });
