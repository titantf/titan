// players-chat events: players.name, players.discordInvited,
// players.contentInstalled, chat.message, support.report, social.wedding —
// applied, rejected, duplicate (sequential, concurrent, lost response).
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	ActivityModel,
	ChatMessageModel,
	GamePlayerSocialModel,
	MarriageModel,
	MarriageProposalModel,
	ProfileModel,
	SupportReportModel,
	SupportTicketModel,
} from "@hype/db";

import type { App } from "../../../app";
import { coupleOf, listCouples } from "../../chat/couples";
import { createSimServer } from "../testing/sim";
import {
	A,
	addressOf,
	allResultsOf,
	B,
	C,
	resetPlayersChat,
	resultOf,
	sectionOf,
	setupPlayersChat,
} from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
});

describe("players.name", () => {
	test("applies the newest name; an older replay is ignored; duplicates apply once", async () => {
		const sim = await createSimServer(app);
		sim.connect(A, "Old");
		await sim.flush();
		const now = sim.now();
		const newer = sim.emit(
			"players.name",
			A,
			{ name: "Newer" },
			{ occurredAt: now }
		);
		const first = await sim.flush({ duplicate: true });
		const [r1, r2] = allResultsOf(sim, first, newer);
		expect(r1).toMatchObject({ result: { applied: true }, status: "applied" });
		expect(r2).toMatchObject({ original: "applied", status: "duplicate" });
		expect((await ProfileModel.findOne({ steamId: A }).lean())?.name).toBe(
			"Newer"
		);

		// A delayed older event (same session, older occurredAt within the clock bounds).
		const older = sim.emit(
			"players.name",
			A,
			{ name: "Older" },
			{ occurredAt: now - 5 }
		);
		const second = await sim.flush();
		expect(resultOf(sim, second, older)).toMatchObject({
			result: { applied: false },
			status: "applied",
		});
		expect((await ProfileModel.findOne({ steamId: A }).lean())?.name).toBe(
			"Newer"
		);
	});

	test("a rejoin puts the Steam name back after an in-game !name", async () => {
		const sim = await createSimServer(app);
		const now = sim.now();
		sim.connect(A, "Steam Name", now - 4);
		await sim.flush();
		sim.emit("players.name", A, { name: "Temp Name" }, { occurredAt: now - 3 });
		await sim.flush();
		expect((await ProfileModel.findOne({ steamId: A }).lean())?.name).toBe(
			"Temp Name"
		);
		sim.disconnect(A);
		sim.connect(A, "Steam Name", now);
		await sim.flush();
		expect((await ProfileModel.findOne({ steamId: A }).lean())?.name).toBe(
			"Steam Name"
		);

		// A late players.name from the old visit does not undo the rejoin.
		const late = sim.emit(
			"players.name",
			A,
			{ name: "Temp Name" },
			{ occurredAt: now - 2 }
		);
		const flush = await sim.flush();
		expect(resultOf(sim, flush, late)).toMatchObject({
			result: { applied: false },
		});
		expect((await ProfileModel.findOne({ steamId: A }).lean())?.name).toBe(
			"Steam Name"
		);
	});

	test("an empty name is rejected", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		const row = sim.emit("players.name", A, { name: "   " });
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row).status).toBe("rejected");
	});
});

describe("players.discordInvited", () => {
	test("first only once, also under concurrent delivery", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const row = sim.emit("players.discordInvited", A, {});
		const flush = await sim.flush({ concurrent: 3 });
		const results = allResultsOf(sim, flush, row);
		const applied = results.filter((r) => r.status === "applied");
		expect(applied).toHaveLength(1);
		expect(applied[0]?.result).toEqual({ first: true });
		for (const r of results.filter((x) => x.status === "duplicate")) {
			expect(r.result).toEqual({ first: true });
		}
		const again = sim.emit("players.discordInvited", A, {});
		const second = await sim.flush();
		expect(resultOf(sim, second, again).result).toEqual({ first: false });
		const snap = await sim.snapshot(A, { sections: ["social"] });
		expect(
			sectionOf<{ discordInvited: boolean }>(snap, "social").discordInvited
		).toBe(true);
	});
});

