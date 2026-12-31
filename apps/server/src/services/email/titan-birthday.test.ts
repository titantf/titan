// Titan's birthday switches on by date: nothing before 10 Nov 2027 00:00 UTC
// (no hat, no mail), the 2027 hat and email in the week (the mail from 09:00
// local on the 10th), nothing again from 17 Nov.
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
	mongoose,
	ProfileModel,
	ServerPlaytimeModel,
	UserModel,
} = await import("@hype/db");
const { makeUser, setupTestDb } = await import("../commerce/test-helpers");
const { giveTitanHatNow } = await import("../flair/titan-birthday");
const { dispatchEmails, enqueueEmail } = await import("./outbox");
const { sendTitanBirthdayEmails, titanBirthdayDue } = await import(
	"./titan-birthday"
);

setupTestDb("email-titan-birthday");

const at = (iso: string) => new Date(iso);
/** The last moment before the switch, the switch, and the week's end. */
const BEFORE = at("2027-11-09T23:59:59.999Z");
const NINE_UTC = at("2027-11-10T09:00:00Z");
const WEEK_END = at("2027-11-17T00:00:00Z");
/** The day this was written, a year before the first Titan hat. */
const TODAY = at("2026-12-22T12:00:00Z");

let seq = 0;
async function player({ optIn = ["news"], timezone = "UTC" } = {}) {
	seq += 1;
	const address = `titan-birthday-${seq}@example.test`;
	const userId = await makeUser(
		{},
		{
			avatar: "https://avatars.steamstatic.com/a_full.jpg",
			contactEmail: address,
			joinedAt: new Date("2019-03-01T00:00:00Z"),
			settings: { timezone },
		}
	);
	await EmailAddressModel.create({
		address,
		optIn,
		userId,
		verifiedAt: new Date(),
	});
	const profile = await ProfileModel.findOne({ userId }).lean();
	return { steamId: profile?.steamId ?? "", userId: String(userId) };
}

const mails = () => EmailOutboxModel.find({ kind: "titan-birthday" }).lean();
const hats = (steamId: string) => FlairUnlockModel.find({ steamId }).lean();
const NONE = { due: 0, queued: 0, skipped: 0 };

beforeEach(async () => {
	await Promise.all([
		EmailAddressModel.deleteMany({}),
		EmailOutboxModel.deleteMany({}),
		FlairUnlockModel.deleteMany({}),
		ProfileModel.deleteMany({}),
		ServerPlaytimeModel.deleteMany({}),
	]);
});

describe("titanBirthdayDue", () => {
	test("never before 10 Nov 2027 00:00 UTC", () => {
		expect(titanBirthdayDue(BEFORE, 2027, "UTC")).toBe(false);
		expect(titanBirthdayDue(BEFORE, 2027, "Pacific/Kiritimati")).toBe(false);
		expect(titanBirthdayDue(TODAY, 2027, "UTC")).toBe(false);
	});

	test("09:00 local on 10 November, UTC when no zone is saved", () => {
		expect(titanBirthdayDue(at("2027-11-10T08:59:00Z"), 2027, "")).toBe(false);
		expect(titanBirthdayDue(NINE_UTC, 2027, "")).toBe(true);
		expect(titanBirthdayDue(NINE_UTC, 2027, "Not/AZone")).toBe(true);
		// 09:00 in Singapore is 01:00 UTC.
		const sg = "Asia/Singapore";
		expect(titanBirthdayDue(at("2027-11-10T00:59:00Z"), 2027, sg)).toBe(false);
		expect(titanBirthdayDue(at("2027-11-10T01:00:00Z"), 2027, sg)).toBe(true);
		// Still 9 November in Los Angeles at 05:00 UTC; 09:00 PST is 17:00 UTC.
		const la = "America/Los_Angeles";
		expect(titanBirthdayDue(at("2027-11-10T05:00:00Z"), 2027, la)).toBe(false);
		expect(titanBirthdayDue(at("2027-11-10T16:59:00Z"), 2027, la)).toBe(false);
		expect(titanBirthdayDue(at("2027-11-10T17:00:00Z"), 2027, la)).toBe(true);
	});

	test("a zone already on 11 November, and everyone from 11 Nov UTC", () => {
		// 10:00 UTC is 00:00 on 11 November in Kiritimati (UTC+14).
		const kiritimati = "Pacific/Kiritimati";
		const ten = at("2027-11-10T10:00:00Z");
		expect(titanBirthdayDue(ten, 2027, kiritimati)).toBe(true);
		const next = at("2027-11-11T00:00:00Z");
		expect(titanBirthdayDue(next, 2027, "America/Los_Angeles")).toBe(true);
	});
});

