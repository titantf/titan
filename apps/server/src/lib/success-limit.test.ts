// bun test apps/server/src/lib/success-limit.test.ts
// The small limits an hour or a day (#4853): only what was done counts, a
// refused try is given back, and refused tries have a limit of their own.
import { afterAll, beforeAll, expect, test } from "bun:test";

import { Hono } from "hono";

import { clearTestDatabase, resetTestDatabase } from "../testing/db";
import { loadTestApp } from "../testing/test-app";

await loadTestApp();
const { mongoose, RateLimitModel } = await import("@hype/db");
const { HttpError } = await import("./errors");
const { onError } = await import("./http");
const { successLimit, TRIES_PER_MINUTE } = await import("./success-limit");
type AppEnv = import("./http").AppEnv;

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** A route that may be used twice an hour and answers as `?as=` says. */
function makeProbe(name: string) {
	const probe = new Hono<AppEnv>();
	probe.onError(onError);
	probe.post(
		"/",
		successLimit({
			by: () => name,
			key: "test.success",
			max: 2,
			windowMs: 3_600_000,
		}),
		(c) => {
			const as = c.req.query("as");
			if (as === "taken") {
				throw new HttpError(409, "NAME_TAKEN", "This name is taken");
			}
			return as === "invalid" ? c.json({}, 400) : c.json({}, 201);
		}
	);
	const send = (as: string) => probe.request(`/?as=${as}`, { method: "POST" });
	const counted = async () =>
		(await RateLimitModel.findOne({ key: `test.success:${name}` }).lean())
			?.count;
	return { counted, send };
}

test("refused tries do not use up the limit, what was done does", async () => {
	const { counted, send } = makeProbe("ann");
	const refused = ["taken", "invalid", "taken", "invalid", "taken"];
	for (const as of refused) {
		// biome-ignore lint/performance/noAwaitInLoops: one try after the other
		expect((await send(as)).status).toBe(as === "taken" ? 409 : 400);
	}
	expect(await counted()).toBe(0);

	expect((await send("done")).status).toBe(201);
	expect((await send("taken")).status).toBe(409);
	expect((await send("done")).status).toBe(201);
	expect(await counted()).toBe(2);

	const limited = await send("done");
	expect(limited.status).toBe(429);
	expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(3000);
	expect(await counted()).toBe(2);
});

test("requests at the same moment cannot pass the limit", async () => {
	const { counted, send } = makeProbe("bob");
	const answers = await Promise.all(
		Array.from({ length: 6 }, () => send("done"))
	);
	const statuses = answers.map((res) => res.status).sort();
	expect(statuses).toEqual([201, 201, 429, 429, 429, 429]);
	expect(await counted()).toBe(2);
});

test("refused tries stop after a while and may go on a minute later", async () => {
	const { send } = makeProbe("cat");
	for (let i = 0; i < TRIES_PER_MINUTE; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one try after the other
		expect((await send("invalid")).status).toBe(400);
	}
	const limited = await send("invalid");
	expect(limited.status).toBe(429);
	expect(Number(limited.headers.get("retry-after"))).toBeLessThanOrEqual(60);
});
