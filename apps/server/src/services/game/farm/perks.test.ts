// Farm perks of the Idle server (#1754) through the real game API (SimServer):
// a purchase sent many times is paid once, time runs down while it is used and
// never below 0, Titan+ is free, targets earn farm time up to the day's cap,
// kills of our own target are counted and pay nothing (#1950), and none of it
// works on another server.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	FarmPerkTimeModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import {
	type EventResult,
	FARM_ALL_PERKS,
	FARM_PERK_RULES,
	type FarmPerkState,
	type FarmPerksBuyResult,
	type FarmTargetTopResponse,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { targetReward } from "./perks-rules";

const A = "76561198000004321";
const B = "76561198000004322";
const GEMS = 50_000;

let app: App;
setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests(["FarmPerkTime"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/** A player with gems who has been on the server for nine minutes. */
async function joined(
	tags: string[] = ["idle"],
	profile: Record<string, unknown> = {}
): Promise<SimServer> {
	const sim = await createSimServer(app, { tags });
	sim.connect(A, "Name 21", sim.now() - 560);
	await sim.heartbeat();
	await sim.drain();
	await ProfileModel.updateOne(
		{ steamId: A },
		{ $set: { gems: GEMS, ...profile } }
	);
	return sim;
}

async function run(
	sim: SimServer,
	type: string,
	payload: Record<string, unknown>
): Promise<EventResult> {
	const row = sim.emit(type, A, payload, { immediate: true });
	const res = await sim.flush();
	const r = res.results.get(sim.eventId(row.seq));
	if (!r) {
		throw new Error(`no result for ${type}`);
	}
	return r;
}

const buy = (sim: SimServer, perk: string, minutes: number) =>
	run(sim, "farm.perks.buy", { minutes, perk });

async function read(sim: SimServer): Promise<FarmPerkState> {
	const res = await sim.request("GET", `/players/${A}/farm/perks`);
	expect(res.status).toBe(200);
	return (await res.json()) as FarmPerkState;
}

const left = (state: FarmPerkState, id: string) =>
	state.pools.find((pool) => pool.id === id)?.seconds;

/** Nine minutes of counters; returns the notices that came back. */
async function spend(sim: SimServer, values: Record<string, number>) {
	for (const [key, delta] of Object.entries(values)) {
		sim.counter(A, key, delta);
	}
	const now = sim.now();
	sim.flushCounters(A, { from: now - 540, to: now });
	const { responses } = await sim.flush();
	return responses.flatMap((r) => r.body?.notices ?? []);
}

const gems = async () =>
	(await ProfileModel.findOne({ steamId: A }).lean())?.gems;

describe("buying farm perks", () => {
	test("a purchase sent many times is paid once and survives a rejoin", async () => {
		const sim = await joined();
		const payload = { minutes: 10, perk: "fire_rate" };
		const row = sim.emit("farm.perks.buy", A, payload, { immediate: true });
		await sim.flush({ concurrent: 4, dropResponse: true });
		await sim.flush({ dropResponse: true });
		const res = await sim.flush({ duplicate: true });
		const answer = res.results.get(sim.eventId(row.seq));
		if (!answer) {
			throw new Error("the purchase has no answer");
		}
		expect(["applied", "duplicate"]).toContain(answer.status);
		const { costGems, state } = answer.result as FarmPerksBuyResult;
		expect(costGems).toBe(1000);
		expect(left(state, "fire_rate")).toBe(600);
		expect(state).toMatchObject({ gems: GEMS - 1000, mask: 1, plus: false });

		expect(await gems()).toBe(GEMS - 1000);
		expect(
			await LedgerEntryModel.countDocuments({ reason: "farm.perks" })
		).toBe(1);
		// What a rejoin, a map change or a restart reads.
		expect(await read(sim)).toEqual(state);
	});

	test("all perks cost twice as much and are all switched on", async () => {
		const sim = await joined();
		const { result } = await buy(sim, "all", 60);
		const { costGems, state } = result as FarmPerksBuyResult;
		expect(costGems).toBe(12_000);
		expect(left(state, "all")).toBe(3600);
		expect(state.mask).toBe(FARM_ALL_PERKS);
		// A second purchase adds to the first.
		await buy(sim, "all", 10);
		expect(left(await read(sim), "all")).toBe(4200);
	});

	test("refusals take nothing: too few gems, Titan+, another server", async () => {
		const poor = await joined(["idle"], { gems: 999 });
		expect(await buy(poor, "god", 10)).toMatchObject({
			code: "INSUFFICIENT_FUNDS",
			status: "rejected",
		});
		expect(await gems()).toBe(999);
		expect(left(await read(poor), "god")).toBe(0);

		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { gems: GEMS, plusUntil: new Date(Date.now() + 86_400_000) } }
		);
		expect(await buy(poor, "god", 10)).toMatchObject({ code: "PLUS_INCLUDED" });
		expect((await read(poor)).plus).toBe(true);

		await clearGameDb();
		const other = await joined([]);
		expect(await buy(other, "god", 10)).toMatchObject({
			code: "NOT_IDLE_SERVER",
		});
		expect(await gems()).toBe(GEMS);
	});
});

