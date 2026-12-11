// Rules every trading post follows, listings and classifieds alike: loading
// with visibility and ownership, the live-post cap, closing, bumping with a
// cooldown, and paged queries. Both kinds live in one collection (the post
// base model), so these work on either kind.

import type {
	BumpResult,
	PostKind,
	PostSort,
	PostState,
} from "@hype/contracts/tf2-trading/posts";
import {
	BUMP_COOLDOWN_MS,
	LIVE_STATUSES,
} from "@hype/contracts/tf2-trading/posts";
import type { Tf2PostDoc } from "@hype/db";
import { Tf2TradePostModel } from "@hype/db";
import type { CursorPage } from "@hype/db/lib/pagination";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import type { QueryFilter } from "mongoose";
import type { TradingActor } from "../access";
import { assertPostOwner, canSeePost } from "../access";
import { closedError, notFound, POST_NAMES, Tf2TradingError } from "../errors";
import type { FieldFilter } from "../items/spec-query";

/**
 * Trading queries filter on dotted paths into sub-documents
 * ("haves.spec.defindex"), which Mongoose's typed filter keys do not cover.
 * They are built as plain objects and meet Mongoose's types here, once.
 */
export function asFilter<T>(filter: FieldFilter): QueryFilter<T> {
	return filter as QueryFilter<T>;
}

/** Status filter for posts that are open or bumped. */
export const LIVE_FILTER = { $in: [...LIVE_STATUSES] };

export function isLive(post: Pick<Tf2PostDoc, "status">): boolean {
	return LIVE_STATUSES.includes(post.status);
}

async function findPost<T extends Tf2PostDoc>(
	kind: PostKind,
	id: string
): Promise<T> {
	const post = await Tf2TradePostModel.findOne(
		asFilter<Tf2PostDoc>({ _id: id, kind })
	).lean<T>();
	if (!post) {
		throw notFound(POST_NAMES[kind]);
	}
	return post;
}

/**
 * A post `actor` may read. Hidden posts are only shown to their owner and to
 * moderators; to everyone else they do not exist (404), so a hidden post
 * does not leak.
 */
export async function loadVisiblePost<T extends Tf2PostDoc>(
	kind: PostKind,
	id: string,
	actor: TradingActor | null
): Promise<T> {
	const post = await findPost<T>(kind, id);
	if (!canSeePost(post, actor)) {
		// SECURITY PASS: a hidden post answers 404 to anyone but owner and moderators
		throw notFound(POST_NAMES[kind]);
	}
	return post;
}

/**
 * A post `actor` owns, for a write: 404 when missing or hidden from the
 * actor, 403 when it is someone else's.
 */
export async function loadOwnPost<T extends Tf2PostDoc>(
	kind: PostKind,
	id: string,
	actor: TradingActor
): Promise<T> {
	const post = await loadVisiblePost<T>(kind, id, actor);
	assertPostOwner(post, actor); // SECURITY PASS: every write to a post goes through this check
	return post;
}

/** Edits, bumps, closing and new comments need a live post. */
export function assertLive(post: Tf2PostDoc): void {
	if (!isLive(post)) {
		throw closedError(post.kind);
	}
}

const KIND_PLURALS: Readonly<Record<PostKind, string>> = {
	classified: "orders",
	listing: "listings",
};

function limitReached(kind: PostKind, max: number): Tf2TradingError {
	return new Tf2TradingError(
		409,
		"LIMIT_REACHED",
		`You have the most live ${KIND_PLURALS[kind]} allowed (${max}); close one before posting another`
	);
}

function countLive(kind: PostKind, ownerId: string): Promise<number> {
	return Tf2TradePostModel.countDocuments(
		asFilter<Tf2PostDoc>({ kind, ownerId, status: LIVE_FILTER })
	);
}

/** Refuses a new post when the owner already has `max` live posts of the kind. */
export async function assertUnderLiveCap(
	kind: PostKind,
	ownerId: string,
	max: number
): Promise<void> {
	if ((await countLive(kind, ownerId)) >= max) {
		throw limitReached(kind, max);
	}
}

/**
 * The cap once more, after the post was written: two posts sent at once both
 * pass the first check, so the one that put the owner over the cap is taken
 * back. The cap is never exceeded.
 */
