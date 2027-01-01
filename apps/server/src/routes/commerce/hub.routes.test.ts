// HTTP checks of the wallet history, profit, wallets and gift-setting routes:
// a player only ever reads their own ledger (also with another player's
// cursor), profit sums equal the ledger sums of prepared data, the trading
// line is right, and the per-player cache never serves one player's numbers
// to another.
import { beforeEach, describe, expect, test } from "bun:test";

import type {
	LedgerItem,
	ProfitReport,
	WalletsOverview,
} from "@hype/contracts/ledger";
import type { CursorPage } from "@hype/contracts/pagination";
import { LedgerEntryModel, ProfileModel } from "@hype/db";

import {
	makeUser,
	type Oid,
	setupTestDb,
	testDbUrl,
} from "../../services/commerce/test-helpers";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("hub");
process.env.JOBS_ENABLED = "false";
const { call, errorCode, json } = await import("./hub-test-app");
const { clearProfitCache } = await import("../../services/commerce/profit");
const { clearCache } = await import("../../services/stats/cache");
const { reasonFilterOf } = await import("../../services/commerce/ledger");
const { CSV_MAX_ROWS } = await import("../../services/commerce/ledger-csv");

setupTestDb("hub");

const LEDGER_FILE =
	/^attachment; filename="titan-ledger-\d{4}-\d{2}-\d{2}\.csv"$/;
const DAY = 86_400_000;
const NOW = Date.now();
const daysAgo = (days: number) => new Date(NOW - days * DAY);

interface Row {
	at: Date;
	currency?: "credits" | "gems" | "luckycoins" | "tokens";
	delta: number;
	reason: string;
}

/** Ledger rows of one user, with a running balance per currency. */
async function seedLedger(userId: Oid, rows: Row[]): Promise<void> {
	const balance: Record<string, number> = {};
	const ordered = [...rows].sort((a, b) => a.at.getTime() - b.at.getTime());
	await LedgerEntryModel.insertMany(
		ordered.map((r) => {
			const currency = r.currency ?? "credits";
			balance[currency] = (balance[currency] ?? 0) + r.delta;
			return {
				balanceAfter: balance[currency],
				createdAt: r.at,
				currency,
				delta: r.delta,
				reason: r.reason,
				userId,
			};
		})
	);
	await ProfileModel.updateOne({ userId }, { $set: balance });
}

const ledger = async (as: Oid, query = "") =>
	json<CursorPage<LedgerItem>>(await call("GET", `/ledger${query}`, { as }));

beforeEach(() => {
	clearProfitCache();
	clearCache("commerce:");
});

