// Giving the titles out.
//
// `awardDay(D)` looks at the UTC day before D and gives each daily title to
// the player who topped it; they hold it for the whole of D. `awardWeek(M)`
// does the same for the region owner titles: the week before Monday M is
// ranked, the winners hold their region for the week that starts on M.
//
// Both are idempotent: a (day, title) row is written once (unique index) and
// never changed by a later run, also when the title rests because nobody
// reached the minimum. A missed period is backfilled by calling them with its
// key; the winner is only notified while the period is still running.
import {
	PLAYER_REGIONS,
	type PlayerRegion,
} from "@hype/contracts/player-regions";
import {
	DAILY_TITLE_IDS,
	type DailyTitleId,
	REGION_OWNER_XP_BOOST_PCT,
	regionOwnerId,
	titleDef,
	titleValueText,
} from "@hype/contracts/titles-catalog";
import { DailyTitleModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import { logEvent } from "../../lib/request-log";
import { notify } from "../core/notifications";
import { shareTitle } from "../social/moment-events";

import { runBoardTitleSync } from "./board-items";
import { refreshGameTitles } from "./game-tag";
import { clearTitleHolders } from "./holders";
import {
	addDays,
	dayPeriod,
	type Period,
	utcDayKey,
	weekPeriod,
	weekStartKey,
} from "./periods";
import { clearTitleRaces } from "./race";
import { dailyScores, dayBefore, regionScores } from "./scores";

/** Days before today the scheduled run also checks (a missed run catches up). */
export const BACKFILL_DAYS = 3;

export interface AwardSummary {
	awarded: { titleId: string; userId: string; value: number }[];
	/** The first UTC day of the period the titles are held. */
	day: string;
	/** Titles nobody reached the minimum for: they rest for the period. */
	resting: string[];
	/** Titles that already had a row for the period: left as they were. */
	skipped: string[];
}

interface Winner {
	steamId: string;
	userId: string;
	value: number;
}

function winnerMessage(titleId: string, value: number, boostPct: number) {
	const def = titleDef(titleId);
	const name = def?.name ?? titleId;
	const won = titleValueText(titleId, value);
	return def?.period === "week"
		? `You hold ${name} this week. You ${won} last week. You earn ${boostPct}% more XP in game while you hold it.`
		: `You hold ${name} today. You ${won} yesterday.`;
}

/**
 * Write the row of one title for one period, once. Returns false when it was
 * already there (this run changes nothing). The winner's notification is
 * written in the same transaction, so there is exactly one per row.
 */
async function store(
	titleId: string,
	period: Period,
	kind: "day" | "week",
	winner: Winner | null,
	boostPct: number,
	now: Date
): Promise<boolean> {
	const key = { day: period.key, titleId };
	try {
		return await withTransaction(async (session) => {
			const result = await DailyTitleModel.updateOne(
				key,
				{
					$setOnInsert: {
						...key,
						awardedAt: now,
						boostPct: winner ? boostPct : 0,
						endsAt: period.end,
						period: kind,
						startsAt: period.start,
						...(winner
							? {
									steamId: winner.steamId,
									userId: winner.userId,
									value: winner.value,
								}
							: {}),
					},
				},
				{ session, upsert: true }
			);
			if (result.upsertedCount !== 1) {
				return false;
			}
			// A backfilled period that is already over tells nobody "you hold it".
			if (winner && now.getTime() < period.end.getTime()) {
				await notify(
					{
						category: "activity",
						href: "/titles",
						message: winnerMessage(titleId, winner.value, boostPct),
						payload: { day: period.key, titleId },
						recipientId: winner.userId,
						title: kind === "week" ? "Region owner" : "Title of the day",
						type: "title.awarded",
					},
					session
				);
				await shareTitle(winner.userId, titleId, winner.value, {
					now,
					session,
				});
			}
			return true;
		});
	} catch (error) {
		// Another replica wrote the row first.
		if (isDuplicateKeyError(error)) {
			return false;
		}
		throw error;
	}
}

const newSummary = (day: string): AwardSummary => ({
	awarded: [],
	day,
	resting: [],
	skipped: [],
});

async function record(
	summary: AwardSummary,
	titleId: string,
	period: Period,
	kind: "day" | "week",
	winner: Winner | null,
	now: Date
): Promise<void> {
	const boostPct = kind === "week" ? REGION_OWNER_XP_BOOST_PCT : 0;
	const written = await store(titleId, period, kind, winner, boostPct, now);
	if (!written) {
		summary.skipped.push(titleId);
	} else if (winner) {
		summary.awarded.push({
			titleId,
			userId: winner.userId,
			value: winner.value,
		});
	} else {
		summary.resting.push(titleId);
	}
}

const existing = async (day: string): Promise<Set<string>> =>
	new Set(
		(
			await DailyTitleModel.find({ day })
				.select({ titleId: 1 })
				.lean<{ titleId: string }[]>()
		).map((row) => row.titleId)
	);

/**
 * After a run that wrote something for a running period: the chat tags of
 * connected players follow (the new holders, and the ones whose title just
 * moved on). Nothing to do for a run that changed nothing or for a backfill.
 */
async function refreshTags(
	summary: AwardSummary,
	period: Period,
	kind: "day" | "week",
	previousKey: string,
	now: Date
): Promise<void> {
	const wrote = summary.awarded.length + summary.resting.length > 0;
	if (!wrote || now.getTime() >= period.end.getTime()) {
		return;
	}
	const rows = await DailyTitleModel.find({
		day: { $in: [period.key, previousKey] },
		period: kind,
	})
		.select({ steamId: 1 })
		.lean<{ steamId?: string | null }[]>();
	await refreshGameTitles(
		rows.map((row) => row.steamId),
		now
	);
}

function assertStarted(period: Period, now: Date): void {
	if (period.start.getTime() > now.getTime()) {
		throw new RangeError(`${period.key} has not started yet`);
	}
}

/**
 * Give out the daily titles held on UTC day `day` (from the day before it). A
 * title that fails does not hold up the others; the call fails at the end.
 */
export async function awardDay(
	day: string,
	now: Date = new Date()
): Promise<AwardSummary> {
	const period = dayPeriod(day);
	assertStarted(period, now);
	const summary = newSummary(day);
	const failures = new Failures();
	const done = await existing(day);
	const awardOne = async (titleId: DailyTitleId) => {
		const scores = await dailyScores(titleId, dayBefore(day), now);
		// Ranked best first: the first one that reaches the minimum wins.
		const winner = scores.find((row) => row.qualified) ?? null;
		await record(summary, titleId, period, "day", winner, now);
	};
	for (const titleId of DAILY_TITLE_IDS) {
		if (done.has(titleId)) {
			summary.skipped.push(titleId);
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: nine small aggregations, one at a time on purpose
		await failures.run({ action: "titles.award_failed", day, titleId }, () =>
			awardOne(titleId)
		);
	}
	clearTitleHolders();
	clearTitleRaces();
	await refreshTags(summary, period, "day", dayBefore(day), now);
	failures.throwIfAny(`titles of ${day} could not be given out`);
	return summary;
}

/**
 * Give out the region owner titles held in the week that starts on `monday`
 * (from the week before it). One holder per region; a region where nobody
 * played five hours rests. A region that fails does not hold up the others.
 */
export async function awardWeek(
	monday: string,
	now: Date = new Date()
): Promise<AwardSummary> {
	const period = weekPeriod(monday);
	assertStarted(period, now);
	const summary = newSummary(monday);
	const failures = new Failures();
	const done = await existing(monday);
	const todo: PlayerRegion[] = PLAYER_REGIONS.map((r) => r.id).filter(
		(region) => !done.has(regionOwnerId(region))
	);
	summary.skipped.push(
		...PLAYER_REGIONS.map((r) => regionOwnerId(r.id)).filter((id) =>
			done.has(id)
		)
	);
	if (todo.length > 0) {
		const scores = await regionScores(addDays(monday, -7), now);
		for (const region of todo) {
			const best = (scores.get(region) ?? []).find((row) => row.qualified);
			// The stored number is the XP they really earned that week.
			const winner = best ? { ...best, value: best.gameXp } : null;
			// biome-ignore lint/performance/noAwaitInLoops: a handful of regions, one transaction each
			await failures.run(
				{
					action: "titles.award_failed",
					day: monday,
					titleId: regionOwnerId(region),
				},
				() =>
					record(summary, regionOwnerId(region), period, "week", winner, now)
			);
		}
	}
	clearTitleHolders();
	clearTitleRaces();
	await refreshTags(summary, period, "week", addDays(monday, -7), now);
	failures.throwIfAny(`region titles of ${monday} could not be given out`);
	return summary;
}

/**
 * Move the board title items to the new holders (board-items.ts). Never
 * throws: the titles are given out already, and the 15-minute role title
 * job runs the same sync again.
 */
async function moveTitleItems(now: Date) {
	try {
		return await runBoardTitleSync({ now });
	} catch (error) {
		logEvent("warn", { action: "titles.board_sync_failed" }, error);
		return null;
	}
}

/**
 * The scheduled run: today's daily titles and this week's region owners, and
 * any of the last few days (and last week) a missed run left out. Oldest
 * first, because a week's ranking reads who owned the region the week before.
 * Then the title items move to the new holders. A week or day that fails does
 * not hold up what comes after it; the run still fails at the end.
 */
export async function runTitleAwards(now: Date = new Date()) {
	const today = utcDayKey(now);
	const monday = weekStartKey(now);
	const failures = new Failures();
	const weeks: AwardSummary[] = [];
	for (const week of [addDays(monday, -7), monday]) {
		// biome-ignore lint/performance/noAwaitInLoops: oldest first on purpose
		const summary = await failures.run(
			{ action: "titles.week_failed", day: week },
			() => awardWeek(week, now)
		);
		if (summary) {
			weeks.push(summary);
		}
	}
	const days: AwardSummary[] = [];
	for (let back = BACKFILL_DAYS; back >= 0; back -= 1) {
		const day = addDays(today, -back);
		// biome-ignore lint/performance/noAwaitInLoops: oldest first on purpose
		const summary = await failures.run(
			{ action: "titles.day_failed", day },
			() => awardDay(day, now)
		);
		if (summary) {
			days.push(summary);
		}
	}
	const items = await moveTitleItems(now);
	failures.throwIfAny("days or weeks of titles were not given out in full");
	return { days, items, weeks };
}