export async function enforceLiveCap(
	created: Tf2PostDoc,
	max: number
): Promise<void> {
	const live = await countLive(created.kind, created.ownerId.toString());
	if (live > max) {
		await Tf2TradePostModel.deleteOne(
			asFilter<Tf2PostDoc>({ _id: created._id })
		);
		throw limitReached(created.kind, max);
	}
}

export async function closePost(post: Tf2PostDoc, now: Date): Promise<void> {
	assertLive(post);
	await Tf2TradePostModel.updateOne(
		asFilter<Tf2PostDoc>({ _id: post._id, status: LIVE_FILTER }),
		{ $set: { closedAt: now, status: "closed" } }
	);
}

function cooldownError(nextBumpAt: Date): Tf2TradingError {
	return new Tf2TradingError(
		429,
		"BUMP_COOLDOWN",
		"This post was bumped recently; it can be bumped again later",
		{ retryAt: nextBumpAt }
	);
}

/**
 * Moves a live post back to the top, at most once per BUMP_COOLDOWN_MS, for
 * every trader alike (free, no paid bumps). `verify` runs once the cooldown
 * has passed (it reads the backpack, so it does not run for bumps that are
 * refused anyway). The update only applies while bumpedAt is unchanged, so
 * two bumps sent at once cannot both pass.
 */
export async function bumpPost(
	post: Tf2PostDoc,
	now: Date,
	verify: () => Promise<void>
): Promise<BumpResult> {
	assertLive(post);
	if (post.hidden) {
		throw new Tf2TradingError(
			409,
			"POST_HIDDEN",
			"A moderator hid this post; it cannot be bumped"
		);
	}
	const nextAllowed = new Date(post.bumpedAt.getTime() + BUMP_COOLDOWN_MS);
	if (now < nextAllowed) {
		throw cooldownError(nextAllowed);
	}
	await verify();
	const result = await Tf2TradePostModel.updateOne(
		asFilter<Tf2PostDoc>({
			_id: post._id,
			bumpedAt: post.bumpedAt,
			hidden: false,
			status: LIVE_FILTER,
		}),
		{ $set: { bumpedAt: now, status: "bumped" } }
	);
	if (result.modifiedCount === 0) {
		throw cooldownError(new Date(now.getTime() + BUMP_COOLDOWN_MS));
	}
	return {
		bumpedAt: now.toISOString(),
		nextBumpAt: new Date(now.getTime() + BUMP_COOLDOWN_MS).toISOString(),
	};
}

/** The status filter of a browse query's state (live by default). */
export function stateFilter(state: PostState | undefined): FieldFilter {
	return { status: state === "closed" ? "closed" : LIVE_FILTER };
}

/**
 * What a public list shows: visible posts only (a hidden post is in nobody's
 * browse list, not even a moderator's), of one owner when asked.
 */
export function publicFilter(
	state: PostState | undefined,
	ownerId?: string
): FieldFilter {
	return {
		...stateFilter(state),
		hidden: false,
		...(ownerId ? { ownerId } : {}),
	};
}

const SORT_FIELDS = { bumped: "bumpedAt", newest: "createdAt" } as const;

export interface PageWindow {
	cursor: string | undefined;
	limit: number;
	sort?: PostSort;
}

/**
 * One cursor page of posts of a kind: latest bump first (or newest written
 * first), the id breaking ties so pages never overlap.
 */
export async function findPostPage<T extends Tf2PostDoc>(
	kind: PostKind,
	filter: FieldFilter,
	{ cursor, limit, sort = "bumped" }: PageWindow
): Promise<CursorPage<T>> {
	const field = SORT_FIELDS[sort];
	const scoped = { ...filter, kind };
	const after = cursorFilter(cursor, field, -1);
	const docs = await Tf2TradePostModel.find(
		asFilter<Tf2PostDoc>(cursor ? { $and: [scoped, after] } : scoped)
	)
		.sort(`-${field} -_id`)
		.limit(limit + 1)
		.lean<T[]>()
		.exec();
	return cursorPage(docs, limit, (doc) => ({ id: doc._id, v: doc[field] }));
}

/** Up to `limit` posts of a kind in `sort` order (a Mongo sort in text form). */
export function findPosts<T extends Tf2PostDoc>(
	kind: PostKind,
	filter: FieldFilter,
	{ limit, sort }: { limit: number; sort: string }
): Promise<T[]> {
	return Tf2TradePostModel.find(asFilter<Tf2PostDoc>({ ...filter, kind }))
		.sort(sort)
		.limit(limit)
		.lean<T[]>()
		.exec();
}
