// The launch of the credit part of the welcome boost (#1716): every new player
// whose boost runs gets the extra credits for the rest of it, and the starting
// credits once they have the minutes of play.
// `bun run --cwd apps/server welcome-credits:launch [--write]`.
import {
	GamePlaytimeDayModel,
	ProfileModel,
	SERVERS_CONFIG_KEY,
	ServersConfigModel,
	WelcomeBoostModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { toCents } from "@hype/db/lib/wallet";

import { welcomeBoostRules } from "./rules";
import {
	activeSecondsOf,
	payWelcomeStart,
	START_WAITING,
	type StartRow,
} from "./start";

export interface CreditsLaunchReport {
	/** Got theirs before this run. */
	already: number;
	/** Of `players`: have the minutes of play, so they are paid now. */
	due: number;
	/** What the `due` ones get together, in cents. */
	dueCents: number;
	/** Of `players`: not looked at, because `limit` payouts were made. */
	left: number;
	/** Payouts made by this run. */
	paid: number;
	paidCents: number;
	/** New players with a running boost who were not paid yet. */
	players: number;
	/** Of `players`: paid by themselves once they have the minutes. */
	waiting: number;
}

type LaunchRow = Omit<StartRow, "activeSeconds" | "startCents"> & {
	activeSeconds?: number;
	startCents?: number;
};

/** Active seconds on our servers by day, all of a new player's play. */
async function playedSeconds(steamId: string): Promise<number> {
	const days = await GamePlaytimeDayModel.find(
		{ steamId },
		{ afk: 1, blu: 1, red: 1 }
	).lean<{ afk?: number; blu?: number; red?: number }[]>();
	return days.reduce((sum, day) => sum + activeSecondsOf(day), 0);
}

/**
 * Counts, and with `write` turns the credits on and pays. Safe to run again:
 * a row that has its amount keeps it, and a paid one is never paid again.
 * `limit` ends a run after that many payouts: pay a few, look, then the rest.
 */
export async function launchWelcomeCredits(
	opts: { limit?: number; now?: Date; write?: boolean } = {}
): Promise<CreditsLaunchReport> {
	const {
		limit = Number.POSITIVE_INFINITY,
		now = new Date(),
		write = false,
	} = opts;
	const rules = { ...(await welcomeBoostRules()), creditsOn: true };
	if (write) {
		// On first: a new player who joins from now on gets it with the join.
		await ServersConfigModel.updateOne(
			{ key: SERVERS_CONFIG_KEY },
			{ $set: { welcomeBoost: rules } },
			{ upsert: true }
		);
	}
	const running = { endsAt: { $gt: now }, kind: "new" } as const;
	const unpaid = await WelcomeBoostModel.find({ ...running, startPaidAt: null })
		.sort({ steamId: 1 })
		.lean<LaunchRow[]>();
	// The row of a deleted account stays, with nobody left to pay.
	const profiles = await ProfileModel.find(
		{ userId: { $in: unpaid.map((row) => row.userId) } },
		{ userId: 1 }
	).lean<{ userId: unknown }[]>();
	const there = new Set(profiles.map((profile) => String(profile.userId)));
	const rows = unpaid.filter((row) => there.has(String(row.userId)));
	const report: CreditsLaunchReport = {
		already: await WelcomeBoostModel.countDocuments({
			...running,
			startPaidAt: { $ne: null },
		}),
		due: 0,
		dueCents: 0,
		left: 0,
		paid: 0,
		paidCents: 0,
		players: rows.length,
		waiting: 0,
	};
	for (const [i, row] of rows.entries()) {
		if (report.paid >= limit) {
			report.left = rows.length - i;
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one player at a time is kind to the database
		await launchPlayer(row, { now, report, rules, write });
	}
	return report;
}

async function launchPlayer(
	row: LaunchRow,
	run: {
		now: Date;
		report: CreditsLaunchReport;
		rules: Awaited<ReturnType<typeof welcomeBoostRules>>;
		write: boolean;
	}
): Promise<void> {
	const { now, report, rules, write } = run;
	const stamped = (row.startCents ?? 0) > 0;
	const cents = stamped ? (row.startCents ?? 0) : toCents(rules.startCredits);
	const played = Math.max(
		row.activeSeconds ?? 0,
		await playedSeconds(row.steamId)
	);
	const due = cents > 0 && played >= rules.startMinutes * 60;
	if (due) {
		report.due += 1;
		report.dueCents += cents;
	} else {
		report.waiting += 1;
	}
	if (!write) {
		return;
	}
	const paid = await withTransaction(async (session) => {
		if (!stamped) {
			await WelcomeBoostModel.updateOne(
				{ _id: row._id, startCents: { $not: { $gt: 0 } }, startPaidAt: null },
				{
					$set: {
						activeSeconds: played,
						creditPct: rules.newCreditPercent,
						startCents: cents,
					},
				},
				{ session }
			);
		}
		if (!due) {
			return false;
		}
		const fresh = await WelcomeBoostModel.findOne(
			{ ...START_WAITING, _id: row._id },
			null,
			{ session }
		).lean<StartRow>();
		return (
			fresh !== null &&
			(await payWelcomeStart(fresh, {
				minutes: rules.startMinutes,
				now,
				session,
			})) !== null
		);
	});
	if (paid) {
		report.paid += 1;
		report.paidCents += cents;
	}
}
