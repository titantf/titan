// HTTP harness of the Supply Store route tests: the commerce router behind a
// stub session (`x-test-user` + `x-test-role`), so a test can call a route as
// a player, a mod, an admin or root.
import { Hono } from "hono";

import type { AppEnv } from "../../../lib/http";
import { setTestEnv } from "../../../testing/test-env";
import type { Oid } from "../test-helpers";
import { makeUser, testDbUrl } from "../test-helpers";

// The server modules connect to DATABASE_URL on import.
setTestEnv({ DATABASE_URL: testDbUrl("supply-routes"), JOBS_ENABLED: "false" });
const { onError } = await import("../../../lib/http");
const { commerceRoutes } = await import("../../../routes/commerce");

export type Role = "user" | "mod" | "admin" | "root";
export interface Actor {
	id: Oid | string;
	role: Role;
}

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({
					id,
					name: "Tester",
					role: c.req.header("x-test-role") ?? "user",
				} as unknown as NonNullable<AppEnv["Variables"]["user"]>)
			: null
	);
	c.set("profile", null);
	await next();
});
app.route("/api/commerce", commerceRoutes);
app.onError(onError);

/** Call `/api/commerce<path>` as `actor` (null = signed out). */
export function send(
	method: string,
	path: string,
	actor: Actor | null,
	body?: unknown,
	key: string | null = crypto.randomUUID()
) {
	const headers: Record<string, string> = {};
	if (actor) {
		headers["x-test-user"] = String(actor.id);
		headers["x-test-role"] = actor.role;
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	if (method !== "GET" && key) {
		headers["idempotency-key"] = key;
	}
	return app.request(`/api/commerce${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
}

export const errorCode = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

/** A staff member of `role` with a fresh user id. */
export const as = (role: Role): Actor => ({
	id: crypto.randomUUID().replaceAll("-", "").slice(0, 24),
	role,
});

/** A player with a profile and `credits` cents. */
export const player = async (credits = 0): Promise<Actor> => ({
	id: await makeUser({ credits }),
	role: "user",
});

/** A valid POST /admin/supply/offers body for one item. */
export const offerBody = (
	itemId: string,
	extra: Record<string, unknown> = {}
) => ({
	currency: "credits",
	deliveryHours: 2,
	endsAt: null,
	exclusive: true,
	items: [{ itemId, quantity: 1 }],
	perPlayerLimit: 2,
	pitch: "A crate of test goods.",
	price: 500,
	sort: 0,
	stockTotal: 10,
	title: "Route crate",
	...extra,
});

export const reason = { reason: "Route test" };
export const someId = "a".repeat(24);
