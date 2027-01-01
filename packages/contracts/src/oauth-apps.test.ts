import { describe, expect, test } from "bun:test";

import { oauthAppCreateSchema, oauthAppUpdateSchema } from "./oauth-apps";
import {
	appWebsiteProblem,
	OAUTH_APP_REDIRECTS_MAX,
	redirectUriProblem,
} from "./oauth-apps-limits";

const app = {
	name: "Frag Tracker",
	redirectUris: ["https://frags.example/callback"],
	website: "https://frags.example",
};

describe("redirect addresses", () => {
	test("https anywhere, http only on this machine", () => {
		for (const uri of [
			"https://frags.example/callback",
			"https://frags.example/callback?from=titan",
			"http://localhost:3000/callback",
			"http://127.0.0.1:8080/",
		]) {
			expect(redirectUriProblem(uri)).toBeNull();
		}
	});

	test("anything that could send a code elsewhere is refused", () => {
		for (const uri of [
			"",
			"/callback",
			"http://frags.example/callback",
			"http://localhost.frags.example/callback",
			"https://*.frags.example/callback",
			"https://frags.example/callback#token",
			"https://frags.example/callback#",
			"https://name:pass@frags.example/callback",
			"javascript:alert(1)",
			"frags://callback",
		]) {
			expect(redirectUriProblem(uri)).toBeString();
		}
	});
});

test("an app's website is an https address", () => {
	expect(appWebsiteProblem("https://frags.example")).toBeNull();
	for (const uri of ["http://frags.example", "frags.example", "data:,x"]) {
		expect(appWebsiteProblem(uri)).toBeString();
	}
});

describe("app forms", () => {
	test("a good app passes, its name is trimmed", () => {
		const parsed = oauthAppCreateSchema.parse({ ...app, name: "  Frags  " });
		expect(parsed.name).toBe("Frags");
	});

	test("a name is stored without characters that draw nothing", () => {
		const nameOf = (name: string) =>
			oauthAppCreateSchema.safeParse({ ...app, name }).data?.name;
		expect(nameOf("Fra\u200Bg \u202E Tracker")).toBe("Frag Tracker");
		expect(nameOf("\uFF26rags")).toBe("Frags");
		expect(nameOf("Фраги Élan №7")).toBe("Фраги Élan No7");
		// Three characters a player can see, not three of any kind.
		for (const name of [
			"\u200B\u200B\u200B",
			"a\u2060\u2060b",
			"\u3164\u3164\u3164",
		]) {
			expect(nameOf(name)).toBeUndefined();
			expect(oauthAppUpdateSchema.safeParse({ name }).success).toBe(false);
		}
	});

	test("addresses: at least one, no doubles, not too many", () => {
		const ok = (redirectUris: string[]) =>
			oauthAppCreateSchema.safeParse({ ...app, redirectUris }).success;
		const [uri = ""] = app.redirectUris;
		expect(ok([])).toBe(false);
		expect(ok([uri, uri])).toBe(false);
		const many = (count: number) =>
			Array.from({ length: count }, (_, i) => `${uri}/${i}`);
		expect(ok(many(OAUTH_APP_REDIRECTS_MAX))).toBe(true);
		expect(ok(many(OAUTH_APP_REDIRECTS_MAX + 1))).toBe(false);
	});

	test("fields the owner may not set are refused", () => {
		for (const extra of [
			{ skipConsent: true },
			{ requirePKCE: false },
			{ scopes: ["email"] },
		]) {
			expect(oauthAppCreateSchema.safeParse({ ...app, ...extra }).success).toBe(
				false
			);
			expect(oauthAppUpdateSchema.safeParse(extra).success).toBe(false);
		}
	});

	test("a change needs at least one field", () => {
		expect(oauthAppUpdateSchema.safeParse({}).success).toBe(false);
		expect(oauthAppUpdateSchema.safeParse({ name: "Frags" }).success).toBe(
			true
		);
	});
});
