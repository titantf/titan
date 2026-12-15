// A Polar request that hangs ends at the gateway's timeout as an ordinary
// failed attempt: the real Polar SDK, pointed at a local server that never
// answers, is cut off, and the stop stays pending for its next attempt.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { createPolarClient } from "@hype/auth/lib/payments";
import { serve } from "bun";

import {
	type PolarSubscriptionsApi,
	polarRenewalGateway,
} from "./polar-client";
import { runRenewalStops } from "./renewal-stop-run";
import {
	banAt,
	FakePolar,
	resetRenewalFixtures,
	stopOf,
	subscriber,
} from "./renewal-stop-testing";
import { RENEWAL_STOP_RETRY_BASE_MS } from "./renewal-stops";
import { setupTestDb } from "./test-helpers";

setupTestDb("polar_client_timeout");

/** Short enough for a test; production uses POLAR_CALL_TIMEOUT_MS. */
const TIMEOUT_MS = 300;
/** How the SDK's RequestTimeoutError reads in the row's lastError (name: message). */
const TIMED_OUT = /^RequestTimeoutError: /;

let hanging: ReturnType<typeof serve>;
let api: PolarSubscriptionsApi;

beforeAll(() => {
	// Accepts every request and never answers.
	hanging = serve({
		fetch: () => new Promise<Response>(() => undefined),
		hostname: "127.0.0.1",
		port: 0,
	});
	const serverURL = `http://127.0.0.1:${hanging.port}`;
	const sdk = createPolarClient({
		POLAR_ACCESS_TOKEN: "test-only",
		POLAR_SERVER: "sandbox",
	}).subscriptions;
	// The real SDK calls, sent to the hanging server with the gateway's options.
	api = {
		list: (request, options) => sdk.list(request, { ...options, serverURL }),
		update: (request, options) =>
			sdk.update(request, { ...options, serverURL }),
	};
});

afterAll(() => {
	hanging.stop(true);
});

beforeEach(async () => {
	await resetRenewalFixtures();
});

describe("a hanging Polar", () => {
	test("both calls give up at the timeout with an error, not an outcome", async () => {
		const gateway = polarRenewalGateway(api, TIMEOUT_MS);
		const started = Date.now();
		const timedOut = { name: "RequestTimeoutError" };
		await expect(gateway.activeSubscriptions("user_1")).rejects.toMatchObject(
			timedOut
		);
		await expect(gateway.endAtPeriodEnd("sub_1")).rejects.toMatchObject(
			timedOut
		);
		expect(Date.now() - started).toBeLessThan(5000);
	}, 10_000);

	test("the run records a failed attempt and retries later; the ban stands", async () => {
		const target = await subscriber(new FakePolar());
		const now = new Date();
		await banAt(target, now);
		const summary = await runRenewalStops({
			gateway: polarRenewalGateway(api, TIMEOUT_MS),
			now,
		});
		expect(summary).toMatchObject({ done: 0, failed: 1 });
		const stop = await stopOf(target.userId);
		expect(stop?.status).toBe("pending");
		expect(stop?.attempts).toBe(1);
		expect(stop?.lastError).toMatch(TIMED_OUT);
		expect(stop?.nextAttemptAt.getTime()).toBe(
			now.getTime() + RENEWAL_STOP_RETRY_BASE_MS
		);
	}, 10_000);
});