describe("GET /ledger", () => {
	test("needs a session", async () => {
		expect((await call("GET", "/ledger")).status).toBe(401);
		expect((await call("GET", "/profit")).status).toBe(401);
		expect((await call("GET", "/wallets")).status).toBe(401);
	});

	test("returns the caller's entries only, newest first, in plain words", async () => {
		const [a, b] = [await makeUser(), await makeUser()];
		await seedLedger(a, [
			{ at: daysAgo(3), delta: 5000, reason: "seed.demo" },
			{ at: daysAgo(2), delta: -400, reason: "shop.purchase" },
			{ at: daysAgo(1), currency: "gems", delta: 20, reason: "game:levelUp" },
		]);
		await seedLedger(b, [
			{ at: daysAgo(1), delta: 999, reason: "market.listing.buy" },
		]);
		const page = await ledger(a);
		expect(page.items.map((i) => i.delta)).toEqual([20, -400, 5000]);
		expect(page.items.map((i) => i.group)).toEqual([
			"rewards",
			"shop",
			"staff",
		]);
		expect(page.items[0]?.text).toBe("Level up reward");
		expect(page.items[1]?.balanceAfter).toBe(4600);
		expect(page.nextCursor).toBeNull();
		// No `_id`, no user id on the wire.
		expect(Object.keys(page.items[0] ?? {}).sort()).toEqual([
			"balanceAfter",
			"createdAt",
			"currency",
			"delta",
			"group",
			"href",
			"id",
			"reason",
			"text",
		]);
	});

	test("another player's cursor never opens their entries", async () => {
		const [a, b] = [await makeUser(), await makeUser()];
		await seedLedger(
			a,
			Array.from({ length: 5 }, (_, i) => ({
				at: daysAgo(10 - i),
				delta: 100 + i,
				reason: "inventory.sell",
			}))
		);
		await seedLedger(
			b,
			Array.from({ length: 5 }, (_, i) => ({
				at: daysAgo(20 - i),
				delta: 7000 + i,
				reason: "inventory.sell",
			}))
		);
		const first = await ledger(a, "?limit=2");
		expect(first.items).toHaveLength(2);
		expect(first.nextCursor).not.toBeNull();
		// B pages with A's cursor: still only B's own rows (all older than it).
		const stolen = await ledger(
			b,
			`?limit=50&cursor=${encodeURIComponent(first.nextCursor ?? "")}`
		);
		expect(stolen.items).toHaveLength(5);
		expect(stolen.items.every((i) => i.delta >= 7000)).toBe(true);
		// A's own next page continues where it stopped.
		const second = await ledger(
			a,
			`?limit=2&cursor=${encodeURIComponent(first.nextCursor ?? "")}`
		);
		expect(second.items.map((i) => i.delta)).toEqual([102, 101]);
		const bad = await call("GET", "/ledger?cursor=not-a-cursor", { as: a });
		expect(bad.status).toBe(400);
		expect(await errorCode(bad)).toBe("INVALID_CURSOR");
	});

	test("filters by currency, kind and dates", async () => {
		const a = await makeUser();
		await seedLedger(a, [
			{ at: daysAgo(9), delta: 900, reason: "market.listing.buy" },
			{ at: daysAgo(8), delta: -300, reason: "market.listing.buy" },
			{ at: daysAgo(7), currency: "gems", delta: 50, reason: "coupon.redeem" },
			{ at: daysAgo(6), delta: 10, reason: "progression.daily.visit" },
			{ at: daysAgo(5), delta: 77, reason: "game:casino.duel.accept" },
			{ at: daysAgo(4), delta: 5, reason: "something.new" },
		]);
		const deltas = async (query: string) =>
			(await ledger(a, query)).items.map((i) => i.delta);
		expect(await deltas("?currency=gems")).toEqual([50]);
		expect(await deltas("?kind=market")).toEqual([-300, 900]);
		// Prefix families land in their own group, not in the wider one.
		expect(await deltas("?kind=casino")).toEqual([77]);
		expect(await deltas("?kind=rewards")).toEqual([10, 50]);
		expect(await deltas("?kind=other")).toEqual([5]);
		const from = encodeURIComponent(daysAgo(8.5).toISOString());
		const to = encodeURIComponent(daysAgo(6.5).toISOString());
		expect(await deltas(`?from=${from}&to=${to}`)).toEqual([50, -300]);
		const backwards = await call("GET", `/ledger?from=${to}&to=${from}`, {
			as: a,
		});
		expect(backwards.status).toBe(400);
		expect((await call("GET", "/ledger?kind=nope", { as: a })).status).toBe(
			400
		);
	});

	test("every group filter is a valid query", async () => {
		const a = await makeUser();
		for (const kind of ["market", "trades", "shop", "exchange", "gifts"]) {
			expect(reasonFilterOf(kind as "market")).toBeDefined();
			// biome-ignore lint/performance/noAwaitInLoops: five small requests in a test
			const res = await call("GET", `/ledger?kind=${kind}`, { as: a });
			expect(res.status).toBe(200);
		}
	});
});

describe("GET /ledger/csv", () => {
	const file = async (as: Oid, query = "") => {
		const res = await call("GET", `/ledger/csv${query}`, { as });
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toContain("text/csv");
		return {
			lines: (await res.text()).split("\r\n").slice(1, -1),
			name: res.headers.get("content-disposition"),
		};
	};

	test("needs a session", async () => {
		expect((await call("GET", "/ledger/csv")).status).toBe(401);
	});

	test("is the caller's own rows that match the filters, newest first", async () => {
		const [a, b] = [await makeUser(), await makeUser()];
		await seedLedger(a, [
			{ at: daysAgo(3), delta: 5000, reason: "seed.demo" },
			{ at: daysAgo(2), delta: -400, reason: "shop.purchase" },
			{ at: daysAgo(1), currency: "gems", delta: 20, reason: "game:levelUp" },
		]);
		await seedLedger(b, [
			{ at: daysAgo(1), delta: 999, reason: "market.listing.buy" },
		]);
		const all = await file(a);
		expect(all.lines).toHaveLength(3);
		expect(all.lines[0]).toContain(",gems,20,20,game:levelUp,");
		expect(all.lines[2]).toContain(",credits,50.00,50.00,seed.demo,");
		expect(all.name).toMatch(LEDGER_FILE);
		expect((await file(a, "?currency=gems")).lines).toHaveLength(1);
		const none = await call("GET", "/ledger/csv?kind=trades", { as: a });
		expect(none.status).toBe(404);
		expect(await errorCode(none)).toBe("LEDGER_EMPTY");
	});

	test("reads past one page and stops at the newest 5,000, which it says", async () => {
		const a = await makeUser();
		await seedLedger(
			a,
			Array.from({ length: CSV_MAX_ROWS + 2 }, (_, i) => ({
				at: new Date(NOW - i * 1000),
				delta: 100,
				reason: "inventory.sell",
			}))
		);
		const { lines, name } = await file(a);
		expect(lines).toHaveLength(CSV_MAX_ROWS);
		expect(new Set(lines).size).toBe(CSV_MAX_ROWS);
		expect(name).toContain("titan-ledger-newest-5000-");
	});
});

