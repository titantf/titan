import { describe, expect, test } from "bun:test";

import {
	cleanServerMessage,
	SERVER_MESSAGE_MAX,
	serverMessageProblem,
} from "./server-messages";

describe("a message to the game servers (#2906)", () => {
	test("is one line that can not end the command it is in", () => {
		expect(cleanServerMessage('  Restart at 20:00;\nquit "now"  ')).toBe(
			"Restart at 20:00, quit 'now'"
		);
		expect(cleanServerMessage("Read https://titan.tf//news // soon")).toBe(
			"Read titan.tf/news / soon"
		);
		expect(cleanServerMessage("a\u2028b\tc")).toBe("a b c");
	});

	test("has something in it, and fits in the game's line", () => {
		expect(serverMessageProblem(" \n ")).toBe("Type a message first.");
		expect(serverMessageProblem("https://")).toBe("Type a message first.");
		expect(serverMessageProblem("a".repeat(SERVER_MESSAGE_MAX))).toBeNull();
		expect(serverMessageProblem("a".repeat(SERVER_MESSAGE_MAX + 1))).toContain(
			"too long"
		);
		// Two bytes each: the game counts bytes.
		expect(serverMessageProblem("ł".repeat(100))).toContain("too long");
	});
});
