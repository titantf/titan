/**
 * The API's refusal of every signed-in read until the player has answered the
 * 16+ question (apps/server lib/age-gate.ts). The gate in front of the pages
 * (components/age/age-gate.tsx) asks it, so a page meets this only when its
 * tab does not know yet that the question is open: signed in from another
 * tab, or the read of the viewer failed. That is no failure and no missing
 * page, so the reads pass it on (lib/api.ts, lib/page-read.ts) and the error
 * boundary offers the question (#3455).
 */
import { AGE_REQUIRED_CODE } from "@hype/contracts/age";
import { ApiError } from "@hype/contracts/http-client";

/** `digest` of the error: Next hands a preset one to the client's boundary. */
export const AGE_REQUIRED_DIGEST = "TITAN_AGE_REQUIRED";

/** That refusal with its fixed digest, still an ApiError (403). */
export class AgeRequiredError extends ApiError {
	readonly digest = AGE_REQUIRED_DIGEST;
	constructor(from: ApiError) {
		super(
			from.status,
			AGE_REQUIRED_CODE,
			from.message,
			from.details,
			from.requestId
		);
		this.name = "AgeRequiredError";
	}
}

/** The API's refusal, or the one a server page threw (only its digest is left). */
export function needsAgeAnswer(error: unknown): boolean {
	if (!error || typeof error !== "object") {
		return false;
	}
	const { code, digest } = error as { code?: unknown; digest?: unknown };
	return code === AGE_REQUIRED_CODE || digest === AGE_REQUIRED_DIGEST;
}

/** `error` as an {@link AgeRequiredError} when it is that refusal, else unchanged. */
export const asAgeRequired = (error: unknown): unknown =>
	error instanceof ApiError && needsAgeAnswer(error)
		? new AgeRequiredError(error)
		: error;
