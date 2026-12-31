// The public Ban Board (titantf/titan#433): every ban with only its public
// fields, for /bans and the "Ban history" card of a profile, and next to them
// the mutes and gags of the old SourceBans (their own collection, history
// only). Who issued or lifted a ban, staff notes and appeals stay in the admin
// tools; a ban row holds no address or email, and nothing here selects more
// than the fields the board shows.
import type {
	PlayerBanHistory,
	PublicBan,
	PublicBanFilter,
	PublicBanPage,
	PublicBanStatus,
	PublicBanType,
	PublicBanTypeFilter,
} from "@hype/contracts/public-bans";
import {
	BanModel,
	GameServerModel,
	ProfileModel,
	SourceBansCommModel,
} from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";
import {
	isAllServers,
	normalizeServers,
	SCOPE_TAG_PREFIX,
} from "@hype/db/lib/server-scope";
import { isSteamId64 } from "@hype/db/lib/steamid";
import type { PipelineStage, Types } from "mongoose";

import { serverLabel } from "../servers/live";
import { SEARCH_MAX_TIME_MS, withSearchSlot } from "./text-search";
import { shownName } from "./user-cards";

/** Bans listed on a profile's "Ban history" card (the board has the rest). */
export const HISTORY_LIMIT = 10;

/** The only ban fields read: the public ones. */
const PUBLIC_FIELDS = {
	createdAt: 1,
	expiresAt: 1,
	legacyId: 1,
	permanent: 1,
	reason: 1,
	revokedAt: 1,
	servers: 1,
	steamId: 1,
	type: { $literal: "ban" },
} as const;

/** The same of an old mute or gag; its number never looks like a ban's. */
const COMM_FIELDS = {
	createdAt: 1,
	expiresAt: 1,
	legacyId: { $concat: ["SB-", { $toString: "$sbppId" }] },
	permanent: 1,
	reason: 1,
	revokedAt: 1,
	steamId: 1,
	type: 1,
};

interface BanRow {
	_id: Types.ObjectId;
	createdAt?: Date | null;
	expiresAt?: Date | null;
	legacyId?: number | string | null;
	permanent?: boolean | null;
	reason?: string | null;
	revokedAt?: Date | null;
	servers?: string[] | null;
	steamId: string;
	type: PublicBanType;
}

type Filter = Record<string, unknown>;

/** Matches no row. */
const NOTHING: Filter = { _id: { $in: [] } };

/** Mongo filter of one status (every ban for "all"). */
function statusFilter(status: PublicBanFilter, now: Date): Filter {
	if (status === "lifted") {
		return { revokedAt: { $ne: null } };
	}
	if (status === "active") {
		return {
			$or: [{ permanent: true }, { expiresAt: { $gt: now } }],
			revokedAt: null,
		};
	}
	if (status === "expired") {
		return {
			$or: [{ expiresAt: { $lte: now } }, { expiresAt: null }],
			permanent: { $ne: true },
			revokedAt: null,
		};
	}
	return {};
}

/** The same for the old mutes and gags: none is active, whatever its end. */
function commStatusFilter(status: PublicBanFilter): Filter {
	if (status === "active") {
		return NOTHING;
	}
	if (status === "all") {
		return {};
	}
	return { revokedAt: status === "lifted" ? { $ne: null } : null };
}

function statusOf(ban: BanRow, now: Date): PublicBanStatus {
	if (ban.revokedAt) {
		return "lifted";
	}
	if (ban.type !== "ban") {
		return "expired";
	}
	if (ban.permanent || (ban.expiresAt && ban.expiresAt > now)) {
		return "active";
	}
	return "expired";
}

/** "Server #12" for each server id of the page's limited bans (one read). */
async function serverLabels(rows: BanRow[]): Promise<Map<string, string>> {
	const ids = new Set<string>();
	for (const row of rows.filter((r) => !isAllServers(r.servers))) {
		for (const entry of normalizeServers(row.servers)) {
			if (!entry.startsWith(SCOPE_TAG_PREFIX)) {
				ids.add(entry);
			}
		}
	}
	if (ids.size === 0) {
		return new Map();
	}
	const nodes = await GameServerModel.find({ _id: { $in: [...ids] } })
		.select({ legacyId: 1 })
		.lean();
	return new Map(nodes.map((n) => [String(n._id), serverLabel(n)]));
}

function scopeOf(
	servers: BanRow["servers"],
	labels: Map<string, string>
): Pick<PublicBan, "allServers" | "servers"> {
	if (isAllServers(servers)) {
		return { allServers: true, servers: [] };
	}
	return {
		allServers: false,
		servers: normalizeServers(servers).map((entry) =>
			entry.startsWith(SCOPE_TAG_PREFIX)
				? `Mode ${entry.slice(SCOPE_TAG_PREFIX.length)}`
				: `Server #${labels.get(entry) ?? entry.slice(-4)}`
		),
	};
}

