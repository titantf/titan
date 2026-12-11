import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error of the advent services (no HTTP dependencies); the global
 * `onError` renders it as `{ error: { code, message, details? } }`.
 */
export class AdventError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(
		status: AdventError["status"],
		code: string,
		message: string,
		details?: unknown
	) {
		super(status, code, message, details);
		this.name = "AdventError";
	}
}

export const adventNotFound = () =>
	new AdventError(404, "ADVENT_NOT_FOUND", "There is no advent calendar");

export const adventNotLive = () =>
	new AdventError(
		409,
		"ADVENT_NOT_LIVE",
		"The advent calendar has not started yet"
	);

export const adventOver = () =>
	new AdventError(
		409,
		"ADVENT_OVER",
		"The advent calendar is over. Nothing can be opened now."
	);

export const adventBanned = () =>
	new AdventError(
		403,
		"ADVENT_BANNED",
		"Banned accounts cannot open advent doors"
	);

export const doorNotYet = (day: number) =>
	new AdventError(
		409,
		"ADVENT_DOOR_NOT_YET",
		`Door ${day} opens on its own day (UTC)`
	);

export const doorMissed = (day: number) =>
	new AdventError(
		409,
		"ADVENT_DOOR_MISSED",
		`Door ${day} was missed. Missed doors stay shut.`
	);

export const needPlay = (playedSeconds: number, neededSeconds: number) =>
	new AdventError(
		409,
		"ADVENT_NEED_PLAY",
		"Play 30 minutes on a Titan server today to open this door",
		{ neededSeconds, playedSeconds }
	);

export const snowNeedPlay = () =>
	new AdventError(
		409,
		"ADVENT_SNOW_NEED_PLAY",
		"Each day you play 30 minutes digs out one snowed-in door"
	);

export const snowOrder = (next: number | null) =>
	new AdventError(
		409,
		"ADVENT_SNOW_ORDER",
		"Snowed-in doors are dug out oldest first",
		{ next }
	);

export const doorLocked = (day: number) =>
	new AdventError(
		409,
		"ADVENT_DOOR_LOCKED",
		`Door ${day}'s day has begun: its reward can no longer change`
	);

export const rewardInvalid = (message: string) =>
	new AdventError(400, "ADVENT_REWARD_INVALID", message);
