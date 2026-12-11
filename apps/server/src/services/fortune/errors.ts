import { DomainError } from "@hype/contracts/errors";
import type { FortuneErrorCode } from "@hype/contracts/fortune-errors";
import {
	FORTUNE_ERRORS,
	FortuneRuleError,
} from "@hype/contracts/fortune-errors";

/**
 * Domain error of the Fort Fortune services (no HTTP dependencies). Codes,
 * statuses and texts come from the one table in @hype/contracts/fortune-errors,
 * shared with the web's fixture mode. The global `onError` renders it.
 */
export class FortuneError extends DomainError {
	declare readonly code: FortuneErrorCode;
	declare readonly status: 400 | 403 | 404 | 409;

	constructor(code: FortuneErrorCode, options?: { cause?: unknown }) {
		const def = FORTUNE_ERRORS[code];
		super(def.status, code, def.message, undefined, options);
		this.name = "FortuneError";
	}
}

export const fortuneError = (code: FortuneErrorCode): FortuneError =>
	new FortuneError(code);

/**
 * Runs a pure rule of @hype/contracts/fortune-board and turns the
 * `FortuneRuleError` it throws for a refused move into the HTTP error.
 */
export function rule<T>(fn: () => T): T {
	try {
		return fn();
	} catch (error) {
		if (error instanceof FortuneRuleError) {
			throw new FortuneError(error.code, { cause: error });
		}
		throw error;
	}
}

/** `{ status, code }` pairs for `describe({ errors })`. */
export const fortuneErrorDocs = (
	...codes: FortuneErrorCode[]
): { code: string; status: number }[] =>
	codes.map((code) => ({ code, status: FORTUNE_ERRORS[code].status }));
