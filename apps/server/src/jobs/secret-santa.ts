// Secret Santa: one job per stage boundary. The schedule is data on the
// event, so every job runs each minute, reads the event and does its step
// only when that time has passed and the step has not been done. Each step is
// claimed on the event in the transaction that performs it: running a job
// twice, or days late, changes nothing more.
import { returnWrappedParcels } from "../services/secret-santa/cancel";
import { runDeadline } from "../services/secret-santa/deadline";
import { autoDeliver } from "../services/secret-santa/delivery";
import { runMatch } from "../services/secret-santa/matching";
import {
	noticeConfirmOpen,
	noticeConfirmReminder,
	noticeOpen,
	noticeWrapReminder,
} from "../services/secret-santa/notices";
import { currentEvent, ensureEvent } from "../services/secret-santa/schedule";
import type { Job } from "./types";
import { defineJob } from "./types";

const EVERY_MINUTE = "* * * * *";

/**
 * The event the jobs work on (also a cancelled one: its parcels may still
 * need returning), the same one the page shows.
 */
const latestEvent = () => currentEvent(new Date());

/** Sign-ups open with the feature; when they close, ask players to confirm. */
const confirmOpen = defineJob({
	name: "secret-santa-confirm-open",
	async run() {
		const now = new Date();
		const created = await ensureEvent(now);
		const event = await latestEvent();
		const notified = event ? await noticeConfirmOpen(event, now) : 0;
		return { created, notified };
	},
	schedule: EVERY_MINUTE,
});

/** Confirmation closes: drop the unconfirmed, match the rest (or cancel under SANTA_MIN_PLAYERS). */
const match = defineJob({
	name: "secret-santa-match",
	async run(ctx) {
		const now = new Date();
		const event = await latestEvent();
		if (!event) {
			return { status: "no-event" };
		}
		const reminded = await noticeConfirmReminder(event, now);
		const result = await runMatch(event._id, now);
		if (result.status !== "skipped") {
			ctx.log("secret santa matched", result);
		}
		return { ...result, reminded };
	},
	schedule: EVERY_MINUTE,
});

/** "2 days left to wrap your gift" to matched players with no parcel. */
const wrapReminder = defineJob({
	name: "secret-santa-wrap-reminder",
	async run() {
		const event = await latestEvent();
		return {
			reminded: event ? await noticeWrapReminder(event, new Date()) : 0,
		};
	},
	schedule: EVERY_MINUTE,
});

/** Gift submissions close: mark and ban grinches, re-link the cycle. */
const deadline = defineJob({
	name: "secret-santa-deadline",
	async run(ctx) {
		const event = await latestEvent();
		if (!event) {
			return { status: "no-event" };
		}
		const result = await runDeadline(event._id, new Date());
		if (result.status !== "skipped") {
			ctx.log("secret santa re-linked", result);
		}
		return result;
	},
	schedule: EVERY_MINUTE,
});

/** Opening day: tell everyone with a parcel that it can be opened. */
const open = defineJob({
	name: "secret-santa-open",
	async run() {
		const event = await latestEvent();
		return { notified: event ? await noticeOpen(event, new Date()) : 0 };
	},
	schedule: EVERY_MINUTE,
});

/**
 * After the open window: deliver parcels nobody opened. Also finishes a
 * cancel whose parcels were not all returned (a crash between the two steps).
 */
const deliver = defineJob({
	name: "secret-santa-deliver",
	async run(ctx) {
		const event = await latestEvent();
		if (!event) {
			return { status: "no-event" };
		}
		const now = new Date();
		const returned = await returnWrappedParcels(event._id, now);
		const result = await autoDeliver(event._id, now, ctx.signal);
		if (result.failed > 0) {
			await ctx.alert(
				"secret-santa-deliver-failed",
				`${result.failed} Secret Santa parcels could not be delivered and are still wrapped.`,
				{ failed: result.failed, year: event.year }
			);
		}
		return { ...result, returned };
	},
	schedule: EVERY_MINUTE,
	timeoutMs: 5 * 60_000,
});

export const secretSantaJobs: Job[] = [
	confirmOpen,
	match,
	wrapReminder,
	deadline,
	open,
	deliver,
];
