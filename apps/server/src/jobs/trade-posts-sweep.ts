// Trade posts: close what should no longer be on the board. Registered in
// ./pkg-market.ts.
import {
	closeEmptyPosts,
	expirePosts,
} from "../services/market/trade-post-sweep";
import { defineJob } from "./types";

/**
 * Every 5 minutes (UTC): posts not bumped for 14 days expire (the poster is
 * notified once), and posts whose every item left the inventory close.
 * Both steps are conditional updates, so a repeated run changes nothing.
 */
export const tradePostsSweepJob = defineJob({
	name: "trade-posts-sweep",
	async run(ctx) {
		const now = new Date();
		const { expired } = await expirePosts(now);
		const { closed } = await closeEmptyPosts(now);
		const result = { expired, itemsGone: closed };
		ctx.log("swept trade posts", result);
		return result;
	},
	schedule: "*/5 * * * *",
});
