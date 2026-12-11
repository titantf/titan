// HTTP-level checks of the Supply Store staff routes: who may call them (mod
// 403, admin, root-only goods), the staff log's before → after rows, the
// reason on consequential actions and the order queue.
import { describe, expect, test } from "bun:test";

import type { SupplyAdminOffer, SupplyBuyResult } from "@hype/contracts/supply";
import { ServerLogModel, SupplyOfferModel } from "@hype/db";

import { makeOffer } from "../../services/commerce/supply/supply-fixtures";
import {
	as,
	errorCode,
	offerBody,
	player,
	reason,
	send,
	someId,
} from "../../services/commerce/supply/supply-http-harness";
import type { Oid } from "../../services/commerce/test-helpers";
import {
	makeItem,
	profileOf,
	setupTestDb,
} from "../../services/commerce/test-helpers";

setupTestDb("supply-admin-routes");

describe("staff routes: role matrix", () => {
	const STAFF_ROUTES: [string, string, unknown?][] = [
		["GET", "/admin/supply/offers"],
		["POST", "/admin/supply/offers", {}],
		["PATCH", `/admin/supply/offers/${someId}`, { price: 100 }],
		["POST", `/admin/supply/offers/${someId}/end`, reason],
		[
			"POST",
			`/admin/supply/offers/${someId}/restock`,
			{ ...reason, amount: 1 },
		],
		["GET", "/admin/supply/items?q=hat"],
		["GET", "/admin/supply/orders"],
		["POST", `/admin/supply/orders/${someId}/refund`, reason],
		["POST", `/admin/supply/orders/${someId}/deliver`, reason],
		["POST", `/admin/supply/orders/${someId}/fail`, reason],
	];

	test("signed out → 401 on every staff route", async () => {
		for (const [method, path, body] of STAFF_ROUTES) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(method, path, null, body);
			expect({ path, status: res.status }).toEqual({ path, status: 401 });
		}
	});

	for (const role of ["user", "mod"] as const) {
		test(`${role} → 403 on every staff route; nothing created`, async () => {
			const before = await SupplyOfferModel.countDocuments({});
			for (const [method, path, body] of STAFF_ROUTES) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
				const res = await send(method, path, as(role), body);
				expect({ path, status: res.status }).toEqual({ path, status: 403 });
			}
			expect(await SupplyOfferModel.countDocuments({})).toBe(before);
		});
	}

	test("admin reaches every staff route (404 / 400 past the gate, never 403)", async () => {
		for (const [method, path, body] of STAFF_ROUTES) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(method, path, as("admin"), body);
			expect([200, 400, 404]).toContain(res.status);
		}
	});

	test("admin creates an offer of ordinary items; the log says what and by whom", async () => {
		const itemId = await makeItem({ name: "Route Hat", price: 2000 });
		const res = await send(
			"POST",
			"/admin/supply/offers",
			as("admin"),
			offerBody(itemId)
		);
		expect(res.status).toBe(201);
		const offer = (await res.json()) as SupplyAdminOffer;
		expect(offer).toMatchObject({
			price: 500,
			state: "live",
			stock: { remaining: 10, total: 10 },
			valueItems: false,
		});
		const log = await ServerLogModel.findOne({
			message: { $regex: offer.id },
		}).lean();
		expect(log?.message).toContain('created supply offer "Route crate"');
		expect(log?.message).toContain("1 × Route Hat for $5.00");
		// The item search offers it back; a mod-level search is refused above.
		const search = await send(
			"GET",
			"/admin/supply/items?q=route",
			as("admin")
		);
		const found = (await search.json()) as { items: { id: string }[] };
		expect(found.items.map((i) => i.id)).toContain(itemId);
	});

	test("admin cannot offer gift cards, Titan+ passes or EXP packs, nor more than 5 copies; root can", async () => {
		const ordinary = await makeItem({ price: 2000 });
		const valueItems = await Promise.all([
			makeItem({ function: "Item_Gift5", name: "$5 Gift Card" }),
			makeItem({ function: "Item_GiftPlus", name: "Titan+ Pass" }),
			makeItem({ function: "Item_EXPPack_Small", name: "EXP Pack" }),
		]);
		for (const itemId of valueItems) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await send(
				"POST",
				"/admin/supply/offers",
				as("admin"),
				offerBody(itemId)
			);
			expect(res.status).toBe(403);
			expect(await errorCode(res)).toBe("ROOT_ONLY");
		}
		const many = await send(
			"POST",
			"/admin/supply/offers",
			as("admin"),
			offerBody(ordinary, { items: [{ itemId: ordinary, quantity: 6 }] })
		);
		expect(many.status).toBe(403);
		expect(await errorCode(many)).toBe("ROOT_ONLY");
		// The admin's item search does not offer value items; root's does.
		const adminSearch = (await (
			await send("GET", "/admin/supply/items?q=gift%20card", as("admin"))
		).json()) as { items: { id: string }[] };
		expect(adminSearch.items.map((i) => i.id)).not.toContain(valueItems[0]);
		const rootSearch = (await (
			await send("GET", "/admin/supply/items?q=gift%20card", as("root"))
		).json()) as { items: { id: string }[] };
		expect(rootSearch.items.map((i) => i.id)).toContain(valueItems[0]);

		const rootRes = await send(
			"POST",
			"/admin/supply/offers",
			as("root"),
			offerBody(valueItems[0] as string, {
				items: [{ itemId: valueItems[0], quantity: 6 }],
			})
		);
		expect(rootRes.status).toBe(201);
		const offer = (await rootRes.json()) as SupplyAdminOffer;
		expect(offer.valueItems).toBe(true);

		// An admin may end it (that only stops sales), not edit or restock it.
		const admin = as("admin");
		const edit = await send(
			"PATCH",
			`/admin/supply/offers/${offer.id}`,
			admin,
			{
				price: 1,
			}
		);
		expect(edit.status).toBe(403);
		const restock = await send(
			"POST",
			`/admin/supply/offers/${offer.id}/restock`,
			admin,
			{ ...reason, amount: 100 }
		);
		expect(restock.status).toBe(403);
		const stored = await SupplyOfferModel.findById(offer.id).lean();
		expect(stored).toMatchObject({ price: 500, stockTotal: 10 });
		const rootRestock = await send(
			"POST",
			`/admin/supply/offers/${offer.id}/restock`,
			as("root"),
			{ ...reason, amount: 5 }
		);
		expect(rootRestock.status).toBe(200);
		const end = await send(
			"POST",
			`/admin/supply/offers/${offer.id}/end`,
			admin,
			reason
		);
		expect(end.status).toBe(200);
		expect(((await end.json()) as SupplyAdminOffer).state).toBe("ended");
		const endAgain = await send(
			"POST",
			`/admin/supply/offers/${offer.id}/end`,
			admin,
			reason
		);
		expect(endAgain.status).toBe(409);
	});

	test("edit and restock log before → after; a consequential action needs a reason", async () => {
		const admin = as("admin");
		const offerId = await makeOffer({ stock: 3 });
		const edit = await send("PATCH", `/admin/supply/offers/${offerId}`, admin, {
			perPlayerLimit: 1,
			price: 400,
		});
		expect(edit.status).toBe(200);
		expect(((await edit.json()) as SupplyAdminOffer).price).toBe(400);
		const noReason = await send(
			"POST",
			`/admin/supply/offers/${offerId}/restock`,
			admin,
			{ amount: 2 }
		);
		expect(noReason.status).toBe(400);
		const restock = await send(
			"POST",
			`/admin/supply/offers/${offerId}/restock`,
			admin,
			{ amount: 2, reason: "Second batch" }
		);
		expect(restock.status).toBe(200);
		expect(((await restock.json()) as SupplyAdminOffer).stock).toEqual({
			remaining: 5,
			total: 5,
		});
		const logs = await ServerLogModel.find({
			message: { $regex: offerId },
		}).lean();
		const text = logs.map((l) => l.message).join("\n");
		expect(text).toContain("price $5.00 → $4.00");
		expect(text).toContain("perPlayerLimit none → 1");
		expect(text).toContain(
			"total 3 → 5, remaining 3 → 5; reason: Second batch"
		);
		const badWindow = await send(
			"PATCH",
			`/admin/supply/offers/${offerId}`,
			admin,
			{ endsAt: "2000-01-01T00:00:00Z" }
		);
		expect(badWindow.status).toBe(400);
		expect(await errorCode(badWindow)).toBe("INVALID_WINDOW");
		const withoutKey = await send(
			"PATCH",
			`/admin/supply/offers/${offerId}`,
			admin,
			{ price: 300 },
			null
		);
		expect(withoutKey.status).toBe(400);
		const unlimited = await makeOffer();
		const notLimited = await send(
			"POST",
			`/admin/supply/offers/${unlimited}/restock`,
			admin,
			{ ...reason, amount: 1 }
		);
		expect(await errorCode(notLimited)).toBe("NOT_LIMITED");
	});

	test("the offers table filters by derived state", async () => {
		const admin = as("admin");
		const scheduled = await makeOffer({
			startsAt: new Date(Date.now() + 3_600_000),
		});
		const ended = await makeOffer({ endsAt: new Date(Date.now() - 1000) });
		const ids = async (state: string) =>
			(
				(await (
					await send(
						"GET",
						`/admin/supply/offers?state=${state}&limit=100`,
						admin
					)
				).json()) as { items: SupplyAdminOffer[] }
			).items.map((o) => o.id);
		expect(await ids("scheduled")).toContain(scheduled);
		expect(await ids("ended")).toContain(ended);
		const live = await ids("live");
		expect(live).not.toContain(scheduled);
		expect(live).not.toContain(ended);
		const bad = await send("GET", "/admin/supply/offers?state=nope", admin);
		expect(bad.status).toBe(400);
	});
});

