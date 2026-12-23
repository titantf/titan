// Economy domain suite, part 2: economy.loot (every kind, caps, faucet
// tickets), supply faucets, sections and read endpoints, each under
// duplicate, lost-response and concurrent delivery. Shared harness in
// economy.fixtures.ts.
import { describe, expect, test } from "bun:test";
import {
	GameOdditySpawnModel,
	GameSupplyRollModel,
	InventoryItemModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import {
	type EventResult,
	FAUCET_SPECIAL_TIER,
	FAUCET_TIERS,
	type LootResult,
} from "@hype/game-contract";
import type { SimServer } from "../testing/sim";
import {
	A,
	B,
	bonusPct,
	boosted,
	C,
	joined,
	loot,
	profileOf,
	resultOf,
	setupEconomyTests,
	simServer,
} from "./economy.fixtures";
import { rollTradingCard, TIMER_ODDS, timerRoll, XP_BADGE_XP } from "./loot";

setupEconomyTests();

/* ---------------------------------- loot ---------------------------------- */

const grantedOf = (r: EventResult | undefined) =>
	(r?.result as LootResult | undefined)?.granted ?? {
		cents: -1,
		gems: -1,
		items: [],
		luckycoins: -1,
		xp: -1,
	};

describe("economy.loot", () => {
	test("xpVial rolls an unboosted legacy tier; duplicate and concurrent deliveries grant once", async () => {
		const sim = await simServer();
		await joined(sim, A);
		const row = loot(sim, A, { kind: "xpVial", source: "death" });
		const { responses } = await sim.flush({ concurrent: 4 });
		const results = resultOf(sim, responses, row.seq);
		expect(results.filter((r) => r?.status === "applied")).toHaveLength(1);
		await sim.drain();
		const applied = results.find((r) => r?.status === "applied");
		const { xp } = grantedOf(applied);
		expect([1000, 2500, 5000, 10_000, 25_000, 50_000]).toContain(xp);
		expect((await profileOf(A))?.score).toBe(xp);
	});

	test("xpBadge XP_BADGE_XP (boosted), gems pickup, crumpkin (nothing)", async () => {
		const sim = await simServer();
		await joined(sim, A);
		const badge = loot(sim, A, { kind: "xpBadge", source: "death" });
		const gems = loot(sim, A, { kind: "gems", source: "supplyDrop" });
		const crumpkin = loot(sim, A, { kind: "crumpkin", source: "death" });
		const { results } = await sim.flush();
		const pct = await bonusPct(sim, A, new Date(badge.occurredAt * 1000));
		const b = grantedOf(results.get(sim.eventId(badge.seq)));
		expect(b.xp).toBeGreaterThanOrEqual(boosted(XP_BADGE_XP.min, pct));
		expect(b.xp).toBeLessThanOrEqual(boosted(XP_BADGE_XP.max, pct));
		const g = grantedOf(results.get(sim.eventId(gems.seq)));
		expect(g.gems > 0 !== g.luckycoins > 0).toBe(true);
		const p = await profileOf(A);
		expect(p?.gems).toBe(g.gems);
		expect(p?.luckycoins).toBe(g.luckycoins);
		expect(grantedOf(results.get(sim.eventId(crumpkin.seq)))).toEqual({
			cents: 0,
			gems: 0,
			items: [],
			luckycoins: 0,
			xp: 0,
		});
	});

	test("supply fragments and item drops grant catalog items", async () => {
		await StoreItemModel.insertMany([
			{
				legacyId: 3473,
				name: "Supply Drop Fragment",
				quality: "Legendary",
				type: "Crafting",
			},
			{
				legacyId: 3474,
				name: "Supply Chest Fragment",
				quality: "Legendary",
				type: "Crafting",
			},
			...["Common", "Uncommon", "Rare", "Epic", "Legendary"].map((quality) => ({
				name: `${quality} Hat`,
				price: 500,
				quality,
				type: "Cosmetic",
			})),
			{
				name: "Gift Box",
				function: "Item_Gift1",
				price: 100,
				quality: "Common",
				type: "Cosmetic",
			},
			{ name: "Pumpkin Bomb", quality: "Common", type: "Consumable" },
		]);
		const sim = await simServer();
		await joined(sim, A);
		const frag = loot(sim, A, { kind: "fragment", source: "supplyDrop" });
		const chest = loot(sim, A, { kind: "fragment", source: "supplyChest" });
		const drop = loot(sim, A, { kind: "item", source: "drop" });
		const timer = loot(sim, A, { kind: "item", source: "timer" });
		const { results } = await sim.flush();
		expect(grantedOf(results.get(sim.eventId(frag.seq))).items[0]?.name).toBe(
			"Supply Drop Fragment"
		);
		expect(grantedOf(results.get(sim.eventId(chest.seq))).items[0]?.name).toBe(
			"Supply Chest Fragment"
		);
		const [item] = grantedOf(results.get(sim.eventId(drop.seq))).items;
		expect(item?.name).not.toBe("Gift Box");
		expect(item).toBeDefined();
		const t = results.get(sim.eventId(timer.seq));
		expect(t?.status).toBe("applied");
		const timerItems = grantedOf(t).items.length;
		// The timer misses (NO_DROP), or rolls a card, and this catalog has none
		// (NO_ITEM, about 1 run in 16).
		const skipped = (t?.result as LootResult | undefined)?.skipped;
		expect(
			timerItems === 1 || skipped === "NO_DROP" || skipped === "NO_ITEM"
		).toBe(true);
		const p = await profileOf(A);
		expect(await InventoryItemModel.countDocuments({ userId: p?.userId })).toBe(
			3 + timerItems
		);
	});

	test("the play timer has its own trading card roll (#850)", async () => {
		// Fixed draws: the item roll, then the card roll, as [min, max) picks.
		const draws = (...values: number[]) => {
			const seen: [number, number][] = [];
			const roll = (min: number, max: number) => {
				seen.push([min, max]);
				return values.shift() ?? min;
			};
			return { roll, seen };
		};
		const item = draws(1);
		expect(timerRoll(false, item.roll)).toBe("item");
		expect(item.seen).toEqual([[1, 31]]);
		const card = draws(2, 1);
		expect(timerRoll(false, card.roll)).toBe("card");
		expect(card.seen).toEqual([
			[1, 31],
			[1, 16],
		]);
		const weekend = draws(2, 1);
		expect(timerRoll(true, weekend.roll)).toBe("card");
		expect(weekend.seen).toEqual([
			[1, 21],
			[1, 11],
		]);
		expect(timerRoll(false, draws(2, 2).roll)).toBeNull();
		// About one card per 5 hours of play on weekdays (3 rolls per hour).
		const { card: c, item: i } = TIMER_ODDS;
		const perRoll = (1 - 1 / i.weekday) / c.weekday;
		expect(1 / (perRoll * 3)).toBeGreaterThan(4);
		expect(1 / (perRoll * 3)).toBeLessThan(6);

		await StoreItemModel.insertMany([
			{ name: "Series 1: Scout", quality: "Common", type: "Trading Card" },
			{ name: "Pumpkin Bomb", quality: "Common", type: "Consumable" },
			{ name: "Common Hat", price: 500, quality: "Common", type: "Cosmetic" },
		]);
		const session = undefined as unknown as Parameters<
			typeof rollTradingCard
		>[0]["session"];
		const cards = await Promise.all(
			Array.from({ length: 5 }, () => rollTradingCard({ session }))
		);
		expect(cards.map((doc) => doc?.name)).toEqual(
			new Array(5).fill("Series 1: Scout")
		);
	});

	test("hourly caps (LOOT_CAP) and source validation (INVALID_SOURCE)", async () => {
		const sim = await simServer();
		await joined(sim, A);
		// A supply drop vial (#352) is valid and shares the hourly vial cap.
		const rows = Array.from({ length: 7 }, (_, i) =>
			loot(sim, A, {
				kind: "xpVial",
				source: i === 0 ? "supplyDrop" : "drop",
			})
		);
		const bad = loot(sim, A, { kind: "item", source: "death" });
		const { results } = await sim.flush();
		const statuses = rows.map((r) => results.get(sim.eventId(r.seq)));
		expect(statuses.slice(0, 6).every((r) => r?.status === "applied")).toBe(
			true
		);
		expect(statuses[6]).toMatchObject({ code: "LOOT_CAP", status: "rejected" });
		expect(results.get(sim.eventId(bad.seq))).toMatchObject({
			code: "INVALID_SOURCE",
			status: "rejected",
		});
	});

	test("community servers cannot emit value loot (FORBIDDEN_TYPE)", async () => {
		const sim = await simServer({ trust: "community" });
		await joined(sim, A);
		const row = loot(sim, A, { kind: "xpVial", source: "death" });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))).toMatchObject({
			code: "FORBIDDEN_TYPE",
			status: "rejected",
		});
	});
});

