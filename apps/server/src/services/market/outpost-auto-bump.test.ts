// Titan+ on the Outpost (#1368): the higher listing limit, the auto-bump
// switch and the job that bumps titan posts and TF2 listings. The switch and
// the limit of TF2 listings over HTTP are in
// routes/tf2-trading/listings-auto-bump.routes.test.ts.
//   bun test apps/server/src/services/market/outpost-auto-bump.test.ts
import { describe, expect, test } from "bun:test";
import {
	OUTPOST_BUMP_MINUTES,
	OUTPOST_MAX_OPEN,
	OUTPOST_MAX_OPEN_PLUS,
} from "@hype/contracts/outpost-limits";
import {
	InventoryItemModel,
	ProfileModel,
	StoreItemModel,
	Tf2ListingModel,
	TradePostModel,
} from "@hype/db";

import type { Actor } from "./common";
import { runAutoBumps } from "./outpost-auto-bump";
import {
	DAY,
	giveItem,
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
	postUsage,
	setAutoBump,
} from "./trade-post-write";

setupTradePostDatabase();

const start = Date.now();
/** `minutes` after the listings of a test were posted. */
const at = (minutes: number) => new Date(start + minutes * 60_000);

const plusUntil = (actor: Actor, until: Date) =>
	ProfileModel.updateOne(
		{ userId: actor.userId },
		{ $set: { plusUntil: until } }
	);

async function makeMember(name = "member") {
	const member = await makeUser(name, { gems: 100 });
	await plusUntil(member, new Date(start + 30 * DAY));
	return member;
}

const post = (actor: Actor, now = at(0)) =>
	createPost(actor, input({ hasGems: 1 }), now);

/** A TF2 listing with the switch on, as the board stores it. */
async function tf2Listing(
	owner: Awaited<ReturnType<typeof makeUser>>,
	extra: Record<string, unknown> = {}
): Promise<string> {
	const doc = await Tf2ListingModel.create({
		autoBump: true,
		bumpedAt: at(0),
		createdAt: at(0),
		haves: [
			{
				assetId: "1",
				classes: [],
				iconUrl: "",
				name: "Test hat",
				spec: { defindex: 1 },
				tradable: true,
			},
		],
		ownerId: owner.userId,
		ownerSteamId: owner.steamId,
		tradeOfferUrl: "https://steamcommunity.com/tradeoffer/new/",
		wants: [{ kind: "offers", text: "offers" }],
		...extra,
	});
	return String(doc._id);
}

const boardIds = async () =>
	(await listBoard({ limit: 20, sort: "bumped" }, null)).items.map(
		({ id }) => id
	);
const bumpedAtOf = async (id: string) =>
	(await Tf2ListingModel.findById(id).lean())?.bumpedAt.toISOString();

describe("the open listing limit", () => {
	test("Titan+ goes past the free limit; once it ends the open ones stay", async () => {
		const member = await makeMember();
		for (let i = 0; i <= OUTPOST_MAX_OPEN; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential creates
			await post(member);
		}
		expect(await postUsage(member.userId)).toMatchObject({
			maxOpenPosts: OUTPOST_MAX_OPEN_PLUS,
			openPosts: OUTPOST_MAX_OPEN + 1,
			plus: true,
		});
		await plusUntil(member, new Date(start - DAY));
		await expect(post(member)).rejects.toMatchObject({ code: "POST_LIMIT" });
		expect(await postUsage(member.userId)).toMatchObject({
			maxOpenPosts: OUTPOST_MAX_OPEN,
			openPosts: OUTPOST_MAX_OPEN + 1,
			plus: false,
		});
	});
});

describe("the switch", () => {
	test("on needs Titan+; off never does; only the owner sees it", async () => {
		const player = await makeUser("player", { gems: 5 });
		const { id } = await post(player);
		await expect(setAutoBump(player, id, true)).rejects.toMatchObject({
			code: "PLUS_REQUIRED",
		});
		await plusUntil(player, new Date(start + DAY));
		expect((await setAutoBump(player, id, true)).autoBump).toBe("on");
		expect((await getPostDetail(id, null)).post.autoBump).toBeUndefined();
		await plusUntil(player, new Date(start - DAY));
		const detail = await getPostDetail(id, {
			id: String(player.userId),
			isStaff: false,
		});
		expect(detail.post.autoBump).toBe("paused");
		expect((await setAutoBump(player, id, false)).autoBump).toBeUndefined();
	});

	test("not on a closed post or someone else's", async () => {
		const member = await makeMember();
		const { id } = await post(member);
		await expect(
			setAutoBump(await makeMember("other"), id, true)
		).rejects.toMatchObject({ code: "NOT_FOUND" });
		await closePost(member, id);
		await expect(setAutoBump(member, id, true)).rejects.toMatchObject({
			code: "POST_CLOSED",
		});
	});
});

