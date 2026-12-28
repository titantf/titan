/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";
import { unclearPost } from "./discord-post";

describe("a Discord post without an answer (#4267)", () => {
	test("only that failure offers to post again", () => {
		const text = "The post may already be out";
		expect(unclearPost(new ApiError(503, "DISCORD_UNCLEAR", text))).toBe(text);
		expect(unclearPost(new ApiError(502, "DISCORD_ERROR", "No"))).toBeNull();
		expect(unclearPost(new Error("offline"))).toBeNull();
		expect(unclearPost(null)).toBeNull();
	});
});
