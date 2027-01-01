// bun test packages/contracts/src/card-designers.test.ts
import { describe, expect, test } from "bun:test";

import {
	CARD_DESIGNER_DEADLINE,
	CARD_DESIGNER_DEADLINE_LABEL,
	cardDesignerApplicationsOpen,
} from "./card-designers";

describe("card designer applications", () => {
	test("close by themselves after the last day to send art", () => {
		const open = (iso: string) => cardDesignerApplicationsOpen(new Date(iso));
		expect(open("2027-01-01T12:00:00.000Z")).toBe(true);
		expect(open(`${CARD_DESIGNER_DEADLINE}T23:59:59.999Z`)).toBe(true);
		expect(open("2027-02-01T00:00:00.000Z")).toBe(false);
		expect(open("2028-01-15T12:00:00.000Z")).toBe(false);
	});

	test("the day players read is the day it closes", () => {
		const day = new Intl.DateTimeFormat("en-GB", {
			dateStyle: "long",
			timeZone: "UTC",
		});
		expect(day.format(new Date(CARD_DESIGNER_DEADLINE))).toBe(
			CARD_DESIGNER_DEADLINE_LABEL
		);
	});
});
