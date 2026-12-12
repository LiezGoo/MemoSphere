import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { environment } from '../../config/environment.js';
import { prisma } from '../../config/prisma.js';
import { AccessDenied, ConflictError, GoogleDriveConnectionExpiredError, GoogleDriveInsufficientPermissionsError, ProviderFailureError, ResourceNotFound, ServiceUnavailableError } from '../../exceptions/index.js';
import { getOwnerForUser } from '../../utils/owner.js';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_API_BASE = 'https://www.googleapis.com/drive/v3';
const GOOGLE_UPLOAD_API_BASE = 'https://www.googleapis.com/upload/drive/v3';
const STATE_TTL_MS = 10 * 60 * 1000;
const refreshesInProgress = new Map<string, Promise<{ connection: StoredConnection; accessToken: string }>>();

type StoredConnection = NonNullable<Awaited<ReturnType<typeof findConnection>>>;

function isConfigured() {
  return Boolean(environment.GOOGLE_CLIENT_ID && environment.GOOGLE_CLIENT_SECRET && googleRedirectUri() && environment.GOOGLE_TOKEN_ENCRYPTION_KEY);
}

function requireConfiguration() {
  if (!isConfigured()) throw new ServiceUnavailableError('Google Drive has not been configured by the MemoSphere administrator.');
}

function getOAuthSettings() {
  const clientId = environment.GOOGLE_CLIENT_ID;
  const clientSecret = environment.GOOGLE_CLIENT_SECRET;
  const redirectUri = googleRedirectUri();
  if (!clientId || !clientSecret || !redirectUri) {
    throw new ServiceUnavailableError('Google Drive has not been configured by the MemoSphere administrator.');
  }
  return { clientId, clientSecret, redirectUri };
}

function googleRedirectUri() {
  return environment.GOOGLE_OAUTH_REDIRECT_URI ?? (environment.NODE_ENV === 'production'
    ? undefined
    : new URL('/google-drive/callback', environment.FRONTEND_URL).toString());
}

function encryptionKey() {
  const secret = environment.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!secret) throw new ServiceUnavailableError('Google Drive token encryption is not configured.');
  return createHash('sha256').update(secret, 'utf8').digest();
}

function encryptToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptToken(value: string) {
  const [ivValue, tagValue, encryptedValue] = value.split('.');
  if (!ivValue || !tagValue || !encryptedValue) throw new ServiceUnavailableError('The stored Google Drive connection is unreadable. Reconnect Google Drive.');
  try {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivValue, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(encryptedValue, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    throw new ServiceUnavailableError('The stored Google Drive connection could not be decrypted. Check the token encryption key and reconnect Google Drive.');
  }
}

function oauthClient() {
  requireConfiguration();
  const settings = getOAuthSettings();
  return new OAuth2Client(settings.clientId, settings.clientSecret, settings.redirectUri);
}

async function getGrantedScopes(client: OAuth2Client, accessToken: string): Promise<string[] | null> {
  try {
    const info = await client.getTokenInfo(accessToken);
    const scopes = info.scopes;
    return Array.isArray(scopes) ? scopes.filter((scope): scope is string => typeof scope === 'string') : null;
  } catch {
    return null;
  }
}

function hasRequiredDriveScopes(scopes: string[]) {
  return scopes.includes(DRIVE_SCOPE) && scopes.includes(DRIVE_READONLY_SCOPE);
}

async function findConnection(ownerId: string) {
  return prisma.googleDriveConnection.findUnique({ where: { ownerId } });
}

async function ownerIdForUser(userId: string) {
  const owner = await getOwnerForUser(userId);
  return owner.id;
}

export async function getGoogleDriveStatus(userId: string) {
  if (!isConfigured()) return { configured: false, state: 'not_configured' as const, email: null, permissionsVerified: false };
  const connection = await findConnection(await ownerIdForUser(userId));
  if (!connection) return { configured: true, state: 'not_connected' as const, email: null, permissionsVerified: false };
  if (connection.revokedAt) return { configured: true, state: 'expired' as const, email: connection.email, permissionsVerified: false };
  decryptToken(connection.encryptedAccessToken);
  let accessToken: string;
  if (connection.accessTokenExpiresAt.getTime() <= Date.now() + 60_000) {
    try {
      accessToken = (await refreshConnection(connection)).accessToken;
    } catch (error) {
      if (error instanceof GoogleDriveConnectionExpiredError) return { configured: true, state: 'expired' as const, email: connection.email, permissionsVerified: false };
      throw error;
    }
  } else {
    accessToken = decryptToken(connection.encryptedAccessToken);
  }
  const scopes = await getGrantedScopes(oauthClient(), accessToken);
  if (scopes && !hasRequiredDriveScopes(scopes)) {
    return { configured: true, state: 'insufficient_permissions' as const, email: connection.email, permissionsVerified: true };
  }
  return { configured: true, state: 'connected' as const, email: connection.email, permissionsVerified: scopes !== null };
}

export async function createGoogleDriveAuthorizationUrl(userId: string) {
  requireConfiguration();
  const ownerId = await ownerIdForUser(userId);
  const state = randomBytes(32).toString('base64url');
  const now = new Date();
  await prisma.googleDriveOAuthState.deleteMany({ where: { expiresAt: { lt: now } } });
  await prisma.googleDriveOAuthState.create({
    data: {
      ownerId,
      stateHash: createHash('sha256').update(state).digest('hex'),
      expiresAt: new Date(now.getTime() + STATE_TTL_MS),
    },
  });
  const client = oauthClient();
  return client.generateAuthUrl({
    access_type: 'offline',
    include_granted_scopes: true,
    prompt: 'consent',
    scope: ['openid', 'email', DRIVE_SCOPE, DRIVE_READONLY_SCOPE],
    state,
  });
}

async function consumeAuthorizationState(state: string, expectedOwnerId: string) {
  const stateHash = createHash('sha256').update(state).digest('hex');
  const now = new Date();
  return prisma.$transaction(async (transaction) => {
    const pending = await transaction.googleDriveOAuthState.findUnique({ where: { stateHash } });
    if (!pending || pending.expiresAt <= now || pending.ownerId !== expectedOwnerId) return null;
    const consumed = await transaction.googleDriveOAuthState.deleteMany({ where: { stateHash, ownerId: expectedOwnerId, expiresAt: { gt: now } } });
    return consumed.count === 1 ? pending.ownerId : null;
  });
}

export async function consumeGoogleDriveAuthorizationState(userId: string, state: string) {
  const ownerId = await ownerIdForUser(userId);
  return Boolean(await consumeAuthorizationState(state, ownerId));
}

export async function completeGoogleDriveAuthorization(userId: string, state: string, code: string) {
  requireConfiguration();
  const ownerId = await ownerIdForUser(userId);
  const consumedOwnerId = await consumeAuthorizationState(state, ownerId);
  if (!consumedOwnerId) throw new ConflictError('Google authorization expired or could not be verified for this MemoSphere account. Start the connection again.');

  const client = oauthClient();
  const { clientId, redirectUri } = getOAuthSettings();
  let tokens;
  try {
    ({ tokens } = await client.getToken({ code, redirect_uri: redirectUri }));
  } catch {
    throw new ProviderFailureError('Google could not complete authorization. Check the OAuth client and callback URI, then try again.');
  }
  if (!tokens.access_token || !tokens.id_token) throw new ProviderFailureError('Google did not return the required account and Drive authorization. Try connecting again.');

  let email: string | undefined;
  try {
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
    const payload = ticket.getPayload();
    if (payload?.email_verified === true) email = payload.email;
  } catch {
    throw new ProviderFailureError('Google could not verify the connected account. Try connecting again.');
  }
  if (!email) throw new ProviderFailureError('Google did not provide a verified account email. Try connecting again.');

  const grantedScopes = await getGrantedScopes(client, tokens.access_token);
  if (grantedScopes && !hasRequiredDriveScopes(grantedScopes)) {
    throw new GoogleDriveInsufficientPermissionsError();
  }

  const previous = await findConnection(ownerId);
  const refreshToken = tokens.refresh_token || (previous && !previous.revokedAt ? decryptToken(previous.encryptedRefreshToken) : undefined);
  if (!refreshToken) throw new ProviderFailureError('Google did not issue a refresh token. Reconnect and approve offline access.');
  const expiresAt = new Date(Date.now() + Math.max(1, tokens.expiry_date ? tokens.expiry_date - Date.now() : 3_600_000));
  await prisma.googleDriveConnection.upsert({
    where: { ownerId },
    create: {
      ownerId,
      email,
      encryptedAccessToken: encryptToken(tokens.access_token),
      encryptedRefreshToken: encryptToken(refreshToken),
      accessTokenExpiresAt: expiresAt,
      revokedAt: null,
    },
    update: {
      email,
      encryptedAccessToken: encryptToken(tokens.access_token),
      encryptedRefreshToken: encryptToken(refreshToken),
      accessTokenExpiresAt: expiresAt,
      revokedAt: null,
    },
  });
}

async function refreshConnection(connection: StoredConnection) {
  const existingRefresh = refreshesInProgress.get(connection.ownerId);
  if (existingRefresh) return existingRefresh;
  const refresh = performRefreshConnection(connection);
  refreshesInProgress.set(connection.ownerId, refresh);
  try {
    return await refresh;
  } finally {
    if (refreshesInProgress.get(connection.ownerId) === refresh) refreshesInProgress.delete(connection.ownerId);
  }
}

async function performRefreshConnection(connection: StoredConnection) {
  requireConfiguration();
  const { clientId, clientSecret } = getOAuthSettings();
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
    refresh_token: decryptToken(connection.encryptedRefreshToken),
  });
  let response: Response;
  try {
    response = await fetch(GOOGLE_TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  } catch {
    throw new ProviderFailureError('Google could not be reached to refresh the Drive connection. Try again shortly.');
  }
  const result = await response.json().catch(() => undefined) as { access_token?: unknown; expires_in?: unknown; error?: unknown } | undefined;
  if (!response.ok) {
    if (result?.error === 'invalid_grant') {
      await prisma.googleDriveConnection.update({ where: { ownerId: connection.ownerId }, data: { revokedAt: new Date() } });
      throw new GoogleDriveConnectionExpiredError();
    }
    throw new ProviderFailureError('Google could not refresh the Drive connection. Try again shortly.');
  }
  if (typeof result?.access_token !== 'string' || !result.access_token || typeof result.expires_in !== 'number' || !Number.isFinite(result.expires_in) || result.expires_in <= 0) {
    throw new ProviderFailureError('Google returned an invalid token refresh response. Try reconnecting Google Drive.');
  }
  const refreshed = await prisma.googleDriveConnection.update({
    where: { ownerId: connection.ownerId },
    data: {
      encryptedAccessToken: encryptToken(result.access_token),
      accessTokenExpiresAt: new Date(Date.now() + result.expires_in * 1000),
    },
  });
  return { connection: refreshed, accessToken: result.access_token };
}

