import type { ForumAuthor, ForumBadge } from "@hype/contracts/forum";
import { ForumCommentModel, ForumThreadModel } from "@hype/db";
import {
	loadUserCards,
	USER_BADGE_LABELS,
	userBadge,
} from "../core/user-cards";
import type { ObjectId } from "./mongo";
import { Types } from "./mongo";

export type { ForumAuthor, ForumBadge } from "@hype/contracts/forum";

export const BADGE_LABELS: Record<ForumBadge, string> = USER_BADGE_LABELS;

type IdLike = string | ObjectId;

const toObjectIds = (ids: Iterable<IdLike>) => {
	const unique = new Set<string>();
	for (const id of ids) {
		unique.add(String(id));
	}
	return [...unique]
		.filter((id) => Types.ObjectId.isValid(id))
		.map((id) => new Types.ObjectId(id));
};

export const badgeFor = (
	role: string | null | undefined,
	plusUntil: Date | null | undefined,
	now = Date.now()
): ForumBadge | null => userBadge(role, plusUntil, now);

const unknownAuthor = (id: string): ForumAuthor => ({
	avatar: "",
	badge: null,
	id,
	name: "Unknown",
	nameColor: "",
	steamId: "",
});

/** Batch-load author cards keyed by user id string. */
export async function loadAuthors(
	ids: Iterable<IdLike>
): Promise<Map<string, ForumAuthor>> {
	const objectIds = toObjectIds(ids);
	const cards = await loadUserCards(objectIds);
	const map = new Map<string, ForumAuthor>();
	for (const id of objectIds) {
		const key = String(id);
		const card = cards.get(key);
		map.set(
			key,
			card
				? {
						avatar: card.avatar,
						badge: card.badge,
						birthday: card.birthday,
						flair: card.flair,
						id: key,
						name: card.name,
						nameColor: card.nameColor,
						steamId: card.steamId,
						tags: card.tags,
						title: card.title,
					}
				: unknownAuthor(key)
		);
	}
	return map;
}

export const authorOf = (map: Map<string, ForumAuthor>, id: IdLike) =>
	map.get(String(id)) ?? unknownAuthor(String(id));

/** How long an author's post count is reused (it only feeds the "N Posts" badge). */
export const POST_COUNT_TTL_MS = 5 * 60_000;
const POST_COUNT_MAX_ENTRIES = 20_000;
const postCountCache = new Map<string, { at: number; n: number }>();

/** Forget cached post counts (tests). */
export function clearPostCountCache(): void {
	postCountCache.clear();
}

/**
 * Non-deleted threads + comments per author (legacy "N Posts"). Counted per
 * author from the {authorId, deleted} indexes and cached for
 * POST_COUNT_TTL_MS, so a comment page no longer re-aggregates every post of
 * every author on it on each request.
 */
export async function loadPostCounts(
	ids: Iterable<IdLike>
): Promise<Map<string, number>> {
	const objectIds = toObjectIds(ids);
	const counts = new Map<string, number>();
	const now = Date.now();
	const missing: ObjectId[] = [];
	for (const id of objectIds) {
		const key = String(id);
		const hit = postCountCache.get(key);
		if (hit && now - hit.at < POST_COUNT_TTL_MS) {
			counts.set(key, hit.n);
		} else if (!counts.has(key)) {
			counts.set(key, 0);
			missing.push(id);
		}
	}
	if (missing.length === 0) {
		return counts;
	}
	const match = { authorId: { $in: missing }, deleted: 0 };
	const group = { $group: { _id: "$authorId", n: { $sum: 1 } } };
	const [threads, comments] = await Promise.all([
		ForumThreadModel.aggregate<{ _id: ObjectId; n: number }>([
			{ $match: match },
			group,
		]),
		ForumCommentModel.aggregate<{ _id: ObjectId; n: number }>([
			{ $match: match },
			group,
		]),
	]);
	for (const row of [...threads, ...comments]) {
		const key = String(row._id);
		counts.set(key, (counts.get(key) ?? 0) + row.n);
	}
	if (postCountCache.size + missing.length > POST_COUNT_MAX_ENTRIES) {
		postCountCache.clear();
	}
	for (const id of missing) {
		const key = String(id);
		postCountCache.set(key, { at: now, n: counts.get(key) ?? 0 });
	}
	return counts;
}
