// Guild reads: the leaderboard list, a guild page, and the signed-in
// player's own membership, invites and requests.
import { hasRole } from "@hype/auth";
import type {
	GuildDetail,
	GuildMemberDto,
	GuildPlayer,
	GuildRankingBoard,
	GuildSummary,
	MyGuildPending,
	MyGuilds,
} from "@hype/contracts/guilds";
import {
	GUILD_RANKS,
	type GuildRank,
	guildCan,
} from "@hype/contracts/guilds-limits";
import type { PageResult } from "@hype/contracts/pagination";
import {
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	mongoose,
	ServerPlaytimeModel,
} from "@hype/db";
import { escapeRegex } from "@hype/db/lib/text";

import { opensEveryPage } from "../../lib/owner-or-root";
import { shownRole } from "../../lib/staff-buttons";
import { loadUserCards, type UserCard } from "../core/user-cards";
import {
	type GuildLean,
	hours,
	type MemberLean,
	type PendingLean,
	SUMMARY_FIELDS,
	safeColor,
	toPendingDto,
	toSummary,
} from "./dto";
import { loadGuildByTag } from "./guards";

type ObjectId = mongoose.Types.ObjectId;

export interface GuildViewer {
	id: string;
	role?: string | null;
}

/** The order of each board; ties go to the older guild (_id). */
const BOARD_SORT: Record<GuildRankingBoard, [string, 1 | -1][]> = {
	all: [
		["score", -1],
		["_id", 1],
	],
	season: [
		["seasonScore", -1],
		["_id", 1],
	],
};

/**
 * 1-based place on a board (the season board unless asked): guilds with a
 * higher score, ties broken by _id.
 */
export async function leaderboardPosition(
	f: GuildLean,
	board: GuildRankingBoard = "season"
): Promise<number> {
	const field = board === "all" ? "score" : "seasonScore";
	const value = (board === "all" ? f.score : f.seasonScore) ?? 0;
	const ahead = await GuildModel.countDocuments({
		$or: [{ [field]: { $gt: value } }, { _id: { $lt: f._id }, [field]: value }],
	});
	return ahead + 1;
}

/** Where a word of a guild's name starts: GUILD_NAME_RE allows single spaces only. */
const WORD_START = "(?:^| )";

/**
 * GET /api/guilds: guilds by this season's score (#1207: members' season XP
 * plus the guild's weekly scores), or by members' total XP on the all-time
 * board. With `q`, the guilds whose tag, or a word of whose name, starts with
 * it (case-insensitive), same order; positions are only given for the unfiltered board.
 */
export async function listGuilds(
	page: { limit: number; page: number; skip: number },
	q?: string,
	board: GuildRankingBoard = "season"
): Promise<PageResult<GuildSummary>> {
	const term = q?.trim();
	// Tags are stored upper-case and names have a lower-case key, so neither
	// search needs a case-blind one. A tag matches from its start (an index
	// range), a name from the start of any of its words (#5831).
	const tag = term?.toUpperCase();
	const filter = term
		? {
				$or: [
					{ tag: { $gte: tag, $lt: `${tag}\uffff` } },
					{
						nameKey: {
							$regex: `${WORD_START}${escapeRegex(term.toLowerCase())}`,
						},
					},
				],
			}
		: {};
	const [rows, total] = await Promise.all([
		GuildModel.find(filter)
			.sort(BOARD_SORT[board])
			.skip(page.skip)
			.limit(page.limit)
			.select(SUMMARY_FIELDS)
			.lean<GuildLean[]>(),
		term
			? GuildModel.countDocuments(filter)
			: GuildModel.estimatedDocumentCount(),
	]);
	return {
		items: rows.map((f, i) => toSummary(f, term ? null : page.skip + i + 1)),
		limit: page.limit,
		page: page.page,
		pages: Math.max(1, Math.ceil(total / page.limit)),
		total,
	};
}

export const toPlayer = (
	userId: string,
	card: UserCard | undefined,
	steamId = ""
): GuildPlayer => ({
	avatar: card?.avatar ?? "",
	name: card?.name ?? "Unknown",
	steamId: card?.steamId || steamId,
	userId,
});

const RANK_ORDER = new Map<GuildRank, number>(
	GUILD_RANKS.map((r, i) => [r, i])
);

async function membersOf(guild: GuildLean): Promise<GuildMemberDto[]> {
	const rows = await GuildMemberModel.find({ guildId: guild._id })
		.sort([
			["joinedAt", 1],
			["_id", 1],
		])
		.lean<MemberLean[]>();
	const steamIds = rows.map((r) => r.steamId).filter(Boolean) as string[];
	const [cards, playtimes] = await Promise.all([
		loadUserCards(rows.map((r) => r.userId)),
		steamIds.length > 0
			? ServerPlaytimeModel.find({ steamId: { $in: steamIds } })
					.select("steamId total")
					.lean<{ steamId: string; total?: number }[]>()
			: Promise.resolve([]),
	]);
	const played = new Map(playtimes.map((p) => [p.steamId, p.total ?? 0]));
	return rows
		.map((r) => {
			const card = cards.get(String(r.userId));
			const steamId = card?.steamId || r.steamId || "";
			const seconds = played.get(steamId);
			return {
				avatar: card?.avatar ?? "",
				hoursPlayed: seconds === undefined ? null : hours(seconds),
				joinedAt: (r.joinedAt ?? new Date(0)).toISOString(),
				level: card?.level ?? 0,
				name: card?.name ?? "Unknown",
				nameColor: safeColor(card?.nameColor),
				rank: r.rank,
				rebirths: card?.rebirths,
				steamId,
				userId: String(r.userId),
				xp: card?.score ?? 0,
			};
		})
		.sort(
			(a, b) =>
				(RANK_ORDER.get(a.rank) ?? 9) - (RANK_ORDER.get(b.rank) ?? 9) ||
				a.joinedAt.localeCompare(b.joinedAt)
		);
}

