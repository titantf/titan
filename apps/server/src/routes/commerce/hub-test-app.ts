// Test harness of the hub route suites (hub*.routes.test.ts): the commerce
// router behind a tiny session stand-in. `x-test-user` is the user id and
// `x-test-role` the role, so one request can be made as any player or staff
// member without Steam. Import it AFTER setting DATABASE_URL (it loads the
// server modules, which connect on import).
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import type { Oid } from "../../services/commerce/test-helpers";

const { onError } = await import("../../lib/http");
const { commerceRoutes } = await import("../commerce");

export type TestRole = "user" | "mod" | "admin" | "root";

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({
					id,
					name: `test-${id.slice(-4)}`,
					role: c.req.header("x-test-role") ?? "user",
				} as unknown as NonNullable<AppEnv["Variables"]["user"]>)
			: null
	);
	// onError writes a 500 to the request's log, a staff action its name.
	const silent = () => undefined;
	const log = { error: silent, set: silent, warn: silent };
	c.set("log", log as unknown as AppEnv["Variables"]["log"]);
	await next();
});
app.route("/api/commerce", commerceRoutes);
app.onError(onError);

export interface CallOptions {
	/** Who makes the request; omit for a signed-out request. */
	as?: Oid | string | null;
	body?: unknown;
	/** Idempotency-Key; a fresh one by default on mutations, `null` for none. */
	key?: string | null;
	role?: TestRole;
}

export function call(
	method: "DELETE" | "GET" | "PATCH" | "POST" | "PUT",
	path: string,
	{ as = null, body, key, role = "user" }: CallOptions = {}
): Promise<Response> {
	const headers: Record<string, string> = {};
	if (as) {
		headers["x-test-user"] = String(as);
		headers["x-test-role"] = role;
	}
	const mutation = method !== "GET";
	if (mutation) {
		headers["content-type"] = "application/json";
		const idempotencyKey = key === undefined ? crypto.randomUUID() : key;
		if (idempotencyKey) {
			headers["idempotency-key"] = idempotencyKey;
		}
	}
	return Promise.resolve(
		app.request(`/api/commerce${path}`, {
			body: mutation ? JSON.stringify(body ?? {}) : undefined,
			headers,
			method,
		})
	);
}

/** Parsed JSON body of a response. */
export const json = async <T = Record<string, unknown>>(
	res: Response
): Promise<T> => (await res.json()) as T;

export const errorCode = async (res: Response): Promise<string> =>
	(await json<{ error: { code: string } }>(res)).error.code;
