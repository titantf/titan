// PKCE (RFC 7636) helpers for the native Steam sign-in. Platform-free so they
// are unit-tested with bun; the random bytes and the SHA-256 digest come from
// expo-crypto in lib/auth-client.ts.

/** RFC 7636 §4.1: 43–128 chars of the unreserved set. */
export const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/u;
/** The server's one-time sign-in code (48 alphanumerics). */
export const AUTH_CODE_RE = /^[A-Za-z0-9]{48}$/u;

const BASE64URL =
	"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Unpadded base64url (RFC 4648 §5) of `bytes` (arithmetic, no bit ops). */
export function base64UrlEncode(bytes: Uint8Array): string {
	let out = "";
	for (let i = 0; i < bytes.length; i += 3) {
		const chunk = Math.min(3, bytes.length - i);
		// 24-bit group, missing bytes as zero.
		const n =
			(bytes[i] ?? 0) * 65_536 +
			(chunk > 1 ? (bytes[i + 1] ?? 0) : 0) * 256 +
			(chunk > 2 ? (bytes[i + 2] ?? 0) : 0);
		const digits = [
			Math.floor(n / 262_144) % 64,
			Math.floor(n / 4096) % 64,
			Math.floor(n / 64) % 64,
			n % 64,
		];
		// 1 byte → 2 chars, 2 bytes → 3 chars, 3 bytes → 4 chars.
		for (const digit of digits.slice(0, chunk + 1)) {
			out += BASE64URL.charAt(digit);
		}
	}
	return out;
}

/** UTF-8 bytes of an ASCII verifier (no TextEncoder needed). */
export function asciiBytes(value: string): Uint8Array {
	const bytes = new Uint8Array(value.length);
	for (let i = 0; i < value.length; i += 1) {
		bytes[i] = value.charCodeAt(i) % 128;
	}
	return bytes;
}

export const isValidVerifier = (value: string): boolean =>
	VERIFIER_RE.test(value);

/**
 * Code verifier from ≥ 32 random bytes: 32 bytes → 43 base64url chars, the
 * RFC minimum with 256 bits of entropy.
 */
export function verifierFromBytes(random: Uint8Array): string {
	if (random.length < 32) {
		throw new Error("PKCE verifier needs at least 32 random bytes");
	}
	return base64UrlEncode(random.slice(0, 96));
}

/** S256 challenge = base64url(sha256(verifier)) with an injected digest. */
export async function challengeFor(
	verifier: string,
	sha256: (bytes: Uint8Array) => Promise<ArrayBuffer | Uint8Array>
): Promise<string> {
	if (!isValidVerifier(verifier)) {
		throw new Error("Invalid PKCE verifier");
	}
	const digest = await sha256(asciiBytes(verifier));
	return base64UrlEncode(
		digest instanceof Uint8Array ? digest : new Uint8Array(digest)
	);
}

/** `GET /api/auth/steam/sign-in` URL with the PKCE challenge. */
export function signInUrl(
	origin: string,
	callbackURL: string,
	challenge: string
): string {
	const url = new URL("/api/auth/steam/sign-in", origin);
	url.searchParams.set("callbackURL", callbackURL);
	url.searchParams.set("codeChallenge", challenge);
	url.searchParams.set("codeChallengeMethod", "S256");
	return url.toString();
}

export type AuthCallback =
	| { code: string; type: "code" }
	| { error: string; type: "error" };

/**
 * Parse the auth session's return URL (`hype://auth?code=…` or `?error=…`).
 * Anything else — including a legacy `?cookie=` hand-off, which the server no
 * longer sends — is an error: no session is ever read from a URL.
 */
export function parseAuthCallback(url: string): AuthCallback {
	const query = url.includes("?") ? url.slice(url.indexOf("?") + 1) : "";
	const params = new URLSearchParams(query.split("#")[0]);
	const error = params.get("error");
	if (error) {
		return { error, type: "error" };
	}
	const code = params.get("code");
	if (code && AUTH_CODE_RE.test(code)) {
		return { code, type: "code" };
	}
	return { error: "missing_code", type: "error" };
}
