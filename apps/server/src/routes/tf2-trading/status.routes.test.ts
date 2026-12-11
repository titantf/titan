// GET /api/tf2/trading-status with the board switched on (the kit sets
// TF2_TRADING_API_ENABLED=true for the test app). off.routes.test.ts covers
// the flag left unset.
import { describe, expect, test } from "bun:test";
import type { TradingStatus } from "@hype/contracts/tf2-trading/status";
import {
	TF2_TRADING_STATUS_PATH,
	tradingStatusSchema,
} from "@hype/contracts/tf2-trading/status";
import type { SessionUser } from "./testing/kit";
import {
	call,
	expectError,
	expectLimitedPerCaller,
	expectShape,
	makeUser,
	nextIp,
	ok,
	registerOutpostSuite,
	request,
	TRADING_LIMITS,
} from "./testing/kit";

registerOutpostSuite();

const status = (user: SessionUser | null, ip?: string) =>
	request("GET", TF2_TRADING_STATUS_PATH, user, ip ? { ip } : {});

describe("GET /trading-status (board on)", () => {
	test("answers enabled true, exact shape, cached briefly, to anyone", async () => {
		const res = await status(null);
		expect(
			expectShape(tradingStatusSchema, await ok<TradingStatus>(res))
		).toEqual({ enabled: true });
		expect(res.headers.get("cache-control")).toContain("max-age=30");
		const user = await makeUser();
		expect(await ok<TradingStatus>(await status(user))).toEqual({
			enabled: true,
		});
	});

	test("the board's own routes answer instead of 404 FEATURE_OFF", async () => {
		const res = await call("GET", "/listings");
		expect(res.status).toBe(200);
	});

	test("400 on any query: the status takes none", async () => {
		await expectError(
			await request("GET", `${TF2_TRADING_STATUS_PATH}?enabled=true`),
			400,
			"VALIDATION_ERROR"
		);
	});

	test(`${TRADING_LIMITS.status.max} a minute per caller, without spending the board's reads`, async () => {
		const ip = nextIp();
		for (let i = 0; i < TRADING_LIMITS.status.max; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts in order
			await ok(await status(null, ip));
		}
		await expectError(await status(null, ip), 429, "RATE_LIMITED");
		await ok(await call("GET", "/listings", null, { ip }));
	});

	test("429 per account, and per address signed out", async () => {
		await expectLimitedPerCaller("status", (user, ip) => status(user, ip));
	});
});