describe("GET /profit", () => {
	const report = async (as: Oid, range = "7d") =>
		json<ProfitReport>(await call("GET", `/profit?range=${range}`, { as }));
	const line = (r: ProfitReport, currency: string) => {
		const found = r.currencies.find((c) => c.currency === currency);
		if (!found) {
			throw new Error(`no ${currency} line`);
		}
		return found;
	};

	test("sums equal the ledger sums and the trading line is right", async () => {
		const a = await makeUser();
		const rows: Row[] = [
			// Inside the 7 days.
			{ at: daysAgo(1), delta: 1200, reason: "market.listing.buy" },
			{ at: daysAgo(2), delta: -500, reason: "market.listing.buy" },
			{ at: daysAgo(2), delta: -250, reason: "trade.give" },
			{ at: daysAgo(3), delta: 100, reason: "trade.receive" },
			{ at: daysAgo(3), delta: -400, reason: "shop.purchase" },
			{ at: daysAgo(4), delta: 3000, reason: "exchange.sell" },
			{
				at: daysAgo(4),
				currency: "gems",
				delta: -100,
				reason: "exchange.sell",
			},
			{ at: daysAgo(5), currency: "gems", delta: 40, reason: "game:levelUp" },
			{ at: daysAgo(5), delta: -600, reason: "market.buyorder.place" },
			{ at: daysAgo(4), delta: 600, reason: "market.buyorder.cancel" },
			// The 7 days before.
			{ at: daysAgo(9), delta: 1000, reason: "inventory.sell" },
			{ at: daysAgo(10), delta: -300, reason: "shop.purchase" },
			// Older than both.
			{ at: daysAgo(40), delta: 9999, reason: "seed.demo" },
			// Gems to pay with: the database refuses a balance below zero.
			{ at: daysAgo(40), currency: "gems", delta: 500, reason: "seed.demo" },
		];
		await seedLedger(a, rows);
		const r = await report(a);
		const inside = rows.filter((x) => x.at.getTime() > NOW - 7 * DAY);
		const sum = (currency: string, pick: (d: number) => number) =>
			inside
				.filter((x) => (x.currency ?? "credits") === currency)
				.reduce((n, x) => n + pick(x.delta), 0);
		const credits = line(r, "credits");
		expect(credits.in).toBe(sum("credits", (d) => Math.max(d, 0)));
		expect(credits.out).toBe(sum("credits", (d) => Math.max(-d, 0)));
		expect(credits.net).toBe(sum("credits", (d) => d));
		expect(credits.net).toBe(3150);
		expect(credits.previousNet).toBe(700);
		// The groups add up to the totals.
		expect(credits.groups.reduce((n, g) => n + g.net, 0)).toBe(credits.net);
		expect(credits.groups.find((g) => g.group === "shop")).toEqual({
			group: "shop",
			in: 0,
			net: -400,
			out: 400,
		});
		// Sold 1,200, bought 500, the returned buy order hold is no sale.
		expect(credits.trading).toEqual({
			marketPurchases: 500,
			marketSales: 1200,
			net: 550,
			tradesPaid: 250,
			tradesReceived: 100,
		});
		const gems = line(r, "gems");
		expect(gems.net).toBe(-60);
		expect(gems.trading.net).toBe(0);
		expect(r.entries).toBe(inside.length);

		const all = await report(a, "all");
		expect(line(all, "credits").net).toBe(
			rows
				.filter((x) => (x.currency ?? "credits") === "credits")
				.reduce((n, x) => n + x.delta, 0)
		);
		expect(line(all, "credits").previousNet).toBeNull();
		expect(all.from).toBeNull();
	});

	test("says so when there was no activity", async () => {
		const a = await makeUser();
		const r = await report(a);
		expect(r.entries).toBe(0);
		expect(line(r, "credits")).toMatchObject({ in: 0, net: 0, out: 0 });
		expect(line(r, "credits").groups).toEqual([]);
	});

	test("the cache is per player and lasts a minute", async () => {
		const [a, b] = [await makeUser(), await makeUser()];
		await seedLedger(a, [{ at: daysAgo(1), delta: 111, reason: "seed.demo" }]);
		await seedLedger(b, [{ at: daysAgo(1), delta: 222, reason: "seed.demo" }]);
		expect(line(await report(a), "credits").net).toBe(111);
		// B right after A: B's numbers, not A's cached ones.
		expect(line(await report(b), "credits").net).toBe(222);
		expect(line(await report(a), "credits").net).toBe(111);
		// Inside the minute the stored report is served...
		await seedLedger(a, [{ at: daysAgo(0.5), delta: 9, reason: "seed.demo" }]);
		expect(line(await report(a), "credits").net).toBe(111);
		// ...and a fresh one counts the new entry.
		clearProfitCache();
		expect(line(await report(a), "credits").net).toBe(120);
		expect(line(await report(b), "credits").net).toBe(222);
	});

	test("rejects an unknown range", async () => {
		const a = await makeUser();
		expect((await call("GET", "/profit?range=1y", { as: a })).status).toBe(400);
	});
});

