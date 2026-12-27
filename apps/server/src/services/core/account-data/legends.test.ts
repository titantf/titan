// A Legend is made after a player, and the whole server fought it. When that
// player deletes their account the Legend stays in the hunt, without their
// SteamID: the final standings need all seven, and the season end still pays
// the other six their own banner.
//
// Run: bun test src/services/core/account-data/legends.test.ts
import { afterAll, beforeAll, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	FlairUnlockModel,
	LegendBossModel,
	LegendDamageModel,
	LegendHuntModel,
	mongoose,
	UserModel,
} = await import("@hype/db");
const { legendBannerId } = await import("@hype/contracts/flair-legends");
const { LEGEND_COUNT } = await import("@hype/contracts/legends-hunt");
const { auth } = await import("../../../services");
const { createProfileUser } = await import("../../../testing/session-users");
const { publicHunt } = await import("../../legends/read");
const { settleLegends } = await import("../../legends/rewards");
const { eraseAccount } = await import("./delete");
const { accountPlans } = await import("./policy");

const DAY_MS = 86_400_000;
/** The Legend whose player leaves. */
const SLOT = 3;
const SLOTS = Array.from({ length: LEGEND_COUNT }, (_, index) => index + 1);

const steamOf = (slot: number) => `7656119863100000${slot}`;

beforeAll(async () => {
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("a Legend stays without its SteamID when its player deletes their account", async () => {
	const user = await createProfileUser(
		{ auth },
		{ name: "legend-player", role: "user", steamId: steamOf(SLOT) }
	);
	const now = new Date();
	const endsAt = new Date(now.getTime() + 10 * DAY_MS);
	const beatenAt = new Date(now.getTime() - DAY_MS);
	const hunt = await LegendHuntModel.create({
		crestPaidAt: beatenAt,
		endsAt,
		launchAt: new Date(now.getTime() - 9 * DAY_MS),
		season: 1,
	});
	const bosses = await LegendBossModel.insertMany(
		SLOTS.map((slot) => ({
			bannersPaidAt: beatenAt,
			beatenAt,
			className: "medic",
			damage: 1_000_000,
			hunt: hunt._id,
			maxHealth: 1_000_000,
			name: `Legend ${slot}`,
			robotHealth: 20_000,
			season: 1,
			slot,
			steamId: steamOf(slot),
			team: "red",
			tiersPaidAt: beatenAt,
			wakesAt: new Date(now.getTime() - 8 * DAY_MS),
		}))
	);
	const hitter = { steamId: "76561198631000099", userId: hunt._id };
	await LegendDamageModel.insertMany(
		bosses.map((boss) => ({ bossId: boss._id, damage: 60_000, ...hitter }))
	);

	const tally = await eraseAccount({
		steamId: user.steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	expect(tally.failed).toEqual([]);
	expect(tally.anonymised.legends_bosses).toBe(1);
	expect(await UserModel.exists({ _id: user.id })).toBeNull();

	// All seven are still in the hall, with who fought them.
	const view = await publicHunt(now);
	expect(view?.allBeaten).toBe(true);
	expect(view?.legends.map((legend) => legend.slot)).toEqual(SLOTS);
	expect(view?.legends[SLOT - 1]).toMatchObject({
		name: `Legend ${SLOT}`,
		status: "beaten",
		top: [{ damage: 60_000, rank: 1, steamId: hitter.steamId }],
	});
	const row = await LegendBossModel.findOne({ slot: SLOT }).lean();
	expect(row?.steamId).toBe("");

	// The season end: a banner for the six others, none for nobody.
	await settleLegends(new Date(endsAt.getTime() + 1000));
	const paid = await FlairUnlockModel.find(
		{ itemId: { $in: SLOTS.map(legendBannerId) } },
		{ itemId: 1, steamId: 1 }
	).lean<{ itemId: string; steamId: string }[]>();
	expect(paid.map((unlock) => unlock.steamId).sort()).toEqual(
		SLOTS.filter((slot) => slot !== SLOT).map(steamOf)
	);
});

test("the policy keeps Legends without their player's SteamID", () => {
	const plan = accountPlans().find((p) => p.collection === "legends_bosses");
	expect(plan?.mode).toBe("anonymise");
	expect(plan?.ownerSteam).toEqual(["steamId"]);
});