async function pendingOf(
	guild: GuildLean
): Promise<NonNullable<GuildDetail["pending"]>> {
	const rows = await GuildPendingModel.find({
		expiresAt: { $gt: new Date() },
		guildId: guild._id,
	})
		.sort([["createdAt", -1]])
		.limit(200)
		.lean<PendingLean[]>();
	const cards = await loadUserCards(rows.map((r) => r.userId));
	const dto = rows.map((r) =>
		toPendingDto(
			r,
			toPlayer(String(r.userId), cards.get(String(r.userId)), r.steamId)
		)
	);
	return {
		invites: dto.filter((d) => d.kind === "invite"),
		requests: dto.filter((d) => d.kind === "request"),
	};
}

/** Tag of the guild with this id (the viewer's own guild elsewhere), or null. */
async function tagOf(guildId: ObjectId | undefined): Promise<string | null> {
	if (!guildId) {
		return null;
	}
	const row = await GuildModel.findById(guildId)
		.select("tag")
		.lean<{ tag: string }>();
	return row?.tag ?? null;
}

/** GET /api/guilds/:tag */
export async function getGuildDetail(
	tag: string,
	viewer: GuildViewer | null
): Promise<GuildDetail> {
	const guild = await loadGuildByTag(tag);
	const viewerId = viewer ? new mongoose.Types.ObjectId(viewer.id) : null;
	const [members, position, viewerMember, viewerPending] = await Promise.all([
		membersOf(guild),
		leaderboardPosition(guild),
		viewerId
			? GuildMemberModel.findOne({ userId: viewerId })
					.select("guildId rank")
					.lean<{ guildId: ObjectId; rank: GuildRank }>()
			: null,
		viewerId
			? GuildPendingModel.findOne({
					expiresAt: { $gt: new Date() },
					guildId: guild._id,
					userId: viewerId,
				})
					.select("kind")
					.lean<{ kind: "invite" | "request" }>()
			: null,
	]);
	const inThis =
		viewerMember && String(viewerMember.guildId) === String(guild._id);
	const rank = inThis ? viewerMember.rank : null;
	// Root runs the members and settings of every guild (#5077); the owner does already.
	const manage = rank !== "owner" && opensEveryPage(shownRole(viewer?.role));
	// Officers, the owner and root see the open invites and requests.
	const showPending =
		manage || guildCan(rank, "invite") || guildCan(rank, "requests");
	const owner = members.find((m) => m.rank === "owner");
	return {
		guild: {
			...toSummary(guild, position),
			description: guild.description ?? "",
			owner: owner
				? {
						avatar: owner.avatar,
						name: owner.name,
						steamId: owner.steamId,
						userId: owner.userId,
					}
				: null,
		},
		members,
		pending: showPending ? await pendingOf(guild) : null,
		viewer: {
			canJoin: Boolean(viewer) && !viewerMember,
			guildTag: inThis ? guild.tag : await tagOf(viewerMember?.guildId),
			pending: viewerPending?.kind ?? null,
			rank,
			signedIn: Boolean(viewer),
			staff: {
				disband: hasRole(shownRole(viewer?.role), "admin"),
				manage,
				rename: hasRole(shownRole(viewer?.role), "mod"),
			},
			userId: viewer?.id ?? null,
		},
	};
}

/** GET /api/guilds/me */
export async function getMyGuilds(userId: string): Promise<MyGuilds> {
	const id = new mongoose.Types.ObjectId(userId);
	const [member, pending] = await Promise.all([
		GuildMemberModel.findOne({ userId: id })
			.select("guildId rank")
			.lean<{ guildId: ObjectId; rank: GuildRank }>(),
		GuildPendingModel.find({ expiresAt: { $gt: new Date() }, userId: id })
			.sort([["createdAt", -1]])
			.limit(100)
			.lean<PendingLean[]>(),
	]);
	const guildIds = [
		...new Set([
			...(member ? [String(member.guildId)] : []),
			...pending.map((p) => String(p.guildId)),
		]),
	];
	const guilds =
		guildIds.length > 0
			? await GuildModel.find({ _id: { $in: guildIds } })
					.select(SUMMARY_FIELDS)
					.lean<GuildLean[]>()
			: [];
	const byId = new Map(guilds.map((f) => [String(f._id), f]));
	const mine = member ? byId.get(String(member.guildId)) : undefined;
	const toMine = (p: PendingLean): MyGuildPending[] => {
		const f = byId.get(String(p.guildId));
		return f
			? [
					{
						createdAt: (p.createdAt ?? new Date(0)).toISOString(),
						expiresAt: p.expiresAt.toISOString(),
						guild: toSummary(f),
						id: String(p._id),
						kind: p.kind,
					},
				]
			: [];
	};
	return {
		invites: pending.filter((p) => p.kind === "invite").flatMap(toMine),
		membership:
			member && mine
				? {
						guild: toSummary(mine, await leaderboardPosition(mine)),
						rank: member.rank,
					}
				: null,
		requests: pending.filter((p) => p.kind === "request").flatMap(toMine),
	};
}
