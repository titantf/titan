// Trade posts that close without their owner: the scheduled sweep (expiry
// after 14 days without a bump; posts whose every item left the inventory)
// and the staff close. Nothing here moves items, credits or gems.
import { TRADE_POST_EXPIRY_DAYS } from "@hype/contracts/trade-post-limits";
import { TradePostModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import type { Id } from "./common";
import { MarketError, notify, toObjectId } from "./common";
import type { PostLean } from "./trade-post-views";
import { everyItemGone, goneItems } from "./trade-post-views";
import { closeUpdate } from "./trade-post-write";

const postHref = (post: Pick<PostLean, "code">) => `/market/posts/${post.code}`;

/**
 * Close open posts whose `expiresAt` (last bump + 14 days) has passed and
 * tell each poster once: the conditional update inside the transaction lets
 * exactly one run close a post, and the notification commits with it.
 */
export async function expirePosts(now = new Date(), batch = 200) {
	let expired = 0;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: batched sweep
		const due = await TradePostModel.find(
			{ expiresAt: { $lte: now }, status: "open" },
			{ _id: 1 }
		)
			.limit(batch)
			.lean();
		if (due.length === 0) {
			break;
		}
		for (const { _id } of due) {
			// biome-ignore lint/performance/noAwaitInLoops: one small transaction per post keeps the sweep idempotent
			// biome-ignore lint/suspicious/noLoopFunc: the transaction is awaited inside this iteration, so the counter is never read stale
			await withTransaction(async (session) => {
				const post = await TradePostModel.findOneAndUpdate(
					{ _id, expiresAt: { $lte: now }, status: "open" },
					closeUpdate("expired", now),
					{ returnDocument: "after", session }
				).lean<PostLean>();
				if (!post) {
					return;
				}
				expired += 1;
				await notify(
					[
						{
							category: "market",
							message: `Your trade post closed after ${TRADE_POST_EXPIRY_DAYS} days without a bump. You can post it again from your trade posts.`,
							payload: { href: postHref(post), postId: String(post._id) },
							recipientId: post.userId,
							title: "Trade post expired",
							type: "market.post.expired",
						},
					],
					session
				);
			});
		}
		if (due.length < batch) {
			break;
		}
	}
	return { expired };
}

/**
 * Close open posts whose every Has item has left the poster's inventory
 * (sold, traded, listed, used or deleted). Posts are walked in `_id` order;
 * a post with at least one item still owned stays open and only shows the
 * "no longer has this item" mark on the others.
 */
export async function closeEmptyPosts(now = new Date(), batch = 200) {
	let closed = 0;
	let after: PostLean["_id"] | null = null;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: batched sweep
		const posts: PostLean[] = await TradePostModel.find({
			status: "open",
			...(after ? { _id: { $gt: after } } : {}),
		})
			.sort({ _id: 1 })
			.limit(batch)
			.lean<PostLean[]>();
		if (posts.length === 0) {
			break;
		}
		const gone = await goneItems(posts);
		const empty = posts.filter((p) => everyItemGone(p, gone));
		if (empty.length > 0) {
			const res = await TradePostModel.updateMany(
				{ _id: { $in: empty.map((p) => p._id) }, status: "open" },
				closeUpdate("items_gone", now)
			);
			closed += res.modifiedCount;
		}
		after = posts.at(-1)?._id ?? null;
		if (posts.length < batch) {
			break;
		}
	}
	return { closed };
}

/**
 * A moderator closes a post with a reason. Logged in the staff audit log and
 * the poster is notified, all in one transaction. A post that is already
 * closed is a 409 (nothing is logged twice).
 */
export async function staffClosePost(
	staff: StaffActor,
	postId: Id,
	reason: string,
	now = new Date()
): Promise<PostLean> {
	return await withTransaction(async (session) => {
		const _id = toObjectId(postId);
		const post = await TradePostModel.findOneAndUpdate(
			{ _id, status: "open" },
			closeUpdate("staff", now, {
				closedById: toObjectId(staff.id),
				staffReason: reason,
			}),
			{ returnDocument: "after", session }
		).lean<PostLean>();
		if (!post) {
			const exists = await TradePostModel.exists({ _id }).session(session);
			throw exists
				? new MarketError(
						409,
						"POST_CLOSED",
						"This trade post is already closed."
					)
				: new MarketError(404, "NOT_FOUND", "This trade post does not exist.");
		}
		await logStaffAction(
			staff,
			`closed trade post ${post.code} (${String(post._id)}) of ${post.steamId ?? String(post.userId)}: ${reason}`,
			{ session }
		);
		await notify(
			[
				{
					category: "market",
					message: `A moderator closed your trade post. Reason: ${reason}`,
					payload: { href: postHref(post), postId: String(post._id) },
					recipientId: post.userId,
					title: "Trade post closed by staff",
					type: "market.post.closed",
				},
			],
			session
		);
		return post;
	});
}
