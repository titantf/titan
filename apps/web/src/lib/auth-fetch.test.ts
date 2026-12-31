import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { RequestTimeoutError } from "@hype/contracts/http-client";
import { LOST_CONNECTION } from "@hype/contracts/lost-connection";

import { authFetch } from "./auth-fetch";

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

const answerWith = (answer: (init?: RequestInit) => Promise<Response>) => {
	globalThis.fetch = ((_url: string, init?: RequestInit) =>
		answer(init)) as unknown as typeof fetch;
};

describe("a sign-in request", () => {
	test("without an answer ends, so its button is free again", async () => {
		answerWith(
			(init) =>
				new Promise((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () =>
						reject(init.signal?.reason)
					);
				})
		);
		const error = await authFetch("/api/auth/sign-out", {}, 10).catch(
			(caught: unknown) => caught
		);
		expect(error).toBeInstanceOf(RequestTimeoutError);
	});

	test("on a lost connection says so in our words", async () => {
		answerWith(() => Promise.reject(new TypeError("Failed to fetch")));
		await expect(authFetch("/api/auth/sign-out")).rejects.toThrow(
			LOST_CONNECTION
		);
	});

	test("gives back the answer it got", async () => {
		answerWith(() => Promise.resolve(Response.json({ ok: true })));
		const res = await authFetch(new URL("https://titan.test/api/auth/x"));
		expect(await res.json()).toEqual({ ok: true });
	});
});

test("every sign-in call of the website has the limit", () => {
	const read = (path: string) =>
		readFileSync(new URL(path, import.meta.url), "utf8");
	expect(read("./auth-client.ts")).toContain("customFetchImpl: authFetch");
	for (const path of [
		"./email-link.ts",
		"../app/connect/authorize/consent-form.tsx",
	]) {
		expect(read(path)).toContain("await authFetch(");
		expect(read(path)).not.toContain("await fetch(");
	}
});
