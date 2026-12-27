// The ledger's honesty: history from before the ledger shows as one
// "Before history started" row per currency, each balance is checked against
// the sum of its rows (one player, and every player at night), and staff see
// who made an admin change and why.
import { describe, expect, test } from "bun:test";

import type { LedgerItem } from "@hype/contracts/ledger";
import type { LedgerCheck, LedgerCheckRun } from "@hype/contracts/ledger-check";
import type { CursorPage } from "@hype/contracts/pagination";
import {
	LedgerCheckRunModel,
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

process.env.DATABASE_URL = testDbUrl("ledger-check");
process.env.JOBS_ENABLED = "false";
const { call, json } = await import("./hub-test-app");
const { onError } = await import("../../lib/http");
const { ledgerAdminRoutes } = await import("../admin/ledger");
const { checkLine, runLedgerCheck } = await import(
	"../../services/commerce/ledger-check"
);
const { openingsForPage } = await import(
	"../../services/commerce/ledger-opening"
);
const { staffSentence } = await import("../../services/commerce/ledger-text");

setupTestDb("ledger-check");

const DAY = 86_400_000;
const NOW = Date.now();
const daysAgo = (days: number) => new Date(NOW - days * DAY);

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
const staff = (
	path: string,
	as: Oid,
	role = "admin",
	method: "GET" | "POST" = "GET"
) =>
	admin.request(`/api/admin${path}`, {
		headers: {
			"x-test-role": role,
			"x-test-user": String(as),
			...(method === "POST" ? { "Idempotency-Key": crypto.randomUUID() } : {}),
		},
		method,
	});

/** 1,000 gems from before the ledger, then +200 and −50 in it. */
async function seed(userId: Oid): Promise<void> {
	await LedgerEntryModel.insertMany([
		{
			balanceAfter: 1200,
			createdAt: daysAgo(3),
			currency: "gems",
			delta: 200,
			reason: "coupon.redeem",
			userId,
		},
		{
			balanceAfter: 1150,
			createdAt: daysAgo(1),
			currency: "gems",
			delta: -50,
			reason: "shop.purchase",
			userId,
		},
	]);
	await ProfileModel.updateOne({ userId }, { $set: { gems: 1150 } });
}

const ledger = async (as: Oid, query = "") =>
	json<CursorPage<LedgerItem>>(await call("GET", `/ledger${query}`, { as }));

describe("Before history started", () => {
	test("one row per currency, just before its first row, never a guessed source", async () => {
		const a = await makeUser();
		await seed(a);
		const page = await ledger(a, "?currency=gems");
		expect(page.items.map((i) => [i.delta, i.balanceAfter])).toEqual([
			[-50, 1150],
			[200, 1200],
			[1000, 1000],
		]);
		const opening = page.items.at(-1);
		expect(opening?.text).toBe("Before history started");
		expect(opening?.href).toBeNull();
		expect(opening?.group).toBe("other");
		expect(Date.parse(opening?.createdAt ?? "")).toBe(daysAgo(3).getTime() - 1);
	});

	test("a balance with no rows at all is its own opening row", async () => {
		const a = await makeUser({ credits: 900 });
		const page = await ledger(a);
		expect(page.items.map((i) => [i.currency, i.delta, i.text])).toEqual([
			["credits", 900, "Before history started"],
		]);
	});

	test("with no row of its own it sits just before the wallet's first row", async () => {
		await seed(await makeUser());
		const b = await makeUser({ credits: 500, gems: 70 });
		const { items } = await ledger(b);
		expect(items.map((i) => `${i.currency} ${i.delta}`).sort()).toEqual([
			"credits 500",
			"gems 70",
		]);
		for (const opening of items) {
			expect(Date.parse(opening.createdAt)).toBe(daysAgo(3).getTime() - 1);
		}
	});

	test("an empty ledger puts it at the read time", async () => {
		const b = await makeUser();
		await ProfileModel.updateOne({ userId: b }, { $set: { score: 900 } });
		const before = Date.now();
		const [opening] = (await ledger(b, "?currency=xp")).items;
		expect(opening?.delta).toBe(900);
		expect(Date.parse(opening?.createdAt ?? "")).toBeGreaterThanOrEqual(before);
	});

	test("it pages once, sits under Other, and stays out of other kinds", async () => {
		const a = await makeUser();
		await seed(a);
		const seen: number[] = [];
		let cursor = "";
		for (let i = 0; i < 4 && (i === 0 || cursor); i += 1) {
			const q = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
			// biome-ignore lint/performance/noAwaitInLoops: each page needs the last cursor
			const page = await ledger(a, `?currency=gems&limit=1${q}`);
			seen.push(...page.items.map((x) => x.delta));
			cursor = page.nextCursor ?? "";
		}
		expect(seen).toEqual([-50, 200, 1000]);
		expect((await ledger(a, "?kind=shop")).items.map((i) => i.delta)).toEqual([
			-50,
		]);
		expect((await ledger(a, "?kind=other")).items.map((i) => i.delta)).toEqual([
			1000,
		]);
	});

	test("an empty wallet has no opening row", async () => {
		const a = await makeUser();
		expect((await ledger(a)).items).toEqual([]);
	});
});

describe("openingsForPage", () => {
	const at = (days: number) => ({
		amount: 1,
		at: daysAgo(days),
		currency: "gems" as const,
		hasRows: true,
	});
	test("each opening lands on exactly one page", () => {
		const openings = [at(5), at(2)];
		const first = openingsForPage(openings, { oldestOnPage: daysAgo(3) });
		const second = openingsForPage(openings, { before: daysAgo(3) });
		expect(first.map((o) => o.at)).toEqual([daysAgo(2)]);
		expect(second.map((o) => o.at)).toEqual([daysAgo(5)]);
	});
});

describe("checkLine", () => {
	const totals = (opening: number, sum: number, last: number) => ({
		currency: "gems" as const,
		last,
		opening,
		rows: 2,
		sum,
		userId: new mongoose.Types.ObjectId(),
	});
	test("matches when the opening plus the rows is the balance", () => {
		expect(checkLine("gems", 1150, totals(1000, 150, 1150)).ok).toBe(true);
		expect(checkLine("gems", 40, undefined)).toMatchObject({
			ledger: 40,
			ok: true,
			rows: 0,
		});
	});
	test("a change outside the ledger is flagged", () => {
		expect(checkLine("gems", 1500, totals(1000, 150, 1150))).toMatchObject({
			ledger: 1150,
			ok: false,
		});
		// The rows disagree with each other even though the newest matches.
		expect(checkLine("gems", 1150, totals(1000, 100, 1150)).ok).toBe(false);
	});
	test("a fraction of an XP from an old score is no difference (#1556)", () => {
		// 16,000.1 + 312 adds up to 16312.1 only up to rounding noise.
		expect(
			checkLine("xp", 16_312.1, totals(16_000.1, 312, 16_312.100_000_000_002))
		).toEqual({
			balance: 16_312,
			currency: "xp",
			last: 16_312,
			ledger: 16_312,
			ok: true,
			opening: 16_000,
			rows: 2,
		});
		// Half a point rounds up on one side only: still the same balance.
		expect(
			checkLine("xp", 16_312.5, totals(16_000, 312.499_999, 16_312.499_999))
		).toMatchObject({
			balance: 16_313,
			last: 16_313,
			ledger: 16_313,
			ok: true,
		});
	});
	test("a real difference shows whole numbers that differ by exactly it", () => {
		expect(
			checkLine("xp", 16_312.4, totals(16_000.4, 300, 16_300.4))
		).toMatchObject({
			balance: 16_312,
			last: 16_300,
			ledger: 16_300,
			ok: false,
		});
	});
	test("the rows add up but the newest one says another balance", () => {
		expect(checkLine("xp", 16_312, totals(16_000, 312, 16_300))).toMatchObject({
			balance: 16_312,
			last: 16_300,
			ledger: 16_312,
			ok: false,
		});
	});
});

describe("balance check routes", () => {
	test("one player: every currency, and a mismatch shows", async () => {
		const [a, boss] = [await makeUser(), await makeUser()];
		await seed(a);
		expect((await staff(`/ledger/${a}/check`, boss, "mod")).status).toBe(403);
		const ok = (await (
			await staff(`/ledger/${a}/check`, boss)
		).json()) as LedgerCheck;
		expect(ok.ok).toBe(true);
		expect(ok.lines.map((l) => l.currency).sort()).toEqual([
			"bluegems",
			"credits",
			"gems",
			"greengems",
			"luckycoins",
			"redgems",
			"tickets",
			"xp",
			"yellowgems",
		]);
		await ProfileModel.updateOne({ userId: a }, { $inc: { gems: 7 } });
		const off = (await (
			await staff(`/ledger/${a}/check`, boss)
		).json()) as LedgerCheck;
		expect(off.ok).toBe(false);
		expect(off.lines.find((l) => l.currency === "gems")).toMatchObject({
			balance: 1157,
			ledger: 1150,
			ok: false,
		});
	});

	test("every player: the run flags only the player who does not match", async () => {
		const [good, bad, boss] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		await seed(good);
		await seed(bad);
		await XpEntryModel.create({
			balanceAfter: 30,
			createdAt: daysAgo(1),
			delta: 30,
			reason: "farm.harvest",
			userId: bad,
		});
		await ProfileModel.updateOne({ userId: bad }, { $set: { score: 45 } });
		const before = (await (
			await staff("/ledger-check", boss)
		).json()) as LedgerCheckRun;
		expect(before.ranAt).toBeNull();
		expect((await staff("/ledger-check/run", boss, "mod", "POST")).status).toBe(
			403
		);
		const run = (await (
			await staff("/ledger-check/run", boss, "admin", "POST")
		).json()) as LedgerCheckRun;
		expect(run.checked).toBeGreaterThanOrEqual(3);
		// Earlier tests in this file may have left a mismatch of their own.
		const mine = run.flagged.filter(
			(f) => f.userId === String(bad) || f.userId === String(good)
		);
		expect(mine).toEqual([
			{
				balance: 45,
				currency: "xp",
				last: 30,
				ledger: 30,
				name: expect.any(String),
				userId: String(bad),
			},
		]);
		expect(run.flaggedCount).toBe(run.flagged.length);
		expect(mine[0]?.name).not.toBe("");
		const latest = (await (
			await staff("/ledger-check", boss)
		).json()) as LedgerCheckRun;
		expect(latest).toEqual(run);
	});

	test("a run that is stopped halfway keeps the last full result (#2597)", async () => {
		await seed(await makeUser());
		await seed(await makeUser());
		await runLedgerCheck();
		const full = await LedgerCheckRunModel.find().lean();
		expect(full).toHaveLength(1);
		// Stopped when it takes its second balance.
		const stop = new AbortController();
		const look = stop.signal.throwIfAborted.bind(stop.signal);
		let looks = 0;
		stop.signal.throwIfAborted = () => {
			looks += 1;
			if (looks === 2) {
				stop.abort(new Error("time is up"));
			}
			look();
		};
		await expect(runLedgerCheck(stop.signal)).rejects.toThrow("time is up");
		expect(looks).toBe(2);
		expect(await LedgerCheckRunModel.find().lean()).toEqual(full);
	});
});

describe("staff see who changed a balance and why", () => {
	const row = (meta: Record<string, unknown>, reason = "admin") => ({
		_id: new mongoose.Types.ObjectId(),
		balanceAfter: 10,
		createdAt: new Date(),
		currency: "gems" as const,
		delta: 10,
		meta,
		reason,
		userId: new mongoose.Types.ObjectId(),
	});
	const by = new mongoose.Types.ObjectId();
	const names = new Map([[String(by), "Moderator Mo"]]);

	test("an admin change names the staff member and the reason", () => {
		expect(
			staffSentence(row({ by: String(by), note: "refund" }), "x", { names })
		).toBe("Adjusted by Moderator Mo: refund");
		expect(
			staffSentence(row({ by: String(by), note: "" }), "x", { names })
		).toBe("Adjusted by Moderator Mo (no reason given)");
		expect(staffSentence(row({}), "Bought an item", { names })).toBe(
			"Bought an item"
		);
	});

	test("the staff ledger shows it; the player's own does not", async () => {
		const [a, boss] = [await makeUser(), await makeUser()];
		await LedgerEntryModel.create({
			balanceAfter: 25,
			createdAt: daysAgo(1),
			currency: "gems",
			delta: 25,
			meta: { by: String(boss), note: "event prize" },
			reason: "admin",
			refType: "AdminAdjustment",
			userId: a,
		});
		await ProfileModel.updateOne({ userId: a }, { $set: { gems: 25 } });
		const name = (await ProfileModel.findOne({ userId: boss }).lean())?.name;
		const res = await staff(`/ledger/${a}`, boss);
		const page = (await res.json()) as CursorPage<LedgerItem>;
		expect(page.items[0]?.text).toBe(`Adjusted by ${name}: event prize`);
		const own = await ledger(a);
		expect(own.items[0]?.text).not.toContain("event prize");
	});
});
