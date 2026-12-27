// Scheduled job of sponsored quests (listed in jobs/pkg-progression.ts).
import { defineJob } from "../../jobs/types";
import { runSponsoredLifecycle } from "./lifecycle";

/** `sponsored-quests-lifecycle` (every 5 min): see ./lifecycle.ts. */
export const sponsoredQuestsLifecycleJob = defineJob({
	name: "sponsored-quests-lifecycle",
	partFailed:
		"Some sponsored quests could not be closed, so their sponsor may not have their credits back. It tries again every 5 minutes.",
	async run(ctx) {
		const result = await runSponsoredLifecycle(ctx.startedAt);
		if (Object.values(result).some((n) => n > 0)) {
			ctx.log("sponsored quests", { ...result });
		}
		return result;
	},
	schedule: "3-59/5 * * * *",
});
