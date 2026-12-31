// Work package: game (foundation of the game API v1) — scheduled jobs.
// Aggregates every game domain's `services/game/<domain>/jobs.ts` (pre-wired).
import { casinoGameJobs } from "../services/game/casino/jobs";
import { challengesContractsGameJobs } from "../services/game/challenges-contracts/jobs";
import { compactEvents } from "../services/game/core/audit";
import { bumpBirthdayFlips } from "../services/game/core/birthday-revs";
import { replayHeldEvents } from "../services/game/core/budget-replay";
import { clearOldSpendLimitOnce } from "../services/game/core/old-spend-limit";
import { bumpPlusEnds } from "../services/game/core/plus-end-revs";
import { sweepPresence } from "../services/game/core/presence";
import { refreshListedPresence } from "../services/game/core/presence-live";
import { economyGameJobs } from "../services/game/economy/jobs";
import { itemsGameJobs } from "../services/game/items/jobs";
import { mapsGameJobs } from "../services/game/maps/jobs";
import { presentationGamemodesGameJobs } from "../services/game/presentation-gamemodes/jobs";
import { questsLawGameJobs } from "../services/game/quests-law/jobs";
import { serverAdminGameJobs } from "../services/game/server-admin/jobs";
import { storeGameJobs } from "../services/game/store/jobs";
import { defineJob, type Job } from "./types";

/**
 * Refresh the sessions of players the live server state lists, then
 * provisionally close sessions silent (no batch, no live listing) for 10 min (§5.4).
 * Stays a sweep (no delayed job): every heartbeat refreshes every open
 * session, so re-arming a delayed run per beat would cost one queue write per
 * player per minute. Every 2 min: a session closes 10 to 12 min after its
 * last sign of life (endedAt is its lastSeenAt either way).
 */
const presenceSweep = defineJob({
	name: "game-presence-sweep",
	run: async (ctx) => {
		const now = new Date();
		const refreshed = await refreshListedPresence(now);
		const closed = await sweepPresence(now, ctx.signal);
		ctx.log("closed stale game sessions", { closed, refreshed });
	},
	schedule: "*/2 * * * *",
	timeoutMs: 2 * 60_000,
});

/** Drop payloads of non-value game events after 24 h (§5.5, §9.7). */
const eventCompact = defineJob({
	name: "game-event-compact",
	run: async (ctx) => {
		const compacted = await compactEvents();
		ctx.log("compacted game events", { compacted });
	},
	schedule: "7 * * * *",
	timeoutMs: 20 * 60_000,
});

/** Players in game whose birthday started or ended: refetch `profile` (chat tag). */
const birthdayRevs = defineJob({
	name: "game-birthday-revs",
	run: async (ctx) => {
		const bumped = await bumpBirthdayFlips(new Date());
		ctx.log("bumped profile revs of birthday flips", { bumped });
	},
	schedule: "*/15 * * * *",
	timeoutMs: 5 * 60_000,
});

/** Players in game whose Titan+ ended: refetch the look of the pet, the skins, the respawn effect and the Titan+ status. */
const plusEndRevs = defineJob({
	name: "game-plus-end-revs",
	run: async (ctx) => {
		const bumped = await bumpPlusEnds(new Date());
		ctx.log("bumped revs of ended Titan+", { bumped });
	},
	schedule: "*/5 * * * *",
	timeoutMs: 4 * 60_000,
});

/**
 * Apply value-flow events held over their server's budget once it has room
 * (#1134, budget-hold.ts). Every 5 min: an hourly budget frees up at the top
 * of the hour, so a held event lands within minutes of that.
 */
const budgetReplay = defineJob({
	name: "game-budget-replay",
	run: async (ctx) => {
		const outcomes = await replayHeldEvents(new Date(), {
			log: (message, error) => ctx.log(message, { error: String(error) }),
			signal: ctx.signal,
		});
		ctx.log("replayed held game events", outcomes);
	},
	schedule: "*/5 * * * *",
	timeoutMs: 4 * 60_000,
});

/**
 * Servers that still stored the old spending limit follow the default (#1902):
 * a one-time step at the first deploy (core/old-spend-limit.ts), a single
 * marker read after that.
 */
const oldSpendLimit = defineJob({
	name: "game-old-spend-limit",
	async run(ctx) {
		const servers = await clearOldSpendLimitOnce(new Date());
		if (servers) {
			ctx.log("old spending limits removed", { servers });
		}
		return servers;
	},
	runOnStart: true,
	schedule: "37 * * * *",
});

export const gameJobs: Job[] = [
	presenceSweep,
	eventCompact,
	birthdayRevs,
	plusEndRevs,
	budgetReplay,
	oldSpendLimit,
	...economyGameJobs,
	...itemsGameJobs,
	...storeGameJobs,
	...questsLawGameJobs,
	...challengesContractsGameJobs,
	...casinoGameJobs,
	...serverAdminGameJobs,
	...mapsGameJobs,
	...presentationGamemodesGameJobs,
];