describe("the auto-bump run", () => {
	test("moves a listing of each kind to the top, once per cooldown", async () => {
		const member = await makeMember();
		const mine = await post(member);
		await setAutoBump(member, mine.id, true);
		const newer = await post(await makeUser("other", { gems: 5 }), at(5));
		const listing = await tf2Listing(member);
		expect(await boardIds()).toEqual([newer.id, mine.id]);

		expect(await runAutoBumps(at(OUTPOST_BUMP_MINUTES - 1))).toEqual({
			tf2: 0,
			titan: 0,
		});
		const first = at(OUTPOST_BUMP_MINUTES);
		expect(await runAutoBumps(first)).toEqual({ tf2: 1, titan: 1 });
		expect(await boardIds()).toEqual([mine.id, newer.id]);
		expect(await bumpedAtOf(listing)).toBe(first.toISOString());
		expect((await TradePostModel.findById(mine.id).lean())?.expiresAt).toEqual(
			new Date(first.getTime() + 14 * DAY)
		);

		expect(await runAutoBumps(at(OUTPOST_BUMP_MINUTES + 1))).toEqual({
			tf2: 0,
			titan: 0,
		});
		expect(await runAutoBumps(at(2 * OUTPOST_BUMP_MINUTES))).toEqual({
			tf2: 1,
			titan: 1,
		});
	});

	test("two processes at the same moment bump once", async () => {
		const member = await makeMember();
		const mine = await post(member);
		await setAutoBump(member, mine.id, true);
		await tf2Listing(member);
		const runs = await Promise.all([
			runAutoBumps(at(40)),
			runAutoBumps(at(40)),
			runAutoBumps(at(40)),
		]);
		expect(runs.reduce((sum, run) => sum + run.titan, 0)).toBe(1);
		expect(runs.reduce((sum, run) => sum + run.tf2, 0)).toBe(1);
		expect((await TradePostModel.findById(mine.id).lean())?.bumpCount).toBe(1);
	});

	test("a bump by hand starts the wait again", async () => {
		const member = await makeMember();
		const mine = await post(member);
		await setAutoBump(member, mine.id, true);
		await bumpPost(member, mine.id, at(35));
		expect((await runAutoBumps(at(60))).titan).toBe(0);
		expect((await runAutoBumps(at(65))).titan).toBe(1);
	});

	test("stops when Titan+ ends and goes on when it is back", async () => {
		const member = await makeMember();
		const mine = await post(member);
		await setAutoBump(member, mine.id, true);
		await tf2Listing(member);
		await plusUntil(member, at(20));
		expect(await runAutoBumps(at(40))).toEqual({ tf2: 0, titan: 0 });
		await plusUntil(member, new Date(start + DAY));
		expect(await runAutoBumps(at(41))).toEqual({ tf2: 1, titan: 1 });
	});

	test("skips listings that are off, closed, hidden or without their items", async () => {
		const member = await makeMember();
		await post(member);
		const closed = await post(member);
		await setAutoBump(member, closed.id, true);
		await closePost(member, closed.id);
		await tf2Listing(member, { autoBump: undefined });
		await tf2Listing(member, { status: "closed" });
		await tf2Listing(member, { hidden: true });
		await tf2Listing(member, { itemsGoneAt: at(10) });
		await tf2Listing(member, { itemsMissingAt: at(10) });
		expect(await runAutoBumps(at(40))).toEqual({ tf2: 0, titan: 0 });
	});

	test("skips a post whose items can't be traded any more, until they can (#4301)", async () => {
		const member = await makeMember();
		const badge = await makeItem("Old Badge");
		const [one, two] = [
			String((await giveItem(member, badge._id))._id),
			String((await giveItem(member, badge._id))._id),
		];
		const hat = await ownItem(member, "Fine Hat");
		const create = async (over: Parameters<typeof input>[0]) => {
			const { id } = await createPost(member, input(over), at(0));
			await setAutoBump(member, id, true);
			return id;
		};
		const dead = await create({ hasItems: [one] });
		const mixed = await create({ hasItems: [one, hat.inv] });
		const withGems = await create({ hasGems: 1, hasItems: [two] });
		const tradable = (isTradable: boolean) =>
			StoreItemModel.updateOne({ _id: badge._id }, { $set: { isTradable } });
		const bumps = async (id: string) =>
			(await TradePostModel.findById(id).lean())?.bumpCount ?? 0;
		const viewer = { id: String(member.userId), isStaff: false };
		const switchOf = async (id: string) =>
			(await getPostDetail(id, viewer)).post.autoBump;

		await tradable(false);
		expect(await switchOf(dead)).toBe("stopped");
		expect(await switchOf(mixed)).toBe("on");
		expect((await runAutoBumps(at(40))).titan).toBe(2);
		expect(await bumps(dead)).toBe(0);
		expect(await bumps(mixed)).toBe(1);
		expect(await bumps(withGems)).toBe(1);
		await expect(bumpPost(member, dead, at(40))).rejects.toMatchObject({
			code: "NOT_TRADABLE",
		});
		expect((await TradePostModel.findById(dead).lean())?.status).toBe("open");

		await tradable(true);
		expect(await switchOf(dead)).toBe("on");
		expect((await runAutoBumps(at(41))).titan).toBe(1);
		expect(await bumps(dead)).toBe(1);
	});

	test("skips a post that offers only weapons that broke since (#4301)", async () => {
		const member = await makeMember();
		const weapon = await ownItem(member, "Worn Bat");
		const hat = await ownItem(member, "Fine Hat");
		const create = async (hasItems: string[]) => {
			const { id } = await createPost(member, input({ hasItems }), at(0));
			await setAutoBump(member, id, true);
			return id;
		};
		const dead = await create([weapon.inv]);
		const mixed = await create([weapon.inv, hat.inv]);
		await InventoryItemModel.updateOne(
			{ _id: weapon.inv },
			{ $set: { "weapon.brokenAt": new Date() } }
		);

		expect((await runAutoBumps(at(40))).titan).toBe(1);
		const bumped = await TradePostModel.findOne({ bumpCount: 1 }).lean();
		expect(String(bumped?._id)).toBe(mixed);
		await expect(bumpPost(member, dead, at(40))).rejects.toMatchObject({
			code: "NOT_TRADABLE",
		});
	});
});
