// Staff console home (#1333): GET /api/admin/overview/series?range= (server:
// apps/server/src/routes/admin/overview.ts). The per-viewer follow up counts
// stay on GET /api/admin/overview (./admin.ts AdminOverview); the waiting
// queues on GET /api/admin/queues (./staff-queues.ts).
import type { AdminRank } from "./admin-xp";

/** The home's range switch (stored in the URL as `?range=`). */
export const ADMIN_OVERVIEW_RANGES = ["7d", "30d", "90d"] as const;
export type AdminOverviewRange = (typeof ADMIN_OVERVIEW_RANGES)[number];
export const DEFAULT_ADMIN_OVERVIEW_RANGE: AdminOverviewRange = "30d";

export const ADMIN_OVERVIEW_RANGE_DAYS: Record<AdminOverviewRange, number> = {
	"30d": 30,
	"7d": 7,
	"90d": 90,
};

/**
 * A counter for the range and the same length of time before it. `previous`
 * is null when there is nothing to compare with.
 */
export interface OverviewKpi {
	previous: number | null;
	value: number;
}

/** One day of the network (in the `timezone` asked for, else UTC): busiest moment, player hours, new players. */
export interface OverviewPlayersDay {
	/** "2026-12-22" */
	day: string;
	/** Hours played by people (bots left out). */
	hours: number;
	newPlayers: number;
	/** Most people online at once across all servers. */
	peakPlayers: number;
}

/** Staff actions of one day, by kind. */
export interface OverviewActionsDay {
	/** Ban appeals decided. */
	appeal: number;
	ban: number;
	day: string;
	kick: number;
	/** Mutes and gags. */
	mute: number;
	/** Staff replies on support tickets. */
	ticket: number;
}

export const OVERVIEW_SERVER_HEALTH = ["ok", "slow", "down"] as const;
export type OverviewServerHealth = (typeof OVERVIEW_SERVER_HEALTH)[number];

export interface OverviewServer {
	/** Flag code (the flag, else the country). */
	flag: string;
	health: OverviewServerHealth;
	/** Server id for /servers/:id. */
	id: string;
	/** Map display name; "" while down. */
	map: string;
	maxPlayers: number;
	name: string;
	/** People on it (bots left out). */
	players: number;
}

/** A staff member's Team levels gain over the last 7 days. */
export interface OverviewTeamMember {
	avatar: string | null;
	level: number;
	name: string;
	/** The rank of `level` (names: ADMIN_RANK_NAMES in ./admin-xp.ts). */
	rank: AdminRank;
	steamId: string | null;
	userId: string;
	xpGained: number;
}

export interface AdminOverviewSeries {
	actionsDaily: OverviewActionsDay[];
	/** When the range numbers were worked out (they are kept a few minutes). */
	generatedAt: string;
	hoursPlayed: OverviewKpi;
	/** Queues the staff queue counts do not split out. */
	needs: {
		/** Ban appeal tickets that need a reply. */
		banAppeals: number;
		/** Player and content report tickets that need a reply. */
		reports: number;
	};
	newPlayers: OverviewKpi;
	/** People online now; `previous`: the average of the same hour one range ago. */
	onlineNow: OverviewKpi;
	playersDaily: OverviewPlayersDay[];
	range: AdminOverviewRange;
	/** Every listed server, most players first. */
	servers: OverviewServer[];
	staffActions: OverviewKpi;
	/** Most Team levels XP gained in the last 7 days, current staff, top 5. */
	teamWeek: OverviewTeamMember[];
}
