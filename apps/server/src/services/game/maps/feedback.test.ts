// `!feedback` (#421): stored with the map, server and player, one message per
// two minutes and player, a replay stores nothing twice, and a server that is
// not official stores nothing.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MapFeedbackModel } from "@hype/db";
import {
	MAP_FEEDBACK_GAP_SECONDS,
	MAP_FEEDBACK_PER_DAY,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { feedbackWait } from "../../maps/feedback";
import {
	A,
	allResultsOf,
	resetPlayersChat,
	resultOf,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["MapFeedback"]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
});

const say = (text: string) => ({ map: "CP_Badlands", text });

describe("maps.feedback", () => {
	test("stores the text with the map, server and player, once", async () => {
		const sim = await createSimServer(app, { name: "Titan #1" });
		sim.connect(A, "Critic");
		await sim.flush();
		const row = sim.emit("maps.feedback", A, say("  Spawn door is stuck  "), {
			immediate: true,
		});
		const flush = await sim.flush({ duplicate: true });
		const [first, second] = allResultsOf(sim, flush, row);
		expect(first).toMatchObject({
			result: { outcome: "stored", waitSeconds: 0 },
			status: "applied",
		});
		expect(second?.status).toBe("duplicate");
		const stored = await MapFeedbackModel.find({}).lean();
		expect(stored).toHaveLength(1);
		expect(stored[0]).toMatchObject({
			mapName: "cp_badlands",
			server: "Titan #1",
			steamId: A,
			text: "Spawn door is stuck",
		});
	});

	test("a second message right after waits and is not stored", async () => {
		const sim = await createSimServer(app);
		sim.connect(A);
		await sim.flush();
		sim.emit("maps.feedback", A, say("one"), { immediate: true });
		await sim.flush();
		const again = sim.emit("maps.feedback", A, say("two"), {
			immediate: true,
		});
		const result = resultOf(sim, await sim.flush(), again);
		expect(result).toMatchObject({ result: { outcome: "wait" } });
		expect(await MapFeedbackModel.countDocuments()).toBe(1);
	});

	test("a community server's feedback is not stored", async () => {
		const sim = await createSimServer(app, { trust: "community" });
		sim.connect(A);
		await sim.flush();
		const row = sim.emit("maps.feedback", A, say("hello"), {
			immediate: true,
		});
		expect(resultOf(sim, await sim.flush(), row)).toMatchObject({
			result: { outcome: "not-counted", waitSeconds: 0 },
		});
		expect(await MapFeedbackModel.countDocuments()).toBe(0);
	});
});

describe("feedbackWait", () => {
	const now = new Date("2026-12-22T12:00:00.000Z");
	const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000);

	test("the gap between two messages, then the daily limit", () => {
		expect(feedbackWait([], now)).toBe(0);
		expect(feedbackWait([ago(20)], now)).toBe(MAP_FEEDBACK_GAP_SECONDS - 20);
		expect(feedbackWait([ago(MAP_FEEDBACK_GAP_SECONDS)], now)).toBe(0);
		const full = Array.from({ length: MAP_FEEDBACK_PER_DAY }, (_, i) =>
			ago(3600 * (i + 1))
		);
		expect(feedbackWait(full, now)).toBe(86_400 - 3600 * MAP_FEEDBACK_PER_DAY);
		expect(feedbackWait(full.slice(1), now)).toBe(0);
	});
});
