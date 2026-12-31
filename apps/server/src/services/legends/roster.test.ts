// A roster loaded ahead of its season (#6305) waits for its launch: until then
// the hunt before it keeps its orders, its votes and the page.
//
// Run: bun test src/services/legends/roster.test.ts
import {
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	LEGEND_COUNT,
	legendsRosterInputSchema,
} from "@hype/contracts/legends-hunt";
import {
	LegendBossModel,
	LegendHuntModel,
	LegendOrderModel,
	LegendVoteModel,
	mongoose,
	SeasonModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { ensureLegendOrders, voteOnLegend } from "./fight";
import { adminLegends, publicHunt } from "./read";
import { latestHunt, loadRoster } from "./roster";

setDefaultTimeout(30_000);

const actor = { id: new mongoose.Types.ObjectId(), name: "Staff" };
const NOW = new Date("2027-01-15T14:00:00Z");
const WOKE = new Date("2027-01-15T12:00:00Z");
const SEASON_END = new Date("2027-02-01T00:00:00Z");
/** In Season 2, which no job has opened yet. */
const NEXT_LAUNCH = new Date("2027-02-01T12:00:00Z");
const SLOTS = Array.from({ length: LEGEND_COUNT }, (_, i) => i + 1);

beforeAll(async () => {
	await setupGameTests([
		"LegendBoss",
		"LegendDamage",
		"LegendDelta",
		"LegendHeal",
		"LegendHunt",
		"LegendLedger",
		"LegendNews",
		"LegendOrder",
		"LegendOrderTick",
		"LegendVote",
		"NewsBot",
		"Post",
		"Profile",
		"Season",
		"ServerLog",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await SeasonModel.create({
		endsAt: SEASON_END,
		name: "Season 1",
		number: 1,
		players: 0,
		startsAt: new Date("2027-01-01T00:00:00Z"),
		status: "active",
	});
});

/** Season 1's hunt, five days in. */
async function seedRunning(): Promise<void> {
	const hunt = await LegendHuntModel.create({
		endsAt: SEASON_END,
		launchAt: new Date("2027-01-10T12:00:00Z"),
		season: 1,
	});
	await LegendBossModel.insertMany(
		SLOTS.map((slot) => ({
			className: "medic",
			hunt: hunt._id,
			maxHealth: 1_000_000,
			name: `Legend ${slot}`,
			robotHealth: 20_000,
			season: 1,
			slot,
			steamId: `7656119800000010${slot}`,
			team: "blu",
			wakesAt: WOKE,
		}))
	);
}

const loadNext = () =>
	loadRoster(
		actor,
		legendsRosterInputSchema.parse({
			launchAt: NEXT_LAUNCH.toISOString(),
			legends: SLOTS.map((slot) => ({
				className: "soldier",
				maxHealth: 1_000_000,
				name: `Next ${slot}`,
				slot,
				steamId: `7656119800000020${slot}`,
				team: "red",
			})),
		}),
		NOW
	);

test("the running hunt goes on until the next roster launches", async () => {
	await seedRunning();
	const next = await loadNext();
	expect(next.season).toBe(2);

	expect((await latestHunt(NOW))?.season).toBe(1);
	expect((await publicHunt(NOW))?.season).toBe(1);

	expect(await ensureLegendOrders(NOW)).toBe(3);
	const [ordered, ...others] = await LegendOrderModel.distinct("bossId");
	expect(others).toEqual([]);
	expect((await LegendBossModel.findById(ordered).lean())?.season).toBe(1);

	const userId = new mongoose.Types.ObjectId();
	await voteOnLegend(userId, { choice: "bounty", slot: 1 }, NOW);
	const vote = await LegendVoteModel.findOne({ userId }).lean();
	expect((await LegendBossModel.findById(vote?.bossId).lean())?.season).toBe(1);

	// From its launch the next one is the hunt.
	expect((await latestHunt(NEXT_LAUNCH))?.season).toBe(2);
	expect((await publicHunt(NEXT_LAUNCH))?.legends[0]?.status).toBe("awake");
});

test("a roster before its launch is shown asleep and starts nothing", async () => {
	const next = await loadNext();
	const admin = await adminLegends(NOW, next);
	expect(admin.season).toBe(2);
	expect(admin.legends).toHaveLength(LEGEND_COUNT);
	expect(admin.legends.every((l) => l.status === "asleep")).toBe(true);
	expect(admin.legends.every((l) => !l.fight)).toBe(true);
	// The first roster of all can be read before its launch.
	expect((await publicHunt(NOW))?.season).toBe(2);
	expect(await ensureLegendOrders(NOW)).toBe(0);
	expect(await LegendOrderModel.countDocuments()).toBe(0);
});
