import { environment } from '../src/config/environment.js';
import { validateMailConfiguration } from '../src/modules/legacy/legacy-mailer.js';

const requiredVariables = ['DATABASE_URL'];
const missingVariables = requiredVariables.filter((name) => !environment[name as keyof typeof environment]);

if (missingVariables.length > 0) {
  console.error(`Missing required environment variables: ${missingVariables.join(', ')}`);
  process.exitCode = 1;
} else {
  try {
    validateMailConfiguration(environment);
    if (environment.MAIL_MODE === 'send' && !environment.RESET_TOKEN_ENCRYPTION_KEY) {
      throw new Error('MAIL_MODE=send requires RESET_TOKEN_ENCRYPTION_KEY for password-reset links.');
    }
    console.log('Environment check passed.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Mail provider configuration is invalid.');
    process.exitCode = 1;
  }
}
