// Delivered withdrawals are read on Steam again: a reversed one is reported, a
// complete one is left alone, and a failed look stops nothing.
import { describe, expect, test } from "bun:test";

import { BackendClient } from "../src/backend";
import type { DeliveredBackend } from "../src/payout-backend";
import { verifyDelivered } from "../src/payout-verify";
import { OfferState, TradeStatus } from "../src/validator";
import { captureLogger } from "./fixtures";

type Report = Parameters<DeliveredBackend["verifyPayout"]>[0];
interface Trade {
	/** Not set: Steam does not answer about the offer. */
	state?: number;
	/** Not set: Steam does not answer about the trade. */
	status?: number;
}

function setup(trades: Record<string, Trade>) {
	const reports: Report[] = [];
	const { lines, logger } = captureLogger();
	let stopped = false;
	const answer = (value: number | undefined) =>
		value === undefined
			? Promise.reject(new Error("Steam is away"))
			: Promise.resolve(value);
	const run = () =>
		verifyDelivered({
			backend: {
				deliveredPayouts: () =>
					Promise.resolve(
						Object.keys(trades).map((id) => ({
							orderId: `order${id}`,
							tradeOfferId: id,
						}))
					),
				verifyPayout: (input) => {
					reports.push(input);
					return Promise.resolve({
						reversed: input.tradeStatus !== TradeStatus.Complete,
					});
				},
			},
			isStopped: () => stopped,
			log: logger,
			steam: {
				sentExchange: async (id) => ({
					status: await answer(trades[id]?.status),
					tradeId: `9${id}`,
				}),
				sentOffer: async (id) => ({
					createdAt: null,
					id,
					itemsToGive: [],
					itemsToReceive: 0,
					message: "",
					partner: "",
					state: await answer(trades[id]?.state),
				}),
			},
		});
	return {
		audited: () => lines.filter((l) => l.event === "payout.reversed"),
		reports,
		run,
		stop: () => {
			stopped = true;
		},
	};
}

const COMPLETE = { state: OfferState.Accepted, status: TradeStatus.Complete };

describe("delivered withdrawals", () => {
	test("a reversed one is reported and logged, a complete one is left alone", async () => {
		const { audited, reports, run } = setup({
			1: COMPLETE,
			2: { state: OfferState.Accepted, status: 6 },
		});
		await run();
		expect(reports).toEqual([
			{
				offerState: OfferState.Accepted,
				orderId: "order1",
				tradeOfferId: "1",
				tradeStatus: TradeStatus.Complete,
			},
			{
				offerState: OfferState.Accepted,
				orderId: "order2",
				tradeOfferId: "2",
				tradeStatus: 6,
			},
		]);
		expect(audited()).toHaveLength(1);
		expect(audited()[0]).toMatchObject({ orderId: "order2" });
	});

	test("without an answer about the trade nothing is reported, and the next one goes on", async () => {
		const { reports, run } = setup({
			1: { state: OfferState.Canceled },
			2: COMPLETE,
		});
		await run();
		expect(reports.map((r) => r.orderId)).toEqual(["order2"]);
	});

	test("the trade status alone is enough", async () => {
		const { reports, run } = setup({ 1: { status: 11 } });
		await run();
		expect(reports).toHaveLength(1);
		expect(reports[0]).toMatchObject({
			offerState: undefined,
			tradeStatus: 11,
		});
	});

	test("a bot that stops looks at no more", async () => {
		const { reports, run, stop } = setup({ 1: COMPLETE });
		stop();
		await run();
		expect(reports).toHaveLength(0);
	});
});

test("the client asks the backend for them and reports back", async () => {
	const asked: string[] = [];
	const client = new BackendClient({
		baseUrl: "https://titan.example.com",
		fetch: ((url: string, init: RequestInit) => {
			asked.push(`${init.method} ${new URL(url).pathname}`);
			return Promise.resolve(
				Response.json({
					payouts: [{ orderId: "a", tradeOfferId: "1" }],
					reversed: true,
				})
			);
		}) as unknown as typeof fetch,
		hmacSecret: "hmac_0123456789abcdef0123456789abcdef",
		token: "tok_0123456789abcdef0123456789abcdef",
	});
	expect(await client.deliveredPayouts()).toEqual([
		{ orderId: "a", tradeOfferId: "1" },
	]);
	expect(
		await client.verifyPayout({
			orderId: "a",
			tradeOfferId: "1",
			tradeStatus: 6,
		})
	).toMatchObject({ reversed: true });
	expect(asked).toEqual([
		"GET /api/tradebot/bot/payouts/delivered",
		"POST /api/tradebot/bot/payouts/verify",
	]);
});
