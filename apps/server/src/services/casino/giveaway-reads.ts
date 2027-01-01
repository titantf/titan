// The lists and pages of the giveaways (legacy load_giveaways.php,
// load_more_giveaways.php, view_giveaway.php, get_giveaway_status.php). A
// guild-only one (#6337) is on them for the members of its guild and nobody
// else; staff open it by its address, look and do not enter.
import type { GiveawayDetail, GiveawayRow } from "@hype/contracts/casino";
import {
	countsForGuild,
	NEW_MEMBER_WAIT_MS,
} from "@hype/contracts/guilds-rules";
import {
	GIVEAWAY_RULES,
	GiveawayEntryModel,
	GiveawayItemModel,
	GiveawayModel,
	GuildMemberModel,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { verifySeed } from "@hype/db/lib/fair";
import { renderContentMarkdown } from "../core/format";
import type { Membership } from "../guilds/claim";
import { guildPostAccess } from "../guilds/post-access";
import { loadPostGuilds } from "../social/post-guilds";
import { cached, clearCache } from "../stats/cache";
import {
	groupedItemViews,
	NUMBER_DESC,
	numberCursorFilter,
	numberCursorPage,
	summaryOf,
	userSummaries,
} from "./common";
import { giveawayEntryCounts } from "./giveaway-entry-counts";
import { giveawayCommentCounts, giveawayPostId } from "./giveaway-post";
import type { GiveawayDoc, ObjectId } from "./types";

const NUMBER_RE = /^\d{1,9}$/;

/** Who looks. Without a role: a player like any other. */
export type GiveawayViewer = { id: string; role?: string | null } | null;

type GuildMark = Pick<GiveawayDoc, "guildId" | "guildOnly">;

/** The rule of a guild-only post: members write, staff read, others nothing. */
const accessTo = (g: GuildMark, viewer: GiveawayViewer | undefined) =>
	guildPostAccess(
		{ guildId: g.guildId, guildOnly: g.guildOnly },
		viewer ? { id: viewer.id, role: viewer.role } : null
	);

const FOR_EVERYONE = { guildOnly: { $ne: true } };

const membershipOf = async (
	viewer: GiveawayViewer | undefined
): Promise<Membership | null> =>
	viewer
		? await GuildMemberModel.findOne(
				{ userId: viewer.id },
				{ guildId: 1, joinedAt: 1 }
			).lean<Membership>()
		: null;

/** What a player finds: the ones for everyone and those of their guild. */
const foundBy = (member: Membership | null) =>
	member
		? {
				$or: [FOR_EVERYONE, { guildId: member.guildId, guildOnly: true }],
			}
		: FOR_EVERYONE;

/** When a member of the guild can enter; nothing once they can (24 hours). */
function entryWait(member: Membership | null): { canEnterAt?: string } {
	if (!member) {
		return {};
	}
	const joinedAt = member.joinedAt.getTime();
	return countsForGuild(joinedAt, Date.now())
		? {}
		: { canEnterAt: new Date(joinedAt + NEW_MEMBER_WAIT_MS).toISOString() };
}

async function itemsFor(ids: ObjectId[]) {
	const rows = await GiveawayItemModel.find(
		{ giveawayId: { $in: ids } },
		{ bankItemId: 1, giveawayId: 1, price: 1 }
	).lean();
	return groupedItemViews(
		rows.map((r) => ({
			bankItemId: r.bankItemId,
			group: r.giveawayId,
			price: r.price,
		}))
	);
}

const isoDate = (d: Date | string) => new Date(d).toISOString();

async function toRows(docs: GiveawayDoc[]): Promise<GiveawayRow[]> {
	const [users, items, comments, entries, guilds] = await Promise.all([
		userSummaries(docs.flatMap((d) => [d.hostId, d.winnerId])),
		itemsFor(docs.map((d) => d._id)),
		giveawayCommentCounts(
			docs.map((d) => ({
				guildOnly: Boolean(d.guildOnly),
				id: String(d._id),
				startedAt: new Date(d.startedAt ?? d.endsAt),
			}))
		),
		giveawayEntryCounts(docs),
		loadPostGuilds(docs),
	]);
	return docs.map((d) => ({
		commentCount: comments.get(String(d._id)) ?? 0,
		endedAt: d.endedAt ? isoDate(d.endedAt) : null,
		endsAt: isoDate(d.endsAt),
		entryCount: entries.get(String(d._id)) ?? 0,
		...(d.fromPool ? { fromPool: true } : {}),
		// A disbanded guild has no name left; staff still see that it was one.
		...(d.guildOnly
			? {
					guild: guilds.get(String(d.guildId)) ?? {
						color: "",
						name: "",
						tag: "",
					},
				}
			: {}),
		host: summaryOf(users, d.hostId),
		id: String(d._id),
		items: items.get(String(d._id)) ?? [],
		maxEntries: d.maxEntries,
		number: d.number,
		pot: d.pot,
		returnedToHost: d.returnedToHost,
		// `startedAt` has a schema default; raw inserts without it fall back to the end.
		startedAt: isoDate(d.startedAt ?? d.endsAt),
		status: d.status,
		title: d.title,
		winner: d.returnedToHost ? null : summaryOf(users, d.winnerId),
	}));
}

/** Freshness of the shared active-giveaway list (the lobby polls every 3 s). */
export const GIVEAWAY_LIST_TTL_MS = 1500;
const GIVEAWAY_LIST_KEY = "casino:giveaways:active";

/** Dropped by every giveaway write so the acting player sees it at once. */
export const invalidateGiveawayList = () => clearCache(GIVEAWAY_LIST_KEY);

/**
 * Active giveaways ending soonest first; `afterNumber` → only newer ones
 * (polling). The full list is the same for every viewer, and the guild's own
 * for every member → shared micro-caches.
 */
export async function listActiveGiveaways(
	opts: { afterNumber?: number; viewer?: GiveawayViewer } = {}
): Promise<GiveawayRow[]> {
	const member = await membershipOf(opts.viewer);
	const [open, own] = await Promise.all([
		activeGiveaways(opts.afterNumber),
		member ? activeGiveaways(opts.afterNumber, member.guildId) : [],
	]);
	if (own.length === 0) {
		return open;
	}
	const wait = entryWait(member);
	return [...open, ...own.map((row) => ({ ...row, ...wait }))].sort((a, b) =>
		a.endsAt.localeCompare(b.endsAt)
	);
}

/** The ones for everyone, or with `guildId` those of that guild alone. */
function activeGiveaways(
	afterNumber?: number,
	guildId?: ObjectId
): Promise<GiveawayRow[]> {
	if (afterNumber) {
		return loadActiveGiveaways(afterNumber, guildId);
	}
	return cached(
		guildId ? `${GIVEAWAY_LIST_KEY}:${String(guildId)}` : GIVEAWAY_LIST_KEY,
		GIVEAWAY_LIST_TTL_MS,
		() => loadActiveGiveaways(undefined, guildId)
	);
}

async function loadActiveGiveaways(
	afterNumber: number | undefined,
	guildId: ObjectId | undefined
) {
	const filter: Record<string, unknown> = {
		status: "active",
		...(guildId ? { guildId, guildOnly: true } : FOR_EVERYONE),
	};
	if (afterNumber) {
		filter.number = { $gt: afterNumber };
	}
	const docs = await GiveawayModel.find(filter, null, WITH_GUILD_ONLY)
		.sort({ endsAt: 1 })
		.limit(200)
		.lean<GiveawayDoc[]>();
	return toRows(docs);
}

/** Ended giveaways, newest first, cursor-paginated (load_more_giveaways.php). */
export async function listEndedGiveaways(opts: {
	cursor?: string;
	limit?: number;
	viewer?: GiveawayViewer;
}) {
	const limit = opts.limit ?? GIVEAWAY_RULES.pageSize;
	const member = await membershipOf(opts.viewer);
	const docs = await GiveawayModel.find(
		{
			$and: [foundBy(member), numberCursorFilter(opts.cursor)],
			status: "ended",
		},
		null,
		WITH_GUILD_ONLY
	)
		.sort(NUMBER_DESC)
		.limit(limit + 1)
		.lean<GiveawayDoc[]>();
	return numberCursorPage(docs, limit, toRows);
}

/** Status of several giveaways (get_giveaway_status.php). */
export async function giveawayStatuses(ids: string[], viewer?: GiveawayViewer) {
	const docs = await GiveawayModel.find(
		{ _id: { $in: ids }, ...foundBy(await membershipOf(viewer)) },
		{ endsAt: 1, entryCount: 1, legacyId: 1, status: 1 },
		WITH_GUILD_ONLY
	).lean();
	const entries = await giveawayEntryCounts(docs);
	return docs.map((d) => ({
		endsAt: d.endsAt,
		entryCount: entries.get(String(d._id)) ?? 0,
		id: String(d._id),
		status: d.status,
	}));
}

/**
 * Detail (view_giveaway.php) — `id` may be an ObjectId or the giveaway number.
 * Null also for a guild-only one the viewer may not open.
 */
export async function giveawayDetail(
	idOrNumber: string,
	viewer?: GiveawayViewer
): Promise<GiveawayDetail | null> {
	const isNumber = NUMBER_RE.test(idOrNumber);
	const doc = await GiveawayModel.findOne(
		isNumber ? { number: Number(idOrNumber) } : { _id: idOrNumber },
		null,
		WITH_GUILD_ONLY
	)
		.select("+serverSeed")
		.lean<GiveawayDoc>();
	const access = doc ? await accessTo(doc, viewer) : "none";
	if (!doc || access === "none") {
		return null;
	}
	const [row] = await toRows([doc]);
	if (!row) {
		return null;
	}
	const [entered, postId, member] = await Promise.all([
		viewer
			? GiveawayEntryModel.exists({ giveawayId: doc._id, userId: viewer.id })
			: null,
		giveawayPostId(row.id, doc.startedAt ?? doc.endsAt, Boolean(doc.guildOnly)),
		doc.guildOnly && access === "write" ? membershipOf(viewer) : null,
	]);
	const ended = doc.status === "ended";
	return {
		...row,
		...entryWait(member),
		...(access === "read" ? { readOnly: true } : {}),
		clientSeed: doc.clientSeed,
		entered: Boolean(entered),
		isHost: viewer ? String(doc.hostId) === viewer.id : false,
		messageHtml: renderContentMarkdown(doc.message ?? ""),
		postId,
		seedValid:
			ended && doc.legacyId === undefined
				? verifySeed(doc.serverSeed, doc.serverSeedHash)
				: null,
		serverSeed: ended && doc.legacyId === undefined ? doc.serverSeed : null,
		serverSeedHash: doc.serverSeedHash,
	};
}

/**
 * Entrants of a giveaway (newest first); null for a guild-only one the viewer
 * may not open.
 */
export async function giveawayEntries(
	giveawayId: string,
	viewer?: GiveawayViewer,
	limit = 100
) {
	const doc = await GiveawayModel.findById(
		giveawayId,
		{ guildId: 1, guildOnly: 1 },
		WITH_GUILD_ONLY
	).lean<GuildMark>();
	if (doc && (await accessTo(doc, viewer)) === "none") {
		return null;
	}
	const rows = await GiveawayEntryModel.find({ giveawayId })
		.sort({ _id: -1 })
		.limit(limit)
		.lean();
	const users = await userSummaries(rows.map((r) => r.userId));
	return rows.map((r) => ({
		createdAt: r.createdAt,
		id: String(r._id),
		user: summaryOf(users, r.userId),
	}));
}
