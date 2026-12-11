// Game domain: casino. Scheduled jobs (aggregated by apps/server/src/jobs/pkg-game.ts).
import type { Job } from "../../../jobs/types";
import { defineJob } from "../../../jobs/types";
import { expireCasinoEscrow } from "./lifecycle";

/**
 * Crash fallback: escrow without an event for 2 h is refunded (§13 "casino").
 * The delayed job queue runs it 2 h after an open escrow's last event
 * (apps/server/src/jobs/stream/arm-rules.ts); the hourly schedule is the backstop.
 */
export const casinoExpire = defineJob({
	name: "game-casino-expire",
	run: async (ctx) => {
		const expired = await expireCasinoEscrow();
		ctx.log("expired casino escrow", expired);
	},
	schedule: "8 * * * *",
	timeoutMs: 4 * 60_000,
});

export const casinoGameJobs: Job[] = [casinoExpire];
