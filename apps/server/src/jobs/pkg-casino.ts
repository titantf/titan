// Work package: casino — extra scheduled jobs owned by this package (append here).
import { lotteryReport } from "../services/casino/lottery";
import { safeReport, tickSafe } from "../services/casino/safe";
import type { Job } from "./types";
import { defineJob } from "./types";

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

/** safe_report.php — activity post + Discord status of the active safe. */
const safeReportJob = defineJob({
	name: "casino-safe-report",
	async run(ctx) {
		const safe = await safeReport();
		ctx.log("safe report posted", { number: safe.number });
	},
	schedule: "30 */6 * * *",
});

/** lottery_report.php — daily lottery status (skipped on Sundays, draw day). */
const lotteryReportJob = defineJob({
	name: "casino-lottery-report",
	async run(ctx) {
		const lottery = await lotteryReport();
		ctx.log(lottery ? "lottery report posted" : "skipped (Sunday)");
	},
	schedule: "0 12 * * *",
});

export const casinoJobs: Job[] = [
	incrementSafe,
	safeReportJob,
	lotteryReportJob,
];
