/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { ApiError } from "@hype/contracts/http-client";

import {
	AGE_REQUIRED_DIGEST,
	AgeRequiredError,
	asAgeRequired,
	needsAgeAnswer,
} from "./age-required";

const refusal = () =>
	new ApiError(403, "AGE_CONFIRMATION_REQUIRED", "Confirm your age");

describe("a page read before the 16+ answer", () => {
	test("the refusal gets the digest that reaches the browser", () => {
		const error = asAgeRequired(refusal());
		expect(error).toBeInstanceOf(AgeRequiredError);
		expect(error).toMatchObject({
			code: "AGE_CONFIRMATION_REQUIRED",
			digest: AGE_REQUIRED_DIGEST,
			status: 403,
		});
	});

	test("it is known in the browser by the digest alone", () => {
		const masked = Object.assign(new Error("An error occurred"), {
			digest: AGE_REQUIRED_DIGEST,
		});
		expect(needsAgeAnswer(masked)).toBe(true);
	});

	test("every other error stays as it is", () => {
		const other = new ApiError(403, "FORBIDDEN", "No");
		expect(asAgeRequired(other)).toBe(other);
		expect(needsAgeAnswer(other)).toBe(false);
		expect(needsAgeAnswer(null)).toBe(false);
	});
});
