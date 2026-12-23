/// <reference types="bun" />
// A page read the in-game sign-in may not do (403 SCOPE, #1561) reaches the
// error boundary, which offers "Continue with Steam"; the other refusals stay
// a not found.
import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";
import { FullSignInError } from "@/lib/full-sign-in";
import { orNotFound, orNull } from "@/lib/page-read";

const refused = (error: Error) => Promise.reject<string>(error);
const forbidden = () => new ApiError(403, "FORBIDDEN", "No");

describe("page reads", () => {
	test("orNotFound passes the in-game refusal on", async () => {
		const error = new FullSignInError();
		await expect(orNotFound(refused(error))).rejects.toBe(error);
	});

	test("orNotFound makes any other refusal a not found", async () => {
		await expect(orNotFound(refused(forbidden()))).rejects.toMatchObject({
			digest: expect.stringContaining("404"),
		});
	});

	test("orNull leaves both out", async () => {
		expect(await orNull(refused(new FullSignInError()))).toBeNull();
		expect(await orNull(refused(forbidden()))).toBeNull();
		expect(await orNull(Promise.resolve("here"))).toBe("here");
	});
});
