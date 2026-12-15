import { DomainError } from "@hype/contracts/errors";

/**
 * Errors thrown by the guilds services. Free of server imports (env, auth)
 * so the services stay testable; the global `onError` renders them as
 * `{ error: { code, message } }`.
 */
export class GuildError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409 | 429;
	constructor(status: GuildError["status"], code: string, message: string) {
		super(status, code, message);
		this.name = "GuildError";
	}
}

export const guildNotFound = () =>
	new GuildError(404, "GUILD_NOT_FOUND", "This guild does not exist.");

export const notAMember = () =>
	new GuildError(403, "NOT_A_MEMBER", "You are not in this guild.");

/** The viewer is a member but their rank does not allow the action. */
export const rankTooLow = (what: string) =>
	new GuildError(
		403,
		"GUILD_RANK_TOO_LOW",
		`Your rank in this guild cannot ${what}.`
	);

export const memberNotFound = () =>
	new GuildError(404, "MEMBER_NOT_FOUND", "That player is not in this guild.");

export const alreadyInGuild = () =>
	new GuildError(
		409,
		"ALREADY_IN_GUILD",
		"You are already in a guild. Leave it first."
	);

export const guildFull = (cap: number) =>
	new GuildError(409, "GUILD_FULL", `This guild already has ${cap} members.`);

/**
 * The row changed between the read and the guarded write (a concurrent kick,
 * promotion or transfer). Nothing was written; reload and try again.
 */
export const guildChanged = () =>
	new GuildError(
		409,
		"GUILD_CHANGED",
		"The guild changed while you were editing it. Reload and try again."
	);
