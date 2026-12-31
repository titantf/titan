import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { PAGE_BACKGROUND_FIELD } from "@hype/contracts/page-background";

import { afterSync, fetchAccountPicture } from "./page-background-account";
import type { SavedPicture } from "./page-background-db";
import {
	clearPageBackground,
	pageBackgroundBlob,
	savePictureToAccount,
	setPageBackground,
	showsTo,
	syncPageBackground,
} from "./page-background-store";

// No IndexedDB here: the store keeps the picture in memory, as in a browser
// with storage off.

const ME = "a".repeat(24);
const OTHER = "b".repeat(24);
const realFetch = globalThis.fetch;

let calls: { body: unknown; headers: Headers; method: string }[] = [];
let answer: (method: string) => Response;

const blobOf = (text: string) => new Blob([text], { type: "image/webp" });
const saved = () => Response.json({ bytes: 3, height: 1440, width: 2560 });
const refused = (status: number) =>
	Response.json({ error: { code: "REFUSED", message: "No" } }, { status });
const methods = () => calls.map((call) => call.method);
const shown = async () => (await pageBackgroundBlob())?.text() ?? null;

beforeEach(() => {
	calls = [];
	answer = () => saved();
	globalThis.fetch = ((_url: string, init?: RequestInit) => {
		const method = init?.method ?? "GET";
		calls.push({
			body: init?.body,
			headers: new Headers(init?.headers),
			method,
		});
		return Promise.resolve(answer(method));
	}) as unknown as typeof fetch;
});

afterAll(() => {
	globalThis.fetch = realFetch;
});

describe("what a browser shows after asking the account", () => {
	const local = (account?: string): SavedPicture => ({
		account,
		blob: blobOf("local"),
		etag: '"1"',
		made: 1,
	});
	const remote = { blob: blobOf("remote"), etag: '"2"' };

	test("a picture that is only here always stays", () => {
		const only = local();
		expect(afterSync(only, "none", ME, 9)).toBe(only);
		expect(afterSync(only, remote, ME, 9)).toBe(only);
	});

	test("the account's picture comes to a browser without one", () => {
		expect(afterSync(null, remote, ME, 9)).toEqual({
			...remote,
			account: ME,
			made: 9,
		});
		expect(afterSync(null, "none", ME, 9)).toBeNull();
	});

	test("a saved copy follows the account", () => {
		expect(afterSync(local(ME), "same", ME, 9)?.made).toBe(1);
		expect(afterSync(local(ME), remote, ME, 9)?.etag).toBe('"2"');
		expect(afterSync(local(ME), "none", ME, 9)).toBeNull();
	});

	test("another player's copy gives way on a shared computer", () => {
		expect(afterSync(local(OTHER), "none", ME, 9)).toBeNull();
		expect(afterSync(local(OTHER), remote, ME, 9)?.account).toBe(ME);
	});
});

describe("who sees the picture", () => {
	test("one of an account shows to its player only", () => {
		expect(showsTo(ME, ME)).toBe(true);
		expect(showsTo(ME, OTHER)).toBe(false);
		expect(showsTo(ME, null)).toBe(false);
	});

	test("one that is only here shows to anyone", () => {
		expect(showsTo(null, ME)).toBe(true);
		expect(showsTo(undefined, null)).toBe(true);
	});

	test("it stays until it is known who looks", () => {
		expect(showsTo(ME, undefined)).toBe(true);
	});
});

describe("asking the account", () => {
	test("reads the picture, no picture and no change", async () => {
		answer = () => new Response("abc", { headers: { etag: '"x"' } });
		const got = await fetchAccountPicture();
		expect(got).toMatchObject({ etag: '"x"' });
		expect(calls[0]?.headers.has("If-None-Match")).toBe(false);

		answer = () => new Response(null, { status: 204 });
		expect(await fetchAccountPicture('"x"')).toBe("none");
		expect(calls[1]?.headers.get("If-None-Match")).toBe('"x"');

		answer = () => new Response(null, { status: 304 });
		expect(await fetchAccountPicture('"x"')).toBe("same");

		answer = () => refused(500);
		await expect(fetchAccountPicture()).rejects.toThrow();
	});
});

describe("the page background store", () => {
	test("signed out it stays in this browser", async () => {
		await setPageBackground(blobOf("mine"), null);
		expect(await shown()).toBe("mine");
		await clearPageBackground(null);
		expect(await shown()).toBeNull();
		expect(calls).toEqual([]);
	});

	test("signed in it is sent once, and cleared on the account too", async () => {
		await setPageBackground(blobOf("mine"), ME);
		expect(await savePictureToAccount(ME)).toBe(true);
		expect(methods()).toEqual(["PUT"]);
		const sent = calls[0]?.body as FormData;
		const file = sent.get(PAGE_BACKGROUND_FIELD) as File;
		expect(await file.text()).toBe("mine");

		await clearPageBackground(ME);
		expect(methods()).toEqual(["PUT", "DELETE"]);
		expect(await shown()).toBeNull();
	});

	test("a refused upload keeps the picture here, to send again", async () => {
		answer = () => refused(503);
		await setPageBackground(blobOf("mine"), ME);
		expect(await savePictureToAccount(ME)).toBe(false);
		expect(await shown()).toBe("mine");
		// The account's older picture does not take its place.
		await syncPageBackground(ME);
		expect(await shown()).toBe("mine");
		expect(methods()).not.toContain("GET");

		answer = () => saved();
		expect(await savePictureToAccount(ME)).toBe(true);
		// Now the account has it, so a clear that fails there removes nothing.
		answer = () => refused(503);
		await expect(clearPageBackground(ME)).rejects.toThrow();
		expect(await shown()).toBe("mine");
		answer = () => saved();
		await clearPageBackground(ME);
		expect(await shown()).toBeNull();
	});

	test("the account's picture is taken once per page load", async () => {
		answer = () => new Response("theirs", { headers: { etag: '"x"' } });
		await syncPageBackground(OTHER);
		expect(await shown()).toBe("theirs");
		// Not there for another player to put back after an undo.
		expect(await pageBackgroundBlob(ME)).toBeNull();
		expect(await pageBackgroundBlob(null)).toBeNull();
		expect(await (await pageBackgroundBlob(OTHER))?.text()).toBe("theirs");
		await syncPageBackground(OTHER);
		expect(methods()).toEqual(["GET"]);
	});
});
