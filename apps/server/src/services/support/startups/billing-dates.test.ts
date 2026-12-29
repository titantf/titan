import { expect, test } from "bun:test";
import type { StartupPlan } from "@hype/db";

import { nextBillingDate } from "./billing-dates";

const at = (day: string) => new Date(`${day}T15:30:20.000Z`);

/** The next dates of an order, one press of "Next billing cycle" each. */
function dates(
	ordered: string,
	due: string,
	presses: number,
	plan: StartupPlan = "Monthly"
) {
	const out: string[] = [];
	let nextPaymentAt = at(due);
	for (let i = 0; i < presses; i += 1) {
		nextPaymentAt = nextBillingDate({
			billedFrom: at(ordered),
			nextPaymentAt,
			plan,
		});
		expect(nextPaymentAt.toISOString().slice(10)).toBe("T15:30:20.000Z");
		out.push(nextPaymentAt.toISOString().slice(0, 10));
	}
	return out;
}

test("the billing day is the day of the order", () => {
	expect(dates("2026-12-10", "2026-12-20", 3)).toEqual([
		"2027-01-10",
		"2027-02-10",
		"2027-03-10",
	]);
	expect(dates("2026-12-10", "2026-12-20", 2, "Biannually")).toEqual([
		"2027-06-10",
		"2027-12-10",
	]);
	expect(dates("2028-02-29", "2028-03-10", 4, "Annually")).toEqual([
		"2029-02-28",
		"2030-02-28",
		"2031-02-28",
		"2032-02-29",
	]);
});

test("a shorter month bills on its last day and moves no later date", () => {
	expect(dates("2027-01-31", "2027-02-10", 4)).toEqual([
		"2027-02-28",
		"2027-03-31",
		"2027-04-30",
		"2027-05-31",
	]);
});

test("a date that staff moved goes back to the billing day, never a few days on", () => {
	// Three days of delay, two days early, and the same day at another time.
	expect(dates("2026-12-10", "2027-02-13", 1)).toEqual(["2027-03-10"]);
	expect(dates("2026-12-10", "2027-02-08", 1)).toEqual(["2027-03-10"]);
	expect(
		nextBillingDate({
			billedFrom: at("2026-12-10"),
			nextPaymentAt: new Date("2027-02-10T15:30:00.000Z"),
			plan: "Monthly",
		})
	).toEqual(at("2027-03-10"));
});

test("an order from before keeps its steps", () => {
	const nextPaymentAt = at("2026-12-20");
	expect(
		nextBillingDate({ nextPaymentAt, plan: "Monthly" }).getTime() -
			nextPaymentAt.getTime()
	).toBe(2_629_746_000);
});
