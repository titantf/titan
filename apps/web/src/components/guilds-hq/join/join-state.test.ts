import { describe, expect, test } from "bun:test";

import { joinState, joinsAtOnce } from "./join-state";

describe("what the join button does", () => {
	test("an invited player is let in, whatever the guild takes", () => {
		for (const mode of ["open", "request", "invite"] as const) {
			expect(joinState(mode, "invite")).toBe("accept");
		}
		expect(joinsAtOnce("accept")).toBe(true);
	});

	test("a waiting request does not hide Join once the guild is open", () => {
		expect(joinState("request", "request")).toBe("sent");
		expect(joinState("open", "request")).toBe("join");
		expect(joinsAtOnce("join")).toBe(true);
	});

	test("a player with nothing open joins, asks or waits for an invite", () => {
		expect(joinState("open", null)).toBe("join");
		expect(joinState("request", null)).toBe("ask");
		expect(joinState("invite", null)).toBe("closed");
		expect(joinsAtOnce("ask")).toBe(false);
	});
});
