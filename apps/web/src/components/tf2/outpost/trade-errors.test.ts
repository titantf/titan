/// <reference types="bun" />
// What a trader reads when the Outpost refuses (#6749).
import { describe, expect, test } from "bun:test";
import { ApiError } from "@/lib/api-client";

import { tradeError } from "./trade-errors";

const refused = (status: number, code: string) =>
	tradeError(new ApiError(status, code, "From the server"), "Couldn't post.");

describe("tradeError", () => {
	test("a trade ban says where to read about it", () => {
		expect(refused(403, "TRADE_BANNED")).toContain("titan.tf/trade-ban");
	});

	test("too many posts says to wait", () => {
		expect(refused(429, "RATE_LIMITED")).toContain("Wait a while");
	});

	test("an unknown refusal says what was being done", () => {
		expect(refused(500, "SOMETHING")).toBe("Couldn't post.");
	});
});
