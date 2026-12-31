// Play keys that name their legend (#1791): `legend:do:<legendId>:<code>
// [:<class>:<defindex>:<team>]` hits that legend while it is awake (damage,
// ledger rows and order ticks), else the rotation's target as a key without
// an id does. `GET /legends` says so with `playById: true`, which is what makes
// the plugin name the legend.
//
// Run: bun test src/services/game/presentation-gamemodes/legends-play-id.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	legendOrderCodes,
	legendOrderDay,
	rotationTurnAt,
} from "@hype/contracts/legends-hunt";
import {
	LegendBossModel,
	LegendDamageModel,
	LegendDeltaModel,
	LegendHuntModel,
	LegendLedgerModel,
	LegendOrderTickModel,
	type mongoose,
} from "@hype/db";
import { LegendsGameResponseSchema } from "@hype/game-contract";

import type { App } from "../../../app";
import { requestLegendFold } from "../../legends/fold";
import { gameLegends } from "../../legends/game-read";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

setDefaultTimeout(30_000);

const A = "76561198000008711";
const DAY = 86_400_000;
const UNKNOWN = "65f1c0ffee0000000000abcd";
type Id = mongoose.Types.ObjectId;

let app: App;
let sim: SimServer;
let launchAt: Date;

beforeAll(async () => {
	app = await setupGameTests([
		"LegendBoss",
		"LegendDamage",
		"LegendDelta",
		"LegendHunt",
		"LegendLedger",
		"LegendOrderTick",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sim = await createSimServer(app);
});

/**
 * A live hunt: slot 1 is beaten, the target of the rotation's turn is an
 * engineer, and another legend that stands is a soldier.
 */
async function seedHunt(): Promise<{ beaten: Id; front: Id; second: Id }> {
	const now = Date.now();
	const beatenAt = new Date(now - 60_000);
	const target = rotationTurnAt(new Date(now), [{ beatenAt, slot: 1 }]).slot;
	// Mid-day: an event stamped a second ago is on the same order day.
	launchAt = new Date(now - 1.5 * DAY);
	const hunt = await LegendHuntModel.create({
		endsAt: new Date(now + 20 * DAY),
		launchAt,
		season: 1,
	});
	const boss = (slot: number, className: string, fellAt: Date | null) => ({
		beatenAt: fellAt,
		className,
		hunt: hunt._id,
		maxHealth: 1_000_000,
		name: `Legend ${slot}`,
		robotHealth: 40_000,
		season: 1,
		slot,
		steamId: `7656119800000020${slot}`,
		team: "blu",
		wakesAt: new Date(now - DAY),
	});
	const [front, second, beaten] = await LegendBossModel.insertMany([
		boss(target, "engineer", null),
		boss(target === 7 ? 2 : target + 1, "soldier", null),
		boss(1, "pyro", beatenAt),
	]);
	if (!(front && second && beaten)) {
		throw new Error("no bosses");
	}
	return { beaten: beaten._id, front: front._id, second: second._id };
}

async function join() {
	sim.connect(A, undefined, sim.now() - 15);
	await sim.drain();
}

async function play(counters: Record<string, number>) {
	for (const [key, delta] of Object.entries(counters)) {
		sim.counter(A, key, delta);
	}
	sim.flushCounters(A);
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

describe("legend:do:<legendId>:<code>", () => {
	test("an awake legend's id takes the play, its ledger rows and its order ticks", async () => {
		const { front, second } = await seedHunt();
		await join();
		const id = String(second);
		const day = legendOrderDay(launchAt, new Date());
		const orders = legendOrderCodes(id, day).filter((c) => c !== "robot");
		await play({
			[`legend:do:${id}:destroy_tank:heavy:15:red`]: 1,
			...Object.fromEntries(orders.map((c) => [`legend:do:${id}:${c}`, 2])),
		});
		const hit = await damageOn(second);
		expect(hit.player).toBeGreaterThan(0);
		expect(hit.pool).toBe(hit.player);
		expect(await damageOn(front)).toEqual({ player: 0, pool: 0 });

		const rows = await LegendLedgerModel.find({ bossId: second }).lean();
		const tank = rows.find((r) => r.className === "heavy");
		expect(tank?.code).toBe("destroy_tank");
		expect(tank?.weapon).toBe("15");
		expect(tank?.team).toBe("red");
		expect(rows.reduce((sum, r) => sum + r.amount, 0)).toBe(hit.player);
		expect(await LegendLedgerModel.countDocuments({ bossId: front })).toBe(0);

		const ticks = await LegendOrderTickModel.find({ bossId: second }).lean();
		expect(ticks.map((t) => t.code).sort()).toEqual([...orders].sort());
		expect(await LegendOrderTickModel.countDocuments({ bossId: front })).toBe(
			0
		);
	});

	test("a beaten or unknown id falls back to the target", async () => {
		const { beaten, front } = await seedHunt();
		await join();
		await play({
			[`legend:do:${String(beaten)}:destroy_tank`]: 1,
			[`legend:do:${UNKNOWN}:destroy_tank:scout:13:blu`]: 1,
		});
		// Two tanks on the engineer through armour, as two id-less keys.
		expect(await damageOn(front)).toEqual({ player: 800, pool: 800 });
		expect(await damageOn(beaten)).toEqual({ player: 0, pool: 0 });
		const rows = await LegendLedgerModel.find({ bossId: front }).lean();
		expect(rows.some((r) => r.className === "scout" && r.team === "blu")).toBe(
			true
		);
	});

	test("keys without an id still hit the target; one part too many is ignored", async () => {
		const { front, second } = await seedHunt();
		await join();
		await play({
			"legend:do:destroy_tank:scout:13:blu": 1,
			"legend:do:destroy_tank:scout:13:blu:extra": 1,
		});
		expect(await damageOn(front)).toEqual({ player: 400, pool: 400 });
		expect(await damageOn(second)).toEqual({ player: 0, pool: 0 });
	});

	test("a roster loaded for a later season takes no play before its launch (#6305)", async () => {
		const { front } = await seedHunt();
		const now = Date.now();
		const next = await LegendHuntModel.create({
			endsAt: new Date(now + 50 * DAY),
			launchAt: new Date(now + 21 * DAY),
			season: 2,
		});
		const later = await LegendBossModel.insertMany(
			[1, 2, 3, 4, 5, 6, 7].map((slot) => ({
				className: "soldier",
				hunt: next._id,
				maxHealth: 1_000_000,
				name: `Next ${slot}`,
				robotHealth: 40_000,
				season: 2,
				slot,
				steamId: `7656119800000030${slot}`,
				team: "red",
				wakesAt: new Date(now + 21 * DAY),
			}))
		);
		await join();
		await play({
			"legend:do:destroy_tank": 1,
			[`legend:do:${String(later[0]?._id)}:destroy_tank`]: 1,
		});
		expect(await damageOn(front)).toEqual({ player: 800, pool: 800 });
		const { legends } = await gameLegends();
		expect(legends.map((l) => l.id)).toContain(String(front));
	});
});

describe("GET /legends", () => {
	test("says that plays may name their legend, with the ids that count", async () => {
		const { beaten, front, second } = await seedHunt();
		const res = LegendsGameResponseSchema.parse(await gameLegends());
		expect(res.playById).toBe(true);
		expect(res.legends.map((l) => l.id).sort()).toEqual(
			[String(front), String(second)].sort()
		);
		expect(res.legends.some((l) => l.id === String(beaten))).toBe(false);
	});

	test("still says so once the hunt is over", async () => {
		await seedHunt();
		await LegendHuntModel.updateMany({}, { $set: { endsAt: new Date() } });
		const res = await gameLegends(new Date(Date.now() + 1000));
		expect(res.playById).toBe(true);
		expect(res.legends).toEqual([]);
	});
});
