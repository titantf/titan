// The creations area's domain error. Every failure is a DomainError the
// global onError renders as hype's one error body; codes are the platform's
// common ones or TF2_CREATION_ERROR_CODES.

import type { ErrorStatus } from "@hype/contracts/errors";
import { DomainError } from "@hype/contracts/errors";
import type {
	Issue,
	Tf2CreationErrorCode,
} from "@hype/contracts/tf2-creations/common";

type Code = Tf2CreationErrorCode | "FORBIDDEN" | "NOT_FOUND";

export class Tf2CreationError extends DomainError {
	constructor(
		status: ErrorStatus,
		code: Code,
		message: string,
		options: { cause?: unknown; issues?: readonly Issue[] } = {}
	) {
		super(
			status,
			code,
			message,
			options.issues ? { issues: [...options.issues] } : undefined,
			{ cause: options.cause }
		);
		this.name = "Tf2CreationError";
	}
}

/**
 * The one answer for a slug nobody may see: a missing document and someone
 * else's private one read the same, so a private creation never leaks.
 */
export function creationNotFound(): Tf2CreationError {
	return new Tf2CreationError(404, "NOT_FOUND", "Creation not found");
}
