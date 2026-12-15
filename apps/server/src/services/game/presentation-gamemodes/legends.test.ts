// Defeat the 7 Legends as a community boss fight: everything players do on
// any server (`legend:do:<code>` counters) and every finished contract hits
// the legend at the front, at the rate of the shared damage table
// (@hype/contracts/legends-damage), doubled on its weak point. The plugin's
// list of codes matches the table.
//
// Run: bun test src/services/game/presentation-gamemodes/legends.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { readFileSync } from "node:fs";
import { join as joinPath } from "node:path";
import {
	LEGEND_DAMAGE_RULES,
	LEGEND_WEAK_POINT_BASE,
} from "@hype/contracts/legends-hunt";
import {
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractTaskModel,
	FeatureFlagModel,
	GameContractMetaModel,
	LawModuleModel,
	LegendBossModel,
	LegendDamageModel,
	LegendDeltaModel,
	LegendHuntModel,
	type mongoose,
} from "@hype/db";

import type { App } from "../../../app";
import { clearFlagsCache } from "../../core/flags";
import { requestLegendFold } from "../../legends/fold";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { isLegendPlayCode } from "./legends";

setDefaultTimeout(30_000);

const A = "76561198000004321";
const DAY = 86_400_000;
const PLAY_CODES_RE = /g_sLegendPlayCodes\[\]\[\] =\s*\{([^}]*)\}/u;
const QUOTED_RE = /"([a-z_]+)"/gu;
type Id = mongoose.Types.ObjectId;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		"Contract",
		"ContractOffer",
		"ContractRun",
		"ContractTask",
		"GameContractMeta",
		"LawModule",
		"LegendBoss",
		"LegendDamage",
		"LegendDelta",
		"LegendHunt",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sim = await createSimServer(app);
});

async function setHunt(enabled: boolean) {
	await FeatureFlagModel.updateOne(
		{ key: "legendsHunt" },
		{ $set: { enabled } },
		{ upsert: true }
	);
	clearFlagsCache();
}

/** A live hunt: slot 1 (engineer) and slot 2 (soldier) awake, slot 3 asleep. */
async function seedHunt(): Promise<{ front: Id; second: Id }> {
	const now = Date.now();
	const hunt = await LegendHuntModel.create({
		endsAt: new Date(now + 20 * DAY),
		launchAt: new Date(now - DAY),
		season: 1,
	});
	const boss = (slot: number, className: string, wakesIn: number) => ({
		className,
		hunt: hunt._id,
		maxHealth: 1_000_000,
		name: `Legend ${slot}`,
		robotHealth: 40_000,
		season: 1,
		slot,
		steamId: `7656119800000010${slot}`,
		team: "blu",
		wakesAt: new Date(now + wakesIn),
	});
	const [front, second] = await LegendBossModel.insertMany([
		boss(1, "engineer", -DAY),
		boss(2, "soldier", -DAY / 2),
		boss(3, "spy", DAY),
	]);
	if (!(front && second)) {
		throw new Error("no bosses");
	}
	return { front: front._id, second: second._id };
}

async function join(steamId: string) {
	sim.connect(steamId, undefined, sim.now() - 15);
	await sim.drain();
}

/** The player's damage and the pool's (after the fold of pending rows). */
async function damageOn(bossId: Id): Promise<{ player: number; pool: number }> {
	await requestLegendFold(String(bossId));
	const row = await LegendDamageModel.findOne({ bossId, steamId: A }).lean();
	const boss = await LegendBossModel.findById(bossId, { damage: 1 }).lean();
	expect(await LegendDeltaModel.countDocuments({ bossId })).toBe(0);
	return { player: row?.damage ?? 0, pool: boss?.damage ?? 0 };
}

async function play(counters: Record<string, number>) {
	for (const [key, delta] of Object.entries(counters)) {
		sim.counter(A, key, delta);
	}
	sim.flushCounters(A);
	await sim.drain();
}

