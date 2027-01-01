// Trade posts (services), part 3: the sweep (expiry after 14 days without a
// bump, "no longer has this item" marks and self-closing), the board filters
// and paging, the catalogue search, the staff close and the one-line summary
// the game server prints for `!wts`.
//   bun test apps/server/src/services/market/trade-post-board.test.ts
import { describe, expect, spyOn, test } from "bun:test";
import {
	InventoryItemModel,
	mongoose,
	NotificationModel,
	ServerLogModel,
	StoreItemModel,
	TradePostModel,
} from "@hype/db";

import { invalidateStoreCatalog } from "../inventory/catalog-cache";
import type { Actor } from "./common";
import {
	DAY,
	giveItem,
	input,
	makeItem,
	makeUser,
	ownItem,
	setupTradePostDatabase,
} from "./testing/trade-posts";
import {
	type BoardQuery,
	getPostDetail,
	listBoard,
	postBroadcastOf,
	searchCatalog,
} from "./trade-post-list";
import {
	closeEmptyPosts,
	expirePosts,
	staffClosePost,
} from "./trade-post-sweep";
import { bumpPost, closePost, createPost, editPost } from "./trade-post-write";

setupTradePostDatabase();

describe("the sweep", () => {
	test("expires posts 14 days after the last bump and notifies the poster once", async () => {
		const poster = await makeUser("poster");
		const start = new Date("2026-11-01T00:00:00Z");
		const old = await createPost(
			poster,
			input({ hasItems: [(await ownItem(poster, "Old Hat")).inv] }),
			start
		);
		const kept = await createPost(
			poster,
			input({ hasItems: [(await ownItem(poster, "Kept Hat")).inv] }),
			start
		);
		await bumpPost(poster, kept.id, new Date(start.getTime() + 10 * DAY));
		// One second before the 14 days are over: nothing.
		expect(
			await expirePosts(new Date(start.getTime() + 14 * DAY - 1000))
		).toEqual({ expired: 0, failed: [] });
		const due = new Date(start.getTime() + 14 * DAY);
		expect(await expirePosts(due)).toEqual({ expired: 1, failed: [] });
		expect(await expirePosts(due)).toEqual({ expired: 0, failed: [] });
		const doc = await TradePostModel.findById(old.id).lean();
		expect(doc).toMatchObject({ closedReason: "expired", status: "closed" });
		expect(doc?.slot).toBeUndefined();
		expect((await TradePostModel.findById(kept.id).lean())?.status).toBe(
			"open"
		);
		const notes = await NotificationModel.find({
			recipientId: poster.userId,
		}).lean();
		expect(notes).toHaveLength(1);
		expect(notes[0]).toMatchObject({
			category: "market",
			type: "market.post.expired",
		});
		expect(notes[0]?.payload).toMatchObject({
			href: `/market/posts/${old.code}`,
		});
	});

	test("a post that cannot be closed does not hold up the others", async () => {
		const poster = await makeUser("poster");
		const start = new Date("2026-11-01T00:00:00Z");
		const due = new Date(start.getTime() + 14 * DAY);
		const first = await createPost(
			poster,
			input({ hasItems: [(await ownItem(poster, "First Hat")).inv] }),
			start
		);
		await createPost(
			poster,
			input({ hasItems: [(await ownItem(poster, "Second Hat")).inv] }),
			start
		);
		const spy = spyOn(NotificationModel, "insertMany").mockImplementationOnce(
			(() => Promise.reject(new Error("no notice"))) as never
		);
		try {
			// One post at a time: the failed one is not read again in this run.
			expect(await expirePosts(due, 1)).toEqual({
				expired: 1,
				failed: [{ error: "no notice", id: first.id }],
			});
		} finally {
			spy.mockRestore();
		}
		expect((await TradePostModel.findById(first.id).lean())?.status).toBe(
			"open"
		);
		expect(await expirePosts(due)).toEqual({ expired: 1, failed: [] });
	});

	test("marks items that left the inventory and closes a post once every item is gone", async () => {
		const poster = await makeUser("poster");
		const buyer = await makeUser("buyer");
		const one = await ownItem(poster, "Hat One");
		const two = await ownItem(poster, "Hat Two");
		const post = await createPost(
			poster,
			input({ hasItems: [one.inv, two.inv] })
		);
		// One item changes owner, as a trade or a market sale does.
		await InventoryItemModel.updateOne(
			{ _id: one.inv },
			{ $set: { userId: buyer.userId } }
		);
		const marked = await getPostDetail(post.id, null);
		expect(marked.post.has.items.map((i) => i.gone)).toEqual([true, false]);
		expect(await closeEmptyPosts()).toEqual({ closed: 0 });
		expect(
			(await listBoard({ limit: 20, sort: "bumped" }, null)).items
		).toHaveLength(1);
		// The other one is deleted: the post leaves the board at once and the sweep closes it.
		await InventoryItemModel.deleteOne({ _id: two.inv });
		expect(
			(await listBoard({ limit: 20, sort: "bumped" }, null)).items
		).toHaveLength(0);
		expect(await closeEmptyPosts()).toEqual({ closed: 1 });
		expect(await closeEmptyPosts()).toEqual({ closed: 0 });
		expect(await TradePostModel.findById(post.id).lean()).toMatchObject({
			closedReason: "items_gone",
			status: "closed",
		});
	});

	test("a post its owner changes while the sweep looks stays open", async () => {
		const poster = await makeUser("poster", { gems: 50 });
		const posts: string[] = [];
		for (const name of ["Left Hat", "Swapped Hat", "Gem Hat"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one post after the other
			const { inv } = await ownItem(poster, name);
			const post = await createPost(poster, input({ hasItems: [inv] }));
			await InventoryItemModel.deleteOne({ _id: inv });
			posts.push(post.id);
		}
		const [left = "", swapped = "", gems = ""] = posts;
		const fresh = await ownItem(poster, "Fresh Hat");
		// The owner saves both posts right after the sweep read the inventory.
		const find = InventoryItemModel.find.bind(InventoryItemModel);
		const spy = spyOn(InventoryItemModel, "find").mockImplementationOnce(((
			...args: Parameters<typeof find>
		) => ({
			lean: async () => {
				const rows = await find(...args).lean();
				await editPost(poster, swapped, input({ hasItems: [fresh.inv] }));
				await editPost(poster, gems, input({ hasGems: 50 }));
				return rows;
			},
		})) as never);
		try {
			expect(await closeEmptyPosts()).toEqual({ closed: 1 });
		} finally {
			spy.mockRestore();
		}
		const status = async (id: string) =>
			(await TradePostModel.findById(id).lean())?.status;
		expect(await status(left)).toBe("closed");
		expect(await status(swapped)).toBe("open");
		expect(await status(gems)).toBe("open");
	});

	test("a post with only credits or gems is not closed for having no items", async () => {
		const poster = await makeUser("poster", { gems: 50 });
		await createPost(poster, input({ hasGems: 50 }));
		expect(await closeEmptyPosts()).toEqual({ closed: 0 });
	});
});

describe("the board", () => {
	test("filters by item on each side, quality, name, poster and what the viewer can fulfil", async () => {
		const alice = await makeUser("alice");
		const bob = await makeUser("bob");
		const viewer = await makeUser("viewer");
		const captain = await ownItem(alice, "Team Captain", "Unusual");
		const scarf = await ownItem(bob, "Fancy Scarf", "Strange");
		const key = await makeItem("Mann Co. Key", "Unique");
		await giveItem(viewer, key._id);
		const a = await createPost(
			alice,
			input({
				hasItems: [captain.inv],
				wants: [{ itemId: String(key._id), kind: "item" }],
			})
		);
		const b = await createPost(
			bob,
			input({
				hasItems: [scarf.inv],
				wants: [{ itemId: captain.item, kind: "item" }],
			})
		);
		const ids = async (query: Partial<BoardQuery>, as: Actor | null = null) =>
			(
				await listBoard(
					{ limit: 20, sort: "bumped", ...query },
					as ? as.userId : null
				)
			).items
				.map((p) => p.id)
				.sort();
		const both = [a.id, b.id].sort();
		expect(await ids({})).toEqual(both);
		expect(await ids({ has: captain.item })).toEqual([a.id]);
		expect(await ids({ wants: captain.item })).toEqual([b.id]);
		expect(await ids({ item: captain.item })).toEqual(both);
		expect(await ids({ quality: "Strange" })).toEqual([b.id]);
		expect(await ids({ q: "captain" })).toEqual(both);
		expect(await ids({ q: "scarf" })).toEqual([b.id]);
		expect(await ids({ q: "no such item anywhere" })).toEqual([]);
		expect(await ids({ user: alice.steamId })).toEqual([a.id]);
		// The viewer owns a key: only Alice's post wants something they have.
		expect(await ids({ fulfil: true }, viewer)).toEqual([a.id]);
		// Alice owns the Team Captain Bob wants; her own post is never listed for her.
		expect(await ids({ fulfil: true }, alice)).toEqual([b.id]);
		expect(await ids({ fulfil: true }, bob)).toEqual([]);
		await expect(ids({ fulfil: true })).rejects.toMatchObject({
			code: "SIGN_IN_REQUIRED",
		});
		// A broken weapon cannot be offered, so it fulfils nothing (#4273).
		const ownKeys = { userId: viewer.userId };
		await InventoryItemModel.collection.updateMany(ownKeys, {
			$set: { weapon: { brokenAt: new Date() } },
		});
		expect(await ids({ fulfil: true }, viewer)).toEqual([]);
		await InventoryItemModel.collection.updateMany(ownKeys, {
			$unset: { weapon: "" },
		});
		expect(await ids({ fulfil: true }, viewer)).toEqual([a.id]);
		// Neither can a present.
		await InventoryItemModel.updateMany(ownKeys, {
			$set: { wrap: { at: new Date(), by: viewer.userId } },
		});
		expect(await ids({ fulfil: true }, viewer)).toEqual([]);
	});

	test("a name that hundreds of items share finds the last of them too", async () => {
		await StoreItemModel.insertMany(
			Array.from({ length: 210 }, (_, i) => ({
				name: `Name Tag: A${i}`,
				price: 1000,
				quality: "Rare",
			}))
		);
		const poster = await makeUser("poster");
		const last = await ownItem(poster, "Name Tag: Zebra");
		const post = await createPost(poster, input({ hasItems: [last.inv] }));
		invalidateStoreCatalog();
		const page = await listBoard(
			{ limit: 20, q: "name tag", sort: "bumped" },
			null
		);
		expect(page.items.map((p) => p.id)).toEqual([post.id]);
	});

	test("pages with a cursor and never repeats a post", async () => {
		const poster = await makeUser("poster", { gems: 10 });
		const start = Date.parse("2026-12-01T00:00:00Z");
		for (let i = 0; i < 5; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential creates
			await createPost(
				poster,
				input({ hasGems: 1 }),
				new Date(start + i * 60_000)
			);
		}
		const first = await listBoard({ limit: 2, sort: "bumped" }, null);
		expect(first.items).toHaveLength(2);
		expect(first.nextCursor).toBeTruthy();
		const second = await listBoard(
			{ cursor: first.nextCursor ?? undefined, limit: 2, sort: "bumped" },
			null
		);
		const third = await listBoard(
			{ cursor: second.nextCursor ?? undefined, limit: 2, sort: "bumped" },
			null
		);
		const seen = [...first.items, ...second.items, ...third.items].map(
			(p) => p.id
		);
		expect(new Set(seen).size).toBe(5);
		expect(third.nextCursor).toBeNull();
	});

	test("catalogue search for the Wants picker", async () => {
		await makeItem("Team Captain", "Unusual");
		await makeItem("Team Captain", "Unique");
		await makeItem("Scarf", "Unique");
		invalidateStoreCatalog();
		const hits = await searchCatalog("team cap");
		expect(hits.map((h) => `${h.quality} ${h.name}`)).toEqual([
			"Unique Team Captain",
			"Unusual Team Captain",
		]);
		expect(await searchCatalog("unusual team")).toHaveLength(1);
	});

	test("the plain item is found among many longer names", async () => {
		await Promise.all(
			["Airwolf", "Backwoods", "Carbonado"].map((look) =>
				makeItem(`${look} Scattergun`, "Decorated")
			)
		);
		await makeItem("Scattergun", "Unique");
		invalidateStoreCatalog();
		const hits = await searchCatalog("scattergun", 2);
		expect(hits.map((h) => h.name)).toEqual([
			"Scattergun",
			"Airwolf Scattergun",
		]);
	});
});

describe("staff close", () => {
	test("closes with a reason, logs it, notifies the poster and hides the post from others", async () => {
		const poster = await makeUser("poster");
		const stranger = await makeUser("stranger");
		const post = await createPost(
			poster,
			input({ hasItems: [(await ownItem(poster)).inv] })
		);
		const staff = {
			id: String(new mongoose.Types.ObjectId()),
			name: "Mod",
			steamId: "76561198000000001",
		};
		await staffClosePost(staff, post.id, "Real money trade");
		await expect(
			staffClosePost(staff, post.id, "Real money trade")
		).rejects.toMatchObject({ code: "POST_CLOSED" });
		const doc = await TradePostModel.findById(post.id).lean();
		expect(doc).toMatchObject({
			closedReason: "staff",
			staffReason: "Real money trade",
			status: "closed",
		});
		expect(String(doc?.closedById)).toBe(staff.id);
		// One audit row for the one close that happened.
		const logs = await ServerLogModel.find({ actorId: staff.id }).lean();
		expect(logs).toHaveLength(1);
		expect(logs[0]?.message).toContain(`closed trade post ${post.code}`);
		expect(logs[0]?.message).toContain("Real money trade");
		const notes = await NotificationModel.find({
			recipientId: poster.userId,
		}).lean();
		expect(notes).toHaveLength(1);
		expect(notes[0]?.type).toBe("market.post.closed");
		expect(notes[0]?.message).toContain("Real money trade");
		// The owner and staff still see it, with the reason; nobody else does.
		const own = await getPostDetail(post.id, {
			id: poster.userId,
			isStaff: false,
		});
		expect(own.staffReason).toBe("Real money trade");
		await expect(
			getPostDetail(post.id, { id: stranger.userId, isStaff: false })
		).rejects.toMatchObject({ code: "NOT_FOUND" });
		await expect(getPostDetail(post.id, null)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		const asStaff = await getPostDetail(post.id, {
			id: stranger.userId,
			isStaff: true,
		});
		expect(asStaff.staffReason).toBe("Real money trade");
		expect(asStaff.canModerate).toBe(false);
	});
});

describe("the game broadcast line", () => {
	test("names the top open post, skips items that left, and is null without a post", async () => {
		const poster = await makeUser("poster", { gems: 500 });
		expect(await postBroadcastOf(poster.steamId, "titan.tf")).toBeNull();
		const hat = await ownItem(poster, "Team Captain", "Unusual");
		const gone = await ownItem(poster, "Lost Hat", "Unique");
		const key = await makeItem("Mann Co. Key", "Unique");
		const post = await createPost(
			poster,
			input({
				hasItems: [hat.inv, gone.inv],
				wants: [
					{ itemId: String(key._id), kind: "item" },
					{ amount: 250, kind: "credits" },
				],
			})
		);
		await InventoryItemModel.deleteOne({ _id: gone.inv });
		const line = await postBroadcastOf(poster.steamId, "titan.tf");
		expect(line).toEqual({
			code: post.code,
			id: post.id,
			link: `titan.tf/market/posts/${post.code}`,
			selling: "Unusual Team Captain",
			wants: "Unique Mann Co. Key, $2.50",
		});
		expect((line?.selling.length ?? 0) <= 60).toBe(true);
		expect((line?.wants.length ?? 0) <= 40).toBe(true);
		await closePost(poster, post.id);
		expect(await postBroadcastOf(poster.steamId, "titan.tf")).toBeNull();
	});
});
