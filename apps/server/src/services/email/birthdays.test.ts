// The birthday email job: from 09:00 on the player's birthday in their own
// time zone, the year's hat first and then one mail per player and year;
// nothing without a saved birthday, a confirmed address, recap mail on or a
// hat for that year.
import { beforeEach, describe, expect, test } from "bun:test";

process.env.JOBS_ENABLED = "false";
process.env.USESEND_URL = "https://send.example.test/";
process.env.USESEND_API_KEY = "us_test_key";
process.env.EMAIL_FROM = "titan <no-reply@example.test>";

const {
	EmailAddressModel,
	EmailOutboxModel,
	FlairUnlockModel,
	MapPlayerStatModel,
	ProfileModel,
	ServerPlaytimeModel,
} = await import("@hype/db");
const { makeUser, setupTestDb } = await import("../commerce/test-helpers");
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

beforeEach(async () => {
	await Promise.all([
		EmailAddressModel.deleteMany({}),
		EmailOutboxModel.deleteMany({}),
		FlairUnlockModel.deleteMany({}),
		MapPlayerStatModel.deleteMany({}),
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
		expect(early).toEqual({ due: 0, queued: 0, skipped: 0 });
		expect(await hats(sg.steamId)).toHaveLength(0);

		expect(await sendBirthdayEmails({ now: SG_NINE })).toEqual({
			due: 1,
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
		expect(again).toEqual({ due: 1, queued: 0, skipped: 1 });
		expect(await mails()).toHaveLength(1);
		expect(await hats(p.steamId)).toHaveLength(1);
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

	test("unconfirmed address or recap mail off: no mail and no hat", async () => {
		const unconfirmed = await player({ confirmed: false });
		const optedOut = await player({ optOut: ["recap"] });
		const stats = await sendBirthdayEmails({ now: SG_NINE });
		expect(stats).toEqual({ due: 2, queued: 0, skipped: 2 });
		expect(await mails()).toHaveLength(0);
		expect(await hats(unconfirmed.steamId)).toHaveLength(0);
		expect(await hats(optedOut.steamId)).toHaveLength(0);
	});

	test("a year without a hat sends nothing", async () => {
		const p = await player();
		const stats = await sendBirthdayEmails({
			now: new Date("2099-12-13T01:00:00Z"),
		});
		expect(stats).toEqual({ due: 1, queued: 0, skipped: 1 });
		expect(await mails()).toHaveLength(0);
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
