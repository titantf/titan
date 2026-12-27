// The daily Steam group reward (#154): once a UTC day, more with Titan+, only
// for members, and nothing when Steam gives no answer.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { SteamGroupState } from "@hype/contracts/progression";
import { LedgerEntryModel, mongoose, ProfileModel } from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { claimDailyTask, type DailyError, dailyStatus } from "./dailies";
import { STEAM_GROUP_GEMS } from "./steam-group-reward";

const NOON = new Date("2026-01-01T12:00:00Z");
const REASON = "progression.daily.steamGroup";

let seq = 0;
async function makeProfile(extra: Record<string, unknown> = {}) {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	await ProfileModel.create({
		steamId: String(76_561_198_400_000_000n + BigInt(seq)),
		userId,
		...extra,
	});
	return userId;
}

const gemsOf = async (userId: mongoose.Types.ObjectId) =>
	(await ProfileModel.findOne({ userId }).lean())?.gems ?? 0;
const paidTimes = (userId: mongoose.Types.ObjectId) =>
	LedgerEntryModel.countDocuments({ reason: REASON, userId });

const claim = (
	userId: mongoose.Types.ObjectId,
	now = NOON,
	state: SteamGroupState = "member"
) =>
	claimDailyTask(userId, "steamGroup", {
		groupState: () => Promise.resolve(state),
		now,
	});

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all([ProfileModel, LedgerEntryModel].map((m) => m.init()));
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("Steam group reward", () => {
	test("pays a member once; a second claim that day is refused", async () => {
		const userId = await makeProfile();
		expect((await claim(userId)).gems).toBe(STEAM_GROUP_GEMS.member);
		const later = new Date("2026-01-01T23:59:59Z");
		await expect(claim(userId, later)).rejects.toMatchObject({
			code: "ON_COOLDOWN",
			resetsAt: new Date("2026-01-02T00:00:00Z"),
			status: 409,
		});
		expect(await gemsOf(userId)).toBe(STEAM_GROUP_GEMS.member);
		expect(await paidTimes(userId)).toBe(1);
	});

	test("claims at the same time pay once", async () => {
		const userId = await makeProfile();
		const results = await Promise.allSettled(
			Array.from({ length: 8 }, () => claim(userId))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		for (const r of results) {
			if (r.status === "rejected") {
				expect((r.reason as DailyError).code).toBe("ON_COOLDOWN");
			}
		}
		expect(await gemsOf(userId)).toBe(STEAM_GROUP_GEMS.member);
		expect(await paidTimes(userId)).toBe(1);
	});

	test("opens again at 00:00 UTC, not 24 hours later", async () => {
		const userId = await makeProfile();
		await claim(userId, new Date("2026-01-01T23:59:00Z"));
		await claim(userId, new Date("2026-01-02T00:00:00Z"));
		expect(await paidTimes(userId)).toBe(2);
		expect(await gemsOf(userId)).toBe(2 * STEAM_GROUP_GEMS.member);
	});

	test("the status follows the UTC day and the Titan+ amount", () => {
		const steamGroup = new Date("2026-01-01T23:59:00Z");
		const statusAt = (now: string, plusUntil?: Date) =>
			dailyStatus({ daily: { steamGroup }, plusUntil }, new Date(now)).find(
				(t) => t.key === "steamGroup"
			);
		expect(statusAt("2026-01-01T23:59:30Z")).toMatchObject({
			available: false,
			gems: STEAM_GROUP_GEMS.member,
			resetsAt: "2026-01-02T00:00:00.000Z",
		});
		expect(
			statusAt("2026-01-02T00:00:00Z", new Date("2026-02-01T00:00:00Z"))
		).toMatchObject({
			available: true,
			gems: STEAM_GROUP_GEMS.plus,
			resetsAt: null,
		});
	});

	test("Titan+ gets the larger amount while it is active", async () => {
		const active = await makeProfile({
			plusUntil: new Date(NOON.getTime() + 1000),
		});
		expect((await claim(active)).gems).toBe(STEAM_GROUP_GEMS.plus);
		expect(await gemsOf(active)).toBe(STEAM_GROUP_GEMS.plus);
		const ended = await makeProfile({
			plusUntil: new Date(NOON.getTime() - 1000),
		});
		expect((await claim(ended)).gems).toBe(STEAM_GROUP_GEMS.member);
	});

	test.each([
		["not-member", "NOT_IN_GROUP", 403],
		["private", "STEAM_GROUPS_HIDDEN", 403],
		["unavailable", "STEAM_UNAVAILABLE", 503],
	] as const)("%s: pays nothing", async (state, code, status) => {
		const userId = await makeProfile();
		await expect(claim(userId, NOON, state)).rejects.toMatchObject({
			code,
			status,
		});
		expect(await gemsOf(userId)).toBe(0);
		expect(await paidTimes(userId)).toBe(0);
		expect((await claim(userId)).gems).toBe(STEAM_GROUP_GEMS.member);
	});

	test("Steam is not asked once the day is collected", async () => {
		const userId = await makeProfile({ daily: { steamGroup: NOON } });
		let asked = 0;
		await expect(
			claimDailyTask(userId, "steamGroup", {
				groupState: () => {
					asked += 1;
					return Promise.resolve("member");
				},
				now: NOON,
			})
		).rejects.toMatchObject({ code: "ON_COOLDOWN" });
		expect(asked).toBe(0);
	});
});
