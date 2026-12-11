// Data shapes of the guild fun layer: contracts, the weekly board, rivals,
// trophies and levels. The server returns these; the views only draw them.
// Money is integer cents, times are ISO strings, like the rest of the app.

import type { GuildJoinMode, GuildRank } from "@hype/contracts/guilds-limits";
import type {
	BannerPattern,
	ContractReward,
	Medal,
} from "@hype/contracts/guilds-rules";

// The rules and their numbers live in @hype/contracts (guilds-limits for
// names, tags and ranks; guilds-rules for every gameplay number). Re-exported
// here so the views keep one import path.
export {
	GUILD_COLORS,
	GUILD_EMBLEMS,
	GUILD_JOIN_MODES,
	GUILD_RANKS,
	type GuildColor,
	type GuildEmblem,
	type GuildJoinMode,
	type GuildRank,
} from "@hype/contracts/guilds-limits";
export {
	BANNER_PATTERNS,
	BANNER_PATTERNS_EARNED,
	type BannerPattern,
	type ContractReward,
	type Medal,
} from "@hype/contracts/guilds-rules";

/* ------------------------------- the banner -------------------------------- */

export type BannerTrim = "gold" | "none";

/** What a banner needs. `pattern` and `trim` are optional stored fields. */
export interface GuildFlag {
	color: string;
	emblem: string;
	id: string;
	name: string;
	/** Stored once the owner picks one (level 2); else derived from `id`. */
	pattern?: BannerPattern | null;
	tag: string;
	trim?: BannerTrim | null;
}

/* -------------------------------- contracts -------------------------------- */

export interface HqPlayer {
	avatar: string;
	name: string;
	steamId: string;
	userId: string;
}

/** What the game counts for a contract. */
export type ContractMetric =
	| "damage"
	| "dodgeball"
	| "healing"
	| "hours-together"
	| "payload"
	| "rounds-played"
	| "rounds-won";

export interface ContractTerms {
	/** Most one member can add (20% of the goal). */
	cap: number;
	goal: number;
	id: string;
	metric: ContractMetric;
	/** What a member must add to earn the personal rewards (2% of the goal). */
	minimum: number;
	/** Rewards per medal; each medal pays on top of the one before. */
	rewards: Record<Medal, ContractReward>;
	title: string;
	/** "rounds", "damage", "hours". */
	unit: string;
}

export interface GuildContract extends ContractTerms {
	/** Members who added anything. */
	contributors: number;
	endsAt: string;
	/** The viewer's part: `counted` stops at the cap, `raw` does not. */
	mine: { counted: number; raw: number } | null;
	/** The officer who picked it (third weekly contract only). */
	pickedBy: HqPlayer | null;
	pinned: boolean;
	/** Sum of every member's counted part. */
	progress: number;
	/** Members at or over the minimum. */
	qualified: number;
	slot: "season" | "weekly";
	/** Best three contributors, counted amounts. */
	top: { amount: number; player: HqPlayer }[];
}

/** One of the three choices for the week's third contract. */
export interface ContractOption extends ContractTerms {
	/** What the guild did on this metric last week; null if never tracked. */
	lastWeek: number | null;
	risk: "hard" | "safe" | "standard";
}

export interface ContractOffer {
	/** Monday + 24 h: after that the first option is taken. */
	closesAt: string;
	options: ContractOption[];
}

/* ---------------------------------- the HQ --------------------------------- */

/**
 * A member's week. Absent until the guild weekly system sends it; then every
 * member of the HQ carries one.
 */
export interface MemberWeek {
	/** Set while the 24 h wait of a new member runs; their points start then. */
	countsFrom: string | null;
	/** Monday to Sunday (UTC): played that day. */
	daysPlayed: boolean[];
	lastPlayedAt: string | null;
	/** Points earned for this guild this week. */
	points: number;
	/** Weeks in a row with at least one counted point. */
	streakWeeks: number;
}

export interface HqMember {
	joinedAt: string;
	player: HqPlayer;
	rank: GuildRank;
	week?: MemberWeek;
}

/** A member whose week is known. */
export interface WeekMember extends HqMember {
	week: MemberWeek;
}

export interface Standing {
	/** Guilds on this week's board. */
	of: number;
	position: number;
	positionYesterday: number | null;
	/** Sum of the best 15 members' points. */
	score: number;
}

export interface Rival {
	guild: GuildFlag;
	level: number;
	/** What the match was made on: 4-week average score and active members. */
	matchedOn: {
		ourActive: number;
		ourAverage: number;
		theirActive: number;
		theirAverage: number;
	};
	memberCount: number;
	ourScore: number;
	prizeGuildXp: number;
	theirScore: number;
}

