// Built-in weddings (#764): social.propose / accept / decline /
// cancelProposal / divorce, the `couple:*` counters, the game reads
// (GET /couples/top, GET /players/:id/couple) and the feed mirror.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	ActivityModel,
	BlockModel,
	MarriageModel,
	MarriageProposalModel,
	mongoose,
	ProfileModel,
} from "@hype/db";

import type { App } from "../../../app";
import {
	coupleOf,
	forgetMarriedPlayers,
	listCouples,
	profileCouple,
} from "../../chat/couples";
import { mapActivity } from "../../social/activity-bridge";
import { createSimServer } from "../testing/sim";
import { playerCouple, topCouples } from "./couples";
import {
	A,
	B,
	C,
	resetPlayersChat,
	resultOf,
	setupPlayersChat,
} from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
});

async function threePlayers() {
	const sim = await createSimServer(app);
	sim.connect(A, "Alice");
	sim.connect(B, "Bob");
	sim.connect(C, "Cara");
	// Corroborates the third session.start (presence, §5.4).
	await sim.heartbeat();
	await sim.flush();
	return sim;
}

async function userIdOf(steamId: string) {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile?.userId) {
		throw new Error(`no account for ${steamId}`);
	}
	return profile.userId;
}

describe("built-in weddings", () => {
	test("propose, accept: one Marriage, proposals gone, one wedding activity", async () => {
		const sim = await threePlayers();
		const p = sim.emit("social.propose", A, { partnerSteamId: B });
		const other = sim.emit("social.propose", C, { partnerSteamId: B });
		let flush = await sim.flush();
		// The whole answer, so a refusal shows its code.
		expect(resultOf(sim, flush, p)).toMatchObject({
			result: { outcome: "ok" },
			status: "applied",
		});
		expect(resultOf(sim, flush, other).result).toEqual({ outcome: "ok" });
		const view = await playerCouple(B);
		expect(view.couple).toBeNull();
		expect(view.incoming.map((x) => x.steamId).sort()).toEqual([A, C].sort());
		expect((await playerCouple(A)).outgoing).toEqual({
			name: "Bob",
			steamId: B,
		});

		const dup = sim.emit("social.propose", A, { partnerSteamId: B });
		flush = await sim.flush();
		expect(resultOf(sim, flush, dup).result).toEqual({ outcome: "duplicate" });
		const accept = sim.emit("social.accept", B, { partnerSteamId: A });
		flush = await sim.flush();
		expect(resultOf(sim, flush, accept).result).toEqual({ outcome: "ok" });
		const rows = await MarriageModel.find({}).lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			score: 0,
			seconds: 0,
			sourceSteamId: A,
			targetSteamId: B,
		});
		expect(await MarriageProposalModel.countDocuments({})).toBe(0);
		expect(await ActivityModel.countDocuments({ type: "social.wedding" })).toBe(
			1
		);

		// Married players can neither propose nor be proposed to.
		const busy = sim.emit("social.propose", C, { partnerSteamId: A });
		const self = sim.emit("social.propose", A, { partnerSteamId: C });
		flush = await sim.flush();
		expect(resultOf(sim, flush, busy).result).toEqual({
			outcome: "partnerMarried",
		});
		expect(resultOf(sim, flush, self).result).toEqual({ outcome: "married" });
		const late = sim.emit("social.accept", A, { partnerSteamId: C });
		flush = await sim.flush();
		expect(resultOf(sim, flush, late).result).toEqual({
			outcome: "noProposal",
		});
	});

	test("proposing back marries at once; decline and revoke remove proposals", async () => {
		const sim = await threePlayers();
		sim.emit("social.propose", A, { partnerSteamId: B });
		await sim.flush();
		const back = sim.emit("social.propose", B, { partnerSteamId: A });
		let flush = await sim.flush();
		expect(resultOf(sim, flush, back).result).toEqual({ outcome: "accepted" });
		expect((await coupleOf(A))?.partners.map((p) => p.steamId)).toEqual([A, B]);

		const toB = sim.emit("social.propose", C, { partnerSteamId: B });
		flush = await sim.flush();
		expect(resultOf(sim, flush, toB).result).toEqual({
			outcome: "partnerMarried",
		});
		await MarriageModel.deleteMany({});
		sim.emit("social.propose", C, { partnerSteamId: A });
		await sim.flush();
		const decline = sim.emit("social.decline", A, { partnerSteamId: C });
		const again = sim.emit("social.decline", A, { partnerSteamId: C });
		flush = await sim.flush();
		expect(resultOf(sim, flush, decline).result).toEqual({ outcome: "ok" });
		expect(resultOf(sim, flush, again).result).toEqual({
			outcome: "noProposal",
		});
		sim.emit("social.propose", C, { partnerSteamId: B });
		// A new proposal replaces the older one.
		sim.emit("social.propose", C, { partnerSteamId: A });
		await sim.flush();
		expect(await MarriageProposalModel.countDocuments({})).toBe(1);
		const revoke = sim.emit("social.cancelProposal", C, {});
		flush = await sim.flush();
		expect(resultOf(sim, flush, revoke).result).toEqual({ outcome: "ok" });
		expect(await MarriageProposalModel.countDocuments({})).toBe(0);
	});

	test("a wedding shows on both profile pages at once", async () => {
		const sim = await threePlayers();
		const partners = async (steamId: string) =>
			(await profileCouple(steamId))?.partners.map((p) => p.steamId);
		sim.emit("social.propose", A, { partnerSteamId: B });
		await sim.flush();
		// An opened profile keeps who is married for a while.
		expect(await partners(A)).toBeUndefined();
		sim.emit("social.accept", B, { partnerSteamId: A });
		await sim.flush();
		expect(await partners(A)).toEqual([A, B]);
		expect(await partners(B)).toEqual([A, B]);

		await MarriageModel.deleteMany({});
		forgetMarriedPlayers();
		sim.emit("social.propose", A, { partnerSteamId: B });
		await sim.flush();
		expect(await partners(B)).toBeUndefined();
		sim.emit("social.propose", B, { partnerSteamId: A });
		await sim.flush();
		expect(await partners(B)).toEqual([A, B]);
	});

	test("counters add score and seconds; divorce removes the couple and posts one entry", async () => {
		const sim = await threePlayers();
		sim.emit("social.propose", A, { partnerSteamId: B });
		// Players of one batch run side by side, so the answer goes in the next.
		await sim.flush();
		sim.emit("social.accept", B, { partnerSteamId: A });
		await sim.flush();
		sim.counter(A, "couple:score", 3);
		sim.counter(A, "couple:seconds", 10);
		sim.counter(B, "couple:score", 2);
		sim.counter(C, "couple:score", 5);
		sim.flushCounters();
		await sim.flush();
		const couple = await coupleOf(B);
		expect(couple).toMatchObject({ rank: 1, score: 5, seconds: 10 });
		const page = await listCouples({ limit: 100, page: 1, skip: 0 });
		expect(page.items[0]?.seconds).toBe(10);
		const top = await topCouples(0, 6);
		expect(top.hasMore).toBe(false);
		expect(top.items[0]).toMatchObject({
			partners: [
				{ name: "Alice", steamId: A },
				{ name: "Bob", steamId: B },
			],
			rank: 1,
			score: 5,
			seconds: 10,
		});
		expect((await playerCouple(A)).couple).toMatchObject({
			partner: { name: "Bob", steamId: B },
			rank: 1,
			score: 5,
		});

		const d = sim.emit("social.divorce", B, {});
		const flush = await sim.flush();
		expect(resultOf(sim, flush, d).result).toEqual({ removed: true });
		expect(await MarriageModel.countDocuments({})).toBe(0);
		const entry = await ActivityModel.findOne({
			type: "social.divorce",
		}).lean<{ payload: Record<string, { steamId: string }> }>();
		expect(entry?.payload.player?.steamId).toBe(B);
		expect(entry?.payload.partner?.steamId).toBe(A);
	});

	test("a block ends the proposals between the two, and no others", async () => {
		// Loaded once the test environment is set.
		const { setBlock } = await import("../../social/blocks");
		const sim = await threePlayers();
		sim.emit("social.propose", B, { partnerSteamId: A });
		sim.emit("social.propose", C, { partnerSteamId: A });
		await sim.flush();
		expect((await playerCouple(A)).incoming).toHaveLength(2);

		await setBlock(await userIdOf(A), B, true);
		const { incoming } = await playerCouple(A);
		expect(incoming.map((x) => x.steamId)).toEqual([C]);
		expect((await playerCouple(B)).outgoing).toBeNull();
	});

	test("no proposal and no wedding between two players when one blocked the other", async () => {
		const sim = await threePlayers();
		await BlockModel.create({
			blockedId: await userIdOf(B),
			blockerId: await userIdOf(A),
		});
		const toBlocker = sim.emit("social.propose", B, { partnerSteamId: A });
		const toBlocked = sim.emit("social.propose", A, { partnerSteamId: B });
		let flush = await sim.flush();
		for (const row of [toBlocker, toBlocked]) {
			expect(resultOf(sim, flush, row)).toMatchObject({
				code: "BLOCKED",
				status: "rejected",
			});
		}
		expect(await MarriageProposalModel.countDocuments({})).toBe(0);

		// Left over from a block made before blocks ended proposals.
		await MarriageProposalModel.create({ sourceSteamId: A, targetSteamId: B });
		const accept = sim.emit("social.accept", B, { partnerSteamId: A });
		flush = await sim.flush();
		expect(resultOf(sim, flush, accept)).toMatchObject({
			code: "BLOCKED",
			status: "rejected",
		});
		expect(await MarriageModel.countDocuments({})).toBe(0);
		const decline = sim.emit("social.decline", B, { partnerSteamId: A });
		flush = await sim.flush();
		expect(resultOf(sim, flush, decline).result).toEqual({ outcome: "ok" });
	});

	test("community servers record nothing", async () => {
		const sim = await createSimServer(app, { trust: "community" });
		sim.connect(A, "Alice");
		sim.connect(B, "Bob");
		await sim.flush();
		const p = sim.emit("social.propose", A, { partnerSteamId: B });
		const flush = await sim.flush();
		expect(resultOf(sim, flush, p).result).toEqual({ outcome: "unofficial" });
		expect(await MarriageProposalModel.countDocuments({})).toBe(0);
	});

	test("a wedding activity becomes a marriage feed post", () => {
		const mapped = mapActivity(
			{
				_id: new mongoose.Types.ObjectId(),
				createdAt: new Date(),
				payload: {
					accepter: { name: "Bob", steamId: B },
					proposer: { name: "Alice", steamId: A },
				},
				refId: `${A}:${B}`,
				type: "social.wedding",
			},
			null
		);
		expect(mapped).toEqual({
			authored: false,
			kind: "marriage",
			payload: {
				accepterName: "Bob",
				accepterSteamId: B,
				proposerName: "Alice",
				proposerSteamId: A,
			},
		});
	});
});
