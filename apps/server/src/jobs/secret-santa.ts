// Secret Santa runs itself every year. The schedule is data on the event, so
// every job runs each minute, reads the event and does its step only when
// that time has passed and the step has not been done. Each step is claimed
// on the event in the transaction that performs it: running a job twice, or
// days late, changes nothing more.
import { returnWrappedParcels } from "../services/secret-santa/cancel";
import { autoDeliver } from "../services/secret-santa/delivery";
import { finalMatch, matchWaiting } from "../services/secret-santa/matching";
import { announceEvent, noticeOpen } from "../services/secret-santa/notices";
import { reviveLegacyEvent } from "../services/secret-santa/revive";
import {
	currentEvent,
	ensureEvent,
	unsettledEvents,
} from "../services/secret-santa/schedule";
import { defineJob, type Job } from "./types";

const EVERY_MINUTE = "* * * * *";

/** The event the jobs work on, the same one the page shows. */
const latestEvent = () => currentEvent(new Date());

/** From 1 Dec: create the year's event, reopen an old-rules one, announce it. */
const ensure = defineJob({
	name: "secret-santa-ensure",
	onTheMinute: true,
	async run(ctx) {
		const now = new Date();
		const revived = await reviveLegacyEvent(now);
		if (revived) {
			ctx.log("secret santa reopened under the new rules", { ...revived });
		}
		const created = await ensureEvent(now);
		const event = await latestEvent();
		const announced = event ? await announceEvent(event, now) : 0;
		return { announced, created, revived: Boolean(revived) };
	},
	schedule: EVERY_MINUTE,
});

/**
 * Pair waiting players while joining is open (a new gift also runs this right
 * away), and the final match once it has closed.
 */
const match = defineJob({
	name: "secret-santa-match",
	onTheMinute: true,
	async run(ctx) {
		const event = await latestEvent();
		if (event?.status !== "active") {
			return { status: "no-event" };
		}
		const now = new Date();
		if (now.getTime() < event.signupClosesAt.getTime()) {
			return { matched: await matchWaiting(event._id, now) };
		}
		const result = await finalMatch(event._id, now);
		if (result && result.matched + result.inserted + result.returned > 0) {
			ctx.log("secret santa final match", { ...result });
		}
		return result ?? { status: "skipped" };
	},
	schedule: EVERY_MINUTE,
});

/** Opening day: tell everyone with a parcel that it can be opened. */
const open = defineJob({
	name: "secret-santa-open",
	onTheMinute: true,
	async run() {
		const event = await latestEvent();
		return { notified: event ? await noticeOpen(event, new Date()) : 0 };
	},
	schedule: EVERY_MINUTE,
});

/**
 * After the open window: deliver parcels nobody opened. Also finishes a
 * cancel whose parcels were not all returned (a crash between the two steps).
 * Goes on with an event that left the page until none of its parcels is left.
 */
const deliver = defineJob({
	name: "secret-santa-deliver",
	async run(ctx) {
		const now = new Date();
		const total = { delivered: 0, failed: 0, returned: 0 };
		for (const event of await unsettledEvents(now)) {
			// biome-ignore lint/performance/noAwaitInLoops: one event after another, rarely more than one
			const back = await returnWrappedParcels(event._id, now);
			const sweep = await autoDeliver(event._id, now, ctx.signal);
			const failed = back.failed + sweep.failed;
			if (failed > 0) {
				await ctx.alert(
					"secret-santa-deliver-failed",
					`Secret Santa ${event.year}: ${failed} gift${failed === 1 ? "" : "s"} could not be delivered or sent back and stay${failed === 1 ? "s" : ""} wrapped. The job tries again every minute.`,
					{ failed, year: event.year }
				);
			}
			total.delivered += sweep.delivered;
			total.failed += failed;
			total.returned += back.returned;
		}
		return total;
	},
	schedule: EVERY_MINUTE,
	timeoutMs: 5 * 60_000,
});

export const secretSantaJobs: Job[] = [ensure, match, open, deliver];
