import { afterEach, describe, expect, test } from "bun:test";

import { readEmailLink, redeemEmailLink } from "./email-link";

const TOKEN = "a1".repeat(24);

describe("the emailed sign-in link", () => {
	test("gives the token and the page it was asked from", () => {
		const to = encodeURIComponent("/shop?sort=new&page=2");
		expect(readEmailLink(`#t=${TOKEN}&to=${to}`)).toEqual({
			returnTo: "/shop?sort=new&page=2",
			token: TOKEN,
		});
		expect(readEmailLink(`#t=${TOKEN}`)).toEqual({
			returnTo: undefined,
			token: TOKEN,
		});
	});

	test("never leads to another site", () => {
		for (const to of ["https://evil.example/", "//evil.example", "/\\evil"]) {
			const link = `#t=${TOKEN}&to=${encodeURIComponent(to)}`;
			expect(readEmailLink(link).returnTo).toBeUndefined();
		}
	});

	test("a broken token is no token", () => {
		expect(readEmailLink("").token).toBeNull();
		expect(readEmailLink("#t=short").token).toBeNull();
	});
});

describe("using the link", () => {
	const realFetch = globalThis.fetch;

	afterEach(() => {
		globalThis.fetch = realFetch;
	});

	const redeem = (answer: () => Promise<Response>) => {
		globalThis.fetch = answer as unknown as typeof fetch;
		return redeemEmailLink(TOKEN);
	};

	test("can be tried again when Titan did not judge it", async () => {
		const lost = await redeem(() =>
			Promise.reject(new TypeError("Failed to fetch"))
		);
		expect(lost).toMatchObject({ ok: false, tryAgain: true });
		expect(lost.message).toBe("You look offline. Try again.");
		for (const status of [429, 500, 502, 503]) {
			// biome-ignore lint/performance/noAwaitInLoops: one stubbed fetch at a time
			const result = await redeem(() =>
				Promise.resolve(new Response("Bad gateway", { status }))
			);
			expect(result).toMatchObject({ ok: false, tryAgain: true });
		}
	});

	test("is over when the link is bad or the account is banned", async () => {
		for (const code of ["INVALID_LINK", "BANNED_USER"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one stubbed fetch at a time
			const result = await redeem(() =>
				Promise.resolve(Response.json({ code }, { status: 403 }))
			);
			expect(result).toMatchObject({ code, ok: false, tryAgain: false });
		}
	});

	test("signs in", async () => {
		const result = await redeem(() =>
			Promise.resolve(Response.json({ ok: true }))
		);
		expect(result).toEqual({ ok: true });
	});
});
