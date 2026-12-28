/// <reference types="bun" />
// A page read the in-game sign-in may not do (403 SCOPE, #1561) reaches the
// error boundary, which offers "Continue with Steam", and so does one that
// waits for the 16+ answer (#3455); the other refusals stay a not found.
import { describe, expect, test } from "bun:test";

import { AGE_REQUIRED_DIGEST, asAgeRequired } from "@/lib/age-required";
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

	test("orNotFound passes a missing 16+ answer on, with its digest", async () => {
		const error = asAgeRequired(
			new ApiError(403, "AGE_CONFIRMATION_REQUIRED", "Confirm your age")
		) as Error;
		await expect(orNotFound(refused(error))).rejects.toMatchObject({
			digest: AGE_REQUIRED_DIGEST,
			status: 403,
		});
		expect(await orNull(refused(error))).toBeNull();
	});

	test("orNotFound makes any other refusal a not found", async () => {
		await expect(orNotFound(refused(forbidden()))).rejects.toMatchObject({
			digest: expect.stringContaining("404"),
		});
	});

	test("a malformed id and a made-up cursor are a not found", async () => {
		const digest = expect.stringContaining("404");
		const malformed = new ApiError(400, "VALIDATION_ERROR", "Bad id");
		await expect(orNotFound(refused(malformed))).rejects.toMatchObject({
			digest,
		});
		const madeUp = new ApiError(400, "INVALID_CURSOR", "Bad cursor");
		await expect(orNotFound(refused(madeUp))).rejects.toMatchObject({ digest });
	});

	test("orNull leaves both out", async () => {
		expect(await orNull(refused(new FullSignInError()))).toBeNull();
		expect(await orNull(refused(forbidden()))).toBeNull();
		expect(await orNull(Promise.resolve("here"))).toBe("here");
	});
});
