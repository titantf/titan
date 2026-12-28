// The numbers of picked weekly guild contracts (/api/guilds/:tag/contracts):
// officers and the owner pick the week's guild contracts from the staff
// contract pool (the contracts players take on /contracts) and may pin one.
// Members' runs of a picked contract fill the guild's bar for that week. The
// bar maths (cap, minimum, medals) are the shared ones in ./guilds-rules.
// Zod-free like ./guilds-rules: client components read it.
import { goalSize } from "./guilds-rules";

/** Contracts a guild may pick in one week (picks are final for the week). */
export const GUILD_WEEK_PICKS_MAX = 3;
/** What one run adds to the bar once it is done; a part-done run adds its share. */
export const GUILD_RUN_POINTS = 100;
/**
 * How often one player may take the same picked contract in one guild week
 * (#4303), also after a change of guild: the runs a member of the largest
 * guild needs to reach the cap (20% of 1,500 points). A run that was given up
 * or ran out of time is not counted.
 */
export const GUILD_CONTRACT_TAKES_MAX = 3;
/** Why a picked contract cannot be taken again this week. */
export const GUILD_TAKES_FULL = `You have taken this guild contract ${GUILD_CONTRACT_TAKES_MAX} times this week. The count starts again on Monday at 00:00 UTC.`;
/** Best contributors listed on a contract and in last week's results. */
export const GUILD_TOP_CONTRIBUTORS = 3;

/**
 * The bar of a picked contract: one finished run per member it is sized
 * for (the member count at the week's first pick, kept in 5 to 15).
 */
export const pickedGoal = (members: number): number =>
	GUILD_RUN_POINTS * goalSize(members);

/**
 * What finishing one of a run's tasks adds: the tasks share the run's points
 * equally (the same share `runPoints` counts), rounded down.
 */
export const taskPoints = (tasks: number): number =>
	Math.floor(GUILD_RUN_POINTS / Math.max(1, tasks));

/** Points of one run: the full amount once done, else the share done, rounded down. */
export const runPoints = (fraction: number, done: boolean): number =>
	done
		? GUILD_RUN_POINTS
		: Math.floor(Math.max(0, Math.min(1, fraction)) * GUILD_RUN_POINTS);
