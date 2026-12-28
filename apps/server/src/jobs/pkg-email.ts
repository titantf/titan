// Player email: send queued outbox rows through useSend, and queue the
// birthday emails, Titan's birthday emails, season results, monthly recaps,
// daily digests and news that are due (services/email, services/updates/email).
import { sendBirthdayEmails } from "../services/email/birthdays";
import { sendDailyDigests } from "../services/email/digest";
import {
	EMAIL_FAILED_ALERT,
	failedEmailsText,
} from "../services/email/failed-alert";
import { sendMonthlyRecapEmails } from "../services/email/monthly-recap";
import { dispatchEmails } from "../services/email/outbox";
import { sendSeasonResultEmails } from "../services/email/season-result";
import { sendTitanBirthdayEmails } from "../services/email/titan-birthday";
import { emailUpdates } from "../services/updates/email";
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
			await ctx.alert(EMAIL_FAILED_ALERT, failedEmailsText(stats.failed));
		}
		return stats;
	},
	schedule: "* * * * *",
	timeoutMs: 2 * 60_000,
});

/**
 * Birthday hats and emails: from 09:00 on a player's saved birthday in their
 * own time zone. Every 15 minutes, so each time zone (some are :30 or :45 off
 * UTC) gets its hat within a quarter of an hour of 09:00.
 */
export const emailBirthdays = defineJob({
	name: "email-birthdays",
	async run(ctx) {
		const stats = await sendBirthdayEmails({ signal: ctx.signal });
		if (stats.hats > 0 || stats.queued > 0) {
			ctx.log("birthday hats and emails", { ...stats });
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

/**
 * Season results: once a season's final standings are written, for every
 * player in them with recap mail on, in their own daytime. Does nothing from
 * three days after the freeze on.
 */
export const emailSeasonResult = defineJob({
	name: "email-season-result",
	async run(ctx) {
		const stats = await sendSeasonResultEmails({ signal: ctx.signal });
		if (stats.queued > 0) {
			ctx.log("season result emails queued", { ...stats });
		}
		return stats;
	},
	schedule: "*/15 * * * *",
	timeoutMs: 10 * 60_000,
});

/**
 * Monthly recap: from the 2nd to the 4th, the finished month of every player
 * with recap mail on who played in it, in their own daytime. Does nothing on
 * the other days.
 */
export const emailMonthlyRecap = defineJob({
	name: "email-monthly-recap",
	async run(ctx) {
		const stats = await sendMonthlyRecapEmails({ signal: ctx.signal });
		if (stats.queued > 0) {
			ctx.log("monthly recap emails queued", { ...stats });
		}
		return stats;
	},
	schedule: "*/15 * * * *",
	timeoutMs: 10 * 60_000,
});

/**
 * News: an update staff ticked email for, once its date comes, for every
 * player who turned news mail on. A run that stops halfway goes on in the next
 * one (`untilLimit`); nobody gets it twice.
 */
export const emailNews = defineJob({
	name: "email-news",
	async run(ctx) {
		const stats = await emailUpdates({ signal: ctx.signal });
		if (stats.queued > 0) {
			ctx.log("news emails queued", { ...stats });
		}
		return stats;
	},
	schedule: "*/5 * * * *",
	timeoutMs: 10 * 60_000,
	untilLimit: true,
});

export const emailJobs: Job[] = [
	emailSend,
	emailBirthdays,
	emailTitanBirthday,
	emailSeasonResult,
	emailMonthlyRecap,
	emailDigest,
	emailNews,
];
