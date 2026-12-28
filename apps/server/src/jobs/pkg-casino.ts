// Work package: casino — extra scheduled jobs owned by this package (append here).
import { lotteryReport } from "../services/casino/lottery";
import { safeReport, tickSafe } from "../services/casino/safe";
import { drawBingoJob } from "./bingo-draw";
import { playBlackjackJob } from "./blackjack-play";
import { endCrashJob } from "./crash-end";
import { playPokerJob } from "./poker-play";
import { endRhythmJob } from "./rhythm-timeout";
import { spinRouletteJob } from "./roulette-spin";
import { defineJob, type Job } from "./types";
import { settleVoteBetsJob } from "./vote-bets";

/** increment_breakthesafe.php — pot += rand($50, $100) every hour; explodes at $50,000. */
const incrementSafe = defineJob({
	name: "casino-increment-safe",
	async run(ctx) {
		const result = await tickSafe();
		ctx.log("safe ticked", { ...result });
		return result;
	},
	schedule: "0 * * * *",
});

/** safe_report.php — activity post + Discord status of the active safe, once a day like the old site (#801). */
const safeReportJob = defineJob({
	catchUp: true,
	name: "casino-safe-report",
	resume: true,
	async run(ctx) {
		const safe = await safeReport(ctx.slot ?? ctx.startedAt);
		ctx.log("safe report posted", { number: safe.number });
	},
	schedule: "0 0 * * *",
});

/** lottery_report.php — daily lottery status at 00:00 UTC like the old site (skipped on Sundays, draw day). */
const lotteryReportJob = defineJob({
	catchUp: true,
	name: "casino-lottery-report",
	resume: true,
	async run(ctx) {
		const lottery = await lotteryReport(ctx.slot ?? ctx.startedAt);
		ctx.log(lottery ? "lottery report posted" : "skipped (Sunday)");
	},
	schedule: "0 0 * * *",
});

export const casinoJobs: Job[] = [
	incrementSafe,
	safeReportJob,
	lotteryReportJob,
	spinRouletteJob,
	playBlackjackJob,
	playPokerJob,
	drawBingoJob,
	endCrashJob,
	settleVoteBetsJob,
	endRhythmJob,
];
