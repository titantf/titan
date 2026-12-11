// Work package: coinflip
// Legacy: draw_jackpot.php (cron). Draws the running Super Jackpot once its
// draw time (next half hour + 60 s after the 2nd player joined) has passed and
// it has at least 2 players; also makes sure a running round always exists
// and refunds a lone participant after 24 h.
// Idempotent: each round is closed with a conditional update inside a
// transaction, so a second run finds nothing due.
// The delayed job queue runs it at the round's drawAt, or at the lone
// deposit + 24 h (jobs/stream/arm-rules.ts); the hourly schedule is the backstop.
import { drawDueRounds, refundStaleRounds } from "../services/coinflip/jackpot";
import { defineJob } from "./types";

export const job = defineJob({
	name: "draw-jackpot",
	async run(ctx) {
		const results = await drawDueRounds(new Date());
		for (const r of results) {
			ctx.log("jackpot drawn", {
				chance: r.chance,
				round: r.round,
				sum: r.sum,
				winnerId: r.winnerId,
			});
		}
		// A lone participant waiting longer than JACKPOT_LONE_REFUND_MS gets
		// their items back (new; legacy kept them locked until a 2nd player).
		const refunded = await refundStaleRounds(new Date());
		if (refunded > 0) {
			ctx.log("lone jackpot participants refunded", { refunded });
		}
		return { drawn: results.length, refunded };
	},
	schedule: "4 * * * *", // hourly backstop
});
