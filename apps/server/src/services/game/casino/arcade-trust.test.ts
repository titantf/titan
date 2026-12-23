// The in-game casino gate per server (arcade.ts `arcadeFixedFor`), read the
// way the plugin reads it: the full snapshot at connect and players:revs.
// 13 Dec 2026: every player, adults who answered 18+ included, was told to
// confirm they are 18+, because the `arcade` section never reached the game
// server and the plugin fails closed. The public server is a dev row written
// straight into the database, which runs as community (no casino capability,
// no private sections). Now: a casino server sends the player's own answer,
// any other server sends the hidden body (the plugin hides the casino), and
// a dev server keeps refusing players outside its dev list.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { GameServerModel, ProfileModel, UserModel } from "@hype/db";
import { DEV_RESTRICTED_ERROR } from "@hype/game-contract";

import type { App } from "../../../app";
import { forgetServerTokens } from "../../servers/tokens";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { ARCADE_OFF_SERVER } from "./arcade";
import { join } from "./casino-test-helpers";

const ADULT = "76561198000000301";
const MINOR = "76561198000000302";
const NO_ANSWER = "76561198000000303";
const STAFF = "76561198000000304";
const PUBLIC = "203.0.113.9:27015"; // TEST-NET-3: public, never routed

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests(["GamePresence", "GamePlayerRev"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/** A titan.tf account that signed in with Steam and answered (or not). */
const linked = (steamId: string, fields: Record<string, unknown> = {}) =>
	UserModel.create({
		email: `${steamId}@steam.invalid`,
		emailVerified: true,
		name: `Linked ${steamId.slice(-3)}`,
		steamId,
		...fields,
	});

type Snap = Awaited<ReturnType<SimServer["snapshot"]>>;

const arcadeOf = (res: Snap) =>
	(res.body?.sections as Record<string, unknown> | undefined)?.arcade;

/** The `arcade` section of the full snapshot (what the plugin fetches at connect). */
async function arcadeOnConnect(sim: SimServer, steamId: string) {
	const res = await sim.snapshot(steamId);
	expect(res.status).toBe(200);
	return arcadeOf(res);
}

/** Write a server row straight into the database, past the model hooks. */
async function rawSet(sim: SimServer, fields: Record<string, unknown>) {
	const doc = await GameServerModel.findById(sim.serverId).lean();
	await GameServerModel.collection.updateOne(
		{ _id: doc?._id },
		{ $set: fields }
	);
	forgetServerTokens(sim.serverId);
}

/** The 13 Dec public server: a dev row on a public, unlocked address. */
async function rawPublicDevServer(): Promise<SimServer> {
	const sim = await createSimServer(app, { trust: "community" });
	await rawSet(sim, {
		address: PUBLIC,
		devSteamIds: [STAFF],
		locked: false,
		trust: "dev",
	});
	return sim;
}

describe("on a casino server (official)", () => {
	test("an adult who answered 18+ is allowed", async () => {
		await linked(ADULT, { ageBracket: "18plus" });
		const sim = await createSimServer(app);
		await join(sim, [ADULT]);
		expect(await arcadeOnConnect(sim, ADULT)).toEqual({
			adult: true,
			answer: "18plus",
			enabled: true,
		});
	});

	test("under 18, 16+ only and no answer are refused (adult false, casino on)", async () => {
		await linked(MINOR, { ageBracket: "under18" });
		await linked(NO_ANSWER, { ageBracket: "16plus" });
		const sim = await createSimServer(app);
		await join(sim, [MINOR, NO_ANSWER]);
		const bodies = await Promise.all(
			[MINOR, NO_ANSWER].map((id) => arcadeOnConnect(sim, id))
		);
		expect(bodies).toEqual([
			{ adult: false, answer: "under18", enabled: true },
			{ adult: false, answer: "none", enabled: true },
		]);
	});

	test("staff go by their own answer, like the website", async () => {
		await linked(STAFF, { ageBracket: "18plus", role: "admin" });
		await linked(NO_ANSWER, { role: "mod" });
		const sim = await createSimServer(app);
		await join(sim, [STAFF, NO_ANSWER]);
		expect(await arcadeOnConnect(sim, STAFF)).toEqual({
			adult: true,
			answer: "18plus",
			enabled: true,
		});
		expect(await arcadeOnConnect(sim, NO_ANSWER)).toEqual({
			adult: false,
			answer: "none",
			enabled: true,
		});
	});

	test("a player never linked to titan.tf is refused until they answer", async () => {
		const sim = await createSimServer(app);
		await join(sim, [NO_ANSWER]);
		expect(await arcadeOnConnect(sim, NO_ANSWER)).toEqual({
			adult: false,
			answer: "none",
			enabled: true,
		});
		const profile = await ProfileModel.findOne({ steamId: NO_ANSWER }).lean();
		await UserModel.updateOne(
			{ _id: profile?.userId },
			{ $set: { ageBracket: "18plus" } }
		);
		expect(await arcadeOnConnect(sim, NO_ANSWER)).toEqual({
			adult: true,
			answer: "18plus",
			enabled: true,
		});
	});
});

describe("on a server that runs no casino", () => {
	test("the 13 Dec public dev row runs as community: hidden, not refused", async () => {
		await linked(ADULT, { ageBracket: "18plus" });
		await linked(MINOR, { ageBracket: "under18" });
		const sim = await rawPublicDevServer();
		await join(sim, [ADULT, MINOR]);
		const bodies = await Promise.all(
			[ADULT, MINOR].map((id) => arcadeOnConnect(sim, id))
		);
		expect(bodies).toEqual([ARCADE_OFF_SERVER, ARCADE_OFF_SERVER]);
		// Listed in the revs, so the plugin always fetches it.
		const { revs } = await sim.revs([ADULT]);
		expect(revs[ADULT]).toHaveProperty("arcade");
	});

	test("an official server whose capabilities leave out casino: hidden", async () => {
		await linked(ADULT, { ageBracket: "18plus" });
		const sim = await createSimServer(app);
		await rawSet(sim, {
			capabilities: ["session", "progress", "settings", "social", "value"],
		});
		await join(sim, [ADULT]);
		expect(await arcadeOnConnect(sim, ADULT)).toEqual(ARCADE_OFF_SERVER);
	});

	test("the hidden body never carries the answer, whatever the player", async () => {
		await linked(ADULT, { ageBracket: "18plus" });
		const sim = await createSimServer(app, { trust: "community" });
		await join(sim, [ADULT]);
		const res = await sim.snapshot(ADULT, { sections: ["arcade"] });
		expect(res.status).toBe(200);
		expect(arcadeOf(res)).toEqual({
			adult: false,
			answer: "none",
			enabled: false,
		});
	});
});

describe("on a dev server (private address)", () => {
	test("a listed adult plays; anyone else is restricted", async () => {
		await linked(STAFF, { ageBracket: "18plus", role: "admin" });
		await linked(ADULT, { ageBracket: "18plus" });
		const sim = await createSimServer(app, {
			devSteamIds: [STAFF],
			trust: "dev",
		});
		await join(sim, [STAFF]);
		expect(await arcadeOnConnect(sim, STAFF)).toEqual({
			adult: true,
			answer: "18plus",
			enabled: true,
		});
		const other = await sim.snapshot(ADULT, { sections: ["arcade"] });
		expect(arcadeOf(other)).toEqual({
			error: DEV_RESTRICTED_ERROR,
		});
	});
});