describe("players.contentInstalled", () => {
	test("sets installed + unmutes; a newer website write wins per key", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		const future = new Date(Date.now() + 3_600_000);
		await ProfileModel.updateOne(
			{ steamId: A },
			{
				$set: {
					"gameSettings.mute": true,
					"gameSettingsUpdatedAt.mute": future,
				},
			}
		);
		const row = sim.emit("players.contentInstalled", A, {});
		const flush = await sim.flush({ dropResponse: true });
		expect(flush.responses[0]?.status).toBe(200);
		const retry = await sim.flush();
		expect(resultOf(sim, retry, row)).toMatchObject({
			original: "applied",
			result: { applied: ["installed"] },
			status: "duplicate",
		});
		const p = await ProfileModel.findOne({ steamId: A }).lean();
		expect(p?.gameSettings?.installed).toBe(true);
		expect(p?.gameSettings?.mute).toBe(true);
		const social = await GamePlayerSocialModel.findOne({ steamId: A }).lean();
		expect(social?.contentInstalledAt).toBeInstanceOf(Date);
	});
});

describe("chat.message", () => {
	test("stored once as a game (web: false) line of the server channel", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | Upward" });
		sim.connect(A);
		const row = sim.emit("chat.message", A, {
			global: false,
			map: "pl_upward",
			message: "  hello\u0007 world  ",
			team: 2,
		});
		const flush = await sim.flush({ concurrent: 4 });
		const results = allResultsOf(sim, flush, row);
		expect(results.filter((r) => r.status === "applied")).toHaveLength(1);
		expect(
			results.every((r) => ["applied", "duplicate"].includes(r.status))
		).toBe(true);
		const docs = await ChatMessageModel.find({}).lean();
		expect(docs).toHaveLength(1);
		expect(docs[0]).toMatchObject({
			channel: await addressOf(sim),
			global: false,
			map: "pl_upward",
			message: "hello world",
			steamId: A,
			web: false,
		});
	});

	test("rejects empty and oversized-after-trim lines are cut, not stored twice", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		const empty = sim.emit("chat.message", A, { message: "" });
		const long = sim.emit("chat.message", A, { message: "x".repeat(400) });
		const flush = await sim.flush();
		expect(resultOf(sim, flush, empty)).toMatchObject({ status: "rejected" });
		expect(resultOf(sim, flush, long).status).toBe("applied");
		const doc = await ChatMessageModel.findOne({}).lean();
		expect(doc?.message).toHaveLength(255);
	});

	test("rate limit: more than 40 lines per minute are rejected", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		const rows = Array.from({ length: 42 }, (_, i) =>
			sim.emit("chat.message", A, { message: `line ${i}` })
		);
		const flush = await sim.flush();
		const statuses = rows.map((r) => resultOf(sim, flush, r));
		expect(statuses.filter((r) => r.status === "applied")).toHaveLength(40);
		expect(statuses.filter((r) => r.code === "RATE_LIMITED")).toHaveLength(2);
	});
});

describe("support.report", () => {
	test("creates one ticket + report with the MvM wave; duplicates and concurrency apply once", async () => {
		const sim = await createSimServer(app);
		sim.connect(A, "Reporter");
		await sim.flush();
		const row = sim.emit(
			"support.report",
			A,
			{
				category: "Map Bug",
				map: "mvm_decoy",
				message: "robots stuck'; DROP TABLE user; --",
				wave: 3,
			},
			{ immediate: true }
		);
		const flush = await sim.flush({ concurrent: 3 });
		const results = allResultsOf(sim, flush, row);
		const applied = results.filter((r) => r.status === "applied");
		expect(applied).toHaveLength(1);
		const result = applied[0]?.result as { ticket: number; url: string };
		expect(result.url.endsWith(`/tickets/${result.ticket}`)).toBe(true);
		const tickets = await SupportTicketModel.find({}).lean();
		expect(tickets).toHaveLength(1);
		expect(tickets[0]).toMatchObject({
			category: "Map Bug",
			message: "robots stuck'; DROP TABLE user; --",
			number: result.ticket,
			steamId: A,
		});
		expect(tickets[0]?.subject).toContain("mvm_decoy Wave 3 @ ");
		const reports = await SupportReportModel.find({}).lean();
		expect(reports).toHaveLength(1);
		expect(String(reports[0]?.ticketId)).toBe(String(tickets[0]?._id));
	});

	test("unknown category is rejected", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		const row = sim.emit("support.report", A, {
			category: "Hacks",
			message: "x",
		});
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row).status).toBe("rejected");
		expect(await SupportTicketModel.countDocuments({})).toBe(0);
	});
});

