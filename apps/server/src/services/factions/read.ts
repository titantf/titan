// Faction reads: the leaderboard list, a faction page, and the signed-in
// player's own membership, invites and requests.
import { hasRole } from "@hype/auth";
import type {
	FactionDetail,
	FactionMemberDto,
	FactionPlayer,
	FactionSummary,
	MyFactionPending,
	MyFactions,
} from "@hype/contracts/factions";
import type { FactionRank } from "@hype/contracts/factions-limits";
import { FACTION_RANKS, factionCan } from "@hype/contracts/factions-limits";
import type { PageResult } from "@hype/contracts/pagination";
import {
	FactionMemberModel,
	FactionModel,
	FactionPendingModel,
	mongoose,
	ServerPlaytimeModel,
} from "@hype/db";
import type { UserCard } from "../core/user-cards";
import { loadUserCards } from "../core/user-cards";
import type { FactionLean, MemberLean, PendingLean } from "./dto";
import {
	hours,
	SUMMARY_FIELDS,
	safeColor,
	toPendingDto,
	toSummary,
} from "./dto";
import { loadFactionByTag } from "./guards";

type ObjectId = mongoose.Types.ObjectId;

export interface FactionViewer {
	id: string;
	role?: string | null;
}

const LEADERBOARD_SORT: [string, 1 | -1][] = [
	["score", -1],
	["_id", 1],
];

/** 1-based leaderboard position: factions with more XP, ties broken by _id. */
export async function leaderboardPosition(f: FactionLean): Promise<number> {
	const score = f.score ?? 0;
	const ahead = await FactionModel.countDocuments({
		$or: [{ score: { $gt: score } }, { _id: { $lt: f._id }, score }],
	});
	return ahead + 1;
}

/**
 * GET /api/factions: factions by total XP. With `q`, tag or name prefix
 * matches (case-insensitive, index ranges), still by XP; positions are only
 * given for the unfiltered board.
 */
export async function listFactions(
	page: { limit: number; page: number; skip: number },
	q?: string
): Promise<PageResult<FactionSummary>> {
	const term = q?.trim();
	// Tags are stored upper-case and names have a lower-case key, so both
	// prefixes are plain index ranges (no regex).
	const prefix = (value: string) => ({ $gte: value, $lt: `${value}￿` });
	const filter = term
		? {
				$or: [
					{ tag: prefix(term.toUpperCase()) },
					{ nameKey: prefix(term.toLowerCase()) },
				],
			}
		: {};
	const [rows, total] = await Promise.all([
		FactionModel.find(filter)
			.sort(LEADERBOARD_SORT)
			.skip(page.skip)
			.limit(page.limit)
			.select(SUMMARY_FIELDS)
			.lean<FactionLean[]>(),
		term
			? FactionModel.countDocuments(filter)
			: FactionModel.estimatedDocumentCount(),
	]);
	return {
		items: rows.map((f, i) => toSummary(f, term ? null : page.skip + i + 1)),
		limit: page.limit,
		page: page.page,
		pages: Math.max(1, Math.ceil(total / page.limit)),
		total,
	};
}

const toPlayer = (
	userId: string,
	card: UserCard | undefined,
	steamId = ""
): FactionPlayer => ({
	avatar: card?.avatar ?? "",
	name: card?.name ?? "Unknown",
	steamId: card?.steamId || steamId,
	userId,
});

const RANK_ORDER = new Map<FactionRank, number>(
	FACTION_RANKS.map((r, i) => [r, i])
);

async function membersOf(faction: FactionLean): Promise<FactionMemberDto[]> {
	const rows = await FactionMemberModel.find({ factionId: faction._id })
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
	faction: FactionLean
): Promise<NonNullable<FactionDetail["pending"]>> {
	const rows = await FactionPendingModel.find({
		expiresAt: { $gt: new Date() },
		factionId: faction._id,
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

/** GET /api/factions/:tag */
export async function getFactionDetail(
	tag: string,
	viewer: FactionViewer | null
): Promise<FactionDetail> {
	const faction = await loadFactionByTag(tag);
	const viewerId = viewer ? new mongoose.Types.ObjectId(viewer.id) : null;
	const [members, position, viewerMember, viewerPending] = await Promise.all([
		membersOf(faction),
		leaderboardPosition(faction),
		viewerId
			? FactionMemberModel.findOne({ userId: viewerId })
					.select("factionId rank")
					.lean<{ factionId: ObjectId; rank: FactionRank }>()
			: null,
		viewerId
			? FactionPendingModel.findOne({
					expiresAt: { $gt: new Date() },
					factionId: faction._id,
					userId: viewerId,
				})
					.select("kind")
					.lean<{ kind: "invite" | "request" }>()
			: null,
	]);
	const rank =
		viewerMember && String(viewerMember.factionId) === String(faction._id)
			? viewerMember.rank
			: null;
	// Officers and the owner see the open invites and requests.
	const showPending =
		factionCan(rank, "invite") || factionCan(rank, "requests");
	const owner = members.find((m) => m.rank === "owner");
	return {
		faction: {
			...toSummary(faction, position),
			description: faction.description ?? "",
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
		pending: showPending ? await pendingOf(faction) : null,
		viewer: {
			canJoin: Boolean(viewer) && !viewerMember,
			pending: viewerPending?.kind ?? null,
			rank,
			signedIn: Boolean(viewer),
			staff: {
				disband: hasRole(viewer?.role ?? null, "admin"),
				rename: hasRole(viewer?.role ?? null, "mod"),
			},
		},
	};
}

/** GET /api/factions/me */
export async function getMyFactions(userId: string): Promise<MyFactions> {
	const id = new mongoose.Types.ObjectId(userId);
	const [member, pending] = await Promise.all([
		FactionMemberModel.findOne({ userId: id })
			.select("factionId rank")
			.lean<{ factionId: ObjectId; rank: FactionRank }>(),
		FactionPendingModel.find({ expiresAt: { $gt: new Date() }, userId: id })
			.sort([["createdAt", -1]])
			.limit(100)
			.lean<PendingLean[]>(),
	]);
	const factionIds = [
		...new Set([
			...(member ? [String(member.factionId)] : []),
			...pending.map((p) => String(p.factionId)),
		]),
	];
	const factions =
		factionIds.length > 0
			? await FactionModel.find({ _id: { $in: factionIds } })
					.select(SUMMARY_FIELDS)
					.lean<FactionLean[]>()
			: [];
	const byId = new Map(factions.map((f) => [String(f._id), f]));
	const mine = member ? byId.get(String(member.factionId)) : undefined;
	const toMine = (p: PendingLean): MyFactionPending[] => {
		const f = byId.get(String(p.factionId));
		return f
			? [
					{
						createdAt: (p.createdAt ?? new Date(0)).toISOString(),
						expiresAt: p.expiresAt.toISOString(),
						faction: toSummary(f),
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
						faction: toSummary(mine, await leaderboardPosition(mine)),
						rank: member.rank,
					}
				: null,
		requests: pending.filter((p) => p.kind === "request").flatMap(toMine),
	};
}
