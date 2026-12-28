// Work package: casino
// Legacy: draw_lottery.php — draws every open lottery whose drawAt (next Sunday
// 00:00 UTC after creation) has passed, hands the pooled items to the winning
// ticket (provably fair), rolls items over when nobody played, starts the next
// lottery and resets everyone's lucky coins. Idempotent: status CAS + drawAt
// guard, and the lucky-coin reset is tracked per lottery (marked done only
// when every profile was reset).
import { drawDueLotteries } from "../services/casino/lottery";
import { defineJob } from "./types";

export const job = defineJob({
	name: "draw-lottery",
	onTheMinute: true,
	partFailed:
		"After the weekly lottery draw, some players still have their old Lucky Coins, or a game with Lucky Coins in it could not be ended. The wallets are tried again every hour.",
	async run(ctx) {
		const result = await drawDueLotteries();
		ctx.log("lottery draw finished", {
			drawn: result.drawn.length,
			resetFailures: result.resetFailures,
			resetProfiles: result.resetProfiles,
		});
		return { ...result, failed: result.resetFailures };
	},
	// A draw that fell in an outage or a release runs at the start, not up to an
	// hour later.
	runOnStart: true,
	// Hourly: draws only happen once `drawAt` (Sunday 00:00 UTC) has passed, so
	// this still draws weekly, but an interrupted lucky-coin reset is retried
	// within the hour instead of a week later.
	schedule: "0 * * * *",
	timeoutMs: 30 * 60_000,
});
