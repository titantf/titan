// Pure business rules ported from the legacy PHP (inc/functions.php, activity.php, …).
import type { DisconnectCluster, DisconnectRow } from "@hype/contracts/stats";

/** Legacy CalculateLevel (one implementation: services/core/level). */
export { calculateLevel } from "../core/level";

/** Legacy KDR: kills / deaths, or kills / 1 when deaths <= 0; rounded to 2 dp. */
export function kdr(kills: number, deaths: number): number {
	const ratio = deaths <= 0 ? kills : kills / deaths;
	return Math.round(ratio * 100) / 100;
}

/** Counters behind the activity leaderboard (activity.php). */
export interface ActivityCounts {
	commentLiked: number; // likes given on activity comments
	commentLikes: number; // likes received on own activity comments
	comments: number;
	forumCommentLiked: number; // likes given on forum comments
	forumCommentLikes: number; // likes received on own forum comments
	forumComments: number;
	forumThreadReactions: number; // reactions received on own threads
	postLiked: number; // likes given on activity posts
	postLikes: number; // likes received on own activity posts
	posts: number;
	subscribed: number;
	threads: number;
	threadsReacted: number; // reactions given on threads
	threadsSubscribed: number;
}

/** Weights of the legacy activity score (activity.php), unchanged. */
export const ACTIVITY_WEIGHTS: Readonly<Record<keyof ActivityCounts, number>> =
	{
		commentLiked: 1,
		commentLikes: 2.5,
		comments: 1,
		forumCommentLiked: 2,
		forumCommentLikes: 0.1,
		forumComments: 1,
		forumThreadReactions: 0.2,
		postLiked: 2,
		postLikes: 5,
		posts: 10,
		subscribed: 0.2,
		threads: 20,
		threadsReacted: 0.4,
		threadsSubscribed: 2,
	};

export const ACTIVITY_KEYS = Object.keys(
	ACTIVITY_WEIGHTS
) as (keyof ActivityCounts)[];

/** Social activity score (rounded to an integer like number_format(…, 0)). */
export function activityScore(counts: ActivityCounts): number {
	let score = 0;
	for (const key of ACTIVITY_KEYS) {
		score += (counts[key] ?? 0) * ACTIVITY_WEIGHTS[key];
	}
	return Math.round(score);
}

export const emptyActivityCounts = (): ActivityCounts =>
	Object.fromEntries(
		ACTIVITY_KEYS.map((k) => [k, 0])
	) as unknown as ActivityCounts;

const TITAN_PREFIX = /Titan\.TF.*[|-] /u;
const AOT_PREFIX = /Attack on Teufort Official Server.*[|-] /u;
const WINNER_PREFIX = /WINNER\.TF.*[|-] /u;

/**
 * Hostname cleaning of save_server_stat.php: "| AOT" → "/ AOT", strip the
 * network prefixes up to the first "| " or "- ", drop ◄ ► ✦ and trim.
 */
export function cleanHostname(hostname: string): string {
	return hostname
		.replaceAll("| AOT", "/ AOT")
		.replace(TITAN_PREFIX, "")
		.replace(AOT_PREFIX, "")
		.replace(WINNER_PREFIX, "")
		.replaceAll("◄", "")
		.replaceAll("►", "")
		.replaceAll("✦", "")
		.trim();
}

/** Legacy research window: disconnects of the last 24 h, reason "Disconnect by user.", max 1000. */
export const MASS_DISCONNECT_REASON = "Disconnect by user.";
export const MASS_DISCONNECT_WINDOW_SECONDS = 86_400;
export const MASS_DISCONNECT_LIMIT = 1000;
export const MASS_DISCONNECT_GAP_SECONDS = 30;

/**
 * Mass-disconnect clustering (tools/test.php / load_statistics research tab):
 * walking the rows oldest-first, a cluster leader collects every later row on
 * the same server ip + map whose time difference from the previous member is
 * < 30 s. Rows already in a cluster are skipped.
 */
const seconds = (row: DisconnectRow): number =>
	Math.floor(Date.parse(row.at) / 1000);

export function clusterDisconnects(
	rowsOldestFirst: DisconnectRow[]
): DisconnectCluster[] {
	const used = new Set<string>();
	const clusters: DisconnectCluster[] = [];
	for (const leader of rowsOldestFirst) {
		if (used.has(leader.id)) {
			continue;
		}
		used.add(leader.id);
		let previous = seconds(leader);
		const members: (DisconnectRow & { gap: number })[] = [];
		for (const row of rowsOldestFirst) {
			const at = seconds(row);
			if (used.has(row.id) || at < previous) {
				continue;
			}
			const gap = at - previous;
			if (
				gap < MASS_DISCONNECT_GAP_SECONDS &&
				row.ip === leader.ip &&
				row.map === leader.map
			) {
				members.push({ ...row, gap });
				used.add(row.id);
				previous = at;
			}
		}
		if (members.length > 0) {
			clusters.push({ id: leader.id, leader, members });
		}
	}
	return clusters;
}

/** Legacy time windows (seconds). */
export const WINDOWS = {
	"1M": 2_629_746,
	"1w": 604_800,
	"1y": 31_536_000,
	"1y-server": 31_104_000,
	"3M": 7_776_000,
	"6M": 15_552_000,
	"24h": 86_400,
} as const;

/** Zone of every day, hour and weekday bucket of the statistics. */
export const STATS_TIME_ZONE = "UTC";
