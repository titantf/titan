// The request helper the route suites drive the app with: the site's Origin,
// the user's session cookie, a JSON body and an Idempotency-Key per mutation.
import { randomUUID } from "node:crypto";

/** The part of a Hono app the client calls. */
export interface RequestTarget {
	request: (path: string, init: RequestInit) => Response | Promise<Response>;
}

export interface TestRequest {
	body?: unknown;
	/** Extra headers; an `idempotency-key` here wins over `key`. */
	headers?: Record<string, string>;
	/** Idempotency-Key of a mutation (a fresh one by default); `null` sends none. */
	key?: string | null;
	user?: { cookie: string };
}

export interface TestClientOptions {
	origin: string;
	/** Prepended to every path (e.g. `/api/market`). */
	prefix?: string;
}

export type TestCall = (
	method: string,
	path: string,
	request?: TestRequest
) => Promise<Response>;

/**
 * The Idempotency-Key a request sends: a GET never sends one, a mutation
 * sends `key`, a fresh key when none is given, and none for `null` or "".
 */
export function idempotencyKeyFor(
	method: string,
	key: string | null | undefined,
	newKey: () => string = randomUUID
): string | undefined {
	if (method === "GET" || key === null) {
		return;
	}
	return key === undefined ? newKey() : key || undefined;
}

/** Request headers of one call (Origin, cookie, JSON type, Idempotency-Key). */
export function requestHeaders(
	origin: string,
	method: string,
	{ body, headers: extra = {}, key, user }: TestRequest = {}
): Record<string, string> {
	const headers: Record<string, string> = { origin, ...extra };
	if (user) {
		headers.cookie = user.cookie;
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	if (!("idempotency-key" in headers)) {
		const idempotencyKey = idempotencyKeyFor(method, key);
		if (idempotencyKey) {
			headers["idempotency-key"] = idempotencyKey;
		}
	}
	return headers;
}

/** A `call(method, path, request)` bound to one app and origin. */
export function createTestClient(
	app: RequestTarget,
	{ origin, prefix = "" }: TestClientOptions
): TestCall {
	return async (method, path, request = {}) =>
		await app.request(`${prefix}${path}`, {
			body:
				request.body === undefined ? undefined : JSON.stringify(request.body),
			headers: requestHeaders(origin, method, request),
			method,
		});
}

interface ErrorBody {
	error: { code: string };
}

/** The `error.code` of the standard error body. */
export const errorCode = async (res: Response): Promise<string> =>
	((await res.json()) as ErrorBody).error.code;
