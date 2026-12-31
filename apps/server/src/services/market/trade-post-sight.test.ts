// Trade posts (services): the board, its search and `!outpost <item>` do not
// tell what is inside a wrapped present (#1351).
//   bun test apps/server/src/services/market/trade-post-sight.test.ts
import { describe, expect, test } from "bun:test";
import { InventoryItemModel, TradePostModel } from "@hype/db";

import { titanItemFilter } from "../game/outpost/item-search";
import { invalidateStoreCatalog } from "../inventory/catalog-cache";
import type { Actor } from "./common";
import {
	input,
	makeUser,
	ownItem,
	setupTradePostDatabase,
} from "./testing/trade-posts";
import { type BoardQuery, listBoard } from "./trade-post-list";
import { createPost } from "./trade-post-write";

setupTradePostDatabase();

const board = (query: Partial<BoardQuery>, as: Actor | null = null) =>
	listBoard({ limit: 20, sort: "bumped", ...query }, as ? as.userId : null);

const idsOf = async (query: Partial<BoardQuery>, as: Actor | null = null) =>
	(await board(query, as)).items.map((post) => post.id);

/** The posts `!outpost <item>` reads. */
const inGame = async (item: string) =>
	(await TradePostModel.find((await titanItemFilter(item)) ?? {}).lean()).map(
		(post) => String(post._id)
	);

const wrap = (inv: string, by: Actor) =>
	InventoryItemModel.updateOne(
		{ _id: inv },
		{ $set: { wrap: { at: new Date(), by: by.userId } } }
	);

describe("a present on a trade post", () => {
	test("is not found by the item inside, but by whoever wrapped it", async () => {
		const poster = await makeUser("poster");
		const viewer = await makeUser("viewer");
		const captain = await ownItem(poster, "Team Captain", "Unusual");
		const post = await createPost(poster, input({ hasItems: [captain.inv] }));
		const searches: Partial<BoardQuery>[] = [
			{ has: captain.item },
			{ item: captain.item },
			{ quality: "Unusual" },
			{ q: "captain" },
		];
		for (const query of searches) {
			// biome-ignore lint/performance/noAwaitInLoops: one search after the other
			expect(await idsOf(query)).toEqual([post.id]);
		}
		expect(await inGame("captain")).toEqual([post.id]);

		// Wrapped once the post is up.
		await wrap(captain.inv, poster);
		for (const query of searches) {
			// biome-ignore lint/performance/noAwaitInLoops: one search after the other
			expect(await board(query)).toEqual({ items: [], nextCursor: null });
			expect(await idsOf(query, viewer)).toEqual([]);
			expect(await idsOf(query, poster)).toEqual([post.id]);
		}
		expect(await inGame("captain")).toEqual([]);
		// The post itself stays on the board.
		expect(await idsOf({}, viewer)).toEqual([post.id]);

		// A present from somebody else: its owner does not know what is in it.
		await wrap(captain.inv, viewer);
		expect(await idsOf({ q: "captain" }, poster)).toEqual([]);
		expect(await idsOf({ q: "captain" }, viewer)).toEqual([]);
	});

	test("does not hide a post that fits by what everybody sees", async () => {
		const poster = await makeUser("poster");
		const captain = await ownItem(poster, "Team Captain", "Unusual");
		const scarf = await ownItem(poster, "Fancy Scarf", "Strange");
		const wanted = await ownItem(await makeUser("other"), "Golden Pan");
		const post = await createPost(
			poster,
			input({
				hasItems: [captain.inv, scarf.inv],
				wants: [{ itemId: wanted.item, kind: "item" }],
			})
		);
		await wrap(captain.inv, poster);
		expect(await idsOf({ has: scarf.item })).toEqual([post.id]);
		expect(await idsOf({ quality: "Strange" })).toEqual([post.id]);
		expect(await idsOf({ q: "scarf" })).toEqual([post.id]);
		expect(await idsOf({ q: "golden pan" })).toEqual([post.id]);
		expect(await idsOf({ item: wanted.item })).toEqual([post.id]);
		expect(await inGame("golden pan")).toEqual([post.id]);
		expect(await idsOf({ q: "captain" })).toEqual([]);
	});

	test("does not end the pages early", async () => {
		const poster = await makeUser("poster");
		const start = Date.parse("2026-12-01T00:00:00Z");
		const posts: string[] = [];
		for (const minute of [0, 1, 2]) {
			// biome-ignore lint/performance/noAwaitInLoops: one post after the other
			const { inv } = await ownItem(poster, "Team Captain", "Unusual");
			const post = await createPost(
				poster,
				input({ hasItems: [inv] }),
				new Date(start + minute * 60_000)
			);
			if (minute === 1) {
				await wrap(inv, poster);
			} else {
				posts.unshift(post.id);
			}
		}
		invalidateStoreCatalog();
		const first = await board({ limit: 1, q: "captain" });
		const cursor = first.nextCursor ?? undefined;
		const second = await board({ cursor, limit: 1, q: "captain" });
		expect([...first.items, ...second.items].map((p) => p.id)).toEqual(posts);
		expect(second.nextCursor).toBeNull();
	});
});
