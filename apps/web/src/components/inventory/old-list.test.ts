/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";

import { isOldList } from "./old-list";

describe("an action on an item that failed", () => {
	test("a refusal means that the page shows something old", () => {
		expect(isOldList(new ApiError(404, "ITEM_NOT_FOUND", "Gone"))).toBe(true);
		expect(isOldList(new ApiError(409, "ITEM_GONE", "Gone"))).toBe(true);
		expect(isOldList(new ApiError(400, "FAVOURITE", "Favourite"))).toBe(true);
	});

	test("too many presses, a sign-in or a lost answer do not", () => {
		expect(isOldList(new ApiError(429, "RATE_LIMITED", "Wait"))).toBe(false);
		expect(isOldList(new ApiError(401, "UNAUTHORIZED", "Sign in"))).toBe(false);
		expect(isOldList(new TypeError("Failed to fetch"))).toBe(false);
	});
});
