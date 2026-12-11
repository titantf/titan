// Every number of the guild rules (the guilds plan, decisions 3 to 14) and
// the pure maths built on them. The server is the
// judge and runs these; the web only draws with them. No imports (zod-free,
// see zod-free.test.ts): client components read this file without pulling a
// schema library into their bundle. Name, tag and rank rules stay in
// ./guilds-limits.

/* ------------------------------ 3. capacity ------------------------------- */

/** Seats every guild has (owner included). */
export const GUILD_BASE_SEATS = 25;
/** Seats one purchase adds. */
export const GUILD_SEATS_PER_PURCHASE = 5;
/** Most seats a guild can reach by buying. */
export const GUILD_MAX_SEATS = 50;
/**
 * Price of one purchase of GUILD_SEATS_PER_PURCHASE seats: 2,500 credits,
 * stored as integer cents like every credits amount (shown as $2,500.00).
 */
export const GUILD_SEAT_PRICE_CENTS = 250_000;

/** Seats a guild has: the stored value kept inside base and max. */
export const guildSeats = (stored: number | null | undefined): number =>
	Math.min(
		GUILD_MAX_SEATS,
		Math.max(GUILD_BASE_SEATS, Math.floor(stored ?? GUILD_BASE_SEATS))
	);

/** May a guild with `seats` buy one more block of seats? */
export const canBuySeats = (seats: number): boolean =>
	guildSeats(seats) + GUILD_SEATS_PER_PURCHASE <= GUILD_MAX_SEATS;

/* --------------------------- 4. member guild level ------------------------- */
// Each member has their own Guild Level (GL) in their current guild.

/** GL XP per guild point earned (contract completions add their own GL XP). */
export const GL_XP_PER_POINT = 1;
/** GL n to n + 1 needs GL_STEP_XP * n GL XP. */
export const GL_STEP_XP = 250;
export const GL_MAX = 30;
/** Days without a guild point before decay starts. */
export const GL_DECAY_GRACE_DAYS = 7;
/** Percent of the GL XP lost per day of decay. */
export const GL_DECAY_DAILY_PERCENT = 3;
/** Leaving the guild resets the member to this GL with 0 GL XP. */
export const GL_START = 1;

/** GL XP to go from `level` to the next one. */
export const glXpForLevel = (level: number): number => GL_STEP_XP * level;

/** The GL of `xp` GL XP, the XP into that level and what the next one needs. */
export function glForXp(xp: number): {
	into: number;
	level: number;
	need: number;
} {
	let level = GL_START;
	let left = Math.max(0, Math.floor(xp));
	while (level < GL_MAX && left >= glXpForLevel(level)) {
		left -= glXpForLevel(level);
		level += 1;
	}
	return level >= GL_MAX
		? { into: 0, level, need: 0 }
		: { into: left, level, need: glXpForLevel(level) };
}

/** Total GL XP needed to reach `level` from GL 1. */
export const glTotalXp = (level: number): number => {
	const n = Math.min(GL_MAX, Math.max(GL_START, Math.floor(level))) - 1;
	return (GL_STEP_XP * n * (n + 1)) / 2;
};

/** Does decay apply on `nowMs` for a member whose last point was at `lastPointMs`? */
export const glDecayDue = (lastPointMs: number, nowMs: number): boolean =>
	nowMs - lastPointMs >= GL_DECAY_GRACE_DAYS * 86_400_000;

/** GL XP after one day of decay: 3% off, rounded down, never below 0. */
export const glAfterDecay = (xp: number): number =>
	Math.floor(
		(Math.max(0, Math.floor(xp)) * (100 - GL_DECAY_DAILY_PERCENT)) / 100
	);

/* ------------------------------ 5. contract slots -------------------------- */

/** The member GL each contract slot opens at: 1st at GL 1, 2nd at 3, 3rd at 10. */
export const GL_SLOT_LEVELS = [1, 3, 10] as const;
export const GUILD_CONTRACT_SLOTS_MAX = GL_SLOT_LEVELS.length;

/** Contract slots a member of this GL has. */
export const slotsForGl = (level: number): number =>
	GL_SLOT_LEVELS.filter((at) => level >= at).length;

/* --------------------------- 6. guild contract board ----------------------- */

/** Contracts on a guild's shared board. */
export const GUILD_BOARD_SIZE = 8;
/** The board refreshes and unfinished slots clear at this hour (UTC). */
export const GUILD_DAILY_RESET_HOUR_UTC = 0;

/* --------------------------- 7. together multiplier ------------------------ */

/**
 * Percent of the guild points a member gets for playing with this many guild
 * members on the same server at the same time (index 0 = alone). Five or more
 * is the cap. Percent, so the server does integer maths.
 */
