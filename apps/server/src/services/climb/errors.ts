import { CLIMB_ERRORS } from "@hype/contracts/climb";
import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error of the Climb services (no HTTP dependencies, so the services
 * stay unit-testable); the global `onError` renders it.
 */
export class ClimbError extends DomainError {
	declare readonly status: 403 | 404 | 409 | 410 | 422;
	constructor(
		status: ClimbError["status"],
		code: string,
		message: string,
		details?: unknown
	) {
		super(status, code, message, details);
		this.name = "ClimbError";
	}
}

export const runNotFound = () =>
	new ClimbError(404, CLIMB_ERRORS.notFound, "No such climb run");

export const runNotYours = () =>
	new ClimbError(403, CLIMB_ERRORS.notYours, "This climb run is not yours");

export const runFinished = () =>
	new ClimbError(409, CLIMB_ERRORS.finished, "This climb run is already over");

export const runExpired = () =>
	new ClimbError(410, CLIMB_ERRORS.expired, "This climb run ran out of time");

export const dayClosed = (day: number) =>
	new ClimbError(
		409,
		CLIMB_ERRORS.dayClosed,
		`Daily tower #${day} is not open`
	);

export const replayRejected = (reason: string) =>
	new ClimbError(
		422,
		CLIMB_ERRORS.rejected,
		"These steps could not have been climbed",
		{ reason }
	);
