// HTTP tests for /api/secret-santa/admin: the role matrix of every staff
// route, the schedule and minimum rules, lifting a ban, cancelling (every
// wrapped parcel returns), and the numbers the player docs quote.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	SANTA_BAN_YEARS,
	SANTA_CARD_MAX,
	SANTA_GIFT_MAX_ITEMS,
	SANTA_MIN_LEVEL,
	SANTA_MIN_PLAY_HOURS,
	SANTA_MIN_PLAYERS,
	SANTA_OPEN_DAYS,
	SANTA_WISH_MAX,
} from "@hype/contracts/secret-santa";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../testing/db";
// Type-only: erased, so the harness loads after the environment is set.
import type { TestUser } from "./secret-santa/test-harness";

const CANCELLED_LOG_RE = /cancelled Secret Santa 2026/u;

const BAN_LIFTED_LOG_RE = /lifted the Secret Santa ban/u;

const SHA256_HEX_RE = /^[0-9a-f]{64}$/u;

const ITEM_MINIMUM_LOG_RE = /item minimum/u;

const SCHEDULE_LOG_RE = /Secret Santa 2026 schedule/u;

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	InventoryItemModel,
	mongoose,
	SecretSantaBanModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
	ServerLogModel,
} = await import("@hype/db");
const { eventId, giveItems, inOrder, makeEventAt, makeUser, moveTo, santa } =
	await import("./secret-santa/test-harness");
