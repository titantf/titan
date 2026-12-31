// Job alerts. A failed run is logged (`action: "job.failed"`) and posted to
// Discord so a broken draw/payout job pages someone instead of waiting for a
// user report: in the staff tickets channel, and also to
// JOBS_ALERT_WEBHOOK_URL when it is set (#2247). Jobs raise their own alerts
// (stuck trade-bot orders, …) with `ctx.alert`.
// One alert per job and kind per window (a job failing every minute sends one
// message); the window is claimed on the job's `JobRun` document, so every
// replica and restart shares it. The two places have a window each: a post in
// one never uses up the other's. A successful run re-arms the failure alert.
// The tickets channel is read by all staff, so it gets less: a longer window,
// no raw error, and a failed run only once the job has not worked for a while,
// measured against how often it runs (#2918).
import { JobRunModel } from "@hype/db";
import { log } from "evlog";

import { ENV } from "../env.server";
import { cardMessage } from "../services/discord-feeds/card";
import { type PostResult, postToFeed } from "../services/discord-feeds/post";
import { discordText } from "../services/discord-feeds/text";
import { feedTarget } from "../services/discord-feeds/webhooks";
import { isDiscordWebhookUrl, postWebhook } from "../services/servers/discord";
import { scheduleIntervalMs } from "./interval";

/** Minimum time between two alerts of the same job and kind. */
export const JOB_ALERT_WINDOW_MS = 60 * 60 * 1000;

/**
 * The same in the staff tickets channel: once a day. Half an hour short of it,
 * because a daily job can get to its alert some seconds sooner than yesterday.
 */
export const STAFF_ALERT_WINDOW_MS = 23.5 * 60 * 60 * 1000;

/** Staff hear of a failed run when the job's last success is at least this old. */
export const STAFF_FAILING_FOR_MS = 90 * 60 * 1000;
/** Up to this interval the next run repairs a failed one soon enough. */
const REPAIRED_WITHIN_MS = 12 * 60 * 60 * 1000;

/**
 * How long a job on `schedule` has not worked before staff hear of it: one and
 * a half intervals, so a single failed run stays quiet and the second one does
 * not. A daily or weekly job (draws, payouts) has no next run that soon: its
 * first failed run is news.
 */
export function staffFailingForMs(schedule: string, now: number): number {
	const intervalMs = scheduleIntervalMs(schedule, new Date(now)) ?? 0;
	return intervalMs > REPAIRED_WITHIN_MS
		? STAFF_FAILING_FOR_MS
		: Math.max(STAFF_FAILING_FOR_MS, 1.5 * intervalMs);
}

/** "90 minutes", "9 hours" */
const lengthText = (ms: number): string =>
	ms < 2 * 60 * 60 * 1000
		? `${Math.floor(ms / 60_000)} minutes`
		: `${Math.floor(ms / 1_800_000) / 2} hours`;

const RED = 0xdc_26_26;

/** Debounce kind of failed runs (re-armed by the next successful run). */
export const FAILURE_ALERT = "failure";

const ALERT_KIND = /^[a-z][a-z0-9-]{0,39}$/;

/** JobRun fields that hold the windows: the ops webhook's and the staff channel's. */
type AlertWindows = "alerts" | "staffAlerts";

const alertPath = (kind: string, windows: AlertWindows = "alerts"): string => {
	if (!ALERT_KIND.test(kind)) {
		throw new Error(`invalid alert kind: ${kind}`);
	}
	return `${windows}.${kind}`;
};

/** `$unset` that forgets the windows of `kinds`, in both places. */
export const forgetAlerts = (kinds: string[]): Record<string, 1> =>
	Object.fromEntries(
		kinds.flatMap(
			(kind) =>
				[
					[alertPath(kind), 1],
					[alertPath(kind, "staffAlerts"), 1],
				] as const
		)
	);

/** When a claim is given. */
export interface ClaimRule {
	/** Only when the job has not worked for this long. */
	failingForMs?: number;
	windowMs?: number;
	/** Whose window: the ops webhook's (default) or the staff channel's. */
	windows?: AlertWindows;
}

/**
 * Claim the alert window of (job, kind) on its JobRun document: true when
 * this caller may send (no alert in the last `windowMs`), false otherwise —
 * also on another replica that claimed it first. With `failingForMs` also
 * false when the job last worked less than that long ago.
 */
export async function claimJobAlert(
	job: string,
	kind: string,
	now: number,
	{ failingForMs, windowMs = JOB_ALERT_WINDOW_MS, windows }: ClaimRule = {}
): Promise<boolean> {
	const path = alertPath(kind, windows);
	const res = await JobRunModel.updateOne(
		{
			$or: [
				{ [path]: { $exists: false } },
				{ [path]: { $lte: new Date(now - windowMs) } },
			],
			name: job,
			// `$not` also takes a job that has never worked.
			...(failingForMs === undefined
				? {}
				: { lastSuccessAt: { $not: { $gt: new Date(now - failingForMs) } } }),
		},
		{ $set: { [path]: new Date(now) } },
		{ upsert: false }
	);
	return res.modifiedCount === 1;
}

/** Forget the windows of `kinds`: what they alert about is over, so the next one is news at once. */
export async function rearmJobAlerts(
	job: string,
	kinds: string[]
): Promise<void> {
	if (kinds.length === 0) {
		return;
	}
	await JobRunModel.updateOne({ name: job }, { $unset: forgetAlerts(kinds) });
}