export const GUILD_TOGETHER_PERCENT = [100, 110, 120, 135, 150] as const;

/** Percent for `together` guild members on one server (the member included). */
export const togetherPercent = (together: number): number => {
	const index = Math.min(
		GUILD_TOGETHER_PERCENT.length,
		Math.max(1, Math.floor(together))
	);
	return GUILD_TOGETHER_PERCENT[index - 1] ?? 100;
};

/** The multiplier itself: 1, 1.1, 1.2, 1.35, 1.5. */
export const togetherMultiplier = (together: number): number =>
	togetherPercent(together) / 100;

/** Guild points after the together multiplier, integer maths, rounded down. */
export const withTogether = (points: number, together: number): number =>
	Math.floor(
		(Math.max(0, Math.floor(points)) * togetherPercent(together)) / 100
	);

/* ---------------- 8. weekly challenges, medals and guild level ------------- */

export type Medal = "bronze" | "silver" | "gold";

export interface ContractReward {
	battlepassXp: number;
	/** Integer cents, paid to each member who met the minimum. */
	credits: number;
	/** Goes to the guild, not to a player. */
	guildXp: number;
}

/** Percent of the goal where each medal sits (as the community goals). */
export const MEDAL_MARKS: Record<Medal, number> = {
	bronze: 50,
	gold: 150,
	silver: 100,
};
export const MEDALS: Medal[] = ["bronze", "silver", "gold"];
/** The bar runs to gold. */
export const BAR_MAX_PERCENT = MEDAL_MARKS.gold;

/** A member must add 2% of the goal to earn the personal rewards. */
export const MINIMUM_SHARE = 0.02;
/** One member can add at most 20% of the goal: gold needs 8 players. */
export const CAP_SHARE = 0.2;
/** Only the best 15 members' points make the guild's weekly score. */
export const COUNTED_MEMBERS = 15;
/** Goals are sized for the members on Monday, between 5 and 15. */
export const GOAL_SIZE_MIN = 5;
export const GOAL_SIZE_MAX = COUNTED_MEMBERS;
/** A new member's points start counting 24 hours after joining. */
export const NEW_MEMBER_WAIT_MS = 24 * 3_600_000;
/**
 * Officers have until Thursday 00:00 UTC to pick the third contract; after
 * that the "standard" choice is taken, so no guild is left with two.
 */
export const PICK_WINDOW_MS = 3 * 24 * 3_600_000;
/** Rivals: the two 4-week averages may differ by at most this share. */
export const RIVAL_SCORE_BAND = 0.25;

export const minimumFor = (goal: number): number =>
	Math.max(1, Math.ceil(goal * MINIMUM_SHARE));

export const capFor = (goal: number): number =>
	Math.max(minimumFor(goal), Math.floor(goal * CAP_SHARE));

/** What one member's work adds to the shared bar. */
export const countedPart = (raw: number, goal: number): number =>
	Math.max(0, Math.min(Math.floor(raw), capFor(goal)));

/** The shared bar: every member's counted part, added up. */
export const contractProgress = (raws: readonly number[], goal: number) =>
	raws.reduce((sum, raw) => sum + countedPart(raw, goal), 0);

/** Percent of the goal, not rounded, never above the end of the bar. */
export const percentOf = (progress: number, goal: number): number =>
	goal > 0 ? Math.min(BAR_MAX_PERCENT, (progress / goal) * 100) : 0;

/** Highest medal reached, or null below bronze. */
export function medalFor(progress: number, goal: number): Medal | null {
	if (goal <= 0) {
		return null;
	}
	let reached: Medal | null = null;
	for (const medal of MEDALS) {
		// Integer maths: 150 of 300 is bronze exactly, 149 is not.
		if (progress * 100 >= MEDAL_MARKS[medal] * goal) {
			reached = medal;
		}
	}
	return reached;
}

/** The next medal and how much is missing; null once gold is reached. */
export function nextMedal(
	progress: number,
	goal: number
): { medal: Medal; missing: number } | null {
	for (const medal of MEDALS) {
		const need = Math.ceil((MEDAL_MARKS[medal] * goal) / 100);
		if (progress < need) {
			return { medal, missing: need - progress };
		}
	}
	return null;
}

/**
 * What a contract has paid once `medal` is reached: each medal pays on top of
 * the ones before it. Null (no medal) pays nothing.
 */
export function rewardUpTo(
	rewards: Record<Medal, ContractReward>,
	medal: Medal | null
): ContractReward {
	const total: ContractReward = { battlepassXp: 0, credits: 0, guildXp: 0 };
	const reached = medal ? MEDALS.slice(0, MEDALS.indexOf(medal) + 1) : [];
	for (const m of reached) {
		total.battlepassXp += rewards[m].battlepassXp;
		total.credits += rewards[m].credits;
		total.guildXp += rewards[m].guildXp;
	}
	return total;
}

