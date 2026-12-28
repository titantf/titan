/// <reference types="bun" />
// The viewer's own damage in the hunt: a read that failed is not "no damage"
// (#3479).
import { afterEach, describe, expect, test } from "bun:test";

import { platform, setPlatform } from "@/lib/platform";

import { fetchLegendsMe, legendYouOf } from "./legends-me";

const site = platform();
const answers = (status: number, body: unknown) =>
	setPlatform({
		...site,
		fetch: () => Promise.resolve(Response.json(body, { status })),
	});
const failure = (code: string) => ({ error: { code, message: "m" } });

afterEach(() => setPlatform(site));

describe("the viewer's part in the hunt", () => {
	test("no hunt is null, a failure is thrown", async () => {
		answers(404, failure("NOT_FOUND"));
		expect(await fetchLegendsMe()).toBeNull();
		answers(503, failure("DATABASE_UNAVAILABLE"));
		await expect(fetchLegendsMe()).rejects.toThrow();
		answers(200, { something: "else" });
		await expect(fetchLegendsMe()).rejects.toThrow();
	});

	test("failed, loading again and answered are three things", () => {
		const read = { data: undefined, isError: false, isPending: false };
		expect(legendYouOf(1, { ...read, isError: true })).toMatchObject({
			failed: true,
			ready: true,
		});
		expect(legendYouOf(1, { ...read, isPending: true })).toMatchObject({
			failed: false,
			ready: false,
		});
		expect(legendYouOf(1, { ...read, data: null })).toMatchObject({
			failed: false,
			ready: true,
		});
	});
});
