import { describe, expect, test } from "bun:test";

import { steamSignInUrl } from "@/lib/steam-sign-in";

import { connectLoginPath, isConnectLogin } from "./connect-login";

const callbackOf = (path: string | null) =>
	new URL(path ?? "", "https://titan.example").searchParams.get("callbackURL");

describe("connectLoginPath", () => {
	test("goes back to the sign-in request, without the provider's signature", () => {
		const query = new URLSearchParams({
			ba_iat: "1",
			ba_param: "client_id",
			client_id: "titan_1",
			exp: "2",
			redirect_uri: "https://example.com/callback?a=1&b=2",
			sig: "abc",
			state: "s&t",
		});
		const back = new URL(
			callbackOf(connectLoginPath(query)) ?? "",
			"https://titan.example"
		);
		expect(back.pathname).toBe("/api/auth/oauth2/authorize");
		expect(Object.fromEntries(back.searchParams)).toEqual({
			client_id: "titan_1",
			redirect_uri: "https://example.com/callback?a=1&b=2",
			state: "s&t",
		});
	});

	test("a request too long to carry through Steam is refused", () => {
		const query = new URLSearchParams({ state: "x".repeat(2100) });
		expect(connectLoginPath(query)).toBeNull();
	});

	test("every request that is let through fits the Steam sign-in", () => {
		const fits: boolean[] = [];
		for (let length = 100; length <= 2100; length += 10) {
			const path = connectLoginPath(
				new URLSearchParams({ state: "{".repeat(length / 5) })
			);
			if (path) {
				const steam = new URL(
					steamSignInUrl(callbackOf(path) ?? ""),
					"https://titan.example"
				);
				for (const name of ["callbackURL", "errorCallbackURL"]) {
					const address = steam.searchParams.get(name) ?? "";
					// The limit in packages/auth/src/plugins/steam.ts.
					expect(address.length).toBeLessThanOrEqual(2048);
				}
			}
			fits.push(path !== null);
		}
		// Both sides of the limit were tried.
		expect(new Set(fits).size).toBe(2);
	});
});

test("only another app's sign-in request counts as one", () => {
	const path = connectLoginPath(new URLSearchParams({ client_id: "titan_1" }));
	expect(isConnectLogin(callbackOf(path) ?? "")).toBe(true);
	for (const other of ["/", "/shop", "/api/auth/callback/discord?code=1"]) {
		expect(isConnectLogin(other)).toBe(false);
	}
});