/** Did this member do enough to be paid for the contract? */
export const qualifies = (counted: number, goal: number): boolean =>
	counted >= minimumFor(goal);

/** Members the goal is sized for: the count on Monday, kept in 5 to 15. */
export const goalSize = (membersOnMonday: number): number =>
	Math.min(GOAL_SIZE_MAX, Math.max(GOAL_SIZE_MIN, membersOnMonday));

/** A goal from a per-player amount, rounded to a tidy number. */
export function scaledGoal(perPlayer: number, membersOnMonday: number): number {
	const raw = perPlayer * goalSize(membersOnMonday);
	const step = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
	return Math.round(raw / step) * step;
}

/**
 * The guild's weekly score: the best 15 members' points. Returns the score
 * and the lowest points that still counted (the "cut").
 */
export function weekScore(points: readonly number[]): {
	counted: number;
	cut: number;
	score: number;
} {
	const best = points
		.filter((p) => p > 0)
		.sort((a, b) => b - a)
		.slice(0, COUNTED_MEMBERS);
	return {
		counted: best.length,
		cut: best.at(-1) ?? 0,
		score: best.reduce((sum, p) => sum + p, 0),
	};
}

/**
 * Does something earned at `earnedAt` count for the guild joined at
 * `joinedAt`? Not in the first 24 hours. Points already earned never move:
 * they stay with the guild they were earned in.
 */
export const countsForGuild = (joinedAt: number, earnedAt: number) =>
	earnedAt >= joinedAt + NEW_MEMBER_WAIT_MS;

/** Guild XP for beating the week's rival. */
export const RIVAL_WIN_XP = 500;
/** Guild XP for finishing 1st, 2nd, 3rd (the week's board and the monthly race). */
export const PODIUM_XP = [1000, 750, 500];

/** The guild's own level (not the member GL above). */
export const MAX_LEVEL = 30;
/** Guild XP to go from `level` to the next one. */
export const xpForLevel = (level: number): number => 1000 * level;

export function guildLevel(xp: number): {
	into: number;
	level: number;
	need: number;
} {
	let level = 1;
	let left = Math.max(0, Math.floor(xp));
	while (level < MAX_LEVEL && left >= xpForLevel(level)) {
		left -= xpForLevel(level);
		level += 1;
	}
	return level >= MAX_LEVEL
		? { into: 0, level, need: 0 }
		: { into: left, level, need: xpForLevel(level) };
}

/** Field patterns every guild has from day one (picked from its id). */
export const BANNER_PATTERNS = [
	"plain",
	"split",
	"chevron",
	"stripes",
	"border",
] as const;
/** Patterns a guild level unlocks; these need the stored `pattern` field. */
export const BANNER_PATTERNS_EARNED = ["quarter", "saltire"] as const;
export type BannerPattern =
	| (typeof BANNER_PATTERNS)[number]
	| (typeof BANNER_PATTERNS_EARNED)[number];

export type UnlockKind = "pattern" | "shelf" | "tag" | "trim";
export interface Unlock {
	kind: UnlockKind;
	label: string;
	level: number;
	/** The banner pattern a "pattern" unlock is drawn with. */
	pattern?: BannerPattern;
	/** The look of the tag a "tag" unlock gives. */
	tagStyle?: "outlined" | "solid";
}

/** Levels unlock looks only: never power, credits or items. */
export const UNLOCKS: Unlock[] = [
	{
		kind: "pattern",
		label: "Choose your banner pattern",
		level: 2,
		pattern: "stripes",
	},
	{ kind: "tag", label: "Outlined tag", level: 3, tagStyle: "outlined" },
	{ kind: "shelf", label: "Shelf place 7", level: 4 },
	{ kind: "pattern", label: "Quartered banner", level: 5, pattern: "quarter" },
	{ kind: "trim", label: "Gold banner trim", level: 7 },
	{ kind: "shelf", label: "Shelf place 8", level: 8 },
	{ kind: "pattern", label: "Saltire banner", level: 10, pattern: "saltire" },
	{ kind: "tag", label: "Solid colour tag", level: 12, tagStyle: "solid" },
	{ kind: "shelf", label: "Shelf places 9 and 10", level: 15 },
];

export const nextUnlock = (level: number): Unlock | null =>
	UNLOCKS.find((u) => u.level > level) ?? null;

const BASE_SHELF_SLOTS = 6;
const SHELF_STEPS: [level: number, slots: number][] = [
	[4, 7],
	[8, 8],
	[15, 10],
];

