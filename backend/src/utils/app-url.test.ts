import { afterEach, describe, expect, it } from 'vitest';
import { environment } from '../config/environment.js';
import { appUrl } from './app-url.js';

const original = {
  nodeEnv: environment.NODE_ENV,
  appUrl: environment.APP_URL,
  appBaseUrl: environment.APP_BASE_URL,
  frontendUrl: environment.FRONTEND_URL,
};

afterEach(() => {
  environment.NODE_ENV = original.nodeEnv;
  environment.APP_URL = original.appUrl;
  environment.APP_BASE_URL = original.appBaseUrl;
  environment.FRONTEND_URL = original.frontendUrl;
});

describe('email application URLs', () => {
  it('uses the configured public URL and rejects localhost in production', () => {
    environment.NODE_ENV = 'production';
    environment.APP_URL = 'https://memo.example.test/';
    environment.APP_BASE_URL = 'http://localhost:3000';
    expect(appUrl('/reset-password')).toBe('https://memo.example.test/reset-password');

    environment.APP_URL = undefined;
    expect(() => appUrl('/reset-password')).toThrow('APP_URL must be set to the production MemoSphere URL');
  });
});
