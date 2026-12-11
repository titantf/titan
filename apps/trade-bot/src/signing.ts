// Request signing for the backend bot API. Mirrors
// apps/server/src/services/tradebot/signing.ts (same test vector in both suites).
//   canonical = `${timestamp}\n${nonce}\n${METHOD}\n${path+query}\n${sha256hex(body)}`
//   X-Bot-Signature = hex(HMAC-SHA256(BOT_HMAC_SECRET, canonical))
import { createHash, createHmac, randomBytes } from "node:crypto";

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

export interface SignedHeaders {
	authorization: string;
	"x-bot-nonce": string;
	"x-bot-signature": string;
	"x-bot-timestamp": string;
}

export function signedHeaders(input: {
	body: string;
	hmacSecret: string;
	method: string;
	now: number;
	path: string;
	token: string;
}): SignedHeaders {
	const timestamp = String(input.now);
	const nonce = randomBytes(16).toString("hex");
	return {
		authorization: `Bearer ${input.token}`,
		"x-bot-nonce": nonce,
		"x-bot-signature": signCanonical(
			input.hmacSecret,
			canonicalRequest({
				body: input.body,
				method: input.method,
				nonce,
				path: input.path,
				timestamp,
			})
		),
		"x-bot-timestamp": timestamp,
	};
}
