import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error thrown by forum services. Routes translate it into the
 * standard `{ error: { code, message } }` response (see ../../routes/forum).
 * Kept free of `lib/http` so services can be unit-tested without the server env.
 */
export class ForumError extends DomainError {
	declare readonly status: 400 | 401 | 403 | 404 | 409 | 429;
	constructor(
		status: ForumError["status"],
		code: string,
		message: string = code,
		options?: { cause?: unknown }
	) {
		super(status, code, message, undefined, options);
		this.name = "ForumError";
	}
}

export const threadNotFound = () =>
	new ForumError(404, "THREAD_NOT_FOUND", "This thread does not exist.");
export const commentNotFound = () =>
	new ForumError(404, "COMMENT_NOT_FOUND", "This comment does not exist.");

/** Mongo duplicate-key error (unique index hit). */
export { isDuplicateKeyError as isDuplicateKey } from "@hype/db/lib/errors";
