import { DomainError } from "@hype/contracts/errors";

/**
 * Domain error of the farm services (no HTTP dependencies, so the services
 * stay unit-testable). The global `onError` renders it on the website; the
 * game API turns it into `rejected <code>` (4xx status + code).
 */
export class FarmError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(status: FarmError["status"], code: string, message: string) {
		super(status, code, message);
		this.name = "FarmError";
	}
}

/** Every code the farm routes and events can answer with (OpenAPI + docs). */
export const FARM_ERRORS = {
	alreadyCheckedIn: () =>
		new FarmError(
			409,
			"ALREADY_CHECKED_IN",
			"You already checked in today. Come back tomorrow."
		),
	alreadyRipe: () =>
		new FarmError(409, "CROP_RIPE", "Your crop is ready. Harvest it first."),
	alreadyWateredFriend: () =>
		new FarmError(
			409,
			"FRIEND_ALREADY_WATERED",
			"You already watered this friend's crop today."
		),
	busy: () =>
		new FarmError(409, "FARM_BUSY", "Your farm changed. Please try again."),
	cannotWaterSelf: () =>
		new FarmError(400, "CANNOT_WATER_SELF", "Water your own crop instead."),
	fieldInUse: () =>
		new FarmError(
			409,
			"FIELD_IN_USE",
			"Something is already growing. Harvest it before you plant again."
		),
	friendLimit: (perDay: number) =>
		new FarmError(
			409,
			"FRIEND_LIMIT",
			`You can water ${perDay} friends a day. Come back tomorrow.`
		),
	friendNoCrop: () =>
		new FarmError(
			409,
			"FRIEND_NO_CROP",
			"Your friend has nothing growing that needs water."
		),
	friendTooNew: (days: number) =>
		new FarmError(
			403,
			"FRIENDSHIP_TOO_NEW",
			`You must follow each other for ${days} days before you can water each other's crops.`
		),
	noCrop: () => new FarmError(409, "NO_CROP", "Plant a seed first."),
	noDrips: () =>
		new FarmError(
			409,
			"NO_DRIPS",
			"You are out of drips. A new one comes every 4 minutes."
		),
	noSeed: () =>
		new FarmError(
			409,
			"NO_SEED",
			"You have no seed of that crop. Find one or buy one in the Seed Shop."
		),
	notFriends: () =>
		new FarmError(
			403,
			"NOT_FRIENDS",
			"You can only water the crops of players who follow you back."
		),
	notRipe: () =>
		new FarmError(409, "NOT_RIPE", "Your crop is not ready to harvest yet."),
	playerNotFound: () =>
		new FarmError(404, "PLAYER_NOT_FOUND", "No player with that Steam ID."),
	profileNotFound: () =>
		new FarmError(404, "PROFILE_NOT_FOUND", "Profile not found"),
} as const;

/** `{ status, code }` pairs for `describe({ errors })`. */
export const farmErrorDocs = (
	...keys: (keyof typeof FARM_ERRORS)[]
): { code: string; status: number }[] =>
	keys.map((k) => {
		const e = (FARM_ERRORS[k] as (n: number) => FarmError)(0);
		return { code: e.code, status: e.status };
	});
