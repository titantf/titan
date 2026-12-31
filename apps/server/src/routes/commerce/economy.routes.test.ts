// The whole economy for staff: what everyone holds (world and per country,
// brought up to now by the rows since the snapshot), where it moved in a
// range, every player's rows with the player named, and the supply chart.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";

import type { EconomyOverview } from "@hype/contracts/economy";
import type { LedgerChart, LedgerItem } from "@hype/contracts/ledger";
import type { CursorPage } from "@hype/contracts/pagination";
import {
	EconomySnapshotModel,
	LedgerEntryModel,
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

process.env.DATABASE_URL = testDbUrl("economy");
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../../lib/http");
const { economyAdminRoutes } = await import("../admin/economy");
const { takeEconomySnapshot } = await import("../../services/commerce/economy");
const { clearCache } = await import("../../services/stats/cache");
const { countryLimits } = await import(
	"../../services/commerce/economy-ledger"
);

setupTestDb("economy");

// Every test starts from an empty economy.
beforeEach(async () => {
	clearCache("economy:");
	await Promise.all([
		EconomySnapshotModel.deleteMany({}),
		LedgerEntryModel.deleteMany({}),
		ProfileModel.deleteMany({}),
		XpEntryModel.deleteMany({}),
	]);
});

const HOUR = 3_600_000;
const NOW = Date.now();
const hoursAgo = (hours: number) => new Date(NOW - hours * HOUR);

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
admin.route("/api/admin", economyAdminRoutes);
admin.onError(onError);

const staffId = "65f000000000000000000001";
const call = (path: string, role = "admin", method: "GET" | "POST" = "GET") =>
	admin.request(`/api/admin${path}`, {
		headers: {
			"x-test-role": role,
			"x-test-user": staffId,
			...(method === "POST" ? { "Idempotency-Key": crypto.randomUUID() } : {}),
		},
		method,
	});
const get = async <T>(path: string): Promise<T> => {
	const res = await call(path);
	expect(res.status).toBe(200);
	return (await res.json()) as T;
};

/** One gems row, with the balance moved to match. */
async function row(
	userId: Oid,
	delta: number,
	reason: string,
	at: Date,
	balanceAfter: number
): Promise<void> {
	await LedgerEntryModel.create({
		balanceAfter,
		createdAt: at,
		currency: "gems",
		delta,
		reason,
		userId,
	});
	await ProfileModel.updateOne({ userId }, { $set: { gems: balanceAfter } });
}

interface World {
	ana: Oid;
	bo: Oid;
	cy: Oid;
	dee: Oid;
}

/** Two Thai players, one American, one without a country. */
async function seed(): Promise<World> {
	const ana = await makeUser({ gems: 0 }, { country: "Thailand", name: "Ana" });
	const bo = await makeUser({ gems: 0 }, { country: "Thailand", name: "Bo" });
	const cy = await makeUser(
		{ gems: 0 },
		{ country: "United States", name: "Cy" }
	);
	const dee = await makeUser({ gems: 0 }, { country: "", name: "Dee" });
	await row(ana, 500, "coupon.redeem", hoursAgo(50), 500);
	await row(ana, -100, "shop.purchase", hoursAgo(30), 400);
	await row(bo, 300, "coupon.redeem", hoursAgo(10), 300);
	await row(cy, 1000, "admin", hoursAgo(5), 1000);
	await row(dee, 50, "coupon.redeem", hoursAgo(2), 50);
	return { ana, bo, cy, dee };
}

const holding = (o: EconomyOverview, currency = "gems") =>
	o.holdings.find((h) => h.currency === currency);

describe("holdings", () => {
	test("world and country totals, holders and top holders", async () => {
		const w = await seed();
		await takeEconomySnapshot();
		const world = await get<EconomyOverview>("/economy?currency=gems");
		expect(holding(world)).toEqual({
			currency: "gems",
			holders: 4,
			total: 1750,
		});
		expect(world.players).toBe(4);
		expect(world.top.map((t) => [t.name, t.balance, t.country])).toEqual([
			["Cy", 1000, "United States"],
			["Ana", 400, "Thailand"],
			["Bo", 300, "Thailand"],
			["Dee", 50, "Unknown"],
		]);
		expect(world.countries.map((c) => [c.country, c.players, c.total])).toEqual(
			[
				["United States", 1, 1000],
				["Thailand", 2, 700],
				["Unknown", 1, 50],
			]
		);
		const thai = await get<EconomyOverview>(
			"/economy?currency=gems&country=Thailand"
		);
		expect(holding(thai)?.total).toBe(700);
		expect(thai.top.map((t) => t.userId)).toEqual([
			String(w.ana),
			String(w.bo),
		]);
	});

	test("the spellings of one country are one row", async () => {
		const w = await seed();
		const eve = await makeUser({ gems: 0 }, { country: "TH", name: "Eve" });
		await row(eve, 350, "coupon.redeem", hoursAgo(3), 350);
		await takeEconomySnapshot();
		const world = await get<EconomyOverview>("/economy?currency=gems");
		expect(world.countries.map((c) => [c.country, c.players, c.total])).toEqual(
			[
				["Thailand", 3, 1050],
				["United States", 1, 1000],
				["Unknown", 1, 50],
			]
		);
		const thai = await get<EconomyOverview>(
			"/economy?currency=gems&country=Thailand"
		);
		expect(thai.top.map((t) => t.userId)).toEqual(
			[w.ana, eve, w.bo].map(String)
		);
		const rows = await get<CursorPage<LedgerItem>>(
			"/economy/countries/Thailand/ledger?limit=1"
		);
		expect(rows.items.map((i) => i.player?.id)).toEqual([String(eve)]);
	});

	test("rows after the snapshot count toward the totals now", async () => {
		const w = await seed();
		await takeEconomySnapshot();
		await row(w.bo, -200, "shop.purchase", new Date(), 100);
		const world = await get<EconomyOverview>("/economy?currency=gems");
		expect(holding(world)?.total).toBe(1550);
		const thai = world.countries.find((c) => c.country === "Thailand");
		expect(thai?.total).toBe(500);
	});

	test("XP is the players' score", async () => {
		const a = await makeUser({}, { country: "Japan", score: 1200 });
		await XpEntryModel.create({
			balanceAfter: 1200,
			createdAt: hoursAgo(1),
			delta: 200,
			reason: "game.round",
			userId: a,
		});
		await takeEconomySnapshot();
		const japan = await get<EconomyOverview>(
			"/economy?currency=xp&country=Japan&range=24h"
		);
		expect(holding(japan, "xp")?.total).toBe(1200);
		expect(japan.flows.in).toBe(200);
	});
});

describe("flows", () => {
	test("what came in and went out in the range, by kind and reason", async () => {
		await seed();
		await takeEconomySnapshot();
		const day = await get<EconomyOverview>("/economy?currency=gems&range=24h");
		expect([day.flows.in, day.flows.out, day.flows.entries]).toEqual([
			1350, 0, 3,
		]);
		const all = await get<EconomyOverview>("/economy?currency=gems&range=all");
		expect([all.flows.in, all.flows.out, all.flows.players]).toEqual([
			1850, 100, 4,
		]);
		const coupons = all.flows.reasons.find((r) => r.reason === "coupon.redeem");
		expect(coupons?.in).toBe(850);
		expect(coupons?.entries).toBe(3);
		expect(all.flows.groups.reduce((n, g) => n + g.in, 0)).toBe(1850);
		const thai = await get<EconomyOverview>(
			"/economy?currency=gems&range=all&country=Thailand"
		);
		expect([thai.flows.in, thai.flows.out]).toEqual([800, 100]);
	});
});

describe("every player's ledger", () => {
	test("as CSV: each row with its player, by country, for admins", async () => {
		const w = await seed();
		const world = await call("/economy/ledger/csv?currency=gems");
		expect(world.status).toBe(200);
		expect(world.headers.get("content-disposition")).toContain(
			"titan-ledger-economy-"
		);
		const [header, first, ...rest] = (await world.text()).split("\r\n");
		expect(header).toContain("Date (UTC),Player,Player ID,Country,");
		expect(first).toContain(`,Dee,${String(w.dee)},Unknown,`);
		// Four more rows and the end of the file.
		expect(rest).toHaveLength(5);
		const thai = await call("/economy/countries/Thailand/ledger/csv");
		expect((await thai.text()).split("\r\n")).toHaveLength(5);
		expect((await call("/economy/ledger/csv", "mod")).status).toBe(403);
	});

	test("newest first, each row with its player, by country", async () => {
		const w = await seed();
		const page = await get<CursorPage<LedgerItem>>(
			"/economy/ledger?currency=gems&limit=3"
		);
		expect(page.items.map((i) => i.player?.name)).toEqual(["Dee", "Cy", "Bo"]);
		expect(page.items[0]?.player?.country).toBe("Unknown");
		expect(page.nextCursor).not.toBeNull();
		const rest = await get<CursorPage<LedgerItem>>(
			`/economy/ledger?currency=gems&limit=3&cursor=${encodeURIComponent(page.nextCursor ?? "")}`
		);
		expect(rest.items.map((i) => i.player?.id)).toEqual([
			String(w.ana),
			String(w.ana),
		]);
		const thai = await get<CursorPage<LedgerItem>>(
			"/economy/countries/Thailand/ledger"
		);
		expect(thai.items.map((i) => i.delta)).toEqual([300, -100, 500]);
		const unknown = await get<CursorPage<LedgerItem>>(
			"/economy/countries/Unknown/ledger"
		);
		expect(unknown.items.map((i) => i.player?.id)).toEqual([String(w.dee)]);
	});

	test("a big country is read row by row, with the same result", async () => {
		await seed();
		await takeEconomySnapshot();
		const byId = await get<CursorPage<LedgerItem>>(
			"/economy/countries/Thailand/ledger?limit=2"
		);
		const byIdChart = await get<LedgerChart>(
			"/economy/countries/Thailand/ledger/chart?currency=gems"
		);
		countryLimits.byId = 0;
		// The chart is kept for a minute.
		clearCache("economy:");
		try {
			const byRow = await get<CursorPage<LedgerItem>>(
				"/economy/countries/Thailand/ledger?limit=2"
			);
			expect(byRow.items.map((i) => i.id)).toEqual(byId.items.map((i) => i.id));
			const next = await get<CursorPage<LedgerItem>>(
				`/economy/countries/Thailand/ledger?limit=2&cursor=${encodeURIComponent(byRow.nextCursor ?? "")}`
			);
			expect(next.items.map((i) => i.delta)).toEqual([500]);
			expect(
				await get<LedgerChart>(
					"/economy/countries/Thailand/ledger/chart?currency=gems"
				)
			).toEqual(byIdChart);
		} finally {
			countryLimits.byId = 5000;
		}
	});

	test("the supply chart ends at what is held now", async () => {
		await seed();
		await takeEconomySnapshot();
		const chart = await get<LedgerChart>("/economy/ledger/chart?currency=gems");
		const last = chart.days.at(-1);
		expect(last?.balance).toBe(1750);
		// Each day ends with the day before plus what moved that day.
		for (const [i, d] of chart.days.entries()) {
			const before = chart.days[i - 1];
			if (before) {
				expect(d.balance - before.balance).toBe(d.in - d.out);
			}
		}
		expect(chart.days.reduce((n, d) => n + d.in, 0)).toBe(1850);
		const thai = await get<LedgerChart>(
			"/economy/countries/Thailand/ledger/chart?currency=gems"
		);
		expect(thai.days.at(-1)?.balance).toBe(700);
	});

	test("the chart is read once a minute, each place on its own (#4617)", async () => {
		await seed();
		await takeEconomySnapshot();
		const world = "/economy/ledger/chart?currency=gems";
		const first = await get<LedgerChart>(world);
		const reads = spyOn(LedgerEntryModel, "aggregate");
		try {
			expect(await get<LedgerChart>(world)).toEqual(first);
			expect(reads).not.toHaveBeenCalled();
			const thai = await get<LedgerChart>(
				"/economy/countries/Thailand/ledger/chart?currency=gems"
			);
			expect(thai.days.at(-1)?.balance).toBe(700);
			expect(reads).toHaveBeenCalled();
		} finally {
			reads.mockRestore();
		}
	});
});

describe("access", () => {
	test("staff below admin are refused", async () => {
		expect((await call("/economy", "mod")).status).toBe(403);
		expect((await call("/economy/ledger", "mod")).status).toBe(403);
		expect((await call("/economy/snapshot", "mod", "POST")).status).toBe(403);
	});

	test("an admin can read every balance again now", async () => {
		await seed();
		const res = await call("/economy/snapshot", "admin", "POST");
		expect(res.status).toBe(200);
		const body = (await res.json()) as { countries: number; tookMs: number };
		expect(body.countries).toBe(3);
	});
});
