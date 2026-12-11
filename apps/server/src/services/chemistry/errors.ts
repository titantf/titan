import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error of the Chemistry Set services (no HTTP dependencies, so the
 * services stay unit-testable); the global `onError` renders it.
 */
export class ChemistryError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(
		status: ChemistryError["status"],
		code: string,
		message: string,
		details?: Record<string, unknown>
	) {
		super(status, code, message, details);
		this.name = "ChemistryError";
	}
}

export const setNotFound = () =>
	new ChemistryError(
		404,
		"CHEMISTRY_SET_NOT_FOUND",
		"This Chemistry Set is not on your bench."
	);

/** The error codes the routes document (`describe({ errors })`). */
export const CHEMISTRY_ERRORS = {
	alreadyActive: { code: "CHEMISTRY_ALREADY_ACTIVE", status: 409 },
	alreadyEnded: { code: "CHEMISTRY_SET_ENDED", status: 409 },
	copiesChanged: { code: "CHEMISTRY_COPIES_CHANGED", status: 409 },
	notASet: { code: "NOT_A_CHEMISTRY_SET", status: 400 },
	notEnough: { code: "CHEMISTRY_NOT_ENOUGH_COPIES", status: 409 },
	notFull: { code: "CHEMISTRY_NOT_FULL", status: 409 },
	notFound: { code: "CHEMISTRY_SET_NOT_FOUND", status: 404 },
	notTarget: { code: "CHEMISTRY_TARGET_NOT_ALLOWED", status: 400 },
	overfill: { code: "CHEMISTRY_OVERFILL", status: 409 },
	tooMany: { code: "CHEMISTRY_TOO_MANY_ACTIVE", status: 409 },
} as const;
