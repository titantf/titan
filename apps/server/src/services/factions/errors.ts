import { DomainError } from "@hype/contracts/errors";

/**
 * Errors thrown by the factions services. Free of server imports (env, auth)
 * so the services stay testable; the global `onError` renders them as
 * `{ error: { code, message } }`.
 */
export class FactionError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(status: FactionError["status"], code: string, message: string) {
		super(status, code, message);
		this.name = "FactionError";
	}
}

export const factionNotFound = () =>
	new FactionError(404, "FACTION_NOT_FOUND", "This faction does not exist.");

export const notAMember = () =>
	new FactionError(403, "NOT_A_MEMBER", "You are not in this faction.");

/** The viewer is a member but their rank does not allow the action. */
export const rankTooLow = (what: string) =>
	new FactionError(
		403,
		"FACTION_RANK_TOO_LOW",
		`Your rank in this faction cannot ${what}.`
	);

export const memberNotFound = () =>
	new FactionError(
		404,
		"MEMBER_NOT_FOUND",
		"That player is not in this faction."
	);

export const alreadyInFaction = () =>
	new FactionError(
		409,
		"ALREADY_IN_FACTION",
		"You are already in a faction. Leave it first."
	);

export const factionFull = (cap: number) =>
	new FactionError(
		409,
		"FACTION_FULL",
		`This faction already has ${cap} members.`
	);

/**
 * The row changed between the read and the guarded write (a concurrent kick,
 * promotion or transfer). Nothing was written; reload and try again.
 */
export const factionChanged = () =>
	new FactionError(
		409,
		"FACTION_CHANGED",
		"The faction changed while you were editing it. Reload and try again."
	);
