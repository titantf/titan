// `GET /api/core/me/game` (#1319): what Steam's answer about a player means, and
// that everyone asking at the same time shares one question to Steam.
import { describe, expect, test } from "bun:test";

import { gameOf, myGame, sharedSummaries } from "./my-game";

const steamid = "76561198000000001";
const tf2 = (gameserverip?: string) => ({
	gameid: "440",
	gameserverip,
	steamid,
});

describe("gameOf", () => {
	test("a server address is the server played on", () => {
		expect(gameOf(tf2("198.51.100.7:27015"))).toEqual({
			address: "198.51.100.7:27015",
			server: null,
			state: "server",
		});
	});

	test("Steam's relay address is a server without a known address", () => {
		expect(gameOf(tf2("169.254.12.34:51234"))).toEqual({
			address: null,
			server: null,
			state: "server",
		});
	});

	test("TF2 without a server is the menu", () => {
		expect(gameOf(tf2()).state).toBe("menu");
		expect(gameOf(tf2("0.0.0.0:0")).state).toBe("menu");
	});

	test("no game, another game or no answer is unknown", () => {
		expect(gameOf({ steamid }).state).toBe("unknown");
		expect(gameOf({ gameid: "570", steamid }).state).toBe("unknown");
		expect(gameOf(null).state).toBe("unknown");
	});
});

describe("myGame", () => {
	test("one of our servers needs no Steam", async () => {
		expect(
			await myGame(
				{ serverIp: "1.2.3.4:27015", status: "SG - Titan #1" },
				steamid
			)
		).toEqual({
			address: "1.2.3.4:27015",
			server: "[SG] Titan #1",
			state: "server",
		});
	});

	test("without a Steam account it is unknown", async () => {
		expect((await myGame(null, null)).state).toBe("unknown");
	});
});

describe("sharedSummaries", () => {
	test("asks at the same time are one question, each with its own answer", async () => {
		const asked: string[][] = [];
		const summaryOf = sharedSummaries((ids) => {
			asked.push([...ids]);
			return Promise.resolve([{ gameid: "440", steamid: "a" }]);
		}, 20);
		const [a, again, b] = await Promise.all([
			summaryOf("a"),
			summaryOf("a"),
			summaryOf("b"),
		]);
		expect(asked).toEqual([["a", "b"]]);
		expect(a?.gameid).toBe("440");
		expect(again).toBe(a);
		expect(b).toBeNull();
	});

	test("the next question waits, and a failed one answers null", async () => {
		const at: number[] = [];
		const summaryOf = sharedSummaries(() => {
			at.push(Date.now());
			return Promise.reject(new Error("Steam is down"));
		}, 60);
		expect(await summaryOf("a")).toBeNull();
		expect(await summaryOf("a")).toBeNull();
		expect(at).toHaveLength(2);
		expect((at[1] ?? 0) - (at[0] ?? 0)).toBeGreaterThanOrEqual(50);
	});

	test("more than Steam takes at once goes in parts", async () => {
		const sizes: number[] = [];
		const summaryOf = sharedSummaries((ids) => {
			sizes.push(ids.length);
			return Promise.resolve([]);
		}, 5);
		await Promise.all(
			Array.from({ length: 130 }, (_, i) => summaryOf(String(i)))
		);
		expect(sizes).toEqual([100, 30]);
	});
});
