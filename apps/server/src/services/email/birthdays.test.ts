// The birthday email job: from 09:00 on the player's birthday in their own
// time zone, the year's hat first and then one mail per player and year. With
// no confirmed address, recap mail off or no mail provider the hat still comes,
// with one notification. Nothing without a saved birthday or a hat for the year.
import { beforeEach, describe, expect, test } from "bun:test";

import { failOnCall } from "../market/testing/failpoint";

process.env.JOBS_ENABLED = "false";
process.env.USESEND_URL = "https://send.example.test/";
process.env.USESEND_API_KEY = "us_test_key";
process.env.EMAIL_FROM = "titan <no-reply@example.test>";

const {
	EmailAddressModel,
	EmailOutboxModel,
	FlairUnlockModel,
	MapPlayerStatModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerPlaytimeModel,
	UserModel,
} = await import("@hype/db");
const { makeUser, setupTestDb } = await import("../commerce/test-helpers");
const { shownLevel } = await import("../core/shown-level");
const { enqueueEmail } = await import("./outbox");
const { localHour, sendBirthdayEmails, yearsSince } = await import(
	"./birthdays"
);

setupTestDb("email-birthdays");

/** 13 Dec 2026, 09:00 in Singapore. */
const SG_NINE = new Date("2026-12-13T01:00:00Z");

let seq = 0;
async function player({
	birthday = { day: 13, month: 12 } as { day: number; month: number } | null,
	confirmed = true,
	joinedAt = new Date("2023-05-01T00:00:00Z"),
	optOut = [] as string[],
	timezone = "Asia/Singapore",
} = {}) {
	seq += 1;
	const address = `birthday-${seq}@example.test`;
	const userId = await makeUser(
		{},
		{
			avatar: "https://avatars.steamstatic.com/a_full.jpg",
			contactEmail: address,
			joinedAt,
			settings: { timezone },
			...(birthday ? { birthday } : {}),
		}
	);
	if (confirmed) {
		await EmailAddressModel.create({
			address,
			optOut,
			userId,
			verifiedAt: new Date(),
		});
	}
	const profile = await ProfileModel.findOne({ userId }).lean();
	return { steamId: profile?.steamId ?? "", userId: String(userId) };
}

const mails = () => EmailOutboxModel.find({ kind: "birthday" }).lean();
async function mailStats() {
	const [mail] = await mails();
	const { stats } = (mail?.data ?? {}) as { stats?: Record<string, unknown> };
	return stats;
}
const hats = (steamId: string) => FlairUnlockModel.find({ steamId }).lean();
const notices = () => NotificationModel.find({ type: "birthday.hat" }).lean();

beforeEach(async () => {
	await Promise.all([
		EmailAddressModel.deleteMany({}),
		EmailOutboxModel.deleteMany({}),
		FlairUnlockModel.deleteMany({}),
		MapPlayerStatModel.deleteMany({}),
		NotificationModel.deleteMany({}),
		ProfileModel.deleteMany({}),
		ServerPlaytimeModel.deleteMany({}),
	]);
});

describe("birthday email helpers", () => {
	test("localHour follows the time zone, UTC when none or unknown", () => {
		expect(localHour(SG_NINE, "Asia/Singapore")).toBe(9);
		expect(localHour(SG_NINE, "")).toBe(1);
		expect(localHour(SG_NINE, "Not/AZone")).toBe(1);
		expect(localHour(new Date("2026-12-13T00:00:00Z"), "UTC")).toBe(0);
	});

	test("yearsSince counts whole years only", () => {
		const now = new Date("2026-12-13T00:00:00Z");
		expect(yearsSince(new Date("2023-12-13T00:00:00Z"), now)).toBe(3);
		expect(yearsSince(new Date("2023-12-14T00:00:00Z"), now)).toBe(2);
		expect(yearsSince(new Date("2026-06-01T00:00:00Z"), now)).toBe(0);
		expect(yearsSince(null, now)).toBe(0);
	});
});

