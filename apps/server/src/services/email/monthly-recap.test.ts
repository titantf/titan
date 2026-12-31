// The monthly recap email job: the finished UTC month from the site's own
// records, on the 2nd to 4th in the player's own daytime, once per player and
// month, and nothing for a month without play.
//   cd apps/server && bun test src/services/email/monthly-recap.test.ts
import { beforeEach, describe, expect, test } from "bun:test";

import type { Oid } from "../commerce/test-helpers";
import { failOnCall } from "../market/testing/failpoint";

process.env.JOBS_ENABLED = "false";
process.env.USESEND_URL = "https://send.example.test/";
process.env.USESEND_API_KEY = "us_test_key";
process.env.EMAIL_FROM = "titan <no-reply@example.test>";

const {
	EmailAddressModel,
	EmailOutboxModel,
	GamePlaytimeDayModel,
	LedgerEntryModel,
	RebirthModel,
	SeasonModel,
	SeasonPlayerModel,
	ServerDisconnectModel,
	XpDayModel,
} = await import("@hype/db");
const { makeUser, profileOf, setupTestDb } = await import(
	"../commerce/test-helpers"
);
const { finishedMonth, monthlyRecapDue, sendMonthlyRecapEmails } = await import(
	"./monthly-recap"
);
const { calculateLevel } = await import("../core/level");
const { renderEmail } = await import("./templates");
const { SAMPLE_CONTEXT } = await import("./templates/samples");

setupTestDb("email-monthly-recap");

/** 2 Dec 2026, 09:00 UTC: the recap of November. */
const DEC_2 = new Date("2026-12-02T09:00:00Z");
const HOUR = 3600;

let seq = 0;
async function player({
	optOut = [] as string[],
	score = 12_000,
	timezone = "UTC",
} = {}) {
	seq += 1;
	const address = `recap-${seq}@example.test`;
	const userId = await makeUser(
		{},
		{ contactEmail: address, country: "SG", score, settings: { timezone } }
	);
	await EmailAddressModel.create({
		address,
		optOut,
		userId,
		verifiedAt: new Date(),
	});
	return {
		id: userId,
		steamId: (await profileOf(userId))?.steamId ?? "",
		userId: String(userId),
	};
}

const play = (steamId: string, day: string, total: number) =>
	GamePlaytimeDayModel.create({
		day,
		expiresAt: new Date("2100-01-01T00:00:00Z"),
		steamId,
		total,
	});

const session = (
	steamId: string,
	hostname: string,
	hours: number,
	at: string
) =>
	ServerDisconnectModel.create({
		createdAt: new Date(at),
		hostname,
		sessionTime: hours * HOUR,
		steamId,
	});

const earn = (userId: Oid, reason: string, delta: number, at: string) =>
	LedgerEntryModel.create({
		balanceAfter: 0,
		createdAt: new Date(at),
		currency: "credits",
		delta,
		reason,
		userId,
	});

const rebirth = (
	{ id, steamId }: { id: Oid; steamId: string },
	from: number,
	at: string,
	row: { levelBefore: number; spentXp: number }
) =>
	RebirthModel.create({
		...row,
		at: new Date(at),
		boost: 1.1,
		chests: 1,
		from,
		levelAfter: 1,
		score: row.spentXp,
		steamId,
		to: from + 1,
		userId: id,
	});

const mails = () => EmailOutboxModel.find({ kind: "monthly-recap" }).lean();
async function mailData() {
	const [mail] = await mails();
	return mail?.data as Record<string, unknown>;
}

beforeEach(async () => {
	await Promise.all([
		EmailAddressModel.deleteMany({}),
		EmailOutboxModel.deleteMany({}),
		GamePlaytimeDayModel.deleteMany({}),
		LedgerEntryModel.collection.deleteMany({}),
		SeasonModel.deleteMany({}),
		SeasonPlayerModel.deleteMany({}),
		ServerDisconnectModel.deleteMany({}),
		XpDayModel.deleteMany({}),
	]);
});

describe("when the recap is due", () => {
	test("the finished month, also across a new year", () => {
		expect(finishedMonth(DEC_2)).toMatchObject({
			key: "2026-11",
			previousKey: "2026-10",
		});
		expect(finishedMonth(new Date("2027-01-02T00:00:00Z"))).toMatchObject({
			key: "2026-12",
			previousKey: "2026-11",
		});
	});

	test("the 2nd to the 4th, from 09:00 to 20:00 local", () => {
		const due = (at: string, timezone = "UTC") =>
			monthlyRecapDue(new Date(at), timezone);
		expect(due("2026-12-01T12:00:00Z")).toBe(false);
		expect(due("2026-12-02T08:59:00Z")).toBe(false);
		expect(due("2026-12-02T09:00:00Z")).toBe(true);
		expect(due("2026-12-02T20:00:00Z")).toBe(false);
		expect(due("2026-12-04T19:59:00Z")).toBe(true);
		expect(due("2026-12-05T12:00:00Z")).toBe(false);
		expect(due("2026-12-02T01:00:00Z", "Asia/Singapore")).toBe(true);
	});
});

