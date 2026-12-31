// The season result email job: after a season is frozen, one mail per player
// in the standings, in their own daytime, with the final numbers and badges;
// nothing for a running or long-gone season, a banned player, or recap mail
// that is turned off.
//   cd apps/server && bun test src/services/email/season-result.test.ts
import { beforeEach, describe, expect, test } from "bun:test";

import { failOnCall } from "../market/testing/failpoint";

process.env.JOBS_ENABLED = "false";
process.env.USESEND_URL = "https://send.example.test/";
process.env.USESEND_API_KEY = "us_test_key";
process.env.EMAIL_FROM = "titan <no-reply@example.test>";

const {
	EmailAddressModel,
	EmailOutboxModel,
	mongoose,
	SeasonBadgeModel,
	SeasonModel,
	SeasonStandingModel,
	UserModel,
} = await import("@hype/db");
const { makeUser, profileOf, setupTestDb } = await import(
	"../commerce/test-helpers"
);
const { sendSeasonResultEmails } = await import("./season-result");
const { renderEmail } = await import("./templates");
const { SAMPLE_CONTEXT } = await import("./templates/samples");

setupTestDb("email-season-result");

const FROZEN_AT = new Date("2026-12-01T00:10:00Z");
/** 1 Dec 2026, 09:00 in Singapore. */
const SG_NINE = new Date("2026-12-01T01:00:00Z");
/** The same day, 09:00 in UTC. */
const UTC_NINE = new Date("2026-12-01T09:00:00Z");

async function season(fields: Record<string, unknown> = {}) {
	await SeasonModel.create({
		endsAt: new Date("2026-12-01T00:00:00Z"),
		frozenAt: FROZEN_AT,
		name: "Season 4",
		number: 4,
		players: 1200,
		startsAt: new Date("2026-11-01T00:00:00Z"),
		status: "frozen",
		...fields,
	});
}

let seq = 0;
async function player({
	badges = [] as { kind: "level15" | "top100"; label: string }[],
	optOut = [] as string[],
	placed = true,
	timezone = "UTC",
} = {}): Promise<string> {
	seq += 1;
	const address = `season-${seq}@example.test`;
	const userId = await makeUser(
		{},
		{ contactEmail: address, settings: { timezone } }
	);
	const steamId = (await profileOf(userId))?.steamId ?? "";
	await EmailAddressModel.create({
		address,
		optOut,
		userId,
		verifiedAt: new Date(),
	});
	if (placed) {
		await SeasonStandingModel.create({
			level: 21,
			rank: 87,
			season: 4,
			steamId,
			userId,
			xp: 41_250,
		});
	}
	await SeasonBadgeModel.insertMany(
		badges.map((badge) => ({ ...badge, season: 4, steamId, userId }))
	);
	return String(userId);
}

const mails = () => EmailOutboxModel.find({ kind: "season-result" }).lean();

beforeEach(async () => {
	await Promise.all([
		EmailAddressModel.deleteMany({}),
		EmailOutboxModel.deleteMany({}),
		SeasonBadgeModel.deleteMany({}),
		SeasonModel.deleteMany({}),
		SeasonStandingModel.deleteMany({}),
	]);
});

describe("season result emails", () => {
	test("one mail per player, with the final rank and badges", async () => {
		await season();
		const userId = await player({
			badges: [
				{ kind: "top100", label: "Season 4 top 100" },
				{ kind: "level15", label: "Season 4 level 15" },
			],
		});
		expect(await sendSeasonResultEmails({ now: UTC_NINE })).toEqual({
			due: 1,
			queued: 1,
			skipped: 0,
		});
		// The next runs of the job, and the next day, send nothing more.
		await sendSeasonResultEmails({ now: UTC_NINE });
		await sendSeasonResultEmails({ now: new Date("2026-12-02T09:00:00Z") });
		const rows = await mails();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			data: {
				badges: ["Season 4 top 100", "Season 4 level 15"],
				level: 21,
				name: "Season 4",
				number: 4,
				players: 1200,
				rank: 87,
				xp: 41_250,
			},
			idempotencyKey: `season-result:${userId}:4`,
		});
	});

	test("a mail that fails does not keep back the others (#6140)", async () => {
		await season();
		const players = [await player(), await player()];
		const armed = failOnCall(EmailOutboxModel, "create");
		try {
			await expect(sendSeasonResultEmails({ now: UTC_NINE })).rejects.toThrow(
				"1 season results could not be queued"
			);
		} finally {
			armed.restore();
		}
		expect(await mails()).toHaveLength(1);
		expect(await sendSeasonResultEmails({ now: UTC_NINE })).toMatchObject({
			queued: 1,
		});
		expect((await mails()).map((mail) => String(mail.userId)).sort()).toEqual(
			players.sort()
		);
	});

	test("what the job queues can be rendered", async () => {
		await season();
		await player();
		await sendSeasonResultEmails({ now: UTC_NINE });
		const [row] = await mails();
		const mail = renderEmail(
			"season-result",
			row?.data as Record<string, unknown>,
			SAMPLE_CONTEXT
		);
		expect(mail.subject).toBe("Season 4: you finished #87");
		expect(mail.text).toContain("1,200 players");
	});

	test("it goes out in the player's own daytime", async () => {
		await season();
		const singapore = await player({ timezone: "Asia/Singapore" });
		await player({ timezone: "America/New_York" });
		await sendSeasonResultEmails({ now: SG_NINE });
		expect((await mails()).map((m) => String(m.userId))).toEqual([singapore]);
		// 22:00 in Singapore, 09:00 in New York.
		await sendSeasonResultEmails({ now: new Date("2026-12-01T14:00:00Z") });
		expect(await mails()).toHaveLength(2);
	});

	test("nothing for a season that still runs or ended long ago", async () => {
		await season({ frozenAt: null, status: "active" });
		await player();
		await sendSeasonResultEmails({ now: UTC_NINE });
		await SeasonModel.updateOne(
			{ number: 4 },
			{
				$set: {
					frozenAt: new Date("2026-11-20T00:00:00Z"),
					status: "frozen",
				},
			}
		);
		await sendSeasonResultEmails({ now: UTC_NINE });
		expect(await mails()).toHaveLength(0);
	});

	test("nothing without a place, with recap mail off, or for a banned player", async () => {
		await season();
		await player({ placed: false });
		await player({ optOut: ["recap"] });
		const banned = await player();
		await UserModel.create({
			_id: new mongoose.Types.ObjectId(banned),
			banned: true,
			email: "banned@example.test",
			name: "Banned",
		});
		expect((await sendSeasonResultEmails({ now: UTC_NINE })).queued).toBe(0);
		expect(await mails()).toHaveLength(0);
	});
});
