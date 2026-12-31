// Scheduled job of player contracts (listed in jobs/pkg-progression.ts).
import { defineJob } from "../../jobs/types";
import { runPlayerContractLifecycle } from "./lifecycle";

/**
 * `player-contracts-lifecycle` (every 5 min): review timeouts (full refund),
 * live jobs past their end, slots of runs past their time limit offered
 * again, finished runs nobody turned in for 30 days paid by themselves, and
 * the final refund once no run of an ended job can be paid.
 */
export const playerContractsLifecycleJob = defineJob({
	name: "player-contracts-lifecycle",
	partFailed:
		"Some workshop contracts could not be closed or paid, so their author or a player may not have their credits yet. It tries again every 5 minutes.",
	async run(ctx) {
		const result = await runPlayerContractLifecycle(ctx.startedAt);
		if (Object.values(result).some((n) => n > 0)) {
			ctx.log("player contracts", { ...result });
		}
		return result;
	},
	schedule: "1-59/5 * * * *",
});
