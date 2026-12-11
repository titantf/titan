// Turns stored posts into the API's Post fields, with each owner's public
// face (name and avatar from the site profile, Steam id from the post),
// loaded once for a whole batch of posts.

import type { Post, Trader } from "@hype/contracts/tf2-trading/posts";
import type { Tf2PostDoc } from "@hype/db";
import { ProfileModel } from "@hype/db";
import type { TradingActor } from "../access";
import { isModerator, ownsPost } from "../access";

/** Shown for posts whose site profile no longer exists. */
const FORMER_TRADER_NAME = "Former trader";

export type Traders = ReadonlyMap<string, Pick<Trader, "image" | "name">>;

interface UserId {
	toString: () => string;
}

/** Names and avatars of these site users, in one query. */
export async function loadFaces(userIds: readonly UserId[]): Promise<Traders> {
	const ids = [...new Set(userIds.map((id) => id.toString()))];
	if (ids.length === 0) {
		return new Map();
	}
	const profiles = await ProfileModel.find(
		{ userId: { $in: ids } },
		{ avatar: 1, name: 1, userId: 1 }
	).lean<{ avatar?: string; name?: string; userId: UserId }[]>();
	return new Map(
		profiles.map((profile) => [
			profile.userId.toString(),
			{
				image: profile.avatar || null,
				name: profile.name || FORMER_TRADER_NAME,
			},
		])
	);
}

/** A site user's public face, with the Steam id stored on their post or comment. */
export function traderSummary(
	userId: UserId,
	steamId: string,
	traders: Traders
): Trader {
	const id = userId.toString();
	const face = traders.get(id);
	return {
		id,
		image: face?.image ?? null,
		name: face?.name ?? FORMER_TRADER_NAME,
		steamId,
	};
}

/** What presenting a batch of posts needs, loaded once for the batch. */
export interface PostContext {
	traders: Traders;
	/** Who is reading: decides whether a hidden post's reason is shown. */
	viewer: TradingActor | null;
}

export type PostPresenter<T extends Tf2PostDoc, R> = (
	post: T,
	context: PostContext
) => R;

/** The owners' faces of these posts, in one query. */
export async function loadPostContext(
	posts: readonly Tf2PostDoc[],
	viewer: TradingActor | null
): Promise<PostContext> {
	return {
		traders: await loadFaces(posts.map((post) => post.ownerId)),
		viewer,
	};
}

/** The fields every post has in API responses. */
export function presentPost(post: Tf2PostDoc, context: PostContext): Post {
	// SECURITY PASS: the moderator's reason is for the owner and moderators only
	const seesReason =
		post.hidden &&
		(ownsPost(post, context.viewer) || isModerator(context.viewer));
	return {
		bumpedAt: post.bumpedAt.toISOString(),
		closedAt: post.closedAt?.toISOString() ?? null,
		commentCount: post.commentCount,
		createdAt: post.createdAt.toISOString(),
		hidden: post.hidden,
		hiddenReason: seesReason ? post.hiddenReason : null,
		id: post._id.toString(),
		note: post.note,
		owner: traderSummary(post.ownerId, post.ownerSteamId, context.traders),
		status: post.status,
	};
}

/** Presents a page of posts with one face lookup for all of them. */
export async function presentAll<T extends Tf2PostDoc, R>(
	posts: readonly T[],
	present: PostPresenter<T, R>,
	viewer: TradingActor | null
): Promise<R[]> {
	const context = await loadPostContext(posts, viewer);
	return posts.map((post) => present(post, context));
}

/** Presents a single post. */
export async function presentOne<T extends Tf2PostDoc, R>(
	post: T,
	present: PostPresenter<T, R>,
	viewer: TradingActor | null
): Promise<R> {
	return present(post, await loadPostContext([post], viewer));
}
