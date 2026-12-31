// When a sponsored server is billed next. The guide promises the same day of the
// month as the order (#4867).
import type { StartupPlan } from "@hype/db";

import { STARTUP_PLAN_INFO } from "../constants";
import { DAY_MS, type OrderDoc } from "./shared";

/** Orders from before #4867 (no `billedFrom`) keep the legacy steps in seconds. */
const LEGACY_CYCLE_SECONDS: Record<StartupPlan, number> = {
	Annually: 31_556_952,
	Biannually: 15_778_476,
	Monthly: 2_629_746,
};

/** The same day and time `months` later, or the last day of a shorter month. */
function addMonths(from: Date, months: number): Date {
	const year = from.getUTCFullYear();
	const month = from.getUTCMonth() + months;
	const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
	const day = Math.min(from.getUTCDate(), lastDay);
	return new Date(Date.UTC(year, month, day) + (from.getTime() % DAY_MS));
}

/**
 * The payment date after the current one. Always counted from the order date, so
 * a short month moves no later date. A billing day less than half a period away
 * is the one that was just paid (staff moved its date), so it is passed over.
 */
export function nextBillingDate(
	order: Pick<OrderDoc, "billedFrom" | "nextPaymentAt" | "plan">
): Date {
	const current = order.nextPaymentAt.getTime();
	if (!order.billedFrom) {
		return new Date(current + LEGACY_CYCLE_SECONDS[order.plan] * 1000);
	}
	const step = STARTUP_PLAN_INFO[order.plan].months;
	const earliest = current + step * 14 * DAY_MS;
	let months = step;
	while (addMonths(order.billedFrom, months).getTime() < earliest) {
		months += step;
	}
	return addMonths(order.billedFrom, months);
}
