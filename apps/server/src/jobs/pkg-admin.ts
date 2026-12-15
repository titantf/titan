// Work package: admin — extra scheduled jobs owned by this package (append here).
//
// Staff role expiry is handled by the core `core-expire-role-grants` job:
// staff roles live in RoleGrant (see services/admin/staff.ts), so there is a
// single expiry job.
import { sweepBanReviews } from "../services/admin/ban-review-sweep";
import { defineJob, type Job } from "./types";

/**
 * Staff votes on bans: end cases whose ban ran out, remind voters who have
 * not voted after 48 hours, and tell root about votes overdue after 7 days
 * (services/admin/ban-review-sweep.ts). A stalled vote never lifts a ban.
 */
export const banReviewSweep = defineJob({
	name: "admin-ban-review-sweep",
	async run(ctx) {
		const result = await sweepBanReviews();
		ctx.log("swept open ban reviews", { ...result });
		return result;
	},
	schedule: "23 * * * *", // hourly
});

export const adminJobs: Job[] = [banReviewSweep];
