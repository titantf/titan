/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { KeyOrder, TradebotConfig } from "../types";
import { keysFor } from "../types";
import {
	closedNotice,
	declineTitle,
	intakeState,
	monthsValid,
	orderPollInterval,
	planSavings,
	processingState,
} from "./view";

const config: TradebotConfig = {
	botOnline: true,
	botSteamId: "76561198000000001",
	enabled: true,
	keysPerMonth: 1,
	keysPerYear: 10,
	maxMonths: 36,
	mode: "bot",
	orderTtlMinutes: 30,
	plans: [
		{ keys: 1, months: 1 },
		{ keys: 10, months: 12 },
	],
	tradeUrl: "https://steamcommunity.com/tradeoffer/new/?partner=1&token=x",
};

const order = (o: Partial<KeyOrder> = {}): KeyOrder => ({
	acceptedAt: null,
	bonusMonth: false,
	botSteamId: config.botSteamId,
	code: "HYPE-K7Q2-M9XA",
	createdAt: new Date().toISOString(),
	expiresAt: new Date().toISOString(),
	failureReason: null,
	fulfilledAt: null,
	id: "o1",
	keysRequired: 1,
	lastDecline: null,
	months: 1,
	plusUntil: null,
	refundedAt: null,
	status: "pending",
	stuck: false,
	tradeOfferId: null,
	tradeUrl: config.tradeUrl,
	...o,
});

describe("keys tab view", () => {
	test("custom durations never cost more than a longer plan (monotonic price)", () => {
		expect(keysFor(config, 11)).toBeLessThanOrEqual(keysFor(config, 12));
		for (let m = 1; m < 36; m += 1) {
			expect(keysFor(config, m + 1)).toBeGreaterThanOrEqual(keysFor(config, m));
		}
		expect(keysFor(config, 24)).toBe(20);
	});

	test("custom durations are whole months up to the maximum; plans show their saving", () => {
		expect(monthsValid(config, 1)).toBe(true);
		expect(monthsValid(config, 36)).toBe(true);
		expect(monthsValid(config, 0)).toBe(false);
		expect(monthsValid(config, 37)).toBe(false);
		expect(monthsValid(config, 1.5)).toBe(false);
		expect(monthsValid(config, Number.NaN)).toBe(false);
		expect(planSavings(config, { keys: 10, months: 12 })).toBe(2);
		expect(planSavings(config, { keys: 1, months: 1 })).toBe(0);
	});

	test("paused/offline/lifetime never show the manual fallback or a plan picker", () => {
		expect(intakeState(config, false)).toBe("open");
		expect(intakeState({ ...config, mode: "paused" }, false)).toBe("paused");
		expect(intakeState({ ...config, botOnline: false }, false)).toBe("offline");
		expect(intakeState(config, true)).toBe("lifetime");
	});

	test("closed orders explain what happened", () => {
		expect(closedNotice(order({ status: "cancelled" }))?.message).not.toContain(
			"No valid trade offer"
		);
		expect(closedNotice(order({ status: "expired" }))?.title).toContain(
			"expired"
		);
		expect(closedNotice(order({ status: "fulfilled" }))).toBeNull();
		expect(
			declineTitle({
				at: null,
				code: "STEAM_FAILED",
				kind: "released",
				message: "",
			})
		).toContain("did not complete");
		expect(
			declineTitle({
				at: null,
				code: "WRONG_COUNT",
				kind: "declined",
				message: "",
			})
		).toContain("declined");
	});

	test("long-running processing switches to the slow state and slower polling", () => {
		const now = Date.now();
		const fresh = order({
			acceptedAt: new Date(now - 30_000).toISOString(),
			status: "accepted",
		});
		const old = order({
			acceptedAt: new Date(now - 11 * 60_000).toISOString(),
			status: "accepted",
		});
		expect(processingState(fresh, now)).toBe("normal");
		expect(processingState(old, now)).toBe("slow");
		expect(
			processingState(order({ status: "accepted", stuck: true }), now)
		).toBe("slow");
		expect(orderPollInterval(fresh, now)).toBe(4000);
		expect(orderPollInterval(old, now)).toBe(30_000);
		expect(orderPollInterval(order({ status: "held" }), now)).toBe(30_000);
		expect(orderPollInterval(order({ status: "fulfilled" }), now)).toBe(false);
	});
});
