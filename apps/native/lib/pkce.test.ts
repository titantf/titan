/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";

import {
	AUTH_CODE_RE,
	base64UrlEncode,
	challengeFor,
	isValidVerifier,
	parseAuthCallback,
	signInUrl,
	verifierFromBytes,
} from "./pkce";

const sha256 = (bytes: Uint8Array) =>
	Promise.resolve(new Uint8Array(createHash("sha256").update(bytes).digest()));

describe("base64UrlEncode", () => {
	test("matches Node's base64url for every padding case", () => {
		for (let length = 0; length < 40; length += 1) {
			const bytes = randomBytes(length);
			expect(base64UrlEncode(new Uint8Array(bytes))).toBe(
				bytes.toString("base64url")
			);
		}
	});
});

describe("verifier", () => {
	test("32 random bytes give a valid 43-char verifier", () => {
		const verifier = verifierFromBytes(new Uint8Array(randomBytes(32)));
		expect(verifier).toHaveLength(43);
		expect(isValidVerifier(verifier)).toBe(true);
	});

	test("caps at 128 chars and rejects too little entropy", () => {
		expect(verifierFromBytes(new Uint8Array(200))).toHaveLength(128);
		expect(() => verifierFromBytes(new Uint8Array(16))).toThrow();
	});

	test("validates the RFC 7636 character set and length", () => {
		expect(isValidVerifier("a".repeat(42))).toBe(false);
		expect(isValidVerifier("a".repeat(129))).toBe(false);
		expect(isValidVerifier(`${"a".repeat(42)}+`)).toBe(false);
		expect(isValidVerifier(`${"a".repeat(40)}._~-`)).toBe(true);
	});
});

describe("challengeFor", () => {
	test("RFC 7636 appendix B vector", async () => {
		expect(
			await challengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", sha256)
		).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
	});

	test("matches the server's base64url(sha256(verifier))", async () => {
		const verifier = verifierFromBytes(new Uint8Array(randomBytes(48)));
		expect(await challengeFor(verifier, sha256)).toBe(
			createHash("sha256").update(verifier).digest("base64url")
		);
	});

	test("accepts an ArrayBuffer digest and refuses bad verifiers", async () => {
		const buffer = (bytes: Uint8Array) =>
			sha256(bytes).then((b) => b.buffer.slice(0) as ArrayBuffer);
		expect(await challengeFor("a".repeat(43), buffer)).toHaveLength(43);
		await expect(challengeFor("short", sha256)).rejects.toThrow();
	});
});

describe("signInUrl", () => {
	test("carries the callback and S256 challenge", () => {
		const url = new URL(
			signInUrl(
				"https://titan.tf",
				"hype://auth",
				"E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
			)
		);
		expect(url.pathname).toBe("/api/auth/steam/sign-in");
		expect(url.searchParams.get("callbackURL")).toBe("hype://auth");
		expect(url.searchParams.get("codeChallengeMethod")).toBe("S256");
		expect(url.searchParams.get("codeChallenge")).toHaveLength(43);
	});
});

describe("parseAuthCallback", () => {
	const code = "A1b2C3d4".repeat(6);

	test("reads the one-time code", () => {
		expect(AUTH_CODE_RE.test(code)).toBe(true);
		expect(parseAuthCallback(`hype://auth?code=${code}`)).toEqual({
			code,
			type: "code",
		});
		expect(
			parseAuthCallback(`exp://192.168.1.2:8081/--/auth?code=${code}#x`)
		).toEqual({ code, type: "code" });
	});

	test("reports server errors", () => {
		expect(parseAuthCallback("hype://auth?error=steam_state_expired")).toEqual({
			error: "steam_state_expired",
			type: "error",
		});
	});

	test("never accepts a session from the URL", () => {
		expect(
			parseAuthCallback("hype://auth?cookie=hype.session_token%3Dabc")
		).toEqual({ error: "missing_code", type: "error" });
		expect(parseAuthCallback("hype://auth?code=short")).toEqual({
			error: "missing_code",
			type: "error",
		});
	});
});
