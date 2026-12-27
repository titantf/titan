// The network Overcharge Storms (#1973): plans today and tomorrow, and tells
// players 10 minutes before each Storm. Both only do what is still open, so a
// missed or repeated run changes nothing.
import { runStormNotices } from "../services/storms/notices";
import { ensureStormPlan } from "../services/storms/storms";
import { defineJob } from "./types";

export const stormsJob = defineJob({
	name: "overcharge-storms",
	onTheMinute: true,
	async run(ctx) {
		const planned = await ensureStormPlan();
		if (planned > 0) {
			ctx.log("planned Overcharge Storms", { planned });
		}
		const notices = await runStormNotices();
		if (notices.notified > 0) {
			ctx.log("told players about an Overcharge Storm", { ...notices });
		}
		return { planned, ...notices };
	},
	runOnStart: true,
	schedule: "* * * * *",
	timeoutMs: 55_000,
});