describe("supply faucets", () => {
	async function roll(sim: SimServer, tier?: number) {
		const res = await sim.request(
			"GET",
			`/supply/faucet${tier === undefined ? "" : `?tier=${tier}`}`
		);
		return {
			body: (await res.json()) as Record<string, unknown>,
			status: res.status,
		};
	}

	test("a ticket pays the team once each; special tiers pay the looter 2×", async () => {
		const sim = await simServer({
			devSteamIds: [A, B, C],
			trust: "dev",
		});
		await joined(sim, A, B, C);
		const { body, status } = await roll(sim, FAUCET_SPECIAL_TIER);
		expect(status).toBe(200);
		expect(body).toMatchObject({ special: true, tier: FAUCET_SPECIAL_TIER });
		const { xp } = FAUCET_TIERS[FAUCET_SPECIAL_TIER];
		const rollId = body.rollId as string;
		const looter = loot(sim, A, {
			kind: "faucet",
			role: "looter",
			rollId,
			source: "faucet",
		});
		const mate = loot(sim, B, {
			kind: "faucet",
			role: "team",
			rollId,
			source: "faucet",
		});
		const { responses } = await sim.flush({ concurrent: 3 });
		await sim.drain();
		const appliedL = resultOf(sim, responses, looter.seq).filter(
			(r) => r?.status === "applied"
		);
		const appliedM = resultOf(sim, responses, mate.seq).filter(
			(r) => r?.status === "applied"
		);
		expect(appliedL).toHaveLength(1);
		expect(appliedM).toHaveLength(1);
		expect(grantedOf(appliedL[0]).xp).toBe(2 * xp);
		expect(grantedOf(appliedM[0]).xp).toBe(xp);

		const again = loot(sim, B, {
			kind: "faucet",
			role: "team",
			rollId,
			source: "faucet",
		});
		const second = loot(sim, C, {
			kind: "faucet",
			role: "looter",
			rollId,
			source: "faucet",
		});
		const unknown = loot(sim, C, {
			kind: "faucet",
			rollId: "0123456789abcdef01234567",
			source: "faucet",
		});
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(again.seq))?.code).toBe("ALREADY_CLAIMED");
		expect(results.get(sim.eventId(second.seq))?.code).toBe("LOOTER_TAKEN");
		expect(results.get(sim.eventId(unknown.seq))?.code).toBe("UNKNOWN_ROLL");
		const doc = await GameSupplyRollModel.findById(rollId).lean();
		expect(doc?.claims.sort()).toEqual([A, B].sort());
	});

	test("expired tickets are refused; forced tiers only on dev; ≤ 6 rolls per hour", async () => {
		const sim = await simServer();
		await joined(sim, A);
		const first = await roll(sim, 7);
		expect(first.status).toBe(200);
		expect(first.body.tier).not.toBeUndefined();
		// Without the TTL index: MongoDB could delete the expired ticket before the
		// claim, which then answers UNKNOWN_ROLL.
		await GameSupplyRollModel.collection.dropIndexes();
		await GameSupplyRollModel.updateOne(
			{ _id: first.body.rollId },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		const row = loot(sim, A, {
			kind: "faucet",
			rollId: first.body.rollId,
			source: "faucet",
		});
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(row.seq))?.code).toBe("ROLL_EXPIRED");
		for (let i = 1; i < 6; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: rate limit is sequential
			expect((await roll(sim)).status).toBe(200);
		}
		expect((await roll(sim)).status).toBe(429);
		const community = await simServer({ trust: "community" });
		expect((await roll(community)).status).toBe(403);
	});
});