/** Trophies the shelf can show at this level. */
export const shelfSlots = (level: number): number =>
	SHELF_STEPS.reduce(
		(slots, [at, total]) => (level >= at ? total : slots),
		BASE_SHELF_SLOTS
	);

export interface RivalCandidate {
	/** Members who earned a point last week. */
	active: number;
	/** Average weekly score of the last 4 weeks. */
	average: number;
	id: string;
	lastRivalId?: string | null;
}

const share = (a: number, b: number): number =>
	Math.abs(a - b) / Math.max(a, b, 1);

/** How far apart two guilds are: score first, active members second. */
export const rivalDistance = (a: RivalCandidate, b: RivalCandidate): number =>
	share(a.average, b.average) + share(a.active, b.active) / 2;

/**
 * Pairs guilds for the week. Strongest first, each takes the closest
 * unpaired guild within the score band that was not its rival last week.
 * Guilds nobody played in last week get no rival. Whoever is left has a
 * week without one.
 */
export function pairRivals(candidates: readonly RivalCandidate[]): {
	alone: string[];
	pairs: [string, string][];
} {
	const pool = candidates
		.filter((c) => c.active > 0)
		.sort((a, b) => b.average - a.average || a.id.localeCompare(b.id));
	const alone = candidates.filter((c) => c.active <= 0).map((c) => c.id);
	const pairs: [string, string][] = [];
	const taken = new Set<string>();
	for (const a of pool) {
		if (taken.has(a.id)) {
			continue;
		}
		taken.add(a.id);
		let best: RivalCandidate | null = null;
		for (const b of pool) {
			const fits =
				!taken.has(b.id) &&
				b.id !== a.lastRivalId &&
				a.id !== b.lastRivalId &&
				share(a.average, b.average) <= RIVAL_SCORE_BAND;
			if (fits && (!best || rivalDistance(a, b) < rivalDistance(a, best))) {
				best = b;
			}
		}
		if (best) {
			taken.add(best.id);
			pairs.push([a.id, best.id]);
		} else {
			alone.push(a.id);
		}
	}
	return { alone, pairs };
}

/** Places moved since yesterday: positive is up, 0 is the same or new. */
export const placesMoved = (position: number, yesterday: number | null) =>
	yesterday === null ? 0 : yesterday - position;

/** Share of a head-to-head bar that is ours, 0 to 100. Even when both are 0. */
export const headToHead = (ours: number, theirs: number): number =>
	ours + theirs > 0 ? (ours / (ours + theirs)) * 100 : 50;

/* ---------------------------- 9. monthly race ------------------------------ */
// Every calendar month (UTC) guilds race on guild points; the top places get a
// trophy and PODIUM_XP. A staff contest is the same race with its own window
// and metric (admin routes are a later, separate piece).

/** Places that get a trophy and guild XP. */
export const RACE_PODIUM_PLACES = PODIUM_XP.length;

/* ----------------------------- 10. leaderboards ---------------------------- */

/** Periods of the guild boards (by guild points). */
export const GUILD_BOARD_PERIODS = ["week", "month", "all"] as const;
export type GuildBoardPeriod = (typeof GUILD_BOARD_PERIODS)[number];

/* ----------------------------- 11. activity feed --------------------------- */

export const GUILD_FEED_KINDS = [
	"joined",
	"left",
	"kicked",
	"promoted",
	"contract-picked",
	"contract-done",
	"gl-up",
	"level-up",
	"medal",
	"race-place",
	"request-posted",
	"request-filled",
	"seeding-call",
	"seats-bought",
	"welcome-changed",
] as const;
export type GuildFeedKind = (typeof GUILD_FEED_KINDS)[number];
/** Feed entries per page (newest first). */
export const GUILD_FEED_PAGE_SIZE = 25;

/* ---------------------------- 12. welcome message -------------------------- */

/** Plain text, owner or officer edits it. */
export const GUILD_WELCOME_MAX = 500;
/** Days the welcome stays at the top of the HQ for a new member. */
export const GUILD_WELCOME_DAYS = 7;

/* --------------------------- 13. item request board ------------------------ */

export const GUILD_ITEM_REQUEST_NOTE_MAX = 140;
/** Open item requests one member may have at once. */
export const GUILD_ITEM_REQUESTS_OPEN_MAX = 3;

/* --------------------------- 14. server seeding board ---------------------- */

/** A seeding call closes once the server has more than this many players. */
export const GUILD_SEED_CLOSE_PLAYERS = 12;
/** A seeding call closes after this many hours. */
export const GUILD_SEED_OPEN_HOURS = 6;
/** Note on a seeding call (the plan gives none: same as an item request). */
export const GUILD_SEED_NOTE_MAX = GUILD_ITEM_REQUEST_NOTE_MAX;
