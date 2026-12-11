import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error thrown by social services; the global `onError` renders it as
 * `{ error: { code, message } }`. Kept free of `lib/http` so the services can
 * be unit-tested without the server env (same pattern as forum/errors.ts).
 */
export class SocialError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(status: SocialError["status"], code: string, message = code) {
		super(status, code, message);
		this.name = "SocialError";
	}
}

export const socialNotFound = (message: string) =>
	new SocialError(404, "NOT_FOUND", message);
export const socialForbidden = (message: string) =>
	new SocialError(403, "FORBIDDEN", message);
export const emptyContent = () =>
	new SocialError(400, "EMPTY", "You cannot post nothing!");

/** Mongo duplicate-key error (unique index hit). */
export { isDuplicateKeyError as isDuplicateKey } from "@hype/db/lib/errors";
