// The trading board's domain error and the few shapes it takes. Every error
// is a DomainError, rendered by the global onError as hype's one error body;
// codes are hype's common ones or TF2_TRADING_ERROR_CODES.

import type { ErrorStatus } from "@hype/contracts/errors";
import { DomainError } from "@hype/contracts/errors";
import {
	plainTextMessage,
	plainTextProblem,
} from "@hype/contracts/tf2-shared/plain-text";
import type {
	Tf2TradingErrorCode,
	Tf2TradingIssue,
} from "@hype/contracts/tf2-trading/errors";
import {
	findForbiddenOffer,
	forbiddenOfferMessage,
} from "@hype/contracts/tf2-trading/offer-rule";
import type { PostKind } from "@hype/contracts/tf2-trading/posts";

type Code =
	| Tf2TradingErrorCode
	| "FORBIDDEN"
	| "NOT_FOUND"
	| "UNAUTHORIZED"
	| "VALIDATION_ERROR";

export interface Tf2TradingErrorOptions {
	cause?: unknown;
	issues?: readonly Tf2TradingIssue[];
	/** When the request may be tried again (bump cooldown, Steam limits). */
	retryAt?: Date;
}

/** A failed trading rule. `retryAfterSeconds` gives cooldowns a Retry-After header. */
export class Tf2TradingError extends DomainError {
	readonly retryAt: Date | undefined;
	readonly retryAfterSeconds: number | undefined;

	constructor(
		status: ErrorStatus,
		code: Code,
		message: string,
		{ cause, issues, retryAt }: Tf2TradingErrorOptions = {}
	) {
		const details =
			issues || retryAt
				? {
						...(issues ? { issues: [...issues] } : {}),
						...(retryAt ? { retryAt: retryAt.toISOString() } : {}),
					}
				: undefined;
		super(status, code, message, details, { cause });
		this.name = "Tf2TradingError";
		this.retryAt = retryAt;
		this.retryAfterSeconds = retryAt
			? Math.max(1, Math.ceil((retryAt.getTime() - Date.now()) / 1000))
			: undefined;
	}
}

export const POST_NAMES: Readonly<Record<PostKind, string>> = {
	classified: "Order",
	listing: "Listing",
};

export function notFound(what: string): Tf2TradingError {
	return new Tf2TradingError(404, "NOT_FOUND", `${what} not found`);
}

/** A 400 for input that parses but breaks a rule, pointing at one field. */
export function invalidInput(message: string, path = ""): Tf2TradingError {
	return new Tf2TradingError(400, "VALIDATION_ERROR", message, {
		issues: [{ message, path }],
	});
}

export function closedError(kind: PostKind): Tf2TradingError {
	return new Tf2TradingError(
		409,
		"POST_CLOSED",
		`This ${POST_NAMES[kind].toLowerCase()} is closed`
	);
}

/**
 * The plain text rule (contracts tf2-shared/plain-text.ts) for one text field: no HTML
 * tag and no control character is ever stored. The contract schemas refine
 * with the same rule; services assert it again so no caller can skip it.
 */
export function assertPlainText(text: string, path: string): void {
	const problem = plainTextProblem(text);
	if (problem) {
		throw invalidInput(plainTextMessage(problem), path);
	}
}

/**
 * The offer rule (contracts offer-rule.ts) for one free-text field: notes,
 * wanted-offers texts and comments are plain text and may not offer real
 * money, gift cards, crypto or titan.tf currency. The contract schemas
 * refine with the same rules; services assert them again so no caller can
 * skip them.
 */
export function assertAllowedText(text: string, path: string): void {
	assertPlainText(text, path);
	const offer = findForbiddenOffer(text);
	if (offer) {
		const message = forbiddenOfferMessage(offer);
		throw new Tf2TradingError(400, "OFFER_NOT_ALLOWED", message, {
			issues: [{ message, path }],
		});
	}
}
