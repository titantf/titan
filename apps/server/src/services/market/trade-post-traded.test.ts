// Trade posts (services): what an offer from a post may start with when a copy
// broke or is on hold, and what an accepted offer does to the post and to the
// activity feed when it asked for a part of the post, or for nothing.
//   bun test apps/server/src/services/market/trade-post-traded.test.ts
import { describe, expect, test } from "bun:test";
import { InventoryItemModel, PostModel, TradePostModel } from "@hype/db";

import type { Actor } from "./common";
import { giveWeapon } from "./market.fixtures";
import {
	balanceOf,
	DAY,
	input,
	makeItem,
	makeUser,
	offerFrom,
	ownItem,
	setupTradePostDatabase,
} from "./testing/trade-posts";
import { getPostDetail, requirePost } from "./trade-post-list";
import { postOfferContext } from "./trade-post-offers";
import { createPost, editPost } from "./trade-post-write";
import { acceptOffer } from "./trades";

setupTradePostDatabase();

const soldPosts = (poster: Actor) =>
	PostModel.find({ authorId: poster.userId, kind: "trade_sold" }).lean();

describe("copies that cannot be traded now (#4310)", () => {
	async function ownWeapon(poster: Actor & { steamId: string }) {
		const item = await makeItem("Giant Heavy's Minigun");
		return String((await giveWeapon(poster, item._id))._id);
	}

	const breakWeapon = (inv: string) =>
		InventoryItemModel.updateOne(
			{ _id: inv },
			{ $set: { "weapon.brokenAt": new Date() } }
		);

	test("an offer starts without broken and held copies, and can be sent", async () => {
		const poster = await makeUser("poster");
		const sender = await makeUser("sender", { credits: 5000 });
		const weapon = await ownWeapon(poster);
		const held = await ownItem(poster, "Held Hat");
		const hat = await ownItem(poster, "Fine Hat");
		const post = await createPost(
			poster,
			input({ hasItems: [weapon, held.inv, hat.inv] })
		);
		await breakWeapon(weapon);
		await InventoryItemModel.updateOne(
			{ _id: held.inv },
			{ $set: { heldUntil: new Date(Date.now() + DAY) } }
		);
		const context = await postOfferContext(
			await requirePost(post.id),
			sender.userId
		);
		expect(context.state).toBe("ok");
		const theirItems = context.items.map((i) => i.inventoryItemId);
		expect(theirItems).toEqual([hat.inv]);
		await expect(
			offerFrom(sender, post.id, { theirItems: [weapon] })
		).rejects.toMatchObject({ code: "ITEM_BROKEN" });
		await expect(
			offerFrom(sender, post.id, { theirItems: [held.inv] })
		).rejects.toMatchObject({ code: "ITEM_ON_HOLD" });
		const { id } = await offerFrom(sender, post.id, { theirItems });
		expect(id).toBeTruthy();
	});

	test("a post with only a broken weapon takes no offers", async () => {
		const poster = await makeUser("poster");
		const sender = await makeUser("sender", { credits: 5000 });
		const weapon = await ownWeapon(poster);
		const post = await createPost(poster, input({ hasItems: [weapon] }));
		const viewer = { id: sender.userId, isStaff: false };
		expect((await getPostDetail(post.id, viewer)).offerState).toBe("ok");
		await breakWeapon(weapon);
		expect((await getPostDetail(post.id, viewer)).offerState).toBe("stopped");
		await expect(
			offerFrom(sender, post.id, { myCredits: 100 })
		).rejects.toMatchObject({ code: "NOT_TRADABLE" });
	});

	test("a broken weapon is refused on a new and on an edited post", async () => {
		const poster = await makeUser("poster");
		const weapon = await ownWeapon(poster);
		const hat = await ownItem(poster);
		const post = await createPost(poster, input({ hasItems: [hat.inv] }));
		await breakWeapon(weapon);
		await expect(
			createPost(poster, input({ hasItems: [weapon] }))
		).rejects.toMatchObject({ code: "ITEM_BROKEN" });
		await expect(
			editPost(poster, post.id, input({ hasItems: [hat.inv, weapon] }))
		).rejects.toMatchObject({ code: "ITEM_BROKEN" });
		expect(await TradePostModel.countDocuments({})).toBe(1);
	});
});

describe("an accepted offer for a part of the post", () => {
	async function setup() {
		const poster = await makeUser("poster", { credits: 1000, gems: 30 });
		const sender = await makeUser("sender", { credits: 5000 });
		const hat = await ownItem(poster, "Traded Hat");
		const kept = await ownItem(poster, "Kept Hat");
		const post = await createPost(
			poster,
			input({ hasGems: 20, hasItems: [hat.inv, kept.inv] })
		);
		return { hat, post, poster, sender };
	}

	test("one that asked for nothing leaves the post open, with nothing in the feed (#4311)", async () => {
		const { post, poster, sender } = await setup();
		const { id } = await offerFrom(sender, post.id, { myCredits: 100 });
		await acceptOffer(poster, id);
		expect(await balanceOf(poster)).toEqual({ credits: 1100, gems: 30 });
		const after = await TradePostModel.findById(post.id).lean();
		expect(after?.status).toBe("open");
		expect(after?.slot).toBe(0);
		expect(await soldPosts(poster)).toHaveLength(0);
	});

	test("the feed names only the item that was traded (#4312)", async () => {
		const { hat, post, poster, sender } = await setup();
		const { id } = await offerFrom(sender, post.id, {
			myCredits: 700,
			theirItems: [hat.inv],
		});
		await acceptOffer(poster, id);
		expect((await TradePostModel.findById(post.id).lean())?.status).toBe(
			"traded"
		);
		const [sold] = await soldPosts(poster);
		expect(sold?.payload).toMatchObject({
			count: 1,
			things: [{ id: post.id, itemId: hat.item, name: "Traded Hat" }],
			total: 1,
		});
	});

	test("the feed names gems when only gems were traded (#4312)", async () => {
		const { post, poster, sender } = await setup();
		const { id } = await offerFrom(sender, post.id, { theirGems: 5 });
		await acceptOffer(poster, id);
		expect(await balanceOf(sender)).toEqual({ credits: 5000, gems: 5 });
		const [sold] = await soldPosts(poster);
		expect(sold?.payload).toMatchObject({
			count: 1,
			things: [{ id: post.id, name: "Gems" }],
			total: 1,
		});
	});
});