describe("legend:do:<code>", () => {
	test("play hits the front legend at the table rate, weak point doubled", async () => {
		await setHunt(true);
		const { front, second } = await seedHunt();
		await join(A);
		await play({
			"legend:do:boss_damage": 500,
			"legend:do:capture_point": 1,
			"legend:do:destroy_building": 2,
			"legend:do:heal": 45,
			"legend:do:ignite": 3,
			"legend:do:kill": 4,
			"legend:do:taunt_kill": 9,
		});
		// kill 4×25 + capture 200 + 2 buildings ×50 ×2 (the engineer's weak
		// point) + heal 45/20 → 2; boss_damage, a weak point of another class
		// (ignite) and unknown codes deal nothing.
		const expected = 100 + 200 + 200 + 2;
		expect(await damageOn(front)).toEqual({
			player: expected,
			pool: expected,
		});
		expect(await damageOn(second)).toEqual({ player: 0, pool: 0 });
	});

	test("the next legend takes the hits once the front one is beaten", async () => {
		await setHunt(true);
		const { front, second } = await seedHunt();
		await LegendBossModel.updateOne(
			{ _id: front },
			{ $set: { beatenAt: new Date() } }
		);
		await join(A);
		await play({ "legend:do:destroy_tank": 1 });
		expect(await damageOn(second)).toEqual({ player: 500, pool: 500 });
	});

	test("nothing counts while the hunt is off", async () => {
		await setHunt(false);
		const { front } = await seedHunt();
		await join(A);
		await play({ "legend:do:kill": 10 });
		expect(await damageOn(front)).toEqual({ player: 0, pool: 0 });
	});
});

describe("finish_contract", () => {
	test("a finished contract hits the front legend for 1000", async () => {
		await setHunt(true);
		const { front } = await seedHunt();
		await join(A);
		const [kill] = await LawModuleModel.insertMany([{ code: "kill" }]);
		const contract = await ContractModel.create({ enabled: true, name: "Run" });
		await GameContractMetaModel.create({
			category: "job",
			contractId: contract._id,
			level: 3,
			tier: null,
			timeLimitSeconds: 3600,
		});
		await ContractTaskModel.create({
			contractId: contract._id,
			description: "Kills",
			goal: 5,
			lawModuleId: kill?._id,
		});
		const offer = await ContractOfferModel.create({
			contractId: contract._id,
			expiresAt: new Date(Date.now() + DAY),
			slot: 0,
			stockedAt: new Date(),
		});
		sim.emit(
			"contracts.accept",
			A,
			{ offerId: String(offer._id) },
			{ immediate: true }
		);
		await sim.flush();
		const run = await ContractRunModel.findOne({ status: "active" }).lean();
		const task = await ContractTaskModel.findOne({ runId: run?._id }).lean();
		expect(task).not.toBeNull();
		await play({ [`contract:${run?._id}:${task?._id}`]: 5 });
		expect((await ContractRunModel.findById(run?._id).lean())?.status).toBe(
			"complete"
		);
		expect(await damageOn(front)).toEqual({ player: 1000, pool: 1000 });
	});
});

describe("plugin codes", () => {
	test("titan-legends reports exactly the codes the API counts", () => {
		const source = readFileSync(
			joinPath(
				import.meta.dir,
				"../../../../../../game/tf/addons/sourcemod/scripting/titan-legends/pure.sp"
			),
			"utf8"
		);
		const list = PLAY_CODES_RE.exec(source)?.[1] ?? "";
		const plugin = [...list.matchAll(QUOTED_RE)].map((m) => m[1]).sort();
		const api = [
			...LEGEND_DAMAGE_RULES.map((r) => r.code),
			...Object.keys(LEGEND_WEAK_POINT_BASE),
		]
			.filter(isLegendPlayCode)
			.sort();
		expect(plugin).toEqual([...new Set(api)]);
	});
});
