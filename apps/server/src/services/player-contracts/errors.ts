// Domain errors of the player contract services (no HTTP dependencies, so the
// services stay unit-testable); the global `onError` renders them.
import type { ErrorStatus } from "@hype/contracts/errors";
import { DomainError } from "@hype/contracts/errors";

export class PlayerContractError extends DomainError {
	constructor(
		status: ErrorStatus,
		code: string,
		message: string,
		details?: Record<string, unknown>,
		options?: { cause?: unknown }
	) {
		super(status, code, message, details, options);
		this.name = "PlayerContractError";
	}
}

export const contractNotFound = () =>
	new PlayerContractError(
		404,
		"PLAYER_CONTRACT_NOT_FOUND",
		"This job does not exist."
	);

export const contractInvalid = (message: string, field?: string) =>
	new PlayerContractError(
		400,
		"PLAYER_CONTRACT_INVALID",
		message,
		field ? { field } : undefined
	);

export const contractWrongState = (message: string) =>
	new PlayerContractError(409, "PLAYER_CONTRACT_WRONG_STATE", message);

/** Documented error codes of the routes (describe({ errors })). */
export const PLAYER_CONTRACT_ERRORS = {
	dailyLimit: { code: "PLAYER_CONTRACT_DAILY_LIMIT", status: 409 },
	insufficientFunds: { code: "INSUFFICIENT_FUNDS", status: 402 },
	invalid: { code: "PLAYER_CONTRACT_INVALID", status: 400 },
	notAuthor: { code: "PLAYER_CONTRACT_NOT_AUTHOR", status: 403 },
	notEligible: { code: "PLAYER_CONTRACT_NOT_ELIGIBLE", status: 403 },
	notFound: { code: "PLAYER_CONTRACT_NOT_FOUND", status: 404 },
	openLimit: { code: "PLAYER_CONTRACT_OPEN_LIMIT", status: 409 },
	runsActive: { code: "PLAYER_CONTRACT_RUNS_ACTIVE", status: 409 },
	wrongState: { code: "PLAYER_CONTRACT_WRONG_STATE", status: 409 },
} as const;