describe("staff order queue", () => {
	test("search by player, refund with a reason, 409 on a second action", async () => {
		const admin = as("admin");
		const offerId = await makeOffer({ stock: 4 });
		const u = await player(500);
		const bought = (await (
			await send("POST", `/supply/offers/${offerId}/buy`, u, {
				currency: "credits",
				price: 500,
			})
		).json()) as SupplyBuyResult;
		const steamId = (await profileOf(u.id as Oid))?.steamId;
		const list = (await (
			await send(
				"GET",
				`/admin/supply/orders?status=queued&player=${steamId}`,
				admin
			)
		).json()) as { items: { id: string }[]; total: number };
		expect(list.items.map((o) => o.id)).toEqual([bought.order.id]);
		const path = `/admin/supply/orders/${bought.order.id}`;
		expect((await send("POST", `${path}/refund`, admin, {})).status).toBe(400);
		expect((await send("POST", `${path}/shred`, admin, reason)).status).toBe(
			400
		);
		const refund = await send("POST", `${path}/refund`, admin, reason);
		expect(refund.status).toBe(200);
		expect((await profileOf(u.id as Oid))?.credits).toBe(500);
		const again = await send("POST", `${path}/deliver`, admin, reason);
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("ORDER_NOT_ACTIONABLE");
	});
});
