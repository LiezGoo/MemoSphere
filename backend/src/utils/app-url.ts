import { environment } from '../config/environment.js';

export function appUrl(path: string) {
  const base = environment.APP_URL ?? environment.APP_BASE_URL ?? environment.FRONTEND_URL;
  const url = new URL(base);
  if (environment.NODE_ENV === 'production' && (!environment.APP_URL || ['localhost', '127.0.0.1'].includes(url.hostname))) {
    throw new Error('APP_URL must be set to the production MemoSphere URL before sending email.');
  }
  return new URL(path, url).toString();
}
