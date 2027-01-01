// The one alert path of checks on a game server (#410, #412): a check that is
// active keeps a `GameAlert` open (admin game-API page) and is posted once in
// the staff tickets channel, the one ticket alerts use (support/discord.ts);
// one that is not closes it. A new check only builds a `ServerCheck` and
// passes it here. Posts are limited like job alerts: at most one an hour per
// server and kind, claimed on the job's `JobRun`, so replicas and restarts
// share the limit. A check with `rearms` is news again as soon as it was over.
import {
	DiscordFeedPostModel,
	type GameAlertKind,
	GameAlertModel,
	type mongoose,
} from "@hype/db";

import { claimJobAlert, rearmJobAlerts } from "../../../jobs/alert";
import { logEvent } from "../../../lib/request-log";
import { cardMessage } from "../../discord-feeds/card";
import { type PostResult, postToFeed } from "../../discord-feeds/post";
import { discordText } from "../../discord-feeds/text";

type Id = mongoose.Types.ObjectId;

const RED = 0xdc_26_26;
/** A post Discord could not take by then is old news. */
const POST_STALE_MS = 60 * 60_000;
const UPPER_CASE = /[A-Z]/g;

export interface ServerCheck {
	active: boolean;
	/**
	 * When it happened, for something that can happen again while its alert is
	 * open: later than the last post, it is posted again.
	 */
	at?: Date;
	/** Kept on the alert (`GameAlert.data`). */
	data?: Record<string, unknown>;
	kind: GameAlertKind;
	/** What staff read, after the server's name. */
	message: string;
	/** Not active ends the hour's limit: each new alert of it is posted (#409). */
	rearms?: boolean;
	serverId: Id;
	/** The server as staff know it. */
	serverName: string;
}

export interface ServerAlertDeps {
	claim?: (job: string, kind: string, now: number) => Promise<boolean>;
	/** Sends one Discord message to staff; default: the tickets channel. */
	post?: (key: string, body: Record<string, unknown>) => Promise<PostResult>;
}

export interface ServerAlertSummary {
	/** Alerts closed by this run. */
	closed: number;
	/** Checks that are active now. */
	open: number;
	/** Alerts opened by this run. */
	opened: number;
	/** Alerts posted to staff by this run. */
	posted: number;
}

/** Claim key of a server and kind (jobs/alert.ts takes 40 characters). */
const claimKey = (kind: GameAlertKind, serverId: Id): string =>
	`${kind.replace(UPPER_CASE, (c) => `-${c.toLowerCase()}`)}-${String(serverId)}`;

const postToStaff =
	(now: Date) => (key: string, body: Record<string, unknown>) =>
		postToFeed(
			"tickets",
			key,
			body,
			{ staleAt: new Date(now.getTime() + POST_STALE_MS) },
			{ now }
		);

/** The open alert of a check. */
const openAlertOf = ({ kind, serverId }: ServerCheck) => ({
	kind,
	resolvedAt: null,
	serverId,
});

/** Opens or refreshes the alert of an active check. */
async function openAlert(
	check: ServerCheck
): Promise<{ opened: boolean; postedAt: Date | null }> {
	const data = Object.fromEntries(
		Object.entries(check.data ?? {}).map(([key, value]) => [
			`data.${key}`,
			value,
		])
	);
	const row = await GameAlertModel.findOneAndUpdate(
		openAlertOf(check),
		{
			$set: { ...data, message: check.message },
			$setOnInsert: { "data.postedAt": null },
		},
		{ returnDocument: "before", upsert: true }
	).lean<{ data?: { postedAt?: Date | null } }>();
	return { opened: row === null, postedAt: row?.data?.postedAt ?? null };
}

const postKey = (job: string, at: Date): string => `${job}:${at.toISOString()}`;

/**
 * Whether the post of `at` waited for Discord until it was old news, so staff
 * never saw it: a check that is still active is posted again (#6597).
 */
const neverArrived = async (job: string, at: Date): Promise<boolean> =>
	(await DiscordFeedPostModel.exists({
		feed: "tickets",
		key: postKey(job, at),
		state: "failed",
	})) !== null;

interface DueAlert {
	check: ServerCheck;
	/** When the open alert was last posted, before this run. */
	postedAt: Date | null;
}

/** Notes on the open alerts when they were posted. */
const setPostedAt = (due: DueAlert[], at: (alert: DueAlert) => Date | null) =>
	Promise.all(
		due.map((alert) =>
			GameAlertModel.updateMany(openAlertOf(alert.check), {
				$set: { "data.postedAt": at(alert) },
			})
		)
	);

/** Posts the due alerts as one message; false when Discord did not get it. */
async function postAlerts(
	job: string,
	due: ServerCheck[],
	now: Date,
	post: NonNullable<ServerAlertDeps["post"]>
): Promise<boolean> {
	const body = cardMessage({
		color: RED,
		description: due
			.map(
				(check) =>
					`**${discordText(check.serverName, 100)}**: ${discordText(check.message, 400)}`
			)
			.join("\n"),
		timestamp: now,
		title: due.length === 1 ? "Game server alert" : "Game server alerts",
		url: "/admin/servers/game-api",
	});
	try {
		const result = await post(postKey(job, now), body);
		// "queued" is sent by the retry job; "unknown" may have arrived.
		return result !== "off" && result !== "failed";
	} catch (error) {
		logEvent("error", { action: "game.server-alert.not-sent", job }, error);
		return false;
	}
}

/** Bring the servers' alerts in line with `checks` and tell staff what is new. */
export async function applyServerChecks(
	job: string,
	checks: ServerCheck[],
	now: Date,
	{ claim = claimJobAlert, post = postToStaff(now) }: ServerAlertDeps = {}
): Promise<ServerAlertSummary> {
	const summary: ServerAlertSummary = {
		closed: 0,
		open: 0,
		opened: 0,
		posted: 0,
	};
	const due: DueAlert[] = [];
	// Before the alerts close: a run that stops in between does it again.
	await rearmJobAlerts(
		job,
		checks
			.filter((check) => check.rearms && !check.active)
			.map((check) => claimKey(check.kind, check.serverId))
	);
	for (const check of checks) {
		if (!check.active) {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of servers
			const closed = await GameAlertModel.updateMany(openAlertOf(check), {
				$set: { resolvedAt: now },
			});
			summary.closed += closed.modifiedCount;
			continue;
		}
		const { opened, postedAt } = await openAlert(check);
		summary.open += 1;
		if (opened) {
			summary.opened += 1;
			logEvent("warn", {
				action: "game.server-alert",
				job,
				kind: check.kind,
				reason: check.message,
				server: check.serverName,
			});
		}
		const news =
			!postedAt ||
			(check.at && check.at > new Date(postedAt)) ||
			(await neverArrived(job, new Date(postedAt)));
		if (
			news &&
			(await claim(job, claimKey(check.kind, check.serverId), now.getTime()))
		) {
			due.push({ check, postedAt });
		}
	}
	if (due.length === 0) {
		return summary;
	}
	// Noted before the post: a restart in between costs a post, never doubles it.
	await setPostedAt(due, () => now);
	const sent = await postAlerts(
		job,
		due.map(({ check }) => check),
		now,
		post
	);
	if (sent) {
		summary.posted = due.length;
	} else {
		await setPostedAt(due, ({ postedAt }) => postedAt);
	}
	return summary;
}
