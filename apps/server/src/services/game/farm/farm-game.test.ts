// Farm domain suite: the `!farm` menu's read and events through the real game
// API (SimServer): plant, water, harvest with duplicated, concurrent and
// lost-response delivery paying once, refusals, the private-read rule and the
// found-seed playtime listener.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { farmCrop } from "@hype/contracts/farm-catalog";
import {
	FarmPlotModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import type {
	EventResult,
	FarmGameState,
	FarmHarvestResult,
	FarmWaterResult,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";

const A = "76561198000004321";
const B = "76561198000000001";

let app: App;
setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests(["FarmPlot", "FarmHarvest", "FarmWeek"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function joined(players: readonly string[] = [A]): Promise<SimServer> {
	const sim = await createSimServer(app);
	for (const p of players) {
		sim.connect(p, `Name ${p.slice(-2)}`, sim.now() - 15);
	}
	await sim.heartbeat();
	await sim.drain();
	return sim;
}

async function run(
	sim: SimServer,
	type: string,
	steamId: string,
	payload: Record<string, unknown>,
	flush: Parameters<SimServer["flush"]>[0] = {}
): Promise<EventResult> {
	const row = sim.emit(type, steamId, payload, { immediate: true });
	const res = await sim.flush(flush);
	const r = res.results.get(sim.eventId(row.seq));
	if (!r) {
		throw new Error(`no result for ${type}`);
	}
	return r;
}

const ok = <T>(r: EventResult): T => {
	if (r.status !== "applied" && r.status !== "duplicate") {
		throw new Error(`${r.status} ${r.code ?? ""} ${r.message ?? ""}`);
	}
	return r.result as T;
};

const ripen = (steamId: string, cropId: "corn" | "squash") =>
	FarmPlotModel.updateOne(
		{ steamId },
		{ $set: { "crop.water": farmCrop(cropId).water } }
	);

describe("GET /players/:id/farm", () => {
	test("reads the farm of a present player; others are refused", async () => {
		const sim = await joined();
		const res = await sim.request("GET", `/players/${A}/farm`);
		expect(res.status).toBe(200);
		const state = (await res.json()) as FarmGameState;
		expect(state).toMatchObject({ dripCap: 50, drips: 50, hasCrop: false });
		expect(state.seeds.map((s) => s.id)).toEqual([
			"squash",
			"cabbage",
			"peppers",
			"corn",
			"wheat",
			"pumpkin",
		]);
		expect(state.seeds[0]?.count).toBe(1);
		await ProfileModel.create({
			steamId: B,
			userId: new mongoose.Types.ObjectId(),
		});
		const absent = await sim.request("GET", `/players/${B}/farm`);
		expect(absent.status).toBe(403);
	});
});

describe("farm events", () => {
	test("plant, water to Harvest, harvest pays once under replays", async () => {
		const sim = await joined();
		const planted = ok<{ state: FarmGameState }>(
			await run(sim, "farm.plant", A, { cropId: "squash" })
		);
		expect(planted.state).toMatchObject({
			cropId: "squash",
			cropName: "Sentry Squash",
			stage: 0,
			stageName: "Seedling",
		});
		const one = ok<FarmWaterResult>(
			await run(sim, "farm.water", A, { mode: "one" })
		);
		expect(one.poured).toBe(1);
		const ten = ok<FarmWaterResult>(
			await run(sim, "farm.water", A, { mode: "ten" })
		);
		expect(ten.state.water).toBe(11);
		const all = ok<FarmWaterResult>(
			await run(sim, "farm.water", A, { mode: "all" })
		);
		expect(all.poured).toBe(39);
		expect(all.state.stageName).toBe("Fruit");
		const empty = await run(sim, "farm.water", A, { mode: "one" });
		expect(empty).toMatchObject({ code: "NO_DRIPS", status: "rejected" });
		const early = await run(sim, "farm.harvest", A, {});
		expect(early).toMatchObject({ code: "NOT_RIPE", status: "rejected" });

		await ripen(A, "squash");
		const row = sim.emit("farm.harvest", A, {}, { immediate: true });
		// Every delivery but the last loses its response, so the row stays
		// queued and the final duplicate pair reports the stored answer.
		await sim.flush({ concurrent: 4, dropResponse: true });
		await sim.flush({ dropResponse: true });
		const res = await sim.flush({ duplicate: true });
		const harvest = ok<FarmHarvestResult>(
			res.results.get(sim.eventId(row.seq)) as EventResult
		);
		expect(harvest.creditsCents).toBe(farmCrop("squash").creditsCents);
		expect(harvest.state.hasCrop).toBe(false);
		expect(
			await LedgerEntryModel.countDocuments({ reason: "farm.harvest" })
		).toBe(1);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		expect(profile?.credits).toBe(farmCrop("squash").creditsCents);
		expect(profile?.score).toBe(farmCrop("squash").xp);
		// A second harvest event (new id) finds nothing to collect.
		const again = await run(sim, "farm.harvest", A, {});
		expect(again).toMatchObject({ code: "NO_CROP", status: "rejected" });
	});

	test("refusals: unknown crop, no seed, field in use", async () => {
		const sim = await joined();
		expect(await run(sim, "farm.plant", A, { cropId: "carrot" })).toMatchObject(
			{
				code: "UNKNOWN_CROP",
				status: "rejected",
			}
		);
		expect(
			await run(sim, "farm.plant", A, { cropId: "pumpkin" })
		).toMatchObject({
			code: "NO_SEED",
			status: "rejected",
		});
		ok(await run(sim, "farm.plant", A, { cropId: "squash" }));
		await FarmPlotModel.updateOne(
			{ steamId: A },
			{ $set: { "seeds.corn": 1 } }
		);
		expect(await run(sim, "farm.plant", A, { cropId: "corn" })).toMatchObject({
			code: "FIELD_IN_USE",
			status: "rejected",
		});
	});
});

describe("found seeds from play time", () => {
	test("active play seconds reach the farm through the playtime counter", async () => {
		const sim = await joined();
		ok(await run(sim, "farm.plant", A, { cropId: "squash" }));
		await FarmPlotModel.updateOne(
			{ steamId: A },
			{ $set: { playSeconds: 1795 } }
		);
		sim.counter(A, "playtime:red", 10);
		sim.counter(A, "playtime:afk", 2);
		sim.flushCounters(A);
		const flush = await sim.flush();
		const plot = await FarmPlotModel.findOne({ steamId: A }).lean();
		// 8 active seconds: one roll used (found or not), 3 seconds left.
		expect(plot?.playSeconds).toBe(3);
		const notices = flush.responses.flatMap((r) => r.body?.notices ?? []);
		const found = notices.filter((n) => n.kind === "farm.seedFound");
		expect(found).toHaveLength(plot?.findCount ?? 0);
	});
});
