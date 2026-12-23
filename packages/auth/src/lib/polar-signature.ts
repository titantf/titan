import { createHmac, timingSafeEqual } from "node:crypto";

import type { BetterAuthPlugin } from "better-auth";

const PREFIX = "whsec_";
const SCHEME = "v1,";

const sign = (key: Buffer, content: string) =>
	createHmac("sha256", key).update(content).digest();

/**
 * Webhook secrets that Polar made on or after 8 September 2026 sign with the
 * Standard Webhooks key: the base64 part of the secret, decoded. The installed
 * Polar SDK only knows the older key, the bytes of the whole secret, and would
 * refuse every event. An event with a right new signature gets the older one
 * for the SDK; any other event passes unchanged, and the SDK decides.
 */
export async function withSdkSignature(
	request: Request,
	secret: string
): Promise<Request> {
	const signatures = request.headers.get("webhook-signature");
	if (!(signatures && secret.startsWith(PREFIX))) {
		return request;
	}
	const body = await request.clone().text();
	const content = [
		request.headers.get("webhook-id"),
		request.headers.get("webhook-timestamp"),
		body,
	].join(".");
	const expected = sign(
		Buffer.from(secret.slice(PREFIX.length), "base64"),
		content
	);
	const isRight = signatures.split(" ").some((signature) => {
		const given = Buffer.from(
			signature.startsWith(SCHEME) ? signature.slice(SCHEME.length) : "",
			"base64"
		);
		return given.length === expected.length && timingSafeEqual(given, expected);
	});
	if (!isRight) {
		return request;
	}
	const headers = new Headers(request.headers);
	headers.set(
		"webhook-signature",
		SCHEME + sign(Buffer.from(secret, "utf8"), content).toString("base64")
	);
	return new Request(request.url, { body, headers, method: request.method });
}

/** Lets the Polar plugin read events signed with a newer webhook secret. */
export const polarSignature = (secret: string | undefined) =>
	({
		id: "polar-signature",
		onRequest: async (request) => {
			const { pathname } = new URL(request.url);
			if (!(secret && pathname.endsWith("/polar/webhooks"))) {
				return;
			}
			return { request: await withSdkSignature(request, secret) };
		},
	}) satisfies BetterAuthPlugin;
