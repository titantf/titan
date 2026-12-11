// Where a system post leads. The daily raid post opens the raid's own page,
// which is always there, never the server list (a 404 while no game server is
// registered; the Raids page links on to it while it is open).
import { describe, expect, test } from "bun:test";

import { describeSystemPost, parseLegacyPostPayload } from "./system-posts";

describe("system post links", () => {
	test("a daily raid post links to /raids", () => {
		const raid = describeSystemPost(
			"daily_raid",
			parseLegacyPostPayload("daily_raid", "Payload"),
			{ postId: "a" }
		);
		expect(raid?.href).toBe("/raids");
		expect(raid?.subtitle).toContain("Payload");
	});
});
