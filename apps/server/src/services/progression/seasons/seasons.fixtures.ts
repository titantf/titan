// Shared setup of the season suites (seasons.test.ts, season-boards.test.ts):
// the dates the tests live on, the database lifecycle on the local replica set
// (the shared test database, src/testing/db.ts) and players earning season XP.
import { afterAll, beforeAll, beforeEach } from "bun:test";
import {
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	SeasonBadgeModel,
	SeasonModel,
	SeasonPlayerModel,
	SeasonStandingModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { clearCache } from "../../stats/cache";
import { addSeasonXp } from "./xp";

/** Inside Season 1 (November 2026) in every test. */
export const NOV_2026 = new Date("2026-11-29T12:00:00Z");
/** Inside Season 2 (December 2026). */
export const DEC_2026 = new Date("2026-12-10T00:00:00Z");
/** Season 1's end: the 1st of the next month, 00:00 UTC. */
export const S1_END = new Date("2026-12-01T00:00:00Z");

let seq = 0;
export async function makePlayer(extra: Record<string, unknown> = {}) {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(76_561_198_100_000_000n + BigInt(seq));
	await ProfileModel.create({ name: `P${seq}`, steamId, userId, ...extra });
	return { steamId, userId };
}

export async function give(
	p: { steamId: string; userId: mongoose.Types.ObjectId },
	xp: number,
	now = NOV_2026
) {
	return await addSeasonXp({ now, steamId: p.steamId, userId: p.userId, xp });
}

/** Connects once, then empties the season collections and cache keys before each test (register at the top level). */
export function setupSeasonsDatabase(): void {
	beforeAll(async () => {
		await mongoose.connect(SERVER_TEST_DB_URL);
		await resetTestDatabase();
		await Promise.all(
			[
				ProfileModel,
				SeasonModel,
				SeasonPlayerModel,
				SeasonStandingModel,
				SeasonBadgeModel,
			].map((m) => m.init())
		);
	}, 30_000);

	beforeEach(async () => {
		await Promise.all([
			ProfileModel.deleteMany({}),
			LedgerEntryModel.deleteMany({}),
			SeasonModel.deleteMany({}),
			SeasonPlayerModel.deleteMany({}),
			SeasonStandingModel.deleteMany({}),
			SeasonBadgeModel.deleteMany({}),
		]);
		clearCache("seasons:");
	});

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});
}
