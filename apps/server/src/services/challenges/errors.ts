import { DomainError } from "@hype/contracts/errors";

/**
 * Domain errors for the challenges package. Services throw these (they don't
 * depend on Hono); the global `onError` renders them as
 * `{ error: { code, message } }` with their HTTP status.
 */
export type ChallengeErrorCode =
	| "ALREADY_ACCEPTED"
	| "ALREADY_COMPLETED"
	| "ALREADY_DISABLED"
	| "ALREADY_UNLOCKED"
	| "CODE_EXHAUSTED"
	| "CODE_EXPIRED"
	| "CODE_MISSING"
	| "CODE_NOT_FOUND"
	| "CODE_NOT_UNLOCKED"
	| "CODE_TAKEN"
	| "EDIT_CONFLICT"
	| "FORBIDDEN"
	| "GEMS_NEEDED"
	| "GOAL_MET_NOW"
	| "INVALID_INPUT"
	| "LIMIT_EXCEEDED"
	| "NOT_ACCEPTED"
	| "NOT_FOUND"
	| "PRICE_CHANGED"
	| "REQUIREMENTS_UNMET"
	| "SET_UNAVAILABLE";

const STATUS: Record<ChallengeErrorCode, 400 | 403 | 404 | 409> = {
	ALREADY_ACCEPTED: 409,
	ALREADY_COMPLETED: 409,
	ALREADY_DISABLED: 409,
	ALREADY_UNLOCKED: 409,
	CODE_EXHAUSTED: 409,
	CODE_EXPIRED: 409,
	CODE_MISSING: 400,
	CODE_NOT_FOUND: 404,
	CODE_NOT_UNLOCKED: 409,
	CODE_TAKEN: 409,
	EDIT_CONFLICT: 409,
	FORBIDDEN: 403,
	GEMS_NEEDED: 403,
	GOAL_MET_NOW: 409,
	INVALID_INPUT: 400,
	LIMIT_EXCEEDED: 409,
	NOT_ACCEPTED: 409,
	NOT_FOUND: 404,
	PRICE_CHANGED: 409,
	REQUIREMENTS_UNMET: 403,
	SET_UNAVAILABLE: 404,
};

/** User-facing messages (legacy sweetalert texts). */
const MESSAGES: Record<ChallengeErrorCode, string> = {
	ALREADY_ACCEPTED: "You are already on this campaign contract.",
	ALREADY_COMPLETED: "You have already completed this campaign contract.",
	ALREADY_DISABLED: "You already have this campaign contract disabled.",
	ALREADY_UNLOCKED: "You have already unlocked this campaign contract.",
	CODE_EXHAUSTED:
		"This event code has reached the maximum number of uses. Better luck next time.",
	CODE_EXPIRED: "This event code has expired.",
	CODE_MISSING: "You did not enter anything!",
	CODE_NOT_FOUND: "This event code does not exist.",
	CODE_NOT_UNLOCKED: "This event code has not unlocked yet.",
	CODE_TAKEN: "That event code is already in use.",
	EDIT_CONFLICT:
		"Somebody changed this campaign contract meanwhile. Open it again to see their changes.",
	FORBIDDEN: "You are not allowed to do that.",
	GEMS_NEEDED: "Unlock this campaign contract with gems first.",
	GOAL_MET_NOW:
		"Players already have this many points: the goal would be met at once.",
	INVALID_INPUT: "Invalid input.",
	LIMIT_EXCEEDED:
		"When you accept this campaign contract, you will exceed the number of active goals limit. Please disable any unused campaign contracts before accepting this one.",
	NOT_ACCEPTED: "You do not have this campaign contract accepted.",
	NOT_FOUND: "Not found.",
	PRICE_CHANGED:
		"The price of this campaign contract has changed. Nothing was taken: look at the new price and try again.",
	REQUIREMENTS_UNMET:
		"You have one or more campaign contracts to complete before unlocking this.",
	SET_UNAVAILABLE:
		"The campaign contract you are trying to accept either does not exist or is not unlocked yet.",
};

export class ChallengeError extends DomainError {
	declare readonly code: ChallengeErrorCode;
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(
		code: ChallengeErrorCode,
		options: { cause?: unknown; message?: string } = {}
	) {
		super(STATUS[code], code, options.message ?? MESSAGES[code], undefined, {
			cause: options.cause,
		});
		this.name = "ChallengeError";
	}
}
