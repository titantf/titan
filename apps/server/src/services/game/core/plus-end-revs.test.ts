// A Titan+ that ends by the clock (#366, plus-end-revs.ts): players in game get
// a `loadout`, a `cosmetics` and a `profile` rev bump when it ends, nobody else
// does. `profile` holds `plus.active`, which most Titan+ perks go by (#4888).
//
// Run: bun test src/services/game/core/plus-end-revs.test.ts
import { beforeAll, expect, test } from "bun:test";
import {
	GamePlayerRevModel,
	GamePresenceModel,
	mongoose,
	ProfileModel,
} from "@hype/db";

import { setupGameTests } from "../testing/setup";
import { bumpPlusEnds, PLUS_END_REV_PERIOD_MS } from "./plus-end-revs";
import { revFromDate } from "./revs";

const NOW = new Date("2027-03-13T16:05:00Z");
const minutes = (count: number) => new Date(NOW.getTime() + count * 60_000);
const serverId = new mongoose.Types.ObjectId();
let seq = 0;

async function player(plusUntil: Date | undefined, inGame = true) {
	seq += 1;
	const steamId = String(76_561_198_530_000_000n + BigInt(seq));
	await ProfileModel.create({
		name: `plus-end-${seq}`,
		plusUntil,
		steamId,
		userId: new mongoose.Types.ObjectId(),
	});
	await GamePresenceModel.create({
		endedAt: inGame ? null : NOW,
		installId: `plus-end-${seq}`,
		lastSeenAt: NOW,
		serverId,
		sessionId: `plus-end-${seq}:1`,
		startedAt: minutes(-60),
		steamId,
	});
	return steamId;
}

const revsOf = async (steamId: string) =>
	(
		await GamePlayerRevModel.findOne({ steamId }).lean<{
			revs?: Record<string, string>;
		}>()
	)?.revs;

beforeAll(async () => {
	await setupGameTests(["GamePresence", "GamePlayerRev", "Profile"]);
}, 120_000);

test("bumps the loadout, looks and Titan+ status of players in game whose Titan+ just ended, only theirs", async () => {
	const ended = await player(minutes(-3));
	const others = [
		await player(minutes(-3), false),
		await player(minutes(3)),
		await player(minutes(-60)),
		await player(undefined),
	];
	expect(await bumpPlusEnds(NOW)).toBe(1);
	const rev = revFromDate(NOW);
	expect(await revsOf(ended)).toMatchObject({
		cosmetics: rev,
		loadout: rev,
		profile: rev,
	});
	for (const revs of await Promise.all(others.map(revsOf))) {
		expect(revs?.cosmetics).toBeUndefined();
		expect(revs?.loadout).toBeUndefined();
		expect(revs?.profile).toBeUndefined();
	}
	// One missed run loses nobody, and after that it is over.
	const later = (periods: number) =>
		new Date(NOW.getTime() + periods * PLUS_END_REV_PERIOD_MS);
	expect(await bumpPlusEnds(later(1))).toBe(2);
	expect(await bumpPlusEnds(later(4))).toBe(0);
});