async function getAccessToken(ownerId: string, forceRefresh = false) {
  requireConfiguration();
  const connection = await findConnection(ownerId);
  if (!connection || connection.revokedAt) throw new GoogleDriveConnectionExpiredError('Google Drive is not connected or needs to be reconnected.');
  if (!forceRefresh && connection.accessTokenExpiresAt.getTime() > Date.now() + 60_000) {
    return decryptToken(connection.encryptedAccessToken);
  }
  return (await refreshConnection(connection)).accessToken;
}

async function mapDriveFailure(status: number, response: Response, path: string): Promise<never> {
  const result = await response.clone().json().catch(() => undefined) as {
    error?: { message?: unknown; errors?: Array<{ reason?: unknown }> };
  } | undefined;
  const reasons = result?.error?.errors?.map((error) => error.reason).filter((reason): reason is string => typeof reason === 'string') ?? [];
  console.warn(JSON.stringify({ event: 'google_drive.api_request_failed', status, reasons }));
  if (status === 401) throw new GoogleDriveConnectionExpiredError();
  const providerMessage = typeof result?.error?.message === 'string' ? result.error.message.toLowerCase() : '';
  const isScopeFailure = reasons.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT')
    || providerMessage.includes('insufficient authentication scopes')
    || (path.startsWith('/files?') && reasons.includes('insufficientPermissions'));
  if (status === 403 && isScopeFailure) {
    throw new GoogleDriveInsufficientPermissionsError();
  }
  if (status === 403 && reasons.some((reason) => ['accessNotConfigured', 'SERVICE_DISABLED'].includes(reason))) {
    throw new ServiceUnavailableError('The Google Drive API is not enabled for the configured Google Cloud project.');
  }
  if (status === 403 && reasons.some((reason) => ['rateLimitExceeded', 'userRateLimitExceeded'].includes(reason))) {
    throw new ProviderFailureError('Google Drive is temporarily unavailable because its API quota was reached. Try again shortly.');
  }
  if (status === 403) throw new AccessDenied('Google Drive denied this action. Check the connected account and file permissions.');
  if (status === 404) throw new ResourceNotFound('The Google Drive file was not found.');
  if (status === 408 || status === 429 || status >= 500) throw new ProviderFailureError('Google Drive is temporarily unavailable. Try again shortly.');
  throw new ProviderFailureError('Google Drive rejected the request. Refresh the Files page and retry; contact support if it continues.');
}

export async function googleDriveRequest(userId: string, path: string, init: RequestInit = {}) {
  return googleDriveRequestAtBase(userId, GOOGLE_API_BASE, path, init);
}

