// Who reads the legend loot, stats and ledger rows of a player who hides them:
// that player and moderators, nobody else.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	LegendBossModel,
	LegendDamageModel,
	LegendHuntModel,
	LegendLedgerModel,
	LegendLootModel,
	mongoose,
	ProfileModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { playerLoot } from "./loot-read";
import { publicHunt } from "./read";
import { legendPlayerStats } from "./stats-player";
import { legendLedger } from "./stats-read";

setDefaultTimeout(30_000);

const DAY = 86_400_000;
const STEAM_ID = "76561198000000043";
const LEGEND = { season: 1, slot: 1 };

const userId = new mongoose.Types.ObjectId();
const owner = { id: String(userId), role: "user" };
const other = { id: String(new mongoose.Types.ObjectId()), role: "user" };
const mod = { id: String(new mongoose.Types.ObjectId()), role: "mod" };

beforeAll(async () => {
	await setupGameTests([
		"LegendBoss",
		"LegendDamage",
		"LegendDelta",
		"LegendHeal",
		"LegendHunt",
		"LegendLedger",
		"LegendLoot",
		"LegendOrder",
		"LegendOrderTick",
		"LegendVote",
		"Profile",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/** A player with these settings who hit a legend and was paid for it. */
async function hitter(settings: Record<string, boolean>): Promise<void> {
	const now = Date.now();
	const hunt = await LegendHuntModel.create({
		endsAt: new Date(now + 10 * DAY),
		launchAt: new Date(now - 5 * DAY),
		season: LEGEND.season,
	});
	const boss = await LegendBossModel.create({
		beatenAt: new Date(now),
		className: "medic",
		damage: 1000,
		finalBlow: null,
		hunt: hunt._id,
		maxHealth: 1000,
		name: "Jun",
		robotHealth: 20_000,
		steamId: "76561198000000101",
		team: "red",
		wakesAt: new Date(now - 4 * DAY),
		...LEGEND,
	});
	const who = { steamId: STEAM_ID, userId };
	await Promise.all([
		ProfileModel.create({ name: "Ember", settings, ...who }),
		LegendLedgerModel.create({
			amount: 1000,
			bossId: boss._id,
			bucket: "one",
			events: 1,
			kind: "damage",
			minute: new Date(now),
			...who,
		}),
		LegendLootModel.create({
			bossId: boss._id,
			capKey: "defeat",
			damage: 1000,
			day: "2026-12-28",
			drops: [{ amount: 60, kind: "gems", name: "60 gems" }],
			life: "defeat",
			moment: "defeat",
			rank: 1,
			seed: "test",
			...LEGEND,
			...who,
		}),
	]);
}

const stats = (viewer: typeof owner | null) =>
	legendPlayerStats(STEAM_ID, LEGEND, viewer);
const ledger = (viewer: typeof owner | null) =>
	legendLedger(
		LEGEND.slot,
		{ limit: 20, season: LEGEND.season, steamId: STEAM_ID },
		viewer
	);

describe("a private profile", () => {
	beforeEach(async () => {
		await hitter({ privateProfile: true });
	});

	test("hides loot, stats and ledger rows from others", async () => {
		for (const viewer of [null, other]) {
			// biome-ignore lint/performance/noAwaitInLoops: two viewers in a test
			expect(await playerLoot(STEAM_ID, viewer)).toMatchObject({
				hidden: true,
				rows: [],
			});
			expect(await stats(viewer)).toMatchObject({
				hidden: true,
				player: { steamId: null },
				stats: null,
			});
			expect(await ledger(viewer)).toMatchObject({ items: [], total: 0 });
		}
	});

	test("shows them to the player and to moderators", async () => {
		for (const viewer of [owner, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: two viewers in a test
			const loot = await playerLoot(STEAM_ID, viewer);
			expect(loot.hidden).toBe(false);
			expect(loot.rows).toHaveLength(1);
			const read = await stats(viewer);
			expect(read).toMatchObject({
				hidden: false,
				player: { name: "Ember", steamId: STEAM_ID },
			});
			expect(read?.stats?.loot).not.toBeNull();
			expect((await ledger(viewer))?.items).toMatchObject([
				{ player: { steamId: STEAM_ID } },
			]);
		}
	});
});

describe("the hunt everybody reads", () => {
	/** The other six legends; the player leads the first and ended it. */
	async function hall(): Promise<void> {
		const first = await LegendBossModel.findOne({ slot: LEGEND.slot }).lean();
		if (!first) {
			throw new Error("no legend");
		}
		const { _id, ...rest } = first;
		await LegendBossModel.insertMany(
			[2, 3, 4, 5, 6, 7].map((slot) => ({
				...rest,
				name: `Legend ${slot}`,
				slot,
				steamId: `7656119800000010${slot}`,
			}))
		);
		await LegendBossModel.updateOne(
			{ _id },
			{ $set: { finalBlow: { steamId: STEAM_ID, userId } } }
		);
		await LegendDamageModel.create({
			bossId: _id,
			damage: 1000,
			steamId: STEAM_ID,
			userId,
		});
	}

	test("does not name a private player", async () => {
		await hitter({ privateProfile: true });
		await hall();
		const hunt = await publicHunt();
		expect(hunt?.legends[0]).toMatchObject({
			finalBlow: { name: "A private player", steamId: "" },
			top: [{ damage: 1000, name: "A private player", rank: 1, steamId: "" }],
		});
		expect(JSON.stringify(hunt)).not.toContain(STEAM_ID);
	});

	test("names the others", async () => {
		await hitter({});
		await hall();
		expect((await publicHunt())?.legends[0]).toMatchObject({
			finalBlow: { name: "Ember", steamId: STEAM_ID },
			top: [{ name: "Ember", steamId: STEAM_ID }],
		});
	});
});

describe("a private inventory", () => {
	test("hides the loot alone, and not from moderators", async () => {
		await hitter({ privateInventory: true });
		expect((await playerLoot(STEAM_ID, other)).hidden).toBe(true);
		expect(await stats(other)).toMatchObject({
			hidden: false,
			stats: { loot: null },
		});
		expect((await playerLoot(STEAM_ID, mod)).hidden).toBe(false);
		expect((await stats(mod))?.stats?.loot).not.toBeNull();
	});
});