/* ------------------------------ sections ------------------------------ */

describe("sections", () => {
	test("wallet + stats parse, are deterministic (ETag/304) and private wallet needs presence", async () => {
		const sim = await simServer();
		await joined(sim, A);
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { credits: 12_345, gems: 7, "stats.kills": 4 } }
		);
		const first = await sim.snapshot(A, { sections: ["wallet", "stats"] });
		expect(first.status).toBe(200);
		const sections = first.body?.sections as {
			stats: Record<string, number>;
			wallet: Record<string, number>;
		};
		expect(sections.wallet).toEqual({
			credits: 12_345,
			gems: 7,
			luckycoins: 0,
		});
		expect(sections.stats.kills).toBe(4);
		const second = await sim.snapshot(A, { sections: ["wallet", "stats"] });
		expect(second.etag).toBe(first.etag);
		const cached = await sim.snapshot(A, {
			etag: first.etag ?? "",
			sections: ["wallet", "stats"],
		});
		expect(cached.status).toBe(304);

		const other = await simServer();
		const remote = await other.snapshot(A, { sections: ["wallet", "stats"] });
		const remoteSections = remote.body?.sections as Record<string, unknown>;
		expect(remoteSections.stats).toBeDefined();
		// Private sections are NOT_PRESENT stubs for players not present on the calling server.
		expect(remoteSections.wallet).toEqual({ error: "NOT_PRESENT" });
		expect(remote.etag).toBeNull();
	});

	test("bootstrap carries the boosts server section", async () => {
		const sim = await simServer();
		const res = await sim.request("GET", "/bootstrap");
		const body = (await res.json()) as {
			flat: Record<string, string>;
			sections: Record<string, unknown>;
		};
		expect(body.sections.boosts).toMatchObject({
			rates: { gemSeconds: 180, luckySeconds: 60 },
		});
		expect(body.flat["boosts.rates.timeXpBase"]).toBe("85");
	});
});

