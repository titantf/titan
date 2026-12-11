/**
 * Achievements: lasting feats, each one a coin that is struck again in a
 * better metal as the player goes further. The four metals are the season
 * level metals without Tin: Bronze, Silver, Gold and Australium.
 *
 * Every achievement reads a number the profile API already returns
 * (`/api/social/profiles/:steamId`), so nothing here needs a new endpoint.
 * A coin follows its live number: until the server stores struck coins, a
 * number that drops (a deleted post) can take a coin back.
 */
import type { ProfileView } from "@/components/social/types";

export type CoinMetal = "bronze" | "silver" | "gold" | "australium";

export const COIN_METALS: { id: CoinMetal; name: string }[] = [
	{ id: "bronze", name: "Bronze" },
	{ id: "silver", name: "Silver" },
	{ id: "gold", name: "Gold" },
	{ id: "australium", name: "Australium" },
];

export type AchievementGroupId = "field" | "community" | "fortune";

export const ACHIEVEMENT_GROUPS: {
	blurb: string;
	id: AchievementGroupId;
	name: string;
}[] = [
	{
		blurb: "Kills, robots, rounds, quests and the hours you put in.",
		id: "field",
		name: "In the field",
	},
	{
		blurb: "Posts, threads, comments and the likes going both ways.",
		id: "community",
		name: "Community",
	},
	{
		blurb: "Coinflips, jackpots, safes and lotteries that went your way.",
		id: "fortune",
		name: "Fortune",
	},
];

/** The picture struck into the coin (`coin.tsx` maps these to icons). */
export type CoinEmblem =
	| "crosshair"
	| "robot"
	| "wrench"
	| "trophy"
	| "scroll"
	| "timer"
	| "ladder"
	| "megaphone"
	| "threads"
	| "comment"
	| "heart"
	| "thumb"
	| "coins"
	| "crown"
	| "vault"
	| "ticket";

/** The parts of a profile the achievements read. */
export type AchievementNumbers = Pick<
	ProfileView,
	"activity" | "casino" | "stats"
>;

export interface Achievement {
	emblem: CoinEmblem;
	/** The four goals, Bronze to Australium, in the achievement's own unit. */
	goals: readonly [number, number, number, number];
	group: AchievementGroupId;
	id: string;
	name: string;
	/** The task when the goal is 1, where {n} would read badly. */
	once?: string;
	read: (numbers: AchievementNumbers) => number;
	/** What to do, with {n} for the goal: "Get {n} kills". */
	task: string;
	/** The unit after a number: "kills". */
	unit: string;
}

