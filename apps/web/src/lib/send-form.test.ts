/// <reference types="bun" />
// Files on a slow line: every form with files has three minutes to arrive, not
// the 20 seconds of a normal change.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { LOST_CONNECTION } from "@hype/contracts/lost-connection";

import { sendFileChange } from "@/components/servers/admin/hosts/file-changes";
import { uploadCheckQuery } from "@/components/servers/admin/plugin-uploads/upload-queries";
import { putAccountPicture } from "@/components/tf2/backdrop/page-background-account";
import { ApiError, RequestTimeoutError } from "@/lib/api-client";
import { platform, setPlatform } from "@/lib/platform";
import { FORM_TIMEOUT_MS, sendForm } from "@/lib/send-form";

const site = platform();
const realSetTimeout = globalThis.setTimeout;
let limits: number[] = [];
/** Every wait is over at once. */
let hurry = false;

beforeEach(() => {
	limits = [];
	hurry = false;
	// How long a wait was meant to be is kept.
	globalThis.setTimeout = ((run: () => void, ms = 0) => {
		limits.push(ms);
		return realSetTimeout(run, hurry ? 0 : ms);
	}) as typeof setTimeout;
});

afterEach(() => {
	globalThis.setTimeout = realSetTimeout;
	setPlatform(site);
});

const failureOf = (request: Promise<unknown>) =>
	request.then(
		() => null,
		(error: unknown) => error
	);

/** Like `fetch` while the files are on their way: no answer yet. */
const sending = () => {
	hurry = true;
	setPlatform({
		...site,
		fetch: (_path, init) =>
			new Promise((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () =>
					reject(init.signal?.reason)
				);
			}),
	});
};

describe("a form with files", () => {
	const file = new File(["x"], "a.txt");

	test("has three minutes: a page background, server files", async () => {
		for (const send of [
			() => putAccountPicture(file),
			() =>
				sendFileChange("host", "cfg", {
					files: [file],
					kind: "upload",
					replace: false,
				}),
		]) {
			sending();
			limits = [];
			// biome-ignore lint/performance/noAwaitInLoops: one upload at a time
			expect(await failureOf(send())).toBeInstanceOf(RequestTimeoutError);
			expect(limits).toEqual([FORM_TIMEOUT_MS]);
		}
	});

	test("the check of a plugin has them too, and sends no key", async () => {
		let headers = new Headers();
		setPlatform({
			...site,
			fetch: (_path, init) => {
				headers = new Headers(init?.headers);
				return Promise.resolve(Response.json({ existing: null }));
			},
		});
		const { queryFn } = uploadCheckQuery([], true, true);
		await (queryFn as (context: { signal: AbortSignal }) => Promise<unknown>)({
			signal: new AbortController().signal,
		});
		expect(limits[0]).toBe(FORM_TIMEOUT_MS);
		expect(headers.has("Idempotency-Key")).toBe(false);
	});

	test("sends the form with a key and gives the answer", async () => {
		const form = new FormData();
		form.set("file", file);
		let sent: RequestInit | undefined;
		setPlatform({
			...site,
			fetch: (_path, init) => {
				sent = init;
				return Promise.resolve(Response.json({ ok: true }));
			},
		});
		expect(await sendForm<{ ok: boolean }>("POST", "/api/x", form)).toEqual({
			ok: true,
		});
		expect(sent?.body).toBe(form);
		expect(new Headers(sent?.headers).has("Idempotency-Key")).toBe(true);
	});

	test("a refusal and a lost connection say what the API client says", async () => {
		setPlatform({
			...site,
			fetch: () =>
				Promise.resolve(
					Response.json(
						{ error: { code: "FILE_EXISTS", message: "Already there" } },
						{ status: 409 }
					)
				),
		});
		const refused = await failureOf(sendForm("PUT", "/api/x", new FormData()));
		expect(refused).toBeInstanceOf(ApiError);
		expect((refused as ApiError).code).toBe("FILE_EXISTS");
		setPlatform({
			...site,
			fetch: () => Promise.reject(new TypeError("Failed to fetch")),
		});
		const lost = await failureOf(sendForm("PUT", "/api/x", new FormData()));
		expect((lost as Error).message).toBe(LOST_CONNECTION);
	});
});
