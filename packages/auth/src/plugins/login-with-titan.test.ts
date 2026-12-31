// Login with Titan (#539): what a sign-in request may not ask for, and which
// of the provider's own routes stay closed. The whole flow runs in
// apps/server/src/routes/login-with-titan.test.ts.
import { describe, expect, test } from "bun:test";

import { isBlockedAuthPath } from "../lib/blocked-paths";
import { refusedParameter } from "./login-with-titan";

describe("refusedParameter", () => {
	test("a plain sign-in request passes", () => {
		expect(refusedParameter({ scope: "openid profile" })).toBeNull();
		expect(refusedParameter({ prompt: "none" })).toBeNull();
		expect(refusedParameter({ prompt: "consent" })).toBeNull();
	});

	test("tokens nobody can take back and a second Steam sign-in are refused", () => {
		for (const input of [
			{ resource: "https://frags.example" },
			{ max_age: "0" },
			{ prompt: "login" },
			{ prompt: "consent select_account" },
			{ prompt: "create" },
			{ prompt: "something-new" },
		]) {
			expect(refusedParameter(input)).toBeString();
		}
	});

	test("the name and avatar need the profile scope", () => {
		for (const name of ["name", "picture", "given_name", "family_name"]) {
			const claims = { userinfo: { [name]: null } };
			for (const asked of [claims, JSON.stringify(claims)]) {
				expect(
					refusedParameter({ claims: asked, scope: "openid" })
				).toBeString();
				expect(
					refusedParameter({ claims: asked, scope: "openid profile" })
				).toBeNull();
				// The provider fills in the app's own scopes.
				expect(refusedParameter({ claims: asked })).toBeNull();
			}
		}
	});

	test("other claims pass, unreadable ones too", () => {
		for (const claims of [
			JSON.stringify({ userinfo: { steam_id: null, sub: null } }),
			JSON.stringify({ userinfo: null }),
			"null",
			"{not json",
		]) {
			expect(refusedParameter({ claims, scope: "openid" })).toBeNull();
		}
	});
});

describe("the provider's own routes", () => {
	test("managing apps and consents is closed over HTTP", () => {
		for (const path of [
			"/oauth2/client/rotate-secret",
			"/oauth2/create-client",
			"/oauth2/delete-client",
			"/oauth2/delete-consent",
			"/oauth2/end-session",
			"/oauth2/get-clients",
			"/oauth2/get-consents",
			"/oauth2/public-client",
			"/oauth2/register",
			"/oauth2/update-client",
			"/oauth2/update-consent",
			"/token",
		]) {
			expect(isBlockedAuthPath(path)).toBe("not-found");
		}
	});

	test("the sign-in flow itself stays open", () => {
		for (const path of [
			"/jwks",
			"/oauth2/authorize",
			"/oauth2/consent",
			"/oauth2/introspect",
			"/oauth2/revoke",
			"/oauth2/token",
			"/oauth2/userinfo",
		]) {
			expect(isBlockedAuthPath(path)).toBeNull();
		}
	});
});
