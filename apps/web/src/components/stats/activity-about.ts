/**
 * What the Activity board counts, in words. The points are ACTIVITY_WEIGHTS of
 * the API (services/stats/formulas.ts). `where` is " in Southeast Asia" on a
 * region or country board.
 */
export const activityAbout = (where = ""): string =>
	`The 25 players${where} with the most posts and threads, in order of score. A thread gives 20 points, a post 10 and a comment 1. A like you get gives 5 on a post, 2.5 on a comment and 0.1 in a thread. A like you give gives 2, or 1 on a comment to a post. A subscription gives 2 for a thread and 0.2 for a post. A reaction on a thread gives 0.4 when you give it and 0.2 when you get it.`;
