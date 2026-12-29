// Staff alerts about the withdrawals the bot sends: one waits for a person, or
// the line does not move. Posted in the staff tickets channel by the sender of
// the exchange order alerts (commerce/exchange-alert.ts), so by the titan.tf
// bot (#1339). An alert names no player and no order: staff open the list.
import { claimJobAlert } from "../../jobs/alert";
import { logEvent } from "../../lib/request-log";
import { absoluteSiteUrl } from "../../lib/site";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { cardMessage } from "../discord-feeds/card";
import {
	type PostDeps,
	type PostResult,
	postToFeed,
} from "../discord-feeds/post";
import { TradebotError } from "./errors";

/** Admin page with the withdrawals and what the bot did for them. */
export const PAYOUTS_PATH = "/admin/trade-bot/withdrawals";

const ALERT_COLOR = 0xff_9d_00;
/** Posted later than this, it is old news: the job looks again by then. */
const STALE_MS = 60 * 60_000;

const ALERTS = {
	"payout-no-end": {
		text: "A player accepted the bot's offer a day ago or more, and Steam still shows no end of the trade. The bot gave no gems back, because the items may still arrive, and it keeps looking. Look at the trade on Steam. When it is stuck, take the withdrawal back and finish it by hand.",
		title: "A sent withdrawal has no end",
	},
	"payout-reversed": {
		text: "Steam took back a trade that had delivered a withdrawal. The bot paid no gems back and sends nothing again by itself. Look on Steam which items came back, then decide what the player gets.",
		title: "A delivered withdrawal was reversed",
	},
	"payouts-line-stuck": {
		text: "The trade bot has taken no withdrawal for an hour or more, and approved ones wait. Check that the bot runs and can read its items, or take one back and deliver it by hand.",
		title: "Approved withdrawals wait",
	},
	"payouts-review": {
		text: "The trade bot could not finish a withdrawal. Look at it and finish it by hand.",
		title: "A withdrawal needs staff",
	},
	"payouts-steam-wait": {
		text: "The trade bot sends no withdrawals: Steam has not answered about the next player's bans for 30 minutes or more. Wait, or take that one back and deliver it by hand.",
		title: "Withdrawals wait for Steam",
	},
} as const;

export type PayoutAlert = keyof typeof ALERTS;

export function payoutAlertMessage(
	alert: PayoutAlert,
	{ test = false }: { test?: boolean } = {}
): Record<string, unknown> {
	const { text, title } = ALERTS[alert];
	return cardMessage({
		color: ALERT_COLOR,
		description: [
			...(test
				? ["**This is a test. No withdrawal waits, there is nothing to do.**"]
				: []),
			text,
			`[Open the withdrawals](${absoluteSiteUrl(PAYOUTS_PATH)})`,
		].join("\n"),
		title: test ? `TEST: ${title}` : title,
		url: PAYOUTS_PATH,
	});
}

export interface PayoutAlertDeps extends PostDeps {
	claim?: (job: string, kind: string, now: number) => Promise<boolean>;
}

/**
 * Tells staff, at most once an hour per alert (claimed on the job's run, so
 * every replica shares it). Never throws: the job goes on without Discord.
 */
export async function alertPayouts(
	job: string,
	alert: PayoutAlert,
	{ claim = claimJobAlert, ...deps }: PayoutAlertDeps = {}
): Promise<PostResult> {
	const now = deps.now ?? new Date();
	try {
		if (!(await claim(job, alert, now.getTime()))) {
			return "duplicate";
		}
		return await postToFeed(
			"tickets",
			`${alert}:${now.toISOString()}`,
			payoutAlertMessage(alert),
			{ staleAt: new Date(now.getTime() + STALE_MS) },
			{ ...deps, now }
		);
	} catch (error) {
		logEvent("warn", { action: "tradebot.payout-alert.not-sent" }, error);
		return "failed";
	}
}

/** Tells staff about one withdrawal, once ever. Never throws, as above. */
export async function alertPayoutOnce(
	alert: PayoutAlert,
	orderId: string,
	deps: PostDeps = {}
): Promise<PostResult> {
	try {
		return await postToFeed(
			"tickets",
			`${alert}:${orderId}`,
			payoutAlertMessage(alert),
			{},
			deps
		);
	} catch (error) {
		logEvent("warn", { action: "tradebot.payout-alert.not-sent" }, error);
		return "failed";
	}
}

/** Staff check that the alert arrives: the real one, marked as a test. */
export async function sendTestPayoutAlert(
	actor: StaffActor,
	deps: PostDeps = {}
): Promise<{ sent: true }> {
	const now = deps.now ?? new Date();
	const result = await postToFeed(
		"tickets",
		`payouts-test:${now.toISOString()}`,
		payoutAlertMessage("payouts-line-stuck", { test: true }),
		{ staleAt: new Date(now.getTime() + STALE_MS) },
		{ ...deps, now }
	);
	await logStaffAction(actor, `sent a test withdrawal alert (${result})`);
	if (result !== "sent") {
		throw new TradebotError(
			503,
			"ALERT_NOT_SENT",
			"Discord did not take the test alert. Check the staff channel before you try again."
		);
	}
	return { sent: true };
}
