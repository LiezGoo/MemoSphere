import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  ownerFindUnique: vi.fn(),
  connectionFindUnique: vi.fn(),
  connectionUpsert: vi.fn(),
  connectionUpdate: vi.fn(),
  connectionDeleteMany: vi.fn(),
  stateCreate: vi.fn(),
  stateDeleteMany: vi.fn(),
  stateFindUnique: vi.fn(),
  stateConsume: vi.fn(),
  authorizationUrl: vi.fn(),
  getToken: vi.fn(),
  verifyIdToken: vi.fn(),
  getTokenInfo: vi.fn(),
}));

vi.mock('../../config/prisma.js', () => ({
  prisma: {
    owner: { findUnique: state.ownerFindUnique },
    googleDriveConnection: {
      findUnique: state.connectionFindUnique,
      upsert: state.connectionUpsert,
      update: state.connectionUpdate,
      deleteMany: state.connectionDeleteMany,
    },
    googleDriveOAuthState: {
      create: state.stateCreate,
      deleteMany: state.stateDeleteMany,
    },
    $transaction: (callback: (transaction: unknown) => unknown) => callback({
      googleDriveOAuthState: { findUnique: state.stateFindUnique, deleteMany: state.stateConsume },
    }),
  },
}));

vi.mock('../../utils/owner.js', () => ({
  getOwnerForUser: async (userId: string) => ({ id: `owner-${userId}` }),
}));

vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    generateAuthUrl(options: unknown) { return state.authorizationUrl(options); }
    getToken(options: unknown) { return state.getToken(options); }
    verifyIdToken(options: unknown) { return state.verifyIdToken(options); }
    getTokenInfo(options: unknown) { return state.getTokenInfo(options); }
  },
}));

import { environment } from '../../config/environment.js';
import { ConflictError, GoogleDriveConnectionExpiredError, GoogleDriveInsufficientPermissionsError, ProviderFailureError } from '../../exceptions/index.js';
import { completeGoogleDriveAuthorization, createGoogleDriveAuthorizationUrl, getGoogleDriveStatus, googleDriveRequest, googleDriveUploadRequest, listGoogleDriveFiles } from './google-drive.service.js';

const connections = new Map<string, Record<string, unknown>>();
const authorizationStates = new Map<string, Record<string, unknown>>();

