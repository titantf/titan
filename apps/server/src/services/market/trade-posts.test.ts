// Trade posts (services), part 1: creating a post (ownership, validation,
// text cleaning), the posting limits and bumps. Offers made from a post are
// in trade-post-offers.test.ts; the sweep, the board, the staff close and the
// game line in trade-post-board.test.ts.
//   bun test apps/server/src/services/market/trade-posts.test.ts
import { describe, expect, test } from "bun:test";
import {
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	TradePostModel,
} from "@hype/db";

import {
	balanceOf,
	DAY,
	HOUR,
	input,
	makeItem,
	makeUser,
	ownItem,
	setupTradePostDatabase,
} from "./testing/trade-posts";
import { getPostDetail, listBoard } from "./trade-post-list";
import {
	bumpPost,
	closePost,
	createPost,
	editPost,
	postUsage,
} from "./trade-post-write";

const POST_CODE_RE = /^[bcdfghjkmnpqrstvwxz2-9]{7}$/u;

setupTradePostDatabase();

describe("creating a post", () => {
	test("stores has and wants, holds nothing, and reads back", async () => {
		const poster = await makeUser("poster", { credits: 5000, gems: 40 });
		const hat = await ownItem(poster, "Team Captain", "Unusual");
		const wanted = await makeItem("Mann Co. Key", "Unique");
		const post = await createPost(
			poster,
			input({
				hasCredits: 2500,
				hasItems: [hat.inv],
				notes: "  Clean, no paint.\n\n\n\nAdd me in game.  ",
				wants: [
					{ itemId: String(wanted._id), kind: "item" },
					{ itemId: String(wanted._id), kind: "item" },
					{ amount: 1500, kind: "credits" },
					{ kind: "offers" },
				],
			})
		);
		expect(post.status).toBe("open");
		expect(post.isOwner).toBe(true);
		expect(post.code).toMatch(POST_CODE_RE);
		expect(post.has.items).toHaveLength(1);
		expect(post.has.items[0]).toMatchObject({
			gone: false,
			inventoryItemId: hat.inv,
		});
		expect(post.has.items[0]?.item).toMatchObject({
			name: "Team Captain",
			quality: "Unusual",
		});
		expect(post.has.credits).toBe(2500);
		expect(post.has.gems).toBe(0);
		// The repeated item is kept once.
		expect(post.wants.map((w) => w.kind)).toEqual([
			"item",
			"credits",
			"offers",
		]);
		expect(post.wants[1]?.amount).toBe(1500);
		expect(post.notes).toBe("Clean, no paint.\n\nAdd me in game.");
		expect(post.offerCount).toBe(0);
		// 14 days from the post, next bump in 60 minutes.
		const bumped = new Date(post.bumpedAt).getTime();
		expect(new Date(post.expiresAt).getTime() - bumped).toBe(14 * DAY);
		expect(new Date(post.nextBumpAt).getTime() - bumped).toBe(HOUR);
		// Nothing moved or was locked.
		expect(await balanceOf(poster)).toEqual({ credits: 5000, gems: 40 });
		expect(await LedgerEntryModel.countDocuments({})).toBe(0);
		const row = await InventoryItemModel.findById(hat.inv).lean();
		expect(String(row?.userId)).toBe(String(poster.userId));
		// The public view has no owner-only data.
		const publicView = await getPostDetail(post.code, null);
		expect(publicView.post.isOwner).toBe(false);
		expect(publicView.post.offerCount).toBeNull();
		expect(publicView.offers).toBeNull();
		expect(publicView.offerState).toBe("signed_out");
	});

	test("refuses an item the poster does not own", async () => {
		const poster = await makeUser("poster");
		const other = await makeUser("other");
		const theirs = await ownItem(other);
		await expect(
			createPost(poster, input({ hasItems: [theirs.inv] }))
		).rejects.toMatchObject({ code: "ITEM_UNAVAILABLE" });
		await expect(
			createPost(
				poster,
				input({ hasItems: [String(new mongoose.Types.ObjectId())] })
			)
		).rejects.toMatchObject({ code: "ITEM_UNAVAILABLE" });
		expect(await TradePostModel.countDocuments({})).toBe(0);
	});

	test("validates the has side, the amounts and the wanted items", async () => {
		const poster = await makeUser("poster", { credits: 100, gems: 5 });
		const hat = await ownItem(poster);
		await expect(createPost(poster, input())).rejects.toMatchObject({
			code: "EMPTY",
		});
		await expect(
			createPost(poster, input({ hasCredits: 101 }))
		).rejects.toMatchObject({ code: "INSUFFICIENT" });
		await expect(
			createPost(poster, input({ hasGems: 6 }))
		).rejects.toMatchObject({ code: "INSUFFICIENT" });
		for (const bad of [-1, 1.5, Number.NaN, 10_000_001]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential assertions
			await expect(
				createPost(poster, input({ hasCredits: bad, hasItems: [hat.inv] }))
			).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
		}
		await expect(
			createPost(
				poster,
				input({
					hasItems: [hat.inv],
					wants: [{ amount: 0, kind: "gems" }],
				})
			)
		).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
		// Credits never buy gems, either way round.
		await expect(
			createPost(
				poster,
				input({ hasCredits: 50, wants: [{ amount: 3, kind: "gems" }] })
			)
		).rejects.toMatchObject({ code: "CREDITS_FOR_GEMS" });
		await expect(
			createPost(
				poster,
				input({
					hasGems: 5,
					wants: [{ amount: 300, kind: "credits" }, { kind: "offers" }],
				})
			)
		).rejects.toMatchObject({ code: "CREDITS_FOR_GEMS" });
		await expect(
			createPost(poster, input({ hasItems: [hat.inv], wants: [] }))
		).rejects.toMatchObject({ code: "INVALID_WANTS" });
		await expect(
			createPost(
				poster,
				input({
					hasItems: [hat.inv],
					wants: [
						{ itemId: String(new mongoose.Types.ObjectId()), kind: "item" },
					],
				})
			)
		).rejects.toMatchObject({ code: "UNKNOWN_ITEM" });
		expect(await TradePostModel.countDocuments({})).toBe(0);
	});

	test("notes: plain text, links to other sites are refused, the site's own are kept", async () => {
		const poster = await makeUser("poster");
		const hat = await ownItem(poster);
		for (const notes of [
			"cheap keys at https://scam.example.com/x",
			"add me on discord.gg/abcdef",
			"www.keys-store.net has more",
			"join 203.0.113.7:27015",
			"selling on keys (dot) com",
			"steam://connect/203.0.113.7",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential assertions
			await expect(
				createPost(poster, input({ hasItems: [hat.inv], notes }))
			).rejects.toMatchObject({ code: "LINKS_NOT_ALLOWED" });
		}
		const post = await createPost(
			poster,
			input({
				hasItems: [hat.inv],
				notes:
					"<b>Bold</b> hat​. To trade, see titan.tf/market/posts. Price 2.50 or offers.",
			})
		);
		// Stored as typed (React escapes it); the zero-width character is gone.
		expect(post.notes).toBe(
			"<b>Bold</b> hat. To trade, see titan.tf/market/posts. Price 2.50 or offers."
		);
	});
});

describe("limits", () => {
	test("10 open posts per player; closing one frees a slot", async () => {
		const poster = await makeUser("poster", { gems: 100 });
		const posts: Awaited<ReturnType<typeof createPost>>[] = [];
		for (let i = 0; i < 10; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential creates
			posts.push(await createPost(poster, input({ hasGems: 1 })));
		}
		await expect(
			createPost(poster, input({ hasGems: 1 }))
		).rejects.toMatchObject({ code: "POST_LIMIT" });
		const usage = await postUsage(poster.userId);
		expect(usage).toMatchObject({ maxOpenPosts: 10, openPosts: 10 });
		const [first] = posts;
		if (!first) {
			throw new Error("no post");
		}
		const closed = await closePost(poster, first.id);
		expect(closed).toMatchObject({ closedReason: "owner", status: "closed" });
		await createPost(poster, input({ hasGems: 1 }));
		expect(
			await TradePostModel.countDocuments({
				status: "open",
				userId: poster.userId,
			})
		).toBe(10);
	});

	test("concurrent creates never exceed 10 open posts", async () => {
		const poster = await makeUser("poster", { gems: 100 });
		for (let i = 0; i < 8; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential creates
			await createPost(poster, input({ hasGems: 1 }));
		}
		const results = await Promise.allSettled(
			Array.from({ length: 6 }, () => createPost(poster, input({ hasGems: 1 })))
		);
		const open = await TradePostModel.find({
			status: "open",
			userId: poster.userId,
		}).lean();
		// Two slots were free: never more than 10 open, every slot used once,
		// and every create that reported success is on the board.
		expect(open.length).toBeLessThanOrEqual(10);
		expect(open.length).toBeGreaterThanOrEqual(9);
		expect(new Set(open.map((p) => p.slot)).size).toBe(open.length);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(
			open.length - 8
		);
	});

	test("an item can be on at most 2 open posts of its owner", async () => {
		const poster = await makeUser("poster");
		const hat = await ownItem(poster);
		const other = await ownItem(poster, "Other Hat");
		await createPost(poster, input({ hasItems: [hat.inv] }));
		const second = await createPost(poster, input({ hasItems: [hat.inv] }));
		await expect(
			createPost(poster, input({ hasItems: [hat.inv, other.inv] }))
		).rejects.toMatchObject({ code: "ITEM_POST_LIMIT" });
		const usage = await postUsage(poster.userId);
		expect(usage.itemUse).toEqual([{ inventoryItemId: hat.inv, posts: 2 }]);
		// Editing a post does not count the post itself.
		const edited = await editPost(
			poster,
			second.id,
			input({ hasItems: [hat.inv, other.inv], notes: "both" })
		);
		expect(edited.has.items).toHaveLength(2);
		// A third post cannot be edited into holding the item either.
		const third = await createPost(poster, input({ hasItems: [other.inv] }));
		await expect(
			editPost(poster, third.id, input({ hasItems: [hat.inv] }))
		).rejects.toMatchObject({ code: "ITEM_POST_LIMIT" });
	});

	test("only the owner can edit, bump or close a post", async () => {
		const poster = await makeUser("poster");
		const stranger = await makeUser("stranger");
		const hat = await ownItem(poster);
		const post = await createPost(poster, input({ hasItems: [hat.inv] }));
		const later = new Date(Date.now() + 2 * HOUR);
		await expect(
			editPost(stranger, post.id, input({ hasItems: [hat.inv] }))
		).rejects.toMatchObject({ code: "NOT_FOUND" });
		await expect(bumpPost(stranger, post.id, later)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		await expect(closePost(stranger, post.id)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		expect((await TradePostModel.findById(post.id).lean())?.status).toBe(
			"open"
		);
	});
});

describe("bumps", () => {
	test("one bump per 60 minutes; a bump moves the post up and renews the expiry", async () => {
		const poster = await makeUser("poster");
		const a = await createPost(
			poster,
			input({ hasItems: [(await ownItem(poster, "Hat A")).inv] }),
			new Date("2026-12-01T10:00:00Z")
		);
		const b = await createPost(
			poster,
			input({ hasItems: [(await ownItem(poster, "Hat B")).inv] }),
			new Date("2026-12-01T10:30:00Z")
		);
		expect(
			(await listBoard({ limit: 20, sort: "bumped" }, null)).items[0]?.id
		).toBe(b.id);
		// 59 minutes after posting: too early.
		await expect(
			bumpPost(poster, a.id, new Date("2026-12-01T10:59:00Z"))
		).rejects.toMatchObject({
			code: "BUMP_COOLDOWN",
			details: { nextBumpAt: "2026-12-01T11:00:00.000Z" },
			retryAfterSeconds: 60,
		});
		const bumpedAt = new Date("2026-12-01T11:00:00Z");
		const bumped = await bumpPost(poster, a.id, bumpedAt);
		expect(bumped.bumpedAt).toBe(bumpedAt.toISOString());
		expect(new Date(bumped.expiresAt).getTime()).toBe(
			bumpedAt.getTime() + 14 * DAY
		);
		const board = await listBoard({ limit: 20, sort: "bumped" }, null);
		expect(board.items.map((p) => p.id)).toEqual([a.id, b.id]);
		// "Newest" ignores bumps.
		const newest = await listBoard({ limit: 20, sort: "newest" }, null);
		expect(newest.items.map((p) => p.id)).toEqual([b.id, a.id]);
		await expect(
			bumpPost(poster, a.id, new Date("2026-12-01T11:30:00Z"))
		).rejects.toMatchObject({ code: "BUMP_COOLDOWN" });
	});

	test("two bumps at the same moment: one wins", async () => {
		const poster = await makeUser("poster");
		const post = await createPost(
			poster,
			input({ hasItems: [(await ownItem(poster)).inv] }),
			new Date("2026-12-01T10:00:00Z")
		);
		const at = new Date("2026-12-01T12:00:00Z");
		const results = await Promise.allSettled([
			bumpPost(poster, post.id, at),
			bumpPost(poster, post.id, at),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect((await TradePostModel.findById(post.id).lean())?.bumpCount).toBe(1);
	});

	test("a closed post cannot be bumped or edited", async () => {
		const poster = await makeUser("poster");
		const hat = await ownItem(poster);
		const post = await createPost(poster, input({ hasItems: [hat.inv] }));
		await closePost(poster, post.id);
		await expect(
			bumpPost(poster, post.id, new Date(Date.now() + 2 * HOUR))
		).rejects.toMatchObject({ code: "POST_CLOSED" });
		await expect(
			editPost(poster, post.id, input({ hasItems: [hat.inv] }))
		).rejects.toMatchObject({ code: "POST_CLOSED" });
		// Closing again changes nothing.
		const again = await closePost(poster, post.id);
		expect(again.status).toBe("closed");
	});
});