describe("Titan birthday hat on opening your flair", () => {
	test("none before the week or after it, the 2027 hat in it", async () => {
		const p = await player();
		expect(await giveTitanHatNow(p.steamId, new Set(), BEFORE)).toEqual([]);
		expect(await giveTitanHatNow(p.steamId, new Set(), WEEK_END)).toEqual([]);
		expect(await hats(p.steamId)).toHaveLength(0);

		const start = at("2027-11-10T00:00:00Z");
		expect(await giveTitanHatNow(p.steamId, new Set(), start)).toEqual([
			"hat-titan-2027",
		]);
		const owned = new Set(["hat-titan-2027"]);
		expect(await giveTitanHatNow(p.steamId, owned, start)).toEqual([]);
		const rows = await hats(p.steamId);
		expect(rows.map((r) => [r.itemId, r.source])).toEqual([
			["hat-titan-2027", "titan-birthday"],
		]);
	});
});

describe("Titan birthday email job", () => {
	test("nothing before 10 Nov 2027 or from 17 Nov", async () => {
		const p = await player();
		expect(await sendTitanBirthdayEmails({ now: BEFORE })).toEqual(NONE);
		expect(await sendTitanBirthdayEmails({ now: TODAY })).toEqual(NONE);
		expect(await sendTitanBirthdayEmails({ now: WEEK_END })).toEqual(NONE);
		expect(await mails()).toHaveLength(0);
		expect(await hats(p.steamId)).toHaveLength(0);
	});

	test("on 10 Nov 2027: the hat, then one mail per player", async () => {
		const p = await player();
		expect(await sendTitanBirthdayEmails({ now: NINE_UTC })).toEqual({
			due: 1,
			queued: 1,
			skipped: 0,
		});
		const [mail] = await mails();
		expect(mail?.idempotencyKey).toBe(`titan-birthday:${p.userId}:2027`);
		expect(mail?.data).toMatchObject({
			hatName: "Founders' Topper",
			joinedAt: "2019-03-01T00:00:00.000Z",
			year: 2027,
		});
		expect((await hats(p.steamId)).map((h) => h.itemId)).toEqual([
			"hat-titan-2027",
		]);

		const later = at("2027-11-12T12:00:00Z");
		expect(await sendTitanBirthdayEmails({ now: later })).toEqual(NONE);
		expect(await mails()).toHaveLength(1);
	});

	test("a mail that fails does not keep back the others (#6140)", async () => {
		const players = [await player(), await player()];
		const armed = failOnCall(EmailOutboxModel, "create");
		try {
			await expect(sendTitanBirthdayEmails({ now: NINE_UTC })).rejects.toThrow(
				"1 Titan birthday emails could not be queued"
			);
		} finally {
			armed.restore();
		}
		expect(await mails()).toHaveLength(1);
		expect(await sendTitanBirthdayEmails({ now: NINE_UTC })).toMatchObject({
			queued: 1,
		});
		expect((await mails()).map((mail) => String(mail.userId)).sort()).toEqual(
			players.map(({ userId }) => userId).sort()
		);
	});

	test("a code asked for while birthday mails wait goes out first", async () => {
		const p = await player();
		await sendTitanBirthdayEmails({ now: NINE_UTC });
		await EmailOutboxModel.updateMany(
			{},
			{ $set: { nextAttemptAt: new Date(0) } }
		);
		await enqueueEmail({
			data: { code: "482913", expiresInMinutes: 15 },
			idempotencyKey: "verify-address:waits",
			kind: "verify-address",
			to: "code@example.test",
			userId: p.userId,
		});
		const sentTo: unknown[] = [];
		const fetchImpl = ((_url: string | URL, init?: RequestInit) => {
			sentTo.push(JSON.parse(String(init?.body)).to);
			return Promise.resolve(Response.json({ emailId: "x" }));
		}) as typeof fetch;
		await dispatchEmails({ fetchImpl });
		const [birthday] = await mails();
		expect(sentTo).toEqual(["code@example.test", birthday?.to]);
	});

	test("a banned player: no mail and no hat from the job", async () => {
		const p = await player();
		await UserModel.create({
			_id: new mongoose.Types.ObjectId(p.userId),
			banned: true,
			email: "banned@example.test",
			name: "Banned",
		});
		expect(await sendTitanBirthdayEmails({ now: NINE_UTC })).toEqual(NONE);
		expect(await mails()).toHaveLength(0);
		expect(await hats(p.steamId)).toHaveLength(0);
	});

	test("news mail off: no mail and no hat from the job", async () => {
		const p = await player({ optIn: [] });
		expect(await sendTitanBirthdayEmails({ now: NINE_UTC })).toEqual(NONE);
		expect(await mails()).toHaveLength(0);
		expect(await hats(p.steamId)).toHaveLength(0);
	});
});
