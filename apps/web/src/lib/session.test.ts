/// <reference types="bun" />
// getMe() (performance review, finding 12): a request without a session
// cookie is answered `null` without calling the API, and a request that
// carries one behaves as before. The cookie names live in the auth package's
// configuration, so they are derived here from its source and from Better
// Auth's own naming: a renamed prefix (or a Better Auth upgrade that names
// the cookie differently) fails this test instead of signing everybody out.
import { beforeEach, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { getCookies } from "better-auth/cookies";

import type { Me } from "./types";

const AUTH_SOURCE = readFileSync(
	join(import.meta.dir, "../../../../packages/auth/src/index.ts"),
	"utf8"
);
const COOKIE_PREFIX_RE = /cookiePrefix:\s*"(?<prefix>[^"]+)"/u;
const COOKIE_OVERRIDE_RE = /\bcookies\s*:/u;

const jar = new Map<string, string>();
const viewerCalls: string[] = [];
let viewer: Me | null = null;
let viewerError: Error | null = null;

mock.module("next/headers", () => ({
	cookies: () =>
		Promise.resolve({
			get: (name: string) =>
				jar.has(name) ? { name, value: jar.get(name) } : undefined,
			has: (name: string) => jar.has(name),
			toString: () =>
				[...jar].map(([name, value]) => `${name}=${value}`).join("; "),
		}),
	headers: () => Promise.resolve(new Headers()),
}));
mock.module("@/lib/api", () => ({
	apiGetOrNull: (path: string) => {
		viewerCalls.push(path);
		return viewerError ? Promise.reject(viewerError) : Promise.resolve(viewer);
	},
}));

const { getMe, hasSessionCookie, SESSION_COOKIE_NAMES } = await import(
	"./session"
);

const ME = { user: { id: "u1" } } as unknown as Me;
/** Widened, so the assertions compare plain strings. */
const NAMES: string[] = [...SESSION_COOKIE_NAMES];

beforeEach(() => {
	jar.clear();
	viewerCalls.length = 0;
	viewer = null;
	viewerError = null;
});

describe("the session cookie names match the auth package", () => {
	const prefix = COOKIE_PREFIX_RE.exec(AUTH_SOURCE)?.[1] ?? "";
	const nameFor = (baseURL: string) =>
		getCookies({
			advanced: {
				cookiePrefix: prefix,
				useSecureCookies: baseURL.startsWith("https://"),
			},
			baseURL,
		}).sessionToken.name;

	test("createAuth sets one cookie prefix and no per-cookie name", () => {
		expect(prefix).not.toBe("");
		expect(AUTH_SOURCE.match(new RegExp(COOKIE_PREFIX_RE, "gu"))).toHaveLength(
			1
		);
		expect(COOKIE_OVERRIDE_RE.test(AUTH_SOURCE)).toBe(false);
	});

	test("both the http and the https name are covered, and nothing else", () => {
		expect([...NAMES].sort()).toEqual(
			[nameFor("http://localhost:3001"), nameFor("https://titan.tf")].sort()
		);
		expect(NAMES).toContain(`${prefix}.session_token`);
		expect(NAMES).toContain(`__Secure-${prefix}.session_token`);
	});
});

describe("getMe", () => {
	test("no cookie at all: null, no API call", async () => {
		expect(await getMe()).toBeNull();
		expect(viewerCalls).toEqual([]);
	});

	test("only other cookies (theme, another site's session): null, no API call", async () => {
		jar.set("theme", "dark");
		jar.set("better-auth.session_token", "x");
		jar.set("hype.session_data", "x");
		jar.set("hype.dont_remember", "true");
		jar.set("xhype.session_token", "x");
		jar.set("hype.session_token.sig", "x");
		viewer = ME;
		expect(await getMe()).toBeNull();
		expect(viewerCalls).toEqual([]);
	});

	for (const name of ["hype.session_token", "__Secure-hype.session_token"]) {
		// biome-ignore lint/suspicious/noLoopFunc: each test sets viewer and beforeEach resets it; the fake fetch must read its current value
		test(`${name}: asks /api/core/viewer and returns its answer`, async () => {
			jar.set(name, "token.signature");
			viewer = ME;
			expect(await getMe()).toBe(ME);
			expect(viewerCalls).toEqual(["/api/core/viewer"]);
		});

		test(`${name} that the API does not accept: asks, gets null`, async () => {
			jar.set(name, "expired");
			expect(await getMe()).toBeNull();
			expect(viewerCalls).toEqual(["/api/core/viewer"]);
		});

		test(`${name} with an empty value still asks (the API decides)`, async () => {
			jar.set(name, "");
			expect(await getMe()).toBeNull();
			expect(viewerCalls).toEqual(["/api/core/viewer"]);
		});

		// biome-ignore lint/suspicious/noLoopFunc: each test sets viewerError and beforeEach resets it; the fake fetch must read its current value
		test(`${name}: an API failure still throws, as before`, async () => {
			jar.set(name, "token.signature");
			viewerError = new Error("API down");
			await expect(getMe()).rejects.toThrow("API down");
		});
	}

	test("hasSessionCookie reads nothing but the two names", () => {
		const asked: string[] = [];
		const store = {
			has: (name: string) => {
				asked.push(name);
				return false;
			},
		};
		expect(hasSessionCookie(store)).toBe(false);
		expect(asked.sort()).toEqual([...NAMES].sort());
	});
});