/* ------------------------------ read endpoints ------------------------------ */

describe("read endpoints", () => {
	test("boosts, summary, net worth (presence required), oddities", async () => {
		const sim = await simServer();
		await joined(sim, A);
		const item = await StoreItemModel.create({
			name: "Hat",
			price: 2500,
			quality: "Rare",
		});
		const p = await profileOf(A);
		await ProfileModel.updateOne({ steamId: A }, { $set: { credits: 1000 } });
		await InventoryItemModel.create({
			itemId: item._id,
			quantity: 2,
			steamId: A,
			userId: p?.userId,
		});

		const boosts = await sim.request("GET", "/economy/boosts");
		expect(boosts.status).toBe(200);
		expect(
			((await boosts.json()) as { xpReasons: unknown[] }).xpReasons.length
		).toBeGreaterThan(5);

		const nw = await sim.request("GET", `/players/${A}/networth`);
		expect(await nw.json()).toMatchObject({
			creditsCents: 1000,
			itemsCents: 5000,
			totalCents: 6000,
		});
		expect((await sim.request("GET", `/players/${B}/networth`)).status).toBe(
			403
		);

		const summary = await sim.request("GET", "/economy/summary");
		expect(await summary.json()).toMatchObject({
			currencyCents: 1000,
			itemsCents: 5000,
		});

		await GameOdditySpawnModel.insertMany([
			{
				legacyId: 1,
				map: "ctf_2fort",
				model: "models/a.mdl",
				x: 1,
				y: 2,
				z: 3,
			},
			{
				legacyId: 2,
				map: "pl_upward",
				model: "models/b.mdl",
				x: 4,
				y: 5,
				z: 6,
			},
		]);
		const odd = await sim.request("GET", "/supply/oddities?map=ctf_2fort_v2");
		expect(await odd.json()).toEqual({
			items: [{ model: "models/a.mdl", x: 1, y: 2, z: 3 }],
			map: "ctf_2fort_v2",
		});
		expect(
			(await sim.request("GET", "/supply/oddities?map=bad%20map")).status
		).toBe(400);
	});
});
