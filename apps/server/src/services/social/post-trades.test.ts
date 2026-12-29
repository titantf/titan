// The trades of a "posted a trade" post (#1369): both sides as the board has
// them now, closed when the trade is, and nothing of a deleted one.
//   bun test apps/server/src/services/social/post-trades.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mongoose, PostModel, Tf2ListingModel, TradePostModel } from "@hype/db";

import {
	input,
	makeItem,
	makeUser,
	ownItem,
	setupTradePostDatabase,
} from "../market/testing/trade-posts";
import { closePost, createPost } from "../market/trade-post-write";
import { setTradingDeps } from "../tf2/trading/live-deps";
import {
	createTestBoard,
	TEAM_SPIRIT,
	unusualCaptain,
} from "../tf2/trading/testing/board";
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
	beforeAll(() => setTradingDeps(createTestBoard().deps));
	afterAll(() => setTradingDeps(null));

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
				look: { notes: ["Quality: Strange"] },
				name: "Scattergun",
				tone: "#cf6a32",
			},
		]);
		expect(trade?.wants.list).toMatchObject([
			{ count: 3, name: "Key" },
			{ name: "Hats" },
		]);
	});

	test("a TF2 item says what is on it, and only equal ones are one tile", async () => {
		const painted = unusualCaptain("1", undefined, TEAM_SPIRIT);
		const spec = { craftable: false, craftNumber: 12, killstreak: 1 };
		const odd = { ...gun, spec: { ...gun.spec, ...spec } };
		await store({
			haves: [painted, unusualCaptain("2"), painted],
			wants: [{ item: odd, kind: "item", quantity: 1 }],
		});
		const trade = await read();
		const look = { effect: "Burning Flames", notes: ["Quality: Unusual"] };
		expect(trade?.has.list.map((thing) => [thing.count, thing.look])).toEqual([
			[2, { ...look, paint: TEAM_SPIRIT }],
			[undefined, look],
		]);
		expect(trade?.wants.list[0]?.look).toEqual({
			killstreak: true,
			notes: ["Quality: Strange", "Uncraftable", "Craft #12"],
		});
	});

	test("one that staff hid shows nothing of itself", async () => {
		await store({ hidden: true });
		const trade = await read();
		expect(trade).toMatchObject({ closed: true, href: "/outpost" });
		expect(trade?.has.list).toEqual([]);
	});
});
