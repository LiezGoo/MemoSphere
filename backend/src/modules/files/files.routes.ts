import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { ConflictError, InputValidationError, RequestEntityTooLarge } from '../../exceptions/index.js';
import { authenticateUser } from '../../middleware/authenticateUser.js';
import { verifySameOrigin } from '../../middleware/csrfOrigin.js';
import { createRateLimiter } from '../../middleware/rateLimiter.js';
import type { AuthService } from '../auth/auth.types.js';
import { createUserFile, createUserPlaylist, deleteUserFile, deleteUserPlaylist, getUserDriveFileContent, getUserDriveFileLink, listUserFiles, listUserPlaylists, renameUserFile, renameUserPlaylist, uploadUserFile } from './files.service.js';
import { fileCreateSchema, fileUpdateSchema, driveUploadSchema, MAX_DRIVE_FILE_SIZE, playlistCreateSchema, playlistUpdateSchema } from './files.validation.js';
import { completeGoogleDriveAuthorization, consumeGoogleDriveAuthorizationState, createGoogleDriveAuthorizationUrl, disconnectGoogleDrive, getGoogleDriveStatus } from './google-drive.service.js';

const fileCategorySchema = z.enum(['photo', 'document', 'credential']);
const idSchema = z.string().trim().min(1).max(191);
const readLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 120, key: (request) => request.authenticatedUserId ?? request.ip ?? 'unknown' });
const writeLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 60, key: (request) => request.authenticatedUserId ?? request.ip ?? 'unknown' });
const driveUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_DRIVE_FILE_SIZE, files: 1, fields: 1, fieldSize: 100 } });

