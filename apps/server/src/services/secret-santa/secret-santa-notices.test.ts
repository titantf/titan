// Secret Santa: the yearly announcement and the opening-day notice (sent once,
// never late), and the jobs on an empty and a finished event.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	NotificationModel,
	PostModel,
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
} from "@hype/db";

import { secretSantaJobs } from "../../jobs/secret-santa";
import type { JobContext } from "../../jobs/types";
import type { SantaActor } from "./common";
import { finalMatch } from "./matching";
import { announceEvent, noticeOpen } from "./notices";
import { currentEvent, ensureEvent } from "./schedule";
import {
	dec,
	holdUp,
	inOrder,
	loadEvent,
	makeEvent,
	matchedEvent,
	setupSantaDb,
	wipe,
} from "./test-helpers";

setupSantaDb();
beforeEach(wipe);

const count = (type: string) => NotificationModel.countDocuments({ type });

describe("notices", () => {
	test("the activity post goes out once while joining is open", async () => {
		await makeEvent();
		expect(
			await announceEvent(
				await loadEvent(),
				new Date(Date.UTC(2026, 10, 30, 23))
			)
		).toBe(0);
		expect(await announceEvent(await loadEvent(), dec(1))).toBe(1);
		expect(await announceEvent(await loadEvent(), dec(1, 0, 1))).toBe(0);
		const posts = await PostModel.find({ kind: "secret_santa" }).lean();
		expect(posts).toHaveLength(1);
		expect(posts[0]?.refId).toBe("2026");
		expect(posts[0]?.payload).toEqual({ year: 2026 });
		expect((await loadEvent()).notices?.announce).toEqual(dec(1));
	});

	test("a job that first runs after joining closes marks the post and sends nothing", async () => {
		await makeEvent();
		expect(await announceEvent(await loadEvent(), dec(24, 23))).toBe(0);
		expect((await loadEvent()).notices?.announce).toEqual(dec(24, 23));
		expect(await PostModel.countDocuments({ kind: "secret_santa" })).toBe(0);
	});

	test("'ready to open' goes once to every recipient, after the last match", async () => {
		const { event } = await matchedEvent(3);
		expect(await noticeOpen(await loadEvent(), dec(25))).toBe(0);
		await finalMatch(event._id, dec(24, 23));
		expect(await noticeOpen(await loadEvent(), dec(24, 23, 30))).toBe(0);
		expect(await noticeOpen(await loadEvent(), dec(25))).toBe(3);
		expect(await noticeOpen(await loadEvent(), dec(25, 1))).toBe(0);
		expect(await count("santa.ready")).toBe(3);
		const note = await NotificationModel.findOne({
			type: "santa.ready",
		}).lean();
		expect(note?.payload).toMatchObject({ href: "/secret-santa" });
	});
});

describe("jobs", () => {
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
		await matchedEvent(3);
		const day = 86_400_000;
		await SecretSantaEventModel.updateOne(
			{ year: 2026 },
			{
				$set: {
					deliverAt: new Date(Date.now() - 1 * day),
					opensAt: new Date(Date.now() - 3 * day),
					signupClosesAt: new Date(Date.now() - 4 * day),
					signupOpensAt: new Date(Date.now() - 9 * day),
				},
			}
		);
		await runAll();
		await runAll();
		const event = await loadEvent();
		expect(event.finalizedAt).toBeInstanceOf(Date);
		expect(event.deliveredAt).toBeInstanceOf(Date);
		expect(await count("santa.opened")).toBe(3);
		expect(
			await SecretSantaEntryModel.countDocuments({ state: "matched" })
		).toBe(3);
	});

	test("a gift that failed is tried again after its event left the page, and staff are told", async () => {
		const { event, players } = await matchedEvent(3);
		await finalMatch(event._id, dec(24, 23));
		const day = 86_400_000;
		await SecretSantaEventModel.updateOne(
			{ year: 2026 },
			{
				$set: {
					deliverAt: new Date(Date.now() - 31 * day),
					opensAt: new Date(Date.now() - 61 * day),
					signupClosesAt: new Date(Date.now() - 62 * day),
					signupOpensAt: new Date(Date.now() - 85 * day),
				},
			}
		);
		expect(await currentEvent(new Date())).toBeNull();
		const free = await holdUp(players[0] as SantaActor);
		const alerts: string[] = [];
		const deliver = secretSantaJobs.find(
			({ name }) => name === "secret-santa-deliver"
		);
		const run = () =>
			deliver?.run({
				...ctx,
				alert: (kind) => {
					alerts.push(kind);
					return Promise.resolve();
				},
			});
		expect(await run()).toEqual({ delivered: 2, failed: 1, returned: 0 });
		expect(alerts).toEqual(["secret-santa-deliver-failed"]);
		await free();
		expect(await run()).toEqual({ delivered: 1, failed: 0, returned: 0 });
		expect(await run()).toEqual({ delivered: 0, failed: 0, returned: 0 });
		expect(alerts).toHaveLength(1);
		expect((await loadEvent()).deliveredAt).toBeInstanceOf(Date);
		expect(
			await SecretSantaParcelModel.countDocuments({ state: "wrapped" })
		).toBe(0);
	});

	test("the event is created inside the joining window only, once", async () => {
		expect(await ensureEvent(new Date(Date.UTC(2026, 10, 30, 23)))).toBe(false);
		expect(await ensureEvent(dec(24, 23))).toBe(false);
		expect(await ensureEvent(dec(6, 14))).toBe(true);
		expect(await ensureEvent(dec(6, 15))).toBe(false);
		const event = await loadEvent();
		expect(event.signupOpensAt).toEqual(dec(1));
		expect(event.signupClosesAt).toEqual(dec(24, 23));
		expect(event.opensAt).toEqual(dec(25));
		expect(await SecretSantaEventModel.countDocuments({})).toBe(1);
	});
});
