// Player email: send queued outbox rows through useSend, and queue the
// birthday emails, Titan's birthday emails and daily digests that are due
// (services/email).
import { sendBirthdayEmails } from "../services/email/birthdays";
import { sendDailyDigests } from "../services/email/digest";
import { dispatchEmails } from "../services/email/outbox";
import { sendTitanBirthdayEmails } from "../services/email/titan-birthday";
import { defineJob, type Job } from "./types";

/**
 * Backstop sender. An enqueue already starts a send in its own process; this
 * picks up retries (backoff), rows of a process that stopped mid-send and
 * anything queued while useSend was down.
 */
export const emailSend = defineJob({
	name: "email-send",
	async run(ctx) {
		const stats = await dispatchEmails({ signal: ctx.signal });
		if (stats.sent > 0 || stats.failed > 0 || stats.retried > 0) {
			ctx.log("emails dispatched", { ...stats });
		}
		if (stats.failed > 0) {
			await ctx.alert(
				"email-failed",
				`${stats.failed} email(s) failed for good; see email.send_failed logs`
			);
		}
		return stats;
	},
	schedule: "* * * * *",
	timeoutMs: 2 * 60_000,
});

/**
 * Birthday hats and emails: from 09:00 on a player's saved birthday in their
 * own time zone. Every 15 minutes, so each time zone (some are :30 or :45 off
 * UTC) gets its mail within a quarter of an hour of 09:00.
 */
export const emailBirthdays = defineJob({
	name: "email-birthdays",
	async run(ctx) {
		const stats = await sendBirthdayEmails({ signal: ctx.signal });
		if (stats.queued > 0) {
			ctx.log("birthday emails queued", { ...stats });
		}
		return stats;
	},
	schedule: "*/15 * * * *",
	timeoutMs: 10 * 60_000,
});

/**
 * Titan's birthday (10 November, from 2027): that year's Titan hat and the
 * birthday email for every player with news mail on, from 09:00 local on the
 * day. Does nothing outside the birthday week.
 */
export const emailTitanBirthday = defineJob({
	name: "email-titan-birthday",
	async run(ctx) {
		const stats = await sendTitanBirthdayEmails({ signal: ctx.signal });
		if (stats.queued > 0) {
			ctx.log("Titan birthday emails queued", { ...stats });
		}
		return stats;
	},
	schedule: "*/15 * * * *",
	timeoutMs: 10 * 60_000,
});

/**
 * Daily digest (opt-in): from 08:00 in each player's own time zone, the
 * notifications they have not read from the last day. Every 15 minutes for
 * the :30 and :45 time zones, like the birthday job.
 */
export const emailDigest = defineJob({
	name: "email-digest",
	async run(ctx) {
		const stats = await sendDailyDigests({ signal: ctx.signal });
		if (stats.queued > 0) {
			ctx.log("daily digests queued", { ...stats });
		}
		return stats;
	},
	schedule: "*/15 * * * *",
	timeoutMs: 10 * 60_000,
});

export const emailJobs: Job[] = [
	emailSend,
	emailBirthdays,
	emailTitanBirthday,
	emailDigest,
];