export function createFilesRouter(authService: AuthService) {
  const router = Router();

  router.use(authenticateUser(authService));

  router.get('/google/status', readLimit, async (request, response, next) => {
    try {
      response.setHeader('Cache-Control', 'no-store');
      response.json({ success: true, data: await getGoogleDriveStatus(request.authenticatedUserId!) });
    } catch (error) { next(error); }
  });

  router.post('/google/connect', verifySameOrigin, writeLimit, async (request, response, next) => {
    try {
      response.setHeader('Cache-Control', 'no-store');
      response.json({ success: true, data: { authorizationUrl: await createGoogleDriveAuthorizationUrl(request.authenticatedUserId!) } });
    } catch (error) { next(error); }
  });

  router.post('/google/callback', verifySameOrigin, writeLimit, async (request, response, next) => {
    try {
      response.setHeader('Cache-Control', 'no-store');
      const parsed = z.object({
        state: z.string().trim().min(32).max(200),
        code: z.string().trim().min(1).max(4096).optional(),
        error: z.string().trim().min(1).max(100).optional(),
      }).strict().refine((value) => Boolean(value.code) !== Boolean(value.error)).safeParse(request.body);
      if (!parsed.success) throw new InputValidationError('Google returned an incomplete authorization response. Start the connection again.');
      if (parsed.data.error) {
        const valid = await consumeGoogleDriveAuthorizationState(request.authenticatedUserId!, parsed.data.state);
        if (!valid) throw new ConflictError('Google authorization expired or does not belong to this MemoSphere account. Start the connection again.');
        response.json({ success: true, data: { result: parsed.data.error === 'access_denied' ? 'denied' : 'failed' } });
        return;
      }
      if (!parsed.data.code) throw new InputValidationError('Google did not return an authorization code. Start the connection again.');
      await completeGoogleDriveAuthorization(request.authenticatedUserId!, parsed.data.state, parsed.data.code);
      response.json({ success: true, data: { result: 'connected' } });
    } catch (error) { next(error); }
  });

  router.delete('/google/connection', verifySameOrigin, writeLimit, async (request, response, next) => {
    try {
      const result = await disconnectGoogleDrive(request.authenticatedUserId!);
      response.json({
        success: true,
        data: {
          disconnected: true,
          warning: result.providerRevoked ? null : 'MemoSphere is disconnected, but Google could not confirm token revocation. You can also remove MemoSphere from your Google Account security settings.',
        },
      });
    } catch (error) { next(error); }
  });

  router.post('/google/files', verifySameOrigin, writeLimit, (request, response, next) => {
    driveUpload.single('file')(request, response, (error: unknown) => {
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        next(new RequestEntityTooLarge('Each file must be 25 MB or smaller.'));
        return;
      }
      if (error instanceof multer.MulterError) {
        next(new InputValidationError('Upload one supported file at a time.'));
        return;
      }
      next(error);
    });
  }, async (request, response, next) => {
    try {
      if (!request.file) throw new InputValidationError('Choose a file to upload.');
      const parsed = driveUploadSchema.safeParse({
        name: request.file.originalname,
        mime: request.file.mimetype,
        size: request.file.size,
        category: request.body.category,
      });
      if (!parsed.success) throw new InputValidationError('Check the file name, type, category, and size.');
      const file = await uploadUserFile(request.authenticatedUserId!, parsed.data, request.file.buffer);
      response.status(201).json({ success: true, data: { file } });
    } catch (error) { next(error); }
  });

  router.get('/google/files/:id/content', readLimit, async (request, response, next) => {
    try {
      const id = idSchema.safeParse(request.params.id);
      if (!id.success) throw new InputValidationError('A valid file ID is required.');
      const result = await getUserDriveFileContent(request.authenticatedUserId!, id.data);
      const filename = result.file.name.replace(/["\\\r\n]/g, '_');
      response.setHeader('Content-Type', result.file.mime);
      response.setHeader('Content-Length', String(result.content.byteLength));
      response.setHeader('Content-Disposition', `${request.query.download === 'true' ? 'attachment' : 'inline'}; filename="${filename}"`);
      response.setHeader('Cache-Control', 'private, no-store');
      response.send(result.content);
    } catch (error) { next(error); }
  });

  router.get('/google/files/:id/link', readLimit, async (request, response, next) => {
    try {
      const id = idSchema.safeParse(request.params.id);
      if (!id.success) throw new InputValidationError('A valid file ID is required.');
      response.setHeader('Cache-Control', 'private, no-store');
      response.json({ success: true, data: { url: await getUserDriveFileLink(request.authenticatedUserId!, id.data) } });
    } catch (error) { next(error); }
  });

  router.get('/', readLimit, async (request, response, next) => {
    try {
      const query = z.object({ category: fileCategorySchema.optional() }).strict().safeParse(request.query);
      if (!query.success) throw new InputValidationError('Choose a valid file category.');
      const files = await listUserFiles(request.authenticatedUserId!, query.data.category);
      response.json({ success: true, data: { files: files.map((file) => ({ ...file, size: file.size.toString() })) } });
    } catch (error) { next(error); }
  });

  router.post('/', verifySameOrigin, writeLimit, async (request, response, next) => {
    try {
      const parsed = fileCreateSchema.safeParse(request.body);
      if (!parsed.success) throw new InputValidationError('Check the file name, type, category, and size.');
      response.status(201).json({ success: true, data: { file: await createUserFile(request.authenticatedUserId!, parsed.data) } });
    } catch (error) { next(error); }
  });

  router.patch('/:id', verifySameOrigin, writeLimit, async (request, response, next) => {
    try {
      const id = idSchema.safeParse(request.params.id);
      const body = fileUpdateSchema.safeParse(request.body);
      if (!id.success || !body.success) throw new InputValidationError('Enter a valid file name.');
      response.json({ success: true, data: { file: await renameUserFile(request.authenticatedUserId!, id.data, body.data.name) } });
    } catch (error) { next(error); }
  });

  router.delete('/:id', verifySameOrigin, writeLimit, async (request, response, next) => {
    try {
      const id = idSchema.safeParse(request.params.id);
      if (!id.success) throw new InputValidationError('A valid file ID is required.');
      await deleteUserFile(request.authenticatedUserId!, id.data);
      response.status(204).end();
    } catch (error) { next(error); }
  });

  router.get('/playlists', readLimit, async (request, response, next) => {
    try { response.json({ success: true, data: { playlists: await listUserPlaylists(request.authenticatedUserId!) } }); }
    catch (error) { next(error); }
  });

  router.post('/playlists', verifySameOrigin, writeLimit, async (request, response, next) => {
    try {
      const parsed = playlistCreateSchema.safeParse(request.body);
      if (!parsed.success) throw new InputValidationError('Enter a valid YouTube playlist link.');
      response.status(201).json({ success: true, data: { playlist: await createUserPlaylist(request.authenticatedUserId!, parsed.data) } });
    } catch (error) { next(error); }
  });

  router.patch('/playlists/:id', verifySameOrigin, writeLimit, async (request, response, next) => {
    try {
      const id = idSchema.safeParse(request.params.id);
      const body = playlistUpdateSchema.safeParse(request.body);
      if (!id.success || !body.success) throw new InputValidationError('Enter a valid playlist title.');
      response.json({ success: true, data: { playlist: await renameUserPlaylist(request.authenticatedUserId!, id.data, body.data.title) } });
    } catch (error) { next(error); }
  });

  router.delete('/playlists/:id', verifySameOrigin, writeLimit, async (request, response, next) => {
    try {
      const id = idSchema.safeParse(request.params.id);
      if (!id.success) throw new InputValidationError('A valid playlist ID is required.');
      await deleteUserPlaylist(request.authenticatedUserId!, id.data);
      response.status(204).end();
    } catch (error) { next(error); }
  });

  return router;
}
