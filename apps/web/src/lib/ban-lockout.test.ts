/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { ApiError } from "@/lib/api-client";
import {
	BAN_OPEN_PAGES,
	isBannedError,
	isBanOpenPage,
	leaveForBanned,
	readBanToken,
} from "@/lib/ban-lockout";

describe("pages open during a ban", () => {
	test("the ban page, the rules and the legal pages, with their subpaths", () => {
		for (const page of BAN_OPEN_PAGES) {
			expect(isBanOpenPage(page)).toBe(true);
			expect(isBanOpenPage(`${page}/more`)).toBe(true);
		}
	});

	test("every other page is closed", () => {
		expect(isBanOpenPage("/")).toBe(false);
		expect(isBanOpenPage("/bans")).toBe(false);
		expect(isBanOpenPage("/banned-players")).toBe(false);
		expect(isBanOpenPage("/rulesets")).toBe(false);
		expect(isBanOpenPage("/settings/privacy")).toBe(false);
	});
});

describe("the ban token in the link", () => {
	const now = Date.UTC(2026, 11, 22);
	const tokenUntil = (ms: number) =>
		`76561198000000001.${Math.floor(ms / 1000)}.${"a".repeat(43)}`;

	test("a live one is passed on", () => {
		const token = tokenUntil(now + 60_000);
		expect(readBanToken(token, now)).toEqual({ expired: false, token });
	});

	test("an expired one is dropped and reported", () => {
		expect(readBanToken(tokenUntil(now), now)).toEqual({ expired: true });
	});

	test("anything else is ignored", () => {
		expect(readBanToken(undefined, now)).toEqual({ expired: false });
		expect(readBanToken("76561198000000001", now)).toEqual({ expired: false });
	});
});

describe("the API's ban answer", () => {
	test("only a 403 with the code BANNED", () => {
		expect(isBannedError(new ApiError(403, "BANNED", "m"))).toBe(true);
		expect(isBannedError(new ApiError(403, "FORBIDDEN", "m"))).toBe(false);
		expect(isBannedError(new ApiError(401, "BANNED", "m"))).toBe(false);
		expect(isBannedError(new Error("BANNED"))).toBe(false);
		expect(isBannedError(null)).toBe(false);
	});

	test("an answer that is no ban never leaves the page", () => {
		expect(leaveForBanned(new ApiError(403, "FORBIDDEN", "m"))).toBe(false);
		expect(leaveForBanned(new ApiError(401, "UNAUTHORIZED", "m"))).toBe(false);
	});
});
