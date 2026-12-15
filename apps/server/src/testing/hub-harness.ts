// HTTP harness for the contracts hub route tests: the progression routes with
// a test user taken from headers, a JSON request helper and the hub parsers.
// Import it only after the test file has set `DATABASE_URL` (the game domains
// and routes read it on import).
import {
	ContractsHubSchema,
	type HubContract,
} from "@hype/contracts/contracts-hub";
import type { mongoose } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";

type Oid = mongoose.Types.ObjectId;

export async function hubHarness() {
	// The game domains register their handlers and reward hooks on import, as
	// in the running server.
	await import("../services/game");
	const { onError } = await import("../lib/http");
	const { progressionRoutes } = await import("../routes/progression");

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
		await next();
	});
	app.route("/api/progression", progressionRoutes);
	app.onError(onError);

	/** A request to `/api/progression{path}` as `user` (none: a visitor). */
	function send(
		method: "GET" | "POST" | "PUT",
		path: string,
		user: Oid | null,
		body: unknown = {},
		role = "user"
	) {
		const headers: Record<string, string> = {
			"content-type": "application/json",
			"idempotency-key": crypto.randomUUID(),
			"x-test-role": role,
		};
		if (user) {
			headers["x-test-user"] = String(user);
		}
		return app.request(`/api/progression${path}`, {
			body: method === "GET" ? undefined : JSON.stringify(body),
			headers,
			method,
		});
	}

	const codeOf = async (res: Response) =>
		((await res.json()) as { error: { code: string } }).error.code;
	const hubOf = async (res: Response) =>
		ContractsHubSchema.parse(await res.json());
	const card = (cards: HubContract[], id: string) =>
		cards.find((c) => c.id === id);

	return { app, card, codeOf, hubOf, send };
}
