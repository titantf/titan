// HTTP-level checks of the Titan Plus subscribers list: one player of each
// kind (testing/subscriber-fixtures.ts), the role matrix, the status and
// source filters, search, pages and validation.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import type { SubscriberPage } from "@hype/contracts/staff-people";

import {
	type Cast,
	call,
	DAY_MS,
	db,
	errorCode,
	inDays,
	setUpCast,
	subscriber,
	type TestUser,
	tearDown,
} from "../../testing/staff-people-harness";
import {
	type Subscribers,
	seedSubscribers,
} from "../../testing/subscriber-fixtures";

const LIST = "/api/commerce/admin/subscribers";
const STEAM_ID64_BASE = 76_561_197_960_265_728n;

let cast: Cast;
let s: Subscribers;

async function list(query = "", user?: TestUser): Promise<SubscriberPage> {
	const res = await call("GET", `${LIST}${query}`, {
		user: user ?? cast.admin,
	});
	expect(res.status).toBe(200);
	return (await res.json()) as SubscriberPage;
}

const idsOf = async (query: string) =>
	(await list(query)).items.map((i) => i.id);

beforeAll(async () => {
	cast = await setUpCast();
	s = await seedSubscribers(cast);
}, 120_000);

afterAll(tearDown);

describe("GET /api/commerce/admin/subscribers", () => {
	test("role matrix: signed out 401, player and mod 403, admin and root 200", async () => {
		expect((await call("GET", LIST)).status).toBe(401);
		expect((await call("GET", LIST, { user: cast.member })).status).toBe(403);
		expect((await call("GET", LIST, { user: cast.mod })).status).toBe(403);
		expect((await call("GET", LIST, { user: cast.admin })).status).toBe(200);
		expect((await call("GET", LIST, { user: cast.root })).status).toBe(200);
	});

	test("default: active subscribers, ending soonest first, staff perks left out", async () => {
		const page = await list();
		expect(page.items.map((i) => i.id)).toEqual([
			s.trial.id,
			s.coupon.id,
			s.paid.id,
			s.keys.id,
			s.staffSubscriber.id,
			s.granted.id,
			s.lifetime.id,
		]);
		expect(page).toMatchObject({ limit: 25, page: 1, pages: 1, total: 7 });
		expect(page.counts).toEqual({
			active: 7,
			ended: 1,
			ending: 1,
			lifetime: 1,
		});
		expect(page.items.some((i) => i.staffPerk)).toBe(false);
	});

	test("a paid, renewing subscriber", async () => {
		const row = (await list()).items.find((i) => i.id === s.paid.id);
		expect(row).toMatchObject({
			daysLeft: 20,
			lifetime: false,
			months: 2,
			name: "Subscriber Paid",
			renews: true,
			source: "paid",
			staffPerk: false,
			steamId: s.paid.steamId,
		});
		// Since = the first payment (70 days ago), not the latest.
		const since = new Date(row?.since ?? 0).getTime();
		expect(Math.abs(since - inDays(-70).getTime())).toBeLessThan(DAY_MS);
		expect(new Date(row?.plusUntil ?? 0).getTime()).toBeGreaterThan(Date.now());
	});

	test("keys, granted, trial, coupon and lifetime read right", async () => {
		const page = await list();
		const row = (u: TestUser) => page.items.find((i) => i.id === u.id);

		expect(row(s.keys)).toMatchObject({ renews: false, source: "keys" });
		// 2 months + the first-time bonus month = 93 days.
		expect(row(s.granted)).toMatchObject({
			daysLeft: 93,
			months: 3,
			renews: false,
			source: "granted",
		});
		expect(row(s.granted)?.since).not.toBeNull();
		expect(row(s.trial)).toMatchObject({ daysLeft: 3, source: "trial" });
		expect(row(s.coupon)).toMatchObject({ months: 3, source: "coupon" });
		expect(row(s.lifetime)).toMatchObject({
			daysLeft: null,
			lifetime: true,
			months: 0,
			plusUntil: null,
			since: null,
			source: "unknown",
		});
		expect(row(s.staffSubscriber)).toMatchObject({
			source: "granted",
			staffPerk: false,
		});
	});

	test("no payment amounts leave the route", async () => {
		const res = await call("GET", `${LIST}?status=all`, { user: cast.admin });
		const text = await res.text();
		expect(text).not.toContain("amountCents");
		expect(text).not.toContain("currency");
	});

	test("status filters", async () => {
		expect(await idsOf("?status=ending")).toEqual([s.trial.id]);
		expect(await idsOf("?status=lifetime")).toEqual([s.lifetime.id]);
		// Ended 5 days ago is listed; ended 60 days ago is not.
		expect(await idsOf("?status=ended")).toEqual([s.ended.id]);

		const [gone] = (await list("?status=ended")).items;
		expect(gone).toMatchObject({
			daysLeft: 0,
			lifetime: false,
			source: "paid",
		});
		expect(new Date(gone?.plusUntil ?? 0).getTime()).toBeLessThan(Date.now());
		expect(await idsOf("?status=active")).not.toContain(s.longGone.id);
	});

	test("status=all adds the staff whose Titan Plus is only the perk", async () => {
		const page = await list("?status=all");
		expect(page.total).toBe(9);
		const row = (u: TestUser) => page.items.find((i) => i.id === u.id);
		expect(row(s.perk)).toMatchObject({ lifetime: true, staffPerk: true });
		// An old payment does not turn the role's lifetime date into a subscription.
		expect(row(s.perkOldPayment)).toMatchObject({
			lifetime: true,
			staffPerk: true,
		});
		expect(row(s.staffSubscriber)).toMatchObject({ staffPerk: false });
		// The counts never include the perks.
		expect(page.counts.active).toBe(7);
		expect(page.counts.lifetime).toBe(1);
	});

	test("source filter", async () => {
		expect(await idsOf("?source=paid")).toEqual([s.paid.id]);
		expect(await idsOf("?source=keys")).toEqual([s.keys.id]);
		expect(await idsOf("?source=trial")).toEqual([s.trial.id]);
		expect(await idsOf("?source=coupon")).toEqual([s.coupon.id]);
		expect(await idsOf("?source=unknown")).toEqual([s.lifetime.id]);
		expect(await idsOf("?source=granted")).toEqual([
			s.staffSubscriber.id,
			s.granted.id,
		]);
		const second = await list("?source=granted&limit=1&page=2");
		expect(second).toMatchObject({ page: 2, pages: 2, total: 2 });
		expect(second.items.map((i) => i.id)).toEqual([s.granted.id]);
	});

	test("renews filter", async () => {
		expect(await idsOf("?renews=1")).toEqual([s.paid.id]);
		expect(await idsOf("?renews=0")).toEqual([
			s.trial.id,
			s.coupon.id,
			s.keys.id,
			s.staffSubscriber.id,
			s.granted.id,
			s.lifetime.id,
		]);
		expect(await idsOf("?renews=1&source=keys")).toEqual([]);
	});

	test("sort: newest and longest subscriber, unknown since last", async () => {
		expect(await idsOf("?sort=newest")).toEqual([
			s.granted.id,
			s.staffSubscriber.id,
			s.keys.id,
			s.trial.id,
			s.paid.id,
			s.coupon.id,
			s.lifetime.id,
		]);
		expect(await idsOf("?sort=longest")).toEqual([
			s.coupon.id,
			s.paid.id,
			s.trial.id,
			s.keys.id,
			s.staffSubscriber.id,
			s.granted.id,
			s.lifetime.id,
		]);
		// Pages follow the chosen order.
		const second = await list("?sort=longest&limit=3&page=2");
		expect(second).toMatchObject({ page: 2, pages: 3, total: 7 });
		expect(second.items.map((i) => i.id)).toEqual([
			s.keys.id,
			s.staffSubscriber.id,
			s.granted.id,
		]);
	});

	test("sort: name A to Z, and the default is the end date", async () => {
		expect((await list("?sort=name")).items.map((i) => i.name)).toEqual([
			"Staff Subscriber",
			"Subscriber Coupon",
			"Subscriber Granted",
			"Subscriber Keys",
			"Subscriber Lifetime",
			"Subscriber Paid",
			"Subscriber Trial",
		]);
		expect(await idsOf("?sort=ending")).toEqual(await idsOf(""));
	});

	test("search by name and by SteamID in any format", async () => {
		const byName = await list("?q=subscriber%20pa");
		expect(byName.items.map((i) => i.id)).toEqual([s.paid.id]);
		// Search does not change the counts.
		expect(byName.counts.active).toBe(7);

		const steam3 = `[U:1:${BigInt(s.keys.steamId) - STEAM_ID64_BASE}]`;
		expect(await idsOf(`?q=${encodeURIComponent(steam3)}`)).toEqual([
			s.keys.id,
		]);
		expect(await idsOf(`?q=${s.paid.steamId}`)).toEqual([s.paid.id]);
		expect(await idsOf("?q=nobody-by-this-name")).toEqual([]);
	});

	test("pages and validation", async () => {
		const second = await list("?limit=2&page=2");
		expect(second).toMatchObject({ limit: 2, page: 2, pages: 4, total: 7 });
		expect(second.items.map((i) => i.id)).toEqual([s.paid.id, s.keys.id]);

		for (const query of [
			"?status=bogus",
			"?source=gift",
			"?limit=1000",
			"?sort=price",
			"?renews=yes",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: a few sequential requests
			const res = await call("GET", `${LIST}${query}`, { user: cast.admin });
			expect(res.status).toBe(400);
			expect(await errorCode(res)).toBe("VALIDATION_ERROR");
		}
	});

	// Last: these two add players the lists above do not have.
	test("Titan+ from a used pass has its source, month and since", async () => {
		const user = await subscriber("Subscriber Pass", 25);
		const pass = await db.StoreItemModel.create({
			function: "Item_GiftPlus",
			name: "Titan+ Pass",
			quality: "Common",
			type: "Miscellaneous",
		});
		const usedAt = inDays(-5);
		await db.ItemHistoryModel.create({
			at: usedAt,
			event: "used",
			fromUserId: user.id,
			itemId: pass._id,
			location: "gone",
			seq: 1,
			serial: 900_000_101,
			userIds: [user.id],
			via: "applied",
		});
		const { items } = await list("?source=pass");
		expect(items.map((i) => i.id)).toEqual([user.id]);
		expect(items[0]).toMatchObject({
			months: 1,
			since: usedAt.toISOString(),
			source: "pass",
		});
		expect(await idsOf("?source=unknown")).toEqual([s.lifetime.id]);
	});

	test("a refused renewal still renews: its card is tried again (#5953)", async () => {
		const user = await subscriber("Refused Card", 6);
		await db.PlusSubscriptionModel.create({
			cancelAtPeriodEnd: false,
			currentPeriodEnd: inDays(6),
			polarSubscriptionId: `sub-${randomUUID()}`,
			status: "past_due",
			userId: user.id,
		});
		const { items } = await list("?q=refused%20card");
		expect(items).toMatchObject([{ id: user.id, renews: true }]);
		expect(await idsOf("?renews=0")).not.toContain(user.id);
	});
});
