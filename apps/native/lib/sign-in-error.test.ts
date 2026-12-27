/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { signInErrorText } from "./sign-in-error";

describe("signInErrorText", () => {
	test("a failure on our side reads as a sentence", () => {
		expect(signInErrorText("steam_sign_in_failed")).toBe(
			"Something went wrong on our side. Try again."
		);
	});

	test("a ban says where to see it", () => {
		expect(signInErrorText("banned_user")).toContain("how to appeal it");
	});

	test("an unknown code is never shown", () => {
		expect(signInErrorText("some_new_code")).toBe(
			"Sign-in did not work. Try again."
		);
	});
});
