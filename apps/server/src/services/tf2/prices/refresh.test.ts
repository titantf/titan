// The backpack.tf call and what an answer does to an item's row (#1375). No
// test here reaches the network or a database.
import { describe, expect, test } from "bun:test";

import { refusalAlert } from "../../../jobs/tf2-item-prices";
import { readListings } from "./backpack-tf";
import { currencyPrice, PRICE_MAX_AGE_MS, PRICE_PRIORITY } from "./item-prices";
import { answeredRow } from "./refresh";

const NOW = Date.UTC(2026, 11, 22);
const HOUR_MS = 3_600_000;

const answering = (response: () => Response, seen: string[] = []) =>
	((url: URL) => {
		seen.push(String(url));
		return Promise.resolve(response());
	}) as unknown as typeof fetch;

const ask = (response: () => Response, seen?: string[]) =>
	readListings({
		fetch: answering(response, seen),
		name: "Strange Rocket Launcher",
		token: "test-token",
	});

describe("reading listings", () => {
	test("asks for one item name of TF2", async () => {
		const seen: string[] = [];
		const answer = await ask(() => Response.json({ listings: [1] }), seen);
		expect(answer).toEqual({ listings: [1], outcome: "listings" });
		const url = new URL(seen[0] ?? "");
		expect(url.origin + url.pathname).toBe(
			"https://backpack.tf/api/classifieds/listings/snapshot"
		);
		expect(url.searchParams.get("sku")).toBe("Strange Rocket Launcher");
		expect(url.searchParams.get("appid")).toBe("440");
	});

	test("waits as long as a 429 asks", async () => {
		const headers = { "retry-after": "120" };
		const answer = await ask(() => new Response("", { headers, status: 429 }));
		expect(answer).toEqual({ outcome: "limited", retryMs: 120_000 });
	});

	test("tells a refused token from an unknown item and an outage", async () => {
		const outcome = async (status: number) =>
			(await ask(() => new Response("", { status }))).outcome;
		expect(await outcome(401)).toBe("refused");
		expect(await outcome(403)).toBe("refused");
		expect(await outcome(404)).toBe("unknown");
		expect(await outcome(400)).toBe("failed");
		expect(await outcome(502)).toBe("failed");
	});

	test("a refusal says whether it was the token, without the token", async () => {
		const refused = async (status: number) => {
			const answer = await ask(() => new Response("", { status }));
			expect(answer).toEqual({ outcome: "refused", status });
			return refusalAlert(status);
		};
		const token = await refused(401);
		const blocked = await refused(403);
		expect(token.kind).toBe("backpack-tf-token");
		expect(token.message).toContain("401");
		expect(blocked.kind).toBe("backpack-tf-blocked");
		expect(blocked.message).toContain("403");
		for (const { message } of [token, blocked]) {
			expect(message).not.toContain("test-token");
			expect(message).not.toContain("http");
		}
	});

	test("a name without listings is unknown, so the next one is tried", async () => {
		const body = {
			appid: 440,
			createdAt: 1_798_182_090,
			sku: "Non-Craftable The Scorch Shot",
		};
		expect(await ask(() => Response.json(body))).toEqual({
			outcome: "unknown",
		});
	});

	test("an answer that is not a list of listings is a failure", async () => {
		expect(await ask(() => new Response("<html>"))).toEqual({
			outcome: "failed",
		});
		expect(await ask(() => Response.json({}))).toEqual({ outcome: "failed" });
	});
});

describe("a row after an answer", () => {
	const row = { nameAt: 0, priority: PRICE_PRIORITY.trade };

	test("keeps the price and rests, longer for a backpack's item", () => {
		const price = { listings: 40, scrap: 18 };
		expect(answeredRow(row, price, 1, NOW)).toEqual({
			fetchedAt: new Date(NOW),
			listings: 40,
			nameAt: 0,
			nextFetchAt: new Date(NOW + 6 * HOUR_MS),
			scrap: 18,
		});
		const backpack = { nameAt: 0, priority: PRICE_PRIORITY.backpack };
		expect(answeredRow(backpack, price, 1, NOW).nextFetchAt).toEqual(
			new Date(NOW + 24 * HOUR_MS)
		);
	});

	test("tries the next name before it gives up", () => {
		expect(answeredRow(row, null, 2, NOW)).toEqual({ nameAt: 1 });
		expect(answeredRow({ ...row, nameAt: 1 }, null, 2, NOW)).toMatchObject({
			nameAt: 0,
			scrap: null,
		});
	});

	test("an empty answer keeps the price while it is young enough", () => {
		const priced = (age: number) => ({
			...row,
			fetchedAt: new Date(NOW - age),
			scrap: 18,
		});
		expect(answeredRow(priced(HOUR_MS), null, 1, NOW)).toEqual({
			nameAt: 0,
			nextFetchAt: new Date(NOW + 6 * HOUR_MS),
		});
		expect(
			answeredRow(priced(PRICE_MAX_AGE_MS + HOUR_MS), null, 1, NOW)
		).toMatchObject({ fetchedAt: new Date(NOW), listings: 0, scrap: null });
	});
});

describe("keys and metal", () => {
	test("have the shop's key price and their own weight", () => {
		expect(currencyPrice(5021, 504)).toMatchObject({
			gems: 50_400,
			scrap: 504,
			source: "shop",
		});
		expect(currencyPrice(5002, 504)).toMatchObject({
			gems: 900,
			scrap: 9,
			source: "metal",
		});
		expect(currencyPrice(205, 504)).toBeUndefined();
	});

	test("a key at the market's price says what it was taken from", () => {
		const updatedAt = new Date(NOW).toISOString();
		const market = {
			gems: 66_700,
			keyScrap: 504,
			listings: 40,
			scrap: 667,
			source: "listings",
			updatedAt,
		} as const;
		expect(currencyPrice(5021, 667, market)).toEqual({
			gems: 66_700,
			keyScrap: 667,
			listings: 40,
			scrap: 667,
			source: "shop",
			updatedAt,
		});
		expect(currencyPrice(5002, 667, market)).toMatchObject({
			keyScrap: 667,
			listings: 0,
			scrap: 9,
		});
	});
});
