// Bot ↔ backend request signing. Mirrored byte-for-byte in
// apps/trade-bot/src/signing.ts (shared test vector in both test suites).
//
//   Authorization: Bearer <BOT_API_TOKEN>      (server stores sha256 only)
//   X-Bot-Timestamp: <unix ms>
//   X-Bot-Nonce: <16+ random bytes, hex>
//   X-Bot-Signature: hex(HMAC-SHA256(BOT_HMAC_SECRET, canonical))
//   canonical = `${timestamp}\n${nonce}\n${METHOD}\n${path+query}\n${sha256hex(body)}`
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const sha256Hex = (data: string): string =>
	createHash("sha256").update(data).digest("hex");

export function canonicalRequest(parts: {
	body: string;
	method: string;
	nonce: string;
	path: string;
	timestamp: string;
}): string {
	return [
		parts.timestamp,
		parts.nonce,
		parts.method.toUpperCase(),
		parts.path,
		sha256Hex(parts.body),
	].join("\n");
}

export const signCanonical = (secret: string, canonical: string): string =>
	createHmac("sha256", secret).update(canonical).digest("hex");

/** Constant-time compare of two hex strings (false on length mismatch). */
export function hexEqual(a: string, b: string): boolean {
	const ab = Buffer.from(a, "utf8");
	const bb = Buffer.from(b, "utf8");
	return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Bearer token check against the stored sha256 (hash both sides → fixed length). */
export const tokenMatches = (token: string, expectedSha256: string): boolean =>
	hexEqual(sha256Hex(token), expectedSha256.toLowerCase());
