// Black vs White (#380): adds the XP players earned to the rope, ends the
// event and gives the winning side its contract. Every step only does what is
// still open, so a missed or repeated run changes nothing.
import { runTugOfWar } from "../services/tug-of-war/run";
import { defineJob } from "./types";

export const tugOfWarJob = defineJob({
	name: "tug-of-war",
	onTheMinute: true,
	async run(ctx) {
		const result = await runTugOfWar(new Date(), ctx.signal);
		if (result.ended || result.rewarded > 0) {
			ctx.log("Black vs White moved on", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "* * * * *",
	timeoutMs: 55_000,
});
