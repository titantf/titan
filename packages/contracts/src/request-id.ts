/**
 * Request correlation. Every client sends `X-Request-Id` (one fresh id per
 * attempt); the API records it as the wide event's `requestId`, echoes it on
 * every response and puts it into error bodies, so a user or a support ticket
 * can quote it. Ids that do not look like a short opaque token are replaced.
 */

export const REQUEST_ID_HEADER = "X-Request-Id";

/** Accepted shape of a client-supplied request id. */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,64}$/u;

export const isValidRequestId = (value: string | null | undefined): boolean =>
	typeof value === "string" && REQUEST_ID_PATTERN.test(value);

const hex = (bytes: Uint8Array) =>
	Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** A fresh request id (UUID when the runtime has one, else 32 random hex chars). */
export function newRequestId(): string {
	const c = (globalThis as { crypto?: Crypto }).crypto;
	if (typeof c?.randomUUID === "function") {
		return c.randomUUID();
	}
	const bytes = new Uint8Array(16);
	if (typeof c?.getRandomValues === "function") {
		c.getRandomValues(bytes);
	} else {
		for (let i = 0; i < bytes.length; i += 1) {
			bytes[i] = Math.floor(Math.random() * 256);
		}
	}
	return hex(bytes);
}

/**
 * The request id to use for an incoming request: the client's value when it
 * is valid, otherwise a fresh one. A rejected value is returned (truncated to
 * 64 chars) so it can be recorded as `clientRequestId`.
 */
export function acceptRequestId(incoming: string | null | undefined): {
	id: string;
	rejected?: string;
} {
	if (isValidRequestId(incoming)) {
		return { id: incoming as string };
	}
	return incoming
		? { id: newRequestId(), rejected: incoming.slice(0, 64) }
		: { id: newRequestId() };
}

/**
 * Id for a call made while handling `parent` (a page render's API calls):
 * `<parent>.<6 hex>`, so a prefix search finds every call of that render.
 * A missing, invalid or too long parent gets a fresh id instead.
 */
export function subRequestId(parent: string | null | undefined): string {
	if (!(isValidRequestId(parent) && (parent as string).length <= 57)) {
		return newRequestId();
	}
	return `${parent}.${newRequestId().replaceAll("-", "").slice(0, 6)}`;
}