describe("monthly recap emails", () => {
	test("the month's own numbers, once", async () => {
		const { id, steamId, userId } = await player({ score: 12_000 });
		await Promise.all([
			play(steamId, "2026-10-31", 9 * HOUR),
			play(steamId, "2026-11-01", 2 * HOUR),
			play(steamId, "2026-11-30", 3 * HOUR),
			play(steamId, "2026-12-01", 7 * HOUR),
			XpDayModel.create({ date: "2026-10-31", steamId, xp: 900 }),
			XpDayModel.create({ date: "2026-11-05", steamId, xp: 2500 }),
			XpDayModel.create({ date: "2026-12-01", steamId, xp: 1500 }),
			session(steamId, "Titan | Pub", 1, "2026-11-03T10:00:00Z"),
			session(steamId, "Titan | Trade", 3, "2026-11-04T10:00:00Z"),
			session(steamId, "Titan | Pub", 40, "2026-12-01T10:00:00Z"),
			earn(id, "farm.harvest", 400, "2026-11-09T10:00:00Z"),
			earn(id, "coupon.redeem", 100, "2026-11-10T10:00:00Z"),
			// Not earned: a purchase, last month, next month.
			earn(id, "shop.purchase", -300, "2026-11-10T10:00:00Z"),
			earn(id, "farm.harvest", 5000, "2026-10-31T23:59:59Z"),
			earn(id, "farm.harvest", 7000, "2026-12-01T00:00:00Z"),
		]);
		expect(await sendMonthlyRecapEmails({ now: DEC_2 })).toEqual({
			due: 1,
			queued: 1,
			skipped: 0,
		});
		await sendMonthlyRecapEmails({ now: DEC_2 });
		await sendMonthlyRecapEmails({ now: new Date("2026-12-03T09:00:00Z") });
		expect(await mails()).toHaveLength(1);
		expect((await mails())[0]?.idempotencyKey).toBe(
			`monthly-recap:${userId}:2026-11`
		);
		// 12,000 XP today is 10,500 at the end of November (level 10) and 8,000
		// at its start (level 8).
		expect(await mailData()).toMatchObject({
			creditsEarnedCents: 500,
			kills: null,
			level: 10,
			levelsGained: 2,
			month: "2026-11",
			playSeconds: 5 * HOUR,
			previous: null,
			season: null,
			steamId,
			topServer: { name: "Titan | Trade", seconds: 3 * HOUR },
			xpGained: 2500,
		});
		const { ranks } = (await mailData()) as { ranks: { board: string }[] };
		expect(ranks.map((r) => r.board)).toEqual(["xp", "country"]);
	});

	test("a mail that fails does not keep back the others (#6140)", async () => {
		const players = [await player(), await player()];
		await Promise.all(
			players.map(({ steamId }) => play(steamId, "2026-11-10", 5 * HOUR))
		);
		const armed = failOnCall(EmailOutboxModel, "create");
		try {
			await expect(sendMonthlyRecapEmails({ now: DEC_2 })).rejects.toThrow(
				"1 monthly recaps could not be queued"
			);
		} finally {
			armed.restore();
		}
		expect(await mails()).toHaveLength(1);
		expect(await sendMonthlyRecapEmails({ now: DEC_2 })).toMatchObject({
			queued: 1,
		});
		expect((await mails()).map((mail) => String(mail.userId)).sort()).toEqual(
			players.map(({ userId }) => userId).sort()
		);
	});

	test("the level counts from the last rebirth before the month ended", async () => {
		// 8,000 XP at the start of November, 10,500 at its end.
		const p = await player({ score: 12_000 });
		await Promise.all([
			play(p.steamId, "2026-11-10", 2 * HOUR),
			XpDayModel.create({ date: "2026-11-05", steamId: p.steamId, xp: 2500 }),
			XpDayModel.create({ date: "2026-12-01", steamId: p.steamId, xp: 1500 }),
			rebirth(p, 0, "2026-10-10T10:00:00Z", { levelBefore: 6, spentXp: 5000 }),
			rebirth(p, 1, "2026-12-01T10:00:00Z", { levelBefore: 7, spentXp: 6000 }),
		]);
		await sendMonthlyRecapEmails({ now: DEC_2 });
		expect(await mailData()).toMatchObject({
			level: calculateLevel(5500),
			levelsGained: calculateLevel(5500) - calculateLevel(3000),
		});
	});

	test("a rebirth in the month: the levels before and after it", async () => {
		const p = await player({ score: 12_000 });
		const levelBefore = calculateLevel(9000);
		await Promise.all([
			play(p.steamId, "2026-11-10", 2 * HOUR),
			XpDayModel.create({ date: "2026-11-05", steamId: p.steamId, xp: 2500 }),
			XpDayModel.create({ date: "2026-12-01", steamId: p.steamId, xp: 1500 }),
			rebirth(p, 0, "2026-11-05T10:00:00Z", { levelBefore, spentXp: 9000 }),
		]);
		await sendMonthlyRecapEmails({ now: DEC_2 });
		expect(await mailData()).toMatchObject({
			level: calculateLevel(1500),
			levelsGained:
				levelBefore - calculateLevel(8000) + calculateLevel(1500) - 1,
		});
	});

	test("numbers without records are left out, and the mail renders", async () => {
		const { steamId } = await player({ score: 0 });
		await play(steamId, "2026-11-10", 2 * HOUR);
		await sendMonthlyRecapEmails({ now: DEC_2 });
		const data = await mailData();
		expect(data).toMatchObject({
			creditsEarnedCents: 0,
			levelsGained: null,
			ranks: [],
			topServer: null,
			xpGained: null,
		});
		const mail = renderEmail("monthly-recap", data, SAMPLE_CONTEXT);
		expect(mail.subject).toBe("Your November on Titan: 2 h played");
		expect(mail.text).not.toContain("Most played");
	});

	test("last month's mail is what this month is compared with", async () => {
		const { steamId, userId } = await player();
		await play(steamId, "2026-10-10", 2 * HOUR);
		await play(steamId, "2026-11-10", 6 * HOUR);
		await sendMonthlyRecapEmails({ now: new Date("2026-11-02T09:00:00Z") });
		await sendMonthlyRecapEmails({ now: DEC_2 });
		const november = await EmailOutboxModel.findOne({
			idempotencyKey: `monthly-recap:${userId}:2026-11`,
		}).lean();
		expect(november?.data).toMatchObject({
			previous: {
				creditsEarnedCents: 0,
				playSeconds: 2 * HOUR,
				xpGained: null,
			},
		});
	});

	test("kills of the season that was the month; its standing has its own mail", async () => {
		const { id, steamId } = await player();
		await play(steamId, "2026-11-10", 2 * HOUR);
		await SeasonModel.create({
			endsAt: new Date("2026-12-01T00:00:00Z"),
			frozenAt: new Date("2026-12-01T00:10:00Z"),
			name: "Season 4",
			number: 4,
			startsAt: new Date("2026-11-01T00:00:00Z"),
			status: "frozen",
		});
		await SeasonPlayerModel.create({
			season: 4,
			stats: { kills: 321 },
			steamId,
			userId: id,
			xp: 500,
		});
		await sendMonthlyRecapEmails({ now: DEC_2 });
		expect(await mailData()).toMatchObject({ kills: 321, season: null });
	});

	test("a season that runs on is shown so far", async () => {
		const { id, steamId } = await player();
		await play(steamId, "2026-11-10", 2 * HOUR);
		await SeasonModel.create({
			endsAt: new Date("2027-01-01T00:00:00Z"),
			name: "Season 5",
			number: 5,
			startsAt: new Date("2026-11-01T00:00:00Z"),
			status: "active",
		});
		await SeasonPlayerModel.create({
			season: 5,
			stats: { kills: 321 },
			steamId,
			userId: id,
			xp: 500,
		});
		await sendMonthlyRecapEmails({ now: DEC_2 });
		expect(await mailData()).toMatchObject({
			kills: null,
			season: { name: "Season 5", number: 5, players: 1, rank: 1, xp: 500 },
		});
	});

	test("nothing without play in the month, or with recap mail off", async () => {
		const idle = await player();
		await play(idle.steamId, "2026-12-01", 5 * HOUR);
		const off = await player({ optOut: ["recap"] });
		await play(off.steamId, "2026-11-10", 5 * HOUR);
		expect(await sendMonthlyRecapEmails({ now: DEC_2 })).toEqual({
			due: 0,
			queued: 0,
			skipped: 0,
		});
		expect(await mails()).toHaveLength(0);
	});
});