describe("birthday email job", () => {
	test("goes at 09:00 in the player's own time zone, not before", async () => {
		const sg = await player();
		const utc = await player({ timezone: "" });
		const early = await sendBirthdayEmails({
			now: new Date("2026-12-13T00:59:00Z"),
		});
		expect(early).toEqual({ due: 0, hats: 0, queued: 0, skipped: 0 });
		expect(await hats(sg.steamId)).toHaveLength(0);

		expect(await sendBirthdayEmails({ now: SG_NINE })).toEqual({
			due: 1,
			hats: 1,
			queued: 1,
			skipped: 0,
		});
		const [mail] = await mails();
		expect(mail?.userId?.toString()).toBe(sg.userId);
		expect(mail?.idempotencyKey).toBe(`birthday:${sg.userId}:2026`);
		// A player with no numbers yet: every stat null, so no tiles.
		expect(mail?.data).toEqual({
			avatarUrl: "https://avatars.steamstatic.com/a_full.jpg",
			hatName: "Confetti Cone",
			joinedAt: "2023-05-01T00:00:00.000Z",
			stats: {
				hours: null,
				kills: null,
				level: null,
				roundsWon: null,
				topMap: null,
				xp: null,
			},
			year: 2026,
			yearsOnTitan: 3,
		});
		expect(await hats(utc.steamId)).toHaveLength(0);

		// The UTC player's turn comes at 09:00 UTC.
		const later = await sendBirthdayEmails({
			now: new Date("2026-12-13T09:00:00Z"),
		});
		expect(later.queued).toBe(1);
		expect(await mails()).toHaveLength(2);
	});

	test("the local date decides the day and the year", async () => {
		// 1 Jan 2027 09:30 in Singapore is still 31 Dec 2026 in UTC.
		const p = await player({ birthday: { day: 1, month: 1 } });
		await sendBirthdayEmails({ now: new Date("2027-01-01T01:30:00Z") });
		const [mail] = await mails();
		expect(mail?.idempotencyKey).toBe(`birthday:${p.userId}:2027`);
		expect(mail?.data).toMatchObject({ hatName: "Candle Cone", year: 2027 });
		expect((await hats(p.steamId)).map((h) => h.itemId)).toEqual([
			"hat-birthday-2027",
		]);
	});

	test("one mail and one hat per player and year, however often it runs", async () => {
		const p = await player();
		await sendBirthdayEmails({ now: SG_NINE });
		const again = await sendBirthdayEmails({
			now: new Date("2026-12-13T05:00:00Z"),
		});
		expect(again).toEqual({ due: 1, hats: 0, queued: 0, skipped: 1 });
		expect(await mails()).toHaveLength(1);
		expect(await notices()).toHaveLength(0);
		expect(await hats(p.steamId)).toHaveLength(1);
	});

	test("a player who fails does not keep back the others (#6140)", async () => {
		const players = [await player(), await player()];
		const armed = failOnCall(FlairUnlockModel, "updateOne");
		try {
			await expect(sendBirthdayEmails({ now: SG_NINE })).rejects.toThrow(
				"1 birthdays could not be celebrated"
			);
		} finally {
			armed.restore();
		}
		expect(await FlairUnlockModel.countDocuments()).toBe(1);
		expect(await mails()).toHaveLength(1);

		// The next run gives the other one theirs, and nobody a second one.
		expect(await sendBirthdayEmails({ now: SG_NINE })).toEqual({
			due: 2,
			hats: 1,
			queued: 1,
			skipped: 1,
		});
		for (const { steamId } of players) {
			// biome-ignore lint/performance/noAwaitInLoops: two players
			expect(await hats(steamId)).toHaveLength(1);
		}
		expect((await mails()).map((mail) => String(mail.userId)).sort()).toEqual(
			players.map(({ userId }) => userId).sort()
		);
	});

	test("no saved birthday: no mail and no hat", async () => {
		const p = await player({ birthday: null });
		const stats = await sendBirthdayEmails({ now: SG_NINE });
		expect(stats.due).toBe(0);
		expect(await mails()).toHaveLength(0);
		expect(await hats(p.steamId)).toHaveLength(0);
	});

	test("the hat is the player's before the mail is queued", async () => {
		const p = await player();
		const seen: string[] = [];
		const stats = await sendBirthdayEmails({
			enqueue: async (input) => {
				const owned = await hats(p.steamId);
				seen.push(...owned.map((h) => h.itemId));
				return enqueueEmail(input);
			},
			now: SG_NINE,
		});
		expect(seen).toEqual(["hat-birthday-2026"]);
		expect(stats.queued).toBe(1);
	});

	test("unconfirmed address or recap mail off: the hat, no mail, one notification", async () => {
		const unconfirmed = await player({ confirmed: false });
		const optedOut = await player({ optOut: ["recap"] });
		const stats = await sendBirthdayEmails({ now: SG_NINE });
		expect(stats).toEqual({ due: 2, hats: 2, queued: 0, skipped: 2 });
		expect(await mails()).toHaveLength(0);
		for (const { steamId } of [unconfirmed, optedOut]) {
			// biome-ignore lint/performance/noAwaitInLoops: two test players, one at a time
			expect((await hats(steamId)).map((h) => h.itemId)).toEqual([
				"hat-birthday-2026",
			]);
		}

		// The next run of the day gives and says nothing more.
		const again = await sendBirthdayEmails({
			now: new Date("2026-12-13T05:00:00Z"),
		});
		expect(again).toEqual({ due: 2, hats: 0, queued: 0, skipped: 2 });
		const told = await notices();
		expect(told.map((n) => String(n.recipientId)).sort()).toEqual(
			[unconfirmed.userId, optedOut.userId].sort()
		);
		expect(told[0]).toMatchObject({
			category: "items",
			message: "Confetti Cone (2026) is yours to keep. Wear it on your avatar.",
			payload: { href: "/loadout/website#look" },
			title: "Happy birthday, here is your hat",
		});
	});

	test("a failed notification takes the hat with it, the next run does both (#6445)", async () => {
		const p = await player({ confirmed: false });
		const armed = failOnCall(NotificationModel, "insertMany");
		try {
			await expect(sendBirthdayEmails({ now: SG_NINE })).rejects.toThrow(
				"1 birthdays could not be celebrated"
			);
		} finally {
			armed.restore();
		}
		expect(await hats(p.steamId)).toHaveLength(0);

		expect(await sendBirthdayEmails({ now: SG_NINE })).toMatchObject({
			hats: 1,
		});
		expect(await hats(p.steamId)).toHaveLength(1);
		expect(await notices()).toHaveLength(1);
	});

	test("a player who has the hat already is not told again", async () => {
		const p = await player({ confirmed: false });
		await FlairUnlockModel.create({
			itemId: "hat-birthday-2026",
			source: "birthday",
			steamId: p.steamId,
		});
		expect(await sendBirthdayEmails({ now: SG_NINE })).toMatchObject({
			hats: 0,
		});
		expect(await notices()).toHaveLength(0);
	});

	test("a banned player: the hat, no mail; a ban that ended does not count", async () => {
		const p = await player();
		await UserModel.create({
			_id: new mongoose.Types.ObjectId(p.userId),
			banned: true,
			email: "banned@example.test",
			name: "Banned",
		});
		const stats = await sendBirthdayEmails({ now: SG_NINE });
		expect(stats).toEqual({ due: 1, hats: 1, queued: 0, skipped: 1 });
		expect(await mails()).toHaveLength(0);

		await UserModel.updateOne(
			{ _id: p.userId },
			{ $set: { banExpires: SG_NINE } }
		);
		const later = await sendBirthdayEmails({ now: SG_NINE });
		expect(later).toEqual({ due: 1, hats: 0, queued: 1, skipped: 0 });
	});

	test("no mail provider: the hat still comes", async () => {
		const p = await player();
		const stats = await sendBirthdayEmails({ mailOn: false, now: SG_NINE });
		expect(stats).toEqual({ due: 1, hats: 1, queued: 0, skipped: 1 });
		expect(await mails()).toHaveLength(0);
		expect(await hats(p.steamId)).toHaveLength(1);
		expect(await notices()).toHaveLength(1);
	});

	test("a year without a hat sends nothing", async () => {
		const p = await player();
		const stats = await sendBirthdayEmails({
			now: new Date("2099-12-13T01:00:00Z"),
		});
		expect(stats).toEqual({ due: 1, hats: 0, queued: 0, skipped: 1 });
		expect(await mails()).toHaveLength(0);
		expect(await notices()).toHaveLength(0);
		expect(await hats(p.steamId)).toHaveLength(0);
	});
});