describe("social.wedding", () => {
	test("posts one activity per couple; a repeat is ignored; absent partner rejected", async () => {
		const sim = await createSimServer(app);
		sim.connect(A, "Accepter");
		sim.connect(B, "Proposer");
		await sim.flush();
		const row = sim.emit("social.wedding", A, { partnerSteamId: B });
		const flush = await sim.flush({ duplicate: true });
		const [first, copy] = allResultsOf(sim, flush, row);
		expect(first).toMatchObject({
			result: { posted: true },
			status: "applied",
		});
		expect(copy?.status).toBe("duplicate");
		const repeat = sim.emit("social.wedding", B, { partnerSteamId: A });
		const second = await sim.flush();
		expect(resultOf(sim, second, repeat).result).toEqual({ posted: false });
		const activities = await ActivityModel.find({
			type: "social.wedding",
		}).lean();
		expect(activities).toHaveLength(1);
		expect(activities[0]?.payload).toMatchObject({
			accepter: { steamId: A },
			proposer: { steamId: B },
		});

		const absent = sim.emit("social.wedding", A, { partnerSteamId: C });
		const third = await sim.flush();
		expect(resultOf(sim, third, absent)).toMatchObject({
			code: "NOT_PRESENT",
			status: "rejected",
		});
	});
});

describe("weddings sync (Marriage)", () => {
	test("a wedding records the couple; repeat keeps the score; divorce removes it; score only rises", async () => {
		const sim = await createSimServer(app);
		sim.connect(A, "Accepter");
		sim.connect(B, "Proposer");
		await sim.flush();
		const bProfile = await ProfileModel.findOne({ steamId: B }).lean();
		// A stale marriage of B with an offline player (a divorce the site
		// missed) and an open proposal.
		await MarriageModel.create({
			score: 9,
			since: new Date(0),
			sourceSteamId: B,
			targetSteamId: C,
		});
		await MarriageProposalModel.create({ sourceSteamId: A, targetSteamId: B });

		const wedding = sim.emit("social.wedding", A, { partnerSteamId: B });
		expect(resultOf(sim, await sim.flush(), wedding).status).toBe("applied");
		const rows = await MarriageModel.find({}).lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			score: 0,
			sourceSteamId: B,
			sourceUserId: bProfile?.userId,
			targetSteamId: A,
		});
		expect(await MarriageProposalModel.countDocuments({})).toBe(0);
		expect((await coupleOf(A))?.partners.map((p) => p.steamId).sort()).toEqual(
			[A, B].sort()
		);
		expect(await coupleOf(C)).toBeNull();

		// Score: raised, never lowered by an older report; replay applies once.
		const s1 = sim.emit("social.coupleScore", A, { score: 12 });
		const s2 = sim.emit("social.coupleScore", B, { score: 7 });
		const scores = await sim.flush({ duplicate: true });
		expect(resultOf(sim, scores, s1).result).toEqual({ updated: true });
		expect(resultOf(sim, scores, s2).result).toEqual({ updated: true });
		const page = await listCouples({ limit: 100, page: 1, skip: 0 });
		expect(page.total).toBe(1);
		expect(page.items[0]?.score).toBe(12);

		// The same couple marrying again (plugin re-fire) keeps the row and its score.
		const again = sim.emit("social.wedding", B, { partnerSteamId: A });
		expect(resultOf(sim, await sim.flush(), again).status).toBe("applied");
		expect(await MarriageModel.countDocuments({})).toBe(1);
		expect((await coupleOf(B))?.score).toBe(12);

		const divorce = sim.emit("social.divorce", B, {});
		const d = await sim.flush();
		expect(resultOf(sim, d, divorce).result).toEqual({ removed: true });
		expect(await MarriageModel.countDocuments({})).toBe(0);
		expect(await coupleOf(A)).toBeNull();

		const late = sim.emit("social.coupleScore", A, { score: 50 });
		const noop = sim.emit("social.divorce", A, {});
		const after = await sim.flush();
		expect(resultOf(sim, after, late).result).toEqual({ updated: false });
		expect(resultOf(sim, after, noop).result).toEqual({ removed: false });
		expect(await MarriageModel.countDocuments({})).toBe(0);
	});

	test("community servers never write Marriage (any token can start a session for anyone)", async () => {
		await MarriageModel.create({
			score: 40,
			since: new Date(0),
			sourceSteamId: A,
			targetSteamId: C,
		});
		const sim = await createSimServer(app, { trust: "community" });
		sim.connect(A, "Married");
		sim.connect(B, "Intruder");
		await sim.flush();
		const wedding = sim.emit("social.wedding", B, { partnerSteamId: A });
		const score = sim.emit("social.coupleScore", A, { score: 2_147_483_647 });
		const divorce = sim.emit("social.divorce", A, {});
		const res = await sim.flush();
		expect(resultOf(sim, res, wedding).status).toBe("applied");
		expect(resultOf(sim, res, score).result).toEqual({ updated: false });
		expect(resultOf(sim, res, divorce).result).toEqual({ removed: false });
		const rows = await MarriageModel.find({}).lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			score: 40,
			sourceSteamId: A,
			targetSteamId: C,
		});
	});
});