export const ACHIEVEMENTS: readonly Achievement[] = [
	// ---------- In the field ----------
	{
		emblem: "crosshair",
		goals: [100, 1000, 10_000, 100_000],
		group: "field",
		id: "body-count",
		name: "Body Count",
		read: (p) => p.stats.kills,
		task: "Get {n} kills",
		unit: "kills",
	},
	{
		emblem: "robot",
		goals: [100, 1000, 10_000, 50_000],
		group: "field",
		id: "scrap-dealer",
		name: "Scrap Dealer",
		read: (p) => p.stats.robotKills,
		task: "Destroy {n} robots",
		unit: "robots",
	},
	{
		emblem: "wrench",
		goals: [50, 500, 5000, 25_000],
		group: "field",
		id: "spare-parts",
		name: "Spare Parts",
		read: (p) => p.stats.robotAssists,
		task: "Assist in destroying {n} robots",
		unit: "assists",
	},
	{
		emblem: "trophy",
		goals: [10, 100, 1000, 5000],
		group: "field",
		id: "last-team-standing",
		name: "Last Team Standing",
		read: (p) => p.stats.roundsWon,
		task: "Win {n} rounds",
		unit: "rounds",
	},
	{
		emblem: "scroll",
		goals: [5, 25, 100, 500],
		group: "field",
		id: "contractor",
		name: "Contractor",
		read: (p) => p.stats.questsCompleted,
		task: "Complete {n} quests",
		unit: "quests",
	},
	{
		emblem: "timer",
		goals: [10, 100, 500, 2000],
		group: "field",
		id: "overtime",
		name: "Overtime",
		read: (p) => p.stats.hoursPlayed ?? 0,
		task: "Play for {n} hours",
		unit: "hours",
	},
	{
		emblem: "ladder",
		goals: [10, 25, 50, 100],
		group: "field",
		id: "climbing-the-ladder",
		name: "Climbing the Ladder",
		read: (p) => p.stats.level,
		task: "Reach level {n}",
		unit: "level",
	},

	// ---------- Community ----------
	{
		emblem: "megaphone",
		goals: [1, 25, 100, 500],
		group: "community",
		id: "town-crier",
		name: "Town Crier",
		once: "Write your first post",
		read: (p) => p.activity.posts,
		task: "Write {n} posts",
		unit: "posts",
	},
	{
		emblem: "threads",
		goals: [1, 10, 50, 200],
		group: "community",
		id: "thread-starter",
		name: "Thread Starter",
		once: "Start your first forum thread",
		read: (p) => p.activity.threads,
		task: "Start {n} forum threads",
		unit: "threads",
	},
	{
		emblem: "comment",
		goals: [10, 100, 500, 2500],
		group: "community",
		id: "chatterbox",
		name: "Chatterbox",
		read: (p) => p.activity.comments + p.activity.forumComments,
		task: "Leave {n} comments",
		unit: "comments",
	},
	{
		emblem: "heart",
		goals: [10, 100, 1000, 5000],
		group: "community",
		id: "crowd-favourite",
		name: "Crowd Favourite",
		read: (p) =>
			p.activity.postLikes +
			p.activity.commentLikes +
			p.activity.forumCommentLikes +
			p.activity.forumThreadReactions,
		task: "Get {n} likes on what you write",
		unit: "likes",
	},
	{
		emblem: "thumb",
		goals: [10, 100, 1000, 5000],
		group: "community",
		id: "good-company",
		name: "Good Company",
		read: (p) =>
			p.activity.postLiked +
			p.activity.commentLiked +
			p.activity.forumCommentLiked +
			p.activity.threadsReacted,
		task: "Like {n} posts and comments",
		unit: "likes given",
	},

	// ---------- Fortune ----------
	{
		emblem: "coins",
		goals: [1, 25, 100, 500],
		group: "fortune",
		id: "heads-up",
		name: "Heads Up",
		once: "Win your first coinflip",
		read: (p) => p.casino.coinflipWins,
		task: "Win {n} coinflips",
		unit: "coinflips",
	},
	{
		emblem: "crown",
		goals: [1, 5, 25, 100],
		group: "fortune",
		id: "the-whole-pot",
		name: "The Whole Pot",
		once: "Win your first jackpot",
		read: (p) => p.casino.jackpotWins,
		task: "Win {n} jackpots",
		unit: "jackpots",
	},
	{
		emblem: "vault",
		goals: [1, 25, 100, 500],
		group: "fortune",
		id: "safecracker",
		name: "Safecracker",
		once: "Open your first safe",
		read: (p) => p.casino.safesOpened,
		task: "Open {n} safes",
		unit: "safes",
	},
	{
		emblem: "ticket",
		goals: [1, 3, 10, 25],
		group: "fortune",
		id: "winning-ticket",
		name: "Winning Ticket",
		once: "Win your first lottery",
		read: (p) => p.casino.lotteriesWon,
		task: "Win {n} lotteries",
		unit: "lotteries",
	},
];

/** Every coin there is: each achievement in each metal. */
export const COIN_TOTAL = ACHIEVEMENTS.length * COIN_METALS.length;

export interface AchievementState {
	achievement: Achievement;
	/** The next goal, or null once Australium is struck. */
	next: number | null;
	/** -1 unstruck, then 0 Bronze to 3 Australium. */
	tier: number;
	value: number;
}

const whole = (value: number): number =>
	Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;

/** Where one achievement stands for a number. */
export function achievementState(
	achievement: Achievement,
	rawValue: number
): AchievementState {
	const value = whole(rawValue);
	let tier = -1;
	for (const [index, goal] of achievement.goals.entries()) {
		if (value >= goal) {
			tier = index;
		}
	}
	return {
		achievement,
		next: achievement.goals[tier + 1] ?? null,
		tier,
		value,
	};
}

/** Where every achievement stands for a profile. */
export function achievementStates(
	numbers: AchievementNumbers
): AchievementState[] {
	return ACHIEVEMENTS.map((a) => achievementState(a, a.read(numbers)));
}

/** Coins struck in all: an achievement at Silver counts two. */
export const coinCount = (states: AchievementState[]): number =>
	states.reduce((sum, s) => sum + s.tier + 1, 0);

const integer = new Intl.NumberFormat("en-US");

/** "Get 1,000 kills", or the `once` line when the goal is 1. */
export function taskText(achievement: Achievement, goal: number): string {
	if (goal === 1 && achievement.once) {
		return achievement.once;
	}
	return achievement.task.replace("{n}", integer.format(goal));
}

/** A goal in a few characters, for the ladder: 100k, 2.5k, 750. */
export function shortGoal(value: number): string {
	if (value >= 1_000_000) {
		return `${Number((value / 1_000_000).toFixed(1))}M`;
	}
	if (value >= 1000) {
		return `${Number((value / 1000).toFixed(1))}k`;
	}
	return String(value);
}

/** The best coins to show first: highest metal, then the catalogue's order. */
export function bestCoins(
	states: AchievementState[],
	count: number
): AchievementState[] {
	return states
		.filter((s) => s.tier >= 0)
		.sort((a, b) => b.tier - a.tier)
		.slice(0, count);
}
