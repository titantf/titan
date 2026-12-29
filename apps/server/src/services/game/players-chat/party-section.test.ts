// The snapshot section `party` (titantf/titan#4954): the other members of the
// player's party on the same server, for official servers alone.
import { beforeAll, beforeEach, expect, test } from "bun:test";

import { PartyModel, ProfileModel } from "@hype/db";
import type { GamePartySection } from "@hype/game-contract";

import type { App } from "../../../app";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { A, B, C, resetPlayersChat, sectionOf } from "./testing";

const HOUR_MS = 3_600_000;

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["Party"]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
});

async function serverWith(
	steamIds: string[],
	trust: "official" | "dev" = "official"
): Promise<SimServer> {
	// The dev list lets them on a dev server; the other tiers have none.
	const sim = await createSimServer(app, { devSteamIds: steamIds, trust });
	for (const steamId of steamIds) {
		sim.connect(steamId);
	}
	// Without a reported player count only two sessions may be open (§5.4), so the
	// third player of a test would be refused.
	await sim.heartbeat();
	await sim.drain();
	expect(sim.state.outbox).toEqual([]);
	return sim;
}

/** A party of these players, the first one leads it. */
async function partyOf(
	steamIds: readonly string[],
	expiresAt = new Date(Date.now() + HOUR_MS)
): Promise<void> {
	const now = new Date();
	const members = await Promise.all(
		steamIds.map(async (steamId) => {
			const profile = await ProfileModel.findOne({ steamId }).lean();
			return { joinedAt: now, seenAt: now, steamId, userId: profile?.userId };
		})
	);
	await PartyModel.create({
		code: "ABCDEFGH",
		createdAt: now,
		expiresAt,
		leaderId: members[0]?.userId,
		leaderSteamId: members[0]?.steamId,
		members,
	});
}

async function partySection(sim: SimServer, steamId: string) {
	const snap = await sim.snapshot(steamId, { sections: ["party"] });
	expect(snap.status).toBe(200);
	return sectionOf<GamePartySection>(snap, "party");
}

test("names the members on the same server, never one who is elsewhere", async () => {
	const here = await serverWith([A, B]);
	const elsewhere = await serverWith([C]);
	await partyOf([A, B, C]);

	expect(await partySection(here, A)).toEqual({ here: [B] });
	expect(await partySection(here, B)).toEqual({ here: [A] });
	expect(await partySection(elsewhere, C)).toEqual({ here: [] });
});

test("a member who left the server is out at once", async () => {
	const sim = await serverWith([A, B]);
	await partyOf([A, B]);
	expect(await partySection(sim, A)).toEqual({ here: [B] });

	sim.disconnect(B);
	await sim.flush();
	expect(await partySection(sim, A)).toEqual({ here: [] });
});

test("empty without a party, alone in one, and when it is over", async () => {
	const sim = await serverWith([A, B, C]);
	expect(await partySection(sim, A)).toEqual({ here: [] });

	await partyOf([C]);
	expect(await partySection(sim, C)).toEqual({ here: [] });
	await PartyModel.deleteMany({});

	await partyOf([A, B], new Date(Date.now() - 1000));
	expect(await partySection(sim, A)).toEqual({ here: [] });
});

test("a server with private reads that is not official learns nothing", async () => {
	const dev = await serverWith([A, B], "dev");
	await partyOf([A, B]);
	expect(await partySection(dev, A)).toEqual({ here: [] });
});

test("nothing about a player who is not on the calling server", async () => {
	await serverWith([A, B]);
	await partyOf([A, B]);
	const other = await serverWith([]);
	const snap = await other.snapshot(A, { sections: ["party"] });
	expect(sectionOf(snap, "party")).toEqual({ error: "NOT_PRESENT" });
});
