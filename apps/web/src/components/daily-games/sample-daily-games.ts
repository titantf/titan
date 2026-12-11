// Sample data for the Daily Games preview page (/daily-games-preview).
// One made-up player on a fixed clock; nothing here comes from the live site.
import type { PlayRecord } from "./rules/play";
import { viewPlay } from "./rules/play";
import type { RewardPool } from "./rules/rewards";
import { WEEKLY_BONUS, weeklyBonusBase } from "./rules/rewards";
import type { CoinAccount } from "./rules/week";
import {
	cardStamps,
	dayKey,
	MAX_COINS,
	missedDays,
	nextResetAt,
	WEEK_SIZE,
} from "./rules/week";
import type { DailyGamesState, GameId, PlayResult } from "./types";
import { GAME_IDS } from "./types";

/** Monday 30 Nov 2026, 16:48 UTC: 7 h 12 min before the daily reset. */
export const SAMPLE_NOW = Date.UTC(2026, 10, 30, 16, 48);

export const SAMPLE_STATES = [
	"ready",
	"unclaimed",
	"missed",
	"spent",
	"all-played",
	"bonus-due",
	"week-complete",
	"signed-out",
] as const;
export type SampleStateName = (typeof SAMPLE_STATES)[number];

export const SAMPLE_POOL: RewardPool = {
	cosmetics: [
		{
			id: "sample-brass-trail",
			image: "images/items/trail.png",
			name: "Brass Trail",
			quality: "Epic",
			type: "Trail",
		},
		{
			id: "sample-payload-paint",
			image: "images/items/name_paint.png",
			name: "Payload Blue Name Paint",
			quality: "Rare",
			type: "Name Paint",
		},
	],
	expPack: {
		id: "sample-exp-small",
		image: "images/items/exppacks/small.png",
		name: "EXP Pack (Small)",
		quality: "Uncommon",
		type: "EXP Pack",
	},
};

/** Everything the sample server keeps for the sample player. */
export interface SampleWorld {
	account: CoinAccount;
	balances: { gems: number; xp: number };
	/** Plays started so far: picks the next seed. */
	plays: number;
	/** The play on the table: open, or finished and not put away yet. */
	record: PlayRecord | null;
	/** Today's finished plays. */
	results: Partial<Record<GameId, PlayResult>>;
}

const day = (n: number) => `2026-11-${n}`;
const days = (from: number, to: number) =>
	Array.from({ length: to - from + 1 }, (_, i) => day(from + i));
const paid = (outcome: number, gems: number, xp: number): PlayResult => ({
	outcome,
	rewards: [
		{ amount: gems, kind: "gems" },
		{ amount: xp, kind: "xp" },
	],
});

const BASE: Omit<SampleWorld, "account"> = {
	balances: { gems: 1240, xp: 18_400 },
	plays: 0,
	record: null,
	results: {},
};
const TODAY = dayKey(SAMPLE_NOW);
const FOUR_IN_ROW: CoinAccount = {
	coins: 2,
	daysInRow: 4,
	lastClaimDay: TODAY,
	playedDay: null,
	playedGames: [],
	stamps: days(27, 30),
	weeksCompleted: 2,
};

const WORLDS: Record<SampleStateName, SampleWorld | null> = {
	"all-played": {
		...BASE,
		account: {
			...FOUR_IN_ROW,
			coins: 1,
			playedDay: TODAY,
			playedGames: [...GAME_IDS],
		},
		balances: { gems: 1345, xp: 18_700 },
		results: {
			"locker-match": {
				outcome: 4,
				rewards: [
					...paid(4, 33, 120).rewards,
					{ item: SAMPLE_POOL.expPack, kind: "item" },
				],
			},
			"payload-push": paid(3, 24, 60),
			"supply-drop": paid(2, 48, 120),
		},
	},
	"bonus-due": {
		...BASE,
		account: {
			...FOUR_IN_ROW,
			coins: 0,
			daysInRow: 6,
			lastClaimDay: day(29),
			stamps: days(24, 29),
		},
	},
	missed: {
		...BASE,
		account: {
			...FOUR_IN_ROW,
			coins: 0,
			daysInRow: 2,
			lastClaimDay: day(27),
			stamps: [day(24), day(26), day(27)],
		},
	},
	ready: { ...BASE, account: FOUR_IN_ROW },
	"signed-out": null,
	spent: {
		...BASE,
		account: {
			...FOUR_IN_ROW,
			coins: 0,
			playedDay: TODAY,
			playedGames: ["supply-drop"],
		},
		balances: { gems: 1262, xp: 18_450 },
		results: { "supply-drop": paid(1, 22, 50) },
	},
	unclaimed: {
		...BASE,
		account: {
			...FOUR_IN_ROW,
			coins: 1,
			daysInRow: 3,
			lastClaimDay: day(29),
			stamps: days(27, 29),
		},
	},
	"week-complete": {
		...BASE,
		account: {
			...FOUR_IN_ROW,
			coins: 1,
			daysInRow: 7,
			stamps: days(24, 30),
			weeksCompleted: 3,
		},
		balances: { gems: 1390, xp: 18_900 },
	},
};

export const sampleWorld = (name: SampleStateName): SampleWorld | null =>
	WORLDS[name];

/** What `GET /api/arcade/daily` would answer for this world. */
export function worldState(world: SampleWorld, now: number): DailyGamesState {
	const today = dayKey(now);
	const { account } = world;
	const open = world.record ? viewPlay(world.record, SAMPLE_POOL) : null;
	return {
		balances: world.balances,
		claimedToday: account.lastClaimDay === today,
		coins: account.coins,
		daysInRow: account.daysInRow,
		games: GAME_IDS.map((id) => ({
			id,
			playedToday: world.results[id] ?? null,
		})),
		maxCoins: MAX_COINS,
		missedDays: missedDays(account, today),
		nextResetAt: new Date(nextResetAt(now)).toISOString(),
		openPlay: open && !open.done ? open : null,
		week: {
			bonus: weeklyBonusBase(SAMPLE_POOL),
			bonusCosmeticOneIn: WEEKLY_BONUS.cosmeticOneIn,
			completed: account.weeksCompleted,
			size: WEEK_SIZE,
			stamps: cardStamps(account, today),
		},
	};
}

export function sampleState(name: SampleStateName): DailyGamesState | null {
	const world = sampleWorld(name);
	return world ? worldState(world, SAMPLE_NOW) : null;
}
