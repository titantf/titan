// The in-game birthday tag follows the clock (birthday-revs.ts): players in
// game whose birthday just started or ended get a `profile` rev bump, nobody
// else does. Website edits reach the game through the rev watch in
// foundation.ts (handleChange with synthetic change events).
import { beforeAll, describe, expect, test } from "bun:test";

import {
	GamePlayerRevModel,
	GamePresenceModel,
	mongoose,
	ProfileModel,
} from "@hype/db";

import { setupGameTests } from "../testing/setup";
import { bumpBirthdayFlips } from "./birthday-revs";
import { handleChange } from "./rev-changes";
import { revFromDate } from "./revs";

let seq = 0;
const nextSteamId = () => {
	seq += 1;
	return String(76_561_198_520_000_000n + BigInt(seq));
};

const profileRev = async (steamId: string) =>
	(
		await GamePlayerRevModel.findOne({ steamId }).lean<{
			revs?: Record<string, string>;
		}>()
	)?.revs?.profile;

const serverId = new mongoose.Types.ObjectId();

async function player(opts: {
	birthday?: { day: number | null; month: number | null };
	inGame: boolean;
	timezone: string;
}): Promise<string> {
	const steamId = nextSteamId();
	await ProfileModel.create({
		birthday: opts.birthday,
		name: `bday-rev-${seq}`,
		settings: { timezone: opts.timezone },
		steamId,
		userId: new mongoose.Types.ObjectId(),
	});
	const at = new Date("2027-03-13T15:00:00Z");
	await GamePresenceModel.create({
		endedAt: opts.inGame ? null : at,
		installId: `install-${seq}`,
		lastSeenAt: at,
		serverId,
		sessionId: `install-${seq}:1`,
		startedAt: at,
		steamId,
	});
	return steamId;
}

beforeAll(async () => {
	await setupGameTests(["GamePresence", "GamePlayerRev", "Profile"]);
}, 120_000);

describe("bumpBirthdayFlips", () => {
	test("bumps players in game whose birthday started or ended, only them", async () => {
		// 16:05 UTC on 13 March is 00:05 on the 14th in Singapore.
		const now = new Date("2027-03-13T16:05:00Z");
		const starts = await player({
			birthday: { day: 14, month: 3 },
			inGame: true,
			timezone: "Asia/Singapore",
		});
		// The 13th just ended in Singapore.
		const ends = await player({
			birthday: { day: 13, month: 3 },
			inGame: true,
			timezone: "Asia/Singapore",
		});
		// Still the 13th in UTC: the flag did not change.
		const steady = await player({
			birthday: { day: 13, month: 3 },
			inGame: true,
			timezone: "UTC",
		});
		const offline = await player({
			birthday: { day: 14, month: 3 },
			inGame: false,
			timezone: "Asia/Singapore",
		});
		const removed = await player({
			birthday: { day: null, month: null },
			inGame: true,
			timezone: "Asia/Singapore",
		});

		const bumped = await bumpBirthdayFlips(now);
		expect(bumped).toBe(2);
		expect(await profileRev(starts)).toBe(revFromDate(now));
		expect(await profileRev(ends)).toBe(revFromDate(now));
		expect(await profileRev(steady)).toBeUndefined();
		expect(await profileRev(offline)).toBeUndefined();
		expect(await profileRev(removed)).toBeUndefined();

		// An hour later nothing flipped since the look-back.
		expect(await bumpBirthdayFlips(new Date(now.getTime() + 60 * 60_000))).toBe(
			0
		);
	});

	test("29 February flips on 28 February of a common year", async () => {
		const leapling = await player({
			birthday: { day: 29, month: 2 },
			inGame: true,
			timezone: "UTC",
		});
		const now = new Date("2027-02-28T00:10:00Z");
		expect(await bumpBirthdayFlips(now)).toBe(1);
		expect(await profileRev(leapling)).toBe(revFromDate(now));
	});
});

describe("rev watch", () => {
	const update = (steamId: string, fields: Record<string, unknown>) =>
		handleChange({
			_id: {},
			clusterTime: { i: 1, t: 1_900_000_000 },
			fullDocument: { steamId },
			ns: { coll: "profiles" },
			operationType: "update",
			updateDescription: { updatedFields: fields },
		});

	test("a website birthday save, removal or time zone change refetches profile", async () => {
		for (const fields of [
			{ birthday: { day: 1, month: 1 } },
			{ "birthday.day": null, "birthday.month": null },
			{ "settings.timezone": "Europe/Berlin" },
		]) {
			const steamId = nextSteamId();
			// biome-ignore lint/performance/noAwaitInLoops: one change at a time, as the watcher applies them
			await update(steamId, fields);
			expect(await profileRev(steamId)).toBe("1900000000000001");
		}
		const other = nextSteamId();
		await update(other, { "settings.privateProfile": true });
		expect(await profileRev(other)).toBeUndefined();
	});
});
