// Secret Santa: the one-off notices at stage boundaries (sent once, never
// late), the stage jobs on an empty and a finished event, and chats that
// close when a pair changes.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	NotificationModel,
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaThreadModel,
} from "@hype/db";

import { secretSantaJobs } from "../../jobs/secret-santa";
import type { JobContext } from "../../jobs/types";
import { postMessage, readThread } from "./chat";
import type { SantaActor } from "./common";
import { runDeadline } from "./deadline";
import { saveEntry } from "./entries";
import {
	noticeConfirmOpen,
	noticeConfirmReminder,
	noticeOpen,
	noticeWrapReminder,
} from "./notices";
import { wrapGift } from "./parcels";
import { ensureEvent } from "./schedule";
import {
	codeOf,
	dec,
	GOOD_SCORE,
	give,
	inOrder,
	loadEvent,
	makeEvent,
	makeItem,
	makePlayer,
	matchedEvent,
	setupSantaDb,
	wipe,
} from "./test-helpers";

setupSantaDb();
beforeEach(wipe);

const count = (type: string) => NotificationModel.countDocuments({ type });

describe("notices", () => {
	test("'confirm' goes once to everyone signed up, and not after the window", async () => {
		await makeEvent();
		const players = [await makePlayer(), await makePlayer()];
		await inOrder(players, (p) =>
			saveEntry(p, GOOD_SCORE, { likes: [], wish: "" }, dec(4))
		);
		expect(await noticeConfirmOpen(await loadEvent(), dec(10, 23))).toBe(0);
		expect(await noticeConfirmOpen(await loadEvent(), dec(11))).toBe(2);
		expect(await noticeConfirmOpen(await loadEvent(), dec(11, 0, 1))).toBe(0);
		expect(await count("santa.confirm")).toBe(2);
		const note = await NotificationModel.findOne({
			type: "santa.confirm",
		}).lean();
		expect(note?.message).toContain("12 Dec 2026, 00:00 UTC");
		expect(note?.payload).toMatchObject({ href: "/secret-santa" });
		expect(note?.senderId).toBeUndefined();
		// Six hours before the window closes: only the players who have not confirmed.
		expect(await noticeConfirmReminder(await loadEvent(), dec(11, 17))).toBe(0);
		expect(await noticeConfirmReminder(await loadEvent(), dec(11, 18))).toBe(2);
		expect(await noticeConfirmReminder(await loadEvent(), dec(11, 19))).toBe(0);
	});

	test("a job that first runs after the window marks the notice and sends nothing", async () => {
		await makeEvent();
		const player = await makePlayer();
		await saveEntry(player, GOOD_SCORE, { likes: [], wish: "" }, dec(4));
		expect(await noticeConfirmOpen(await loadEvent(), dec(13))).toBe(0);
		expect((await loadEvent()).notices?.confirm).toEqual(dec(13));
		expect(await count("santa.confirm")).toBe(0);
	});

	test("'2 days left' only to matched players without a parcel; 'ready to open' to recipients", async () => {
		const { event, players } = await matchedEvent(4);
		const [a, b] = players as [SantaActor, SantaActor];
		const item = await makeItem();
		await inOrder([a, b], async (p) =>
			wrapGift(
				p,
				{ card: "", items: await give(p, item), paper: "kraft" },
				dec(14)
			)
		);
		expect(await noticeWrapReminder(await loadEvent(), dec(18, 23))).toBe(0);
		expect(await noticeWrapReminder(await loadEvent(), dec(19))).toBe(2);
		expect(await noticeWrapReminder(await loadEvent(), dec(19, 1))).toBe(0);
		const reminded = await NotificationModel.find({
			type: "santa.wrap_reminder",
		}).lean();
		expect(reminded.map((n) => String(n.recipientId)).sort()).toEqual(
			players
				.slice(2)
				.map((p) => p.userId)
				.sort()
		);
		expect(reminded[0]?.message).toContain("2 days left to wrap your gift");
		// Opening day: not before the re-link, then once to the two givers.
		expect(await noticeOpen(await loadEvent(), dec(25))).toBe(0);
		await runDeadline(event._id, dec(21));
		expect(await noticeOpen(await loadEvent(), dec(24, 23))).toBe(0);
		expect(await noticeOpen(await loadEvent(), dec(25))).toBe(2);
		expect(await noticeOpen(await loadEvent(), dec(25, 1))).toBe(0);
		expect(await count("santa.ready")).toBe(2);
	});
});

