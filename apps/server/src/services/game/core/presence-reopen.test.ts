// A session the sweep closed during an outage, while the player stayed on the
// server (ARCHITECTURE.md §5.4): the first fresh event opens it again, so the
// server gets the player's revs. An event of the backlog only extends it.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { GamePresenceModel, ProfileModel } from "@hype/db";

import type { App } from "../../../app";
import { registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { sweepPresence } from "./presence";
import { A, credits } from "./protocol.fixtures";

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
	registerTestEvents();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const OUTAGE_MS = 11 * 60_000;

/** A joins, then the API hears nothing of the server for 11 minutes. */
async function sweptPlayer(sim: SimServer): Promise<string> {
	const sessionId = sim.connect(A, "Alice", sim.now() - 500);
	await sim.flush();
	const lastSeenAt = new Date(Date.now() - OUTAGE_MS);
	await ProfileModel.updateOne(
		{ steamId: A },
		{ $set: { lastPlayedAt: lastSeenAt } }
	);
	await GamePresenceModel.updateOne({ sessionId }, { $set: { lastSeenAt } });
	expect(await sweepPresence()).toBe(1);
	return sessionId;
}

const sessionOf = (sessionId: string) =>
	GamePresenceModel.findOne({ sessionId }).lean();

const grant = (sim: SimServer, ageSeconds: number) =>
	sim.emit(
		"debug.testGrant",
		A,
		{ cents: 2 },
		{ occurredAt: sim.now() - ageSeconds }
	);

describe("a session swept while the player stayed", () => {
	test("a fresh event opens it again: revs and 'Playing on' are back", async () => {
		const sim = await createSimServer(app);
		const sessionId = await sweptPlayer(sim);
		expect((await sim.revs([A])).revs).toEqual({});
		expect((await ProfileModel.findOne({ steamId: A }).lean())?.status).toBe(
			""
		);

		grant(sim, 0);
		await sim.flush();

		expect(await credits(A)).toBe(2);
		expect(await sessionOf(sessionId)).toMatchObject({
			endedAt: null,
			endedBy: null,
			expiresAt: null,
		});
		expect(Object.keys((await sim.revs([A])).revs)).toEqual([A]);
		expect(
			(await ProfileModel.findOne({ steamId: A }).lean())?.status
		).not.toBe("");
		// The player is seen again: the next sweep leaves the session alone.
		expect(await sweepPresence()).toBe(0);
	});

	test("an event of the backlog only extends it", async () => {
		const sim = await createSimServer(app);
		const sessionId = await sweptPlayer(sim);
		const row = grant(sim, 300);
		await sim.flush();
		expect(await credits(A)).toBe(2);
		const p = await sessionOf(sessionId);
		expect(p?.endedBy).toBe("sweep");
		expect(p?.endedAt?.getTime()).toBe(row.occurredAt * 1000);
		expect((await sim.revs([A])).revs).toEqual({});
	});

	test("it stays closed once the player joined another server", async () => {
		const old = await createSimServer(app);
		const sessionId = await sweptPlayer(old);
		const next = await createSimServer(app);
		const nextId = next.connect(A, "Alice", next.now() - 10);
		await next.flush();
		// From just before the move, sent after it: it counts, and opens nothing.
		grant(old, 20);
		await old.flush();
		expect(await credits(A)).toBe(2);
		expect((await sessionOf(sessionId))?.endedBy).toBe("sweep");
		expect((await sessionOf(nextId))?.endedAt).toBeNull();
		expect((await old.revs([A])).revs).toEqual({});
	});

	test("a leave ends it for good", async () => {
		const sim = await createSimServer(app);
		const sessionId = await sweptPlayer(sim);
		sim.disconnect(A);
		await sim.flush();
		expect((await sessionOf(sessionId))?.endedBy).toBe("event");
		expect((await ProfileModel.findOne({ steamId: A }).lean())?.status).toBe(
			""
		);
	});
});
