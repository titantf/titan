// The staff home's action numbers (GET /api/admin/overview/series, #1333):
// one staff action counts once, and what the site posts itself is not one.
//   cd apps/server && bun test src/routes/admin/overview.routes.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AdminOverviewSeries } from "@hype/contracts/admin-overview";

import {
	type Cast,
	call,
	db,
	inDays,
	makeUser,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-people-harness";

// After the harness: it sets the test environment first.
const { adminXpForAppeal } = await import("../../services/admin-xp/hooks-bans");
const { adminXpForCommAction } = await import(
	"../../services/admin-xp/hooks-comms"
);
const { SITE_AUTHOR_ID } = await import("../../services/support/people");

const oid = (id?: string) => new db.mongoose.Types.ObjectId(id);
const yesterday = inDays(-1);

let cast: Cast;
let series: AdminOverviewSeries;

/** An appeal of the player, decided by these staff members. */
const decided = (voters: TestUser[], decider: TestUser | null = null) =>
	adminXpForAppeal({
		at: yesterday,
		caseId: String(oid()),
		deciderId: decider?.id ?? null,
		outcome: "upheld",
		player: {
			name: cast.member.name,
			steamId: cast.member.steamId,
			userId: cast.member.id,
		},
		voterIds: voters.map((v) => v.id),
	});

const comm = (action: "gag" | "mute" | "silence") =>
	adminXpForCommAction({
		action,
		actorId: cast.mod.id,
		at: yesterday,
		eventId: String(oid()),
		targetSteamId: cast.member.steamId,
		where: "Titan #1",
	});

const reply = (author: unknown, staff = true) => ({
	createdAt: yesterday,
	message: "Hello",
	staff,
	userId: oid(String(author)),
});

beforeAll(async () => {
	cast = await setUpCast();
	const { admin, member, mod } = cast;
	// One appeal three people voted on, one decided by a single person.
	await decided([mod, admin, await makeUser("mod")]);
	await decided([], mod);
	await comm("silence");
	await comm("mute");
	await comm("gag");
	const [ticketId, appealId] = [oid(), oid()];
	await db.SupportReplyModel.create([
		{ ...reply(mod.id), ticketId },
		{ ...reply(member.id, false), ticketId },
		// The closing note of a ticket nobody wrote on for 12 months.
		{ ...reply(SITE_AUTHOR_ID), ticketId },
	]);
	await db.BanAppealMessageModel.create([
		{ ...reply(admin.id), appealId },
		// "Staff reviewed your appeal and …", posted with the decision.
		{ ...reply(SITE_AUTHOR_ID), appealId },
	]);
	const res = await call("GET", "/api/admin/overview/series?range=7d", {
		user: mod,
	});
	expect(res.status).toBe(200);
	series = (await res.json()) as AdminOverviewSeries;
}, 120_000);
afterAll(tearDown);

const total = (kind: "appeal" | "mute" | "ticket") =>
	series.actionsDaily.reduce((n, day) => n + day[kind], 0);

describe("staff actions on the staff home", () => {
	test("an appeal counts once, however many voted on it", async () => {
		// The ledger keeps a row for each person who decided.
		const rows = await db.AdminXpEventModel.countDocuments({
			source: "appeal",
		});
		expect(rows).toBe(4);
		expect(total("appeal")).toBe(2);
	});

	test("a silence counts once, a mute and a gag of their own each", () => {
		expect(total("mute")).toBe(3);
	});

	test("only replies people wrote are staff replies", () => {
		expect(total("ticket")).toBe(2);
	});

	test("the number above the chart is their sum", () => {
		expect(series.staffActions).toEqual({ previous: null, value: 7 });
	});
});