describe("GET /wallets", () => {
	test("balance, 24 hour change and a 30 day line that ends at the balance", async () => {
		const a = await makeUser();
		await seedLedger(a, [
			{ at: daysAgo(45), delta: 1000, reason: "seed.demo" },
			{ at: daysAgo(10), delta: 500, reason: "inventory.sell" },
			{ at: daysAgo(0.2), delta: -200, reason: "shop.purchase" },
			{ at: daysAgo(0.1), currency: "gems", delta: 30, reason: "game:xp" },
			{ at: daysAgo(0.1), currency: "tokens", delta: 5, reason: "admin" },
		]);
		const body = await json<WalletsOverview>(
			await call("GET", "/wallets", { as: a })
		);
		expect(body.days).toBe(30);
		const credits = body.wallets.find((w) => w.currency === "credits");
		expect(credits?.balance).toBe(1300);
		expect(credits?.change24h).toBe(-200);
		expect(credits?.series).toHaveLength(30);
		// Before the first entry in the window: that entry's opening balance.
		expect(credits?.series[0]).toBe(1000);
		expect(credits?.series.at(-1)).toBe(1300);
		expect(credits?.series).toContain(1500);
		// Daily tokens are retired (#1000): stored, but no wallet and no row.
		expect(body.wallets.map((w) => w.currency)).toEqual([
			"credits",
			"gems",
			"luckycoins",
			"tickets",
		]);
		const rows = await ledger(a);
		expect(rows.items.some((i) => String(i.currency) === "tokens")).toBe(false);
		expect(rows.items.length).toBeGreaterThan(0);
		expect(body.wallets.find((w) => w.currency === "gems")?.change24h).toBe(30);
	});
});

describe("gift setting", () => {
	test("is off by default and only the owner changes it", async () => {
		const [a, b] = [await makeUser(), await makeUser()];
		const own = () => call("GET", "/gift-setting", { as: a });
		expect(await json(await own())).toEqual({ openGifts: false });
		expect((await call("PUT", "/gift-setting", { body: {} })).status).toBe(401);
		const bad = await call("PUT", "/gift-setting", {
			as: a,
			body: { openGifts: "yes" },
		});
		expect(bad.status).toBe(400);
		const on = await call("PUT", "/gift-setting", {
			as: a,
			body: { openGifts: true },
		});
		expect(on.status).toBe(200);
		expect(await json(await own())).toEqual({ openGifts: true });
		// Another player can see that A takes gifts, and B's own stays off.
		expect(
			await json(await call("GET", `/gift-setting/${String(a)}`, { as: b }))
		).toEqual({ needsLink: false, openGifts: true });
		expect(await json(await call("GET", "/gift-setting", { as: b }))).toEqual({
			openGifts: false,
		});
		const missing = await call(
			"GET",
			"/gift-setting/0123456789abcdef01234567",
			{ as: b }
		);
		expect(missing.status).toBe(404);
	});
});
