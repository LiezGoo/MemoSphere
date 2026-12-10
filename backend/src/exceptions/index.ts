export class AppError extends Error {
	constructor(public readonly statusCode: number, message: string, public readonly code: string) {
		super(message);
		this.name = new.target.name;
	}
}

export class AccessDenied extends AppError { constructor(message = 'Access denied.') { super(403, message, 'ACCESS_DENIED'); } }
export class AmbiguousName extends Error {}
export interface TamperDiagnostic {
	readonly sequence: number;
	readonly entryId?: string;
	readonly reason: string;
	readonly expectedPreviousHash?: string;
	readonly actualPreviousHash?: string;
}

export class TamperDetected extends AppError {
	constructor(public readonly diagnostic: TamperDiagnostic) {
		super(409, `Chain integrity failure at sequence ${diagnostic.sequence}: ${diagnostic.reason}.`, 'TAMPER_DETECTED');
	}
}
export class LexicalError extends AppError {
	constructor(message: string, public readonly line: number, public readonly column: number, public readonly category: string, public readonly lexeme?: string) {
		super(400, message, 'POLICY_LEXICAL_ERROR');
	}
}
export class PolicySyntaxError extends AppError {
	constructor(message: string, public readonly line: number, public readonly column: number, public readonly expected?: string, public readonly actual?: string) {
		super(400, message, 'POLICY_SYNTAX_ERROR');
	}
}
export class EntryNotFound extends AppError { constructor(message = 'Diary entry not found.') { super(404, message, 'ENTRY_NOT_FOUND'); } }
export class ResourceNotFound extends AppError { constructor(message = 'Resource not found.') { super(404, message, 'NOT_FOUND'); } }
export class InvalidPolicyState extends Error {}
export class RequestValidationError extends AppError { constructor(message: string) { super(400, message, 'VALIDATION_ERROR'); } }
export class InputValidationError extends AppError { constructor(message: string) { super(422, message, 'VALIDATION_ERROR'); } }
export class UnsupportedMediaTypeError extends AppError { constructor(message: string) { super(415, message, 'UNSUPPORTED_MEDIA_TYPE'); } }
export class RequestEntityTooLarge extends AppError { constructor(message = 'The uploaded file is too large.') { super(413, message, 'PAYLOAD_TOO_LARGE'); } }
export class ConflictError extends AppError { constructor(message: string) { super(409, message, 'CONFLICT'); } }
export class UnauthorizedError extends AppError { constructor(message = 'Incorrect email or password.') { super(401, message, 'UNAUTHORIZED'); } }
export class GoogleDriveConnectionExpiredError extends AppError { constructor(message = 'Google Drive access expired or was revoked. Reconnect to continue.') { super(401, message, 'GOOGLE_DRIVE_CONNECTION_EXPIRED'); } }
export class GoogleDriveInsufficientPermissionsError extends AppError { constructor() { super(403, 'Google Drive needs additional authorization to list these files. Reconnect Google Drive and approve the requested access.', 'GOOGLE_DRIVE_INSUFFICIENT_PERMISSIONS'); } }
export class AccountLockedError extends AppError { constructor(message = 'This account is currently locked.') { super(423, message, 'ACCOUNT_LOCKED'); } }
export class RateLimitError extends AppError { constructor() { super(429, 'Too many requests. Try again later.', 'RATE_LIMITED'); } }
export class ServiceUnavailableError extends AppError { constructor(message: string) { super(503, message, 'SERVICE_UNAVAILABLE'); } }
export class ProviderFailureError extends AppError { constructor(message: string) { super(502, message, 'PROVIDER_FAILURE'); } }
