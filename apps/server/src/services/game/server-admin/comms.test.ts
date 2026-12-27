// server-admin: `admin.comms` and the `comms` section. A staff mute or gag
// holds on every official server for the length staff gave it, ends by itself,
// and is lifted from any server; a server that is not ours is told nothing.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { RateLimitModel } from "@hype/db";

import type { App } from "../../../app";
import { isNetworkGagged } from "../../chat/network-gags";
import { createSimServer, type SimServer } from "../testing/sim";
import { loadComms } from "./comms";
import {
	heartbeat,
	MOD,
	PLAYER,
	resetServerAdmin,
	resultOf,
	sectionOf,
	setupServerAdmin,
	staffed,
} from "./testing";

const NONE = { gagUntil: null, muteUntil: null };
const MINUTE_MS = 60_000;

let app: App;

beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
	await RateLimitModel.deleteMany({});
});

const comms = async (sim: SimServer) =>
	sectionOf<{ gagUntil: number | null; muteUntil: number | null }>(
		await sim.snapshot(PLAYER, { sections: ["comms"] }),
		"comms"
	);

async function send(sim: SimServer, kind: "gag" | "mute", minutes: number) {
	const row = sim.emit("admin.comms", null, {
		kind,
		minutes,
		targetSteamId: PLAYER,
	});
	return resultOf(sim, await sim.flush(), row);
}

/** The minutes left until `until`, rounded. */
const minutesLeft = (until: number | null) =>
	until === null ? null : Math.round((until * 1000 - Date.now()) / MINUTE_MS);

describe("admin.comms", () => {
	test("a gag holds on another server with its length, until any server lifts it", async () => {
		const one = await staffed(app);
		const two = await createSimServer(app, { name: "Titan.TF | Two" });
		two.connect(PLAYER, "Victim");
		await heartbeat(two, 1);
		expect(await comms(two)).toEqual(NONE);

		expect((await send(one, "gag", 180)).status).toBe("applied");
		for (const sim of [one, two]) {
			// biome-ignore lint/performance/noAwaitInLoops: two servers, in order
			const told = await comms(sim);
			expect(minutesLeft(told.gagUntil)).toBe(180);
			expect(told.muteUntil).toBe(null);
		}
		expect(await isNetworkGagged(PLAYER)).toBe(true);

		const lifted = await send(two, "gag", 0);
		expect(lifted.result).toEqual({ until: null });
		expect(await comms(one)).toEqual(NONE);
		expect(await isNetworkGagged(PLAYER)).toBe(false);
	});

	test("it is over at its end with nothing run", async () => {
		const sim = await staffed(app);
		await send(sim, "mute", 10);
		const at = (minutes: number) =>
			loadComms(PLAYER, new Date(Date.now() + minutes * MINUTE_MS), {
				trust: "official",
			});
		expect((await at(9)).muteUntil).not.toBe(null);
		expect(await at(11)).toEqual(NONE);
	});

	test("the staff log line of the same action does not change the length", async () => {
		const sim = await staffed(app);
		const log = () =>
			sim.emit("admin.log", MOD, {
				action: "gag",
				kind: "action",
				message: '"Mod" gagged "Victim"',
				name: "Mod",
				targetSteamId: PLAYER,
			});
		log();
		await sim.flush();
		await send(sim, "gag", 10);
		expect(minutesLeft((await comms(sim)).gagUntil)).toBe(10);
		log();
		await sim.flush();
		expect(minutesLeft((await comms(sim)).gagUntil)).toBe(10);
	});

	test("a server that is not ours is always told no", async () => {
		const sim = await staffed(app);
		await send(sim, "gag", 60);
		for (const trust of ["community", "dev"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: two servers, in order
			expect(await loadComms(PLAYER, new Date(), { trust })).toEqual(NONE);
		}
	});
});
