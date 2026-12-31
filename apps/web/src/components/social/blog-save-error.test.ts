/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";

import { blogProblem } from "./blog-save-error";

const refused = (details?: unknown) =>
	new ApiError(400, "VALIDATION_ERROR", "Invalid input", details);

describe("blogProblem", () => {
	test("names the refused field and what to write", () => {
		expect(
			blogProblem(refused({ fieldErrors: { patchNumber: ["Invalid"] } }))
		).toBe(
			"Linked patch number: use letters, digits, dots and dashes, such as 2.5."
		);
		expect(
			blogProblem(refused({ fieldErrors: { banner: ["Invalid"] } }))
		).toStartWith("Banner: ");
	});

	test("leaves every other error to the usual toast", () => {
		expect(blogProblem(refused())).toBeNull();
		expect(
			blogProblem(refused({ fieldErrors: { toString: ["Invalid"] } }))
		).toBeNull();
		expect(blogProblem(new Error("offline"))).toBeNull();
	});
});
