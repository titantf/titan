// Trade posts (services), part 2: trade offers made from a post. The post is
// the permission (no trade URL secret), the offer may only ask for what the
// post shows, the offer is tagged with the post id, an accept marks the post
// traded inside the trade's own transaction, and a decline or a failed accept
// changes nothing. Money and items are conserved by the ordinary trade flow.
//   bun test apps/server/src/services/market/trade-post-offers.test.ts
import { describe, expect, test } from "bun:test";
import { TRADE_POST_OFFERS_SHOWN } from "@hype/contracts/trade-posts";
import {
	BlockModel,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	PostModel,
	ProfileModel,
	StoreItemModel,
	TradeOfferModel,
	TradePostModel,
} from "@hype/db";

import {
	balanceOf,
	input,
	makeUser,
	offerFrom,
	ownItem,
	setupTradePostDatabase,
} from "./testing/trade-posts";
import { getPostDetail, listBoard, requirePost } from "./trade-post-list";
import { postOfferContext } from "./trade-post-offers";
import { closeEmptyPosts } from "./trade-post-sweep";
import { closePost, createPost, editPost } from "./trade-post-write";
import { acceptOffer, declineOffer, sendOffer } from "./trades";

setupTradePostDatabase();

describe("offers made from a post", () => {
	async function setup() {
		const poster = await makeUser("poster", { credits: 1000, gems: 30 });
		const sender = await makeUser("sender", { credits: 5000 });
		const onPost = await ownItem(poster, "Posted Hat");
		const notOnPost = await ownItem(poster, "Private Hat");
		const post = await createPost(
			poster,
			input({ hasGems: 20, hasItems: [onPost.inv] })
		);
		return { notOnPost, onPost, post, poster, sender };
	}

	test("opens an offer without a trade URL secret, tags it and shows it to the owner only", async () => {
		const { onPost, post, poster, sender } = await setup();
		const context = await postOfferContext(
			await requirePost(post.id),
			sender.userId
		);
		expect(context.state).toBe("ok");
		expect(context.items.map((i) => i.inventoryItemId)).toEqual([onPost.inv]);
		expect(context).toMatchObject({
			canRequestCredits: false,
			canRequestGems: true,
			maxCredits: 0,
			maxGems: 20,
		});
		const { id } = await offerFrom(sender, post.id, {
			myCredits: 700,
			theirItems: [onPost.inv],
		});
		const offer = await TradeOfferModel.findById(id).lean();
		expect(String(offer?.postId)).toBe(post.id);
		expect(String(offer?.partnerId)).toBe(String(poster.userId));
		expect(offer?.status).toBe("pending");
		// Nothing is held while the offer is pending.
		expect(await balanceOf(sender)).toEqual({ credits: 5000, gems: 0 });
		const owner = await getPostDetail(post.id, {
			id: poster.userId,
			isStaff: false,
		});
		expect(owner.post.offerCount).toBe(1);
		expect(owner.offers).toHaveLength(1);
		expect(owner.offers?.[0]).toMatchObject({ id, status: "pending" });
		expect(owner.offers?.[0]?.sender.userId).toBe(String(sender.userId));
		// The sender sees their own state, never the list.
		const asSender = await getPostDetail(post.id, {
			id: sender.userId,
			isStaff: false,
		});
		expect(asSender.offers).toBeNull();
		expect(asSender.post.offerCount).toBeNull();
		expect(asSender.offerState).toBe("pending");
	});

	test("an old offer that waits for an answer is listed before newer closed ones (#5609)", async () => {
		const { onPost, post, poster, sender } = await setup();
		const { id } = await offerFrom(sender, post.id, {
			theirItems: [onPost.inv],
		});
		const waiting = await TradeOfferModel.findById(id).lean();
		await TradeOfferModel.collection.insertMany(
			Array.from({ length: TRADE_POST_OFFERS_SHOWN + 5 }, (_, i) => ({
				...waiting,
				_id: new mongoose.Types.ObjectId(),
				createdAt: new Date(Date.now() + (i + 1) * 1000),
				legacyId: 900_000 + i,
				requestId: null,
				status: "declined",
			}))
		);
		const { offers, post: shown } = await getPostDetail(post.id, {
			id: poster.userId,
			isStaff: false,
		});
		expect(offers).toHaveLength(TRADE_POST_OFFERS_SHOWN);
		expect(offers?.[0]).toMatchObject({ id, status: "pending" });
		// The others: the newest first.
		const dates = offers?.slice(1).map((o) => o.createdAt) ?? [];
		expect(dates).toEqual([...dates].sort().reverse());
		expect(shown.offerCount).toBe(1);
	});

	test("is not offered between players who blocked each other", async () => {
		const { onPost, post, poster, sender } = await setup();
		const stateFor = async () =>
			(await getPostDetail(post.id, { id: sender.userId, isStaff: false }))
				.offerState;
		for (const [blockerId, blockedId] of [
			[poster.userId, sender.userId],
			[sender.userId, poster.userId],
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one block at a time, the next after this one is gone
			await BlockModel.create({ blockedId, blockerId });
			expect(await stateFor()).toBe("blocked");
			await expect(
				offerFrom(sender, post.id, { theirItems: [onPost.inv] })
			).rejects.toMatchObject({ code: "BLOCKED" });
			await BlockModel.deleteMany({});
		}
		expect(await stateFor()).toBe("ok");
	});

	test("an offer may only ask for what the post shows", async () => {
		const { notOnPost, onPost, post, sender } = await setup();
		await expect(
			offerFrom(sender, post.id, { theirItems: [notOnPost.inv] })
		).rejects.toMatchObject({ code: "NOT_ON_POST" });
		await expect(
			offerFrom(sender, post.id, { theirItems: [onPost.inv], theirGems: 21 })
		).rejects.toMatchObject({ code: "NOT_ON_POST" });
		await expect(
			offerFrom(sender, post.id, { theirCredits: 1, theirItems: [onPost.inv] })
		).rejects.toMatchObject({ code: "NOT_ON_POST" });
		// The post shows gems, but credits never buy them.
		await expect(
			offerFrom(sender, post.id, {
				myCredits: 700,
				theirGems: 20,
				theirItems: [onPost.inv],
			})
		).rejects.toMatchObject({ code: "CREDITS_FOR_GEMS" });
		expect(await TradeOfferModel.countDocuments({})).toBe(0);
	});

	test("refused for the poster, a closed post, offers switched off and a second pending offer", async () => {
		const { onPost, post, poster, sender } = await setup();
		await expect(
			offerFrom(poster, post.id, { theirItems: [onPost.inv] })
		).rejects.toMatchObject({ code: "SELF" });
		await offerFrom(sender, post.id, { theirItems: [onPost.inv] });
		await expect(
			offerFrom(sender, post.id, { theirItems: [onPost.inv] })
		).rejects.toMatchObject({ code: "OFFER_PENDING" });
		const other = await makeUser("other");
		await editPost(
			poster,
			post.id,
			input({ allowOffers: false, hasItems: [onPost.inv] })
		);
		await expect(
			offerFrom(other, post.id, { theirItems: [onPost.inv] })
		).rejects.toMatchObject({ code: "OFFERS_DISABLED" });
		await closePost(poster, post.id);
		await expect(
			offerFrom(other, post.id, { theirItems: [onPost.inv] })
		).rejects.toMatchObject({ code: "POST_CLOSED" });
		await expect(
			offerFrom(other, String(new mongoose.Types.ObjectId()), {
				myCredits: 1,
			})
		).rejects.toMatchObject({ code: "NOT_FOUND" });
		expect(await TradeOfferModel.countDocuments({})).toBe(1);
	});

	test("two offers sent at the same moment: one goes, the other is refused", async () => {
		const { onPost, post, sender } = await setup();
		const results = await Promise.allSettled(
			[100, 200].map((myCredits) =>
				offerFrom(sender, post.id, { myCredits, theirItems: [onPost.inv] })
			)
		);
		expect(results.map(({ status }) => status).sort()).toEqual([
			"fulfilled",
			"rejected",
		]);
		const refused = results.find(({ status }) => status === "rejected");
		expect((refused as PromiseRejectedResult).reason).toMatchObject({
			code: "OFFER_PENDING",
		});
		expect(
			await TradeOfferModel.countDocuments({
				senderId: sender.userId,
				status: "pending",
			})
		).toBe(1);
	});

	test("an item that was switched off is marked and takes no offers (#2019)", async () => {
		const poster = await makeUser("poster");
		const sender = await makeUser("sender", { credits: 5000 });
		const badge = await ownItem(poster, "Old Badge");
		const hat = await ownItem(poster, "Fine Hat");
		const [alone, mixed] = [
			await createPost(poster, input({ hasItems: [badge.inv] })),
			await createPost(poster, input({ hasItems: [badge.inv, hat.inv] })),
		];
		await StoreItemModel.updateOne(
			{ _id: badge.item },
			{ $set: { isTradable: false } }
		);
		const viewer = { id: sender.userId, isStaff: false };
		const detail = await getPostDetail(alone.id, viewer);
		expect(detail.offerState).toBe("stopped");
		expect(detail.post.has.items[0]?.stopped).toBe(
			"This item can't be traded any more."
		);
		await expect(
			offerFrom(sender, alone.id, { theirItems: [badge.inv] })
		).rejects.toMatchObject({ code: "NOT_TRADABLE" });
		// The rest of a post stays on offer.
		const context = await postOfferContext(
			await requirePost(mixed.id),
			sender.userId
		);
		expect(context.state).toBe("ok");
		expect(context.items.map((i) => i.inventoryItemId)).toEqual([hat.inv]);
	});

	test("a post offer works for a poster with a private inventory, and shows only the post's items", async () => {
		const { onPost, post, poster, sender } = await setup();
		await ProfileModel.updateOne(
			{ userId: poster.userId },
			{ $set: { "settings.privateInventory": true } }
		);
		const context = await postOfferContext(
			await requirePost(post.code),
			sender.userId
		);
		expect(context.items.map((i) => i.inventoryItemId)).toEqual([onPost.inv]);
		const { id } = await offerFrom(sender, post.id, {
			theirItems: [onPost.inv],
		});
		expect(id).toBeTruthy();
	});

	test("declining changes nothing on the post; accepting moves the trade once and marks the post traded", async () => {
		const { onPost, post, poster, sender } = await setup();
		const first = await offerFrom(sender, post.id, {
			myCredits: 100,
			theirItems: [onPost.inv],
		});
		await declineOffer(poster, first.id);
		const afterDecline = await TradePostModel.findById(post.id).lean();
		expect(afterDecline?.status).toBe("open");
		expect(afterDecline?.slot).toBe(0);
		expect(await balanceOf(sender)).toEqual({ credits: 5000, gems: 0 });
		expect(await LedgerEntryModel.countDocuments({})).toBe(0);

		const second = await offerFrom(sender, post.id, {
			myCredits: 700,
			theirItems: [onPost.inv],
		});
		await acceptOffer(poster, second.id);
		// The trade is the ordinary one: credits and gems are conserved.
		expect(await balanceOf(sender)).toEqual({ credits: 4300, gems: 0 });
		expect(await balanceOf(poster)).toEqual({ credits: 1700, gems: 30 });
		const row = await InventoryItemModel.findById(onPost.inv).lean();
		expect(String(row?.userId)).toBe(String(sender.userId));
		const traded = await TradePostModel.findById(post.id).lean();
		expect(traded).toMatchObject({ status: "traded" });
		expect(String(traded?.tradedOfferId)).toBe(second.id);
		expect(traded?.slot).toBeUndefined();
		// A repeated accept (lost response) answers the same and moves nothing again.
		await acceptOffer(poster, second.id);
		expect(await balanceOf(sender)).toEqual({ credits: 4300, gems: 0 });
		const board = await listBoard({ limit: 20, sort: "bumped" }, null);
		expect(board.items).toHaveLength(0);
		// The feed heard of both, once each, under the poster's name.
		const news = await PostModel.find({ authorId: poster.userId }).lean();
		expect(news.map(({ kind }) => kind).sort()).toEqual([
			"trade_posted",
			"trade_sold",
		]);
		const thing = { id: post.id, itemId: onPost.item, name: "Posted Hat" };
		expect(news[0]?.payload).toMatchObject({
			count: 1,
			things: [thing],
			total: 1,
		});
	});

	test("an offer from before an edit leaves the edited post open (#3964)", async () => {
		const { notOnPost, onPost, post, poster, sender } = await setup();
		const { id } = await offerFrom(sender, post.id, {
			myCredits: 700,
			theirItems: [onPost.inv],
		});
		await editPost(poster, post.id, input({ hasItems: [notOnPost.inv] }));
		await acceptOffer(poster, id);
		// The trade itself goes through.
		const row = await InventoryItemModel.findById(onPost.inv).lean();
		expect(String(row?.userId)).toBe(String(sender.userId));
		const after = await TradePostModel.findById(post.id).lean();
		expect(after?.status).toBe("open");
		expect(after?.tradedOfferId).toBeUndefined();
		expect(await PostModel.countDocuments({ kind: "trade_sold" })).toBe(0);
	});

	test("an accepted offer that fails its checks leaves the post open", async () => {
		const { onPost, post, poster, sender } = await setup();
		const { id } = await offerFrom(sender, post.id, {
			myCredits: 700,
			theirItems: [onPost.inv],
		});
		// The sender spends the credits elsewhere before the poster accepts.
		await ProfileModel.updateOne(
			{ userId: sender.userId },
			{ $set: { credits: 10 } }
		);
		await expect(acceptOffer(poster, id)).rejects.toMatchObject({
			code: "TRADE_INVALID",
		});
		expect((await TradePostModel.findById(post.id).lean())?.status).toBe(
			"open"
		);
		const row = await InventoryItemModel.findById(onPost.inv).lean();
		expect(String(row?.userId)).toBe(String(poster.userId));
	});

	test("an ordinary trade offer is not tagged and never touches a post", async () => {
		const { onPost, post, poster, sender } = await setup();
		await ProfileModel.updateOne(
			{ userId: poster.userId },
			{ $set: { secretKey: "Abcd1234" } }
		);
		const { id } = await sendOffer(sender, {
			message: "",
			myCredits: 50,
			myGems: 0,
			myItems: [],
			partner: String(poster.userId),
			secret: "Abcd1234",
			theirCredits: 0,
			theirGems: 0,
			theirItems: [onPost.inv],
		});
		expect((await TradeOfferModel.findById(id).lean())?.postId).toBeUndefined();
		await acceptOffer(poster, id);
		// The item left, but this offer was not made from the post: the post is
		// not "traded". It stays open until the sweep sees its only item is gone.
		expect((await TradePostModel.findById(post.id).lean())?.status).toBe(
			"open"
		);
		expect(await closeEmptyPosts()).toEqual({ closed: 1 });
		expect(await TradePostModel.findById(post.id).lean()).toMatchObject({
			closedReason: "items_gone",
			status: "closed",
		});
	});
});
