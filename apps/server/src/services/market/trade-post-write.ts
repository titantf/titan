// Trade posts: create, edit, bump, auto-bump switch, close. A post holds nothing (no item is
// locked, no credits or gems move here); these writes only touch the
// `trade_posts` collection. What a post stores is built in
// ./trade-post-fields.ts.
import { OUTPOST_MAX_OPEN_PLUS } from "@hype/contracts/outpost-limits";
import {
	type CloseAnswer,
	closeAnswerFields,
} from "@hype/contracts/trade-close";
import {
	TRADE_POST_EXPIRY_DAYS,
	TRADE_POST_MAX_POSTS_PER_ITEM,
} from "@hype/contracts/trade-post-limits";
import type { TradePost, TradePostUsage } from "@hype/contracts/trade-posts";
import { TradePostModel, WITH_GUILD_ONLY } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";

import { outpostPlan } from "../core/outpost-plan";
import { assertNotTradeBanned } from "../core/trade-bans";
import {
	type Actor,
	type Id,
	MarketError,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import { ownGuildFields } from "./guild-posts";
import { closeUpdate } from "./trade-post-close";
import { type PostInput, postFields } from "./trade-post-fields";
import { shareTradePost } from "./trade-post-news";
import {
	BUMP_COOLDOWN_MS,
	deadPosts,
	type PostLean,
	toPostView,
} from "./trade-post-views";
import { assertTransferAllowed } from "./transfer-guard";

export type { PostInput, PostWantInput } from "./trade-post-fields";

export const POST_EXPIRY_MS = TRADE_POST_EXPIRY_DAYS * 86_400_000;

const CODE_ALPHABET = "bcdfghjkmnpqrstvwxz23456789";
const CODE_LENGTH = 7;
const CREATE_ATTEMPTS = 5;
const SLOTS = Array.from({ length: OUTPOST_MAX_OPEN_PLUS }, (_, n) => n);

/** Short share code: 7 characters without vowels (no accidental words). */
export const newPostCode = (): string =>
	Array.from(
		{ length: CODE_LENGTH },
		() => CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)]
	).join("");

const NOT_FOUND = "This trade post does not exist.";
const CLOSED = "This trade post is closed.";

type OpenPost = Pick<PostLean, "_id" | "has" | "slot">;

const openPostsOf = (userId: ObjectId, session?: Session) =>
	TradePostModel.find(
		{ status: "open", userId },
		{ has: 1, slot: 1 },
		{ ...(session ? { session } : {}), ...WITH_GUILD_ONLY }
	).lean<OpenPost[]>();

/** How many of `posts` show each inventory item. */
function itemUseOf(posts: OpenPost[]): Map<string, number> {
	const use = new Map<string, number>();
	for (const post of posts) {
		for (const h of post.has) {
			const key = String(h.inventoryItemId);
			use.set(key, (use.get(key) ?? 0) + 1);
		}
	}
	return use;
}

/** One inventory item may be on at most 2 of the player's open posts. */
function assertItemUse(
	others: OpenPost[],
	has: { inventoryItemId: ObjectId }[]
) {
	const use = itemUseOf(others);
	if (
		has.some(
			(h) =>
				(use.get(String(h.inventoryItemId)) ?? 0) >=
				TRADE_POST_MAX_POSTS_PER_ITEM
		)
	) {
		throw new MarketError(
			409,
			"ITEM_POST_LIMIT",
			`An item can be on at most ${TRADE_POST_MAX_POSTS_PER_ITEM} of your open posts.`
		);
	}
}

/**
 * Create a post. The player's open posts are read inside the transaction and
 * the new post takes the lowest free `slot` (unique per player): two creates
 * racing for the last slot cannot both commit, so the open-post limit and
 * the per-item limit hold under concurrency. A lost race is retried.
 */
