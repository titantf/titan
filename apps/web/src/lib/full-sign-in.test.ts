/// <reference types="bun" />
// What the in-game sign-in may not do (403 SCOPE, #1561) is one kind of error
// all over the site, with one way on: the normal Steam sign-in.
import { afterEach, describe, expect, test } from "bun:test";

import { ApiError, parseApiResponse } from "@/lib/api-client";
import {
	asFullSignIn,
	continueWithSteam,
	FULL_SIGN_IN_DIGEST,
	FULL_SIGN_IN_LINE,
	FullSignInError,
	needsFullSignIn,
} from "@/lib/full-sign-in";
import { platform, setPlatform } from "@/lib/platform";
import { steamSignInUrl } from "@/lib/steam-sign-in";

const site = platform();

afterEach(() => {
	setPlatform(site);
});

/** The error the web gets for an API answer. */
async function errorOf(status: number, code: string): Promise<unknown> {
	try {
		await parseApiResponse(
			Response.json({ error: { code, message: "Not in game" } }, { status })
		);
	} catch (error) {
		return error;
	}
	return null;
}

describe("the in-game sign-in's refusal", () => {
	test("is thrown as a FullSignInError with the plain line", async () => {
		const error = await errorOf(403, "SCOPE");
		expect(error).toBeInstanceOf(FullSignInError);
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({
			code: "SCOPE",
			digest: FULL_SIGN_IN_DIGEST,
			message: FULL_SIGN_IN_LINE,
			status: 403,
		});
		expect(needsFullSignIn(error)).toBe(true);
	});

	test("leaves every other refusal as it is", async () => {
		const error = await errorOf(403, "FORBIDDEN");
		expect(error).not.toBeInstanceOf(FullSignInError);
		expect(error).toMatchObject({ code: "FORBIDDEN", message: "Not in game" });
		expect(needsFullSignIn(error)).toBe(false);
		expect(needsFullSignIn(await errorOf(401, "UNAUTHORIZED"))).toBe(false);
		const plain = new Error("x");
		expect(asFullSignIn(plain)).toBe(plain);
	});

	test("is known by its digest and in a Better Auth client error", () => {
		// A server page's error in the browser: only the digest is left.
		const fromPage = Object.assign(new Error("Server error"), {
			digest: FULL_SIGN_IN_DIGEST,
		});
		expect(needsFullSignIn(fromPage)).toBe(true);
		expect(needsFullSignIn({ error: { code: "SCOPE" }, status: 403 })).toBe(
			true
		);
		expect(needsFullSignIn({ error: null })).toBe(false);
		expect(needsFullSignIn(null)).toBe(false);
		expect(needsFullSignIn("SCOPE")).toBe(false);
	});
});

describe("continueWithSteam", () => {
	test("opens Steam in this window, back to the page, still signed in", () => {
		const done: string[] = [];
		setPlatform({
			...site,
			fetch: (path) => {
				done.push(`fetch ${path}`);
				return Promise.resolve(new Response());
			},
			signIn: (to) => {
				done.push(to);
			},
		});
		continueWithSteam(steamSignInUrl("/plus"));
		expect(done).toEqual([steamSignInUrl("/plus")]);
	});
});
