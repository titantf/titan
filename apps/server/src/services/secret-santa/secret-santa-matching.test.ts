// Secret Santa: the match job (single cycle, idempotent, under 3 cancels).
import { beforeEach, describe, expect, test } from "bun:test";

import {
	NotificationModel,
	SecretSantaBanModel,
	SecretSantaEntryModel,
	SecretSantaThreadModel,
} from "@hype/db";

import type { SantaActor } from "./common";
import { confirmEntry, saveEntry } from "./entries";
import { buildCycle, cyclePairs, runMatch } from "./matching";
import { stageOf } from "./schedule";
import {
	dec,
	GOOD_SCORE,
	inOrder,
	loadEvent,
	makeEvent,
	makePlayer,
	setupSantaDb,
	upTo,
	wipe,
} from "./test-helpers";

setupSantaDb();
beforeEach(wipe);

describe("matching", () => {
	async function signedUp(confirmed: number, unconfirmed: number) {
		const event = await makeEvent();
		const players: SantaActor[] = [];
		await inOrder(upTo(confirmed + unconfirmed), async (i) => {
			const player = await makePlayer();
			await saveEntry(player, GOOD_SCORE, { likes: [], wish: "" }, dec(3));
			if (i < confirmed) {
				await confirmEntry(player, dec(11, 5));
			}
			players.push(player);
		});
		return { event, players };
	}

	test("confirmed players form one cycle; the unconfirmed are dropped without penalty", async () => {
		const { event, players } = await signedUp(6, 2);
		expect(await runMatch(event._id, dec(11, 23, 59))).toEqual({
			status: "skipped",
		});
		expect(await runMatch(event._id, dec(12))).toEqual({
			dropped: 2,
			players: 6,
			status: "matched",
		});
		const entries = await SecretSantaEntryModel.find({
			state: "matched",
		}).lean();
		expect(entries).toHaveLength(6);
		const next = new Map(
			entries.map((e) => [String(e.userId), String(e.recipientId)])
		);
		const santa = new Map(
			entries.map((e) => [String(e.userId), String(e.santaId)])
		);
		let at = String(entries[0]?.userId);
		const seen = new Set<string>();
		while (!seen.has(at)) {
			seen.add(at);
			expect(next.get(at)).not.toBe(at);
			expect(santa.get(next.get(at) as string)).toBe(at);
			at = next.get(at) as string;
		}
		expect(seen.size).toBe(6);
		expect(
			await SecretSantaEntryModel.countDocuments({ state: "dropped" })
		).toBe(2);
		expect(await SecretSantaBanModel.countDocuments({})).toBe(0);
		expect(await SecretSantaThreadModel.countDocuments({})).toBe(6);
		expect(
			await NotificationModel.countDocuments({ type: "santa.matched" })
		).toBe(6);
		// The stored seed replays the draw.
		const stored = await loadEvent();
		const order = buildCycle(
			players.slice(0, 6).map((p) => p.userId),
			stored.seed as string,
			2026
		);
		expect(
			cyclePairs(order).every((p) => next.get(p.santa) === p.recipient)
		).toBe(true);
	});

	test("running the match job again changes nothing", async () => {
		const { event } = await signedUp(5, 0);
		await runMatch(event._id, dec(12));
		const before = await SecretSantaEntryModel.find({}).sort({ _id: 1 }).lean();
		const { seed } = await loadEvent();
		expect(await runMatch(event._id, dec(12, 0, 1))).toEqual({
			status: "skipped",
		});
		expect(await runMatch(event._id, dec(15))).toEqual({ status: "skipped" });
		expect(
			await SecretSantaEntryModel.find({}).sort({ _id: 1 }).lean()
		).toEqual(before);
		expect((await loadEvent()).seed).toBe(seed);
		expect(await SecretSantaThreadModel.countDocuments({})).toBe(5);
		expect(
			await NotificationModel.countDocuments({ type: "santa.matched" })
		).toBe(5);
	});

	test("two match jobs at once match once", async () => {
		const { event } = await signedUp(4, 0);
		const results = await Promise.all([
			runMatch(event._id, dec(12)),
			runMatch(event._id, dec(12)),
		]);
		expect(results.map((r) => r.status).sort()).toEqual(["matched", "skipped"]);
		expect(await SecretSantaThreadModel.countDocuments({})).toBe(4);
	});

	test("fewer than 3 confirmed: the event is cancelled with a notice", async () => {
		const { event } = await signedUp(2, 3);
		expect(await runMatch(event._id, dec(12))).toEqual({
			confirmed: 2,
			status: "cancelled",
		});
		const stored = await loadEvent();
		expect(stored.status).toBe("cancelled");
		expect(stored.cancelReason).toBe("Fewer than 3 players confirmed.");
		expect(stageOf(stored, dec(13))).toBe("cancelled");
		expect(
			await NotificationModel.countDocuments({ type: "santa.cancelled" })
		).toBe(2);
		expect(
			await SecretSantaEntryModel.countDocuments({ state: "matched" })
		).toBe(0);
	});
});
