import { describe, expect, test } from "bun:test";

import { stageLine, stampText } from "./format";

const STAGES = ["upcoming", "join", "waiting", "open", "done"] as const;

describe("the line under the title of Secret Santa", () => {
	test("gives the opening time of the event, also after staff moved it", () => {
		const moved = stampText("2027-12-27T12:00:00.000Z", "UTC");
		expect(stageLine("join", moved)).toContain("Open yours from 27 Dec, 12:00");
	});

	test("names no Christmas, because gifts can be opened in January too", () => {
		for (const stage of STAGES) {
			expect(stageLine(stage, "1 Jan, 00:00 UTC")).not.toContain("Christmas");
		}
	});
});
