import { z } from 'zod';
import { loadEnvironmentFiles } from './loadEnvironment.js';

loadEnvironmentFiles();

if (process.env.NODE_ENV !== 'production' && process.env.LOCAL_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.LOCAL_DATABASE_URL;
}

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BACKEND_PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z.string().url().optional(),
  LOCAL_DATABASE_URL: z.string().url().optional(),
  // Vercel and Render use different sites. Cross-site credentialed fetches need
  // SameSite=None; the cookie helper already sets Secure in production.
  AUTH_COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default(
    process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  ),
  TRANSCRIPTION_MAX_FILE_SIZE_MB: z.coerce.number().int().min(1).max(25).default(25),
  TRANSCRIPTION_MAX_DURATION_SECONDS: z.coerce.number().int().min(1).max(1800).default(600),
  GROQ_API_KEY: z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim() === ''
      ? undefined
      : value,
  z.string().trim().min(1).optional(),
  ),
  GROQ_STT_MODEL: z.string().trim().min(1).default('whisper-large-v3'),
  GEMINI_API_KEY: z.preprocess(
    (value) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().trim().min(1).optional(),
  ),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.1-flash-lite'),
  FACE_TEMPLATE_KEY: z.string().trim().min(1).optional(),
  FACE_MATCH_THRESHOLD: z.coerce.number().min(0.1).max(1).default(0.52),
  CLOUDINARY_CLOUD_NAME: z.string().trim().min(1).optional(),
  CLOUDINARY_API_KEY: z.string().trim().min(1).optional(),
  CLOUDINARY_API_SECRET: z.string().trim().min(1).optional(),
  MAIL_PROVIDER: z.preprocess((value) => value === 'resend' ? 'gmail' : value, z.enum(['gmail', 'brevo', 'smtp', 'log'])).default('gmail'),
  GMAIL_USER: z.preprocess((value) => typeof value === 'string' && value.trim() === '' ? undefined : value, z.string().trim().email().optional()),
  GMAIL_APP_PASSWORD: z.preprocess((value) => typeof value === 'string' && value.trim() === '' ? undefined : value, z.string().trim().optional()),
  SMTP_HOST: z.preprocess((value) => typeof value === 'string' && value.trim() === '' ? undefined : value, z.string().trim().min(1).optional()),
  SMTP_PORT: z.preprocess((value) => typeof value === 'string' && value.trim() === '' ? undefined : value, z.coerce.number().int().min(1).max(65535).optional()),
  SMTP_SECURE: z.preprocess((value) => typeof value === 'string' && value.trim() === '' ? undefined : value, z.enum(['true', 'false']).optional()),
  SMTP_USER: z.preprocess((value) => typeof value === 'string' && value.trim() === '' ? undefined : value, z.string().optional()),
  SMTP_PASS: z.preprocess((value) => typeof value === 'string' && value.trim() === '' ? undefined : value, z.string().optional()),
  BREVO_API_KEY: z.string().trim().optional(),
  MAIL_FROM_EMAIL: z.preprocess((value) => typeof value === 'string' && value.trim() === '' ? undefined : value, z.string().trim().email().optional()),
  MAIL_FROM_NAME: z.string().trim().default('MemoSphere'),
  APP_URL: z.string().url().optional(),
  APP_BASE_URL: z.string().url().optional(),
  BENEFICIARY_AUTH_SECRET: z.string().min(32).optional(),
  GOOGLE_CLIENT_ID: z.string().trim().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().trim().min(1).optional(),
  GOOGLE_OAUTH_REDIRECT_URI: z.string().url().optional(),
  GOOGLE_TOKEN_ENCRYPTION_KEY: z.string().min(32).optional(),
  BENEFICIARY_GOOGLE_LOGIN_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  RESET_TOKEN_ENCRYPTION_KEY: z.string().min(32).optional(),
  MAIL_MODE: z.enum(['send', 'log']).default('log'),
  CRON_SECRET: z.string().trim().min(16).optional(),
  PORT: z.coerce.number().int().positive().optional(),
});

export const environment = environmentSchema.parse(process.env);
