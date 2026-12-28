// The sabotage warning of GET /api/legends: only on an order that sabotages
// when it is missed, so not on a late one or one of the hunt's last day.
//
// Run: bun test src/services/legends/read-sabotage.test.ts
import {
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	LegendBossModel,
	LegendHuntModel,
	LegendOrderModel,
	mongoose,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { legendSabotageCode } from "./heal";
import { publicHunt } from "./read";

setDefaultTimeout(30_000);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The order day of the tests, and its start. */
const ORDER_DAY = 2;
const DAY_START = Date.UTC(2026, 11, 28);

beforeAll(async () => {
	await setupGameTests([
		"LegendBoss",
		"LegendDamage",
		"LegendDelta",
		"LegendHeal",
		"LegendHunt",
		"LegendOrder",
		"LegendOrderTick",
		"LegendVote",
		"Profile",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/** A legend that has a sabotage order on the day of the tests. */
function sabotaged(): { code: string; id: mongoose.Types.ObjectId } {
	for (;;) {
		const id = new mongoose.Types.ObjectId();
		const code = legendSabotageCode(id, 1, ORDER_DAY);
		if (code) {
			return { code, id };
		}
	}
}

/** The warning on the first legend, eight hours into the day. */
async function warning(order: { huntEnds: number; madeAt: number }) {
	const { code, id } = sabotaged();
	const hunt = await LegendHuntModel.create({
		endsAt: new Date(order.huntEnds),
		launchAt: new Date(DAY_START - ORDER_DAY * DAY),
		season: 1,
	});
	await LegendBossModel.insertMany(
		[1, 2, 3, 4, 5, 6, 7].map((slot) => ({
			_id: slot === 1 ? id : new mongoose.Types.ObjectId(),
			className: "medic",
			hunt: hunt._id,
			maxHealth: 1_000_000,
			name: `Legend ${slot}`,
			robotHealth: 20_000,
			season: 1,
			slot,
			steamId: `7656119800000010${slot}`,
			team: "blu",
			wakesAt: new Date(DAY_START - ORDER_DAY * DAY),
		}))
	);
	await LegendOrderModel.create({
		bossId: id,
		code,
		createdAt: new Date(order.madeAt),
		day: ORDER_DAY,
		endsAt: new Date(DAY_START + DAY),
		goal: 100,
	});
	const read = await publicHunt(new Date(DAY_START + 8 * HOUR));
	return read?.legends[0]?.fight?.sabotage;
}

const huntEnds = DAY_START + 5 * DAY;
const madeAt = DAY_START + HOUR;

test("an open sabotage order warns", async () => {
	expect((await warning({ huntEnds, madeAt }))?.endsAt).toBe(
		new Date(DAY_START + DAY).toISOString()
	);
});

test("an order that came late in its day does not", async () => {
	expect(await warning({ huntEnds, madeAt: DAY_START + 7 * HOUR })).toBeNull();
});

test("an order of the hunt's last day does not", async () => {
	expect(await warning({ huntEnds: DAY_START + DAY, madeAt })).toBeNull();
});
