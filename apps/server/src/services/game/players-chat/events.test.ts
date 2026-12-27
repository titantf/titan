// players-chat events: players.name, players.discordInvited,
// players.contentInstalled, chat.message, support.report (the weddings: weddings.test.ts) —
// applied, rejected, duplicate (sequential, concurrent, lost response).
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	BugReportModel,
	ChatMessageModel,
	GamePlayerSocialModel,
	ProfileModel,
	SupportReportModel,
} from "@hype/db";

import type { App } from "../../../app";
import { ensureChatFeed, stopChatFeed } from "../../chat/live/feed";
import { chatHub } from "../../chat/live/hub";
import { listMessages } from "../../chat/messages";
import { lastMessages } from "../../chat/previews";
import { recentChat } from "../../social/profile-extras";
import { createSimServer } from "../testing/sim";
import {
	A,
	addressOf,
	allResultsOf,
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

	test("a chat bubble is kept for moderation and is in no chat (#1776)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		sim.emit("chat.message", A, { message: "hello" });
		await sim.flush();
		const row = sim.emit("chat.message", A, {
			bubble: true,
			crossChat: true,
			global: true,
			message: "Push now!",
		});
		expect(resultOf(sim, await sim.flush(), row).status).toBe("applied");

		const stored = await ChatMessageModel.findOne({ bubble: true }).lean();
		expect(stored).toMatchObject({ global: false, message: "Push now!" });
		expect((await recentChat(A)).map((r) => [r.message, r.bubble])).toEqual(
			expect.arrayContaining([
				["Push now!", true],
				["hello", false],
			])
		);

		const channel = await addressOf(sim);
		for (const id of [channel, "global"]) {
			// biome-ignore lint/performance/noAwaitInLoops: two small reads
			const page = await listMessages(id, {}, null);
			expect(page.items.map((m) => m.message)).toEqual(["hello"]);
			const { last } = await lastMessages([id], null);
			expect(last.get(id)?.message).toBe("hello");
		}
	});

	test("team chat is for staff: in no public chat, live or in the list (#2805)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		await ensureChatFeed();
		try {
			const from = chatHub().head();
			const team = sim.emit("chat.message", A, {
				crossChat: true,
				message: "uber in ten seconds",
				team: 2,
				teamOnly: true,
			});
			sim.emit("chat.message", A, { message: "gg" });
			expect(resultOf(sim, await sim.flush(), team).status).toBe("applied");

			expect((await recentChat(A)).map((r) => [r.message, r.teamOnly])).toEqual(
				expect.arrayContaining([
					["uber in ten seconds", true],
					["gg", false],
				])
			);
			const channel = await addressOf(sim);
			for (const id of [channel, "global"]) {
				// biome-ignore lint/performance/noAwaitInLoops: two small reads
				const page = await listMessages(id, {}, null);
				expect(page.items.map((m) => m.message)).toEqual(["gg"]);
				const { last } = await lastMessages([id], null);
				expect(last.get(id)?.message).toBe("gg");
			}

			// The stream follows the order of the writes: the team line would be
			// here before the public one.
			const live = () =>
				(chatHub().since(from) ?? []).flatMap(({ event }) =>
					event.kind === "message" ? [event.row.message] : []
				);
			for (let i = 0; i < 50 && !live().includes("gg"); i += 1) {
				// biome-ignore lint/performance/noAwaitInLoops: waits for the stream
				await chatHub().changed(100);
			}
			expect(live()).toEqual(["gg"]);
		} finally {
			await stopChatFeed();
		}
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
		const sim = await createSimServer(app, { name: "Titan MvM #1" });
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
		const tickets = await BugReportModel.find({}).lean();
		expect(tickets).toHaveLength(1);
		expect(tickets[0]).toMatchObject({
			category: "Map Bug",
			message: "robots stuck'; DROP TABLE user; --",
			number: result.ticket,
			steamId: A,
		});
		expect(tickets[0]?.subject).toBe(
			"Map Bug (mvm_decoy Wave 3 @ Titan MvM #1)"
		);
		const reports = await SupportReportModel.find({}).lean();
		expect(reports).toHaveLength(1);
		expect(String(reports[0]?.ticketId)).toBe(String(tickets[0]?._id));
	});

	test("a server without a name is shown by its address", async () => {
		const sim = await createSimServer(app, {
			address: "203.0.113.40:27015",
			name: "",
		});
		sim.connect(A, "Reporter");
		await sim.flush();
		const row = sim.emit("support.report", A, {
			category: "Map Bug",
			map: "pl_upward",
			message: "cart stuck",
		});
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row).status).toBe("applied");
		const ticket = await BugReportModel.findOne({}).lean();
		expect(ticket?.subject).toBe("Map Bug (pl_upward @ 203.0.113.40:27015)");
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
		expect(await BugReportModel.countDocuments({})).toBe(0);
	});
});