export async function createPost(
	actor: Actor,
	input: PostInput,
	now = new Date()
): Promise<TradePost> {
	const userId = toObjectId(actor.userId);
	for (let attempt = 1; ; attempt += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: retry of a lost slot race
			const id = await withTransaction(async (session) => {
				await assertTransferAllowed({ actor, kind: "trade", now, session });
				const open = await openPostsOf(userId, session);
				const { maxOpen } = await outpostPlan(userId, now, session);
				const taken = new Set(open.map((p) => p.slot));
				const slot = SLOTS.find((n) => !taken.has(n));
				if (open.length >= maxOpen || slot === undefined) {
					throw new MarketError(
						409,
						"POST_LIMIT",
						`You can have at most ${maxOpen} open trade posts. Close one first.`
					);
				}
				const fields = await postFields(actor, input, session);
				assertItemUse(open, fields.has);
				const guild = input.guildOnly
					? await ownGuildFields(userId, session)
					: null;
				const [doc] = await TradePostModel.create(
					[
						{
							...fields,
							...(guild ?? {}),
							bumpedAt: now,
							code: newPostCode(),
							expiresAt: new Date(now.getTime() + POST_EXPIRY_MS),
							slot,
							steamId: actor.steamId ?? undefined,
							userId,
						},
					],
					{ session }
				);
				if (!doc) {
					throw new Error("Trade post insert failed");
				}
				const _id = doc._id as ObjectId;
				// The activity feed is for everyone, a guild's own post is not.
				if (input.shareToFeed !== false && !guild) {
					await shareTradePost(
						"trade_posted",
						{ ...fields, _id, userId },
						session
					);
				}
				return _id;
			});
			return await readOwn(actor, id);
		} catch (error) {
			if (!isDuplicateKeyError(error) || attempt >= CREATE_ATTEMPTS) {
				throw error;
			}
		}
	}
}

async function readOwn(actor: Actor, id: Id): Promise<TradePost> {
	const post = await TradePostModel.findOne(
		{ _id: toObjectId(id), userId: toObjectId(actor.userId) },
		null,
		WITH_GUILD_ONLY
	).lean<PostLean>();
	if (!post) {
		throw new MarketError(404, "NOT_FOUND", NOT_FOUND);
	}
	return toPostView(post, actor.userId);
}

/** Replace the contents of the caller's open post. Does not bump it. */
export async function editPost(
	actor: Actor,
	postId: Id,
	input: PostInput
): Promise<TradePost> {
	const userId = toObjectId(actor.userId);
	const _id = toObjectId(postId);
	await withTransaction(async (session) => {
		await assertTransferAllowed({ actor, kind: "trade", session });
		const open = await openPostsOf(userId, session);
		if (!open.some((p) => String(p._id) === String(_id))) {
			const exists = await TradePostModel.exists({ _id, userId })
				.setOptions(WITH_GUILD_ONLY)
				.session(session);
			throw exists
				? new MarketError(409, "POST_CLOSED", CLOSED)
				: new MarketError(404, "NOT_FOUND", NOT_FOUND);
		}
		const fields = await postFields(actor, input, session);
		assertItemUse(
			open.filter((p) => String(p._id) !== String(_id)),
			fields.has
		);
		const res = await TradePostModel.updateOne(
			{ _id, status: "open", userId },
			{ $set: fields },
			{ session }
		);
		if (res.matchedCount !== 1) {
			throw new MarketError(409, "POST_CLOSED", CLOSED);
		}
	});
	return readOwn(actor, _id);
}

/**
 * Put the caller's post on top of the board. One bump per post per 30
 * minutes, enforced by the conditional update (two bumps at once: one wins).
 * Bumps are free; there is no paid or staff bump. A post nobody can get
 * anything from stays where it is.
 */
export async function bumpPost(
	actor: Actor,
	postId: Id,
	now = new Date()
): Promise<TradePost> {
	await assertNotTradeBanned({ userId: actor.userId }, [], now);
	const filter = { _id: toObjectId(postId), userId: toObjectId(actor.userId) };
	const before = await TradePostModel.findOne(
		{ ...filter, status: "open" },
		null,
		WITH_GUILD_ONLY
	).lean<PostLean>();
	if (before && (await deadPosts([before])).size > 0) {
		throw new MarketError(
			409,
			"NOT_TRADABLE",
			"The items of this trade post can't be traded any more."
		);
	}
	const post = await TradePostModel.findOneAndUpdate(
		{
			...filter,
			bumpedAt: { $lte: new Date(now.getTime() - BUMP_COOLDOWN_MS) },
			status: "open",
		},
		{
			$inc: { bumpCount: 1 },
			$set: {
				bumpedAt: now,
				expiresAt: new Date(now.getTime() + POST_EXPIRY_MS),
			},
		},
		{ returnDocument: "after" }
	).lean<PostLean>();
	if (post) {
		return toPostView(post, actor.userId);
	}
	const current = await TradePostModel.findOne(
		filter,
		null,
		WITH_GUILD_ONLY
	).lean<PostLean>();
	if (!current) {
		throw new MarketError(404, "NOT_FOUND", NOT_FOUND);
	}
	if (current.status !== "open") {
		throw new MarketError(409, "POST_CLOSED", CLOSED);
	}
	const nextBumpAt = new Date(current.bumpedAt.getTime() + BUMP_COOLDOWN_MS);
	const waitSeconds = Math.max(
		1,
		Math.ceil((nextBumpAt.getTime() - now.getTime()) / 1000)
	);
	throw Object.assign(
		new MarketError(
			409,
			"BUMP_COOLDOWN",
			`You can bump this post again in ${Math.ceil(waitSeconds / 60)} min.`,
			{ nextBumpAt: nextBumpAt.toISOString() }
		),
		{ retryAfterSeconds: waitSeconds }
	);
}

