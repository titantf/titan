// The ledger with XP: XP rows sit between the wallet rows in time order,
// filter and page like them, link to their source page, and the chart and
// the staff view read the same rows.
import { describe, expect, test } from "bun:test";

import type { LedgerChart, LedgerItem } from "@hype/contracts/ledger";
import type { CursorPage } from "@hype/contracts/pagination";
import {
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	XpEntryModel,
} from "@hype/db";
import { Hono } from "hono";

import {
	makeUser,
	type Oid,
	setupTestDb,
	testDbUrl,
} from "../../services/commerce/test-helpers";

process.env.DATABASE_URL = testDbUrl("ledger-xp");
process.env.JOBS_ENABLED = "false";
const { call, json } = await import("./hub-test-app");
const { onError } = await import("../../lib/http");
const { ledgerAdminRoutes } = await import("../admin/ledger");
const { grantProfileXp } = await import("../../services/core/grant-xp");

setupTestDb("ledger-xp");

const DAY = 86_400_000;
const NOW = Date.now();
const daysAgo = (days: number) => new Date(NOW - days * DAY);

/** The staff routes behind the same session stand-in as ./hub-test-app.ts. */
const admin = new Hono<import("../../lib/http").AppEnv>();
admin.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({
					id,
					name: "staff",
					role: c.req.header("x-test-role") ?? "user",
				} as never)
			: null
	);
	await next();
});
admin.route("/api/admin", ledgerAdminRoutes);
admin.onError(onError);
const staffGet = (path: string, as: Oid, role: string) =>
	admin.request(`/api/admin${path}`, {
		headers: { "x-test-role": role, "x-test-user": String(as) },
	});

/** Two credit rows and two XP rows, interleaved in time. */
async function seed(userId: Oid): Promise<void> {
	await LedgerEntryModel.insertMany([
		{
			balanceAfter: 500,
			createdAt: daysAgo(4),
			currency: "credits",
			delta: 500,
			reason: "coupon.redeem",
			userId,
		},
		{
			balanceAfter: 300,
			createdAt: daysAgo(2),
			currency: "credits",
			delta: -200,
			reason: "shop.purchase",
			userId,
		},
	]);
	await XpEntryModel.insertMany([
		{
			balanceAfter: 40,
			createdAt: daysAgo(3),
			delta: 40,
			reason: "farm.harvest",
			refId: String(new mongoose.Types.ObjectId()),
			refType: "FarmHarvest",
			userId,
		},
		{
			balanceAfter: 65,
			createdAt: daysAgo(1),
			delta: 25,
			reason: "inventory.use.exppack",
			userId,
		},
	]);
	await ProfileModel.updateOne(
		{ userId },
		{ $set: { credits: 300, score: 65 } }
	);
}

const ledger = async (as: Oid, query = "") =>
	json<CursorPage<LedgerItem>>(await call("GET", `/ledger${query}`, { as }));

describe("XP in the ledger", () => {
	test("XP and wallet rows come newest first, each with its currency", async () => {
		const a = await makeUser();
		await seed(a);
		const page = await ledger(a);
		expect(page.items.map((i) => [i.currency, i.delta])).toEqual([
			["xp", 25],
			["credits", -200],
			["xp", 40],
			["credits", 500],
		]);
		expect(page.items[0]?.text).toBe("Used an EXP pack");
		expect(page.items[2]?.href).toBe("/arcade/farm");
		expect(page.items[0]?.href).toBeNull();
	});

	test("the currency filter splits them; kind and dates apply to XP too", async () => {
		const a = await makeUser();
		await seed(a);
		const deltas = async (query: string) =>
			(await ledger(a, query)).items.map((i) => i.delta);
		expect(await deltas("?currency=xp")).toEqual([25, 40]);
		expect(await deltas("?currency=credits")).toEqual([-200, 500]);
		expect(await deltas("?kind=rewards")).toEqual([25, 40, 500]);
		expect(await deltas("?kind=shop")).toEqual([-200]);
		const from = encodeURIComponent(daysAgo(3.5).toISOString());
		const to = encodeURIComponent(daysAgo(1.5).toISOString());
		expect(await deltas(`?from=${from}&to=${to}`)).toEqual([-200, 40]);
	});

	test("pages run across both without gaps or repeats", async () => {
		const a = await makeUser();
		await seed(a);
		const seen: number[] = [];
		let cursor = "";
		for (let i = 0; i < 4; i += 1) {
			const q = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
			// biome-ignore lint/performance/noAwaitInLoops: each page needs the last cursor
			const page = await ledger(a, `?limit=1${q}`);
			seen.push(...page.items.map((x) => x.delta));
			cursor = page.nextCursor ?? "";
		}
		expect(seen).toEqual([25, -200, 40, 500]);
		expect(cursor).toBe("");
	});

	test("an XP grant writes its row with the score after it", async () => {
		const a = await makeUser();
		await ProfileModel.updateOne({ userId: a }, { $set: { score: 10 } });
		const session = await mongoose.startSession();
		try {
			await session.withTransaction(() =>
				grantProfileXp(a, 15, { reason: "fortune.map_reward" }, session)
			);
		} finally {
			await session.endSession();
		}
		const rows = await XpEntryModel.find({ userId: a }).lean();
		expect(rows.map((r) => [r.delta, r.balanceAfter, r.reason])).toEqual([
			[15, 25, "fortune.map_reward"],
		]);
	});
});

describe("GET /ledger/chart", () => {
	test("one point per day, ending at the balance; in and out per day", async () => {
		const a = await makeUser();
		await seed(a);
		const res = await call("GET", "/ledger/chart?currency=xp", { as: a });
		expect(res.status).toBe(200);
		const chart = await json<LedgerChart>(res);
		expect(chart.currency).toBe("xp");
		expect(chart.days).toHaveLength(30);
		expect(chart.days.at(-1)?.balance).toBe(65);
		expect(chart.days.reduce((n, d) => n + d.in, 0)).toBe(65);
		const credits = await json<LedgerChart>(
			await call("GET", "/ledger/chart", { as: a })
		);
		expect(credits.days.at(-1)?.balance).toBe(300);
		expect(credits.days.reduce((n, d) => n + d.out, 0)).toBe(200);
		expect(
			(await call("GET", "/ledger/chart?currency=nope", { as: a })).status
		).toBe(400);
	});

	test("a quiet window is flat at the balance", async () => {
		const a = await makeUser({ gems: 12 });
		const chart = await json<LedgerChart>(
			await call("GET", "/ledger/chart?currency=gems", { as: a })
		);
		expect(new Set(chart.days.map((d) => d.balance))).toEqual(new Set([12]));
	});
});

describe("staff ledger", () => {
	test("admins read any player's ledger and chart; others cannot", async () => {
		const [a, staff] = [await makeUser(), await makeUser()];
		await seed(a);
		expect((await staffGet(`/ledger/${a}`, staff, "mod")).status).toBe(403);
		const res = await staffGet(`/ledger/${a}?currency=xp`, staff, "admin");
		expect(res.status).toBe(200);
		const page = (await res.json()) as CursorPage<LedgerItem>;
		expect(page.items.map((i) => i.delta)).toEqual([25, 40]);
		// The farm page is the player's own: no staff link to it.
		expect(page.items.map((i) => i.href)).toEqual([null, null]);
		const chart = await staffGet(
			`/ledger/${a}/chart?currency=credits`,
			staff,
			"admin"
		);
		expect(((await chart.json()) as LedgerChart).days.at(-1)?.balance).toBe(
			300
		);
		expect((await staffGet("/ledger/not-an-id", staff, "admin")).status).toBe(
			400
		);
	});
});