beforeEach(() => {
  vi.clearAllMocks();
  connections.clear();
  authorizationStates.clear();
  environment.NODE_ENV = 'test';
  environment.GOOGLE_CLIENT_ID = 'drive-client-id';
  environment.GOOGLE_CLIENT_SECRET = 'drive-client-secret';
  environment.GOOGLE_OAUTH_REDIRECT_URI = 'http://localhost:3000/google-drive/callback';
  environment.GOOGLE_TOKEN_ENCRYPTION_KEY = 'test-encryption-key-with-at-least-32-characters';
  state.ownerFindUnique.mockImplementation(({ where }: { where: { userId: string } }) => Promise.resolve({ id: `owner-${where.userId}` }));
  state.connectionFindUnique.mockImplementation(({ where }: { where: { ownerId: string } }) => Promise.resolve(connections.get(where.ownerId) ?? null));
  state.connectionUpsert.mockImplementation(({ where, create, update }: { where: { ownerId: string }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
    const saved = { id: 'connection-id', ...(connections.get(where.ownerId) ?? create), ...update, ...create };
    connections.set(where.ownerId, saved);
    return Promise.resolve(saved);
  });
  state.connectionUpdate.mockImplementation(({ where, data }: { where: { ownerId: string }; data: Record<string, unknown> }) => {
    const updated = { ...connections.get(where.ownerId), ...data };
    connections.set(where.ownerId, updated);
    return Promise.resolve(updated);
  });
  state.connectionDeleteMany.mockImplementation(({ where }: { where: { ownerId: string } }) => {
    const count = connections.delete(where.ownerId) ? 1 : 0;
    return Promise.resolve({ count });
  });
  state.stateCreate.mockImplementation(({ data }: { data: Record<string, unknown> }) => {
    authorizationStates.set(String(data.stateHash), data);
    return Promise.resolve(data);
  });
  state.stateDeleteMany.mockResolvedValue({ count: 0 });
  state.stateFindUnique.mockImplementation(({ where }: { where: { stateHash: string } }) => Promise.resolve(authorizationStates.get(where.stateHash) ?? null));
  state.stateConsume.mockImplementation(({ where }: { where: { stateHash: string } }) => {
    const count = authorizationStates.delete(where.stateHash) ? 1 : 0;
    return Promise.resolve({ count });
  });
  state.authorizationUrl.mockImplementation((options: { state: string }) => `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(options.state)}`);
  state.getToken.mockResolvedValue({ tokens: {
    access_token: 'plain-access-token',
    refresh_token: 'plain-refresh-token',
    id_token: 'verified-id-token',
    expiry_date: Date.now() + 3_600_000,
  } });
  state.verifyIdToken.mockResolvedValue({ getPayload: () => ({ email: 'drive-user@example.test', email_verified: true }) });
  state.getTokenInfo.mockResolvedValue({
    scopes: ['openid', 'email', 'https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.readonly'],
  });
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => vi.unstubAllGlobals());

describe('Google Drive OAuth token lifecycle', () => {
  it('rejects callback completion when required Drive scopes are missing', async () => {
    state.getTokenInfo.mockResolvedValue({
      scopes: ['openid', 'email', 'https://www.googleapis.com/auth/drive.file'],
    });
    const authorizationUrl = await createGoogleDriveAuthorizationUrl('user-a');
    const oauthState = new URL(authorizationUrl).searchParams.get('state')!;

    await expect(completeGoogleDriveAuthorization('user-a', oauthState, 'auth-code'))
      .rejects.toBeInstanceOf(GoogleDriveInsufficientPermissionsError);
    expect(connections.has('owner-user-a')).toBe(false);
  });

  it('reports incomplete permissions for an existing connection', async () => {
    const authorizationUrl = await createGoogleDriveAuthorizationUrl('user-a');
    const oauthState = new URL(authorizationUrl).searchParams.get('state')!;
    await completeGoogleDriveAuthorization('user-a', oauthState, 'auth-code');

    state.getTokenInfo.mockResolvedValue({
      scopes: ['openid', 'email', 'https://www.googleapis.com/auth/drive.file'],
    });
    await expect(getGoogleDriveStatus('user-a')).resolves.toEqual({
      configured: true,
      state: 'insufficient_permissions',
      email: 'drive-user@example.test',
      permissionsVerified: true,
    });
  });

  it('stores encrypted tokens against the initiating owner and refreshes expired access tokens', async () => {
    const authorizationUrl = await createGoogleDriveAuthorizationUrl('user-a');
    const oauthState = new URL(authorizationUrl).searchParams.get('state');
    expect(oauthState).toBeTruthy();
    expect(state.authorizationUrl).toHaveBeenCalledWith(expect.objectContaining({
      scope: ['openid', 'email', 'https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.readonly'],
      access_type: 'offline',
    }));
    const stateInput = state.stateCreate.mock.calls[0]?.[0].data as { ownerId: string; stateHash: string };
    expect(stateInput.ownerId).toBe('owner-user-a');
    expect(stateInput.stateHash).not.toBe(oauthState);

    await completeGoogleDriveAuthorization('user-a', oauthState!, 'auth-code');
    expect(state.getToken).toHaveBeenCalledWith({ code: 'auth-code', redirect_uri: 'http://localhost:3000/google-drive/callback' });
    expect(connections.has('owner-user-b')).toBe(false);
    const saved = connections.get('owner-user-a')!;
    expect(saved.email).toBe('drive-user@example.test');
    expect(saved.encryptedAccessToken).not.toBe('plain-access-token');
    expect(saved.encryptedRefreshToken).not.toBe('plain-refresh-token');

    saved.accessTokenExpiresAt = new Date(Date.now() - 1000);
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ access_token: 'refreshed-access-token', expires_in: 3600 }), { status: 200 }));
    await expect(getGoogleDriveStatus('user-a')).resolves.toEqual({ configured: true, state: 'connected', email: 'drive-user@example.test', permissionsVerified: true });
    expect(fetchMock).toHaveBeenCalledWith('https://oauth2.googleapis.com/token', expect.objectContaining({ method: 'POST' }));
    expect(saved.encryptedAccessToken).not.toBe('refreshed-access-token');
  });

  it('rejects replayed OAuth state and never uses another owner’s Drive connection', async () => {
    const authorizationUrl = await createGoogleDriveAuthorizationUrl('user-a');
    const oauthState = new URL(authorizationUrl).searchParams.get('state')!;
    await expect(completeGoogleDriveAuthorization('user-b', oauthState, 'stolen-state-code')).rejects.toBeInstanceOf(ConflictError);
    expect(authorizationStates.size).toBe(1);
    await completeGoogleDriveAuthorization('user-a', oauthState, 'auth-code');
    await expect(completeGoogleDriveAuthorization('user-a', oauthState, 'replayed-code')).rejects.toBeInstanceOf(ConflictError);
    expect(state.getToken).toHaveBeenCalledTimes(1);
    await expect(googleDriveRequest('user-b', '/files')).rejects.toBeInstanceOf(GoogleDriveConnectionExpiredError);
    expect(fetch).not.toHaveBeenCalled();
    expect(connections.has('owner-user-b')).toBe(false);
  });

  it('marks a refresh token revoked when Google returns invalid_grant', async () => {
    const authorizationUrl = await createGoogleDriveAuthorizationUrl('user-a');
    const oauthState = new URL(authorizationUrl).searchParams.get('state')!;
    await completeGoogleDriveAuthorization('user-a', oauthState, 'auth-code');
    const saved = connections.get('owner-user-a')!;
    saved.accessTokenExpiresAt = new Date(Date.now() - 1000);
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }));
    await expect(getGoogleDriveStatus('user-a')).resolves.toEqual({ configured: true, state: 'expired', email: 'drive-user@example.test', permissionsVerified: false });
    expect(connections.get('owner-user-a')?.revokedAt).toBeInstanceOf(Date);
  });

  it('marks a Drive connection expired when a refreshed access token is still rejected', async () => {
    const authorizationUrl = await createGoogleDriveAuthorizationUrl('user-a');
    const oauthState = new URL(authorizationUrl).searchParams.get('state')!;
    await completeGoogleDriveAuthorization('user-a', oauthState, 'auth-code');
    vi.mocked(fetch).mockImplementation(async (input) => {
      if (String(input) === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'refreshed-access-token', expires_in: 3600 }), { status: 200 });
      }
      return new Response(null, { status: 401 });
    });
    await expect(googleDriveRequest('user-a', '/files')).rejects.toBeInstanceOf(GoogleDriveConnectionExpiredError);
    await expect(getGoogleDriveStatus('user-a')).resolves.toMatchObject({ state: 'expired' });
  });

  it('keeps an unconfigured integration distinct from a disconnected account', async () => {
    environment.GOOGLE_TOKEN_ENCRYPTION_KEY = undefined;
    await expect(getGoogleDriveStatus('user-a')).resolves.toEqual({ configured: false, state: 'not_configured', email: null, permissionsVerified: false });
    expect(state.connectionFindUnique).not.toHaveBeenCalled();
  });

  it('sends Drive requests with only the authenticated owner’s decrypted access token', async () => {
    const authorizationUrl = await createGoogleDriveAuthorizationUrl('user-a');
    const oauthState = new URL(authorizationUrl).searchParams.get('state')!;
    await completeGoogleDriveAuthorization('user-a', oauthState, 'auth-code');
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ files: [] }), { status: 200 }));
    await expect(googleDriveRequest('user-a', '/files?fields=id')).resolves.toBeInstanceOf(Response);
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe('https://www.googleapis.com/drive/v3/files?fields=id');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer plain-access-token');
  });

  it('sends file creation requests to the Google Drive upload endpoint', async () => {
    const authorizationUrl = await createGoogleDriveAuthorizationUrl('user-a');
    const oauthState = new URL(authorizationUrl).searchParams.get('state')!;
    await completeGoogleDriveAuthorization('user-a', oauthState, 'auth-code');
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ id: 'drive-file-123456' }), { status: 200 }));

    await expect(googleDriveUploadRequest('user-a', '/files?uploadType=multipart&fields=id', {
      method: 'POST',
      body: Buffer.from('multipart-content'),
    })).resolves.toBeInstanceOf(Response);

    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer plain-access-token');
  });

  it('lists files across Drive API pages and returns an empty list for an empty account', async () => {
    const authorizationUrl = await createGoogleDriveAuthorizationUrl('user-a');
    const oauthState = new URL(authorizationUrl).searchParams.get('state')!;
    await completeGoogleDriveAuthorization('user-a', oauthState, 'auth-code');
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      files: [{ id: 'drive-file-123', name: 'notes.pdf', mimeType: 'application/pdf', size: '42', modifiedTime: '2026-12-01T10:00:00.000Z' }],
      nextPageToken: 'next-page',
    }), { status: 200 }));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ files: [] }), { status: 200 }));

    await expect(listGoogleDriveFiles('user-a')).resolves.toEqual([{
      id: 'drive-file-123',
      name: 'notes.pdf',
      mimeType: 'application/pdf',
      size: '42',
      modifiedTime: '2026-12-01T10:00:00.000Z',
    }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(new URL(String(fetchMock.mock.calls[0]?.[0])).searchParams.get('pageSize')).toBe('1000');
    expect(new URL(String(fetchMock.mock.calls[1]?.[0])).searchParams.get('pageToken')).toBe('next-page');

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ files: [] }), { status: 200 }));
    await expect(listGoogleDriveFiles('user-a')).resolves.toEqual([]);
  });

  it('distinguishes insufficient OAuth permissions from temporary Google API failures', async () => {
    const authorizationUrl = await createGoogleDriveAuthorizationUrl('user-a');
    const oauthState = new URL(authorizationUrl).searchParams.get('state')!;
    await completeGoogleDriveAuthorization('user-a', oauthState, 'auth-code');
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      error: { errors: [{ reason: 'insufficientPermissions' }], message: 'Insufficient authentication scopes.' },
    }), { status: 403 }));
    await expect(googleDriveRequest('user-a', '/files?fields=files(id)')).rejects.toBeInstanceOf(GoogleDriveInsufficientPermissionsError);

    vi.mocked(fetch).mockResolvedValueOnce(new Response('Google unavailable', { status: 503 }));
    await expect(googleDriveRequest('user-a', '/files')).rejects.toBeInstanceOf(ProviderFailureError);

    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      error: { errors: [{ reason: 'accessNotConfigured' }], message: 'Drive API disabled.' },
    }), { status: 403 }));
    await expect(googleDriveRequest('user-a', '/files')).rejects.toMatchObject({
      statusCode: 503,
      message: 'The Google Drive API is not enabled for the configured Google Cloud project.',
    });
  });
});
