// Job alerts. A failed run is logged (`action: "job.failed"`) and, when
// JOBS_ALERT_WEBHOOK_URL is set, posted to that Discord webhook so a broken
// draw/payout job pages someone instead of waiting for a user report. Jobs
// raise their own alerts (stuck trade-bot orders, …) with `ctx.alert`.
// One alert per job and kind per window (a job failing every minute sends one
// message); the window is claimed on the job's `JobRun` document, so every
// replica and restart shares it. A successful run re-arms the failure alert.
import { JobRunModel } from "@hype/db";
import { log } from "evlog";

import { ENV } from "../env.server";
import { isDiscordWebhookUrl, postWebhook } from "../services/servers/discord";

/** Minimum time between two alerts of the same job and kind. */
export const JOB_ALERT_WINDOW_MS = 60 * 60 * 1000;

/** Debounce kind of failed runs (re-armed by the next successful run). */
export const FAILURE_ALERT = "failure";

const ALERT_KIND = /^[a-z][a-z0-9-]{0,39}$/u;

/**
 * Claim the alert window of (job, kind) on its JobRun document: true when
 * this caller may send (no alert in the last `windowMs`), false otherwise —
 * also on another replica that claimed it first.
 */
export async function claimJobAlert(
	job: string,
	kind: string,
	now: number,
	windowMs = JOB_ALERT_WINDOW_MS
): Promise<boolean> {
	if (!ALERT_KIND.test(kind)) {
		throw new Error(`invalid alert kind: ${kind}`);
	}
	const path = `alerts.${kind}`;
	const res = await JobRunModel.updateOne(
		{
			$or: [
				{ [path]: { $exists: false } },
				{ [path]: { $lte: new Date(now - windowMs) } },
			],
			name: job,
		},
		{ $set: { [path]: new Date(now) } },
		{ upsert: false }
	);
	return res.modifiedCount === 1;
}

export interface JobAlert {
	job: string;
	/** Debounce key per job ("failure" for failed runs). */
	kind: string;
	/** Body lines (Markdown). */
	lines: string[];
	title: string;
}

export interface AlertOptions {
	/** Debounce claim; default: the shared JobRun claim (claimJobAlert). */
	claim?: (job: string, kind: string, now: number) => Promise<boolean>;
	fetchImpl?: typeof fetch;
	now?: number;
	url?: string;
}

/** Post an alert (debounced per job + kind). Never throws; returns whether a message was sent. */
export async function sendJobAlert(
	alert: JobAlert,
	{
		claim = claimJobAlert,
		fetchImpl = fetch,
		now = Date.now(),
		url = ENV.JOBS_ALERT_WEBHOOK_URL,
	}: AlertOptions = {}
): Promise<boolean> {
	if (!(url && isDiscordWebhookUrl(url))) {
		return false;
	}
	const claimed = await claim(alert.job, alert.kind, now).catch(
		(error: unknown) => {
			log.warn({
				action: "job.alert.claim-failed",
				error: error instanceof Error ? error.message : String(error),
				job: alert.job,
			});
			return false;
		}
	);
	if (!claimed) {
		return false;
	}
	const sent = await postWebhook(
		url,
		{
			allowed_mentions: { parse: [] },
			embeds: [
				{
					color: 0xdc_26_26,
					description: alert.lines.join("\n"),
					title: alert.title,
				},
			],
		},
		fetchImpl,
		"jobs.alert"
	);
	if (!sent) {
		log.warn({ action: "job.alert.failed", job: alert.job, kind: alert.kind });
	}
	return sent;
}

export interface JobFailure {
	error: string;
	host: string;
	job: string;
	trigger: string;
}

/** Post a failed-run alert (debounced per job, re-armed by a success). */
export function alertJobFailure(
	failure: JobFailure,
	options: AlertOptions = {}
): Promise<boolean> {
	return sendJobAlert(
		{
			job: failure.job,
			kind: FAILURE_ALERT,
			lines: [
				`**Trigger:** ${failure.trigger}`,
				`**Host:** ${failure.host}`,
				"```",
				failure.error.slice(0, 1500),
				"```",
			],
			title: `Job failed: ${failure.job}`,
		},
		options
	);
}
