// The farm world: farms with a harvest in the order they were started, paging
// and search, who is hidden (private profiles, bans, blocks), and a visit
// that shows the land and nothing of what the owner holds.
import { beforeEach, describe, expect, test } from "bun:test";
import { FRIEND_MIN_AGE_MS } from "@hype/contracts/friends";
import {
	BanModel,
	BlockModel,
	FarmPlotModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { toSteam2, toSteam3 } from "@hype/db/lib/steamid";

import { expectIndexed, profiledReads } from "../../testing/plan-checks";
import { setupTestDb } from "../commerce/test-helpers";
import { getFarm, waterFarmFriend } from "./farm";
import {
	befriend,
	DAY_MS,
	follow,
	opts,
	player,
	stock,
	T0,
} from "./test-helpers";
import { listWorld, visitFarm } from "./world";

setupTestDb("farm-world");
beforeEach(async () => {
	await FarmPlotModel.deleteMany({});
});

type Player = Awaited<ReturnType<typeof player>>;

const as = ({ id }: Player, role = "user") => ({ id, name: "Visitor", role });

/** A player whose farm has `harvests` harvests, started after those before. */
async function farmer(harvests = 1, name?: string): Promise<Player> {
	const p = await player();
	await stock(p.userId, { crop: { cropId: "squash", water: 1 } });
	await FarmPlotModel.updateOne({ userId: p.userId }, { $set: { harvests } });
	if (name) {
		await ProfileModel.updateOne({ userId: p.userId }, { $set: { name } });
	}
	return p;
}

/** Three farms, one after the other. */
async function three() {
	const a = await farmer();
	const b = await farmer();
	const c = await farmer();
	return { a, b, c };
}

const makePrivate = ({ userId }: Player) =>
	ProfileModel.updateOne(
		{ userId },
		{ $set: { "settings.privateProfile": true } }
	);
const ban = ({ steamId }: Player) =>
	BanModel.create({
		lengthSeconds: 0,
		permanent: true,
		reason: "Aimbot",
		steamId,
	});

const list = async (
	query: { cursor?: string; limit?: number; q?: string } = {},
	viewer: ReturnType<typeof as> | null = null
) => await listWorld({ limit: 20, ...query }, viewer, T0);
const idsOf = ({ items }: Awaited<ReturnType<typeof list>>) =>
	items.map((entry) => entry.player.steamId);

describe("the list", () => {
	test("farms with a harvest, in the order they were started", async () => {
		const first = await farmer(3);
		const unused = await farmer(0);
		const last = await farmer(50);
		const page = await list();
		expect(idsOf(page)).toEqual([first.steamId, last.steamId]);
		expect(idsOf(page)).not.toContain(unused.steamId);
		expect(page.nextCursor).toBeNull();
		expect(page.items[0]).toMatchObject({
			beds: 5,
			crops: [{ bed: 1, id: "squash" }],
			harvests: 3,
		});
	});

	test("a cursor goes on after the last farm and ends with null", async () => {
		const { a, b, c } = await three();
		const first = await list({ limit: 2 });
		expect(idsOf(first)).toEqual([a.steamId, b.steamId]);
		expect(first.nextCursor).not.toBeNull();
		const second = await list({
			cursor: first.nextCursor ?? undefined,
			limit: 2,
		});
		expect(idsOf(second)).toEqual([c.steamId]);
		expect(second.nextCursor).toBeNull();
		await expect(list({ cursor: "nonsense" })).rejects.toMatchObject({
			code: "INVALID_CURSOR",
		});
	});

	test("the places of hidden farms are filled with the next ones", async () => {
		const { a, b, c } = await three();
		await makePrivate(a);
		await ban(b);
		const page = await list({ limit: 1 });
		expect(idsOf(page)).toEqual([c.steamId]);
		expect(page.nextCursor).toBeNull();
	});

	test("search finds the start of a name in any case, or a SteamID", async () => {
		const medic = await farmer(1, "Médic Main");
		const other = await farmer(1, "Soldier Main");
		await farmer(0, "Medic without a harvest");
		expect(idsOf(await list({ q: "medic" }))).toEqual([medic.steamId]);
		expect(idsOf(await list({ q: other.steamId }))).toEqual([other.steamId]);
		expect(await list({ q: "nobody has this name" })).toEqual({
			items: [],
			nextCursor: null,
		});
	});

	test("search reads every SteamID format, and names behind colour codes", async () => {
		const red = await farmer(1, "<#ff0000>Engi Main");
		await farmer(1, "Sniper Main");
		for (const q of [toSteam2(red.steamId), toSteam3(red.steamId), "engi"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one search at a time
			expect(idsOf(await list({ q }))).toEqual([red.steamId]);
		}
	});

	test("reads an index and only the farms of the page", async () => {
		for (let i = 0; i < 12; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: farms start one after the other
			await farmer(i % 3 === 0 ? 1 : 0);
		}
		const ops = await profiledReads(() => list({ limit: 2 }));
		expectIndexed(ops, FarmPlotModel.collection.name, 3);
	});
});

describe("who is hidden", () => {
	test("a private farm shows to its owner and to moderators only", async () => {
		const { a, b } = await three();
		await makePrivate(a);
		const hidden = { code: "PLAYER_NOT_FOUND", status: 404 };
		await expect(visitFarm(a.steamId, null, T0)).rejects.toMatchObject(hidden);
		await expect(visitFarm(a.steamId, as(b), T0)).rejects.toMatchObject(hidden);
		expect(idsOf(await list({}, as(b)))).not.toContain(a.steamId);
		expect((await visitFarm(a.steamId, as(a), T0)).mine).toBe(true);
		expect((await visitFarm(a.steamId, as(b, "mod"), T0)).mine).toBe(false);
	});

	test("a banned player's farm shows to themselves only", async () => {
		const { a, b } = await three();
		await ban(a);
		await expect(visitFarm(a.steamId, as(b), T0)).rejects.toMatchObject({
			code: "PLAYER_NOT_FOUND",
		});
		expect(idsOf(await list())).not.toContain(a.steamId);
		expect((await visitFarm(a.steamId, as(a), T0)).mine).toBe(true);
	});

	test("two players do not see each other after a block, others see both", async () => {
		const { a, b, c } = await three();
		await BlockModel.create({ blockedId: b.userId, blockerId: a.userId });
		expect(idsOf(await list({}, as(a)))).toEqual([a.steamId, c.steamId]);
		expect(idsOf(await list({}, as(b)))).toEqual([b.steamId, c.steamId]);
		expect(idsOf(await list({}, as(c)))).toHaveLength(3);
		await expect(visitFarm(a.steamId, as(b), T0)).rejects.toMatchObject({
			code: "PLAYER_NOT_FOUND",
		});
		await expect(visitFarm(b.steamId, as(a), T0)).rejects.toMatchObject({
			code: "PLAYER_NOT_FOUND",
		});
	});
});

describe("a visit", () => {
	test("shows the beds, crops and soil, and nothing the owner holds", async () => {
		const p = await player();
		await stock(p.userId, { drips: 77, seeds: { squash: 9 } });
		await FarmPlotModel.updateOne(
			{ userId: p.userId },
			{
				$set: {
					crops: [
						{
							bed: 2,
							cropId: "squash",
							plantedAt: T0,
							runId: new mongoose.Types.ObjectId(),
							water: 1,
						},
					],
					harvests: 4,
					land: 1,
					"soil.2": 1,
				},
			}
		);
		const visit = await visitFarm(p.steamId, null, T0);
		// The same land, crop and soil as the owner's own page.
		const own = await getFarm(p.id, opts(T0));
		expect(visit).toMatchObject({
			beds: own.beds,
			buildings: own.buildings,
			crop: own.crop,
			crops: own.crops,
			friend: null,
			harvests: 4,
			mine: false,
			soils: own.soils,
		});
		expect(visit.beds).toBe(6);
		expect(visit.player.steamId).toBe(p.steamId);
		expect(Object.keys(visit).sort()).toEqual([
			"beds",
			"buildings",
			"crop",
			"crops",
			"friend",
			"harvests",
			"mine",
			"next",
			"player",
			"previous",
			"soils",
		]);
	});

	test("the neighbours are the farms before and after it, past hidden ones", async () => {
		const { a, b, c } = await three();
		const middle = await visitFarm(b.steamId, null, T0);
		expect(middle.previous?.steamId).toBe(a.steamId);
		expect(middle.next?.steamId).toBe(c.steamId);
		await makePrivate(b);
		const first = await visitFarm(a.steamId, null, T0);
		expect(first.previous).toBeNull();
		expect(first.next?.steamId).toBe(c.steamId);
		// More harvests do not move a farm.
		await FarmPlotModel.updateOne(
			{ userId: a.userId },
			{ $set: { harvests: 900 } }
		);
		const last = await visitFarm(c.steamId, null, T0);
		expect(last.previous?.steamId).toBe(a.steamId);
		expect(last.next).toBeNull();
	});

	test("a player without a farm is not found, and the visit starts none", async () => {
		const p = await player();
		await expect(visitFarm(p.steamId, null, T0)).rejects.toMatchObject({
			code: "PLAYER_NOT_FOUND",
		});
		await expect(
			visitFarm("76561190000000001", null, T0)
		).rejects.toMatchObject({ code: "PLAYER_NOT_FOUND" });
		expect(await FarmPlotModel.countDocuments({ userId: p.userId })).toBe(0);
	});

	test("a friend sees whether they may water, a follower does not", async () => {
		const owner = await farmer();
		const friend = await player();
		const recent = await player();
		const follower = await player();
		await befriend(friend.userId, owner.userId, 4);
		await befriend(recent.userId, owner.userId, 1);
		await follow(follower.userId, owner.userId, 9);
		const waterOf = async (p: Player) =>
			(await visitFarm(owner.steamId, as(p), T0)).friend;
		expect(await waterOf(friend)).toEqual({
			eligibleAt: null,
			wateredToday: false,
		});
		expect(await waterOf(recent)).toEqual({
			eligibleAt: new Date(
				T0.getTime() - DAY_MS + FRIEND_MIN_AGE_MS
			).toISOString(),
			wateredToday: false,
		});
		expect(await waterOf(follower)).toBeNull();
		await waterFarmFriend(friend.id, owner.steamId, 1, opts(T0));
		expect((await waterOf(friend))?.wateredToday).toBe(true);
	});
});
