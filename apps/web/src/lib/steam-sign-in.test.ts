import { describe, expect, test } from "bun:test";

import { steamSignInUrl } from "./steam-sign-in";

describe("steamSignInUrl", () => {
	test("sends refused sign-ins to /login, which shows the error", () => {
		const url = new URL(steamSignInUrl("/plus?x=1"), "https://titan.tf");
		expect(url.pathname).toBe("/api/auth/steam/sign-in");
		expect(url.searchParams.get("callbackURL")).toBe("/plus?x=1");
		const error = new URL(
			url.searchParams.get("errorCallbackURL") ?? "",
			"https://titan.tf"
		);
		expect(error.pathname).toBe("/login");
		expect(error.searchParams.get("callbackURL")).toBe("/plus?x=1");
	});

	test("defaults to the home page", () => {
		const url = new URL(steamSignInUrl(), "https://titan.tf");
		expect(url.searchParams.get("callbackURL")).toBe("/");
	});
});
