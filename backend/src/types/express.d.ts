import type { SafeUser } from '../modules/auth/auth.types.js';

declare global {
  namespace Express {
    interface Request {
      authenticatedUser?: SafeUser;
      authenticatedUserId?: string;
      trustedBeneficiaryEmail?: string;
      trustedBeneficiarySessionId?: string;
      trustedBeneficiaryRole?: 'BENEFICIARY';
    }
  }
}

export {};