export interface JobAlert {
	/** Staff hear of it only when the job has not worked for this long. */
	failingForMs?: number;
	job: string;
	/** Debounce key per job ("failure" for failed runs). */
	kind: string;
	/** Body lines (Markdown). */
	lines: string[];
	/** The job says it this one time only: posted whatever was posted before. */
	once?: boolean;
	/** What staff read in the tickets channel: plain words, no raw error. */
	staff: string;
	title: string;
}

export interface AlertOptions {
	/** Debounce claim; default: the shared JobRun claim (claimJobAlert). */
	claim?: typeof claimJobAlert;
	fetchImpl?: typeof fetch;
	now?: number;
	/**
	 * Sends one message to staff; default: the tickets channel. null: there is
	 * none.
	 */
	postToStaff?: StaffPost | null;
	url?: string;
}

type StaffPost = (
	key: string,
	body: Record<string, unknown>
) => Promise<PostResult>;

const ticketsChannel = (): StaffPost | null =>
	feedTarget("tickets")
		? (key, body) => postToFeed("tickets", key, body)
		: null;

const warnAlert = (action: string, alert: JobAlert, error?: unknown) =>
	log.warn({
		action,
		...(error === undefined
			? {}
			: { error: error instanceof Error ? error.message : String(error) }),
		job: alert.job,
		kind: alert.kind,
	});

/** Posts an alert in the staff channel; whether Discord has or gets it. */
async function sendToStaff(
	alert: JobAlert,
	now: number,
	claim: typeof claimJobAlert,
	post: StaffPost
): Promise<boolean> {
	const { job, kind } = alert;
	try {
		const claimed =
			alert.once ||
			(await claim(job, kind, now, {
				failingForMs: alert.failingForMs,
				windowMs: STAFF_ALERT_WINDOW_MS,
				windows: "staffAlerts",
			}));
		if (!claimed) {
			return false;
		}
		const result = await post(
			`job:${job}:${kind}:${now}`,
			cardMessage({
				color: RED,
				description: discordText(alert.staff, 1500),
				timestamp: new Date(now),
				title: alert.title,
			})
		);
		// "queued" is sent by the retry job; "unknown" may have arrived.
		if (result !== "off" && result !== "failed") {
			log.info({ action: "job.alert.posted", job, kind, result });
			return true;
		}
		warnAlert("job.alert.failed", alert);
	} catch (error) {
		warnAlert("job.alert.failed", alert, error);
	}
	return false;
}

/** Posts an alert, with its raw lines, to the ops webhook; whether it was sent. */
async function sendToOps(
	alert: JobAlert,
	now: number,
	claim: typeof claimJobAlert,
	url: string,
	fetchImpl: typeof fetch
): Promise<boolean> {
	const claimed =
		alert.once ||
		(await claim(alert.job, alert.kind, now).catch((error: unknown) => {
			warnAlert("job.alert.claim-failed", alert, error);
			return false;
		}));
	if (!claimed) {
		return false;
	}
	const sent = await postWebhook(
		url,
		{
			allowed_mentions: { parse: [] },
			embeds: [
				{
					color: RED,
					description: alert.lines.join("\n"),
					title: alert.title,
				},
			],
		},
		fetchImpl,
		"jobs.alert"
	);
	if (!sent) {
		warnAlert("job.alert.failed", alert);
	}
	return sent;
}

/**
 * Post an alert to staff and to the ops webhook, whichever exist (debounced
 * per job + kind in each). Never throws; returns whether a message was sent.
 */
export async function sendJobAlert(
	alert: JobAlert,
	{
		claim = claimJobAlert,
		fetchImpl = fetch,
		now = Date.now(),
		postToStaff = ticketsChannel(),
		url = ENV.JOBS_ALERT_WEBHOOK_URL,
	}: AlertOptions = {}
): Promise<boolean> {
	const sent = await Promise.all([
		postToStaff ? sendToStaff(alert, now, claim, postToStaff) : false,
		url && isDiscordWebhookUrl(url)
			? sendToOps(alert, now, claim, url, fetchImpl)
			: false,
	]);
	return sent.includes(true);
}

export interface JobFailure {
	error: string;
	/** False for a job that has not worked once: how long it fails is not known. */
	everWorked: boolean;
	host: string;
	job: string;
	/** The job's cron schedule: how often it runs. */
	schedule: string;
	trigger: string;
}

/** Post a failed-run alert (debounced per job, re-armed by a success). */
export function alertJobFailure(
	failure: JobFailure,
	options: AlertOptions = {}
): Promise<boolean> {
	const failingForMs = staffFailingForMs(
		failure.schedule,
		options.now ?? Date.now()
	);
	// A new job can be minutes old, so no length for it (#6311).
	const since = failure.everWorked
		? `has not worked for at least ${lengthText(failingForMs)}`
		: "has not worked once yet";
	return sendJobAlert(
		{
			failingForMs,
			job: failure.job,
			kind: FAILURE_ALERT,
			lines: [
				`**Trigger:** ${failure.trigger}`,
				`**Host:** ${failure.host}`,
				"```",
				failure.error.slice(0, 1500),
				"```",
			],
			staff: `This job of the website fails and ${since}. It tries again at its next run. The reason is in the site's log.`,
			title: `Job failed: ${failure.job}`,
		},
		options
	);
}
