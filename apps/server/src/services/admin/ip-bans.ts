// IP bans on /admin/ip-bans (#673): the list staff see, a ban of an address
// alone, a ban of a player's account plus address, and lifting. The rows and
// the rule for which are in force are shared with the game events
// (../game/server-admin/ip-bans.ts). Audit texts name the row id, never the
// address: the staff log is kept longer than the address itself.
import { hasRole } from "@hype/auth/lib/roles";
import { plainPlayerName } from "@hype/contracts/colour-codes";
import {
	IP_BAN_LIMITS,
	type IpBanInput,
	type IpBanListResponse,
	type IpBanPlayerInput,
	type IpBanPlayerResponse,
	type IpBanRow,
	type IpBanSort,
	type IpBanSource,
	type IpBanStatus,
} from "@hype/contracts/ip-bans";
import {
	GameServerModel,
	IpBanModel,
	type mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { tryToSteamId64 } from "@hype/db/lib/steamid";
import { escapeRegex } from "@hype/db/lib/text";
import { withTransaction } from "@hype/db/lib/tx";

import {
	activeIpBanStages,
	createIpBan,
	hideIps,
	joinIp,
	publicIp,
} from "../game/server-admin/ip-bans";
import { loadPeople, type PersonSummary } from "../support/people";
import { assertBanWithinScope } from "./ban-scope";
import { banFromWebsite } from "./bans";
import { AdminError } from "./errors";
import { logStaffAction, type StaffActor } from "./logs";
import { profileQuery } from "./user-query";

type ObjectId = mongoose.Types.ObjectId;

interface Row {
	_id: ObjectId;
	bannedById?: ObjectId;
	createdAt: Date;
	expiresAt?: Date;
	ip: string;
	reason: string;
	revokedAt?: Date;
	revokedById?: ObjectId;
	serverId?: ObjectId;
	source: IpBanSource;
	steamId?: string;
}

const DAY_MS = 86_400_000;
const { maxDays, maxRows } = IP_BAN_LIMITS;

const personOf = (
	people: Map<string, PersonSummary>,
	id: ObjectId | undefined
) => {
	if (!id) {
		return null;
	}
	const p = people.get(String(id));
	return {
		avatar: p?.avatar || null,
		id: String(id),
		name: plainPlayerName(p?.name) || "Unknown",
	};
};

/**
 * The rows a search finds: the reason, the player's SteamID, a player or
 * issuer by name, and for admins the start of the address. Names are looked up
 * among the people in the bans, so others who share the start of a name never
 * push one of them out.
 */
async function searchFilter(
	q: string | undefined,
	showIp: boolean
): Promise<Record<string, unknown>> {
	const text = q?.trim();
	if (!text) {
		return {};
	}
	const [banned, issuers] = await Promise.all([
		IpBanModel.distinct("steamId"),
		IpBanModel.distinct("bannedById"),
	]);
	const inBans: Record<string, unknown> = {
		$and: [
			profileQuery(text),
			{ $or: [{ steamId: { $in: banned } }, { userId: { $in: issuers } }] },
		],
	};
	const people = await ProfileModel.find(inBans, {
		steamId: 1,
		userId: 1,
	}).lean<{ steamId: string; userId: ObjectId }[]>();
	const steamId = tryToSteamId64(text);
	return {
		$or: [
			{ reason: { $options: "i", $regex: escapeRegex(text) } },
			{
				steamId: {
					$in: [...people.map((p) => p.steamId), steamId ?? []].flat(),
				},
			},
			{ bannedById: { $in: people.map((p) => p.userId) } },
			...(showIp ? [{ ip: { $regex: `^${escapeRegex(text)}` } }] : []),
		],
	};
}

/**
 * IP bans in force, or the ones that ended (kept 30 days), newest first (or
 * oldest first when asked), one
 * page of `maxRows` at a time, optionally only the ones a search finds. Like
 * the session IPs on a player's page, only admins get the address itself.
 */
export async function listIpBans(
	status: IpBanStatus,
	viewer: { role?: string | null },
	{
		cursor,
		q,
		sort = "newest",
	}: { cursor?: string; q?: string; sort?: IpBanSort } = {},
	now = new Date()
): Promise<IpBanListResponse> {
	const showIp = hasRole(viewer.role, "admin");
	const dir: 1 | -1 = sort === "oldest" ? 1 : -1;
	// Both filters may be an $or: one each in an $and.
	const after = {
		$match: {
			$and: [
				await searchFilter(q, showIp),
				cursorFilter(cursor, "createdAt", dir),
			],
		},
	};
	const order = { $sort: { createdAt: dir, _id: dir } };
	const page = { $limit: maxRows + 1 };
	let found: Row[];
	if (status === "active") {
		found = await IpBanModel.aggregate<Row>([
			after,
			order,
			...activeIpBanStages(now),
			page,
		]);
	} else {
		const active = await IpBanModel.aggregate<{ _id: ObjectId }>([
			...activeIpBanStages(now),
			{ $project: { _id: 1 } },
		]);
		found = await IpBanModel.aggregate<Row>([
			{ $match: { _id: { $nin: active.map((r) => r._id) } } },
			after,
			order,
			page,
		]);
	}
	const { items: rows, nextCursor } = cursorPage(found, maxRows, (r) => ({
		id: r._id,
		v: r.createdAt,
	}));
	return { items: await toRows(rows, status, showIp), nextCursor };
}

async function toRows(
	rows: Row[],
	status: IpBanStatus,
	showIp: boolean
): Promise<IpBanRow[]> {
	const steamIds = rows.flatMap((r) => r.steamId ?? []);
	const [users, servers] = await Promise.all([
		UserModel.find({ steamId: { $in: steamIds } }, { steamId: 1 }).lean<
			{ _id: ObjectId; steamId: string }[]
		>(),
		GameServerModel.find(
			{ _id: { $in: rows.flatMap((r) => r.serverId ?? []) } },
			{ name: 1 }
		).lean<{ _id: ObjectId; name?: string }[]>(),
	]);
	const userOf = new Map(users.map((u) => [u.steamId, u._id]));
	const serverName = new Map(servers.map((s) => [String(s._id), s.name]));
	const people = await loadPeople([
		...users.map((u) => u._id),
		...rows.flatMap((r) => [r.bannedById ?? [], r.revokedById ?? []].flat()),
	]);
	return rows.map((r) => ({
		active: status === "active",
		createdAt: r.createdAt.toISOString(),
		expiresAt: r.expiresAt?.toISOString() ?? null,
		id: String(r._id),
		ip: showIp ? r.ip : null,
		issuedBy: personOf(people, r.bannedById),
		liftedAt: r.revokedAt?.toISOString() ?? null,
		liftedBy: personOf(people, r.revokedById),
		player: r.steamId
			? {
					person: personOf(people, userOf.get(r.steamId)),
					steamId: r.steamId,
				}
			: null,
		reason: r.reason,
		serverName: serverName.get(String(r.serverId)) ?? null,
		source: r.source,
	}));
}

/**
 * Ban an address alone, for at most a year. An IP ban reaches every server:
 * staff limited to some servers can't set one.
 */
export async function banIpFromWebsite(
	actor: StaffActor,
	input: IpBanInput,
	now = new Date()
): Promise<{ id: string }> {
	await assertBanWithinScope(actor, null);
	const ip = publicIp(input.ip);
	if (!ip) {
		throw new AdminError(
			400,
			"IP_NOT_PUBLIC",
			"This is a private or reserved address. Only public addresses can be banned."
		);
	}
	const reason = hideIps(input.reason);
	const id = await withTransaction(async (session) => {
		const ipBanId = await createIpBan(
			{
				bannedById: actor.id,
				createdAt: now,
				expiresAt: new Date(now.getTime() + input.expiresInDays * DAY_MS),
				ip,
				reason,
				source: "staff",
			},
			session
		);
		await logStaffAction(
			actor,
			`banned an IP address for ${input.expiresInDays} days (${reason}) [IP ban ${ipBanId}]`,
			{
				on: {
					target: `ip-ban:${ipBanId}`,
					undo: { id: ipBanId, kind: "ip-ban" },
				},
				session,
			}
		);
		return ipBanId;
	});
	return { id };
}

/**
 * Ban a player's account (as on their staff page) and the address of their
 * last join. Nothing is banned when there is no usable address. A ban for
 * every server, so staff limited to some servers can't (checked first).
 */
export async function banPlayerWithIp(
	actor: StaffActor,
	input: Omit<IpBanPlayerInput, "steamId"> & {
		target: { id: string; label: string; steamId: string };
	},
	now = new Date()
): Promise<IpBanPlayerResponse> {
	await assertBanWithinScope(actor, null);
	const { expiresInDays, target } = input;
	const reason = hideIps(input.reason);
	const ip = await joinIp(target.steamId, { now });
	if (!ip) {
		throw new AdminError(
			409,
			"NO_JOIN_IP",
			"This player has not joined an official server from a public address in the last 24 hours. Ban the account on their page instead."
		);
	}
	// The address ends with the account ban, and after a year at the latest:
	// it may belong to someone else by then.
	const days = Math.min(expiresInDays || maxDays, maxDays);
	let ipBanId = "";
	const { banId, reviewId } = await banFromWebsite(
		actor,
		{
			expiresInDays: expiresInDays || undefined,
			// One transaction: the account ban and the IP ban, or neither.
			inTransaction: async (id, session) => {
				ipBanId = await createIpBan(
					{
						banId: id,
						bannedById: actor.id,
						createdAt: now,
						expiresAt: new Date(now.getTime() + days * DAY_MS),
						ip,
						reason,
						source: "staff",
						steamId: target.steamId,
					},
					session
				);
				await logStaffAction(
					actor,
					`banned the IP address of ${target.label} with their account for ${days} days (${reason}) [IP ban ${ipBanId}]`,
					{ session }
				);
			},
			reason,
			target,
		},
		now
	);
	return { banId, ipBanId, reviewId };
}

/**
 * Lift an IP ban: the staff member who issued it, or an admin. A player's own
 * ban stays; lifting that one on their page frees the address too.
 */
export async function liftIpBan(
	actor: StaffActor & { role: string },
	id: string,
	reason: string,
	now = new Date()
): Promise<void> {
	await withTransaction(async (session) => {
		const row = await IpBanModel.findById(id, { bannedById: 1, revokedAt: 1 })
			.session(session)
			.lean<Pick<Row, "bannedById" | "revokedAt"> | null>();
		if (!row) {
			throw new AdminError(404, "IP_BAN_NOT_FOUND", "IP ban not found");
		}
		if (row.revokedAt) {
			throw new AdminError(
				409,
				"IP_BAN_LIFTED",
				"This IP ban is already lifted"
			);
		}
		if (String(row.bannedById) !== String(actor.id)) {
			if (!hasRole(actor.role, "admin")) {
				throw new AdminError(
					403,
					"NOT_ISSUER",
					"Only an admin or the staff member who set this IP ban can lift it"
				);
			}
			// Someone else's IP ban covers every server: so must the admin's role.
			await assertBanWithinScope(actor, null);
		}
		await IpBanModel.updateOne(
			{ _id: id },
			{ $set: { revokedAt: now, revokedById: actor.id } },
			{ session }
		);
		await logStaffAction(actor, `lifted IP ban ${id} (${hideIps(reason)})`, {
			on: { target: `ip-ban:${id}` },
			session,
		});
	});
}
