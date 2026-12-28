// Who gets the second download address, for all game servers (titantf/titan#3421):
// a mark of one server is in the answer to the others, the latest time wins,
// and only official servers take part.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SecondAddressModel } from "@hype/db";
import {
	SECOND_ADDRESS_DAYS,
	SECOND_ADDRESS_MAX,
	type SecondAddressResponse,
} from "@hype/game-contract";

import type { App } from "../../app";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { createSimServer } from "../game/testing/sim";
import { shareSecondAddresses } from "./second-address";

let app: App;
const PATH = "/server/second-address";
const NOW = new Date("2026-12-27T12:00:00Z");
const SECONDS = NOW.getTime() / 1000;

beforeAll(async () => {
	app = await setupGameTests();
}, 120_000);

beforeEach(clearGameDb);

describe("shareSecondAddresses", () => {
	test("keeps the latest time, never one in the future", async () => {
		await shareSecondAddresses(
			{ keys: [{ at: SECONDS - 60, key: "0a0b0c0d" }] },
			NOW
		);
		const older = await shareSecondAddresses(
			{
				keys: [
					{ at: SECONDS - 600, key: "0a0b0c0d" },
					{ at: SECONDS + 600, key: "ffffffff" },
				],
			},
			NOW
		);
		expect(older.keys).toEqual([
			{ at: SECONDS, key: "ffffffff" },
			{ at: SECONDS - 60, key: "0a0b0c0d" },
		]);
	});

	test("forgets a player after two weeks", async () => {
		const at = SECONDS - SECOND_ADDRESS_DAYS * 86_400 - 1;
		const { keys } = await shareSecondAddresses(
			{ keys: [{ at, key: "0a0b0c0d" }] },
			NOW
		);
		expect(keys).toEqual([]);
		expect(await SecondAddressModel.countDocuments()).toBe(0);
	});
});

describe("POST /server/second-address", () => {
	test("a mark of one server reaches the others", async () => {
		const first = await createSimServer(app);
		const second = await createSimServer(app);
		const at = Math.floor(Date.now() / 1000) - 5;
		const sent = await first.request("POST", PATH, {
			keys: [{ at, key: "0a0b0c0d" }],
		});
		expect(sent.status).toBe(200);
		const res = await second.request("POST", PATH, { keys: [] });
		expect(res.status).toBe(200);
		const { keys } = (await res.json()) as SecondAddressResponse;
		expect(keys).toEqual([{ at, key: "0a0b0c0d" }]);
	});

	test("takes only keys of the plugin, and not too many", async () => {
		const sim = await createSimServer(app);
		const send = async (keys: { at: number; key: string }[]) =>
			(await sim.request("POST", PATH, { keys })).status;
		expect(await send([{ at: 1, key: "192.0.2.1" }])).toBe(400);
		const many = Array.from({ length: SECOND_ADDRESS_MAX + 1 }, () => ({
			at: 1,
			key: "0a0b0c0d",
		}));
		expect(await send(many)).toBe(400);
	});

	test("a server that is not ours gets nothing", async () => {
		const partner = await createSimServer(app, { trust: "community" });
		const res = await partner.request("POST", PATH, { keys: [] });
		expect(res.status).toBe(403);
	});
});