/** Public rows for a page of bans: names, avatars and server labels joined. */
async function toPublicBans(rows: BanRow[], now: Date): Promise<PublicBan[]> {
	if (rows.length === 0) {
		return [];
	}
	const steamIds = [...new Set(rows.map((r) => r.steamId))];
	const [profiles, labels] = await Promise.all([
		ProfileModel.find({ steamId: { $in: steamIds } })
			.select({ avatar: 1, name: 1, steamId: 1 })
			.lean(),
		serverLabels(rows),
	]);
	const players = new Map(profiles.map((p) => [p.steamId, p]));
	return rows.map((row) => {
		const profile = players.get(row.steamId);
		const legacy =
			row.legacyId === undefined || row.legacyId === null
				? null
				: String(row.legacyId);
		return {
			...scopeOf(row.servers, labels),
			createdAt: (row.createdAt ?? row._id.getTimestamp()).toISOString(),
			expiresAt:
				row.permanent || !row.expiresAt ? null : row.expiresAt.toISOString(),
			id: legacy ?? String(row._id),
			permanent: Boolean(row.permanent),
			player: {
				avatar: profile?.avatar ?? "",
				name: shownName(profile?.name) || row.steamId,
				steamId: row.steamId,
			},
			reason: row.reason ?? "",
			status: statusOf(row, now),
			type: row.type,
		};
	});
}

/** Everybody with a row of this type: about a thousand, read from an index. */
async function listedSteamIds(type: PublicBanTypeFilter): Promise<string[]> {
	const [bans, comms] = await Promise.all([
		type === "all" || type === "ban" ? BanModel.distinct("steamId") : [],
		type === "ban" ? [] : SourceBansCommModel.distinct("steamId"),
	]);
	return [...new Set([...bans, ...comms])];
}

/**
 * SteamIDs a board search matches: a SteamID64 is itself, anything else is
 * the start of a player name (null when the search is empty). Names are looked
 * up only among the players on the board: the first few of all players whose
 * name starts with "a" are seldom the banned ones (#5344). They are compared
 * as the board shows them: a stored name can start with a colour code.
 */
async function searchedSteamIds(
	q: string,
	type: PublicBanTypeFilter
): Promise<string[] | null> {
	const term = q.trim();
	if (!term) {
		return null;
	}
	if (isSteamId64(term)) {
		return [term];
	}
	const profiles = await withSearchSlot(async () =>
		ProfileModel.find({
			steamId: { $in: await listedSteamIds(type) },
		})
			.select({ name: 1, steamId: 1 })
			.maxTimeMS(SEARCH_MAX_TIME_MS)
			.lean()
			.exec()
	);
	const start = shownName(term).toLowerCase();
	return profiles
		.filter((p) => shownName(p.name).toLowerCase().startsWith(start))
		.map((p) => p.steamId);
}

interface Asked {
	status: PublicBanFilter;
	/** The players it is about; null for everyone. */
	steamIds: string[] | null;
	type: PublicBanTypeFilter;
}

/** One filter per collection for what was asked. */
function filtersOf({ status, steamIds, type }: Asked, now: Date) {
	const who = steamIds ? { steamId: { $in: steamIds } } : {};
	const ofType = type === "all" ? {} : { type };
	return {
		bans:
			type === "all" || type === "ban"
				? { ...statusFilter(status, now), ...who }
				: NOTHING,
		comms:
			type === "ban"
				? NOTHING
				: { ...commStatusFilter(status), ...who, ...ofType },
	};
}

const NEWEST: PipelineStage.Sort = { $sort: { createdAt: -1, _id: -1 } };

/** One page, newest first over both collections, and how many rows match. */
async function readRows(
	asked: Asked,
	now: Date,
	{ limit, skip }: { limit: number; skip: number }
): Promise<[BanRow[], number]> {
	const { bans, comms } = filtersOf(asked, now);
	// Each collection gives at most the rows up to the end of the page.
	const first: PipelineStage.Limit = { $limit: skip + limit };
	const [rows, banCount, commCount] = await Promise.all([
		BanModel.aggregate<BanRow>([
			{ $match: bans },
			NEWEST,
			first,
			{ $project: PUBLIC_FIELDS },
			{
				$unionWith: {
					coll: SourceBansCommModel.collection.collectionName,
					pipeline: [
						{ $match: comms },
						NEWEST,
						first,
						{ $project: COMM_FIELDS },
					],
				},
			},
			NEWEST,
			{ $skip: skip },
			{ $limit: limit },
		]),
		BanModel.countDocuments(bans),
		SourceBansCommModel.countDocuments(comms),
	]);
	return [rows, banCount + commCount];
}

export interface BanBoardQuery {
	limit: number;
	page: number;
	q?: string;
	status: PublicBanFilter;
	steamId?: string;
	type: PublicBanTypeFilter;
}

/** One page of the Ban Board, newest first. */
export async function banBoard(query: BanBoardQuery): Promise<PublicBanPage> {
	const now = new Date();
	const { limit, page } = query;
	const matched = query.steamId
		? [query.steamId]
		: await searchedSteamIds(query.q ?? "", query.type);
	if (matched && matched.length === 0) {
		return pageResult([], 0, { limit, page });
	}
	const [rows, total] = await readRows(
		{ status: query.status, steamIds: matched, type: query.type },
		now,
		{ limit, skip: (page - 1) * limit }
	);
	return pageResult(await toPublicBans(rows, now), total, { limit, page });
}

/**
 * A player's latest bans (and old mutes and gags, by `type`), how many they
 * have and whether a ban is in force.
 */
export async function playerBanHistory(
	steamId: string,
	type: PublicBanTypeFilter
): Promise<PlayerBanHistory> {
	const now = new Date();
	const [[rows, total], active] = await Promise.all([
		readRows({ status: "all", steamIds: [steamId], type }, now, {
			limit: HISTORY_LIMIT,
			skip: 0,
		}),
		BanModel.exists({ ...statusFilter("active", now), steamId }),
	]);
	return {
		active: active !== null,
		items: await toPublicBans(rows, now),
		total,
	};
}
