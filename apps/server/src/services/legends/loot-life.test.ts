// Which legend's robot may drop loot (#6306): one that is awake as everywhere
// else (`legendAwakeFrom`, all of them since 19 Dec 2026), in a hunt that has
// launched and is not over.
//
// Run: bun test src/services/legends/loot-life.test.ts
import {
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { LegendBossModel, LegendHuntModel } from "@hype/db";

import type { App } from "../../app";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { createSimServer } from "../game/testing/sim";

setDefaultTimeout(30_000);

const A = "76561198000006306";
const DAY = 86_400_000;

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["LegendBoss", "LegendHunt", "LegendLoot"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/**
 * Why a player with one damage on the robot gets nothing. FLOOR means that the
 * robot could drop loot; this player only did too little.
 */
async function skippedFor(times: {
	launchAt: number;
	wakesAt: number;
}): Promise<unknown> {
	const hunt = await LegendHuntModel.create({
		endsAt: new Date(Date.now() + 20 * DAY),
		launchAt: new Date(times.launchAt),
		season: 1,
	});
	const boss = await LegendBossModel.create({
		className: "medic",
		hunt: hunt._id,
		maxHealth: 1_000_000,
		name: "Legend 7",
		robotHealth: 20_000,
		season: 1,
		slot: 7,
		steamId: "76561198000000107",
		team: "blu",
		wakesAt: new Date(times.wakesAt),
	});
	const sim = await createSimServer(app);
	sim.connect(A, undefined, sim.now() - 15);
	await sim.drain();
	const row = sim.emit(
		"legend.loot",
		null,
		{
			hitters: [{ damage: 1, steamId: A }],
			legendId: String(boss._id),
			life: "1:1",
		},
		{ immediate: true }
	);
	const { results } = await sim.flush();
	const result = results.get(sim.eventId(row.seq))?.result;
	return (result as { skipped?: unknown } | undefined)?.skipped;
}

test("a legend whose roster wake is ahead still drops loot", async () => {
	const now = Date.now();
	const skipped = await skippedFor({
		launchAt: now - DAY,
		wakesAt: now + 5 * DAY,
	});
	expect(skipped).toEqual([{ reason: "FLOOR", steamId: A }]);
});

test("a legend of a hunt that has not launched drops none", async () => {
	const now = Date.now();
	const skipped = await skippedFor({
		launchAt: now + DAY,
		wakesAt: now - DAY,
	});
	expect(skipped).toEqual([{ reason: "INACTIVE", steamId: A }]);
});
