// Test harness for the coinflip / casino routers: a Hono app with a fake
// session (x-test-user header → user + profile) and the real global onError.
import { ProfileModel } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import type { Oid } from "./test-helpers";

/** `mount` registers the router under test (`app.route(prefix, routes)`). */
export async function buildTestApp(
	prefix: string,
	mount: (app: Hono<AppEnv>) => void
) {
	return (await buildTestClient(prefix, mount)).post;
}

/** Like `buildTestApp`, but returns both `get` (optional viewer) and `post`. */
export async function buildTestClient(
	prefix: string,
	mount: (app: Hono<AppEnv>) => void
) {
	const { onError } = await import("../../lib/http");
	const app = new Hono<AppEnv>();
	app.use(async (c, next) => {
		const id = c.req.header("x-test-user");
		const profile = id
			? await ProfileModel.findOne({ userId: id }).lean()
			: null;
		c.set(
			"user",
			id
				? ({
						id,
						name: profile?.name ?? "",
						role: "user",
						steamId: profile?.steamId,
					} as unknown as NonNullable<AppEnv["Variables"]["user"]>)
				: null
		);
		c.set(
			"profile",
			profile as unknown as NonNullable<AppEnv["Variables"]["profile"]>
		);
		await next();
	});
	mount(app);
	app.onError(onError);

	const get = (path: string, user?: Oid | string) =>
		app.request(`${prefix}${path}`, {
			headers: user ? { "x-test-user": String(user) } : {},
		});

	const post = (
		path: string,
		user: Oid | string,
		body: unknown = {},
		key: string | null = crypto.randomUUID()
	) => {
		const headers: Record<string, string> = {
			"content-type": "application/json",
			"x-test-user": String(user),
		};
		if (key) {
			headers["idempotency-key"] = key;
		}
		return app.request(`${prefix}${path}`, {
			body: JSON.stringify(body),
			headers,
			method: "POST",
		});
	};
	return { get, post };
}

export const errorCode = async (res: Response) =>
	((await res.json()) as { error?: { code?: string } }).error?.code;
