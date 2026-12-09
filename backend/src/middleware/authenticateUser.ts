import type { RequestHandler } from 'express';
import { performance } from 'node:perf_hooks';
import { UnauthorizedError } from '../exceptions/index.js';
import { readSessionCookie } from '../utils/cookies.js';
import type { AuthService } from '../modules/auth/auth.types.js';

export function authenticateUser(authService: AuthService): RequestHandler {
  return async (request, response, next) => {
    const measureDiaryCreate = request.method === 'POST' && request.baseUrl === '/api/diary' && request.path === '/entries';
    const startedAt = performance.now();
    try {
      const user = await authService.getUserFromSession(readSessionCookie(request.get('cookie')));
      if (!user) {
        if (measureDiaryCreate) response.locals.diaryCreateAuthMs = Number((performance.now() - startedAt).toFixed(2));
        next(new UnauthorizedError('Authentication is required.'));
        return;
      }
      request.authenticatedUser = user;
      request.authenticatedUserId = user.id;
      if (measureDiaryCreate) response.locals.diaryCreateAuthMs = Number((performance.now() - startedAt).toFixed(2));
      next();
    } catch (error) {
      if (measureDiaryCreate) response.locals.diaryCreateAuthMs = Number((performance.now() - startedAt).toFixed(2));
      next(error);
    }
  };
}