export type TrophyKind =
	| "gold-contract"
	| "rival-cup"
	| "season"
	| "week-1"
	| "week-2"
	| "week-3";

export interface Trophy {
	id: string;
	kind: TrophyKind;
	/** "Week 47", "Autumn Season". */
	label: string;
	/** "Hold the Line", "beat [MOCK]", "4th of 41". */
	note: string;
	wonAt: string;
}

export type ActivityEntry = { at: string; id: string } & (
	| {
			amount: number;
			contract: string;
			kind: "added";
			player: HqPlayer;
			unit: string;
	  }
	| { contract: string; kind: "medal"; medal: Medal }
	| { kind: "joined"; player: HqPlayer }
	| { contract: string; kind: "picked" | "pinned"; player: HqPlayer }
	| { kind: "level"; level: number; unlock: string }
	| { ahead: boolean; kind: "rival"; rival: string }
);

export interface HqViewer {
	rank: GuildRank;
	userId: string;
}

export interface HqGuild extends GuildFlag {
	/** When the guild was created (ISO); the "Est." line comes from it. */
	createdAt?: string;
	/** The owner's words about the guild (plain text). */
	description?: string;
	joinMode: GuildJoinMode;
	memberCount: number;
	/** Exactly one per guild; null only while a hand-over is half done. */
	owner?: HqPlayer | null;
	/** Member cap of this guild (guilds-rules: base 25, bought up to 50). */
	seats: number;
	/**
	 * Guild XP, all time. The level comes from it (guilds-rules). Absent until
	 * the guild weekly system sends it.
	 */
	xp?: number;
}

/** The week's clock: Monday 00:00 UTC to the next Monday. */
export interface HqWeekClock {
	endsAt: string;
	number: number;
	startsAt: string;
}

/**
 * What the guild weekly system sends. Each part is absent until it does;
 * `null` is then a real answer (no rival in the first week, not on the
 * board yet, the third contract already picked).
 */
export interface HqWeekly {
	activity: ActivityEntry[];
	/** Two weekly contracts, the picked third (if picked), then the season one. */
	contracts: GuildContract[];
	/** Present until an officer picks the third weekly contract. */
	offer: ContractOffer | null;
	/** Null in a guild's first week: rivals are matched on Monday. */
	rival: Rival | null;
	season: { endsAt: string; name: string };
	/** Null until the guild scores its first point of the week. */
	standing: Standing | null;
	trophies: Trophy[];
	week: HqWeekClock;
}

export interface GuildHq extends Partial<HqWeekly> {
	guild: HqGuild;
	members: HqMember[];
	/** The server clock of this answer. */
	now: string;
	/** Null: a visitor who is not a member (read only). */
	viewer: HqViewer | null;
}

/** An HQ with every weekly part present, as the dev preview's sample has. */
export interface FullGuildHq
	extends Omit<GuildHq, keyof HqWeekly | "guild" | "members">,
		HqWeekly {
	guild: HqGuild & { xp: number };
	members: WeekMember[];
}

export interface HqActions {
	onPick: (optionId: string) => void;
	onPin: (contractId: string, pinned: boolean) => void;
}

/* --------------------------------- the board -------------------------------- */

export type BoardPeriod = "all" | "season" | "week";

export interface BoardRow {
	/** Members whose points count (at most 15). */
	counted: number;
	/** When the guild was created (ISO); the "Est." line comes from it. */
	createdAt?: string;
	guild: GuildFlag;
	joinMode: GuildJoinMode;
	level: number;
	memberCount: number;
	position: number;
	positionYesterday: number | null;
	score: number;
	/** Member cap of this guild. */
	seats: number;
}

export interface GuildsBoard {
	/** The viewer's guild, wherever it stands; null without a guild. */
	mine: BoardRow | null;
	rows: BoardRow[];
}

/* ------------------------------- week results ------------------------------- */

export interface RewardLine {
	battlepassXp: number;
	credits: number;
	/** False: the viewer was under the minimum, nothing is paid for this line. */
	earned: boolean;
	id: string;
	medal: Medal | null;
	/** The viewer's counted part and the minimum, for the "missed" drawing. */
	mine: number;
	minimum: number;
	title: string;
	unit: string;
}

export interface WeekResults {
	claimed: boolean;
	guild: HqGuild;
	guildXp: {
		gained: number;
		xpAfter: number;
		xpBefore: number;
	};
	mvp: { isViewer: boolean; player: HqPlayer; points: number };
	placement: { lastWeek: number | null; of: number; position: number };
	rewards: RewardLine[];
	rival: {
		guild: GuildFlag;
		ourScore: number;
		theirScore: number;
	} | null;
	score: number;
	trophies: Trophy[];
	week: { endsAt: string; number: number };
	you: { counted: boolean; placeInGuild: number; points: number };
}
