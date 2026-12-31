/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { AGE_REQUIRED_CODE } from "@hype/contracts/age";
import { ApiError } from "@hype/contracts/http-client";

import { SCOPE_CODE } from "@/lib/full-sign-in";

import { claimRemembered } from "./referral-remembered";

async function claim(send: () => Promise<unknown>) {
	let kept = true;
	const recorded = await claimRemembered(send, () => {
		kept = false;
	});
	return { kept, recorded };
}

const refused = (status: number, code: string) => () =>
	Promise.reject(new ApiError(status, code, "No"));

describe("claimRemembered", () => {
	test("forgets the code once the referral is recorded", async () => {
		expect(await claim(() => Promise.resolve({}))).toEqual({
			kept: false,
			recorded: true,
		});
	});

	test("forgets the code when the API says no", async () => {
		for (const send of [
			refused(409, "ALREADY_REFERRED"),
			refused(403, "NOT_NEW_ACCOUNT"),
			refused(400, "INVALID_CODE"),
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			expect(await claim(send)).toEqual({ kept: false, recorded: false });
		}
	});

	test("keeps the code while the player has a step to do first", async () => {
		// The Terms, read before the 16+ question is answered.
		expect(await claim(refused(403, AGE_REQUIRED_CODE))).toEqual({
			kept: true,
			recorded: false,
		});
		// Signed in from the game: the normal Steam sign-in comes later.
		expect(await claim(refused(403, SCOPE_CODE))).toEqual({
			kept: true,
			recorded: false,
		});
	});

	test("keeps the code when the claim got no answer", async () => {
		for (const send of [
			() => Promise.reject(new TypeError("Failed to fetch")),
			refused(502, "HTTP_502"),
			refused(429, "RATE_LIMITED"),
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			expect(await claim(send)).toEqual({ kept: true, recorded: false });
		}
	});
});
