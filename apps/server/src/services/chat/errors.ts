import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error thrown by chat services (which must not import the HTTP layer
 * so they stay testable without server env). The chat router maps it to the
 * standard `{ error: { code, message } }` response.
 */
export class ChatError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409 | 429;
	constructor(
		status: ChatError["status"],
		code: string,
		message: string = code,
		options?: ErrorOptions
	) {
		super(status, code, message, undefined, options);
		this.name = "ChatError";
	}
}

/** MongoDB duplicate-key error (E11000). */
export { isDuplicateKeyError } from "@hype/db/lib/errors";
