// The trades of a "posted a trade" post (#1369): both sides as the board has
// them now, closed when the trade is, and nothing of a deleted one.
//   bun test apps/server/src/services/social/post-trades.test.ts
import { describe, expect, test } from "bun:test";
import { mongoose, PostModel, Tf2ListingModel, TradePostModel } from "@hype/db";

import {
	input,
	makeItem,
	makeUser,
	ownItem,
	setupTradePostDatabase,
} from "../market/testing/trade-posts";
import { closePost, createPost } from "../market/trade-post-write";
import { loadPostTrades } from "./post-trades";

setupTradePostDatabase();

const feedPosts = () => PostModel.find({ kind: "trade_posted" }).lean();

/** The trades of the only post in the feed. */
async function trades() {
	const [post] = await feedPosts();
	return post
		? ((await loadPostTrades([post])).get(String(post._id)) ?? [])
		: [];
}

describe("a trade of titan items", () => {
	test("shows both sides and opens the trade", async () => {
		const poster = await makeUser("poster", { gems: 30 });
		const hat = await ownItem(poster, "Posted Hat");
		const wanted = await makeItem("Wanted Hat");
		const { id } = await createPost(
			poster,
			input({
				hasGems: 20,
				hasItems: [hat.inv],
				wants: [
					{ itemId: String(wanted._id), kind: "item" },
					{ kind: "offers" },
				],
			})
		);
		const [trade, ...others] = await trades();
		expect(others).toEqual([]);
		expect(trade).toMatchObject({
			closed: false,
			href: `/market/posts/${id}`,
			id,
		});
		expect(trade?.has.list.map(({ name }) => name)).toEqual([
			"Posted Hat",
			"20 gems",
		]);
		expect(trade?.has.list[0]?.item?.id).toBe(hat.item);
		expect(trade?.wants.list.map(({ name }) => name)).toEqual([
			"Wanted Hat",
			"Open to offers",
		]);
	});

	test("says so when it is closed, and keeps nothing once deleted", async () => {
		const poster = await makeUser("poster");
		const hat = await ownItem(poster, "Posted Hat");
		const { id } = await createPost(poster, input({ hasItems: [hat.inv] }));
		await closePost(poster, id);
		const [closed] = await trades();
		expect(closed?.closed).toBe(true);
		expect(closed?.has.list).toHaveLength(1);

		await TradePostModel.collection.deleteMany({});
		expect(await trades()).toEqual([
			{
				closed: true,
				has: { list: [], more: 0 },
				href: "/outpost?kind=titan",
				id,
				wants: { list: [], more: 0 },
			},
		]);
	});

	test("the poster can keep it out of the feed", async () => {
		const poster = await makeUser("poster");
		const hat = await ownItem(poster, "Posted Hat");
		await createPost(
			poster,
			input({ hasItems: [hat.inv], shareToFeed: false })
		);
		expect(await feedPosts()).toEqual([]);
	});
});

describe("a trade of TF2 items", () => {
	const _id = new mongoose.Types.ObjectId();
	const id = String(_id);
	const post = {
		_id: new mongoose.Types.ObjectId(),
		deleted: 0,
		kind: "trade_posted",
		payload: { things: [{ id, name: "Scattergun", tf2: true }] },
	};
	const read = async () =>
		(await loadPostTrades([post])).get(String(post._id))?.[0];
	const gun = {
		iconUrl: "https://cdn/gun.png",
		name: "Scattergun",
		spec: { defindex: 200, quality: "strange" },
	};
	const store = (over: object = {}) =>
		Tf2ListingModel.collection.insertOne({
			_id,
			haves: [gun, gun],
			hidden: false,
			kind: "listing",
			status: "open",
			wants: [
				{ item: { ...gun, name: "Key" }, kind: "item", quantity: 3 },
				{ kind: "offers", text: "Hats" },
			],
			...over,
		} as never);

	test("equal items are one tile with a count, in their quality", async () => {
		await store();
		const trade = await read();
		expect(trade).toMatchObject({ closed: false, href: `/outpost/${id}` });
		expect(trade?.has.list).toEqual([
			{
				count: 2,
				image: "https://cdn/gun.png",
				name: "Scattergun",
				tone: "#cf6a32",
			},
		]);
		expect(trade?.wants.list).toMatchObject([
			{ count: 3, name: "Key" },
			{ name: "Hats" },
		]);
	});

	test("one that staff hid shows nothing of itself", async () => {
		await store({ hidden: true });
		const trade = await read();
		expect(trade).toMatchObject({ closed: true, href: "/outpost" });
		expect(trade?.has.list).toEqual([]);
	});
});
