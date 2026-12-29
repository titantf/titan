// bun test apps/server/src/services/support/eligibility.test.ts
// Staff application eligibility (#500) and the staff preview dry run (#1360):
// the checklist comes from real data, an ineligible submit is refused and
// stores nothing, "view as" is for staff only and a dry run never writes.
// Runs against the local replica set in a throwaway database, like
// hero-application.test.ts.
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { TITAN_FOUNDED } from "@hype/contracts/flair-titan-birthday";
import { questionsOf } from "@hype/contracts/staff-application-questions";
import { ELIGIBILITY_RULES } from "@hype/contracts/staff-eligibility";
import {
	AdminXpEventModel,
	ApplicationThreadModel,
	BanModel,
	mongoose,
	ProfileModel,
	RoleGrantModel,
	ServerConnectModel,
	StaffApplicationModel,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { makeEligible, makeModeratorRecord } from "./eligibility-test-kit";
import { SupportError } from "./errors";
import {
	applicationOverview,
	dryRunApplication,
	type StaffApplicationInput,
	submitStaffApplication,
} from "./submissions";
import {
	type EligibilitySignals,
	eligibilityFor,
	evaluate,
} from "./submissions/eligibility";
import type { Actor } from "./tickets";

const DB_URL = process.env.SUPPORT_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
const DAY = 86_400_000;
setDefaultTimeout(60_000);

let seq = 0;
/** A player `days` old with a user row; `eligible` seeds the full record. */
async function player({
	days = 365,
	eligible = false,
	email,
	role = "user",
}: {
	days?: number;
	eligible?: boolean;
	email?: string;
	role?: string;
} = {}): Promise<Actor> {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = `7656119800300${String(seq).padStart(4, "0")}`;
	await Promise.all([
		ProfileModel.create({
			joinedAt: new Date(Date.now() - days * DAY),
			name: `E${seq}`,
			steamId,
			userId,
		}),
		UserModel.create({
			_id: userId,
			email: email ?? `${steamId}@steam.invalid`,
			name: `E${seq}`,
			steamId,
		}),
	]);
	if (eligible) {
		await makeEligible(userId.toHexString(), steamId);
	}
	return { name: `E${seq}`, role, steamId, userId: userId.toHexString() };
}

const modInput = (): StaffApplicationInput => ({
	answers: Object.fromEntries(
		questionsOf("moderator").map((q) => [q.key, `answer to ${q.key}`])
	),
	availability: {
		english: 70,
		stopWeekdays: "22:00",
		stopWeekends: "23:00",
		weekdays: "18:00",
		weekends: "10:00",
	},
	listed: false,
	pitch: "",
});

const code = async (p: Promise<unknown>) => {
	try {
		await p;
		return null;
	} catch (e) {
		return e instanceof SupportError ? e.code : String(e);
	}
};

const stored = async (userId: string) => ({
	applications: await StaffApplicationModel.countDocuments({ userId }),
	tickets: await ApplicationThreadModel.countDocuments({}),
});

beforeAll(async () => {
	process.env.NODE_ENV = "test";
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[
			ProfileModel,
			StaffApplicationModel,
			ApplicationThreadModel,
			UserModel,
			ServerConnectModel,
			BanModel,
		].map((m) => m.createIndexes())
	);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

const known = { email: null, nickname: "X", steamProfile: null };
const signals = (
	over: Partial<EligibilitySignals> = {}
): EligibilitySignals => ({
	accountDays: 400,
	activeBan: false,
	activeDays: 20,
	daysSinceBan: null,
	discord: true,
	hours: 500,
	known,
	level: 60,
	staffCases: 5,
	staffDays: 200,
	...over,
});

describe("the checklist", () => {
	test("lists only what each position asks for, in order", () => {
		expect(evaluate("moderator", signals()).checks.map((c) => c.key)).toEqual([
			"hours",
			"activeDays",
			"level",
			"accountDays",
			"discord",
			"cleanRecord",
		]);
		expect(evaluate("hero", signals()).checks.map((c) => c.key)).not.toContain(
			"discord"
		);
		expect(
			evaluate("card-designer", signals()).checks.map((c) => c.key)
		).toEqual(["cleanRecord"]);
	});

	test("each missed number fails its own check and the whole result", () => {
		const need = ELIGIBILITY_RULES.moderator;
		const r = evaluate(
			"moderator",
			signals({ hours: (need.hours ?? 0) - 1, level: need.level })
		);
		expect(r.eligible).toBe(false);
		const hours = r.checks.find((c) => c.key === "hours");
		expect(hours?.met).toBe(false);
		expect(hours?.detail).toContain("1 hour to go");
		expect(r.checks.find((c) => c.key === "level")?.met).toBe(true);
		expect(evaluate("moderator", signals()).eligible).toBe(true);
	});

	test("an active ban fails every position; an old ban only the strict ones", () => {
		for (const p of ["moderator", "admin", "hero", "card-designer"] as const) {
			expect(evaluate(p, signals({ activeBan: true })).eligible).toBe(false);
		}
		const old = signals({ daysSinceBan: 40 });
		expect(evaluate("hero", old).eligible).toBe(true);
		expect(evaluate("moderator", old).eligible).toBe(false);
		expect(evaluate("card-designer", old).eligible).toBe(true);
	});
});

describe("admin comes after moderator (#1509)", () => {
	const missed = (over: Partial<EligibilitySignals>) =>
		evaluate("admin", signals(over))
			.checks.filter((c) => !c.met)
			.map((c) => c.key);
	const need = ELIGIBILITY_RULES.admin;

	test("the moderator's record comes first, then the player's", () => {
		expect(evaluate("admin", signals()).checks.map((c) => c.key)).toEqual([
			"moderatorDays",
			"staffCases",
			"hours",
			"activeDays",
			"level",
			"accountDays",
			"discord",
			"cleanRecord",
		]);
		expect(evaluate("admin", signals()).eligible).toBe(true);
	});

	test("each line fails on its own", () => {
		expect(missed({ staffDays: (need.moderatorDays ?? 0) - 1 })).toEqual([
			"moderatorDays",
		]);
		expect(missed({ staffCases: (need.staffCases?.cases ?? 0) - 1 })).toEqual([
			"staffCases",
		]);
		expect(missed({ level: (need.level ?? 0) - 1 })).toEqual(["level"]);
	});

	test("a player who is not a moderator is told so", () => {
		const check = evaluate(
			"admin",
			signals({ staffCases: 0, staffDays: null })
		).checks.find((c) => c.key === "moderatorDays");
		expect(check?.met).toBe(false);
		expect(check?.detail).toContain("Admin comes after Moderator");
	});

	test("a moderator with the record can apply, a new one cannot", async () => {
		const ready = await player({ eligible: true, role: "mod" });
		await makeModeratorRecord(ready.userId, ready.steamId as string);
		expect((await eligibilityFor(ready, "admin")).eligible).toBe(true);

		const fresh = await player({ eligible: true, role: "mod" });
		await makeModeratorRecord(fresh.userId, fresh.steamId as string, {
			days: 10,
		});
		expect(await code(submitStaffApplication(fresh, "admin", modInput()))).toBe(
			"NOT_ELIGIBLE"
		);
	});

	test("an old Titan+ grant is not time as a moderator", async () => {
		const mod = await player({ eligible: true, role: "mod" });
		await RoleGrantModel.collection.insertOne({
			createdAt: new Date(Date.now() - 400 * DAY),
			flags: "ro",
			steamId: mod.steamId,
		});
		const check = (await eligibilityFor(mod, "admin")).checks.find(
			(c) => c.key === "moderatorDays"
		);
		expect(check).toMatchObject({ have: 0, met: false });
	});

	test("old cases and cases taken back do not count", async () => {
		const mod = await player({ eligible: true, role: "mod" });
		await makeModeratorRecord(mod.userId, mod.steamId as string);
		const have = async () =>
			(await eligibilityFor(mod, "admin")).checks.find(
				(c) => c.key === "staffCases"
			)?.have;
		const before = (await have()) ?? 0;
		const row = (n: string, over: object) => ({
			key: `appeal:${mod.userId}-${n}:grant`,
			kind: "grant" as const,
			source: "appeal" as const,
			sourceId: `${mod.userId}-${n}`,
			userId: mod.userId,
			xp: 10,
			...over,
		});
		await AdminXpEventModel.insertMany([
			row("old", { createdAt: new Date(Date.now() - 45 * DAY) }),
			row("back", { revokedAt: new Date() }),
		]);
		expect(await have()).toBe(before);
	});
});

describe("eligibility from real data", () => {
	test("a new account fails and cannot submit; nothing is stored", async () => {
		const user = await player({ days: 2 });
		const e = await eligibilityFor(user, "moderator");
		expect(e.eligible).toBe(false);
		expect(e.checks.every((c) => !c.met || c.key === "cleanRecord")).toBe(true);
		const before = await stored(user.userId);
		expect(
			await code(submitStaffApplication(user, "moderator", modInput()))
		).toBe("NOT_ELIGIBLE");
		expect(await stored(user.userId)).toEqual(before);
	});

	test("a full record passes, submits, and fills in what is known", async () => {
		const user = await player({ eligible: true, email: "real@example.com" });
		const e = await eligibilityFor(user, "moderator");
		expect(e.eligible).toBe(true);
		expect(e.known.email).toBe("real@example.com");
		expect(e.known.nickname).toBe(user.name);
		expect(e.known.steamProfile).toBe(
			`https://steamcommunity.com/profiles/${user.steamId}`
		);
		const res = await submitStaffApplication(user, "moderator", modInput());
		expect(res.number).toBeGreaterThan(0);
	});

	test("a first-generation account without a join date is old, not new", async () => {
		const user = await player({ days: 0, eligible: true });
		const age = async () =>
			(await eligibilityFor(user, "moderator")).checks.find(
				(c) => c.key === "accountDays"
			);
		expect((await age())?.met).toBe(false);
		await ProfileModel.collection.updateOne(
			{ userId: new mongoose.Types.ObjectId(user.userId) },
			{ $set: { legacyId: 7 }, $unset: { joinedAt: "" } }
		);
		expect((await age())?.met).toBe(true);
		expect((await age())?.have).toBeGreaterThan(3000);
		// The import's zero date and a date from before Titan are no date (#1826).
		for (const joinedAt of [new Date(0), new Date("2014-05-01T00:00:00Z")]) {
			// biome-ignore lint/performance/noAwaitInLoops: one stored date after the other
			await ProfileModel.collection.updateOne(
				{ userId: new mongoose.Types.ObjectId(user.userId) },
				{ $set: { joinedAt } }
			);
			const have = (await age())?.have;
			expect(have).toBeGreaterThan(3000);
			expect(have).toBeLessThan((Date.now() - TITAN_FOUNDED) / DAY);
		}
	});

	test("Steam's placeholder email is never offered as an answer", async () => {
		const user = await player();
		expect((await eligibilityFor(user, "moderator")).known.email).toBeNull();
	});

	test("days played counts distinct days, not joins", async () => {
		const user = await player();
		// Noon UTC: a minute later is still the same day, also in a run at midnight.
		const at = (Math.floor(Date.now() / DAY) - 2 + 0.5) * DAY;
		await ServerConnectModel.insertMany([
			{ createdAt: new Date(at), steamId: user.steamId },
			{ createdAt: new Date(at + 60_000), steamId: user.steamId },
			{ createdAt: new Date(at - DAY), steamId: user.steamId },
			{ createdAt: new Date(Date.now() - 90 * DAY), steamId: user.steamId },
		]);
		const e = await eligibilityFor(user, "moderator");
		expect(e.checks.find((c) => c.key === "activeDays")?.have).toBe(2);
	});

	test("a lifted ban no longer counts; a recent one does", async () => {
		const user = await player({ eligible: true });
		await BanModel.create({
			createdAt: new Date(Date.now() - 5 * DAY),
			expiresAt: new Date(Date.now() + 5 * DAY),
			revokedAt: new Date(),
			steamId: user.steamId as string,
		});
		expect((await eligibilityFor(user, "moderator")).eligible).toBe(true);
		await BanModel.create({
			createdAt: new Date(Date.now() - 10 * DAY),
			expiresAt: new Date(Date.now() - 9 * DAY),
			steamId: user.steamId as string,
		});
		const e = await eligibilityFor(user, "moderator");
		expect(e.checks.find((c) => c.key === "cleanRecord")?.met).toBe(false);
		expect((await eligibilityFor(user, "card-designer")).eligible).toBe(true);
	});

	test("the overview counts met requirements per position", async () => {
		const user = await player({ eligible: true });
		const { positions } = await applicationOverview(user);
		expect(positions.moderator.eligibility).toEqual({
			eligible: true,
			met: 6,
			total: 6,
		});
		const fresh = await applicationOverview(await player({ days: 1 }));
		expect(fresh.positions.moderator.eligibility.eligible).toBe(false);
	});
});

describe("staff preview", () => {
	test("view as is for staff only; players always get their own account", async () => {
		const user = await player({ days: 1 });
		expect((await eligibilityFor(user, "moderator", "eligible")).eligible).toBe(
			false
		);
		expect((await eligibilityFor(user, "moderator", "eligible")).viewAs).toBe(
			null
		);
		const mod = await player({ role: "mod" });
		const asEligible = await eligibilityFor(mod, "moderator", "eligible");
		expect(asEligible.eligible).toBe(true);
		expect(asEligible.viewAs).toBe("eligible");
		const asIneligible = await eligibilityFor(mod, "admin", "ineligible");
		expect(asIneligible.eligible).toBe(false);
		expect(asIneligible.checks.some((c) => c.met)).toBe(false);
	});

	test("a dry run is staff only and never stores anything", async () => {
		const user = await player({ eligible: true });
		expect(await code(dryRunApplication(user, "moderator", null))).toBe(
			"FORBIDDEN"
		);
		const mod = await player({ role: "mod" });
		const before = await stored(mod.userId);
		const pass = await dryRunApplication(mod, "moderator", "eligible");
		expect(pass).toMatchObject({ block: null, saved: false });
		const fail = await dryRunApplication(mod, "moderator", "ineligible");
		expect(fail.block).toContain("You don't meet every requirement yet");
		expect(await stored(mod.userId)).toEqual(before);
		// The real submit still refuses staff for a staff role.
		expect(
			await code(submitStaffApplication(mod, "moderator", modInput()))
		).toBe("FORBIDDEN");
	});
});
