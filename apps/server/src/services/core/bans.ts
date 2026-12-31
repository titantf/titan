import { DomainError } from "@hype/contracts/errors";
import { BanModel, type mongoose, UserModel } from "@hype/db";
import {
	activeBanFilter,
	type BanScope,
	longestActiveBan,
	userMirrorBanned,
} from "@hype/db/lib/bans";
import { ALL_SERVERS, normalizeServers } from "@hype/db/lib/server-scope";
import { ambientSession } from "@hype/db/lib/tx";

type Id = string | mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export interface BanInfo {
	createdAt: Date;
	expiresAt: Date | null;
	id: string;
	/** Legacy ban id when imported (shown as "Ban ID"). */
	legacyId: number | string | null;
	permanent: boolean;
	reason: string;
	/** `["*"]`: every server and the website; else only those game servers. */
	servers: string[];
}

/**
 * Active ban of a player. Legacy rule: a row is active if length = 0
 * (permanent) or date + length > now; a permanent ban takes precedence.
 * Falls back to the Better Auth admin-plugin ban on the user document.
 * `scope`: the website (default) only counts bans for every server; a game
 * server passes itself and also gets the bans limited to it.
 */
export async function getActiveBan(
	steamId: string,
	now = new Date(),
	scope: BanScope = "site"
): Promise<BanInfo | null> {
	const row = await longestActiveBan(steamId, now, null, scope);
	if (row) {
		return {
			createdAt: row.createdAt,
			expiresAt: row.permanent ? null : (row.expiresAt ?? null),
			id: String(row._id),
			legacyId: row.legacyId ?? null,
			permanent: row.permanent,
			reason: row.reason,
			servers: normalizeServers(row.servers),
		};
	}
	const user = await UserModel.findOne({ steamId })
		.select({
			banExpires: 1,
			banned: 1,
			banReason: 1,
			movedAt: 1,
			updatedAt: 1,
		})
		.lean();
	if (!(user && userMirrorBanned(user, now))) {
		return null;
	}
	// An account a player was moved away from (#246) never opens again.
	const expiresAt = user.movedAt ? null : (user.banExpires ?? null);
	return {
		createdAt: user.updatedAt,
		expiresAt,
		id: String(user._id),
		legacyId: null,
		permanent: !expiresAt,
		reason: user.banReason ?? "",
		servers: [ALL_SERVERS],
	};
}

/* ------------------------- the transfer refusal --------------------------- */

/** One side of a move of items or currency between two accounts. */
export interface BanParty {
	steamId?: string | null;
	userId: Id;
}

/** The caller is banned: nothing may leave or reach the account. */
export const BANNED = "BANNED";
/** The other account of the move is banned. */
export const PARTNER_BANNED = "PARTNER_BANNED";

/** `403 BANNED` or `409 PARTNER_BANNED`, rendered by the global `onError`. */
export class BanRefusal extends DomainError {
	constructor(code: typeof BANNED | typeof PARTNER_BANNED) {
		super(
			code === BANNED ? 403 : 409,
			code,
			code === BANNED
				? "Your account is banned. Banned accounts cannot trade, sell, buy or gift."
				: "The other player cannot trade right now."
		);
		this.name = "BanRefusal";
	}
}

/** Those of `steamIds` with an active `Ban` row. */
async function withBanRow(
	steamIds: string[],
	now: Date,
	session?: Session | null
): Promise<string[]> {
	if (steamIds.length === 0) {
		return [];
	}
	const rows = await BanModel.find(
		activeBanFilter({ $in: steamIds }, now),
		{ steamId: 1 },
		session ? { session } : {}
	).lean<{ steamId: string }[]>();
	return rows.map((r) => r.steamId);
}

const idsIn = (steamIds: readonly (string | null | undefined)[]): string[] => [
	...new Set(
		steamIds.filter((id): id is string => typeof id === "string" && id !== "")
	),
];

/**
 * Which of `parties` have an active ban: a `Ban` row for their SteamID64 (the
 * one stored on the user, and the one the caller knows) or the Better Auth
 * mirror on the user. Read inside the caller's transaction when `session` is
 * given, with the server's clock. Outside of one, the bans of the SteamIDs the
 * caller knows do not wait for the users (#3182).
 */
export async function bannedAmong(
	parties: BanParty[],
	now: Date,
	session?: Session | null
): Promise<boolean[]> {
	if (parties.length === 0) {
		return [];
	}
	const readUsers = async () =>
		await UserModel.find(
			{ _id: { $in: parties.map((p) => p.userId) } },
			{ banExpires: 1, banned: 1, movedAt: 1, steamId: 1 },
			session ? { session } : {}
		).lean<
			{
				_id: mongoose.Types.ObjectId;
				banExpires?: Date | null;
				banned?: boolean | null;
				movedAt?: Date | null;
				steamId?: string | null;
			}[]
		>();
	// A transaction takes one read at a time, so there all SteamIDs go last.
	const inTransaction = Boolean(session ?? ambientSession());
	const known = inTransaction ? [] : idsIn(parties.map((p) => p.steamId));
	const [users, early] = inTransaction
		? [await readUsers(), []]
		: await Promise.all([readUsers(), withBanRow(known, now)]);
	const byId = new Map(users.map((u) => [String(u._id), u]));
	const steamIdsOf = (party: BanParty): string[] =>
		idsIn([party.steamId, byId.get(String(party.userId))?.steamId]);
	const asked = new Set(known);
	const rest = idsIn(parties.flatMap(steamIdsOf)).filter(
		(id) => !asked.has(id)
	);
	const withRow = new Set([
		...early,
		...(await withBanRow(rest, now, session)),
	]);
	return parties.map((party) => {
		const user = byId.get(String(party.userId));
		return (
			(user ? userMirrorBanned(user, now) : false) ||
			steamIdsOf(party).some((id) => withRow.has(id))
		);
	});
}

/**
 * Refuse a move between accounts while either side has an active ban. The
 * caller's own ban is `403 BANNED`; a ban of any other party is
 * `409 PARTNER_BANNED`. `actor` is null on paths nobody is signed in for.
 */
export async function assertNotBanned(
	actor: BanParty | null,
	others: BanParty[],
	now: Date,
	session?: Session | null
): Promise<void> {
	const parties = actor ? [actor, ...others] : others;
	const banned = await bannedAmong(parties, now, session);
	if (actor && banned[0]) {
		throw new BanRefusal(BANNED);
	}
	if (banned.some(Boolean)) {
		throw new BanRefusal(PARTNER_BANNED);
	}
}