describe("choices", () => {
	test("the perks switched on and the speed are kept", async () => {
		const sim = await joined();
		sim.emit("farm.perks.set", A, { mask: 5, rate: 10 });
		await sim.drain();
		expect(await read(sim)).toMatchObject({ mask: 5, rate: 10 });
		expect(
			await run(sim, "farm.perks.set", { mask: 64, rate: 10 })
		).toMatchObject({ status: "rejected" });
	});
});

describe("time used", () => {
	test("comes off the perk, never below 0", async () => {
		const sim = await joined();
		await buy(sim, "crit", 5);
		await buy(sim, "speed", 1);
		await spend(sim, { "farmtime:crit": 100, "farmtime:speed": 90 });
		const state = await read(sim);
		expect(left(state, "crit")).toBe(200);
		expect(left(state, "speed")).toBe(0);
	});

	test("does not run down with Titan+", async () => {
		const sim = await joined();
		await buy(sim, "crit", 5);
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { plusUntil: new Date(Date.now() + 86_400_000) } }
		);
		await spend(sim, { "farmtime:crit": 100 });
		expect(left(await read(sim), "crit")).toBe(300);
	});

	test("counts on the Idle server only", async () => {
		const sim = await joined([]);
		await spend(sim, { "farmtime:crit": 100, "farmtime:target": 500 });
		expect(await FarmPerkTimeModel.countDocuments()).toBe(0);
	});
});

describe("farm time for targets", () => {
	const { earnPerDay, targetSeconds } = FARM_PERK_RULES;

	test("ten minutes as a target give one minute of every perk", async () => {
		const sim = await joined();
		await run(sim, "farm.perks.set", { mask: 0, rate: 5 });
		await FarmPerkTimeModel.updateOne(
			{ steamId: A },
			{ $set: { targetSeconds: 205 } }
		);
		const notices = await spend(sim, { "farmtime:target": 400 });
		const found = notices.filter((n) => n.kind === "farm.perkTime");
		expect(found).toHaveLength(1);
		const state = await read(sim);
		expect(left(state, "all")).toBe(60);
		expect(state).toMatchObject({ earnedToday: 60, targetSeconds: 5 });
	});

	test("a boosted server pays more, up to the same hour a day (#6311)", () => {
		const row = { earnDay: "", earnedSeconds: 0, targetSeconds: 0 };
		const day = "2026-12-31";
		expect(targetReward(row, targetSeconds, day, 2)).toEqual({
			earnDay: day,
			earnedSeconds: 120,
			paid: 120,
			targetSeconds: 0,
		});
		const nearly = { ...row, earnDay: day, earnedSeconds: earnPerDay - 60 };
		expect(targetReward(nearly, targetSeconds, day, 2).paid).toBe(60);
	});

	test("at most an hour a day, and the next day starts again", () => {
		const full = {
			earnDay: "2026-12-23",
			earnedSeconds: earnPerDay - 60,
			targetSeconds: 0,
		};
		const twice = targetReward(full, 2 * targetSeconds, "2026-12-23");
		expect(twice).toEqual({
			earnDay: "2026-12-23",
			earnedSeconds: earnPerDay,
			paid: 60,
			targetSeconds: 0,
		});
		expect(targetReward(twice, targetSeconds, "2026-12-23").paid).toBe(0);
		expect(targetReward(twice, targetSeconds + 7, "2026-12-24")).toEqual({
			earnDay: "2026-12-24",
			earnedSeconds: 60,
			paid: 60,
			targetSeconds: 7,
		});
	});
});

describe("kills of our own target", () => {
	const top = async (sim: SimServer) => {
		const res = await sim.request("GET", "/farm/targets/top");
		expect(res.status).toBe(200);
		return ((await res.json()) as FarmTargetTopResponse).items;
	};

	test("are added up, kept for the next visit, and pay nothing", async () => {
		const sim = await joined();
		expect((await read(sim)).targetKills).toBe(0);
		const entries = await LedgerEntryModel.countDocuments();
		await spend(sim, { "farmkill:target": 12 });
		await spend(sim, { "farmkill:target": 5, "farmkill:other": 9 });
		// What a rejoin, a map change or a restart reads.
		expect((await read(sim)).targetKills).toBe(17);
		expect(await gems()).toBe(GEMS);
		expect(await LedgerEntryModel.countDocuments()).toBe(entries);
	});

	test("leave the farm time alone", async () => {
		const sim = await joined();
		await buy(sim, "crit", 5);
		await spend(sim, { "farmkill:target": 3, "farmtime:crit": 100 });
		const state = await read(sim);
		expect(state.targetKills).toBe(3);
		expect(left(state, "crit")).toBe(200);
	});

	test("count on the Idle server only", async () => {
		const sim = await joined([]);
		await spend(sim, { "farmkill:target": 12 });
		expect(await FarmPerkTimeModel.countDocuments()).toBe(0);
		expect(await top(sim)).toEqual([]);
	});

	test("the top 10 starts with the most kills and leaves out zero", async () => {
		const sim = await joined();
		await spend(sim, { "farmkill:target": 12 });
		await FarmPerkTimeModel.create([
			{ steamId: B, targetKills: 40, userId: new mongoose.Types.ObjectId() },
			{
				steamId: "76561198000004323",
				targetKills: 0,
				userId: new mongoose.Types.ObjectId(),
			},
		]);
		expect(await top(sim)).toEqual([
			{ kills: 40, name: "Unknown player" },
			{ kills: 12, name: "Name 21" },
		]);
	});
});
