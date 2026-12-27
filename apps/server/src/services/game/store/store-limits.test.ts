// The hourly store limit follows the dearest order a player can place (#1902):
// when a price ceiling, a bulk discount or the limit changes so that an order
// no longer fits an official server's busy hour, this fails. No database.
import { describe, expect, test } from "bun:test";
import { STAFF_ITEM_PRICE_MAX } from "@hype/contracts/staff-item-registry";
import { WORKSHOP_PRICE_MAX } from "@hype/contracts/workshop-destinations";
import {
	BUDGET_UNUSUAL,
	BUDGET_WARN_FRACTION,
	bulkTotalCents,
	DEAREST_ORDER_CENTS,
	DEFAULT_BUDGETS,
	PURCHASE_QUANTITIES,
	STORE_PRICE_MAX_CENTS,
	StorePurchasePayload,
} from "@hype/game-contract";

import { placementBody } from "../../../routes/workshop/placements";
import { PAINT_CAN_ITEMS } from "../../inventory/paint-items";
import { RELEASED_ITEMS } from "../../inventory/released-items";
import { ROYALE_ITEMS } from "../../inventory/royale-items";
import { ARMAGEDDON, TITAN_ITEMS } from "../../inventory/titan-items";
import { effectiveBudgets } from "../core/trust";

/** The busiest real hour on any server ($1,700,472.91, 22 Dec 2026). */
const BUSIEST_HOUR_CENTS = 170_047_291;
const LIMIT = effectiveBudgets("official", {}).storeSpentCents;

describe("the store limit of an official server", () => {
	test("the dearest order fits on top of the busiest hour", () => {
		expect(LIMIT).toBeGreaterThanOrEqual(
			BUSIEST_HOUR_CENTS + DEAREST_ORDER_CENTS
		);
		for (const quantity of PURCHASE_QUANTITIES) {
			expect(DEAREST_ORDER_CENTS).toBeGreaterThanOrEqual(
				bulkTotalCents(STORE_PRICE_MAX_CENTS, quantity)
			);
		}
	});

	test("no way to price an item goes above the highest store price", () => {
		expect(STAFF_ITEM_PRICE_MAX).toBeLessThanOrEqual(STORE_PRICE_MAX_CENTS);
		expect(WORKSHOP_PRICE_MAX.credits).toBeLessThanOrEqual(
			STORE_PRICE_MAX_CENTS
		);
		const placement = (price: number) =>
			placementBody.safeParse({
				currency: "credits",
				destination: "shop",
				price,
			}).success;
		expect(placement(STORE_PRICE_MAX_CENTS)).toBe(true);
		expect(placement(STORE_PRICE_MAX_CENTS + 1)).toBe(false);
		for (const item of [
			...PAINT_CAN_ITEMS,
			...RELEASED_ITEMS,
			...ROYALE_ITEMS,
			...TITAN_ITEMS,
		]) {
			expect(item.price).toBeLessThanOrEqual(STORE_PRICE_MAX_CENTS);
		}
	});

	test("the game can ask for an item at the highest price", () => {
		expect(
			StorePurchasePayload.safeParse({
				expectedUnitPriceCents: STORE_PRICE_MAX_CENTS,
				itemRef: "4976",
				quantity: 10,
			}).success
		).toBe(true);
	});

	test("ten Armageddons fit, and do not page staff in a quiet hour", () => {
		const order = bulkTotalCents(ARMAGEDDON.price, 10);
		expect(order).toBe(127_499_150);
		expect(BUSIEST_HOUR_CENTS + order).toBeLessThanOrEqual(LIMIT);
		expect(order).toBeLessThan(BUDGET_UNUSUAL.storeSpentCents ?? 0);
	});

	test("staff hear of unusual spending long before the limit", () => {
		const unusual = BUDGET_UNUSUAL.storeSpentCents ?? 0;
		expect(unusual).toBeGreaterThan(BUSIEST_HOUR_CENTS);
		expect(unusual).toBeLessThan(LIMIT * BUDGET_WARN_FRACTION);
	});

	test("fees, stakes and player-to-player limits are what they were", () => {
		expect(DEFAULT_BUDGETS.official.creditsSpentCents).toBe(250_000_000);
		expect(DEFAULT_BUDGETS.official.p2pTransfersCents).toBe(5_000_000);
		expect(DEFAULT_BUDGETS.community.storeSpentCents).toBe(0);
	});

	test("gems have their own limit, and staff hear of them earlier (#233)", () => {
		const { gemsSpent } = DEFAULT_BUDGETS.official;
		const unusual = BUDGET_UNUSUAL.gemsSpent ?? 0;
		expect(unusual).toBeGreaterThan(0);
		expect(unusual).toBeLessThan(gemsSpent * BUDGET_WARN_FRACTION);
		expect(DEFAULT_BUDGETS.community.gemsSpent).toBe(0);
	});
});