export async function googleDriveUploadRequest(userId: string, path: string, init: RequestInit = {}) {
  return googleDriveRequestAtBase(userId, GOOGLE_UPLOAD_API_BASE, path, init);
}

async function googleDriveRequestAtBase(userId: string, apiBase: string, path: string, init: RequestInit = {}) {
  const ownerId = await ownerIdForUser(userId);
  const send = async (accessToken: string) => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${accessToken}`);
    try {
      return await fetch(`${apiBase}${path}`, { ...init, headers });
    } catch {
      throw new ProviderFailureError('Google Drive is temporarily unavailable. Try again shortly.');
    }
  };
  let response = await send(await getAccessToken(ownerId));
  if (response.status === 401) {
    response = await send(await getAccessToken(ownerId, true));
    if (response.status === 401) {
      await prisma.googleDriveConnection.update({ where: { ownerId }, data: { revokedAt: new Date() } });
    }
  }
  if (!response.ok) await mapDriveFailure(response.status, response, path);
  return response;
}

export type GoogleDriveFile = {
  id: string;
  name: string;
  mimeType: string;
  size: string;
  modifiedTime: string | null;
};

const DRIVE_FILE_FIELDS = 'nextPageToken,files(id,name,mimeType,size,modifiedTime)';

export async function listGoogleDriveFiles(userId: string): Promise<GoogleDriveFile[]> {
  const files: GoogleDriveFile[] = [];
  const seenPageTokens = new Set<string>();
  let pageToken: string | undefined;

  do {
    const query = new URLSearchParams({
      q: "trashed = false and mimeType != 'application/vnd.google-apps.folder'",
      pageSize: '1000',
      fields: DRIVE_FILE_FIELDS,
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) query.set('pageToken', pageToken);
    const response = await googleDriveRequest(userId, `/files?${query.toString()}`);
    const result = await response.json().catch(() => undefined) as {
      files?: Array<{ id?: unknown; name?: unknown; mimeType?: unknown; size?: unknown; modifiedTime?: unknown }>;
      nextPageToken?: unknown;
    } | undefined;
    if (!result || !Array.isArray(result.files)) {
      throw new ProviderFailureError('Google Drive returned an invalid file listing. Try again shortly.');
    }

    for (const file of result.files) {
      if (typeof file.id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(file.id)
        || typeof file.name !== 'string' || file.name.length > 255
        || typeof file.mimeType !== 'string' || file.mimeType.length > 150
        || (file.size !== undefined && (typeof file.size !== 'string' || !/^\d+$/.test(file.size)))
        || (file.modifiedTime !== undefined && typeof file.modifiedTime !== 'string')) {
        throw new ProviderFailureError('Google Drive returned incomplete file metadata. Try again shortly.');
      }
      files.push({
        id: file.id,
        name: file.name,
        mimeType: file.mimeType,
        size: typeof file.size === 'string' ? file.size : '0',
        modifiedTime: typeof file.modifiedTime === 'string' ? file.modifiedTime : null,
      });
    }
    if (result.nextPageToken !== undefined && result.nextPageToken !== null) {
      if (typeof result.nextPageToken !== 'string' || !result.nextPageToken) {
        throw new ProviderFailureError('Google Drive returned an invalid pagination token. Try again shortly.');
      }
      if (seenPageTokens.has(result.nextPageToken)) {
        throw new ProviderFailureError('Google Drive returned a repeated page token. Try again shortly.');
      }
      seenPageTokens.add(result.nextPageToken);
      pageToken = result.nextPageToken;
    } else {
      pageToken = undefined;
    }
  } while (pageToken);

  return files;
}

export async function disconnectGoogleDrive(userId: string) {
  const ownerId = await ownerIdForUser(userId);
  const connection = await findConnection(ownerId);
  await prisma.googleDriveConnection.deleteMany({ where: { ownerId } });
  if (!connection) return { providerRevoked: true };
  if (!environment.GOOGLE_CLIENT_ID || !environment.GOOGLE_CLIENT_SECRET || !environment.GOOGLE_TOKEN_ENCRYPTION_KEY) {
    return { providerRevoked: false };
  }

  try {
    const response = await fetch(GOOGLE_REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: decryptToken(connection.encryptedRefreshToken) }),
    });
    return { providerRevoked: response.ok || response.status === 400 };
  } catch {
    console.warn(JSON.stringify({ event: 'google_drive.disconnect.revoke_failed', ownerId }));
    return { providerRevoked: false };
  }
}