const { runDeadline } = await import("../services/secret-santa/deadline");
const { runMatch } = await import("../services/secret-santa/matching");
const { SANTA_MIN_ITEM_VALUE_CENTS } = await import(
	"../services/secret-santa/common"
);

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);
beforeEach(async () => {
	await clearTestDatabase();
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

const REASON = { reason: "Checked with the owner" };
const ANY_ID = "0123456789abcdef01234567";
const inDays = (days: number) =>
	new Date(Date.now() + days * 86_400_000).toISOString();

/** Three players matched and wrapped (2 items each); the event is in `wrap`. */
async function wrappedTrio(): Promise<TestUser[]> {
	await makeEventAt("signup");
	const players = [await makeUser(), await makeUser(), await makeUser()];
	await inOrder(players, (p) =>
		santa("PUT", "/entry", p, { body: { likes: [], wish: "" } })
	);
	await moveTo("confirm");
	await inOrder(players, (p) => santa("POST", "/entry/confirm", p));
	await moveTo("wrap");
	await runMatch(await eventId(), new Date());
	await inOrder(players.slice(0, 2), async (p) => {
		const res = await santa("PUT", "/gift", p, {
			body: { card: "", items: await giveItems(p, 2), paper: "kraft" },
		});
		expect(res.status).toBe(200);
	});
	return players;
}

describe("role matrix", () => {
	test("each staff route answers only to its role", async () => {
		await makeEventAt("signup");
		const users = {
			admin: await makeUser("admin"),
			mod: await makeUser("mod"),
			root: await makeUser("root"),
			user: await makeUser("user"),
		};
		// [method, path, body, status for user, mod, admin, root]
		const matrix = [
			["GET", "/admin/overview", undefined, 403, 200, 200, 200],
			["GET", "/admin/grinches", undefined, 403, 200, 200, 200],
			["GET", `/admin/threads/${ANY_ID}`, undefined, 403, 404, 404, 404],
			["POST", `/admin/bans/${ANY_ID}/lift`, REASON, 403, 403, 404, 404],
			["POST", "/admin/events", { ...REASON, year: 2026 }, 403, 403, 403, 409],
			[
				"PATCH",
				"/admin/schedule",
				// In the sign-up fixture parcels open in 9 days; half a day later is still in order.
				{ ...REASON, opensAt: inDays(9.5) },
				403,
				403,
				403,
				200,
			],
			[
				"PATCH",
				"/admin/minimum",
				{ ...REASON, minItemValueCents: 700 },
				403,
				403,
				403,
				200,
			],
			["POST", "/admin/cancel", REASON, 403, 403, 403, 200],
		] as const;
		await inOrder(matrix, async ([method, path, body, ...expected]) => {
			expect((await santa(method, path, null, { body })).status).toBe(401);
			const got: number[] = [];
			await inOrder(
				[users.user, users.mod, users.admin, users.root],
				async (user) => {
					got.push((await santa(method, path, user, { body })).status);
				}
			);
			expect({ got, path }).toEqual({ got: [...expected], path });
		});
		// Staff mutations need a reason and an Idempotency-Key.
		const again = await makeUser("root");
		expect(
			(await santa("POST", "/admin/cancel", again, { body: {} })).status
		).toBe(400);
		const noKey = await santa("POST", "/admin/cancel", again, {
			body: REASON,
			key: null,
		});
		expect(noKey.json.error.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
	});
});

describe("schedule and minimum (root)", () => {
	test("a time can change until it has passed, in order, and the change is logged", async () => {
		await makeEventAt("confirm");
		const root = await makeUser("root");
		const patch = (body: Record<string, unknown>) =>
			santa("PATCH", "/admin/schedule", root, { body: { ...REASON, ...body } });
		const overview = await santa("GET", "/admin/overview", root);
		expect(overview.json.editable).toEqual([
			"confirmClosesAt",
			"giftDeadlineAt",
			"finalAt",
			"opensAt",
			"deliverAt",
		]);
		expect(overview.json.seed).toBeNull();
		// Sign-ups already closed.
		expect((await patch({ signupClosesAt: inDays(1) })).json.error.code).toBe(
			"STAGE_STARTED"
		);
		expect((await patch({ confirmClosesAt: inDays(-1) })).json.error.code).toBe(
			"STAGE_IN_PAST"
		);
		expect((await patch({ giftDeadlineAt: inDays(0.5) })).json.error.code).toBe(
			"SCHEDULE_ORDER"
		);
		expect((await patch({ opensAt: "25 Dec" })).status).toBe(400);
		const to = inDays(2);
		expect((await patch({ confirmClosesAt: to })).status).toBe(200);
		const event = await SecretSantaEventModel.findOne({ year: 2026 }).lean();
		expect(event?.confirmClosesAt.toISOString()).toBe(to);
		const log = await ServerLogModel.findOne({
			message: SCHEDULE_LOG_RE,
		}).lean();
		expect(log?.message).toContain("Confirmation closes, players are matched");
		expect(log?.message).toContain("Checked with the owner");
	});

	test("the minimum: free until sign-ups close, then only down, fixed after the deadline", async () => {
		await makeEventAt("signup");
		const root = await makeUser("root");
		const set = (cents: unknown) =>
			santa("PATCH", "/admin/minimum", root, {
				body: { ...REASON, minItemValueCents: cents },
			});
		expect((await set(900)).status).toBe(200);
		expect((await set(-1)).status).toBe(400);
		expect((await set(12.5)).status).toBe(400);
		expect((await set(10_000_001)).status).toBe(400);
		await moveTo("wrap");
		expect((await set(901)).json.error.code).toBe("MINIMUM_ONLY_DOWN");
		expect((await set(600)).status).toBe(200);
		expect(
			(await santa("GET", "/state", null)).json.event.minItemValueCents
		).toBe(600);
		await moveTo("final");
		expect((await set(100)).json.error.code).toBe("GIFT_CLOSED");
		expect(
			await ServerLogModel.countDocuments({ message: ITEM_MINIMUM_LOG_RE })
		).toBe(2);
	});

	test("root creates next year's event with the default schedule", async () => {
		const root = await makeUser("root");
		const created = await santa("POST", "/admin/events", root, {
			body: { ...REASON, year: 2031 },
		});
		expect(created.status).toBe(201);
		const event = await SecretSantaEventModel.findOne({ year: 2031 }).lean();
		expect(event?.signupOpensAt.toISOString()).toBe("2031-12-01T00:00:00.000Z");
		expect(event?.opensAt.toISOString()).toBe("2031-12-25T00:00:00.000Z");
		expect(event?.minItemValueCents).toBe(SANTA_MIN_ITEM_VALUE_CENTS);
		const twice = await santa("POST", "/admin/events", root, {
			body: { ...REASON, year: 2031 },
		});
		expect(twice.json.error.code).toBe("EVENT_EXISTS");
	});
});

describe("grinches and cancel", () => {
	test("the grinch list, lifting a ban (admin, logged)", async () => {
		const players = await wrappedTrio();
		const grinch = players[2] as TestUser;
		await moveTo("final");
		await runDeadline(await eventId(), new Date());
		const admin = await makeUser("admin");
		const banned = await santa("GET", "/state", grinch);
		expect(banned.json.viewer.entry.state).toBe("grinch");
		expect(banned.json.viewer.banUntil).not.toBeNull();
		expect(banned.json.viewer.incoming).toBeNull();
		expect(banned.json.viewer.eligibility.missing[0].code).toBe("GRINCH_BAN");
		const list = await santa("GET", "/admin/grinches", admin);
		expect(list.json.total).toBe(1);
		expect(list.json.items[0]).toMatchObject({
			liftedAt: null,
			name: grinch.name,
			steamId: grinch.steamId,
			year: 2026,
		});
		const overview = await santa("GET", "/admin/overview", admin);
		expect(overview.json.numbers).toMatchObject({
			grinches: 1,
			matched: 3,
			wrapped: 2,
		});
		expect(overview.json.seed).toMatch(SHA256_HEX_RE);
		const lift = (body: unknown) =>
			santa("POST", `/admin/bans/${list.json.items[0].id}/lift`, admin, {
				body,
			});
		expect((await lift({ reason: "x" })).status).toBe(400);
		expect((await lift({ reason: "Outage on the last day" })).status).toBe(200);
		expect((await lift({ reason: "Outage on the last day" })).status).toBe(404);
		expect(await SecretSantaBanModel.countDocuments({ liftedAt: null })).toBe(
			0
		);
		expect(
			(await santa("GET", "/state", grinch)).json.viewer.banUntil
		).toBeNull();
		const log = await ServerLogModel.findOne({
			message: BAN_LIFTED_LOG_RE,
		}).lean();
		expect(log?.message).toContain(grinch.steamId);
		expect(log?.message).toContain("Outage on the last day");
	});

	test("cancel returns every wrapped parcel to its giver", async () => {
		const players = await wrappedTrio();
		const root = await makeUser("root");
		const before = await InventoryItemModel.countDocuments({});
		expect(before).toBe(0);
		const cancelled = await santa("POST", "/admin/cancel", root, {
			body: { reason: "Catalogue prices were wrong" },
		});
		expect(cancelled.status).toBe(200);
		expect(cancelled.json).toEqual({ returned: 2 });
		expect(
			await SecretSantaParcelModel.countDocuments({ state: "wrapped" })
		).toBe(0);
		await inOrder(players.slice(0, 2), async (p) => {
			expect(await InventoryItemModel.countDocuments({ userId: p.id })).toBe(2);
			const state = await santa("GET", "/state", p);
			expect(state.json.event.stage).toBe("cancelled");
			expect(state.json.event.cancelReason).toBe("Catalogue prices were wrong");
			expect(state.json.viewer.outgoing.returnedReason).toBe("cancelled");
		});
		const second = await santa("POST", "/admin/cancel", root, { body: REASON });
		expect(second.json.error.code).toBe("EVENT_CANCELLED");
		const log = await ServerLogModel.findOne({
			message: CANCELLED_LOG_RE,
		}).lean();
		expect(log?.message).toContain("Catalogue prices were wrong");
	});
});

describe("player docs", () => {
	test("the numbers on the docs page are the ones in the code", () => {
		const page = readFileSync(
			join(
				import.meta.dir,
				"../../../fumadocs/content/docs/community/secret-santa.mdx"
			),
			"utf8"
		);
		for (const fact of [
			`level ${SANTA_MIN_LEVEL}`,
			`${SANTA_MIN_PLAY_HOURS} hours`,
			`up to ${SANTA_GIFT_MAX_ITEMS} items`,
			`${SANTA_BAN_YEARS} years`,
			`${SANTA_WISH_MAX} characters`,
			`${SANTA_CARD_MAX} characters`,
			`fewer than ${SANTA_MIN_PLAYERS} players`,
			`${SANTA_OPEN_DAYS} days`,
			"1 December",
			"11 December",
			"12 December",
			"21 December",
			"23 December",
			"25 December",
			"00:00 UTC",
		]) {
			expect(page).toContain(fact);
		}
	});
});
