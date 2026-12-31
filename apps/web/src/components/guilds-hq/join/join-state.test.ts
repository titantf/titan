import { describe, expect, test } from "bun:test";

import { joinedText, joinState, leaveText, removeText } from "./join-state";

describe("what the join button does", () => {
	test("an invited player is let in, whatever the guild takes", () => {
		for (const mode of ["open", "request", "invite"] as const) {
			expect(joinState(mode, "invite")).toBe("accept");
		}
	});

	test("a waiting request does not hide Join once the guild is open", () => {
		expect(joinState("request", "request")).toBe("sent");
		expect(joinState("open", "request")).toBe("join");
	});

	test("a player with nothing open joins, asks or waits for an invite", () => {
		expect(joinState("open", null)).toBe("join");
		expect(joinState("request", null)).toBe("ask");
		expect(joinState("invite", null)).toBe("closed");
	});

	test("the message follows the server's answer", () => {
		expect(joinedText("joined", "OURS")).toBe("Welcome to [OURS].");
		expect(joinedText("requested", "OURS")).toContain("Request sent");
	});
});

describe("what leaving and removing mean (#4318)", () => {
	test("a guild that anyone may join says that they can come back", () => {
		for (const text of [leaveText, removeText]) {
			expect(text("open")).toContain("Anyone may join");
			expect(text("open")).not.toContain("only come back");
			expect(text("request")).toContain("only come back");
			expect(text("invite")).toContain("only come back");
		}
	});
});
