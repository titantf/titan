// Profiles for the sitemap: every page of 10,000 profiles in `_id` order,
// less the private, the banned and the thin ones (no bio, no hours, no
// featured items, no posts: @hype/contracts/seo-sitemap `isThinProfile`). Pages are
// positions in the whole collection, so a page may list fewer than 10,000;
// that keeps every page one index range read instead of a filtered count.
import { hoursPlayed } from "@hype/contracts/achievements";
import {
	isThinProfile,
	type SeoSitemapItem,
	SITEMAP_PAGE_SIZE,
} from "@hype/contracts/seo-sitemap";
import {
	ForumCommentModel,
	ForumThreadModel,
	PostModel,
	ProfileModel,
	ServerPlaytimeModel,
	UserModel,
} from "@hype/db";
import { createdAtOf } from "@hype/db/lib/created-at";
import type { Types } from "mongoose";

import { joinDateOrNull } from "../core/join-date";
import { withAutomaticItems } from "../social/featured-items";
import { pagePlaces } from "./page-places";
import { newestDate } from "./sitemap-dates";

/** A profile URL is /u/<SteamID64>. */
const STEAM_ID64 = /^\d{17}$/;

interface ProfileRow {
	_id: Types.ObjectId;
	bio?: string | null;
	createdAt?: Date | null;
	joinedAt?: Date | null;
	lastPlayedAt?: Date | null;
	lastSeenWebAt?: Date | null;
	settings?: {
		featuredItems?: string[] | null;
		privateProfile?: boolean | null;
	} | null;
	steamId: string;
	userId: Types.ObjectId;
}

/** Pages the profile listing has (positions over the whole collection). */
export async function profilePages(): Promise<number> {
	const total = await ProfileModel.estimatedDocumentCount();
	return Math.ceil(total / SITEMAP_PAGE_SIZE);
}

/**
 * Newest profile change from the indexed dates (last web visit, joining),
 * for every profile page of the sitemap index.
 */
export async function newestProfileChange(): Promise<Date | null> {
	const [seen, joined] = await Promise.all([
		ProfileModel.findOne({ lastSeenWebAt: { $ne: null } }, { lastSeenWebAt: 1 })
			.sort({ lastSeenWebAt: -1, _id: -1 })
			.lean<{ lastSeenWebAt?: Date | null }>(),
		ProfileModel.findOne({ joinedAt: { $ne: null } }, { joinedAt: 1 })
			.sort({ joinedAt: -1 })
			.lean<{ joinedAt?: Date | null }>(),
	]);
	return newestDate(seen?.lastSeenWebAt, joined?.joinedAt);
}

/**
 * When a profile page last changed: last visit or game, else joining, else
 * the row itself (most imported players have no known join date).
 */
const profileChange = (row: ProfileRow): Date =>
	newestDate(row.lastSeenWebAt, row.lastPlayedAt) ??
	joinDateOrNull(row.joinedAt) ??
	createdAtOf(row);

const idsOf = (rows: readonly ProfileRow[]) => rows.map((r) => r.userId);

/** User ids among `userIds` that wrote a visible thread, comment or post. */
async function postedUserIds(userIds: Types.ObjectId[]): Promise<Set<string>> {
	if (userIds.length === 0) {
		return new Set();
	}
	const filter = { authorId: { $in: userIds }, deleted: 0 };
	const lists = await Promise.all([
		ForumThreadModel.distinct("authorId", filter),
		ForumCommentModel.distinct("authorId", filter),
		PostModel.distinct("authorId", filter),
	]);
	return new Set(lists.flat().map(String));
}

/**
 * Which of `rows` have something besides a name and an avatar. Each check
 * only asks about the profiles the cheaper ones before it left undecided.
 */
async function substantial(rows: ProfileRow[]): Promise<ProfileRow[]> {
	const kept: ProfileRow[] = [];
	const keep = (row: ProfileRow) => kept.push(row);
	let open: ProfileRow[] = [];
	for (const row of rows) {
		if ((row.bio ?? "").trim()) {
			keep(row);
		} else {
			open.push(row);
		}
	}
	const played = new Set(
		(
			await ServerPlaytimeModel.find(
				{ steamId: { $in: open.map((r) => r.steamId) }, total: { $gt: 0 } },
				{ _id: 0, steamId: 1, total: 1 }
			).lean<{ steamId: string; total: number }[]>()
		)
			// The page shows hours with one decimal: under 3 minutes is none.
			.filter((r) => hoursPlayed(r.total) > 0)
			.map((r) => r.steamId)
	);
	const unplayed: ProfileRow[] = [];
	for (const row of open) {
		(played.has(row.steamId) ? kept : unplayed).push(row);
	}
	open = unplayed;
	const owners = await withAutomaticItems(idsOf(open));
	const empty: ProfileRow[] = [];
	for (const row of open) {
		// Items the player picked for the card count without a look at each.
		const shows =
			owners.has(String(row.userId)) ||
			(row.settings?.featuredItems ?? []).length > 0;
		(shows ? kept : empty).push(row);
	}
	const posters = await postedUserIds(idsOf(empty));
	for (const row of empty) {
		const thin = isThinProfile({
			hasBio: false,
			hasItems: false,
			hasPlaytime: false,
			hasPosts: posters.has(String(row.userId)),
		});
		if (!thin) {
			keep(row);
		}
	}
	return kept;
}

/** Where each page starts (#4618). No profile is ever deleted, so a place stays right. */
const places = pagePlaces<Types.ObjectId>(
	SITEMAP_PAGE_SIZE,
	async (after, skip) => {
		// Ids only: answered from the index, without a look at the profiles.
		const filter = after ? { _id: { $gt: after } } : {};
		const row = await ProfileModel.findOne(filter, { _id: 1 })
			.sort({ _id: 1 })
			.skip(skip)
			.lean<{ _id: Types.ObjectId }>();
		return row?._id ?? null;
	}
);

/** One page of listed profiles: SteamID64 and last change, in `_id` order. */
export async function profilePage(page: number): Promise<SeoSitemapItem[]> {
	const start = await places.startAfter(page);
	if (start === "past the end") {
		return [];
	}
	const rows = await ProfileModel.find(
		start.after ? { _id: { $gt: start.after } } : {},
		{
			bio: 1,
			createdAt: 1,
			joinedAt: 1,
			lastPlayedAt: 1,
			lastSeenWebAt: 1,
			"settings.featuredItems": 1,
			"settings.privateProfile": 1,
			steamId: 1,
			userId: 1,
		}
	)
		.sort({ _id: 1 })
		.limit(SITEMAP_PAGE_SIZE)
		.lean<ProfileRow[]>();
	places.ended(
		page,
		rows.map((r) => r._id)
	);
	const banned = new Set(
		// The partial { banned: 1 } index holds only the banned few.
		(
			await UserModel.find({ banned: true }, { _id: 1 }).lean<
				{ _id: Types.ObjectId }[]
			>()
		).map((u) => String(u._id))
	);
	const open = rows.filter(
		(r) =>
			STEAM_ID64.test(r.steamId) &&
			r.settings?.privateProfile !== true &&
			!banned.has(String(r.userId))
	);
	const kept = new Set(await substantial(open));
	return open
		.filter((r) => kept.has(r))
		.map((r) => ({
			id: r.steamId,
			lastModified: profileChange(r).toISOString(),
		}));
}