/**
 * Auto-bump of the caller's open post on or off. On needs Titan+; off is
 * always allowed. The job that bumps is ./outpost-auto-bump.ts.
 */
export async function setAutoBump(
	actor: Actor,
	postId: Id,
	on: boolean,
	now = new Date()
): Promise<TradePost> {
	const filter = { _id: toObjectId(postId), userId: toObjectId(actor.userId) };
	const current = await TradePostModel.findOne(
		filter,
		{ status: 1 },
		WITH_GUILD_ONLY
	).lean<Pick<PostLean, "_id" | "status">>();
	if (!current) {
		throw new MarketError(404, "NOT_FOUND", NOT_FOUND);
	}
	if (current.status !== "open") {
		throw new MarketError(409, "POST_CLOSED", CLOSED);
	}
	if (on) {
		await assertNotTradeBanned({ userId: actor.userId }, [], now);
		if (!(await outpostPlan(actor.userId, now)).plus) {
			throw new MarketError(
				403,
				"PLUS_REQUIRED",
				"Auto-bump is a Titan+ perk."
			);
		}
	}
	const res = await TradePostModel.updateOne(
		{ ...filter, status: "open" },
		on ? { $set: { autoBump: true } } : { $unset: { autoBump: 1 } }
	);
	if (res.matchedCount !== 1) {
		throw new MarketError(409, "POST_CLOSED", CLOSED);
	}
	return readOwn(actor, filter._id);
}

/**
 * Show the caller's guild-only post to everyone from now on (#6340). It keeps
 * its place on the board, and cannot go back to the guild alone: others have
 * seen it. A post that is for everyone already is returned unchanged.
 */
export async function openPostToEveryone(
	actor: Actor,
	postId: Id,
	now = new Date()
): Promise<TradePost> {
	await assertNotTradeBanned({ userId: actor.userId }, [], now);
	const filter = { _id: toObjectId(postId), userId: toObjectId(actor.userId) };
	await TradePostModel.updateOne(
		{ ...filter, guildOnly: true, status: "open" },
		{ $unset: { guildId: 1, guildOnly: 1 } }
	);
	const post = await readOwn(actor, filter._id);
	if (post.status !== "open") {
		throw new MarketError(409, "POST_CLOSED", CLOSED);
	}
	return post;
}

/**
 * Close the caller's own post, with where they say it sold (if they do).
 * Closing a closed post returns it unchanged.
 */
export async function closePost(
	actor: Actor,
	postId: Id,
	answer: CloseAnswer = {},
	now = new Date()
): Promise<TradePost> {
	const filter = { _id: toObjectId(postId), userId: toObjectId(actor.userId) };
	await TradePostModel.updateOne(
		{ ...filter, status: "open" },
		closeUpdate("owner", now, { ...closeAnswerFields(answer) })
	);
	return readOwn(actor, filter._id);
}

/** The caller's use of the posting limits (new post form). */
export async function postUsage(userId: Id): Promise<TradePostUsage> {
	const [open, plan] = await Promise.all([
		openPostsOf(toObjectId(userId)),
		outpostPlan(userId, new Date()),
	]);
	return {
		itemUse: [...itemUseOf(open)].map(([inventoryItemId, posts]) => ({
			inventoryItemId,
			posts,
		})),
		maxOpenPosts: plan.maxOpen,
		maxPostsPerItem: TRADE_POST_MAX_POSTS_PER_ITEM,
		openPosts: open.length,
		plus: plan.plus,
	};
}
