import { describe, expect, test } from "bun:test";
import type { EventDetail } from "@hype/contracts/events";

import { eventCard } from "./event-card";

const NOW = new Date("2026-12-28T00:00:00Z");

const detail = (event: Partial<EventDetail["event"]>) =>
	({
		event: {
			allDay: false,
			banner: "",
			canRegister: false,
			counts: { maybe: 0, yes: 0 },
			endsAt: "2026-12-31T18:00:00.000Z",
			host: null,
			startAt: "2026-12-31T16:00:00.000Z",
			title: "New Year",
			...event,
		},
	}) as unknown as EventDetail;

describe("eventCard", () => {
	test("a timed event shows its UTC day and hours", () => {
		expect(eventCard(detail({}), NOW)).toMatchObject({
			day: "31",
			hours: "16:00 to 18:00 UTC",
			month: "DEC",
		});
	});

	test("a whole day shows its own date, wherever its maker lives", () => {
		// 1 January at midnight in Singapore, and in New York.
		for (const startAt of [
			"2026-12-31T16:00:00.000Z",
			"2027-01-01T05:00:00.000Z",
		]) {
			const card = eventCard(
				detail({ allDay: true, endsAt: startAt, startAt }),
				NOW
			);
			expect(card).toMatchObject({ day: "1", hours: "All day", month: "JAN" });
			expect(card.date).toContain("1 January");
		}
	});
});