describe("stage jobs", () => {
	const ctx: JobContext = {
		alert: async () => undefined,
		log: () => undefined,
		name: "test",
		signal: new AbortController().signal,
		startedAt: new Date(),
		trigger: "manual",
	};

	test("every job runs twice on an empty database and on a finished event", async () => {
		const runAll = () => inOrder(secretSantaJobs, (job) => job.run(ctx));
		await runAll();
		await runAll();
		await SecretSantaEventModel.deleteMany({});
		// A matched event whose every time has passed: the jobs catch up in order.
		const { players } = await matchedEvent(3);
		const item = await makeItem();
		await inOrder(players, async (p) =>
			wrapGift(
				p,
				{ card: "", items: await give(p, item), paper: "kraft" },
				dec(14)
			)
		);
		await SecretSantaEventModel.updateOne(
			{ year: 2026 },
			{
				$set: {
					confirmClosesAt: new Date(Date.now() - 6 * 86_400_000),
					deliverAt: new Date(Date.now() - 1 * 86_400_000),
					finalAt: new Date(Date.now() - 4 * 86_400_000),
					giftDeadlineAt: new Date(Date.now() - 5 * 86_400_000),
					opensAt: new Date(Date.now() - 3 * 86_400_000),
					signupClosesAt: new Date(Date.now() - 7 * 86_400_000),
					signupOpensAt: new Date(Date.now() - 9 * 86_400_000),
				},
			}
		);
		await runAll();
		await runAll();
		const event = await loadEvent();
		expect(event.relinkedAt).toBeInstanceOf(Date);
		expect(event.deliveredAt).toBeInstanceOf(Date);
		expect(await count("santa.opened")).toBe(3);
		expect(
			await SecretSantaEntryModel.countDocuments({ state: "matched" })
		).toBe(3);
	});

	test("sign-up opens with the feature: the event is created inside the default window only", async () => {
		expect(await ensureEvent(new Date(Date.UTC(2026, 10, 30, 23)))).toBe(false);
		expect(await ensureEvent(dec(11))).toBe(false);
		expect(await ensureEvent(dec(6, 14))).toBe(true);
		expect(await ensureEvent(dec(6, 15))).toBe(false);
		const event = await loadEvent();
		expect(event.signupOpensAt).toEqual(dec(1));
		expect(event.opensAt).toEqual(dec(25));
		expect(await SecretSantaEventModel.countDocuments({})).toBe(1);
	});
});

describe("chat follows the pairs", () => {
	test("a grinch's chats close and stay readable; the new pair can talk", async () => {
		const { event, players } = await matchedEvent(4);
		const entries = await SecretSantaEntryModel.find({})
			.sort({ order: 1 })
			.lean();
		const [a, b, c, d] = entries.map(
			(e) => players.find((p) => p.userId === String(e.userId)) as SantaActor
		) as [SantaActor, SantaActor, SantaActor, SantaActor];
		const item = await makeItem();
		await inOrder([a, c, d], async (p) =>
			wrapGift(
				p,
				{ card: "", items: await give(p, item), paper: "kraft" },
				dec(14)
			)
		);
		const old = await SecretSantaThreadModel.findOne({
			recipientId: b.userId,
			santaId: a.userId,
		}).lean();
		const oldId = String(old?._id);
		await postMessage(a, oldId, "What would you like?", dec(15));
		expect(await count("santa.message")).toBe(1);
		// A second message inside ten minutes does not notify again.
		await postMessage(a, oldId, "A trail maybe?", dec(15, 0, 5));
		expect(await count("santa.message")).toBe(1);
		await runDeadline(event._id, dec(21));
		expect(
			await codeOf(() => postMessage(a, oldId, "Hello?", dec(21, 1)))
		).toBe("THREAD_CLOSED");
		const closed = await readThread(b, oldId, undefined, dec(21, 1));
		expect(closed.closed).toBe(true);
		expect(closed.counterpart).toBe("Your Secret Santa");
		expect(closed.items.map((m) => m.text)).toEqual([
			"What would you like?",
			"A trail maybe?",
		]);
		const fresh = await SecretSantaThreadModel.findOne({
			recipientId: c.userId,
			santaId: a.userId,
		}).lean();
		expect(fresh?.closedAt).toBeUndefined();
		const sent = await postMessage(
			a,
			String(fresh?._id),
			"Hi, I am your new Santa",
			dec(22)
		);
		expect(sent.from).toBe("santa");
		expect(
			await codeOf(() => readThread(d, String(fresh?._id), undefined, dec(22)))
		).toBe("THREAD_NOT_FOUND");
	});
});