describe("birthday email stats", () => {
	test("the player's real numbers; missing or 0 ones stay null", async () => {
		const p = await player();
		await ProfileModel.updateOne(
			{ steamId: p.steamId },
			{ $set: { score: 48_210, "stats.kills": 0, "stats.roundsWon": 1306 } }
		);
		await ServerPlaytimeModel.create({
			steamId: p.steamId,
			total: 412.6 * 3600,
		});
		await MapPlayerStatModel.create([
			{
				mapName: "pl_upward",
				rounds: 540,
				seconds: 96 * 3600,
				steamId: p.steamId,
			},
			{
				mapName: "cp_dustbowl",
				rounds: 900,
				seconds: 20 * 3600,
				steamId: p.steamId,
			},
		]);
		await sendBirthdayEmails({ now: SG_NINE });
		const stats = await mailStats();
		expect(stats?.hours).toBe(412);
		expect(stats?.xp).toBe(48_210);
		expect(stats?.level).toBeGreaterThan(1);
		expect(stats?.kills).toBeNull();
		expect(stats?.roundsWon).toBe(1306);
		expect(stats?.topMap).toEqual({
			hours: 96,
			name: "pl_upward",
			rounds: 540,
		});
	});

	test("after a rebirth the level is the one the profile shows", async () => {
		const p = await player();
		const rebirth = { at: new Date("2026-06-01"), count: 1, spentXp: 40_000 };
		await ProfileModel.updateOne(
			{ steamId: p.steamId },
			{ $set: { rebirth, score: 48_210 } }
		);
		await sendBirthdayEmails({ now: SG_NINE });
		const stats = await mailStats();
		expect(stats?.xp).toBe(48_210);
		expect(stats?.level).toBe(shownLevel({ rebirth, score: 48_210 }).level);
		expect(stats?.level).toBeLessThan(shownLevel({ score: 48_210 }).level);
	});

	test("under an hour on a map is not a top map", async () => {
		const p = await player();
		await MapPlayerStatModel.create({
			mapName: "koth_harvest",
			rounds: 2,
			seconds: 1800,
			steamId: p.steamId,
		});
		await sendBirthdayEmails({ now: SG_NINE });
		const stats = await mailStats();
		expect(stats?.topMap).toBeNull();
	});
});
